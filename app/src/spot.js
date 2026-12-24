// Home hero: "Spot the fake". A real wallet from our Dec 23 count, its real payee and the three
// look-alike addresses scammers planted after the payment. The visitor guesses, then sees the
// fakes revealed (with BscScan links), then the same payment through Spoofless.
import { h, ICON, txUrl, addrUrl, reducedMotion } from './ui.js';
import { HINKAL_POOL } from './privateSend.js';

const HEX = '0123456789abcdef';
const rnd = () => HEX[(Math.random() * 16) | 0];
const after = (s) => (s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`) + ' after the payment';
const link = (href, label) => h('a', { class: 'scan-link', href, target: '_blank', rel: 'noopener noreferrer' }, h('span', { html: ICON.external }), label);

// The example's fakes, one entry per distinct address, with the first time each one showed up.
function fakesOf(x) {
  const seen = new Map();
  for (const f of x.all_fakes.split(' ')) {
    const [addr, sec, kind] = f.split('|');
    if (!seen.has(addr)) seen.set(addr, { addr, sec: Number(sec), kind });
  }
  return [...seen.values()].slice(0, 3);
}

// One address, drawn as 0x + head + 32 middle characters + tail, each character its own span.
function addrEl(a) {
  a = a.toLowerCase();
  const cs = [...a.slice(2)].map((ch, i) => h('span', { class: 'c', style: `--i:${i}`, 'data-ch': ch }, ch));
  const el = h('span', { class: 'sf-addr', 'aria-hidden': 'true' }, h('span', { class: 'sf-0x' }, '0x'),
    h('span', { class: 'sf-head' }, ...cs.slice(0, 4)), h('span', { class: 'sf-mid' }, ...cs.slice(4, 36)), h('span', { class: 'sf-tail' }, ...cs.slice(36)));
  el.chars = cs;
  return el;
}

// Rows arrive like a wallet feed: characters start as random hex, the start and end settle first, the middle last.
function decode(rows, still) {
  if (still) return Promise.resolve();
  const t0 = performance.now();
  const plan = rows.flatMap((el, r) => el.chars.map((c, i) => {
    const edge = i < 4 || i >= 36;
    return { c, at: r * 140 + (edge ? 220 + Math.random() * 160 : 420 + (i - 4) * 16 + Math.random() * 220) };
  }));
  plan.forEach(({ c }) => { c.textContent = rnd(); c.classList.add('busy'); });
  return new Promise((done) => {
    let last = 0;
    const tick = (now) => {
      const t = now - t0;
      let left = 0;
      const swap = now - last > 45;
      for (const p of plan) {
        if (p.done) continue;
        if (t >= p.at) { p.done = true; p.c.textContent = p.c.dataset.ch; p.c.classList.remove('busy'); } else { left++; if (swap) p.c.textContent = rnd(); }
      }
      if (swap) last = now;
      if (left) requestAnimationFrame(tick); else done();
    };
    requestAnimationFrame(tick);
  });
}

const wait = (ms, still) => new Promise((r) => setTimeout(r, still ? 0 : ms));

export function spotFake(x) {
  const fakes = fakesOf(x);
  const box = h('div', { class: 'card sf' });
  // One watcher for the card's life: it starts the feed when the card is first seen, and pauses the
  // idle wave while the card is off screen so nothing animates where no one can see it.
  if ('IntersectionObserver' in window) {
    box.io = new IntersectionObserver((es) => {
      const e = es[es.length - 1];
      box.visible = e.isIntersecting && e.intersectionRatio >= 0.3;
      box.classList.toggle('off', !e.isIntersecting);
      if (box.visible && box.onSeen) { const f = box.onSeen; box.onSeen = null; requestAnimationFrame(f); }
    }, { threshold: [0, 0.3] });
    box.io.observe(box);
  }
  box.stop = () => { box.run = -1; box.onSeen = null; box.io?.disconnect(); };
  play(box, x, fakes);
  return box;
}

function play(box, x, fakes) {
  if (box.run === -1) return;
  const run = box.run = (box.run || 0) + 1; // a newer play (or leaving Home) makes older steps stop
  const live = () => box.run === run;
  const still = reducedMotion();
  const real = { addr: x.payee, real: true };
  // A fixed order so every visit is the same puzzle; the real one is third.
  const items = [fakes[0], fakes[2] || fakes[1], real, fakes[1]].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i);
  const say = h('p', { class: 'sf-say', 'aria-live': 'polite' }, `They paid ${x.amount} ${x.token} to one of these. Which one?`);
  const list = h('div', { class: 'sf-list', role: 'group', 'aria-label': 'Four addresses from this wallet\'s history' });
  const foot = h('div', { class: 'sf-foot' });
  let picked = false;
  const rows = items.map((it, n) => {
    const a = addrEl(it.addr);
    const btn = h('button', { class: 'sf-row', type: 'button', disabled: true, 'aria-label': `Address ${n + 1}: ${it.addr}` },
      h('span', { class: 'sf-meta' }, 'Sent to'), a, h('span', { class: 'sf-mark', 'aria-hidden': 'true' }));
    const tag = h('div', { class: 'sf-after' });
    const item = h('div', { class: 'sf-item', style: `--n:${n}` }, btn, tag);
    btn.addEventListener('click', () => { if (!picked) { picked = true; reveal(it); } });
    return { it, a, btn, tag, item };
  });
  list.append(...rows.map((r) => r.item));
  box.className = 'card sf' + (still ? ' still' : '');
  box.replaceChildren(
    h('div', { class: 'sf-top' }, h('p', { class: 'label', style: 'margin:0' }, 'A real BNB wallet, Dec 23'), link(addrUrl(x.payer), 'This wallet on BscScan')),
    say, list, foot);
  // Start when the card is on screen (on a phone it sits below the headline), so the feed is seen arriving.
  const begin = () => {
    box.classList.add('in');
    decode(rows.map((r) => r.a), still).then(() => {
      if (!live()) return;
      rows.forEach((r) => { r.btn.disabled = false; });
      box.classList.add('waiting');
    });
  };
  if (still || !box.io || box.visible) begin(); else box.onSeen = begin;

  async function reveal(choice) {
    box.classList.remove('waiting');
    box.classList.add('revealed');
    rows.forEach((r) => { r.btn.disabled = true; r.btn.setAttribute('aria-pressed', String(r.it === choice)); });
    say.replaceChildren(choice.real
      ? h('span', {}, h('b', {}, 'You spotted it. '), 'Here is what the other three were.')
      : h('span', { class: 'bad' }, h('b', {}, 'That one is a fake. '), `Scammers planted it ${after(choice.sec)}.`));
    const realChars = x.payee.toLowerCase().slice(2);
    rows.forEach((r, ri) => {
      r.item.classList.add(r.it.real ? 'is-real' : 'is-fake');
      if (r.it.real) {
        r.tag.replaceChildren(h('span', { class: 'sf-chip ok' }, 'The real payee'), link(txUrl(x.payment_tx), 'The payment on BscScan'));
      } else {
        let k = 0;
        r.a.chars.forEach((c, i) => {
          if (i < 4 || i >= 36) { c.classList.add('same'); return; }
          if (c.dataset.ch !== realChars[i]) { c.style.setProperty('--d', `${ri * 90 + k++ * 14}ms`); c.classList.add('flip'); }
        });
        const tx = r.it.addr.toLowerCase() === x.fake.toLowerCase() ? x.first_fake_tx : null;
        r.tag.replaceChildren(h('span', { class: 'sf-chip bad' }, `Fake, ${after(r.it.sec)}`), tx ? link(txUrl(tx), 'The fake on BscScan') : link(addrUrl(r.it.addr), 'The fake on BscScan'));
      }
    });
    await wait(900, still);
    if (!live()) return;
    foot.replaceChildren(
      h('p', { class: 'small muted', style: 'margin:0' }, 'Same start, same end. Only the middle differs, and wallets hide the middle.'),
      h('div', { class: 'sf-actions' }, h('button', { class: 'btn primary', type: 'button', onclick: (e) => { e.currentTarget.disabled = true; spoofless(); } }, 'Now pay through Spoofless'),
        h('button', { class: 'linkbtn', type: 'button', onclick: () => play(box, x, fakes) }, 'Play again')));
    foot.classList.add('show');
  }

  async function spoofless() {
    box.classList.add('passing');
    say.replaceChildren(h('b', {}, 'The same payment through Spoofless.'));
    foot.classList.remove('show');
    await wait(620, still);
    if (!live()) return;
    const a = addrEl(HINKAL_POOL);
    const row = h('div', { class: 'sf-item is-pool' },
      h('div', { class: 'sf-row' }, h('span', { class: 'sf-meta' }, 'Deposit into the Hinkal pool'), a, h('span', { class: 'sf-mark', 'aria-hidden': 'true' })),
      h('div', { class: 'sf-after' }, h('span', { class: 'sf-chip ok' }, 'All your history shows'), link(addrUrl(HINKAL_POOL), 'Hinkal pool on BscScan')));
    list.replaceChildren(row);
    box.classList.remove('passing', 'revealed');
    await decode([a], still);
    if (!live()) return;
    row.classList.add('settled');
    say.replaceChildren(h('b', {}, 'With Spoofless there\'s nothing to spot.'));
    foot.replaceChildren(
      h('p', { class: 'small muted', style: 'margin:0' }, 'Hinkal pays them from its own pool. The person you paid never shows in your history, so there is no address to fake.'),
      h('div', { class: 'sf-actions' }, h('a', { class: 'btn primary', href: '#/pay' }, 'Try Spoofless'), h('button', { class: 'linkbtn', type: 'button', onclick: () => play(box, x, fakes) }, 'Play again')));
    foot.classList.add('show');
  }
}
