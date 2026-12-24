import { ethers } from 'ethers';
import { h, $, ICON, LOGO, addrChunks, scanLink, txUrl, addrUrl, shortHash, fmtUsd, fmtAmt, mmss, timeOf, dateOf, toast, copy, countUp, reducedMotion } from './ui.js';
import { store, TIMING } from './store.js';
import { MODES, DELAYS, windowFor, completionFor, splitParts, etaText, etaParts } from './modes.js';
import { session, openConnect, switchToBnb, explain, disconnect, onWallet } from './wallet.js';
import { checkPasted, scanWallet, fakesSince, tokenBalance, bnbBalance, networkMeter, head, USDT, lookalike, serverReport, historyRefused, tokenAllowance, txReceipt } from './chain.js';
import { checkRecipient, connectHinkal, sendPrivately, approveForDeposit, waitForPayout, recoverStuck, TOKENS } from './privateSend.js';
import proofData from './data/proof.json';
import RUNS from './data/runs.json';
import { savedFor, savedScan } from './snapshot.js';
import { spotFake } from './spot.js';

const P = proofData.public, HK = proofData.hinkal;
const hinkalAlsoPublic = (HK.faked_examples || []).filter((x) => x.also_paid_in_public).length;
const hinkalOnly = { n: HK.payouts_matched_to_a_deposit - hinkalAlsoPublic, faked: HK.payee_faked_in_payer_history - hinkalAlsoPublic };
const FEE = 0.0025;
const runPct = RUNS.map((r) => (100 * r.public_faked) / r.public_payments).sort((a, b) => a - b);
const RUN_MEDIAN = runPct[Math.floor(runPct.length / 2)], RUN_LOW = runPct[0], RUN_HIGH = runPct[runPct.length - 1];
const WIDE = proofData.wider_rule, SELF = proofData.self_attack;
const DRAFT = 'spoofless.draft';
let hinkal = null; // Hinkal session for this tab

// ---------- shared pieces ----------
function statCard(compact = false) {
  const n1 = h('span', { class: 'stat-num bad' }, '0');
  const n2 = h('span', { class: 'stat-num good' }, '0');
  const card = h('section', { class: 'card stat-card stack', 'aria-label': 'What real BNB data shows' },
    h('p', { class: 'label' }, `${RUNS.length} counts of real BNB payments, ${dateOf(Date.parse(proofData.run_finished))}`),
    h('div', { class: 'stat-row' }, n1,
      h('div', {}, h('p', { class: 'stat-txt' }, h('b', {}, 'of public payments'), ' got a fake copy within 20 minutes'),
        h('p', { class: 'stat-sub' }, `middle of ${RUNS.length} counts, ${Math.round(RUN_LOW)}% to ${Math.round(RUN_HIGH)}%`))),
    h('hr', { class: 'stat-hr' }),
    h('div', { class: 'stat-row' }, n2,
      h('div', {}, h('p', { class: 'stat-txt' }, h('b', {}, 'of payments made only through Hinkal')),
        h('p', { class: 'stat-sub' }, `${hinkalOnly.faked} of ${hinkalOnly.n} got one`))),
    compact ? null : h('div', { class: 'row small' }, h('span', { class: 'muted' }, 'Every pair opens on BscScan.'), h('a', { class: 'scan-link', href: '#/proof' }, 'See the proof')));
  countUp(n1, RUN_MEDIAN, { suffix: '%' });
  countUp(n2, hinkalOnly.n ? (100 * hinkalOnly.faked) / hinkalOnly.n : 0, { suffix: '%' });
  return card;
}

