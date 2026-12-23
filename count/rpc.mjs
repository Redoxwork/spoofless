// Minimal BNB Chain JSON-RPC client with endpoint rotation, retries and
// automatic range splitting for eth_getLogs. No dependencies.

const DEFAULT_RPCS = [
  'https://bsc-rpc.publicnode.com',
  'https://bsc.drpc.org',
  'https://1rpc.io/bnb',
  'https://binance.llamarpc.com',
];

export const RPCS = (process.env.BSC_RPCS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);
if (RPCS.length === 0) RPCS.push(...DEFAULT_RPCS);

let cursor = 0;
let id = 1;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const stats = { calls: 0, retries: 0, splits: 0 };

async function post(url, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${url}`);
  return res.json();
}

function isRangeError(msg) {
  return /range|too many|limit|exceed|10000|size|timeout|query returned more/i.test(msg);
}

export async function rpc(method, params, { tries = 8 } = {}) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    const url = RPCS[cursor % RPCS.length];
    stats.calls++;
    try {
      const out = await post(url, { jsonrpc: '2.0', id: id++, method, params });
      if (out.error) {
        const msg = out.error.message || JSON.stringify(out.error);
        const err = new Error(msg);
        err.rpc = true;
        throw err;
      }
      return out.result;
    } catch (e) {
      lastErr = e;
      // A range error is not the endpoint's fault: let the caller split.
      if (method === 'eth_getLogs' && isRangeError(String(e.message))) throw e;
      stats.retries++;
      cursor++;
      await sleep(Math.min(8000, 400 * 2 ** i));
    }
  }
  throw lastErr;
}

const hex = (n) => '0x' + BigInt(n).toString(16);

// eth_getLogs over [from, to], splitting the range in half on size errors.
export async function getLogs(filter, from, to, depth = 0) {
  try {
    return await rpc('eth_getLogs', [{ ...filter, fromBlock: hex(from), toBlock: hex(to) }]);
  } catch (e) {
    if (from >= to || depth > 18) throw e;
    stats.splits++;
    const mid = Math.floor((from + to) / 2);
    const a = await getLogs(filter, from, mid, depth + 1);
    const b = await getLogs(filter, mid + 1, to, depth + 1);
    return a.concat(b);
  }
}

// Walks a big range in fixed chunks (each chunk can still split itself).
export async function getLogsChunked(filter, from, to, chunk) {
  const out = [];
  for (let s = from; s <= to; s += chunk) {
    const e = Math.min(to, s + chunk - 1);
    out.push(...(await getLogs(filter, s, e)));
  }
  return out;
}

export async function blockNumber() {
  return Number(BigInt(await rpc('eth_blockNumber', [])));
}

export async function blockTime(n) {
  const b = await rpc('eth_getBlockByNumber', [hex(n), false]);
  return Number(BigInt(b.timestamp));
}

export async function isContract(addr) {
  const code = await rpc('eth_getCode', [addr, 'latest']);
  return code && code !== '0x';
}

// Run async jobs with a small concurrency limit.
export async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) {
      const k = i++;
      out[k] = await fn(items[k], k);
    }
  });
  await Promise.all(workers);
  return out;
}
