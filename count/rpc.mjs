// Minimal BNB Chain JSON-RPC client with endpoint rotation, retries and
// automatic range splitting for eth_getLogs. No dependencies.

const DEFAULT_RPCS = [
  'https://bsc-rpc.publicnode.com',
  'https://bsc.drpc.org',
  'https://1rpc.io/bnb',
  'https://bsc-mainnet.public.blastapi.io',
  'https://bsc.meowrpc.com',
];

// BSC_RPCS may hold one or more endpoints, separated by commas, spaces or
// new lines. A bare NodeReal API key also works.
function normalize(raw) {
  let v = raw.trim().replace(/^["'<]+|["'>]+$/g, '');
  if (!v) return null;
  const ws = v.match(/^wss:\/\/([^/]*nodereal\.io)\/ws\/v1\/([A-Za-z0-9]+)/);
  if (ws) return `https://bsc-mainnet.nodereal.io/v1/${ws[2]}`;
  if (/^[A-Za-z0-9]{16,}$/.test(v)) return `https://bsc-mainnet.nodereal.io/v1/${v}`;
  if (!/^https?:\/\//.test(v) && /\./.test(v)) v = 'https://' + v;
  try { return new URL(v).toString().replace(/\/$/, ''); } catch { return null; }
}

const rawSecret = process.env.BSC_RPCS || '';
export const RPCS = rawSecret.split(/[\s,]+/).map(normalize).filter(Boolean);
if (rawSecret && !RPCS.length) {
  // Describe the shape only, never the value.
  console.log(`BSC_RPCS is set (${rawSecret.length} characters) but holds no usable link; falling back to public endpoints.`);
}
if (RPCS.length === 0) RPCS.push(...DEFAULT_RPCS);

let cursor = 0;
let id = 1;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dead = new Set(); // endpoints out of free quota for this run

export const stats = { calls: 0, retries: 0, splits: 0, dead: [] };
// Never print a full endpoint URL: a paid or keyed URL carries its API key.
export const host = (u) => { try { return new URL(u).host; } catch { return 'endpoint'; } };

async function post(url, body) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45_000),
  });
  if (res.status === 429) { await sleep(3000); throw new Error(`rate limited (429) by ${host(url)}`); }
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${host(url)}`);
  return res.json();
}

const QUOTA = /usage limit|upgrade|credits|quota|plan|api key|unauthori[sz]ed|forbidden|HTTP 40[13]|ENOTFOUND|ECONNREFUSED|certificate/i;

function nextUrl() {
  const live = RPCS.filter((u) => !dead.has(u));
  if (!live.length) throw new Error('Every BNB data endpoint is out of free quota for now. Try again later or add one in the BSC_RPCS secret.');
  return live[cursor++ % live.length];
}

// One call to one endpoint.
async function once(url, method, params) {
  stats.calls++;
  const out = await post(url, { jsonrpc: '2.0', id: id++, method, params });
  if (out.error) throw new Error(out.error.message || JSON.stringify(out.error));
  return out.result;
}

function markIfDead(url, e) {
  const msg = String(e.message) + ' ' + String(e.cause?.code || e.cause?.message || '');
  if (QUOTA.test(msg) && !dead.has(url)) {
    dead.add(url);
    stats.dead.push(host(url));
    console.log(`dropping ${host(url)}: ${msg.replaceAll(url, host(url)).slice(0, 120)}`);
  }
}

export async function rpc(method, params, { tries = 16 } = {}) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    const url = nextUrl();
    try {
      return await once(url, method, params);
    } catch (e) {
      lastErr = e;
      markIfDead(url, e);
      stats.retries++;
      await sleep(Math.min(8000, 300 * 2 ** Math.min(i, 5)));
    }
  }
  throw lastErr;
}

const hex = (n) => '0x' + BigInt(n).toString(16);

// eth_getLogs over [from, to]. Tries every live endpoint; if all refuse,
// the range is probably too big for them, so split it in half.
export async function getLogs(filter, from, to, depth = 0) {
  const params = [{ ...filter, fromBlock: hex(from), toBlock: hex(to) }];
  let lastErr;
  for (let round = 0; round < 2; round++) {
    const live = RPCS.filter((u) => !dead.has(u));
    if (!live.length) throw new Error('Every BNB data endpoint is out of free quota for now.');
    for (let k = 0; k < live.length; k++) {
      const url = nextUrl();
      try {
        return await once(url, 'eth_getLogs', params);
      } catch (e) {
        lastErr = e;
        markIfDead(url, e);
        stats.retries++;
      }
    }
    await sleep(1500 * (round + 1));
  }
  if (from >= to || depth > 18) throw lastErr;
  stats.splits++;
  const mid = Math.floor((from + to) / 2);
  const a = await getLogs(filter, from, mid, depth + 1);
  const b = await getLogs(filter, mid + 1, to, depth + 1);
  return a.concat(b);
}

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

// Which of these addresses are contracts? One batched request per 50
// addresses where the endpoint allows it, one by one where it doesn't.
export async function contractSet(addrs) {
  const out = new Set();
  const todo = [...new Set(addrs)];
  for (let i = 0; i < todo.length; i += 50) {
    const chunk = todo.slice(i, i + 50);
    let done = false;
    for (let attempt = 0; attempt < 6 && !done; attempt++) {
      const url = nextUrl();
      try {
        stats.calls++;
        const res = await post(url, chunk.map((a, k) => ({ jsonrpc: '2.0', id: k, method: 'eth_getCode', params: [a, 'latest'] })));
        if (!Array.isArray(res) || res.length !== chunk.length || res.some((r) => r.error)) throw new Error('batch not supported');
        for (const r of res) if (r.result && r.result !== '0x') out.add(chunk[r.id]);
        done = true;
      } catch (e) {
        markIfDead(url, e);
        stats.retries++;
        await sleep(500 * (attempt + 1));
      }
    }
    if (!done) {
      await pool(chunk, 2, async (a) => { if (await isContract(a)) out.add(a); });
    }
  }
  return out;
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