function footer() {
  return h('footer', { class: 'footer' },
    h('div', { class: 'row', style: 'flex-wrap:wrap' }, h('span', { class: 'brand', style: 'color:#fff', html: LOGO.replace('class="logo-mark"', 'class="logo-mark" style="color:#f4ecd6"') + '<span>spoofless</span>' }),
      h('span', { class: 'small', style: 'color:#a8a498' }, 'Private payments on BNB Chain, built on Hinkal.')),
    h('div', { class: 'cols' },
      h('div', {}, h('p', { class: 'label' }, 'Product'), h('a', { href: '#/pay' }, 'Pay'), h('a', { href: '#/scan' }, 'Scan a wallet'), h('a', { href: '#/activity' }, 'Activity'), h('a', { href: '#/settings' }, 'Settings')),
      h('div', {}, h('p', { class: 'label' }, 'Proof'), h('a', { href: '#/proof' }, 'The count'), h('a', { href: '#/proof' }, 'Run it yourself'), h('a', { href: '#/help' }, 'What we can not hide')),
      h('div', {}, h('p', { class: 'label' }, 'More'), h('a', { href: '#/help' }, 'Help'), h('a', { href: 'https://hinkal-team.gitbook.io/hinkal', target: '_blank', rel: 'noopener' }, 'Hinkal docs'), h('a', { href: 'https://bscscan.com', target: '_blank', rel: 'noopener' }, 'BscScan'), h('a', { href: './licenses.txt', target: '_blank', rel: 'noopener' }, 'Licences'))),
    h('p', { class: 'tiny', style: 'margin:0;color:#8f8b80' }, 'No accounts, no cookies, no analytics. Your contacts and activity stay in this browser.'),
    h('div', { class: 'row tiny', style: 'color:#8f8b80;justify-content:flex-end' }, h('a', { href: '#top', onclick: (e) => { e.preventDefault(); scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' }); } }, 'Back to top')));
}

const FAQ = [
  ['My wallet already warns me about fakes. Why this?', 'Wallet warnings check an address after a fake has already reached your history, and mostly only fakes someone has reported. Spoofless pays through Hinkal, so your BscScan history never shows who you paid and scammers have nothing to copy. In our counts, 0 of 71 Hinkal-only payments got a fake.'],
  ['What can people still see?', 'That you deposited into Hinkal, and that Hinkal paid someone. Not that the two are linked. If the amount and time are unusual, someone could guess. That is why Standard pays out at a random time and Split pays in two unequal parts. Instant is the easiest to guess.'],
  ['Is it custodial? Who holds my money?', 'Spoofless never holds your money or keys. Your wallet signs everything. The private step runs on Hinkal, a zero-knowledge payment protocol on BNB Chain.'],
  ['What is a pay-me link?', 'A link you send to the person paying you. It opens Spoofless with your address already filled in, so they never copy an address from their wallet history, where fakes get planted. Make one under Pay, then Make a pay-me link.'],
  ['What does it cost?', 'Hinkal takes 0.25% of the amount plus a small relayer fee for each payout, which pays that payout\'s gas. Hinkal prices the relayer fee when you send, and Split pays it twice. You also pay a little BNB gas for the deposit, which your wallet shows before you confirm. Spoofless adds nothing.'],
  ['Which wallets work?', 'Any wallet that works with BNB Chain websites: MetaMask, Trust Wallet, OKX Wallet, Bitget Wallet, Binance Wallet and others. On a phone, open Spoofless inside your wallet app.'],
];
const faq = () => h('div', {}, FAQ.map(([q, a]) => h('details', { class: 'faq' }, h('summary', {}, q), h('p', {}, a))));

function meterLine(m) {
  const words = { calm: 'Calm', busy: 'Busy', crowded: 'Crowded' };
  const tip = { calm: 'Fees are normal. Your deposit should confirm in seconds.', busy: 'Blocks are filling up. Your deposit may take a few extra seconds.', crowded: 'BNB Chain is crowded. Fees are higher and the deposit may be slow. Waiting a few minutes is fine.' };
  const bars = h('span', { class: 'bars', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'));
  if (!m) return h('div', { class: 'netbox loading', role: 'status' }, h('span', { class: 'meter' }, bars),
    h('div', {}, h('b', {}, 'BNB Chain'), h('p', { class: 'tiny muted', style: 'margin:0' }, 'Checking how busy the network is...')));
  return h('div', { class: `netbox ${m.level}`, role: 'status' },
    h('span', { class: `meter ${m.level}` }, bars),
    h('div', { style: 'flex:1;min-width:0' },
      h('div', { class: 'row' }, h('b', {}, `BNB Chain: ${words[m.level]}`), h('span', { class: 'tiny', style: 'font-family:var(--mono)' }, `${m.gasPrice.toFixed(2)} gwei`)),
      h('p', { class: 'tiny muted', style: 'margin:2px 0 0' }, `${tip[m.level]} Last 5 blocks ${Math.round(m.fullness * 100)}% full, read from a public BNB node every 30 seconds.`)));
}

async function ensureConnected() {
  if (!session.address) { await openConnect(); if (!session.address) throw new Error('Connect a wallet first.'); }
  if (session.chainId !== 56) await switchToBnb();
}

// Hero title: "a trail." fades out letter by letter, like a trail that runs out.
// The first time per visit, a yellow line draws under it once and then fades away.
function heroTitle() {
  const fade = 'a trail.'.split('');
  const n = fade.length;
  const play = !reducedMotion() && !sessionStorage.getItem('spoofless.trail');
  if (play) sessionStorage.setItem('spoofless.trail', '1');
  const letters = h('span', { class: 'trail-fade', 'aria-hidden': 'true' },
    fade.map((ch, i) => h('span', { style: `--o:${(1 - (i / (n - 1)) * 0.86).toFixed(2)};--i:${i}` }, ch === ' ' ? '\u00a0' : ch)));
  return h('h1', { class: play ? 'trail-title play' : 'trail-title' },
    'Pay someone without ',
    h('span', { class: 'trail-wrap' }, 'leaving ', letters, h('span', { class: 'sr' }, 'a trail.'), h('span', { class: 'trail-line', 'aria-hidden': 'true' })));
}

// The Arrives box on Pay: the window on one line, a thin bar from now to the latest time
// with the window filled in, and the reason next to a shield.
const ARRIVE_WHY = {
  instant: ['Fastest, but the easiest to match to your deposit', 'low'],
  standard: ['Random wait, so no one can match it to your deposit', 'ok'],
  delay: ['Your time, far from your deposit', 'ok'],
  split: ['Two unequal parts, neither matches your deposit', 'ok'],
};
function arriveBox(mode, opt) {
  const pick = mode === 'delay' && opt.delay === 'at' && !opt.at;
  const e = pick ? null : etaParts(mode, opt);
  const [why, tone] = ARRIVE_WHY[mode] || ARRIVE_WHY.standard;
  const left = e ? Math.round(e.bar.from * 100) : 0;
  return h('div', { class: 'arrive' },
    h('div', { class: 'arrive-top' }, h('span', { class: 'arrive-label', html: ICON.clock + '<span>Arrives</span>' }), e ? h('span', { class: 'arrive-rel' }, e.rel) : null),
    h('b', { class: 'arrive-main' }, pick ? 'Pick a time' : e.main),
    e ? h('div', { class: 'arrive-bar', role: 'img', 'aria-label': `Arrives ${e.rel}` },
      h('i', { class: e.bar.fixed ? 'pin' : 'win', style: e.bar.fixed ? 'left:calc(100% - 4px)' : `left:${left}%;width:${100 - left}%` }),
      h('span', { class: 'now' })) : null,
    e ? h('div', { class: 'arrive-ends' }, h('span', {}, 'Now'), h('span', {}, timeOf(e.end))) : null,
    h('div', { class: `arrive-why ${tone}` }, h('span', { html: ICON.shield }), h('span', {}, why)));
}

// ---------- Pay (home) ----------
export async function home(node) {
  const draft = JSON.parse(sessionStorage.getItem(DRAFT) || '{}');
  let to = draft.to || '';
  let tok = Object.hasOwn(TOKENS, draft.token || '') ? draft.token : 'USDT';
  let check = null, balance = null, timer = null;

  const addrView = h('div', { class: 'addr-box', hidden: !to });
  const viaLink = draft.viaLink && checkRecipient(draft.to || '').ok ? draft : null;
  const linkBanner = h('div', { class: 'link-banner', hidden: !viaLink });
  if (viaLink) linkBanner.append(h('span', { class: 'lb-icon', html: ICON.link }),
    h('div', {}, h('b', {}, 'Opened from a pay-me link'),
      viaLink.note ? h('p', { class: 'small', style: 'margin:2px 0 0' }, `\u201c${viaLink.note}\u201d`) : null,
      h('p', { class: 'tiny muted', style: 'margin:4px 0 0' }, 'This address came from their link, not from your wallet history. Only pay a link the person sent you themselves.'),
      store.contactFor(viaLink.to) ? null : h('button', { class: 'linkbtn', type: 'button', onclick: (e) => { const n = (prompt('Save this address as a contact. Name:') || '').trim().slice(0, 32); if (n) { store.addContact(n, viaLink.to); e.currentTarget.replaceWith(h('span', { class: 'tiny muted' }, `Saved as ${n}.`)); } } }, 'Save as contact')));
  const status = h('div', { 'aria-live': 'polite' });
  const input = h('input', { class: 'input', id: 'to', placeholder: '0x... paste the address', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', value: to, 'aria-describedby': 'to-help' });
  const amt = h('input', { id: 'amt', inputmode: 'decimal', placeholder: '0.00', value: draft.amount || '', 'aria-label': 'Amount' });
  const balEl = h('span', { class: 'tiny muted' }, session.address ? 'Reading balance...' : 'Connect a wallet to see your balance.');
  const sum = h('div', { class: 'kv small' });
  const go = h('button', { class: 'btn primary block', disabled: true }, 'Preview what people will see');
  const netWrap = h('div', { 'data-meterline': '', hidden: true }, meterLine(window.__meter));
  let mode = MODES[store.settings.mode] ? store.settings.mode : 'standard';
  const soon = new Date(Date.now() + 3600000); soon.setMinutes(Math.ceil(soon.getMinutes() / 5) * 5, 0, 0);
  let delayOpt = { delay: 'at', at: soon.getTime() };
  const meterBars = (n) => h('span', { class: `pmeter p${n}`, 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i'));
  const modeSeg = h('div', { class: 'modes', role: 'radiogroup', 'aria-label': 'Payment mode' }, Object.entries(MODES).map(([k, m]) => h('button', { type: 'button', role: 'radio', 'data-k': k, 'aria-checked': String(mode === k),
    onclick: () => { mode = k; store.setSetting('mode', k); paintMode(); refresh(); } }, h('b', {}, m.label), meterBars(m.meter), h('small', {}, m.privacy))));
  const dayPick = h('div', { class: 'seg', style: 'grid-template-columns:1fr 1fr', role: 'group', 'aria-label': 'Day' }, ['Today', 'Tomorrow'].map((d, k) => h('button', { type: 'button', 'data-day': String(k), 'aria-pressed': String(k === 0), onclick: (e) => { dayPick.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b === e.currentTarget))); setAt(); } }, d)));
  const timeIn = h('input', { type: 'time', class: 'input time-wheel', 'aria-label': 'Time it lands', onchange: () => setAt(), oninput: () => setAt() });
  const atNote = h('p', { class: 'tiny', style: 'margin:0;color:var(--red)', hidden: true });
  const atInput = h('div', { class: 'at-pick' }, dayPick, timeIn, atNote);
  function setAt() {
    const [hh, mm] = (timeIn.value || '00:00').split(':').map(Number);
    const day = Number(dayPick.querySelector('[aria-pressed="true"]')?.dataset.day || 0);
    const t = new Date(); t.setDate(t.getDate() + day); t.setHours(hh, mm, 0, 0);
    const now = Date.now(), ok = t.getTime() >= now + 5 * 60000 && t.getTime() <= now + 1440 * 60000;
    atNote.hidden = ok; atNote.textContent = t.getTime() < now + 5 * 60000 ? 'Pick a time at least 5 minutes from now.' : 'That is more than 24 hours away.';
    delayOpt.at = ok ? t.getTime() : null; refresh();
  }
  const delayChips = h('div', { class: 'chip-grid' }, DELAYS.map(([k, l]) => h('button', { type: 'button', class: 'chip', 'data-d': k, 'aria-pressed': String(delayOpt.delay === k),
    onclick: () => { delayOpt.delay = k; delayChips.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.d === k))); atInput.hidden = k !== 'at'; refresh(); } }, l)));
  timeIn.value = `${String(soon.getHours()).padStart(2, '0')}:${String(soon.getMinutes()).padStart(2, '0')}`;
  if (soon.toDateString() !== new Date().toDateString()) dayPick.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.day === '1')));
  const delayBox = h('div', { class: 'stack', style: 'margin-top:10px' }, delayChips, atInput, h('p', { class: 'tiny muted', style: 'margin:0' }, 'Any time in the next 24 hours, the longest Hinkal allows.'));
  const modeNote = h('p', { class: 'tiny muted', style: 'margin:8px 0 0' });
  function paintMode() {
    modeSeg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-checked', String(b.dataset.k === mode)));
    delayBox.hidden = mode !== 'delay';
    modeNote.replaceChildren(h('b', {}, `${MODES[mode].label}: `), `${MODES[mode].privacy} privacy (${MODES[mode].why}).`);
  }
  paintMode();
  const fromRow = h('div', { class: 'from-row' });
  const paintFrom = () => {
    fromRow.hidden = !session.address;
    if (!session.address) { fromRow.replaceChildren(); return; }
    const onBnb = session.chainId === 56;
    fromRow.replaceChildren(h('span', { class: 'label', style: 'margin:0' }, 'Pay from'),
      onBnb ? h('a', { class: 'wallet-chip', href: '#/settings', title: 'Wallet settings' }, h('span', { class: 'dot ok' }), `${session.name || 'Wallet'}  ${session.address.slice(0, 6)}...${session.address.slice(-4)}`)
        : h('button', { class: 'wallet-chip', type: 'button', onclick: () => switchToBnb().catch((e) => toast(explain(e), 'bad')) }, h('span', { class: 'dot bad' }), 'Wrong network: switch to BNB'));
  };
  paintFrom();
  const offWallet = onWallet(() => { paintFrom(); });

  // Recent payees: the last addresses you paid from Spoofless (from this browser, never from wallet history).
  const recent = [];
  for (const a of [...store.activity].sort((x, y) => (y.created || 0) - (x.created || 0))) {
    const t = String(a.to || '').toLowerCase();
    if (checkRecipient(t).ok && !recent.includes(t)) recent.push(t);
    if (recent.length >= 4) break;
  }
  const recentRow = recent.length ? h('div', { class: 'recent-row' }, h('span', { class: 'label', style: 'margin:0' }, 'Recent'),
    h('div', { class: 'chips' }, recent.map((t) => h('button', { class: 'chip', type: 'button', title: t, onclick: () => { input.value = t; onAddr(); } },
      store.contactFor(t)?.name || h('span', { style: 'font-family:var(--mono)' }, `${t.slice(0, 6)}\u2026${t.slice(-4)}`))))) : null;
  const chips = h('div', { class: 'chips' },
    store.contacts.map((c) => h('button', { class: 'chip', type: 'button', 'aria-pressed': c.address === to.toLowerCase() ? 'true' : 'false', onclick: () => { input.value = c.address; onAddr(); } }, c.name)),
    h('a', { class: 'chip', href: '#/contacts', style: 'display:inline-flex;align-items:center;gap:6px;text-decoration:none' }, h('span', { html: ICON.plus }), store.contacts.length ? 'Contacts' : 'Save a contact'));

  function refresh() {
    amt.classList.toggle('long', amt.value.length > 6);
    const a = parseFloat(amt.value);
    const ok = checkRecipient(input.value).ok && a > 0 && (!check || check.status !== 'fake');
    if (viaLink) linkBanner.hidden = input.value.trim().toLowerCase() !== viaLink.to.toLowerCase();
    const over = balance !== null && a * (1 + FEE) + (tok === 'BNB' ? 0.0003 : 0) > balance;
    netWrap.hidden = !(checkRecipient(input.value).ok && a > 0);
    go.disabled = !ok || over || (mode === 'delay' && delayOpt.delay === 'at' && !delayOpt.at);
    sum.replaceChildren(
      arriveBox(mode, delayOpt),
      ...(a > 0 ? [h('div', { class: 'row' }, h('span', {}, 'Hinkal fee (0.25%)'), h('span', {}, `${fmtAmt(a * FEE, tok)} ${tok}`)),
        h('div', { class: 'row' }, h('span', {}, `Relayer fee${mode === 'split' ? ' x2' : ''}`), h('span', { class: 'muted' }, 'priced when you send')),
        h('div', { class: 'row' }, h('span', {}, 'You deposit'), h('b', {}, `${fmtAmt(a * (1 + FEE), tok)} ${tok} + relayer fee`)),
        h('p', { class: 'tiny muted', style: 'margin:0' }, `The relayer fee pays the gas for ${mode === 'split' ? 'each of the 2 payouts' : 'the payout'}, in ${tok}. You also pay a little BNB gas for the deposit; your wallet shows it before you confirm.`)] : []),
      ...(over ? [h('p', { class: 'tiny', style: 'color:var(--red);margin:0' }, 'That is more than this wallet holds, counting the fee.')] : []));
    for (const ch of chips.querySelectorAll('button.chip')) ch.setAttribute('aria-pressed', String(store.contacts.find((c) => c.name === ch.textContent)?.address === input.value.trim().toLowerCase()));
  }

  async function onAddr() {
    const v = input.value.trim();
    to = v;
    check = null; status.replaceChildren(); input.classList.remove('bad');
    const r = checkRecipient(v);
    addrView.hidden = !r.ok;
    if (r.ok) addrView.replaceChildren(h('p', { class: 'label', style: 'margin-bottom:4px' }, store.contactFor(v)?.name || 'Full address, never shortened'), addrChunks(r.address));
    else if (v) status.replaceChildren(h('p', { class: 'tiny', style: 'color:var(--red)' }, r.reason));
    refresh();
    if (r.ok && session.address && r.address.toLowerCase() === session.address) { status.replaceChildren(h('p', { class: 'note', html: `${ICON.warn}<span>That is your own wallet. Paste the address of the person you are paying.</span>` })); addrView.hidden = true; go.disabled = true; return; }
    if (!r.ok || !session.address || !store.settings.checkHistory) {
      if (r.ok && !store.paidBefore(v) && store.settings.warnNew) status.replaceChildren(h('p', { class: 'note', html: `${ICON.warn}<span>First time paying this address from Spoofless. Check it with the person another way before a big payment.</span>` }));
      return;
    }
    status.replaceChildren(h('div', { class: 'skeleton', style: 'height:44px' }), h('p', { class: 'tiny muted' }, 'Checking this address against your own wallet history...'));
    clearTimeout(timer);
    timer = setTimeout(async () => {
      try {
        check = await checkPasted(session.address, r.address);
        if (input.value.trim() !== v) return;
        if (check.status === 'fake') {
          input.classList.add('bad');
          if (!store.events.some((e) => e.type === 'fake' && e.pasted === r.address.toLowerCase() && Date.now() - e.at < 60000)) store.addEvent({ type: 'fake', pasted: r.address.toLowerCase(), real: check.real, plantedTx: check.planted?.tx || null });
          status.replaceChildren(fakeAlert(check, r.address, (real) => { input.value = real; onAddr(); }, () => { check = { status: 'new', hours: check.hours }; input.classList.remove('bad'); refresh(); }));
        } else if (check.status === 'known') {
          status.replaceChildren(h('p', { class: 'note', html: `${ICON.check}<span>You paid this exact address before. It matches your history.</span>` }));
        } else {
          status.replaceChildren(h('p', { class: 'note', html: `${ICON.check}<span>No look-alike of this address in your last ${check.hours} hours of payments.${store.settings.warnNew && !store.paidBefore(v) ? ' It is new to you, so check it with the person first.' : ''}</span>` }));
        }
      } catch {
        status.replaceChildren(h('p', { class: 'tiny muted' }, 'Could not read your history right now. You can still preview the payment.'));
      }
      refresh();
    }, 350);
  }

  input.addEventListener('input', onAddr);
  amt.addEventListener('input', () => { amt.value = amt.value.replace(',', '.').replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1').replace(/^0+(?=\d)/, '').replace(/^(\d{9})\d+/, '$1').replace(tok === 'BNB' ? /(\.\d{6})\d+$/ : /(\.\d{2})\d+$/, '$1'); refresh(); });
  go.addEventListener('click', () => {
    if (mode === 'delay' && delayOpt.delay === 'at') { setAt(); if (!delayOpt.at) return; }
    sessionStorage.setItem(DRAFT, JSON.stringify({ to: checkRecipient(input.value).address, amount: amt.value, token: tok, mode, delay: delayOpt }));
    location.hash = '#/preview';
  });

  function loadBal() {
    if (!session.address) return;
    const want = tok;
    balEl.replaceChildren('Reading balance...');
    (TOKENS[tok].native ? bnbBalance(session.address) : tokenBalance(TOKENS[tok].address.toLowerCase(), session.address)).then((b) => { if (want !== tok) return; balance = Number(b / 10n ** 12n) / 1e6; balEl.replaceChildren(`Balance ${fmtAmt(balance, tok)} ${tok} `, h('button', { class: 'linkbtn', type: 'button', onclick: () => { amt.value = tok === 'BNB' ? (Math.floor((Math.max(0, balance - 0.001) / (1 + FEE)) * 1e6) / 1e6).toFixed(6).replace(/0+$/, '').replace(/\.$/, '') : (Math.floor((balance / (1 + FEE)) * 100) / 100).toFixed(2); refresh(); } }, 'Max')); refresh(); }).catch(() => balEl.replaceChildren('Balance unavailable right now.'));
  }
  loadBal();
  const coinNote = h('p', { class: 'tiny muted', style: 'margin:2px 0 0', hidden: tok !== 'BNB' }, 'Our fake-address counts come from USDT and USDC payments, the ones scammers copy most. BNB goes through the same Hinkal pool.');
  const coinSeg = h('div', { class: 'coin-seg', role: 'radiogroup', 'aria-label': 'Coin' }, ...['USDT', 'USDC', 'BNB'].map((c) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(c === tok), onclick: () => { if (tok === c) return; tok = c; for (const b of coinSeg.children) b.setAttribute('aria-checked', String(b.textContent === tok)); coinNote.hidden = tok !== 'BNB'; if (tok !== 'BNB') amt.value = amt.value.replace(/(\.\d{2})\d+$/, '$1'); if (tok === 'BNB' && viaLink && viaLink.amount && amt.value === String(viaLink.amount)) amt.value = ''; balance = null; loadBal(); refresh(); } }, c)));

  node.append(
    h('section', { class: 'pay-solo' },
      h('div', { class: 'stack' },
        heroTitle(),
        h('p', { class: 'lede' }, 'Wallets warn you when a fake address shows up. ', h('b', {}, 'Spoofless gives scammers nothing to copy.')),
        h('div', { class: 'card stack' },
          fromRow, linkBanner, recentRow,
          h('div', { class: 'field' }, h('label', { class: 'label', for: 'to' }, 'Pay to'), chips, input, h('span', { id: 'to-help', class: 'sr' }, 'Paste the full BNB Chain address of the person you are paying.'), addrView, status),
          h('div', { class: 'field' }, h('label', { class: 'label', for: 'amt' }, 'Amount'), h('div', { class: 'amount' }, amt, coinSeg), balEl, coinNote),
          h('div', { class: 'field' }, h('span', { class: 'label' }, 'How it pays'), modeSeg, modeNote, delayBox),
          sum, netWrap, go,
          h('a', { class: 'paylink-chip', href: '#/getpaid' }, h('span', { class: 'pc-icon', html: ICON.link }), h('span', { class: 'pc-text' }, h('b', {}, 'Getting paid? Make a pay-me link'), h('span', {}, 'People pay you without copying your address')), h('span', { class: 'pc-go', html: ICON.arrow }))))),
    h('section', { class: 'pay-solo', style: 'margin-top:28px' }, h('p', { class: 'label' }, 'Questions'), faq()),
    footer());
  if (to) onAddr(); else refresh();
  const onMeter = () => { const box = node.querySelector('[data-meterline]'); if (box) box.replaceChildren(meterLine(window.__meter)); };
  addEventListener('spoofless:meter', onMeter);
  return () => {
    removeEventListener('spoofless:meter', onMeter); clearTimeout(timer); offWallet();
    // Leaving Pay for Home, Scan and so on keeps what was typed (the Send button saves its own draft for the preview).
    if (!/^#\/preview/.test(location.hash) && (input.value.trim() || amt.value)) {
      const keep = viaLink && input.value.trim().toLowerCase() === String(viaLink.to).toLowerCase() ? { ...viaLink } : {};
      sessionStorage.setItem(DRAFT, JSON.stringify({ ...keep, to: input.value.trim().slice(0, 64), amount: amt.value, token: tok }));
    }
  };
}

function fakeAlert(check, pasted, usereal, onOverride) {
  const strong = check.level !== 'likely';
  const el = h('div', { class: 'alert rise stack', role: 'alert' },
    h('h2', {}, strong ? 'Stop. This address is a fake.' : 'Careful. This looks like a fake.'),
    h('p', { style: 'margin:0' }, strong ? 'Found in your own history, not on a list. It copies someone you paid, with a different middle.' : 'It shares its first and last characters with someone you paid. Scammers often copy only 3 at each end. Check it with the person before you pay.'),
    h('div', {}, h('p', { class: 'label' }, 'The address you really paid'), addrChunks(check.real, { diffWith: pasted }), check.payment ? h('p', { class: 'tiny', style: 'margin:6px 0 0' }, scanLink(check.payment.tx, 'Your real payment on BscScan')) : null),
    h('div', {}, h('p', { class: 'label' }, 'You pasted (red = different)'), addrChunks(pasted, { diffWith: check.real, mark: true })),
    check.planted ? h('p', { class: 'small', style: 'margin:0' }, `It landed in your history ${mmss(check.plantedSec)} after your payment, as a ${check.kind}. `, scanLink(check.planted.tx, 'See it on BscScan')) : null,
    h('button', { class: 'btn primary block', type: 'button', onclick: () => usereal(check.real) }, 'Pay the real one instead'),
    strong ? null : h('button', { class: 'btn quiet block', type: 'button', onclick: () => { el.remove(); onOverride && onOverride(); } }, 'It is a different person, I checked'));
  return el;
}


// Money path: you -> Hinkal (public) ... Hinkal -> them (public, later). The hidden link is dashed.
function flowDiagram(name, { sending = false } = {}) {
  return h('div', { class: `flow${sending ? ' sending' : ''}`, role: 'img', 'aria-label': `Your money goes into Hinkal, and Hinkal pays ${name} later. The link between you is hidden.` },
    h('div', { class: 'node you' }, h('span', { class: 'disc' }, 'You'), h('small', {}, 'your wallet')),
    h('div', { class: 'lane pub' }, h('i', { class: 'coin' }), h('em', {}, 'public')),
    h('div', { class: 'node pool' }, h('span', { class: 'disc', html: LOGO }), h('small', {}, 'Hinkal')),
    h('div', { class: 'lane hid' }, h('i', { class: 'coin late' }), h('em', {}, 'later')),
    h('div', { class: 'node them' }, h('span', { class: 'disc' }, name === 'them' ? 'Them' : name.slice(0, 10)), h('small', {}, 'payee')));
}

// A short list that shows where a send is, step by step.
function sendProgress(labels) {
  const items = labels.map((l) => h('li', {}, h('span', { class: 'b' }), h('span', {}, l)));
  const el = h('ol', { class: 'sendsteps', 'aria-live': 'polite' }, items);
  let cur = -1;
  return {
    el,
    to(i, note) {
      items.forEach((li, k) => { li.className = k < i ? 'done' : k === i ? 'now' : ''; li.querySelector('.b').innerHTML = k < i ? ICON.check : ''; });
      cur = i;
      if (note !== undefined) { items[i].querySelector('span:last-child').textContent = note; }
    },
    fail() { if (cur >= 0) items[cur].className = 'bad'; },
  };
}

// A short chime, a buzz on phones and a title change, so a landed payout is noticed.
function ping(text) {
  try { navigator.vibrate?.(120); } catch { /* not allowed */ }
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)(), o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = 880; g.gain.setValueAtTime(0.0001, ctx.currentTime); g.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.4);
    o.connect(g).connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.45);
  } catch { /* no sound */ }
  const was = document.title; document.title = `\u2713 ${text}`; setTimeout(() => { document.title = was; }, 8000);
}

