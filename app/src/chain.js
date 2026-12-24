// Read-only BNB Chain access from the browser: balances, history, fakes, network load.
// Uses public RPC endpoints (override at build time with VITE_BSC_RPCS). No keys here.
import { ethers } from 'ethers';
import { lookalike, nearFake } from './lookalike.js';
import { OFFLINE, offlineError, savedScan, savedCheck } from './snapshot.js';

const ENV = (import.meta.env && import.meta.env.VITE_BSC_RPCS) || '';
// Our read-only gateway (worker/): reads full BNB history through a private node whose key stays on
// the server. Tried first on every call; the free public servers below are the fallback.
export const GATEWAY = (import.meta.env && import.meta.env.VITE_GATEWAY) || 'https://spoofless-rpc.davidwork5366.workers.dev';
export const RPCS = (ENV ? ENV.split(',') : [
  'https://bsc-rpc.publicnode.com',
  'https://bsc.drpc.org',
  'https://bsc-dataseed.bnbchain.org',
  'https://bsc.meowrpc.com',
  'https://1rpc.io/bnb',
  'https://bsc-mainnet.public.blastapi.io',
]).map((s) => s.trim()).filter(Boolean);
if (GATEWAY) RPCS.unshift(GATEWAY);

export const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
export const USDT = '0x55d398326f99059ff775485246999027b3197955';
export const USDC = '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d';
export const REAL = new Set([USDT, USDC]);
export const HINKAL_POOL = '0x7cb60446d7635c68edf1c568cac74a1f98c1cfa4';
const ONE = 10n ** 18n;

let cur = 0, id = 1;
// What public servers say when a log search covers too many blocks or results.
const RANGE_RE = /range|too many|10000|too large|too wide|max(imum)? ?block|block.*(span|count)|exceeds? (the )?(max|limit)/i;
// Servers that refuse log searches outright (some answer every one with "limit exceeded").
const noLogs = new Set();
// Last answer from each server, so a failed scan can say which server said what.
const lastSaid = new Map();
const host = (u) => { if (u === GATEWAY) return 'gateway'; try { const p = new URL(u).hostname.split('.'); return p[p.length - 2]; } catch { return u; } };
// Free servers keep only recent blocks for log searches: the oldest block each one refused as "archive".
const tooOld = new Map();
const ARCHIVE_RE = /archive|pruned|missing trie|history.*(not|un)available|only the latest/i;
// True when the free servers refused because the blocks are older than they share.
export const historyRefused = () => tooOld.size > 0;
export const serverReport = () => RPCS.map((u) => `${host(u)}: ${lastSaid.get(u) || 'no answer yet'}`).join('; ');
// The biggest block span that worked this visit. Public servers differ (some allow 50,000, some 5,000).
let spanCap = Infinity;
// A server that fails twice in a row (down, refused, too slow) is skipped for the rest of the visit.
const fails = new Map();
const failed = (u) => { const n = (fails.get(u) || 0) + 1; fails.set(u, n); if (n >= 2 && dead.size < RPCS.length - 1) dead.add(u); };
const dead = new Set();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(method, params, tries = 6) {
  if (OFFLINE) throw offlineError();
  let last;
  for (let i = 0; i < tries; i++) {
    let live = RPCS.filter((u) => !dead.has(u));
    if (method === 'eth_getLogs' && live.some((u) => !noLogs.has(u))) live = live.filter((u) => !noLogs.has(u));
    const from = method === 'eth_getLogs' ? Number(params[0]?.fromBlock) : NaN;
    if (from && live.some((u) => !(from <= (tooOld.get(u) || 0)))) live = live.filter((u) => !(from <= (tooOld.get(u) || 0)));
    if (!live.length) { dead.clear(); }
    const url = i === 0 && GATEWAY && live.includes(GATEWAY) ? GATEWAY : (live.length ? live : RPCS)[cur++ % (live.length || RPCS.length)];
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: id++, method, params }), signal: AbortSignal.timeout(12000) });
      if (res.status === 429) { await sleep(1200); throw new Error('busy'); }
      if (!res.ok) {
        let body = '';
        try { body = (await res.text()).replace(/\s+/g, ' ').slice(0, 140); } catch {}
        // Some servers answer a too-wide log search with a 4xx and the reason in the body: split, don't give up on them.
        if (method === 'eth_getLogs' && ARCHIVE_RE.test(body)) { tooOld.set(url, Math.max(tooOld.get(url) || 0, from)); throw new Error(`too old for this server: ${body}`); }
        if (method === 'eth_getLogs' && RANGE_RE.test(body)) throw new Error(`range: ${body}`);
        // A 5xx on a wide log search is often the server giving up on the size: try a narrower one.
        if (method === 'eth_getLogs' && res.status >= 500 && Number(params[0].toBlock) - from > 5000) throw new Error(`range (server gave up): HTTP ${res.status}`);
        if (res.status === 403) dead.add(url); else failed(url);
        throw new Error(`HTTP ${res.status}${body ? ' ' + body : ''}`);
      }
      const out = await res.json();
      if (out.error) {
        const msg = out.error.message || 'rpc error';
        lastSaid.set(url, `${method.replace('eth_', '')} ${String(msg).slice(0, 60)}`);
        // A refusal that isn't about the block range: this server won't do log searches, try another.
        if (method === 'eth_getLogs' && ARCHIVE_RE.test(msg)) { tooOld.set(url, Math.max(tooOld.get(url) || 0, from)); throw new Error(`too old for this server: ${msg}`); }
        if (method === 'eth_getLogs' && !RANGE_RE.test(msg)) noLogs.add(url);
        throw new Error(msg);
      }
      fails.delete(url);
      lastSaid.set(url, `${method.replace('eth_', '')} ok`);
      return out.result;
    } catch (e) { last = e; if (!lastSaid.get(url)?.endsWith(e.message?.slice(0, 60))) lastSaid.set(url, `${method.replace('eth_', '')} ${e.name === 'TimeoutError' ? 'timed out' : String(e.message).slice(0, 130)}`); if (e.name === 'TimeoutError' || e.name === 'TypeError') failed(url); if (method === 'eth_getLogs' && RANGE_RE.test(e.message)) throw e; await sleep(250 * (i + 1)); }
  }
  throw last;
}

