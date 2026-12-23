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
  // Native BNB: Hinkal uses the zero address for a chain's own coin (no approval, sent as value).
  BNB: { address: '0x0000000000000000000000000000000000000000', decimals: 18, native: true },
};
// Hinkal's BNB pool, from @hinkal/common deploy data. Never send to it directly:
// Hinkal's docs say plain transfers to the pool are lost.
export const HINKAL_POOL = '0x7cb60446d7635C68EDf1c568cac74A1f98c1Cfa4';

const DONE = new Set(['completed']);
const FAILED = new Set(['failed', 'deposit_failed']);

export function checkRecipient(input) {
  // Strip spaces and invisible characters that come along when copying from chats and sites.
  const addr = String(input || '').replace(/[\s\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '');
  if (!ethers.isAddress(addr)) return { ok: false, reason: /^0x[0-9a-fA-F]{40}$/.test(addr) ? 'The capital letters in this address do not check out. Copy it again from the person.' : 'That is not a BNB Chain address. It should start with 0x and have 40 more letters and numbers.' };
  if (addr.toLowerCase() === ethers.ZeroAddress) return { ok: false, reason: 'That is the zero address.' };
  if (addr.toLowerCase() === HINKAL_POOL.toLowerCase()) return { ok: false, reason: 'That is Hinkal\'s pool. Paste the person you want to pay.' };
  return { ok: true, address: ethers.getAddress(addr) };
}

// Payouts that land minutes after a same-size deposit are easy to match.
// A random delay inside the chosen window makes timing a weaker clue.
export function pickCompletionTime(minMinutes = 2, maxMinutes = 60, now = Date.now()) {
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

// parts: optional list of amounts that add up to `amount` (Split mode). One deposit pays them all.
export async function sendPrivately({ hinkal, recipient, amount, parts, token = 'USDT', completionTime, onStatus = () => {} }) {
  const check = checkRecipient(recipient);
  if (!check.ok) throw new Error(check.reason);
  const t = TOKENS[token];
  if (!t) throw new Error(`Unsupported token ${token}`);
  const list = (parts && parts.length ? parts : [amount]).map((a) => ethers.parseUnits(String(a), t.decimals));
  if (list.some((u) => u <= 0n)) throw new Error('Amount must be more than zero.');

  onStatus({ step: 'deposit', text: 'Confirm the deposit in your wallet' });
  const { depositTxHash, scheduleId } = await hinkal.depositAndWithdraw(
    BNB_CHAIN_ID, t.address, list, list.map(() => check.address), completionTime,
  );
  onStatus({ step: 'scheduled', depositTxHash, scheduleId, completionTime });
  return { depositTxHash, scheduleId };
}

// Waits until every payout in the schedule is done (Split has two). Returns them all.
export async function waitForPayout(hinkal, scheduleId, { everyMs = 15000, onStatus = () => {}, signal } = {}) {
  for (;;) {
    if (signal?.aborted) throw new Error('Stopped watching');
    const res = await hinkal.checkSendTransactionStatus(scheduleId);
    const txs = res.transactions || [];
    if (txs.length) {
      onStatus({ step: 'payout', statuses: txs.map((x) => x.status), txHashes: txs.map((x) => x.transactionHash).filter(Boolean), txHash: txs.find((x) => x.transactionHash)?.transactionHash || null });
      if (txs.some((x) => FAILED.has(x.status))) throw new Error(`Hinkal reported ${txs.find((x) => FAILED.has(x.status)).status}`);
      if (txs.every((x) => DONE.has(x.status))) return Object.assign(txs[0], { all: txs });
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