// ---------- Preview ----------
export async function preview(node) {
  const d = JSON.parse(sessionStorage.getItem(DRAFT) || '{}');
  const tok = Object.hasOwn(TOKENS, d.token || '') ? d.token : 'USDT';
  const tokAddr = TOKENS[tok].address.toLowerCase();
  if (!d.to || !(parseFloat(d.amount) > 0)) { location.hash = '#/pay'; return; }
  const amount = parseFloat(d.amount);
  const name = store.contactFor(d.to)?.name || 'them';
  const mode = MODES[d.mode] ? d.mode : 'standard', delayOpt = d.delay || {};
  const firstTime = !store.paidBefore(d.to);
  const confirmBox = h('input', { type: 'checkbox', id: 'sure', class: 'toggle' });
  const btn = h('button', { class: 'btn primary block' }, 'Send privately');
  const msg = h('div', { 'aria-live': 'assertive' });
  const step = (n, title, sub, tag, note, cls) => h('li', { class: cls }, h('span', { class: 'b', style: 'font:600 14px var(--mono)' }, String(n)),
    h('div', { class: 'stack', style: '--gap:4px' }, h('div', {}, h('h3', {}, title), h('p', { class: 'small muted', style: 'margin:0;font-family:var(--mono)' }, sub)), tag, h('p', { class: 'small muted', style: 'margin:0' }, note)));

  btn.addEventListener('click', async () => {
    if (firstTime && store.settings.warnNew && !confirmBox.checked) { msg.replaceChildren(h('p', { class: 'note shake' }, 'Tick the box to confirm you checked this new address.')); return; }
    window.__spooflessSending = true;
    btn.disabled = true; btn.classList.add('busy'); btn.replaceChildren(h('span', { class: 'spin', 'aria-hidden': 'true' }), 'Sending privately');
    flow.classList.add('sending');
    const native = !!TOKENS[tok].native;
    // USDT and USDC need one approval before the deposit; BNB goes in as the deposit's own value.
    const pr = sendProgress(native
      ? ['Check your wallet and balance', 'Sign in to Hinkal (free signature)', 'Confirm the deposit in your wallet', 'Payout scheduled']
      : ['Check your wallet and balance', 'Sign in to Hinkal (free signature)', `Approve ${tok} for the deposit`, 'Confirm the deposit in your wallet', 'Payout scheduled']);
    const S = native ? { deposit: 2, sched: 3 } : { approve: 2, deposit: 3, sched: 4 };
    const feeLine = h('p', { class: 'tiny muted', style: 'margin:8px 2px 0' });
    msg.replaceChildren(pr.el, feeLine);
    try {
      pr.to(0);
      if (!navigator.onLine) throw new Error('You are offline. Nothing was sent. Try again when you are back online.');
      await ensureConnected();
      const bnb = await bnbBalance(session.address);
      const usdt = TOKENS[tok].native ? bnb : await tokenBalance(tokAddr, session.address);
      if (Number(usdt / 10n ** 12n) / 1e6 < amount * (1 + FEE)) throw new Error(`Not enough ${tok} in this wallet for that amount plus the 0.25% fee.`);
      if (TOKENS[tok].native ? Number(bnb / 10n ** 12n) / 1e6 < amount * (1 + FEE) + 0.0003 : bnb < ethers.parseEther('0.0003')) throw new Error(TOKENS[tok].native ? 'Keep a little extra BNB (about 0.0003) for the network fee on top of the amount and the 0.25% fee.' : 'You need a little BNB (about 0.0003) to pay the network fee for the deposit.');
      pr.to(1, hinkal ? 'Signed in to Hinkal' : 'Sign in to Hinkal in your wallet (free, no gas)');
      if (!hinkal) hinkal = await connectHinkal(session.signer);
      let relayer = null;
      try { const fs = await hinkal.getFeeStructure(56, tokAddr, [tokAddr], 'Transact', [], 25n); relayer = Number(fs.flatFee / 10n ** 12n) / 1e6; } catch { /* priced inside the send */ }
      const nPay = mode === 'split' ? 2 : 1;
      if (relayer !== null && Number(usdt / 10n ** 12n) / 1e6 < amount * (1 + FEE) + relayer * nPay + (TOKENS[tok].native ? 0.0003 : 0)) throw new Error(`Not enough ${tok} for this amount plus Hinkal's fees (about ${fmtAmt(amount * (1 + FEE) + relayer * nPay, tok)} ${tok} in total).`);
      if (relayer !== null) feeLine.replaceChildren(`Hinkal priced it: 0.25% (${fmtAmt(amount * FEE, tok)} ${tok}) + relayer fee ${fmtAmt(relayer, tok)} ${tok}${nPay > 1 ? ' x2' : ''} = about ${fmtAmt(amount * (1 + FEE) + relayer * nPay, tok)} ${tok} to deposit.`);
      if (mode === 'delay' && delayOpt.delay === 'at' && (!delayOpt.at || delayOpt.at < Date.now() + 4 * 60000)) throw new Error('The time you picked is too close or has passed. Go back and pick a new time.');
      const completionTime = completionFor(mode, delayOpt);
      const parts = mode === 'split' ? splitParts(d.amount, tok === 'BNB' ? 6 : 2) : null;
      const block = await head();
      if (!native) {
        pr.to(S.approve, `Approve ${tok} in your wallet`);
        // Exactly the amount plus Hinkal's fees, with a small cushion in case the relayer fee moves before the deposit.
        const total = relayer !== null ? amount * (1 + FEE) + relayer * nPay : amount * (1 + FEE) * 1.02 + 0.1;
        const need = ethers.parseUnits((Math.ceil((total * 1.01 + 0.01) * 100) / 100).toFixed(2), TOKENS[tok].decimals);
        // What Hinkal pulls (its fee is grossed up, so a hair over 0.25%): an earlier approval this big is reused.
        const enough = ethers.parseUnits((Math.ceil((total * 1.001 + 0.001) * 1e4) / 1e4).toFixed(4), TOKENS[tok].decimals);
        const done = await approveForDeposit({ signer: session.signer, token: tok, need, enough, readAllowance: tokenAllowance, readReceipt: txReceipt,
          onStatus: (s) => { if (s.step === 'approve') pr.to(S.approve, `Approve ${ethers.formatUnits(need, TOKENS[tok].decimals)} ${tok} in your wallet (your approval now: ${s.have === null || s.have === undefined ? 'unknown' : ethers.formatUnits(s.have, TOKENS[tok].decimals)} ${tok}). Keep the amount your wallet shows.`); if (s.step === 'approving') { pr.to(S.approve, `Waiting for BNB Chain to confirm the ${tok} approval `); pr.el.children[S.approve]?.lastElementChild?.append(h('a', { class: 'scan-link', href: txUrl(s.txHash), target: '_blank', rel: 'noopener' }, 'see it on BscScan')); } } });
        pr.to(S.approve, done === 'already approved' ? `${tok} already approved` : `${tok} approved`);
      }
      pr.to(S.deposit, 'Confirm the deposit in your wallet.');
      const res = await sendPrivately({ hinkal, recipient: d.to, amount: d.amount, parts, token: tok, completionTime,
        onStatus: (s) => { if (s.step === 'deposit-retry') pr.to(S.deposit, `Your wallet hasn't caught up with the approval yet. Asking again (${s.attempt} of 4)...`); } });
      const due = completionTime ? completionTime : Math.floor(Date.now() / 1000) + 180;
      pr.to(S.sched, `Payout scheduled, arrives by ${timeOf(due * 1000)}`); pr.to(S.sched + 1);
      const item = store.addActivity({ id: res.scheduleId, scheduleId: res.scheduleId, depositTx: res.depositTxHash, token: tok, to: d.to.toLowerCase(), from: session.address, amount, fee: amount * FEE, relayerFee: relayer !== null ? relayer * nPay : null, completionTime: due, mode, parts, created: Date.now(), startBlock: block, status: 'scheduled', justSent: true });
      store.markPaid(d.to);
      sessionStorage.removeItem(DRAFT);
      flow.classList.add('done');
      window.__spooflessSending = false;
      setTimeout(() => { if (/^#\/preview/.test(location.hash)) location.hash = `#/track/${encodeURIComponent(item.id)}`; }, reducedMotion() ? 0 : 900);
    } catch (e) {
      window.__spooflessSending = false;
      pr.fail(); flow.classList.remove('sending');
      msg.append(h('p', { class: 'alert rise', style: 'padding:12px 14px;margin-top:10px', role: 'alert' }, explain(e)));
      btn.disabled = false; btn.classList.remove('busy'); btn.replaceChildren('Try again');
    }
  });
  const flow = flowDiagram(name);

  node.append(h('div', { class: 'grid two' },
    h('div', { class: 'stack' },
      h('a', { class: 'small muted', href: '#/pay', style: 'text-decoration:none' }, '< Edit payment'),
      h('h1', {}, 'Before you send: ', h('span', { style: 'color:var(--gold-ink)' }, 'what the world will see')),
      h('p', { class: 'lede' }, 'BNB Chain is public. Here is exactly what goes on it.'),
      h('div', { class: 'eta-card' }, h('span', { class: 'label', style: 'margin:0' }, `${MODES[mode].label} mode`), h('b', {}, `Arrives ${etaText(mode, delayOpt)}`), h('span', { class: 'tiny muted' }, `${MODES[mode].privacy} privacy`)),
      flow,
      h('ol', { class: 'steps card reveal' },
        step(1, `You deposit about ${fmtAmt(amount * (1 + FEE), tok)} ${tok} + relayer fee`, 'your wallet  ->  Hinkal pool', h('span', { class: 'tag ink' }, 'PUBLIC'), 'Anyone can see you used Hinkal. Not who you paid.', 'done'),
        step(2, `The link between you and ${name}`, 'kept inside Hinkal', h('span', { class: 'tag gold' }, 'HIDDEN'), `No transfer from you to ${name} will ever exist.`, 'done'),
        step(3, `Hinkal pays ${fmtAmt(amount, tok)} ${tok}`, `Hinkal pool  ->  ${name}`, h('span', { class: 'tag ink' }, 'PUBLIC'), `${mode === 'split' ? 'In 2 unequal parts, ' : ''}${etaText(mode, delayOpt)} (${MODES[mode].why}). On top: Hinkal's 0.25% (${fmtAmt(amount * FEE, tok)} ${tok}) and a small relayer fee ${mode === 'split' ? 'for each part' : ''} that pays the payout's gas, priced by Hinkal when you send.`, '')),
      h('div', { class: 'card' }, h('p', { class: 'label' }, 'Paying to'), addrChunks(d.to), h('p', { class: 'tiny', style: 'margin:8px 0 0' }, h('a', { class: 'scan-link', href: addrUrl(d.to), target: '_blank', rel: 'noopener' }, h('span', { html: ICON.external }), 'Open this address on BscScan')))),
    h('div', { class: 'stack' },
      h('section', { class: 'card stack' }, h('p', { class: 'label', style: 'color:var(--red)' }, 'What could still give you away'),
        h('div', {}, h('h3', {}, 'Same amount, same minute'), h('p', { class: 'small muted', style: 'margin:0' }, `The random delay covers this. In ${HK.lookback_days} days, ${HK.payouts_with_one_matching_deposit} of ${HK.payouts_matched_to_a_deposit} Hinkal payouts on BNB were easy to match, mostly because they went out within minutes.`)),
        h('div', {}, h('h3', {}, 'A small crowd'), h('p', { class: 'small muted', style: 'margin:0' }, `Hinkal's BNB pool had ${HK.deposits} deposits in ${HK.lookback_days} days, about ${Math.round(HK.deposits / HK.lookback_days)} a day. With few people paying at once, a longer wait or a split helps more.`)),
        h('div', {}, h('h3', {}, `Paying ${name} in public too`), h('p', { class: 'small muted', style: 'margin:0' }, 'One public payment to the same person brings the fakes back.')),
        h('div', {}, h('h3', {}, 'Fakes of the Hinkal pool'), h('p', { class: 'small muted', style: 'margin:0' }, `Seen for ${HK.depositors_sent_fakes_of_hinkal} of ${HK.deposits} depositors. Spoofless never asks you to paste the pool address.`))),
      h('div', { 'data-meterline': '' }, meterLine(window.__meter)),
      firstTime && store.settings.warnNew ? h('label', { class: 'note', style: 'cursor:pointer;align-items:center' }, confirmBox, h('span', {}, `This is your first payment to this address. I checked it with ${name} another way.`)) : null,
      btn, msg, h('p', { class: 'tiny muted', style: 'text-align:center' }, 'Your wallet asks you to confirm before anything moves. Spoofless never holds your money.'))));
  const onMeter = () => { const box = node.querySelector('[data-meterline]'); if (box) box.replaceChildren(meterLine(window.__meter)); };
  addEventListener('spoofless:meter', onMeter);
  return () => removeEventListener('spoofless:meter', onMeter);
}

export const sent = (node, id) => tracker(node, id);

// ---------- Payment tracker ----------
export async function tracker(node, id) {
  const it = store.findActivity(id);
  const tk = it && Object.hasOwn(TOKENS, it.token || '') ? it.token : 'USDT';
  if (!it) { node.append(h('div', { class: 'card' }, h('h2', {}, 'Payment not found'), h('p', { class: 'muted' }, 'Payments only live in the browser they were sent from.'), h('a', { class: 'btn quiet', href: '#/activity' }, 'Back to Activity'))); return; }
  const name = store.contactFor(it.to)?.name || 'them';
  const watchBox = h('div');
  const stepsBox = h('ol', { class: 'steps' });
  let stop = false, retry = null;
  const ac = new AbortController();

  function paint() {
    const done = (s) => ({ scheduled: 2, paid: 4, watched: 5, failed: 1 }[it.status] || 2) >= s;
    const now = (s) => !done(s) && done(s - 1);
    const li = (s, title, sub, link) => h('li', { class: done(s) ? 'done' : now(s) ? 'now' : '' }, h('span', { class: 'b', html: done(s) ? ICON.check : '' }), h('div', {}, h('h3', {}, title), h('p', { class: 'small muted', style: 'margin:0' }, sub, link ? ' ' : '', link)));
    stepsBox.replaceChildren(
      li(1, 'Deposit confirmed', `${timeOf(it.created)}`, scanLink(it.depositTx)),
      li(2, 'Inside Hinkal', `The link to ${name} is hidden`),
      li(3, 'Payout scheduled', `${it.parts ? `2 parts (${it.parts.join(' + ')} ${tk}), ` : ''}arriving by ${timeOf(it.completionTime * 1000)}`),
      li(4, it.status === 'failed' ? 'Payout failed' : `Paid to ${name}`, it.payoutTx ? 'From Hinkal, not from you' : 'From Hinkal, not from you', it.payoutTx ? scanLink(it.payoutTx) : null),
      li(5, '20-minute fake watch', it.status === 'watched' ? `${it.fakes || 0} fakes of ${name} in your history` : 'Starts when the payout lands'));
  }

  async function poll() {
    if (stop || it.status !== 'scheduled' || !hinkal) return;
    try {
      const tx = await waitForPayout(hinkal, it.scheduleId, { everyMs: 15000, signal: ac.signal, onStatus: (s) => { if (s.txHash) store.updateActivity(it.id, { payoutTx: s.txHash }); } });
      store.updateActivity(it.id, { status: 'paid', payoutTx: tx.transactionHash || it.payoutTx, paidAt: Date.now() });
      if (stop) return;
      toast(`Paid to ${name}`); ping(`Paid to ${name}`); clearInterval(cdTimer); countdown.remove(); paint(); watch();
    } catch (e) {
      if (stop) return;
      if (/Hinkal reported/.test(e.message)) { store.updateActivity(it.id, { status: 'failed', error: 'Hinkal reported that this payout failed. Copy the receipt and contact Hinkal support with its schedule id.' }); paint(); }
      else retry = setTimeout(poll, 30000); // network hiccup: try again
    }
  }

  async function watch() {
    if (!['paid', 'watched'].includes(it.status)) return;
    const end = (it.paidAt || Date.now()) + 20 * 60000;
    const counter = h('span', { class: 'big-num', style: 'font-size:72px' }, String(it.fakes || 0));
    const clock = h('span', { class: 'muted small' });
    watchBox.replaceChildren(h('section', { class: 'card stack' }, h('p', { class: 'label' }, 'Watching your wallet'), h('div', { class: 'row' }, h('div', {}, counter, h('p', { class: 'muted', style: 'margin:0' }, `fakes of ${name} in your history`)), clock),
      h('p', { class: 'tiny muted', style: 'margin:0' }, `Public payments usually get their first fake in about ${mmss(P.median_seconds_to_first_fake)}.`)));
    while (!stop && Date.now() < end) {
      try { const r = await fakesSince(it.from, it.to, it.startBlock); store.updateActivity(it.id, { fakes: r.fakes.length }); counter.textContent = String(r.fakes.length); } catch { /* try again */ }
      const left = Math.max(0, end - Date.now()); clock.textContent = `${Math.ceil(left / 60000)} min left`;
      await new Promise((r) => setTimeout(r, 30000));
    }
    if (!stop) { store.updateActivity(it.id, { status: 'watched' }); paint(); clock.textContent = 'Done'; }
  }

  const share = () => copy(`A payment of ${fmtAmt(it.amount, tk)} ${tk} is on its way to you on BNB Chain. It arrives by ${timeOf(it.completionTime * 1000)}${it.payoutTx ? `: ${txUrl(it.payoutTx)}` : '.'}`, 'Message copied. Send it to ' + name);
  const receipt = () => copy([`Spoofless receipt`, `Amount: ${fmtAmt(it.amount, tk)} ${tk} to ${it.to}`, `Deposit: ${txUrl(it.depositTx)}`, it.payoutTx ? `Payout: ${txUrl(it.payoutTx)}` : `Payout due by ${new Date(it.completionTime * 1000).toISOString()}`, `Hinkal schedule: ${it.scheduleId}`].join('\n'), 'Receipt copied');

  paint();
  const showSuccess = it.justSent;
  // Live countdown to the arrival time; pings (sound, buzz, title) when the payout lands.
  const cdNum = h('b', { class: 'cd-num' }), cdBar = h('i');
  const countdown = h('div', { class: 'countdown', role: 'timer', 'aria-live': 'off' },
    h('div', { class: 'row' }, h('span', { class: 'label', style: 'margin:0' }, `${MODES[it.mode]?.label || 'Standard'} mode`), h('span', { class: 'small' }, `Arrives by ${timeOf(it.completionTime * 1000)}`)),
    cdNum, h('div', { class: 'bar' }, cdBar), h('p', { class: 'tiny muted', style: 'margin:0' }, 'Latest time. Hinkal can pay any moment before it. We ping you when it lands.'));
  const tick = () => {
    const left = Math.max(0, it.completionTime * 1000 - Date.now());
    const span = Math.max(1, it.completionTime * 1000 - it.created);
    const m = Math.floor(left / 60000), s = Math.floor((left % 60000) / 1000), hh = Math.floor(m / 60);
    cdNum.textContent = left ? (hh ? `${hh}h ${String(m % 60).padStart(2, '0')}m` : `${m}:${String(s).padStart(2, '0')}`) : 'Any moment now';
    cdBar.style.width = `${Math.min(100, 100 * (1 - left / span))}%`;
  };
  tick(); const cdTimer = setInterval(tick, 1000);
  if (it.justSent) store.updateActivity(it.id, { justSent: false });
  node.append(h('div', { class: 'grid two' },
    h('div', { class: 'stack' },
      h('a', { class: 'small muted', href: '#/activity', style: 'text-decoration:none' }, '< Activity'),
      showSuccess ? h('div', { class: 'success rise', role: 'status' }, h('span', { 'aria-hidden': 'true', html: '<svg class="tick" viewBox="0 0 52 52"><circle cx="26" cy="26" r="24"/><path d="M15 27l7 7 15-16"/></svg>' }), h('div', {}, h('b', {}, 'Deposit confirmed'), h('p', { class: 'small muted', style: 'margin:0' }, `Hinkal pays ${name} before ${timeOf(it.completionTime * 1000)}. Your wallet history won't show them.`))) : null,
      h('h1', {}, `${fmtAmt(it.amount, tk)} ${tk}`), h('p', { class: 'lede' }, `to ${name}, privately`),
      it.status === 'scheduled' ? countdown : it.status === 'failed' ? h('span', { class: 'tag red' }, 'NEEDS YOU') : h('span', { class: 'tag green' }, 'PAID'),
      h('div', { class: 'card' }, h('div', { class: 'reveal' }, stepsBox)),
      !hinkal && it.status === 'scheduled' ? h('p', { class: 'note' }, 'Reconnect your wallet and open this page again to refresh the payout status. Your payment keeps going either way.') : null,
      it.error ? h('p', { class: 'alert small' }, it.error) : null,
      it.status === 'failed' ? h('section', { class: 'card stack' }, h('h3', {}, 'Get the money back to your wallet'),
        h('p', { class: 'small muted', style: 'margin:0' }, 'If the payout failed after your deposit, the money waits in your Hinkal balance. This sends it back to your own wallet. Your wallet asks you to confirm.'),
        h('button', { class: 'btn ghost', type: 'button', onclick: async (e) => {
          const b = e.currentTarget; b.disabled = true;
          try {
            await ensureConnected();
            if (!hinkal) hinkal = await connectHinkal(session.signer);
            const txs = await recoverStuck(hinkal, tk, session.address);
            if (!txs.length) { toast('Nothing is stuck in your Hinkal balance for this token.'); b.disabled = false; return; }
            store.updateActivity(it.id, { recoverTx: txs[0] }); toast('Sent back to your wallet'); location.reload();
          } catch (err) { toast(explain(err), 'bad'); b.disabled = false; }
        } }, 'Send it back to my wallet'),
        it.recoverTx ? scanLink(it.recoverTx, 'Refund on BscScan') : null) : null),
    h('div', { class: 'stack' }, watchBox,
      h('section', { class: 'card stack' }, h('h3', {}, `Tell ${name} it is coming`), h('p', { class: 'small muted', style: 'margin:0' }, 'Copies a short message with the amount and arrival time. It never includes your wallet.'),
        h('div', { class: 'grid', style: 'grid-template-columns:1fr 1fr' }, h('button', { class: 'btn primary', onclick: share }, 'Copy message'), h('button', { class: 'btn ghost', onclick: receipt }, 'Copy receipt'))),
      h('section', { class: 'card kv' }, h('p', { class: 'label' }, 'Details'),
        h('div', { class: 'row' }, h('span', {}, 'You deposited'), h('span', {}, it.relayerFee != null ? `${fmtAmt(it.amount + it.fee + it.relayerFee, tk)} ${tk}` : `${fmtAmt(it.amount + it.fee, tk)} ${tk} + relayer fee`)),
        h('div', { class: 'row' }, h('span', {}, 'Hinkal fee (0.25%)'), h('span', {}, `${fmtAmt(it.fee, tk)} ${tk}`)),
        h('div', { class: 'row' }, h('span', {}, `Relayer fee${it.parts ? ' x2' : ''}`), h('span', { class: it.relayerFee != null ? '' : 'muted' }, it.relayerFee != null ? `${fmtAmt(it.relayerFee, tk)} ${tk}` : 'not recorded')),
        h('div', { class: 'row' }, h('span', {}, 'Deposit'), scanLink(it.depositTx, shortHash(it.depositTx))),
        it.payoutTx ? h('div', { class: 'row' }, h('span', {}, 'Payout'), scanLink(it.payoutTx, shortHash(it.payoutTx))) : null,
        h('div', {}, h('span', { class: 'muted' }, 'Paying to'), h('div', { style: 'margin-top:4px' }, addrChunks(it.to)))))));
  poll(); watch();
  return () => { stop = true; ac.abort(); clearInterval(cdTimer); clearTimeout(retry); };
}

// ---------- Activity: one history of sends, fakes caught and scans ----------
const STATUS = { scheduled: ['SCHEDULED', 'gold', 'Scheduled'], paid: ['PAID', 'green', 'Paid'], watched: ['PAID', 'green', 'Paid'], failed: ['NEEDS YOU', 'red', 'Needs you'] };
const shortA = (a) => `${a.slice(0, 6)} ... ${a.slice(-4)}`;
const nameOf = (a) => store.contactFor(a)?.name || shortA(a);

function historyRows() {
  const sends = store.activity.map((x) => ({
    kind: 'send', id: x.id, at: x.created, status: ['paid', 'watched'].includes(x.status) ? 'paid' : x.status, token: x.token || 'USDT', amount: x.amount,
    who: x.to, tx: x.payoutTx || x.depositTx, href: `#/track/${encodeURIComponent(x.id)}`, raw: x,
    title: `${fmtAmt(x.amount, x.token || 'USDT')} ${x.token || 'USDT'} to ${nameOf(x.to)}`,
    sub: x.status === 'scheduled' ? `Arrives by ${timeOf(x.completionTime * 1000)}` : ['paid', 'watched'].includes(x.status) ? `${x.fakes || 0} fakes in the 20-minute watch` : 'Payout needs you',
    search: [x.to, x.depositTx, x.payoutTx, x.scheduleId, x.amount, nameOf(x.to)].join(' '),
  }));
  const events = store.events.map((e) => e.type === 'fake' ? ({
    kind: 'fake', id: e.id, at: e.at, status: 'caught', token: e.token || 'USDT', amount: null, who: e.real, tx: e.plantedTx || null, href: `#/pay`,
    title: `Fake of ${nameOf(e.real)} stopped`, sub: `You pasted ${shortA(e.pasted)}`, search: [e.real, e.pasted, e.plantedTx, nameOf(e.real)].join(' '),
  }) : ({
    kind: 'scan', id: e.id, at: e.at, status: 'scan', token: null, amount: null, who: e.wallet, tx: null, href: `#/scan/${e.wallet}`,
    title: `Scanned ${nameOf(e.wallet)}`, sub: `${e.payments} payment${e.payments === 1 ? '' : 's'}, ${e.fakes} fake${e.fakes === 1 ? '' : 's'}`, search: [e.wallet, nameOf(e.wallet)].join(' '),
  }));
  return [...sends, ...events].sort((a, b) => b.at - a.at);
}

const csvCell = (v) => { const t = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
function exportCsv(rows) {
  const head = ['date', 'type', 'status', 'amount', 'token', 'address', 'contact', 'deposit_tx', 'payout_tx', 'hinkal_schedule', 'fakes'];
  const lines = rows.map((r) => [new Date(r.at).toISOString(), r.kind, r.status, r.amount ?? '', r.token ?? '', r.who, store.contactFor(r.who)?.name || '',
    r.raw?.depositTx || '', r.raw?.payoutTx || r.tx || '', r.raw?.scheduleId || '', r.raw?.fakes ?? ''].map(csvCell).join(','));
  const blob = new Blob([[head.join(','), ...lines].join('\n')], { type: 'text/csv' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `spoofless-history-${new Date().toISOString().slice(0, 10)}.csv` });
  document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  toast(`Exported ${rows.length} row${rows.length === 1 ? '' : 's'}`);
}

export async function activity(node) {
  const all = historyRows();
  const F = { kind: 'all', status: 'any', token: 'any', who: 'any', from: '', to: '', q: '' };
  const list = h('div', { class: 'list', 'aria-live': 'polite' });
  const count = h('span', { class: 'small muted' });
  const clear = h('button', { class: 'linkbtn', type: 'button', hidden: true }, 'Clear filters');
  const sel = (key, label, opts) => h('label', { class: 'field', style: 'gap:4px' }, h('span', { class: 'label' }, label),
    h('select', { class: 'input', style: 'font-family:var(--sans);padding:10px 12px', 'data-f': key, onchange: (e) => { F[key] = e.target.value; paint(); } }, opts.map(([v, l]) => h('option', { value: v }, l))));
  const date = (key, label) => h('label', { class: 'field', style: 'gap:4px' }, h('span', { class: 'label' }, label),
    h('input', { class: 'input', type: 'date', style: 'font-family:var(--sans);padding:10px 12px', 'data-f': key, onchange: (e) => { F[key] = e.target.value; paint(); } }));
  const search = h('input', { class: 'input', type: 'search', placeholder: 'Search name, address, amount or tx', style: 'font-family:var(--sans)', 'aria-label': 'Search history',
    oninput: (e) => { F.q = e.target.value.trim().toLowerCase(); paint(); } });
  const people = [...new Set(all.map((r) => r.who))];
  const kinds = [['all', 'All'], ['send', 'Private sends'], ['fake', 'Fakes caught'], ['scan', 'Scans']];
  const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Type' }, kinds.map(([k, l]) => h('button', { class: 'chip', type: 'button', 'data-k': k, 'aria-pressed': String(k === 'all'), onclick: () => { F.kind = k; paint(); } }, l)));
  const more = h('details', { class: 'card', style: 'padding:14px 16px' }, h('summary', { style: 'cursor:pointer;font-weight:600' }, 'More filters'),
    h('div', { class: 'grid', style: 'grid-template-columns:repeat(auto-fit,minmax(150px,1fr));margin-top:12px' },
      sel('status', 'Status', [['any', 'Any status'], ['scheduled', 'Scheduled'], ['paid', 'Paid'], ['failed', 'Needs you']]),
      sel('token', 'Token', [['any', 'Any token'], ['USDT', 'USDT'], ['USDC', 'USDC'], ['BNB', 'BNB']]),
      sel('who', 'Contact or address', [['any', 'Anyone'], ...people.map((a) => [a, nameOf(a)])]),
      date('from', 'From'), date('to', 'To')));

  const match = (r) => {
    if (F.kind !== 'all' && r.kind !== F.kind) return false;
    if (F.status !== 'any' && (r.kind !== 'send' || r.status !== F.status)) return false;
    if (F.token !== 'any' && r.token !== F.token) return false;
    if (F.who !== 'any' && r.who !== F.who) return false;
    if (F.from && r.at < new Date(`${F.from}T00:00:00`).getTime()) return false;
    if (F.to && r.at > new Date(`${F.to}T23:59:59.999`).getTime()) return false;
    if (F.q && !r.search.toLowerCase().includes(F.q) && !r.title.toLowerCase().includes(F.q)) return false;
    return true;
  };
  const active = () => F.kind !== 'all' || F.status !== 'any' || F.token !== 'any' || F.who !== 'any' || F.from || F.to || F.q;
  clear.addEventListener('click', () => {
    Object.assign(F, { kind: 'all', status: 'any', token: 'any', who: 'any', from: '', to: '', q: '' });
    search.value = ''; node.querySelectorAll('[data-f]').forEach((el) => { el.value = el.tagName === 'SELECT' ? el.options[0].value : ''; }); paint();
  });

  function row(r) {
    const tag = r.kind === 'send' ? STATUS[r.raw.status] : r.kind === 'fake' ? ['FAKE STOPPED', 'red'] : ['SCAN', 'ink'];
    return h('a', { class: 'item', href: r.href },
      h('div', { class: 'row' }, h('h3', {}, r.title), h('span', { class: `tag ${tag[1]}` }, tag[0])),
      h('div', { class: 'row small muted' }, h('span', {}, r.sub), h('span', {}, `${dateOf(r.at)}, ${timeOf(r.at)}`)),
      r.tx ? h('div', { class: 'row' }, h('span'), h('span', { class: 'scan-link', role: 'link', tabindex: '0', onclick: (e) => { e.preventDefault(); window.open(txUrl(r.tx), '_blank', 'noopener'); } }, h('span', { html: ICON.external }), 'BscScan')) : null);
  }

  function paint() {
    chips.querySelectorAll('.chip').forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.k === F.kind)));
    const rows = all.filter(match);
    clear.hidden = !active();
    count.textContent = all.length ? `${rows.length} of ${all.length}` : '';
    if (!all.length) {
      list.replaceChildren(h('div', { class: 'card', style: 'text-align:center;padding:36px 20px' }, h('h2', {}, 'Nothing here yet'),
        h('p', { class: 'muted' }, 'Private sends, fakes Spoofless stops and wallets you scan all show up here.'),
        h('div', { class: 'row', style: 'justify-content:center' }, h('a', { class: 'btn primary', href: '#/pay' }, 'Pay someone'), h('a', { class: 'btn ghost', href: '#/scan' }, 'Scan a wallet'))));
      return;
    }
    const what = { all: 'history', send: 'private sends', fake: 'fakes caught', scan: 'scans' }[F.kind];
    list.replaceChildren(...(rows.length ? rows.slice(0, 200).map(row) : [h('div', { class: 'card', style: 'text-align:center;padding:28px 20px' },
      h('h3', {}, `No ${what} match these filters`), h('p', { class: 'muted small' }, F.kind === 'fake' && !store.events.some((e) => e.type === 'fake') ? 'When Spoofless stops a fake you pasted, it is listed here.' : 'Try a wider date range or clear the filters.'),
      h('button', { class: 'btn quiet', type: 'button', onclick: () => clear.click() }, 'Clear filters'))]));
    exp.disabled = !rows.length; exp._rows = rows;
  }
  const exp = h('button', { class: 'btn ghost', type: 'button', onclick: () => exportCsv(exp._rows || []) }, 'Export CSV');

  node.append(
    h('div', { class: 'row', style: 'flex-wrap:wrap;align-items:flex-end' }, h('h1', { style: 'margin:0' }, 'Activity'), exp),
    h('div', { class: 'stack', style: 'margin-top:14px' }, search, chips, more, h('div', { class: 'row' }, count, clear), list),
    h('p', { class: 'tiny muted', style: 'text-align:center;margin-top:18px' }, 'Only you see this list. It lives in this browser, not on a Spoofless server. We do not run one.'));
  paint();
}

// ---------- Radar ----------
function angleFor(addr) { let s = 0; for (const c of addr) s = (s * 31 + c.charCodeAt(0)) % 360; return s; }
function ringPos(sec) { return sec <= 60 ? 0.22 * sec / 60 : sec <= 300 ? 0.22 + 0.33 * (sec - 60) / 240 : 0.55 + 0.45 * Math.min(1, (sec - 300) / 900); }
function radar(fakes, onPick) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 200 200'); svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', `${fakes.length} fakes plotted by how many minutes after the payment they arrived`);
  svg.innerHTML = `<defs><radialGradient id="sw" cx="0" cy="0" r="1"><stop offset="0" stop-color="#F0B90B" stop-opacity=".0"/></radialGradient>
  <linearGradient id="wedge" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#F0B90B" stop-opacity="0"/><stop offset="1" stop-color="#F0B90B" stop-opacity=".45"/></linearGradient></defs>
  <circle cx="100" cy="100" r="98" fill="#1a1610"/>
  ${[['1 min', .22], ['5 min', .55], ['20 min', 1]].map(([l, f]) => `<circle cx="100" cy="100" r="${92 * f}" fill="none" stroke="#463c28"/><text x="103" y="${100 - 92 * f + 9}" fill="#9a8458" font-size="7" font-family="Geist Mono, monospace">${l}</text>`).join('')}
  <g class="sweep"><path d="M100 100 L100 8 A92 92 0 0 1 165 35 Z" fill="url(#wedge)"/><line x1="100" y1="100" x2="165" y2="35" stroke="#F0B90B" stroke-width="1.2"/></g>
  <circle cx="100" cy="100" r="4" fill="#F0B90B"/>`;
  fakes.forEach((f, i) => {
    const a = (angleFor(f.fake + i) * Math.PI) / 180, r = 92 * Math.max(0.08, ringPos(f.sec));
    const c = document.createElementNS(NS, 'circle');
    c.setAttribute('cx', 100 + Math.cos(a) * r); c.setAttribute('cy', 100 + Math.sin(a) * r); c.setAttribute('r', 4.5); c.setAttribute('fill', '#d63024');
    c.setAttribute('class', 'blip'); c.setAttribute('tabindex', '0'); c.setAttribute('role', 'button'); c.setAttribute('aria-label', `Fake ${i + 1}, ${mmss(f.sec)} after the payment`);
    c.style.animationDelay = `${reducedMotion() ? 0 : 0.25 * i}s`; c.style.transformOrigin = `${100 + Math.cos(a) * r}px ${100 + Math.sin(a) * r}px`;
    c.addEventListener('click', () => onPick(f, i)); c.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(f, i); } });
    svg.append(c);
  });
  return h('div', { class: 'radar' }, svg);
}