const hex = (n) => '0x' + BigInt(n).toString(16);
export const pad = (a) => '0x' + a.slice(2).toLowerCase().padStart(64, '0');
const unpad = (t) => '0x' + t.slice(26).toLowerCase();

async function logs(filter, from, to, depth = 0) {
  try { return await call('eth_getLogs', [{ ...filter, fromBlock: hex(from), toBlock: hex(to) }]); }
  catch (e) {
    // Split only when the server says the range is too big. Any other failure (down, offline, 500)
    // is thrown at once; splitting it would fire thousands of requests at a dead server.
    if (from >= to || depth > 14 || !RANGE_RE.test(String(e.message))) throw e;
    spanCap = Math.min(spanCap, Math.max(500, Math.floor((to - from + 1) / 2)));
    const mid = Math.floor((from + to) / 2);
    return [...await logs(filter, from, mid, depth + 1), ...await logs(filter, mid + 1, to, depth + 1)];
  }
}

// Reads logs over a block range in steps, a few steps at a time. The step size shrinks to what the
// servers accept (see spanCap), and results come back in any order.
export async function logsChunked(filter, from, to, chunk = 5000, onProgress, parallel = 3) {
  const out = [];
  const total = to - from + 1;
  let next = from, done = 0;
  async function worker() {
    while (next <= to) {
      const s = next, e = Math.min(to, s + Math.min(chunk, spanCap) - 1);
      next = e + 1;
      out.push(...await logs(filter, s, e));
      done += e - s + 1;
      onProgress && onProgress(Math.min(1, done / total));
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, parallel) }, worker));
  return out;
}

export function parse(l) {
  if (!l.topics || l.topics.length < 3 || l.topics[0] !== TRANSFER) return null;
  let value = 0n;
  try { value = l.data && l.data !== '0x' ? BigInt(l.data.slice(0, 66)) : 0n; } catch { value = 0n; }
  return { token: l.address.toLowerCase(), from: unpad(l.topics[1]), to: unpad(l.topics[2]), value, block: Number(BigInt(l.blockNumber)), tx: l.transactionHash };
}

export { lookalike };
export const usd = (v) => Number(v / 10n ** 12n) / 1e6;
export function kindOf(t, victim) {
  if (!REAL.has(t.token)) return 'fake token';
  if (t.value === 0n) return 'zero value';
  if (t.from !== victim && t.value < 10n * ONE) return 'tiny transfer';
  return 'real transfer';
}

