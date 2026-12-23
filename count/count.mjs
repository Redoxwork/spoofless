// Spoofless history count.
//
// Question: after someone pays on BNB Chain, how often do address-poisoning
// scammers plant a fake copy of the payee's address in the payer's history?
// We compare ordinary public USDT/USDC payments with payments made through
// Hinkal's private pool, using only public on-chain data.
//
// Run: node count/count.mjs   (env vars below tune it)

import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import {
  rpc, getLogs, getLogsChunked, blockNumber, blockTime, contractSet, pool, stats, RPCS, host,
} from './rpc.mjs';

const ENV = (k, d) => (process.env[k] === undefined || process.env[k] === '' ? d : process.env[k]);
const SAMPLE = Number(ENV('SAMPLE', 400));            // public payments to sample
const SLOTS = Number(ENV('SLOTS', 12));               // spread over the last hours
const SLOT_BLOCKS = Number(ENV('SLOT_BLOCKS', 30));   // blocks read per slot
const SPREAD_HOURS = Number(ENV('SPREAD_HOURS', 6));
const MIN_USD = Number(ENV('MIN_USD', 10));
const MAX_USD = Number(ENV('MAX_USD', 500));
const WINDOW_MIN = Number(ENV('WINDOW_MIN', 20));     // paper: most attacks within 20 min
const LOOKBACK_DAYS = Number(ENV('LOOKBACK_DAYS', 30));
const HINKAL_CHUNK = Number(ENV('HINKAL_CHUNK', 50000));
const CONC = Number(ENV('CONCURRENCY', 3));
const OUT = ENV('OUT_DIR', 'results');

const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const USDT = '0x55d398326f99059ff775485246999027b3197955'; // BSC-USD, 18 decimals
const USDC = '0x8ac76a51cc950d9822d68b83fe1ad97b32cd580d'; // 18 decimals
const REAL = new Set([USDT, USDC]);
// Hinkal main pool on BNB Chain, from @hinkal/common deploy data (bnbMainnet).
const HINKAL = '0x7cb60446d7635c68edf1c568cac74a1f98c1cfa4';
const ONE = 10n ** 18n;

const pad = (a) => '0x' + a.slice(2).toLowerCase().padStart(64, '0');
const unpad = (t) => '0x' + t.slice(26).toLowerCase();
const usd = (v) => Number(v / 10n ** 12n) / 1e6; // 18-decimal stablecoin -> float

function parse(log) {
  if (!log.topics || log.topics.length < 3 || log.topics[0] !== TRANSFER) return null;
  let value = 0n;
  try { value = log.data && log.data !== '0x' ? BigInt(log.data.slice(0, 66)) : 0n; } catch { value = 0n; }
  return {
    token: log.address.toLowerCase(),
    from: unpad(log.topics[1]),
    to: unpad(log.topics[2]),
    value,
    block: Number(BigInt(log.blockNumber)),
    tx: log.transactionHash,
  };
}

// Same first 4 and last 4 hex characters, but a different address.
// Chance of that by luck is about 1 in 4 billion.
export function lookalike(a, b) {
  return a !== b && a.slice(2, 6) === b.slice(2, 6) && a.slice(-4) === b.slice(-4);
}

// How many leading and trailing hex characters two addresses share.
export function sharedEnds(a, b) {
  let p = 0, q = 0;
  while (p < 40 && a[2 + p] === b[2 + p]) p++;
  while (q < 40 && a[a.length - 1 - q] === b[b.length - 1 - q]) q++;
  return [p, q];
}

// Self-attack: near-fakes our 4+4 rule would let through (3+ shared at each end, but not 4+4).
function nearMisses(payee, payer, logs, start, W) {
  const out = [];
  for (const t of logs) {
    if (t.block <= start || t.block > start + W) continue;
    if (t.from !== payer && t.to !== payer) continue;
    const other = t.from === payer ? t.to : t.from;
    if (other === payee) continue;
    const [p, q] = sharedEnds(other, payee);
    if (p >= 3 && q >= 3) out.push({ other, p, q, caught: lookalike(other, payee) });
  }
  return out;
}

// Wider rule: at least 3 shared characters at each end. Chance by luck is about 1 in 16.7 million.
function looseCount(payee, payer, logs, start, W) {
  return nearMisses(payee, payer, logs, start, W).length;
}