// ---------- Scan ----------
// What the scan needs to find the sample payment: its hash, who was paid, and the block our count reached.
const sampleRef = (x) => ({ tx: x.payment_tx, payee: x.payee, token: x.token, near: proofData.head_block });

export async function scan(node, addr) {
  const example = P.examples?.[0];
  const input = h('input', { class: 'input', placeholder: '0x... any BNB address', value: addr || '', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'BNB address to scan' });
  const hours = h('select', { class: 'input', style: 'max-width:160px;font-family:var(--sans)', 'aria-label': 'How far back' }, [6, 24, 72].map((x) => h('option', { value: x, selected: x === 24 }, x === 72 ? 'Last 3 days' : `Last ${x} hours`)));
  const go = h('button', { class: 'btn primary', type: 'button' }, 'Scan');
  const out = h('div', { 'aria-live': 'polite', class: 'scan-out' });
  let runId = 0, left = false;
  // aroundTx: scan only the 20 minutes after that payment (the sample wallet from our count).
  const run = async ({ aroundTx = null } = {}) => {
    const mine = ++runId;
    const r = checkRecipient(input.value);
    if (!r.ok) { out.replaceChildren(h('p', { class: 'note' }, r.reason)); return; }
    if (location.hash !== `#/scan/${r.address}`) history.replaceState(null, '', `#/scan/${r.address}`);
    const fill = h('i', { style: 'background:var(--gold);transform:scaleX(0);animation:none;transition:transform .3s;transform-origin:left' });
    const what = h('p', { class: 'muted small', style: 'margin:0' }, 'Reading this wallet from BNB Chain...');
    out.replaceChildren(h('div', { class: 'card stack' }, what, h('div', { class: 'bar' }, fill), h('div', { class: 'skeleton', style: 'height:160px' })));
    out.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
    go.disabled = true;
    try {
      const res = await scanWallet(r.address, { hours: Number(hours.value), aroundTx, onProgress: (p, text) => { if (mine !== runId) return; fill.style.transform = `scaleX(${p})`; if (text) what.textContent = text; } });
      if (mine !== runId || left) return; // a newer scan started, or you left the page
      store.addEvent({ type: 'scan', wallet: res.wallet, payments: res.payments.length, fakes: res.payments.reduce((n, p) => n + p.fakes.length, 0) });
      showScan(out, res);
    } catch (e) {
      if (mine !== runId || left) return;
      // For the wallet from our count, show what the count found, clearly marked as saved.
      if (savedFor(r.address)) { showScan(out, savedScan(r.address), { failedLive: true, why: `${String(e?.message || e).slice(0, 160)}. Servers: ${serverReport()}` }); return; }
      out.replaceChildren(h('div', { class: 'alert stack' }, h('b', {}, 'Could not read BNB Chain right now.'),
        h('p', { class: 'small', style: 'margin:0' }, historyRefused() ? 'The free BNB servers only share the last few minutes of history, so they refused this search. Nothing is wrong with this wallet.' : 'The free public servers are busy or refused this search. Nothing is wrong with this wallet. Try again in a minute, or pick a shorter time.'),
        h('details', { class: 'tiny muted' }, h('summary', {}, 'Details'), `${String(e?.message || e).slice(0, 160)}. Servers: ${serverReport()}`),
        h('button', { class: 'btn ghost', type: 'button', onclick: () => run({ aroundTx }) }, 'Try again')));
    } finally { if (mine === runId) go.disabled = false; }
  };
  go.addEventListener('click', () => run());
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { input.blur(); run(); } });
  node.append(
    h('h1', {}, 'Scan a wallet'), h('p', { class: 'lede' }, 'See every fake that scammers planted after its payments. Any BNB wallet. No login, no wallet connect needed.'),
    h('div', { class: 'card stack' }, h('label', { class: 'label' }, 'BNB address'), input, h('div', { class: 'row', style: 'flex-wrap:wrap' }, hours, go)),
    example ? h('p', { class: 'small muted' }, 'Or try a real wallet from our count: ', h('button', { class: 'linkbtn', onclick: () => { input.value = example.payer; run({ aroundTx: sampleRef(example) }); } }, 'one that got faked after a payment on BNB')) : null,
    h('div', { style: 'height:16px' }), out,
    h('section', { class: 'grid two scan-why' }, statCard(), howItWorks()));
  if (addr) run(savedFor(addr) && example && addr.toLowerCase() === example.payer ? { aroundTx: sampleRef(example) } : {});
  return () => { left = true; runId++; };
}

