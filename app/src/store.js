// Everything personal stays in this browser (localStorage). No server, no analytics.
const KEY = 'spoofless.v1';
const blank = { contacts: [], activity: [], events: [], settings: { timing: 'normal', warnNew: true, checkHistory: true } };

function load() {
  try { const s = { ...structuredClone(blank), ...JSON.parse(localStorage.getItem(KEY) || '{}') }; s.settings = { ...blank.settings, ...(s.settings || {}) }; return s; } catch { return structuredClone(blank); }
}
let state = load();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* private mode */ } };
// Several tabs share one store. Re-read it before every change, and follow changes made in other
// tabs, so one tab never writes over a payment that another tab just saved.
const fresh = () => { state = load(); };
addEventListener('storage', (e) => { if (e.key === KEY) fresh(); });

// Random payout wait, never more than an hour (David, Dec 23). Shorter waits are easier to link by time.
export const TIMING = {
  quick: { label: 'Quick', min: 2, max: 10, hint: '2 to 10 min' },
  normal: { label: 'Normal', min: 2, max: 60, hint: '2 to 60 min' },
  quiet: { label: 'Quieter', min: 30, max: 60, hint: '30 to 60 min' },
};

export const store = {
  get settings() { return state.settings; },
  setSetting(k, v) { fresh(); state.settings[k] = v; save(); },
  get contacts() { return state.contacts; },
  addContact(name, address) {
    fresh();
    const a = address.toLowerCase();
    const existing = state.contacts.find((c) => c.address === a);
    if (existing) { existing.name = name; } else state.contacts.push({ name, address: a, added: Date.now(), paid: 0 });
    save();
  },
  removeContact(address) { fresh(); state.contacts = state.contacts.filter((c) => c.address !== address.toLowerCase()); save(); },
  contactFor(address) { return state.contacts.find((c) => c.address === String(address).toLowerCase()); },
  get activity() { return state.activity; },
  addActivity(item) { fresh(); state.activity.unshift(item); save(); return item; },
  updateActivity(id, patch) { fresh(); const it = state.activity.find((x) => x.id === id); if (it) Object.assign(it, patch); save(); return it; },
  // Scans and fakes caught, kept next to payments so Activity is one history.
  get events() { return state.events || (state.events = []); },
  addEvent(e) { fresh(); this.events.unshift({ id: `${e.type}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, at: Date.now(), ...e }); state.events = this.events.slice(0, 300); save(); },
  findActivity(id) { return state.activity.find((x) => x.id === id); },
  paidBefore(address) {
    const a = String(address).toLowerCase();
    return state.activity.some((x) => x.to === a && x.status !== 'failed') || !!state.contacts.find((c) => c.address === a && c.paid > 0);
  },
  markPaid(address) { fresh(); const c = this.contactFor(address); if (c) { c.paid = (c.paid || 0) + 1; save(); } },
};
