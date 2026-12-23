// Spoofless core: pay a public BNB Chain address through Hinkal's private pool.
//
// On chain, your wallet only shows a deposit into Hinkal. The payout to the
// payee comes from Hinkal later, so poisoning bots watching your wallet never
// learn who you paid and have no address to fake.
//
// The Hinkal SDK is large, so it loads only when someone starts a private send.

import { ethers } from 'ethers';

export const BNB_CHAIN_ID = 56;
export const TOKENS = {
  USDT: { address: '0x55d398326f99059fF775485246999027B3197955', decimals: 18 },
  USDC: { address: '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', decimals: 18 },
};
// Hinkal's BNB pool, from @hinkal/common deploy data. Never send to it directly:
// Hinkal's docs say plain transfers to the pool are lost.
export const HINKAL_POOL = '0x7cb60446d7635C68EDf1c568cac74A1f98c1Cfa4';

const DONE = new Set(['completed']);
const FAILED = new Set(['failed', 'deposit_failed']);

export function checkRecipient(input) {
  const addr = String(input || '').trim();
  if (!ethers.isAddress(addr)) return { ok: false, reason: /^0x[0-9a-fA-F]{40}$/.test(addr) ? 'The capital letters in this address do not check out. Copy it again from the person.' : 'That is not a BNB Chain address. It should start with 0x and have 40 more letters and numbers.' };
  if (addr.toLowerCase() === ethers.ZeroAddress) return { ok: false, reason: 'That is the zero address.' };
  if (addr.toLowerCase() === HINKAL_POOL.toLowerCase()) return { ok: false, reason: 'That is Hinkal\'s pool. Paste the person you want to pay.' };
  return { ok: true, address: ethers.getAddress(addr) };
}

// Payouts that land minutes after a same-size deposit are easy to match.
// A random delay inside the chosen window makes timing a weaker clue.
export function pickCompletionTime(minMinutes = 30, maxMinutes = 180, now = Date.now()) {
  const span = Math.max(0, maxMinutes - minMinutes);
  const minutes = minMinutes + Math.floor(Math.random() * (span + 1));
  return Math.floor(now / 1000) + minutes * 60;
}

export async function connectHinkal(signer) {
  const net = await signer.provider.getNetwork();
  if (Number(net.chainId) !== BNB_CHAIN_ID) throw new Error('Switch your wallet to BNB Chain first.');
  // Signs Hinkal's login message once to derive the private account keys.
  if (import.meta.env.VITE_OFFLINE === '1') throw new Error('Sending needs the live app with your wallet.');
  const { prepareEthersHinkal } = await import('@hinkal/common/providers/prepareEthersHinkal');
  return prepareEthersHinkal(signer);
}

export async function sendPrivately({ hinkal, recipient, amount, token = 'USDT', completionTime, onStatus = () => {} }) {
  const check = checkRecipient(recipient);
  if (!check.ok) throw new Error(check.reason);
  const t = TOKENS[token];
  if (!t) throw new Error(`Unsupported token ${token}`);
  const units = ethers.parseUnits(String(amount), t.decimals);
  if (units <= 0n) throw new Error('Amount must be more than zero.');

  onStatus({ step: 'deposit', text: 'Confirm the deposit in your wallet' });
  const { depositTxHash, scheduleId } = await hinkal.depositAndWithdraw(
    BNB_CHAIN_ID, t.address, [units], [check.address], completionTime,
  );
  onStatus({ step: 'scheduled', depositTxHash, scheduleId, completionTime });
  return { depositTxHash, scheduleId };
}

export async function waitForPayout(hinkal, scheduleId, { everyMs = 15000, onStatus = () => {}, signal } = {}) {
  for (;;) {
    if (signal?.aborted) throw new Error('Stopped watching');
    const res = await hinkal.checkSendTransactionStatus(scheduleId);
    const tx = res.transactions?.[0];
    if (tx) {
      onStatus({ step: 'payout', status: tx.status, txHash: tx.transactionHash || null });
      if (DONE.has(tx.status)) return tx;
      if (FAILED.has(tx.status)) throw new Error(`Hinkal reported ${tx.status}`);
    }
    await new Promise((r) => setTimeout(r, everyMs));
  }
}

// If a payout fails after the deposit, the money can sit in the user's Hinkal
// balance. This sends what is stuck back to an address the user picks
// (their own wallet). Untested on mainnet until the first tiny send.
export async function recoverStuck(hinkal, token, toAddress) {
  const t = TOKENS[token];
  return hinkal.withdrawStuckUtxos(BNB_CHAIN_ID, t.address, toAddress);
}
