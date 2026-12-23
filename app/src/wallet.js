// Wallet connection: injected wallets (EIP-6963 discovery), BNB Chain switching,
// and links that open Spoofless inside a phone wallet's own browser.
import { ethers } from 'ethers';

export const BNB = { chainId: 56, hex: '0x38', name: 'BNB Smart Chain', rpc: 'https://bsc-dataseed.bnbchain.org', explorer: 'https://bscscan.com' };

const found = new Map();
window.addEventListener('eip6963:announceProvider', (e) => { const { info, provider } = e.detail || {}; if (info && provider) found.set(info.uuid, { info, provider }); });
window.dispatchEvent(new Event('eip6963:requestProvider'));

export function wallets() {
  const list = [...found.values()].map(({ info, provider }) => ({ id: info.uuid, name: info.name, icon: info.icon, provider }));
  if (list.length) return list;
  // Older wallets that don't announce themselves: check their own injected objects.
  const extra = [
    [window.okxwallet, 'OKX Wallet'],
    [window.bitkeep && window.bitkeep.ethereum, 'Bitget Wallet'],
    [window.BinanceChain, 'Binance Wallet'],
  ].filter(([p]) => p && p.request).map(([provider, name]) => ({ id: name, name, icon: null, provider }));
  if (extra.length) return extra;
  const e = window.ethereum;
  if (e) list.push({ id: 'injected', name: e.isBinance ? 'Binance Wallet' : e.isOkxWallet ? 'OKX Wallet' : e.isBitKeep ? 'Bitget Wallet' : e.isTrust ? 'Trust Wallet' : e.isMetaMask ? 'MetaMask' : 'Browser wallet', icon: null, provider: e });
  return list;
}

// Links that open Spoofless inside a phone wallet's own browser (formats from each wallet's docs).
export function deepLinks() {
  const full = location.href, here = full.replace(/^https?:\/\//, '');
  const okx = 'okx://wallet/dapp/url?dappUrl=' + encodeURIComponent(full);
  return [
    { name: 'MetaMask', note: 'Opens Spoofless in the MetaMask app', href: `https://metamask.app.link/dapp/${here}` },
    { name: 'Trust Wallet', note: 'Opens Spoofless in the Trust Wallet app', href: `https://link.trustwallet.com/open_url?coin_id=20000714&url=${encodeURIComponent(full)}` },
    { name: 'OKX Wallet', note: 'Opens Spoofless in the OKX app', href: `https://web3.okx.com/download?deeplink=${encodeURIComponent(okx)}` },
    { name: 'Bitget Wallet', note: 'Opens Spoofless in the Bitget Wallet app', href: `https://bkcode.vip?action=dapp&url=${encodeURIComponent(full)}` },
  ];
}

export const session = { provider: null, eth: null, signer: null, address: null, chainId: null, name: null, listeners: new Set() };
const emit = () => session.listeners.forEach((f) => f(session));
export const onWallet = (f) => { session.listeners.add(f); return () => session.listeners.delete(f); };

export async function connect(w) {
  session.provider = w.provider; session.name = w.name;
  session.eth = new ethers.BrowserProvider(w.provider, 'any');
  const accts = await session.eth.send('eth_requestAccounts', []);
  session.address = (accts[0] || '').toLowerCase();
  session.chainId = Number((await session.eth.getNetwork()).chainId);
  session.signer = await session.eth.getSigner();
  w.provider.on?.('accountsChanged', async (a) => { session.address = (a[0] || '').toLowerCase() || null; session.signer = session.address ? await session.eth.getSigner() : null; emit(); });
  w.provider.on?.('chainChanged', (c) => { session.chainId = Number(c); emit(); });
  localStorage.setItem('spoofless.wallet', w.name);
  emit();
  return session;
}

export async function switchToBnb() {
  try {
    await session.provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: BNB.hex }] });
  } catch (e) {
    if (e.code === 4902) {
      await session.provider.request({ method: 'wallet_addEthereumChain', params: [{ chainId: BNB.hex, chainName: BNB.name, nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 }, rpcUrls: [BNB.rpc], blockExplorerUrls: [BNB.explorer] }] });
    } else throw e;
  }
  session.chainId = 56; session.signer = await session.eth.getSigner(); emit();
}

export function disconnect() { Object.assign(session, { provider: null, eth: null, signer: null, address: null, chainId: null, name: null }); localStorage.removeItem('spoofless.wallet'); emit(); }

// Plain words for wallet errors people actually hit.
export function explain(e) {
  const m = String(e?.shortMessage || e?.message || e);
  if (e?.code === 4001 || e?.code === 'ACTION_REJECTED' || /reject|denied|cancel/i.test(m)) return 'You cancelled it in your wallet. Nothing was sent.';
  if (/insufficient funds|gas required exceeds/i.test(m)) return 'Not enough BNB to pay the network fee. Add a little BNB and try again.';
  if (/transfer amount exceeds balance|exceeds balance/i.test(m)) return 'Not enough USDT in this wallet for that amount plus the fee.';
  if (/network|chain/i.test(m) && /mismatch|wrong|unsupported/i.test(m)) return 'Your wallet is on another network. Switch to BNB Chain and try again.';
  if (/screen|sanction|risk/i.test(m)) return 'Hinkal\'s safety screening did not accept this deposit. Nothing left your wallet.';
  return m.length > 140 ? m.slice(0, 140) + '...' : m;
}
