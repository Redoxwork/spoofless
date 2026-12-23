import './styles.css';
import { h, $, ICON, LOGO, toast } from './ui.js';
import { session, onWallet, wallets, connect } from './wallet.js';
import { networkMeter } from './chain.js';
import * as V from './views.js';

const TABS = [['pay', 'Pay', ICON.pay], ['scan', 'Scan', ICON.scan], ['activity', 'Activity', ICON.activity], ['proof', 'Proof', ICON.proof]];
const ROUTES = {
  '': V.home, pay: V.home, preview: V.preview, sent: V.sent, scan: V.scan, activity: V.activity, track: V.tracker,
  proof: V.proof, settings: V.settings, help: V.help, connect: V.connectView, contacts: V.contacts,
};

function parseRoute() {
  const [name = '', ...rest] = location.hash.replace(/^#\/?/, '').split('/');
  return { name, args: rest.map(decodeURIComponent) };
}
const tabOf = (name) => ({ '': 'pay', pay: 'pay', preview: 'pay', sent: 'pay', track: 'activity', settings: '', help: '', connect: '', contacts: '' }[name] ?? name);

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
  try { meter = await networkMeter(); meter.at = Date.now(); window.__meter = meter; $$meters(); dispatchEvent(new Event('spoofless:meter')); } catch { /* keep last */ }
}
function $$meters() { document.querySelectorAll('[data-meter]').forEach((n) => n.replaceChildren(meterEl())); }

function walletChip() {
  if (!session.address) return h('a', { class: 'wallet-chip', href: '#/connect' }, h('span', { class: 'dot' }), 'Connect');
  const onBnb = session.chainId === 56;
  return h('a', { class: 'wallet-chip', href: '#/settings', title: onBnb ? 'Connected on BNB Chain' : 'Wrong network' },
    h('span', { class: 'dot ' + (onBnb ? 'ok' : 'bad') }), h('span', { class: onBnb ? 'chip-net' : 'chip-wrong' }, onBnb ? 'BNB' : 'Wrong network'), h('span', { class: 'muted chip-net' }, '|'),
    h('span', { class: 'addr-long' }, `${session.address.slice(0, 6)} ... ${session.address.slice(-4)}`), h('span', { class: 'addr-short' }, `...${session.address.slice(-4)}`));
}

function shell() {
  const app = $('#app');
  const main = h('main', { id: 'main', tabindex: '-1' });
  app.replaceChildren(
    h('a', { class: 'skip', href: '#main' }, 'Skip to content'),
    h('div', { class: 'app' },
      h('aside', { class: 'side' },
        h('a', { class: 'brand', href: '#/', html: LOGO + '<span>spoofless</span>' }),
        h('nav', { 'aria-label': 'Main' }, navLinks('')),
        h('div', { class: 'side-foot' },
          h('span', { 'data-meter': '' }, meterEl()),
          h('a', { class: 'small muted', href: '#/settings' }, 'Settings'),
          h('a', { class: 'small muted', href: '#/help' }, 'Help'))),
      h('div', {},
        h('header', { class: 'topbar' },
          h('div', { class: 'top-left' }, h('span', { 'data-meter': '' }, meterEl())),
          h('a', { class: 'brand', href: '#/', html: LOGO + '<span>spoofless</span>' }),
          h('div', { class: 'top-right' }, h('span', { id: 'chip' }, walletChip()),
            h('a', { class: 'linkbtn gear', href: '#/settings', 'aria-label': 'Settings', html: ICON.gear }))),
        main)),
    h('nav', { class: 'tabbar', 'aria-label': 'Main' }, navLinks('')),
  );
  return main;
}

let cleanup = null;
async function render() {
  const { name, args } = parseRoute();
  const view = ROUTES[name] || V.notFound;
  const main = shell();
  if (cleanup) { try { cleanup(); } catch { /* ignore */ } cleanup = null; }
  const node = h('div', { class: 'view' });
  main.append(node);
  try { cleanup = (await view(node, ...args)) || null; } catch (e) { console.error(e); node.replaceChildren(h('div', { class: 'card' }, h('h2', {}, 'Something went wrong'), h('p', { class: 'muted' }, String(e.message || e)))); }
  if (location.hash && !/^#\/?$/.test(location.hash)) main.focus({ preventScroll: true });
  window.scrollTo({ top: 0 });
}

window.addEventListener('hashchange', render);
onWallet(() => { const c = document.getElementById('chip'); if (c) c.replaceChildren(walletChip()); });

// Quietly reconnect a wallet the person used before (no popup if not allowed).
(async () => {
  const last = localStorage.getItem('spoofless.wallet');
  if (last) {
    await new Promise((r) => setTimeout(r, 300));
    const w = wallets().find((x) => x.name === last);
    if (w) {
      try { const accts = await w.provider.request({ method: 'eth_accounts' }); if (accts && accts.length) await connect(w); } catch { /* stay disconnected */ }
    }
  }
})();

render();
refreshMeter();
setInterval(() => { if (!document.hidden) refreshMeter(); }, 30000);
window.addEventListener('online', () => toast('Back online'));
window.addEventListener('offline', () => toast('You are offline. Nothing can be sent until you are back.', 'bad'));