function kindOf(t, victim) {
  if (!REAL.has(t.token)) return 'fake_token';
  if (t.value === 0n) return 'zero_value';
  if (t.from !== victim && t.value < 10n * ONE) return 'tiny';
  return t.from === victim ? 'victim_paid_lookalike' : 'other';
}

// All Transfer logs (any token) that touch any of `addrs` in [from, to].
async function touching(addrs, from, to) {
  const topics = addrs.map(pad);
  const [outgoing, incoming] = await Promise.all([
    getLogs({ topics: [TRANSFER, topics] }, from, to),
    getLogs({ topics: [TRANSFER, null, topics] }, from, to),
  ]);
  const seen = new Set();
  const out = [];
  for (const l of outgoing.concat(incoming)) {
    const k = l.transactionHash + ':' + l.logIndex;
    if (seen.has(k)) continue;
    seen.add(k);
    const t = parse(l);
    if (t) out.push(t);
  }
  return out;
}

// Fakes of `payee` that land in `payer`'s history within (start, start+W].
function fakesOf(payee, payer, logs, start, W, spb) {
  const hits = [];
  for (const t of logs) {
    if (t.block <= start || t.block > start + W) continue;
    if (t.from !== payer && t.to !== payer) continue;
    const other = t.from === payer ? t.to : t.from;
    if (lookalike(other, payee)) {
      hits.push({ kind: kindOf(t, payer), block: t.block, sec: Math.round((t.block - start) * spb), tx: t.tx, fake: other });
    }
  }
  hits.sort((a, b) => a.block - b.block);
  return hits;
}

