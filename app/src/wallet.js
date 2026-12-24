// Wallet connection through WalletConnect (Reown AppKit), BNB Chain only.
import { ethers } from 'ethers';

export const BNB = { chainId: 56, hex: '0x38', name: 'BNB Smart Chain', rpc: 'https://bsc-dataseed.bnbchain.org', explorer: 'https://bscscan.com' };

export const session = { provider: null, eth: null, signer: null, address: null, chainId: null, name: null, listeners: new Set() };
const emit = () => session.listeners.forEach((f) => f(session));
export const onWallet = (f) => { session.listeners.add(f); return () => session.listeners.delete(f); };

// ---------- WalletConnect (Reown AppKit) ----------
// One "Connect wallet" button opens the standard WalletConnect window: wallets in the
// browser, deep links on phones, a QR code on desktop. BNB Chain only.
// The project id is public by design: it only works on the domains allowed in Reown's dashboard.
const PROJECT_ID = 'ead99ce2e4c8249d7d906b4ca471c8ec';
const FEATURED = [
  '4622a2b2d6af1c9844944291e5e7351a6aa24cd7b23099efac1b2fd875da31a0', // Trust Wallet
  'c57ca95b47569778a828d19178114f4db188b89b763c899ba0be274e97267d96', // MetaMask
  '8a0ee50d1f22f6651afcae7eb4253e52a3310b90af5daef78a8c4929a9bb99d4', // Binance Wallet
  '971e689d0a5be527bac79629b4ee9b925e82208e5168b733496a09c0faed0709', // OKX Wallet
];
let kit = null, kitLoading = null, bscNet = null, lastProvider = null;

async function useProvider(p) {
  if (p !== lastProvider) {
    lastProvider = p;
    session.provider = p;
    session.eth = p ? new ethers.BrowserProvider(p, 'any') : null;
  }
}

let syncing = Promise.resolve();
// AppKit tells us about many small state changes. Only act (and re-render) when the wallet,
// address or network really changed, so nothing loops.
function sync() { syncing = syncing.then(doSync, doSync); return syncing; }
async function doSync() {
  const addr = kit.getAddress?.() || null;
  const p = kit.getWalletProvider?.() || null;
  if (kit.getIsConnectedState?.() && addr && p) {
    const a = String(addr).toLowerCase();
    const chain = Number(kit.getChainId?.() || 0) || null;
    const name = kit.getWalletInfo?.()?.name || 'Wallet';
    if (p === lastProvider && a === session.address && chain === session.chainId && name === session.name && session.signer) return;
    const fresh = p !== lastProvider || a !== session.address;
    await useProvider(p);
    session.address = a; session.chainId = chain; session.name = name;
    if (fresh || !session.signer) { try { session.signer = await session.eth.getSigner(); } catch { session.signer = null; } }
    emit();
  } else if (session.address && !kit.getIsConnectedState?.()) {
    lastProvider = null;
    Object.assign(session, { provider: null, eth: null, signer: null, address: null, chainId: null, name: null });
    emit();
  }
}

function getKit() {
  if (kit) return Promise.resolve(kit);
  if (!kitLoading) kitLoading = (async () => {
    const [{ createAppKit }, { EthersAdapter }, { bsc }] = await Promise.all([
      import('@reown/appkit'), import('@reown/appkit-adapter-ethers'), import('@reown/appkit/networks')]);
    bscNet = bsc;
    const here = location.origin + location.pathname;
    kit = createAppKit({
      adapters: [new EthersAdapter()],
      networks: [bsc],
      defaultNetwork: bsc,
      projectId: PROJECT_ID,
      metadata: { name: 'Spoofless', description: 'Pay on BNB Chain without leaving a trail.', url: location.origin, icons: [here.replace(/[^/]*$/, '') + 'icon-512.png'] },
      featuredWalletIds: FEATURED,
      allWallets: 'SHOW',
      enableCoinbase: false,
      features: { analytics: false, email: false, socials: false, swaps: false, onramp: false, history: false, send: false, receive: false, pay: false },
      themeMode: 'light',
      themeVariables: { '--w3m-accent': '#17150f', '--w3m-border-radius-master': '3px', '--w3m-z-index': 1000 },
    });
    kit.subscribeAccount(() => { sync(); });
    kit.subscribeProviders(() => { sync(); });
    kit.subscribeNetwork((n) => { const id = Number(n?.chainId); if (session.address && id && id !== session.chainId) { session.chainId = id; session.eth?.getSigner().then((s) => { session.signer = s; emit(); }).catch(() => emit()); } });
    return kit;
  })().catch((e) => { kitLoading = null; throw e; });
  return kitLoading;
}

