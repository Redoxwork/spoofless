// Saved-data mode, used only for the preview page on claude.ai. Those pages can't
// reach BNB Chain or a wallet, so Scan and the fake check run on real payments
// and fakes saved from the Dec 23 count (count/), not on live data.
import proof from './data/proof.json';
import { nearFake } from './lookalike.js';

export const OFFLINE = import.meta.env.VITE_OFFLINE === '1';
export const SAVED = (proof.public.examples || []).map((e) => ({
  wallet: e.payer, payee: e.payee, amount: e.amount, token: e.token, tx: e.payment_tx, fake: e.fake, kind: e.kind, seconds: e.seconds,
  fakes: String(e.all_fakes || '').split(' ').filter(Boolean).map((s, i) => {
    const [fake, sec, kind] = s.split('|');
    return { fake, sec: Number(sec), kind: kind.replace('_', ' ').replace('tiny', 'tiny transfer'), tx: i === 0 ? e.first_fake_tx : null };
  }),
}));
export const savedFor = (wallet) => SAVED.find((s) => s.wallet === String(wallet).toLowerCase());
export const offlineError = () => Object.assign(new Error('This preview page can only read the wallets saved from our count.'), { offline: true });

export function savedScan(addr) {
  const s = savedFor(addr);
  if (!s) throw offlineError();
  return { wallet: s.wallet, hours: 'saved', saved: true, payments: [{ payee: s.payee, amount: s.amount, token: s.token, tx: s.tx, fakes: s.fakes }] };
}
export function savedCheck(wallet, pasted) {
  const s = savedFor(wallet); const x = String(pasted).toLowerCase();
  if (!s) throw offlineError();
  if (x === s.payee) return { status: 'known', payment: { tx: s.tx } };
  const level = nearFake(x, s.payee);
  if (level) {
    const f = s.fakes.find((k) => k.fake === x) || s.fakes[0];
    return { status: 'fake', level, real: s.payee, payment: { tx: s.tx }, planted: f.tx ? { tx: f.tx } : null, plantedSec: f.sec, kind: f.kind };
  }
  return { status: 'new', hours: 'saved' };
}
