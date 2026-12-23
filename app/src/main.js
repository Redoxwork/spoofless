import './styles.css';
import { h, $, ICON, LOGO, toast, copy, addrUrl } from './ui.js';
import { session, onWallet, openConnect, restoreWallet, switchToBnb, disconnect, explain } from './wallet.js';
import { networkMeter, tokenBalance, USDT } from './chain.js';
import * as V from './views.js';

const TABS = [['pay', 'Pay', ICON.pay], ['scan', 'Scan', ICON.scan], ['activity', 'Activity', ICON.activity], ['proof', 'Proof', ICON.proof]];
const ROUTES = {
  '': V.home, pay: V.home, preview: V.preview, sent: V.sent, scan: V.scan, activity: V.activity, track: V.tracker,
  proof: V.proof, settings: V.settings, help: V.help, connect: V.connectView, contacts: V.contacts, getpaid: V.getPaid, p: V.openLink,
};

function parseRoute() {
  const [name = '', ...rest] = location.hash.replace(/^#\/?/, '').split('/');
  return { name, args: rest.map((x) => { try { return decodeURIComponent(x); } catch { return ''; } }) };
}
const tabOf = (name) => ({ '': 'pay', pay: 'pay', preview: 'pay', sent: 'pay', track: 'activity', settings: '', help: '', connect: '', contacts: '', getpaid: 'pay', p: 'pay' }[name] ?? name);

function navLinks(cls) {
  const { name } = parseRoute();
  const cur = tabOf(name);
  return TABS.map(([k, label, icon]) => h('a', { href: `#/${k}`, class: cls, 'aria-current': cur === k ? 'page' : false },
    h('span', { class: 'pill', html: icon }), h('span', {}, label)));
}

let meter = null;
function meterEl() {
  if (!meter) return h('span', { class: 'meter', title: 'Reading BNB Chain...' }, h('span', { class: 'bars' }, h('i'), h('i'), h('i')), h('span', { class: 'm-word' }, 'BNB'));
  const words = { calm: 'Calm', busy: 'Busy', crowded: 'Crowded' };
  return h('span', { class: `meter ${meter.level}`, title: `Last 5 BNB blocks ${Math.round(meter.fullness * 100)}% full, gas ${meter.gasPrice.toFixed(2)} gwei. Read just now from a public BNB node.` },
    h('span', { class: 'bars', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')), h('span', { class: 'm-word' }, h('span', { class: 'm-bnb' }, 'BNB '), words[meter.level]));
}
async function refreshMeter() {
  if (!['', 'pay', 'preview'].includes(parseRoute().name)) return;
  try { meter = await networkMeter(); meter.at = Date.now(); window.__meter = meter; $$meters(); dispatchEvent(new Event('spoofless:meter')); } catch { /* keep last */ }
}
function $$meters() { document.querySelectorAll('[data-meter]').forEach((n) => n.replaceChildren(meterEl())); }

// A colour avatar made from the address, so you can tell your wallets apart at a glance.
function avatar(a) {
  const n = parseInt(a.slice(2, 10), 16), hue = n % 360, hue2 = (hue + 40 + (n >> 9) % 80) % 360;
  return h('span', { class: 'avatar', 'aria-hidden': 'true', style: `background: conic-gradient(from ${n % 360}deg, hsl(${hue} 70% 55%), hsl(${hue2} 75% 60%), hsl(${hue} 70% 55%))` });
}
const BNB_MARK = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="3" transform="rotate(45 12 12)" fill="#F0B90B"/><rect x="9.5" y="9.5" width="5" height="5" rx="1" transform="rotate(45 12 12)" fill="#fff"/></svg>';

// Top bar pill: Connect wallet, the connected wallet with a small menu, or a switch-network ask.
function topWallet() {
  if (!session.address) return h('button', { class: 'pill-btn', type: 'button', onclick: connectClick }, h('span', { html: ICON.wallet }), 'Connect wallet');
  if (session.chainId !== 56) return h('button', { class: 'pill-btn warn', type: 'button', onclick: () => switchToBnb().catch(() => toast('Your wallet did not switch. Pick BNB Chain in the wallet.', 'bad')) }, h('span', { class: 'dot bad' }), 'Switch to BNB');
  const a = session.address;
  const menu = h('div', { class: 'pill-menu', role: 'menu', hidden: true },
    h('p', { class: 'tiny muted', style: 'margin:2px 10px 6px' }, `${session.name || 'Wallet'} on BNB Chain`),
    h('button', { role: 'menuitem', type: 'button', onclick: () => { copy(a, 'Address copied'); close(); } }, h('span', { html: ICON.copy }), 'Copy address'),
    h('a', { role: 'menuitem', href: addrUrl(a), target: '_blank', rel: 'noopener', onclick: close }, h('span', { html: ICON.external }), 'View on BscScan'),
    h('a', { role: 'menuitem', href: '#/getpaid', onclick: close }, h('span', { html: ICON.link }), 'Pay-me link'),
    h('a', { role: 'menuitem', href: '#/settings', onclick: close }, h('span', { html: ICON.gear }), 'Settings'),
    h('button', { role: 'menuitem', type: 'button', class: 'danger', onclick: () => { disconnect(); close(); toast('Disconnected'); } }, 'Disconnect'));
  const bal = h('span', { class: 'pill-bal' });
  tokenBalance(USDT, a).then((v) => { bal.textContent = `${(Number(v / 10n ** 14n) / 1e4).toLocaleString('en-US', { maximumFractionDigits: 2 })} USDT`; }).catch(() => {});
  const btn = h('button', { class: 'pill-btn acct', type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': `Wallet ${a}, on BNB Chain`, onclick: (e) => { e.stopPropagation(); menu.hidden ? open() : close(); } },
    bal, h('span', { class: 'bnb-mark', title: 'BNB Chain', html: BNB_MARK }), avatar(a), h('span', { class: 'pill-addr' }, `${a.slice(0, 6)}...${a.slice(-4)}`), h('span', { class: 'chev', html: ICON.chevron }));
  function open() { menu.hidden = false; btn.setAttribute('aria-expanded', 'true'); setTimeout(() => addEventListener('click', close, { once: true })); }
  function close() { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); }
  return h('span', { class: 'pill-wrap' }, btn, menu);
}

// Opens the WalletConnect window. The first time it loads WalletConnect, so the button says so.
async function connectClick(e) {
  const b = e?.currentTarget; const was = b ? [...b.childNodes] : null;
  if (b) { b.disabled = true; b.classList.add('busy'); b.replaceChildren(h('span', { class: 'spin', 'aria-hidden': 'true' }), 'Opening'); }
  try { await openConnect(); if (session.address && session.chainId !== 56) await switchToBnb().catch(() => {}); if (session.address) toast(`Connected ${session.name || 'wallet'}`); }
  catch (err) { toast(explain(err), 'bad'); }
  finally { if (b && b.isConnected) { b.disabled = false; b.classList.remove('busy'); b.replaceChildren(...was); } }
}

function walletChip() {
  if (!session.address) return h('button', { class: 'wallet-chip', type: 'button', onclick: connectClick }, h('span', { class: 'dot' }), 'Connect');
  const onBnb = session.chainId === 56;
  return h('a', { class: 'wallet-chip', href: '#/settings', title: onBnb ? 'Connected on BNB Chain' : 'Wrong network' },
    h('span', { class: 'dot ' + (onBnb ? 'ok' : 'bad') }), h('span', { class: onBnb ? 'chip-net' : 'chip-wrong' }, onBnb ? 'BNB' : 'Wrong network'), h('span', { class: 'muted chip-net' }, '|'),
    h('span', { class: 'addr-long' }, `${session.address.slice(0, 6)} ... ${session.address.slice(-4)}`), h('span', { class: 'addr-short' }, `...${session.address.slice(-4)}`));
}

// Tapping the logo replays the intro and goes to the home page without a page reload, so
// nothing typed is lost. While a payment is being sent, it stays on the page.
function onHome(e) {
  e.preventDefault();
  if (window.__spooflessSending) { toast('Your payment is going through. Stay on this page until it is done.'); return; }
  playIntro();
  if (['', 'pay'].includes(parseRoute().name)) scrollTo({ top: 0 });
  else location.hash = '#/';
}

function shell() {
  const app = $('#app');
  const main = h('main', { id: 'main', tabindex: '-1' });
  app.replaceChildren(
    h('a', { class: 'skip', href: '#main' }, 'Skip to content'),
    h('div', { class: 'app' },
      h('aside', { class: 'side' },
        h('a', { class: 'brand', href: '#/', html: LOGO + '<span>spoofless</span>', onclick: onHome }),
        h('nav', { 'aria-label': 'Main' }, navLinks('')),
        h('div', { class: 'side-foot' },
          h('span', { id: 'chip' }, walletChip()),
          h('a', { class: 'small muted', href: '#/settings' }, 'Settings'),
          h('a', { class: 'small muted', href: '#/help' }, 'Help'))),
      h('div', {},
        h('header', { class: 'topbar' },
          h('a', { class: 'brand logo-only', href: '#/', 'aria-label': 'Spoofless home', html: LOGO, onclick: onHome }),
          h('span', { class: 'top-wallet', 'data-chip': '' }, topWallet())),
        main)),
    h('nav', { class: 'tabbar', 'aria-label': 'Main' }, navLinks('')),
  );
  return main;
}

let cleanup = null, renderId = 0;
async function render() {
  const mine = ++renderId;
  const { name, args } = parseRoute();
  const view = ROUTES[name] || V.notFound;
  const main = shell();
  if (cleanup) { try { cleanup(); } catch { /* ignore */ } cleanup = null; }
  const node = h('div', { class: 'view' });
  main.append(node);
  try {
    const c = (await view(node, ...args)) || null;
    if (mine !== renderId) { if (c) try { c(); } catch { /* ignore */ } return; } // a newer page opened while this one loaded
    cleanup = c;
  } catch (e) { if (mine !== renderId) return; console.error(e); node.replaceChildren(h('div', { class: 'card' }, h('h2', {}, 'Something went wrong'), h('p', { class: 'muted' }, String(e.message || e)))); }
  if (location.hash && !/^#\/?$/.test(location.hash)) main.focus({ preventScroll: true });
  window.scrollTo({ top: 0 });
}

addEventListener('keydown', (e) => { if (e.key === 'Escape') document.querySelectorAll('.pill-menu:not([hidden])').forEach((mn) => { mn.hidden = true; mn.previousElementSibling?.setAttribute?.('aria-expanded', 'false'); }); });
addEventListener('scroll', () => { const t = document.querySelector('.topbar'); if (t) t.classList.toggle('scrolled', scrollY > 6); }, { passive: true });
window.addEventListener('hashchange', () => { render(); if (!window.__meter || Date.now() - window.__meter.at > 25000) refreshMeter(); });
onWallet(() => { const c = document.getElementById('chip'); if (c) c.replaceChildren(walletChip()); document.querySelectorAll('[data-chip]').forEach((n) => n.replaceChildren(topWallet())); });

// Quietly bring back a wallet connected on an earlier visit.
restoreWallet();

// The logo intro: the two halves start joined like a chain link, split apart, and the three
// yellow dots blink in. Under a second. Plays on every page load and when the logo is tapped.
// Never stacks (a second tap while it plays does nothing) and is skipped for reduced motion.
function playIntro() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  if (document.querySelector('.intro')) return;
  const el = h('div', { class: 'intro', 'aria-hidden': 'true', html:
    '<svg viewBox="0 0 100 100" class="intro-mark"><g class="half l"><path d="M38 34.5H28a15.5 15.5 0 0 0 0 31h10" fill="none" stroke="currentColor" stroke-width="9"/><rect x="20" y="44" width="12" height="12" rx="6" fill="currentColor"/></g>'
    + '<g class="half r"><path d="M62 34.5h10a15.5 15.5 0 0 1 0 31H62" fill="none" stroke="currentColor" stroke-width="9"/><rect x="68" y="44" width="12" height="12" rx="6" fill="currentColor"/></g>'
    + '<g fill="#F0B90B"><circle class="d d1" cx="43" cy="50" r="2.6"/><circle class="d d2" cx="50" cy="50" r="2.6"/><circle class="d d3" cx="57" cy="50" r="2.6"/></g></svg>' });
  document.body.append(el);
  const done = () => el.remove();
  el.addEventListener('animationend', (e) => { if (e.target === el) done(); });
  setTimeout(done, 1600); // in case the animation never fires
}
playIntro();

render();
refreshMeter();
setInterval(() => { if (!document.hidden) refreshMeter(); }, 30000);
window.addEventListener('online', () => toast('Back online'));
window.addEventListener('offline', () => toast('You are offline. Nothing can be sent until you are back.', 'bad'));
