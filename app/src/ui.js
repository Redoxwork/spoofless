// Small DOM + formatting helpers. No framework.
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---- BscScan links (every transaction and address gets one) ----
export const BSCSCAN = 'https://bscscan.com';
export const txUrl = (hash) => `${BSCSCAN}/tx/${hash}`;
export const addrUrl = (a) => `${BSCSCAN}/address/${a}`;
export function scanLink(hash, label = 'BscScan') {
  return h('a', { class: 'scan-link', href: txUrl(hash), target: '_blank', rel: 'noopener noreferrer', 'aria-label': `Open transaction ${hash} on BscScan` },
    h('span', { html: ICON.external }), label);
}
export const shortHash = (x) => `${x.slice(0, 10)}...${x.slice(-7)}`;

// Full address, never shortened: groups of 4 with the first and last group bold.
export function addrChunks(addr, { diffWith = null, mark = false } = {}) {
  const a = addr.toLowerCase();
  const wrap = h('span', { class: 'addr', 'aria-label': addr });
  wrap.append(h('span', { class: 'addr-0x' }, '0x'));
  const body = a.slice(2);
  for (let g = 0; g < 10; g++) {
    const grp = h('span', { class: 'addr-g' + (g === 0 || g === 9 ? ' addr-end' : '') });
    for (let i = 0; i < 4; i++) {
      const idx = 2 + g * 4 + i;
      const ch = a[idx];
      const differs = diffWith && diffWith.toLowerCase()[idx] !== ch;
      grp.append(differs ? h('span', { class: mark ? 'addr-diff' : 'addr-diff-quiet', style: `--i:${g * 4 + i}` }, ch) : ch);
    }
    wrap.append(grp);
  }
  return wrap;
}

export const fmtUsd = (n, d = 2) => Number(n).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
// Amount in a coin: dollars-coins to the cent, BNB to 6 decimals.
export const fmtAmt = (n, tok) => tok === 'BNB' ? Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 6 }) : fmtUsd(n);
export const mmss = (s) => (s >= 60 ? `${Math.floor(s / 60)}m ${String(Math.round(s % 60)).padStart(2, '0')}s` : `${Math.round(s)}s`);
export const timeOf = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
// "Today" / "Tomorrow" / "Dec 25" for a time, from the viewer's own clock.
export function dayOf(ms, now = Date.now()) {
  const d = new Date(ms), t = new Date(now), y = new Date(now + 86400000);
  if (d.toDateString() === t.toDateString()) return 'Today';
  if (d.toDateString() === y.toDateString()) return 'Tomorrow';
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}
// "in 3 hours", "in 45 min"
export function fromNow(ms, now = Date.now()) {
  const m = Math.max(1, Math.round((ms - now) / 60000));
  if (m < 60) return `in ${m} min`;
  const hrs = m / 60;
  return `in ${hrs < 10 && m % 60 ? hrs.toFixed(1).replace('.0', '') : Math.round(hrs)} hour${Math.round(hrs) === 1 ? '' : 's'}`;
}
export const dateOf = (ms) => new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric' });

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---- toast ----
export function toast(msg, kind = '') {
  let box = $('#toasts');
  if (!box) { box = h('div', { id: 'toasts', 'aria-live': 'polite' }); document.body.append(box); }
  const t = h('div', { class: 'toast ' + kind, role: 'status' }, msg);
  box.append(t);
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 300); }, 3800);
}

export async function copy(text, what = 'Copied') {
  try { await navigator.clipboard.writeText(text); toast(what); } catch { toast('Copy failed. Long-press to copy instead.', 'bad'); }
}

// Count a number up once when it scrolls into view. A number that leaves the page before it was
// ever seen (a page switch) has its watcher dropped, so watchers never pile up.
const waiting = new Map();
addEventListener('hashchange', () => setTimeout(() => { for (const [io, el] of waiting) if (!el.isConnected) { io.disconnect(); waiting.delete(io); } }, 0));
export function countUp(el, to, { decimals = 0, suffix = '' } = {}) {
  const show = (v) => { el.textContent = v.toFixed(decimals) + suffix; };
  if (reducedMotion()) return show(to);
  show(0);
  const io = new IntersectionObserver((ents) => {
    if (!ents.some((e) => e.isIntersecting)) return;
    io.disconnect(); waiting.delete(io);
    const t0 = performance.now(), dur = 900;
    const step = (t) => { const k = Math.min(1, (t - t0) / dur); show(to * (1 - (1 - k) ** 3)); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
  io.observe(el); waiting.set(io, el);
}

// ---- icons (inline SVG, stroke = currentColor) ----
const s = (d, extra = '') => `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${d}</svg>`;
export const ICON = {
  wallet: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7.5A2.5 2.5 0 0 1 6.5 5H18v3"/><rect x="4" y="8" width="16" height="11" rx="2.5"/><circle cx="16" cy="13.5" r="1.2" fill="currentColor" stroke="none"/></svg>',
  chevron: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
  clock: s('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>'),
  shield: s('<path d="M12 3.5 5 6.2v5.3c0 4.4 3 7.6 7 9 4-1.4 7-4.6 7-9V6.2z"/><path d="m9 12 2 2 4-4"/>'),
  coin: s('<circle cx="12" cy="12" r="8.5"/><path d="M9.5 9.5h3.2a1.6 1.6 0 0 1 0 3.2H10.5h2.6a1.6 1.6 0 0 1 0 3.2H9.5M11 8v1.5M11 16v1.5"/>'),
  feather: s('<path d="M19 5c-6 0-11 4.5-11 11v3"/><path d="M8 16h6M19 5c0 6-3.5 10-9 11"/>'),
  zero: s('<ellipse cx="12" cy="12" rx="5.5" ry="8"/><path d="m7.5 17 9-10"/>'),
  tick: s('<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.8 2.8L16.5 9.5"/>'),
  arrow: s('<path d="M5 12h14M13 6l6 6-6 6"/>'),
  link: s('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>'),
  pay: s('<circle cx="12" cy="12" r="9"/><path d="M9 15l6-6M10 9h5v5"/>'),
  scan: s('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4.5"/><path d="M12 12l5.5-5.5"/>'),
  activity: s('<path d="M9 7h11M9 12h11M9 17h11"/><circle cx="4.5" cy="7" r="1" fill="currentColor"/><circle cx="4.5" cy="12" r="1" fill="currentColor"/><circle cx="4.5" cy="17" r="1" fill="currentColor"/>'),
  proof: s('<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 12.5l2 2 4-4.5"/>'),
  gear: s('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1A2 2 0 1 1 4.3 17l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1A2 2 0 1 1 7 4.3l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1A2 2 0 1 1 19.7 7l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  external: s('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>', 'width="14" height="14"'),
  copy: s('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>', 'width="16" height="16"'),
  check: s('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  back: s('<path d="M15 6l-6 6 6 6"/>'),
  plus: s('<path d="M12 5v14M5 12h14"/>', 'width="16" height="16"'),
  warn: s('<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.5"/>'),
};

export const LOGO = `<svg class="logo-mark" viewBox="0 0 100 100" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="9"><path d="M38 34.5H28a15.5 15.5 0 0 0 0 31h10"/><path d="M62 34.5h10a15.5 15.5 0 0 1 0 31H62"/></g><rect x="20" y="44" width="12" height="12" rx="6" fill="currentColor"/><rect x="68" y="44" width="12" height="12" rx="6" fill="currentColor"/><g fill="#F0B90B"><circle cx="43" cy="50" r="2.6"/><circle cx="50" cy="50" r="2.6"/><circle cx="57" cy="50" r="2.6"/></g></svg>`;