// Home: the problem in one line, Spot the fake on a real wallet from our count, the numbers, and a way in.
export async function landing(node) {
  const x = P.examples?.[0];
  const tryBtn = () => h('a', { class: 'btn primary', href: '#/pay' }, 'Try Spoofless');
  const spot = x ? spotFake(x) : null;
  // How it works gets a slow loop: gold runs down the line and each step lights as it passes.
  const how = howItWorks(); how.classList.add('flow-loop');
  const io = 'IntersectionObserver' in window ? new IntersectionObserver((es) => how.classList.toggle('off', !es.some((e) => e.isIntersecting))) : null;
  io?.observe(how);
  node.append(
    h('section', { class: 'home-hero' },
      h('div', {},
        h('p', { class: 'home-eyebrow' }, 'Private payments on BNB Chain'),
        h('h1', {}, 'Scammers copy the address you just paid.'),
        h('p', { class: 'lede' }, 'Minutes after you pay someone, a look-alike address lands in your wallet history, hoping you copy it next time. Spoofless pays through Hinkal, so ', h('b', {}, 'there is nothing to copy.')),
        h('div', { class: 'home-cta' }, tryBtn(), h('a', { class: 'linkbtn', href: '#/scan' }, 'Check your own wallet'))),
      spot),
    h('section', { class: 'home-two' }, statCard(), how),
    h('section', { class: 'home-band' }, h('div', {}, h('h2', {}, 'Pay without leaving a trail.'), h('p', {}, 'USDT, USDC or BNB. No sign up. Your wallet pays Hinkal, Hinkal pays them.')), tryBtn()),
    footer());
  return () => { spot?.stop(); io?.disconnect(); };
}