// Opens the WalletConnect window. Resolves once a wallet is connected, or when the window closes.
export async function openConnect() {
  const k = await getKit();
  await k.open();
  return new Promise((resolve) => {
    const done = () => { off(); resolve(session); };
    const off1 = onWallet(() => { if (session.address) done(); });
    const off2 = k.subscribeState?.((s) => { if (!s.open) done(); }) || (() => {});
    function off() { off1(); try { off2(); } catch { /* ignore */ } }
  });
}

// Quietly brings back a wallet connected on an earlier visit (WalletConnect keeps it in this browser).
export function restoreWallet() {
  const had = Object.keys(localStorage).some((k) => k.startsWith('@appkit') || k.startsWith('wc@2'));
  if (had) getKit().then(sync).catch(() => {});
}

export async function switchToBnb() {
  if (kit && bscNet) { try { await kit.switchNetwork(bscNet); } catch (e) { if (!session.provider) throw e; } }
  if (session.provider && Number(await session.provider.request({ method: 'eth_chainId' })) !== 56) {
    try {
      await session.provider.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: BNB.hex }] });
    } catch (e) {
      if (e.code === 4902) await session.provider.request({ method: 'wallet_addEthereumChain', params: [{ chainId: BNB.hex, chainName: BNB.name, nativeCurrency: { name: 'BNB', symbol: 'BNB', decimals: 18 }, rpcUrls: [BNB.rpc], blockExplorerUrls: [BNB.explorer] }] });
      else throw e;
    }
  }
  session.chainId = 56; if (session.eth) session.signer = await session.eth.getSigner(); emit();
}

export function disconnect() {
  kit?.disconnect().catch(() => {});
  lastProvider = null;
  Object.assign(session, { provider: null, eth: null, signer: null, address: null, chainId: null, name: null });
  emit();
}

// Plain words for wallet errors people actually hit.
export function explain(e) {
  const m = String(e?.shortMessage || e?.message || e);
  if (e?.code === 4001 || e?.code === 'ACTION_REJECTED' || /reject|denied|cancel/i.test(m)) return 'You cancelled it in your wallet. Nothing was sent.';
  if (/insufficient funds|gas required exceeds/i.test(m)) return 'Not enough BNB to pay the network fee. Add a little BNB and try again.';
  if (/transfer amount exceeds balance|exceeds balance/i.test(m)) return 'Not enough USDT in this wallet for that amount plus the fee.';
  if (/exceeds allowance|insufficient allowance/i.test(m)) return 'Your wallet checked the deposit before BNB Chain showed your approval. Nothing was deposited. Try again; it skips the approval if it already went through.';
  if (/network|chain/i.test(m) && /mismatch|wrong|unsupported/i.test(m)) return 'Your wallet is on another network. Switch to BNB Chain and try again.';
  if (/failed to fetch|network ?error|load failed|timed? ?out|ERR_NETWORK|HTTP 5\d\d/i.test(m)) return 'Could not reach BNB Chain. Check your connection and try again. Nothing was sent.';
  if (/screen|sanction|risk/i.test(m)) return 'Hinkal\'s safety screening did not accept this deposit. Nothing left your wallet.';
  return m.length > 140 ? m.slice(0, 140) + '...' : m;
}