export async function head() { return Number(BigInt(await call('eth_blockNumber', []))); }
let spbCache = null;
export async function secondsPerBlock() {
  if (spbCache) return spbCache;
  const n = await head();
  const [a, b] = await Promise.all([call('eth_getBlockByNumber', [hex(n), false]), call('eth_getBlockByNumber', [hex(n - 2000), false])]);
  spbCache = (Number(BigInt(a.timestamp)) - Number(BigInt(b.timestamp))) / 2000 || 0.45;
  return spbCache;
}

const ERC20 = new ethers.Interface(['function balanceOf(address) view returns (uint256)', 'function allowance(address, address) view returns (uint256)']);
export async function tokenBalance(token, owner) {
  const data = ERC20.encodeFunctionData('balanceOf', [owner]);
  const r = await call('eth_call', [{ to: token, data }, 'latest']);
  return BigInt(r);
}
export async function txReceipt(hash) { return call('eth_getTransactionReceipt', [hash], 3); }
export async function tokenAllowance(token, owner, spender) {
  const data = ERC20.encodeFunctionData('allowance', [owner, spender]);
  return BigInt(await call('eth_call', [{ to: token, data }, 'latest']));
}
export async function bnbBalance(owner) { return BigInt(await call('eth_getBalance', [owner, 'latest'])); }

// ---- Network meter: how full recent blocks are, and the gas price ----
export async function networkMeter() {
  const n = await head();
  const blocks = await Promise.all([0, 1, 2, 3, 4].map((k) => call('eth_getBlockByNumber', [hex(n - k), false])));
  const fullness = blocks.reduce((s, b) => s + Number(BigInt(b.gasUsed)) / Number(BigInt(b.gasLimit)), 0) / blocks.length;
  const gasPrice = Number(BigInt(await call('eth_gasPrice', []))) / 1e9;
  const level = fullness > 0.8 ? 'crowded' : fullness > 0.5 ? 'busy' : 'calm';
  return { block: n, fullness, gasPrice, level };
}

// ---- Is a pasted address a fake planted in this wallet's history? ----
// Looks at the wallet's own recent payments (no blocklist), so it also
// catches fakes that nobody has reported yet.
export async function checkPasted(wallet, pasted, { hours = 72, onProgress } = {}) {
  if (OFFLINE) return savedCheck(wallet, pasted);
  const w = wallet.toLowerCase(), x = pasted.toLowerCase();
  const spb = await secondsPerBlock();
  const to = await head();
  const from = Math.max(1, to - Math.floor((hours * 3600) / spb));
  const out = (await logsChunked({ address: [USDT, USDC], topics: [TRANSFER, pad(w)] }, from, to, 20000, onProgress)).map(parse).filter(Boolean);
  const realPayees = new Map();
  for (const t of out) if (t.value >= ONE && REAL.has(t.token) && !realPayees.has(t.to)) realPayees.set(t.to, t);
  if (realPayees.has(x)) return { status: 'known', payment: realPayees.get(x) };
  for (const [payee, pay] of realPayees) {
    const level = nearFake(x, payee);
    if (level) {
      const touches = (await logs({ topics: [TRANSFER, [pad(w), pad(x)], [pad(w), pad(x)]] }, pay.block, to)).map(parse).filter(Boolean);
      const first = touches.find((t) => (t.from === x || t.to === x));
      return { status: 'fake', level, real: payee, payment: pay, planted: first || null, plantedSec: first ? Math.round((first.block - pay.block) * spb) : null, kind: first ? kindOf(first, w) : null };
    }
  }
  return { status: 'new', looked: realPayees.size, hours };
}