// The three-step explainer, shown on Scan (moved from Pay so Pay has room for the send box).
function howItWorks() {
  return h('section', { class: 'card' }, h('p', { class: 'label' }, 'How it works'),
          h('ol', { class: 'steps', style: 'margin-top:12px' },
            [['You pay into Hinkal', 'Your wallet history shows a deposit, nothing more.'], ['Hinkal pays them later', 'From its own pool, at the time you pick.'], ['Scammers see no payee', 'No address to copy, so no fake arrives.']]
              .map(([a, b], i) => h('li', { class: 'done' }, h('span', { class: 'b', style: 'background:var(--surface);border-color:var(--line);font:600 14px var(--mono)' }, String(i + 1)), h('div', {}, h('h3', {}, a), h('p', { class: 'muted small', style: 'margin:0' }, b))))));
}

// Saved fakes from our count keep only the first fake's transaction, so the others link to the fake address.
const addrLinkFor = (a) => h('a', { class: 'scan-link', href: addrUrl(a), target: '_blank', rel: 'noopener' }, h('span', { html: ICON.external }), 'Fake address on BscScan');

function showScan(out, res, { failedLive = false, why = '' } = {}) {
  const span = res.saved ? 'in our Dec 23 count' : res.around ? 'in the 20 minutes after the payment from our count' : `in the last ${res.hours === 72 ? '3 days' : res.hours + ' hours'}`;
  const savedNote = res.saved ? h('p', { class: 'note', html: `${ICON.warn}<span>${failedLive ? (historyRefused() ? 'The free BNB servers do not share history this old, so this is ' : 'Live BNB data could not be read just now, so this is ') : 'This is '}the saved result from our count on Dec 23, not a live read.</span>` }) : null;
  if (savedNote && why) savedNote.append(h('details', { class: 'tiny muted', style: 'margin-left:auto' }, h('summary', {}, 'Details'), why));
  if (!res.payments.length) {
    out.replaceChildren(h('div', { class: 'scan-empty' }, h('span', { class: 'se-icon', html: ICON.clock }),
      h('div', {}, h('b', {}, 'No USDT or USDC payments from this wallet'), h('p', { class: 'small muted', style: 'margin:2px 0 0' }, `Nothing to check ${span}. Pick a longer time, or scan the wallet that sent the payment.`))));
    return;
  }
  let idx = 0;
  const box = h('div');
  const paint = () => {
    const p = res.payments[idx];
    const detail = h('div', { 'aria-live': 'polite' });
    const pick = (f, i) => detail.replaceChildren(h('div', { class: 'card stack rise', style: 'border-color:var(--red)' },
      h('p', { class: 'label', style: 'color:var(--red)' }, `Fake ${i + 1} of ${p.fakes.length}, ${mmss(f.sec)} after, ${f.kind}${f.level === 'likely' ? ', 3-character match' : ''}`),
      h('div', {}, h('p', { class: 'label' }, 'Real payee'), addrChunks(p.payee)), h('div', {}, h('p', { class: 'label' }, 'Fake'), addrChunks(f.fake, { diffWith: p.payee, mark: true })), (f.tx ? scanLink(f.tx, 'Open the fake on BscScan') : addrLinkFor(f.fake))));
    box.replaceChildren(h('div', { class: 'grid two' },
      h('div', { class: 'card stack' },
        h('div', { class: 'row', style: 'flex-wrap:wrap' }, h('p', { class: 'label', style: 'margin:0' }, `Payment ${idx + 1} of ${res.payments.length}`),
          h('div', { class: 'chips' }, h('button', { class: 'chip', disabled: idx === 0, onclick: () => { idx--; paint(); } }, 'Prev'), h('button', { class: 'chip', disabled: idx === res.payments.length - 1, onclick: () => { idx++; paint(); } }, 'Next'))),
        h('h2', {}, `${fmtUsd(p.amount)} ${p.token} paid`), scanLink(p.tx, 'Open the payment on BscScan'),
        radar(p.fakes, pick),
        h('p', { class: 'small', style: 'margin:0;text-align:center' }, p.fakes.length ? h('b', { style: 'color:var(--red)' }, `${p.fakes.length} fake${p.fakes.length > 1 ? 's' : ''} in 20 minutes. Tap a dot.`) : h('b', {}, 'No fakes after this payment.')),
        h('p', { class: 'tiny muted', style: 'margin:0;text-align:center' }, 'Rings show time after the payment: 1, 5 and 20 minutes.')),
      h('div', { class: 'stack' }, detail,
        h('div', { class: 'card stack' }, h('p', { class: 'label' }, 'Every fake'), p.fakes.length ? p.fakes.map((f, i) => h('div', { class: 'row small', style: 'flex-wrap:wrap' }, h('span', { style: 'font-family:var(--mono)' }, `+${mmss(f.sec)}  ${f.kind}`), (f.tx ? scanLink(f.tx) : addrLinkFor(f.fake)))) : h('p', { class: 'muted small', style: 'margin:0' }, 'None.')),
        h('div', { class: 'card' }, h('p', { class: 'label' }, 'Paid to'), addrChunks(p.payee)))));
    if (p.fakes.length) pick(p.fakes[0], 0);
  };
  const total = res.payments.reduce((s, p) => s + p.fakes.length, 0);
  const clean = !total ? h('div', { class: 'scan-clean' }, h('span', { class: 'sc-icon', html: ICON.tick }), h('div', {}, h('b', {}, 'No fakes found'), h('p', { class: 'small', style: 'margin:2px 0 0' }, `${res.payments.length} payment${res.payments.length > 1 ? 's' : ''} checked ${span}. No look-alike address showed up in the 20 minutes after any of them.`))) : null;
  out.replaceChildren(savedNote || '', clean || '', h('p', { class: 'small' }, h('b', {}, `${res.payments.length} payment${res.payments.length > 1 ? 's' : ''}, ${total} fake${total === 1 ? '' : 's'}`), ` ${span}.${res.more ? ' Showing the newest 25.' : ''} `, h('a', { class: 'scan-link', href: addrUrl(res.wallet), target: '_blank', rel: 'noopener' }, h('span', { html: ICON.external }), 'Wallet on BscScan')), box);
  paint();
}

