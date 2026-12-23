// Payment modes: how and when Hinkal pays the person.
// What the Hinkal SDK allows (checked in @hinkal/common 0.4.2 and Hinkal's Send docs):
// - one deposit can pay several recipients/amounts, with ONE completion time for the batch
// - Hinkal's own app offers "Now" or a random moment "Within 24h", so we keep delays inside 24 hours.
import { timeOf, dayOf, fromNow } from './ui.js';

export const MODES = {
  instant: { label: 'Instant', meter: 1, privacy: 'Low', why: 'lands in about 2 minutes, but is the easiest to match to your deposit' },
  standard: { label: 'Standard', meter: 2, privacy: 'Good', why: 'a random wait of 2 to 60 minutes, so no one can match your payment to your deposit' },
  delay: { label: 'Schedule', meter: 3, privacy: 'Strong', why: 'you pick when it lands, so the payout is far from your deposit' },
  split: { label: 'Split', meter: 4, privacy: 'Strongest', why: 'paid in 2 unequal parts within the hour, so neither part matches what you deposited' },
};
export const DELAYS = [
  ['at', 'Pick a time'], ['3h', 'In 3 hours'], ['12h', 'In 12 hours'], ['24r', 'Random in 24h'],
];

const MIN = 60000;
// The arrival window, in ms since epoch: { from, to } (equal when fixed).
export function windowFor(mode, opts = {}, now = Date.now()) {
  if (mode === 'instant') return { from: now + 1 * MIN, to: now + 3 * MIN, about: true };
  if (mode === 'delay') {
    if (opts.delay === '3h') return { from: now + 180 * MIN, to: now + 180 * MIN };
    if (opts.delay === '12h') return { from: now + 720 * MIN, to: now + 720 * MIN };
    if (opts.delay === 'at' && opts.at) { const t = Math.min(Math.max(opts.at, now + 5 * MIN), now + 1440 * MIN); return { from: t, to: t }; }
    return { from: now + 5 * MIN, to: now + 1440 * MIN };
  }
  return { from: now + 2 * MIN, to: now + 60 * MIN };
}

// Pick the actual completion time (seconds) for Hinkal, inside the window. Instant sends none.
export function completionFor(mode, opts = {}, now = Date.now()) {
  if (mode === 'instant') return undefined;
  const w = windowFor(mode, opts, now);
  return Math.floor((w.from + Math.random() * (w.to - w.from)) / 1000);
}

// Two unequal parts (between 35% and 65%), in whole cents (or 6 decimals for BNB), adding up exactly.
export function splitParts(amount, dp = 2) {
  const k = 10 ** dp;
  const units = Math.round(Number(amount) * k);
  const a = Math.round(units * (0.35 + Math.random() * 0.3));
  return [(a / k).toFixed(dp), ((units - a) / k).toFixed(dp)];
}

export function etaText(mode, opts = {}, now = Date.now()) {
  const w = windowFor(mode, opts, now);
  if (w.about) return `${dayOf(w.to, now)}, around ${timeOf(w.to)} (in about 2 min)`;
  if (w.from === w.to) return `${dayOf(w.to, now)}, ${timeOf(w.to)} (${fromNow(w.to, now)})`;
  const same = dayOf(w.from, now) === dayOf(w.to, now);
  return `${dayOf(w.from, now)}, ${timeOf(w.from)} to ${same ? '' : dayOf(w.to, now) + ', '}${timeOf(w.to)} (${fromNow(w.from, now).replace('in ', 'in ')} to ${fromNow(w.to, now).replace('in ', '')})`;
}

// The Arrives box: one line ("17:48 to 18:46 today"), the relative wait, and where the
// window sits between now and its latest time (for the thin bar).
const dayWord = (ms, now) => { const d = dayOf(ms, now); return d === 'Today' || d === 'Tomorrow' ? d.toLowerCase() : `on ${d}`; };
export function etaParts(mode, opts = {}, now = Date.now()) {
  const w = windowFor(mode, opts, now);
  const span = Math.max(1, w.to - now);
  const bar = { from: Math.max(0, (w.from - now) / span), fixed: w.from === w.to && !w.about };
  if (w.about) return { main: `around ${timeOf(w.to)} ${dayWord(w.to, now)}`, rel: 'in about 2 min', bar: { from: 0.33, fixed: false }, end: w.to };
  if (w.from === w.to) return { main: `${timeOf(w.to)} ${dayWord(w.to, now)}`, rel: fromNow(w.to, now), bar, end: w.to };
  const same = dayOf(w.from, now) === dayOf(w.to, now);
  return { main: same ? `${timeOf(w.from)} to ${timeOf(w.to)} ${dayWord(w.to, now)}` : `${timeOf(w.from)} ${dayWord(w.from, now)} to ${timeOf(w.to)} ${dayWord(w.to, now)}`,
    rel: `${fromNow(w.from, now)} to ${fromNow(w.to, now).replace('in ', '')}`, bar, end: w.to };
}