// ---- Scan any wallet: its recent payments and the fakes that followed ----
// Scan a wallet for fakes after its payments. Two light steps instead of one heavy one, so public
// servers can answer from a phone:
// 1. Find the wallet's USDT and USDC payments (a search limited to those two tokens).
// 2. For each payment (newest 25), read only the 20 minutes after it, where fakes land.
// With aroundTx, scan just the 20 minutes after that one payment (used for the sample wallet).
export async function scanWallet(addr, { hours = 24, windowMin = 20, onProgress, aroundTx } = {}) {
  if (OFFLINE) return savedScan(addr);
  const w = addr.toLowerCase();
  const say = (p, text) => onProgress && onProgress(p, text);
  say(0.02, 'Reading BNB Chain...');
  const spb = await secondsPerBlock();
  const now = await head();
  const W = Math.ceil((windowMin * 60) / spb);
  let from, to;
  if (aroundTx) {
    // Public servers often don't keep a lookup by transaction hash, so if that comes back empty,
    // find the payment by its token transfer log near the block where our count saw it.
    let block = null;
    try { const rc = await call('eth_getTransactionReceipt', [aroundTx.tx]); if (rc) block = Number(BigInt(rc.blockNumber)); } catch { /* try the log search */ }
    if (block === null && aroundTx.payee && aroundTx.near) {
      say(0.04, 'Finding the payment from our count...');
      const tok = aroundTx.token === 'USDC' ? USDC : USDT;
      const hit = (await logsChunked({ address: tok, topics: [TRANSFER, pad(w), pad(aroundTx.payee)] }, Math.max(1, aroundTx.near - 400000), Math.min(now, aroundTx.near), 50000))
        .find((l) => String(l.transactionHash).toLowerCase() === aroundTx.tx.toLowerCase());
      if (hit) block = Number(BigInt(hit.blockNumber));
    }
    if (block === null) throw new Error('payment not found on the public servers');
    from = block; to = from;
  } else { to = now; from = Math.max(1, to - Math.floor((hours * 3600) / spb)); }
  say(0.05, 'Finding payments...');
  const sent = await logsChunked({ address: [USDT, USDC], topics: [TRANSFER, pad(w)] }, from, to, 50000, (p) => say(0.05 + p * 0.45, 'Finding payments...'));
  const pays = sent.map(parse).filter((t) => t && t.from === w && REAL.has(t.token) && t.value >= ONE).sort((a, b) => b.block - a.block);
  const seen = new Set(), list = [];
  for (const p of pays) { if (seen.has(p.to)) continue; seen.add(p.to); list.push(p); if (list.length >= 25) break; }
  // Merge the 20-minute windows after each payment, so overlapping ones are read once.
  const spans = list.map((p) => [p.block + 1, Math.min(now, p.block + W)]).filter(([a, b]) => b >= a).sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const sp of spans) { const last = merged[merged.length - 1]; if (last && sp[0] <= last[1] + 1) last[1] = Math.max(last[1], sp[1]); else merged.push([...sp]); }
  const around = [];
  for (let i = 0; i < merged.length; i++) {
    const [a, b] = merged[i];
    say(0.5 + (0.5 * i) / Math.max(1, merged.length), `Checking ${list.length} payment${list.length === 1 ? '' : 's'} for fakes...`);
    const [o, n] = await Promise.all([logsChunked({ topics: [TRANSFER, pad(w)] }, a, b, 5000), logsChunked({ topics: [TRANSFER, null, pad(w)] }, a, b, 5000)]);
    around.push(...o, ...n);
  }
  say(1, 'Done');
  const all = around.map(parse).filter(Boolean);
  const result = list.map((pay) => {
    const fakes = all.filter((t) => t.block > pay.block && t.block <= pay.block + W && (t.from === w || t.to === w))
      .map((t) => ({ t, other: t.from === w ? t.to : t.from }))
      .map((x) => ({ ...x, level: nearFake(x.other, pay.to) }))
      .filter(({ level }) => level)
      .filter((x, i, arr) => arr.findIndex((y) => y.t.tx === x.t.tx && y.other === x.other) === i)
      .map(({ t, other, level }) => ({ fake: other, level, tx: t.tx, sec: Math.round((t.block - pay.block) * spb), kind: kindOf(t, w) }))
      .sort((a, b) => a.sec - b.sec);
    return { payee: pay.to, amount: usd(pay.value), token: pay.token === USDT ? 'USDT' : 'USDC', tx: pay.tx, block: pay.block, fakes };
  });
  result.sort((a, b) => b.fakes.length - a.fakes.length || b.block - a.block);
  return { wallet: w, hours: aroundTx ? null : hours, around: !!aroundTx, payments: result, spb, more: pays.length > list.length };
}

// ---- After a send: count fakes of the payee landing in the sender's history ----
export async function fakesSince(wallet, payee, fromBlock) {
  const w = wallet.toLowerCase(), p = payee.toLowerCase();
  const to = await head();
  const all = (await logsChunked({ topics: [TRANSFER, null, pad(w)] }, fromBlock, to, 20000))
    .concat(await logsChunked({ topics: [TRANSFER, pad(w)] }, fromBlock, to, 20000))
    .map(parse).filter(Boolean);
  return { head: to, fakes: all.filter((t) => nearFake(t.from === w ? t.to : t.from, p)) };
}