// ---------- Proof ----------
// "How fast and what kind": a tiny timeline of when the first fake lands, then the kinds of fake.
function fastCard(kinds) {
  const q = P.quartile_seconds_to_first_fake[0], med = P.median_seconds_to_first_fake;
  const max = Math.max(180, Math.ceil((med * 1.5) / 60) * 60);
  const at = (s) => `${Math.min(100, (100 * s) / max).toFixed(1)}%`;
  const kind = (icon, label, n) => h('div', { class: 'kind-row' }, h('span', { class: 'kind-ic', html: icon }), h('span', {}, label), h('b', {}, n));
  return h('section', { class: 'card stack' }, h('p', { class: 'label' }, 'How fast and what kind'),
    h('div', { class: 'fast-line', role: 'img', 'aria-label': `A quarter of fakes landed within ${mmss(q)}, half within ${mmss(med)} of the payment.` },
      h('div', { class: 'fl-track' }, h('i', { class: 'fl-fill', style: `width:${at(med)}` }),
        h('span', { class: 'fl-mark q', style: `left:${at(q)}` }), h('span', { class: 'fl-mark m', style: `left:${at(med)}` })),
      h('div', { class: 'fl-labels' },
        h('span', { class: 'fl-lab', style: `left:${at(q)}` }, h('b', {}, mmss(q)), h('small', {}, 'a quarter')),
        h('span', { class: 'fl-lab', style: `left:${at(med)}` }, h('b', {}, mmss(med)), h('small', {}, 'half'))),
      h('div', { class: 'fl-ends' }, h('span', {}, 'Payment'), h('span', {}, `${max / 60} min`))),
    h('div', { class: 'kinds' },
      kind(ICON.coin, 'Fake token named like a stablecoin', kinds.fake_token || 0),
      kind(ICON.feather, 'Tiny real transfer', kinds.tiny || 0),
      kind(ICON.zero, 'Zero value transfer', kinds.zero_value || 0)));
}

export async function proof(node) {
  const pct = (a, b) => (b ? (100 * a) / b : 0);
  const bar = (label, n, total, color) => h('div', {}, h('div', { class: 'row' }, h('b', {}, label), h('b', { style: `color:${color}` }, `${n} of ${total}`)),
    h('div', { class: 'bar', style: 'margin-top:8px' }, h('i', { style: `width:${pct(n, total)}%;background:${color}` })));
  const kinds = P.first_fake_kinds || {};
  node.append(h('div', { class: 'grid two' },
    h('div', { class: 'stack' },
      h('h1', {}, 'The count'),
      h('p', { class: 'lede' }, `Real BNB Chain payments, ${HK.lookback_days} days to ${dateOf(Date.parse(proofData.run_finished))}. Public data only. Anyone can run it again.`),
      h('div', { class: 'stack', style: 'gap:12px' },
      h('div', { class: 'vs' },
        h('section', { class: 'vs-card bad' },
          h('p', { class: 'vs-k' }, 'Public payments'),
          h('p', { class: 'vs-n' }, `${Math.round(RUN_MEDIAN)}%`, h('span', {}, ' faked')),
          h('p', { class: 'vs-sub' }, `middle of ${RUNS.length} counts, ${Math.round(RUN_LOW)}% to ${Math.round(RUN_HIGH)}%`)),
        h('section', { class: 'vs-card good' },
          h('span', { class: 'vs-tick', html: ICON.tick }),
          h('p', { class: 'vs-k' }, 'Only through Hinkal'),
          h('p', { class: 'vs-n' }, `${Math.round(pct(hinkalOnly.faked, hinkalOnly.n))}%`, h('span', {}, ' faked')),
          h('p', { class: 'vs-sub' }, `${hinkalOnly.faked} of ${hinkalOnly.n} payments`))),
      h('p', { class: 'small muted', style: 'margin:2px 2px 0' }, `The latest count found ${P.payee_faked} of ${P.payments} public payments ($${P.amount_range_usd[0]} to $${P.amount_range_usd[1]}) faked; every count is listed below. Faked means a copy of the payee (same first 4 and last 4 characters) landed in the payer's history within ${proofData.window_minutes} minutes.`)),
      fastCard(kinds),
      (proofData.real_sends || []).length ? h('section', { class: 'card stack' }, h('p', { class: 'label' }, `Our own real sends (${proofData.real_sends.length})`),
        h('p', { class: 'small', style: 'margin:0' }, `Paid through Spoofless on ${dateOf(Date.parse(proofData.real_sends[0].payout_time))}, between two of our own wallets. Each payout came from Hinkal's pool, and neither wallet's history shows the other.`),
        proofData.real_sends.map((r) => h('div', { class: 'rows small' },
          h('div', { class: 'row' }, h('b', {}, `${r.payout} ${r.token}`), h('span', { class: 'muted' }, `paid out ${r.minutes_to_payout} min after the deposit`)),
          h('div', { class: 'row' }, h('span', {}, `Deposit, ${r.deposit} ${r.token} into Hinkal`), scanLink(r.deposit_tx, shortHash(r.deposit_tx))),
          h('div', { class: 'row' }, h('span', {}, `Payout, ${r.payout} ${r.token} from the pool`), scanLink(r.payout_tx, shortHash(r.payout_tx))),
          r.fakes_on_payer_20min !== undefined ? h('div', { class: 'row' }, h('span', {}, 'Fakes on the sender, 20 min after'), h('b', { style: 'color:var(--green)' }, String(r.fakes_on_payer_20min))) : null)),
        h('p', { class: 'tiny muted', style: 'margin:0' }, 'The USDT payout came after 4 minutes, so its amount and time could still be matched. The BNB one waited 53 minutes. A longer wait or Split makes matching harder.')) : null,
      h('section', { class: 'card stack' }, h('p', { class: 'label' }, 'Limits we found'),
        h('div', {}, h('h3', {}, 'Timing'), h('p', { class: 'small muted', style: 'margin:0' }, `${HK.payouts_with_one_matching_deposit} of ${HK.payouts_matched_to_a_deposit} Hinkal payouts matched just one deposit by amount and time. Median gap: ${HK.median_minutes_deposit_to_payout} minutes. Spoofless adds a random delay.`)),
        h('div', {}, h('h3', {}, 'Mixing public and private'), h('p', { class: 'small muted', style: 'margin:0' }, `${hinkalAlsoPublic} Hinkal payer also paid the same person in public, and got faked. Spoofless warns you about this.`)),
        h('div', {}, h('h3', {}, 'Pool look-alikes'), h('p', { class: 'small muted', style: 'margin:0' }, `${HK.depositors_sent_fakes_of_hinkal} of ${HK.deposits} depositors got a fake of the Hinkal pool address. You never paste that one.`)))),
    h('div', { class: 'stack' },
      h('section', { class: 'card stack' }, h('p', { class: 'label' }, `Every count so far (${RUNS.length})`),
        h('p', { class: 'small muted', style: 'margin:0' }, 'Each count takes a fresh sample of recent payments, so the public number moves. Hinkal-only payments stayed at 0 or 1.'),
        h('div', { class: 'rows small' }, RUNS.slice().reverse().map((r) => h('div', { class: 'row' },
          h('span', { style: 'font-family:var(--mono)' }, `${dateOf(Date.parse(r.finished))} ${timeOf(Date.parse(r.finished))}`),
          h('span', {}, h('b', { style: 'color:var(--red)' }, `${r.public_faked}/${r.public_payments}`), ' public, ', h('b', { style: 'color:var(--gold-ink)' }, `${r.hinkal_only_faked}/${r.hinkal_only_payouts}`), ' Hinkal'))))),
      SELF ? h('section', { class: 'card stack' }, h('p', { class: 'label' }, 'We attacked our own rule'),
        h('p', { class: 'small', style: 'margin:0' }, `Our first rule needed 4 matching characters at each end. On real BNB histories it caught ${SELF.caught_by_rule} of ${SELF.near_fakes} near-fakes and missed ${SELF.missed_by_rule}, which copied only 3 at one end. Spoofless now warns on those too.`),
        WIDE ? h('p', { class: 'small muted', style: 'margin:0' }, `With the wider rule: ${WIDE.public_payee_faked} of ${WIDE.public_payments} public payments faked, and ${WIDE.hinkal_payee_faked_not_paid_in_public} of ${WIDE.hinkal_payouts_not_paid_in_public} Hinkal-only payments.`) : null,
        (SELF.missed_examples || []).slice(0, 4).map((m) => h('div', { class: 'row small', style: 'flex-wrap:wrap' },
          h('a', { class: 'scan-link', href: addrUrl(m.near_fake), target: '_blank', rel: 'noopener' }, h('span', { html: ICON.external }), `${m.near_fake.slice(0, 7)}...${m.near_fake.slice(-5)}`),
          h('span', { class: 'muted' }, `${m.shared_start} + ${m.shared_end} matching`), scanLink(m.payment_tx, 'payment')))) : null,
      h('section', { class: 'card stack' }, h('p', { class: 'label' }, 'Check it yourself'), h('p', { class: 'small muted', style: 'margin:0' }, 'Real payments and the fakes that followed. Both open on BscScan.'),
        (P.examples || []).slice(0, 8).map((x) => h('div', { class: 'item', style: 'padding:12px 14px' },
          h('div', { class: 'row small' }, h('span', { class: 'muted' }, `${fmtUsd(x.amount)} ${x.token} payment`), scanLink(x.payment_tx, shortHash(x.payment_tx))),
          h('div', { class: 'row small' }, h('span', { style: 'color:var(--red)' }, `+${mmss(x.seconds)} ${x.kind.replace('_', ' ')}`), scanLink(x.first_fake_tx, shortHash(x.first_fake_tx)))))),
      h('section', { class: 'card stack' }, h('p', { class: 'label' }, 'How we counted'),
        h('ol', { class: 'small', style: 'margin:0;padding-left:20px;display:grid;gap:6px' },
          h('li', {}, `Take ${P.payments} real wallet-to-wallet USDT and USDC payments from recent BNB blocks.`),
          h('li', {}, `Watch each payer for ${proofData.window_minutes} minutes after the payment.`),
          h('li', {}, 'Count any transfer with an address that matches the payee\'s first 4 and last 4 characters.'),
          h('li', {}, `Do the same for ${HK.lookback_days} days of payouts from Hinkal's BNB pool.`))),
      h('section', { class: 'card dark stack' }, h('p', { class: 'label' }, 'Run it again'), h('p', { class: 'small', style: 'margin:0' }, 'Node 22, no installs, no keys in the code.'),
        h('code', { style: 'font:500 16px var(--mono);color:var(--gold)' }, 'node count/count.mjs'),
        h('p', { class: 'tiny muted', style: 'margin:0' }, `This page shows the run that finished ${new Date(proofData.run_finished).toUTCString()}, block ${proofData.head_block}.`)))),
    footer());
}