const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const quant = (xs, q) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; };
const pct = (a, b) => (b ? Math.round((1000 * a) / b) / 10 : null);
const csv = (rows) => {
  if (!rows.length) return '';
  const keys = Object.keys(rows[0]);
  const esc = (v) => (v === null || v === undefined ? '' : /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  return [keys.join(','), ...rows.map((r) => keys.map((k) => esc(r[k])).join(','))].join('\n') + '\n';
};

async function main() {
  mkdirSync(OUT, { recursive: true });
  const started = new Date().toISOString();
  console.log('BNB data endpoints:', RPCS.map(host).join(', '));

  const head = await blockNumber();
  const back = 20000;
  const [tHead, tBack] = await Promise.all([blockTime(head), blockTime(head - back)]);
  const spb = (tHead - tBack) / back; // seconds per block
  const W = Math.ceil((WINDOW_MIN * 60) / spb);
  console.log(`head ${head}, ${spb.toFixed(3)} s/block, window ${WINDOW_MIN} min = ${W} blocks`);

  // ---------------- Part A: ordinary public payments ----------------
  const safeEnd = head - W - 100; // every sampled payment has a full window after it
  const spreadBlocks = Math.floor((SPREAD_HOURS * 3600) / spb);
  const perSlot = Math.ceil(SAMPLE / SLOTS);
  const candidates = [];
  const seenPayers = new Set();
  for (let s = 0; s < SLOTS; s++) {
    const end = safeEnd - Math.floor((s * spreadBlocks) / SLOTS);
    const start = end - SLOT_BLOCKS + 1;
    const logs = (await getLogs({ address: [USDT, USDC], topics: [TRANSFER] }, start, end)).map(parse).filter(Boolean);
    let picked = 0;
    for (const t of logs) {
      if (picked >= perSlot * 2) break; // extra, some get dropped as contracts
      const amount = usd(t.value);
      if (amount < MIN_USD || amount > MAX_USD) continue;
      if (t.from === t.to || t.from.startsWith('0x000000') || t.to.startsWith('0x000000')) continue;
      if (seenPayers.has(t.from)) continue;
      seenPayers.add(t.from);
      candidates.push({ ...t, slot: s, amount });
      picked++;
    }
    console.log(`slot ${s}: blocks ${start}-${end}, ${logs.length} transfers, ${picked} candidates`);
  }

  // Keep person-to-person payments: both sides are plain wallets, not contracts.
  const contracts = await contractSet(candidates.flatMap((c) => [c.from, c.to]));
  const flags = candidates.map((c) => !contracts.has(c.from) && !contracts.has(c.to));
  const bySlot = new Map();
  for (let i = 0; i < candidates.length; i++) {
    if (!flags[i]) continue;
    const c = candidates[i];
    const list = bySlot.get(c.slot) || [];
    if (list.length < perSlot) list.push(c);
    bySlot.set(c.slot, list);
  }
  const sample = [...bySlot.values()].flat();
  console.log(`public sample: ${sample.length} wallet-to-wallet payments`);

  const publicRows = [];
  const near = [];
  const groups = [];
  for (const list of bySlot.values()) for (let i = 0; i < list.length; i += 40) groups.push(list.slice(i, i + 40));
  await pool(groups, CONC, async (g) => {
    const lo = Math.min(...g.map((c) => c.block));
    const hi = Math.max(...g.map((c) => c.block));
    const logs = await touching(g.map((c) => c.from), lo + 1, hi + W);
    for (const c of g) {
      const hits = fakesOf(c.to, c.from, logs, c.block, W, spb);
      for (const n of nearMisses(c.to, c.from, logs, c.block, W)) near.push({ ...n, payment: c.tx });
      publicRows.push({
        payer: c.from, payee: c.to, token: c.token === USDT ? 'USDT' : 'USDC', amount: c.amount,
        block: c.block, tx: c.tx, fakes: hits.length, fakes_wider_rule: looseCount(c.to, c.from, logs, c.block, W),
        first_fake_sec: hits[0]?.sec ?? null, first_fake_kind: hits[0]?.kind ?? null, first_fake_tx: hits[0]?.tx ?? null, first_fake: hits[0]?.fake ?? null, all_fakes: hits.map((h) => `${h.fake}|${h.sec}|${h.kind}`).join(' '),
        kinds: [...new Set(hits.map((h) => h.kind))].join('|'),
      });
    }
  });

  // Save Part A now, so a data outage in Part B can't lose it.
  {
    const hitA = publicRows.filter((r) => r.fakes > 0);
    writeFileSync(`${OUT}/public_payments.csv`, csv(publicRows));
    writeFileSync(`${OUT}/public_partial.json`, JSON.stringify({
      payments: publicRows.length, payee_faked: hitA.length, payee_faked_pct: pct(hitA.length, publicRows.length),
      median_seconds_to_first_fake: median(hitA.map((r) => r.first_fake_sec)), window_minutes: WINDOW_MIN, seconds_per_block: spb,
    }, null, 2) + '\n');
    console.log(`public: ${hitA.length} of ${publicRows.length} payments had the payee faked within ${WINDOW_MIN} min`);
  }

  // ---------------- Part B: payments through Hinkal ----------------
  const fromBlock = Math.max(1, head - Math.floor((LOOKBACK_DAYS * 86400) / spb));
  const hEnd = head - W - 100;
  console.log(`Hinkal pool scan: blocks ${fromBlock}-${hEnd}`);
  const ins = (await getLogsChunked({ address: [USDT, USDC], topics: [TRANSFER, null, pad(HINKAL)] }, fromBlock, hEnd, HINKAL_CHUNK)).map(parse).filter(Boolean);
  const outs = (await getLogsChunked({ address: [USDT, USDC], topics: [TRANSFER, pad(HINKAL)] }, fromBlock, hEnd, HINKAL_CHUNK)).map(parse).filter(Boolean);
  const deposits = ins.filter((t) => t.value >= ONE);
  const withdrawals = outs.filter((t) => t.value >= ONE);
  console.log(`Hinkal: ${deposits.length} deposits, ${withdrawals.length} withdrawals in ${LOOKBACK_DAYS} days`);

  // Who paid whom? Hinkal hides this; we try to guess it the way an outsider
  // would (same token, similar amount, deposit up to a day earlier). Pairs we
  // can guess are a privacy limit, and they give us payer->payee links to test.
  const day = Math.ceil(86400 / spb);
  const pairs = [];
  for (const w of withdrawals) {
    const max = w.value + w.value / 100n + 2n * ONE;
    const cands = deposits.filter((d) => d.token === w.token && d.block < w.block && d.block >= w.block - day && d.value >= w.value && d.value <= max);
    if (!cands.length) continue;
    cands.sort((a, b) => (a.value - w.value === b.value - w.value ? b.block - a.block : a.value - w.value < b.value - w.value ? -1 : 1));
    pairs.push({ w, d: cands[0], candidates: cands.length });
  }

  const pairRows = await pool(pairs, CONC, async ({ w, d, candidates: n }) => {
    const logs = await touching([d.from], d.block + 1, w.block + W);
    const afterDeposit = fakesOf(w.to, d.from, logs, d.block, W, spb);
    const afterPayout = fakesOf(w.to, d.from, logs, w.block, W, spb);
    const all = [...afterDeposit, ...afterPayout];
    // Did the payer also pay the payee in public around the same time?
    // Then a fake would come from that public payment, not from Hinkal.
    const directPublic = logs.some((t) => REAL.has(t.token) && t.value > 0n && ((t.from === d.from && t.to === w.to) || (t.from === w.to && t.to === d.from)));
    return {
      payer: d.from, payee: w.to, token: w.token === USDT ? 'USDT' : 'USDC', amount: usd(w.value),
      deposit_tx: d.tx, payout_tx: w.tx, minutes_between: Math.round(((w.block - d.block) * spb) / 60),
      matching_deposits: n, fakes_of_payee: all.length,
      fakes_wider_rule: looseCount(w.to, d.from, logs, d.block, W) + looseCount(w.to, d.from, logs, w.block, W), first_fake_tx: all[0]?.tx ?? null,
      also_paid_in_public: directPublic, first_fake_sec_after_payout: afterPayout[0]?.sec ?? null, first_fake_sec_after_deposit: afterDeposit[0]?.sec ?? null,
    };
  });

  // Do scammers fake Hinkal's own address instead? Count fakes of the pool
  // that land in depositors' histories within the window after each deposit.
  const depRows = await pool(deposits, CONC, async (d) => {
    const logs = await touching([d.from], d.block + 1, d.block + W);
    const hits = fakesOf(HINKAL, d.from, logs, d.block, W, spb);
    return { payer: d.from, token: d.token === USDT ? 'USDT' : 'USDC', amount: usd(d.value), block: d.block, tx: d.tx, fakes_of_hinkal: hits.length, first_fake_tx: hits[0]?.tx ?? null };
  });

  // Where do fakes of Hinkal payees go? Often to the pool itself, which no one copies from.
  const poolLogs = (await getLogsChunked({ topics: [TRANSFER, pad(HINKAL)] }, fromBlock, hEnd, HINKAL_CHUNK))
    .concat(await getLogsChunked({ topics: [TRANSFER, null, pad(HINKAL)] }, fromBlock, hEnd, HINKAL_CHUNK))
    .map(parse).filter(Boolean);
  const payees = new Set(withdrawals.map((w) => w.to));
  let fakesAtPool = 0;
  for (const t of poolLogs) {
    const other = t.from === HINKAL ? t.to : t.from;
    for (const p of payees) if (lookalike(other, p)) { fakesAtPool++; break; }
  }

  // ---------------- Summary ----------------
  const hit = publicRows.filter((r) => r.fakes > 0);
  const secs = hit.map((r) => r.first_fake_sec);
  const kinds = {};
  for (const r of hit) kinds[r.first_fake_kind] = (kinds[r.first_fake_kind] || 0) + 1;
  const pairHit = pairRows.filter((r) => r.fakes_of_payee > 0);
  const unique = pairRows.filter((r) => r.matching_deposits === 1).length;
  const depHit = depRows.filter((r) => r.fakes_of_hinkal > 0);

  const summary = {
    run_started: started,
    run_finished: new Date().toISOString(),
    head_block: head,
    seconds_per_block: Number(spb.toFixed(3)),
    window_minutes: WINDOW_MIN,
    lookalike_rule: 'same first 4 and last 4 hex characters, different address',
    public: {
      payments: publicRows.length,
      amount_range_usd: [MIN_USD, MAX_USD],
      payee_faked: hit.length,
      payee_faked_pct: pct(hit.length, publicRows.length),
      median_seconds_to_first_fake: median(secs),
      quartile_seconds_to_first_fake: secs.length ? [quant(secs, 0.25), quant(secs, 0.75)] : null,
      median_amount_usd: median(publicRows.map((r) => r.amount)),
      first_fake_kinds: kinds,
      examples: [...hit].sort((a, b) => b.fakes - a.fakes).slice(0, 12).map((r) => ({ fakes: r.fakes, all_fakes: r.all_fakes, payer: r.payer, payee: r.payee, fake: r.first_fake, amount: r.amount, token: r.token, payment_tx: r.tx, first_fake_tx: r.first_fake_tx, kind: r.first_fake_kind, seconds: r.first_fake_sec })),
    },
    hinkal: {
      pool: HINKAL,
      lookback_days: LOOKBACK_DAYS,
      deposits: deposits.length,
      withdrawals: withdrawals.length,
      payouts_matched_to_a_deposit: pairRows.length,
      payouts_with_one_matching_deposit: unique,
      median_amount_usd: median(pairRows.map((r) => r.amount)),
      median_minutes_deposit_to_payout: median(pairRows.map((r) => r.minutes_between)),
      payee_faked_in_payer_history: pairHit.length,
      faked_examples: pairHit.slice(0, 5).map((r) => ({ also_paid_in_public: r.also_paid_in_public, after_payout_sec: r.first_fake_sec_after_payout, after_deposit_sec: r.first_fake_sec_after_deposit, payer: r.payer, payee: r.payee, deposit_tx: r.deposit_tx, payout_tx: r.payout_tx, first_fake_tx: r.first_fake_tx, matching_deposits: r.matching_deposits, minutes_between: r.minutes_between })),
      payee_faked_pct: pct(pairHit.length, pairRows.length),
      depositors_sent_fakes_of_hinkal: depHit.length,
      depositors_sent_fakes_of_hinkal_pct: pct(depHit.length, depRows.length),
      fakes_of_payees_sent_to_pool: fakesAtPool,
    },
    wider_rule: {
      rule: 'at least 3 shared characters at each end, different address',
      public_payee_faked: publicRows.filter((r) => r.fakes_wider_rule > 0).length,
      public_payments: publicRows.length,
      hinkal_payee_faked: pairRows.filter((r) => r.fakes_wider_rule > 0).length,
      hinkal_payee_faked_not_paid_in_public: pairRows.filter((r) => r.fakes_wider_rule > 0 && !r.also_paid_in_public).length,
      hinkal_payouts: pairRows.length,
      hinkal_payouts_not_paid_in_public: pairRows.filter((r) => !r.also_paid_in_public).length,
    },
    self_attack: (() => {
      const uniq = new Map();
      for (const n of near) uniq.set(n.payment + n.other, n);
      const all = [...uniq.values()];
      const missed = all.filter((n) => !n.caught);
      const ends = {};
      for (const n of all.filter((x) => x.caught)) { const k = `${Math.min(n.p, 9)}+${Math.min(n.q, 9)}`; ends[k] = (ends[k] || 0) + 1; }
      return {
        rule: 'near-fake = shares at least 3 characters at each end with the payee; our rule needs 4 and 4',
        near_fakes: all.length,
        caught_by_rule: all.length - missed.length,
        missed_by_rule: missed.length,
        missed_examples: missed.slice(0, 10).map((n) => ({ payment_tx: n.payment, near_fake: n.other, shared_start: n.p, shared_end: n.q })),
        shared_ends_of_caught_fakes: ends,
      };
    })(),
    rpc: stats,
  };

  writeFileSync(`${OUT}/summary.json`, JSON.stringify(summary, null, 2) + '\n');
  writeFileSync(`${OUT}/public_payments.csv`, csv(publicRows));
  writeFileSync(`${OUT}/hinkal_pairs.csv`, csv(pairRows));
  writeFileSync(`${OUT}/hinkal_deposits.csv`, csv(depRows));
  console.log(JSON.stringify(summary, null, 2));

  if (process.env.GITHUB_STEP_SUMMARY) {
    const s = summary;
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, [
      '## Spoofless history count',
      '',
      `| | Public payments | Hinkal payments |`,
      `|---|---|---|`,
      `| Payments checked | ${s.public.payments} | ${s.hinkal.payouts_matched_to_a_deposit} |`,
      `| Payee's address faked in payer's history within ${WINDOW_MIN} min | ${s.public.payee_faked} (${s.public.payee_faked_pct}%) | ${s.hinkal.payee_faked_in_payer_history} (${s.hinkal.payee_faked_pct}%) |`,
      '',
      `Median time to first fake (public): ${s.public.median_seconds_to_first_fake} s`,
      `Hinkal depositors sent fakes of the pool address: ${s.hinkal.depositors_sent_fakes_of_hinkal} of ${s.hinkal.deposits}`,
      `Hinkal payouts with exactly one matching deposit (privacy limit): ${s.hinkal.payouts_with_one_matching_deposit} of ${s.hinkal.payouts_matched_to_a_deposit}`,
      '',
    ].join('\n'));
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
