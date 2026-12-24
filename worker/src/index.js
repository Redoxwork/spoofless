// Spoofless read-only BNB Chain gateway.
// Passes a short list of read calls from the Spoofless site to a private BNB node, so the site can
// read chain history without the node's key ever reaching the browser. It cannot send or sign anything.

const ORIGINS = new Set(['https://redoxwork.github.io']);
const USDT = '0x55d398326f99059ff775485246999027b3197955';
const USDC = '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d';
const BALANCE_OF = '0x70a08231';
const ALLOWANCE = '0xdd62ed3e';
// Hinkal's deposit contract on BNB Chain (DepositOnChainUtxos, from @hinkal/common deploy data): the only spender we read allowances for.
const DEPOSIT_SPENDER = '0000000000000000000000005c678009c53b154de1bae9a0b6dae5eb9ce902b0';
const MAX_SPAN = 50000;        // blocks per log search
const MAX_BODY = 4096;         // bytes
const PER_MIN = 300;           // requests per visitor per minute (per edge server)

const hits = new Map();
function limited(ip) {
  const now = Date.now();
  let h = hits.get(ip);
  if (!h || now - h.t > 60000) { h = { t: now, n: 0 }; hits.set(ip, h); }
  h.n++;
  if (hits.size > 5000) for (const [k, v] of hits) if (now - v.t > 60000) hits.delete(k);
  return h.n > PER_MIN;
}

const isHex = (v) => typeof v === 'string' && /^0x[0-9a-fA-F]+$/.test(v);
const isAddr = (v) => typeof v === 'string' && /^0x[0-9a-fA-F]{40}$/.test(v);
const isTopic = (v) => v === null || (typeof v === 'string' && /^0x[0-9a-fA-F]{64}$/.test(v)) || (Array.isArray(v) && v.length <= 4 && v.every((x) => typeof x === 'string' && /^0x[0-9a-fA-F]{64}$/.test(x)));

// Returns an error message, or '' when the call is allowed.
export function check(m, p) {
  if (!Array.isArray(p)) return 'params must be a list';
  switch (m) {
    case 'eth_blockNumber': case 'eth_chainId': case 'eth_gasPrice':
      return p.length === 0 ? '' : 'no params expected';
    case 'eth_getBalance':
      return isAddr(p[0]) && p[1] === 'latest' ? '' : 'bad params';
    case 'eth_getTransactionReceipt':
      return typeof p[0] === 'string' && /^0x[0-9a-fA-F]{64}$/.test(p[0]) ? '' : 'bad params';
    case 'eth_getBlockByNumber':
      return (isHex(p[0]) || p[0] === 'latest') && p[1] === false ? '' : 'bad params';
    case 'eth_call': {
      const c = p[0] || {};
      const to = String(c.to || '').toLowerCase();
      if (to !== USDT && to !== USDC) return 'only token balance reads';
      const d = typeof c.data === 'string' ? c.data.toLowerCase() : '';
      const isBalance = d.startsWith(BALANCE_OF) && d.length === 74;
      const isAllowance = d.startsWith(ALLOWANCE) && d.length === 138 && d.slice(74) === DEPOSIT_SPENDER;
      if (!isBalance && !isAllowance) return 'only token balance reads';
      return p[1] === undefined || p[1] === 'latest' ? '' : 'bad block';
    }
    case 'eth_getLogs': {
      const f = p[0];
      if (!f || typeof f !== 'object' || p.length !== 1) return 'bad params';
      if (!isHex(f.fromBlock) || !isHex(f.toBlock)) return 'fromBlock and toBlock must be block numbers';
      const span = parseInt(f.toBlock, 16) - parseInt(f.fromBlock, 16);
      if (span < 0 || span >= MAX_SPAN) return `block range too large: at most ${MAX_SPAN} blocks`;
      if (f.address !== undefined && !(isAddr(f.address) || (Array.isArray(f.address) && f.address.length <= 4 && f.address.every(isAddr)))) return 'bad address';
      if (!Array.isArray(f.topics) || !f.topics.length || f.topics.length > 4 || !f.topics.every(isTopic) || !f.topics[0]) return 'a topic filter is required';
      if (Object.keys(f).some((k) => !['fromBlock', 'toBlock', 'address', 'topics'].includes(k))) return 'bad params';
      return '';
    }
    default:
      return 'method not allowed';
  }
}

const cors = (origin) => ({
  'access-control-allow-origin': origin,
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'content-type',
  'access-control-max-age': '86400',
  vary: 'origin',
});
const json = (body, status, origin) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...cors(origin) } });

export default {
  async fetch(req, env) {
    const origin = req.headers.get('origin') || '';
    if (!ORIGINS.has(origin)) return new Response('forbidden', { status: 403 });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) });
    if (req.method !== 'POST') return json({ error: 'POST only' }, 405, origin);
    if (!env.RPC_URL) return json({ jsonrpc: '2.0', id: null, error: { code: -32000, message: 'gateway not set up' } }, 503, origin);
    if (limited(req.headers.get('cf-connecting-ip') || 'x')) return json({ jsonrpc: '2.0', id: null, error: { code: -32005, message: 'busy: too many requests, slow down' } }, 429, origin);

    const text = await req.text();
    if (text.length > MAX_BODY) return json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'request too large' } }, 413, origin);
    let q;
    try { q = JSON.parse(text); } catch { return json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'bad json' } }, 400, origin); }
    if (!q || Array.isArray(q) || q.jsonrpc !== '2.0') return json({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'one call at a time' } }, 400, origin);
    const id = typeof q.id === 'number' || typeof q.id === 'string' ? q.id : null;
    const why = check(q.method, q.params ?? []);
    if (why) return json({ jsonrpc: '2.0', id, error: { code: -32601, message: why } }, 200, origin);

    let up;
    try {
      up = await fetch(env.RPC_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id, method: q.method, params: q.params ?? [] }),
        signal: AbortSignal.timeout(20000),
      });
    } catch {
      return json({ jsonrpc: '2.0', id, error: { code: -32000, message: 'node timed out' } }, 504, origin);
    }
    // Never pass the node's own error pages through: they can echo the node link.
    let out;
    try { out = await up.json(); } catch { return json({ jsonrpc: '2.0', id, error: { code: -32000, message: `node error ${up.status}` } }, 502, origin); }
    const body = { jsonrpc: '2.0', id };
    if (out && out.error) body.error = { code: out.error.code ?? -32000, message: String(out.error.message || 'node error').slice(0, 200) };
    else body.result = out ? out.result : null;
    return json(body, up.status === 429 ? 429 : 200, origin);
  },
};