// ---------- Connect ----------
export async function connectView(node) {
  const err = h('div', { 'aria-live': 'polite' });
  const btn = h('button', { class: 'btn primary block', type: 'button' }, h('span', { html: ICON.wallet }), 'Connect wallet');
  const go = async () => {
    err.replaceChildren(); btn.disabled = true; btn.classList.add('busy');
    try {
      await openConnect();
      if (session.address) { if (session.chainId !== 56) await switchToBnb(); toast(`Connected ${session.name || 'wallet'}`); location.hash = '#/pay'; }
    } catch (e) { err.replaceChildren(h('p', { class: 'alert small' }, explain(e))); }
    finally { btn.disabled = false; btn.classList.remove('busy'); }
  };
  btn.addEventListener('click', go);
  node.append(h('div', { class: 'grid two' },
    h('div', { class: 'stack' }, h('h1', {}, 'Connect a wallet'), h('p', { class: 'lede' }, 'to pay privately. Spoofless never holds your keys or your money.'),
      h('div', { class: 'card stack' }, btn,
        h('p', { class: 'tiny muted', style: 'margin:0' }, 'Trust Wallet, MetaMask, Binance Wallet, OKX and hundreds more through WalletConnect. On a phone it opens your wallet app; on a computer, scan the QR code with it.')),
      err),
    h('div', { class: 'stack' },
      h('section', { class: 'card dark stack' }, h('h3', {}, 'Just looking?'), h('p', { class: 'small muted', style: 'margin:0' }, 'Scan any BNB wallet for fakes. No connect, no sign up.'), h('a', { class: 'scan-link', href: '#/scan' }, 'Scan a wallet')),
      h('section', { class: 'card stack' }, h('p', { class: 'label' }, 'What your wallet will ask'),
        [['Switch to BNB Chain', 'Only if you are on another network.'], ['Sign in to Hinkal', 'A free signature, no gas. It creates your private account.'], ['Approve and deposit', 'Shown before anything moves. You can cancel any step.']]
          .map(([a, b], i) => h('div', {}, h('h3', {}, `${i + 1}. ${a}`), h('p', { class: 'small muted', style: 'margin:0' }, b)))))));
  if (session.address) location.replace('#/pay');
}

// ---------- Settings ----------
export async function settings(node) {
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Default payment mode', style: 'grid-template-columns:repeat(4,1fr)' }, Object.entries(MODES).map(([k, m]) => h('button', { type: 'button', 'aria-pressed': String((store.settings.mode || 'standard') === k), onclick: (e) => { store.setSetting('mode', k); seg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', 'false')); e.currentTarget.setAttribute('aria-pressed', 'true'); toast(`Default mode: ${m.label}`); } }, m.label, h('small', {}, m.privacy))));
  const tog = (key, label) => { const t = h('input', { type: 'checkbox', class: 'toggle', checked: store.settings[key], id: key, onchange: (e) => store.setSetting(key, e.target.checked) }); return h('label', { class: 'row', for: key }, h('span', {}, label), t); };
  node.append(h('div', { class: 'grid two' },
    h('div', { class: 'stack' }, h('h1', {}, 'Settings'),
      h('section', { class: 'card stack' }, h('p', { class: 'label' }, 'Default payment mode'), seg, h('p', { class: 'tiny muted', style: 'margin:0' }, 'Pay opens on this mode. Longer waits and splits make a payment harder to match to your deposit.')),
      h('section', { class: 'card rows' },
        h('a', { class: 'row', href: '#/contacts', style: 'text-decoration:none;border-top:0' }, h('span', {}, 'Saved contacts'), h('span', { class: 'muted' }, `${store.contacts.length}  >`)),
        tog('warnNew', 'Warn me about first-time recipients'), tog('checkHistory', 'Check pasted addresses against my history'))),
    h('div', { class: 'stack' },
      h('section', { class: 'card stack' }, h('p', { class: 'label' }, 'Wallet'),
        session.address ? [h('p', { class: 'small', style: 'margin:0' }, `${session.name || 'Wallet'} on ${session.chainId === 56 ? 'BNB Chain' : 'another network'}`), addrChunks(session.address),
          h('div', { class: 'row' }, h('a', { class: 'scan-link', href: addrUrl(session.address), target: '_blank', rel: 'noopener' }, h('span', { html: ICON.external }), 'BscScan'), h('button', { class: 'btn danger', onclick: () => { disconnect(); hinkal = null; toast('Disconnected'); location.hash = '#/pay'; } }, 'Disconnect'))]
          : h('a', { class: 'btn primary', href: '#/connect' }, 'Connect a wallet')),
      h('section', { class: 'card stack' }, h('p', { class: 'label' }, 'Your data'), h('p', { class: 'small muted', style: 'margin:0' }, 'Contacts and activity live only in this browser. No account, no cookies, no analytics.'),
        h('button', { class: 'btn quiet', onclick: () => { if (confirm('Clear contacts, activity and settings from this browser?')) { localStorage.removeItem('spoofless.v1'); location.reload(); } } }, 'Clear this browser\'s data')),
      h('a', { class: 'btn ghost', href: '#/help' }, 'Help and limits'))));
}

// ---------- Contacts ----------
export async function contacts(node) {
  const name = h('input', { class: 'input', placeholder: 'Name, e.g. Landlord', style: 'font-family:var(--sans)', maxlength: 32, 'aria-label': 'Contact name' });
  const addr = h('input', { class: 'input', placeholder: '0x...', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Contact address' });
  const list = h('div', { class: 'rows' });
  const paint = () => list.replaceChildren(...(store.contacts.length ? store.contacts.map((c) => h('div', { class: 'row', style: 'align-items:flex-start;flex-wrap:wrap' },
    h('div', {}, h('h3', {}, c.name), addrChunks(c.address)), h('button', { class: 'btn danger', onclick: () => { store.removeContact(c.address); paint(); } }, 'Remove'))) : [h('p', { class: 'muted small' }, 'No saved contacts yet. Save the people you pay, and you will never need to copy their address from your history again.')]));
  node.append(h('a', { class: 'small muted', href: '#/settings', style: 'text-decoration:none' }, '< Settings'), h('h1', {}, 'Contacts'),
    h('div', { class: 'grid two' }, h('section', { class: 'card' }, list),
      h('section', { class: 'card stack' }, h('p', { class: 'label' }, 'Save a contact'), name, addr,
        h('button', { class: 'btn primary', onclick: () => { const r = checkRecipient(addr.value); if (!name.value.trim()) return toast('Add a name', 'bad'); if (!r.ok) return toast(r.reason, 'bad'); store.addContact(name.value.trim(), r.address); name.value = ''; addr.value = ''; paint(); toast('Saved'); } }, 'Save'),
        h('p', { class: 'tiny muted', style: 'margin:0' }, 'Get the address straight from the person, never from your wallet history.'))));
  paint();
}

// ---------- Help ----------
export async function help(node) {
  node.append(h('h1', {}, 'Help'), h('div', { class: 'grid two' },
    h('section', { class: 'card stack' }, h('h2', {}, 'What Spoofless can not hide'),
      h('ul', { style: 'margin:0;padding-left:20px;display:grid;gap:8px' }, h('li', {}, 'That you used Hinkal. The deposit is public.'), h('li', {}, 'The amount and time, if both are unusual. The random delay helps.'), h('li', {}, 'Anything you also pay in public to the same person.'), h('li', {}, 'Your wallet address, to the website you connect it to.'), h('li', {}, 'USDT and USDC can freeze any address, Hinkal\'s pool included. Hinkal lists this as a risk.'))),
    h('section', { class: 'card' }, faq())), footer());
}

export async function notFound(node) {
  node.append(h('div', { class: 'card', style: 'text-align:center;padding:48px 20px' }, h('p', { class: 'label' }, '404'), h('h1', {}, 'Nothing here'), h('p', { class: 'muted' }, 'This page does not exist. Unlike the fakes in your history.'), h('a', { class: 'btn primary', href: '#/pay' }, 'Go to Pay')));
}

// ---------- Pay-me link ----------
// The person being paid makes a link with their address in it and sends it to the payer.
// The payer opens it and Pay fills in that address, so nobody copies an address out of a wallet history.
const cleanNote = (t) => String(t || '').replace(/[\u0000-\u001f\u007f<>\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '').replace(/0x[0-9a-fA-F]{6,}/g, '[address removed]').trim().slice(0, 60);
const cleanAmt = (t) => { const n = parseFloat(String(t || '').replace(',', '.')); return n > 0 && n < 1e9 ? String(Math.round(n * 100) / 100) : ''; };
export const payLink = (address, amount, note) => `${location.origin}${location.pathname}#/p/${address}/${cleanAmt(amount)}/${encodeURIComponent(cleanNote(note))}`;

export function openLink(node, address = '', amount = '', note = '') {
  const r = checkRecipient(address);
  if (!r.ok) {
    node.append(h('h1', {}, 'This pay-me link is broken'), h('p', { class: 'lede' }, 'The address in it is not a full BNB Chain address. Ask the person to send the link again.'), h('a', { class: 'btn primary', href: '#/pay' }, 'Go to Pay'));
    return;
  }
  sessionStorage.setItem(DRAFT, JSON.stringify({ to: r.address, amount: cleanAmt(amount), viaLink: true, note: cleanNote(note) }));
  location.replace('#/pay');
}

export function getPaid(node) {
  const addr = h('input', { class: 'input', id: 'me', placeholder: '0x... your address', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', value: session.address || '' });
  const amt = h('input', { id: 'req-amt', inputmode: 'decimal', placeholder: 'Optional', 'aria-label': 'Amount in US dollars, optional. They can pay in USDT or USDC' });
  const note = h('input', { class: 'input', id: 'req-note', placeholder: 'Optional, e.g. December rent', maxlength: 60, style: 'font-family:var(--sans)' });
  const out = h('div', { class: 'stack', 'aria-live': 'polite' });
  function paint() {
    const r = checkRecipient(addr.value);
    if (!r.ok) { out.replaceChildren(addr.value.trim() ? h('p', { class: 'tiny', style: 'color:var(--red);margin:0' }, r.reason) : h('p', { class: 'tiny muted', style: 'margin:0' }, session.address ? '' : 'Connect a wallet to fill this in, or paste the address you get paid at.')); return; }
    const link = payLink(r.address, amt.value, note.value);
    const shareable = typeof navigator.share === 'function';
    out.replaceChildren(
      h('div', { class: 'link-out' }, h('span', { class: 'label' }, 'Your pay-me link'), h('code', { class: 'link-text' }, link)),
      h('div', { class: 'row', style: 'gap:10px;justify-content:flex-start;flex-wrap:wrap' },
        h('button', { class: 'btn primary', type: 'button', onclick: () => copy(link, 'Link copied') }, h('span', { html: ICON.copy }), 'Copy link'),
        shareable ? h('button', { class: 'btn', type: 'button', onclick: () => navigator.share({ title: 'Pay me with Spoofless', text: cleanNote(note.value) || 'Pay me privately on BNB Chain', url: link }).catch(() => {}) }, 'Share') : null,
        h('a', { class: 'btn', href: link.slice(link.indexOf('#')), title: 'See what the payer sees' }, 'Preview as payer')),
      h('div', { class: 'addr-box' }, h('p', { class: 'label', style: 'margin-bottom:4px' }, 'The address in the link'), addrChunks(r.address)),
      h('p', { class: 'tiny muted', style: 'margin:0' }, 'Send it yourself, straight to the person paying you. Anyone can make a link, so they should only pay one that came from you.'));
  }
  for (const el of [addr, note]) el.addEventListener('input', paint);
  amt.addEventListener('input', () => { amt.value = amt.value.replace(',', '.').replace(/[^0-9.]/g, '').replace(/(\..*)\./g, '$1').replace(/^(\d{9})\d+/, '$1').replace(/(\.\d{2})\d+$/, '$1'); paint(); });
  const offWallet = onWallet(() => { if (!addr.value && session.address) { addr.value = session.address; paint(); } });
  node.append(
    h('section', { class: 'grid two' },
      h('div', { class: 'stack' },
        h('h1', {}, 'Get paid without a ', h('span', { class: 'underline-gold' }, 'copied address.')),
        h('p', { class: 'lede' }, 'Scammers plant look-alikes in wallet histories, then wait for someone to copy the wrong one. Send a link instead, and your payer never needs to copy anything.'),
        h('div', { class: 'card stack' },
          h('div', { class: 'field' }, h('label', { class: 'label', for: 'me' }, 'Pay me at'), addr),
          h('div', { class: 'field' }, h('label', { class: 'label', for: 'req-amt' }, 'Amount'), h('div', { class: 'amount' }, amt, h('span', { class: 'unit' }, 'USD')), h('span', { class: 'tiny muted' }, 'They can pay in USDT or USDC.')),
          h('div', { class: 'field' }, h('label', { class: 'label', for: 'req-note' }, 'Note'), note),
          out)),
      h('div', { class: 'stack' },
        h('section', { class: 'card' }, h('p', { class: 'label' }, 'How the link works'),
          h('ol', { class: 'steps', style: 'margin-top:12px' },
            [['You send the link', 'In the chat you already use with them.'], ['They open it in Spoofless', 'Pay fills in your address from the link, not from their history.'], ['They pay through Hinkal', 'Your address stays out of their public history too.']]
              .map(([a, b], i) => h('li', { class: 'done' }, h('span', { class: 'b', style: 'background:var(--surface);border-color:var(--line);font:600 14px var(--mono)' }, String(i + 1)), h('div', {}, h('h3', {}, a), h('p', { class: 'muted small', style: 'margin:0' }, b)))))),
        h('p', { class: 'tiny muted' }, 'The link holds only your address, the amount and the note. Spoofless keeps nothing on a server.'))),
    footer());
  paint();
  return () => offWallet();
}
