// Unit test for the USDT approval step and the deposit retry (fake wallet, no network).
import { ethers } from 'ethers';
import { approveForDeposit, sendPrivately, DEPOSIT_SPENDER, TOKENS } from './src/privateSend.js';
const ME = '0x568887190abe027ab132085e65a73c53af7d943c';
const iface = new ethers.Interface(['function allowance(address,address) view returns (uint256)', 'function approve(address,uint256) returns (bool)']);
let pass = 0, fail = 0; const ok = (n, c, d = '') => { c ? pass++ : fail++; console.log(c ? 'PASS' : 'FAIL', n, d); };
function fakeSigner({ walletAllowance, reject = false }) {
  const sent = [];
  const s = { provider: null, sent, getAddress: async () => ethers.getAddress(ME), resolveName: async (n) => n,
    call: async (tx) => iface.encodeFunctionResult('allowance', [walletAllowance()]),
    estimateGas: async () => 50000n,
    sendTransaction: async (tx) => { if (reject) throw Object.assign(new Error('user rejected'), { code: 'ACTION_REJECTED' }); sent.push(tx); return { hash: '0xabc', wait: async () => ({}) }; } };
  return s;
}
const need = ethers.parseUnits('5.07', 18);
// 1. already approved
{ const sg = fakeSigner({ walletAllowance: () => need }); const r = await approveForDeposit({ signer: sg, token: 'USDT', need, readAllowance: async () => need });
  ok('already approved: no wallet prompt', r === 'already approved' && sg.sent.length === 0, r); }
// 2. needs approval, both readers catch up after a few polls
{ let polls = 0; const sg = fakeSigner({ walletAllowance: () => (sg.sent.length && polls > 2 ? need : 0n) });
  const steps = [];
  const r = await approveForDeposit({ signer: sg, token: 'USDT', need, readAllowance: async () => { polls++; return sg.sent.length && polls > 1 ? need : 0n; }, onStatus: (s) => steps.push(s.step) });
  const d = sg.sent[0] ? iface.decodeFunctionData('approve', sg.sent[0].data) : [];
  ok('approval asked once, to Hinkal deposit contract, exact amount', sg.sent.length === 1 && sg.sent[0].to.toLowerCase() === TOKENS.USDT.address.toLowerCase() && d[0] === ethers.getAddress(DEPOSIT_SPENDER) && d[1] === need, `${d[0]} ${d[1] ? ethers.formatUnits(d[1], 18) : ''}`);
  ok('waits until BNB Chain shows it', r === '0xabc' && steps.join() === 'approve,approving', steps.join()); }
// 3. never shows up: plain error, nothing deposited
{ const sg = fakeSigner({ walletAllowance: () => 0n }); let e = null;
  try { await approveForDeposit({ signer: sg, token: 'USDT', need, readAllowance: async () => 0n, waitMs: 3000, everyMs: 200 }); } catch (x) { e = x; }
  ok('approval never seen: stops with a plain message', e && /has not shown up on BNB Chain yet. Nothing was deposited/.test(e.message), e?.message); }
// 2b. wallet extension never answers reads: our server decides, no hang
{ const sg = fakeSigner({ walletAllowance: () => 0n }); sg.call = () => new Promise(() => {}); let polls = 0; const t0 = Date.now();
  const r = await approveForDeposit({ signer: sg, token: 'USDT', need, everyMs: 200, readAllowance: async () => (++polls > 2 ? need : 0n) });
  ok('wallet never answers a read: still continues', r === '0xabc' && Date.now() - t0 < 20000, `${Date.now() - t0} ms`); }
// 2c. approval mined but failed
{ const sg = fakeSigner({ walletAllowance: () => 0n }); let e = null;
  try { await approveForDeposit({ signer: sg, token: 'USDT', need, everyMs: 100, readAllowance: async () => 0n, readReceipt: async () => ({ status: '0x0' }) }); } catch (x) { e = x; }
  ok('failed approval: plain message', e && /approval failed on BNB Chain/.test(e.message), e?.message); }
// 2d. approved less than needed (edited in the wallet)
{ const sg = fakeSigner({ walletAllowance: () => 0n }); let e = null;
  try { await approveForDeposit({ signer: sg, token: 'USDT', need, everyMs: 100, readAllowance: async () => ethers.parseUnits('5', 18), readReceipt: async () => ({ status: '0x1' }) }); } catch (x) { e = x; }
  ok('approved too little: says so', e && /approved 5.0 USDT, less than the 5.07 USDT Hinkal takes/.test(e.message), e?.message); }
// 2e. an earlier approval of 5.10 covers a new need of 5.11 when what Hinkal pulls is 5.04: no new prompt
{ const sg = fakeSigner({ walletAllowance: () => 0n }); const r = await approveForDeposit({ signer: sg, token: 'USDT', need: ethers.parseUnits('5.11', 18), enough: ethers.parseUnits('5.0376', 18), readAllowance: async () => ethers.parseUnits('5.10', 18) });
  ok('earlier approval that covers the pull is reused', r === 'already approved' && sg.sent.length === 0); }
// 4. our server down: falls back to the wallet's own read
{ const sg = fakeSigner({ walletAllowance: () => need }); const r = await approveForDeposit({ signer: sg, token: 'USDC', need, readAllowance: async () => { throw new Error('down'); } });
  ok('server down: wallet read decides', r === 'already approved'); }
// 5. BNB: no approval
{ const sg = fakeSigner({ walletAllowance: () => 0n }); const r = await approveForDeposit({ signer: sg, token: 'BNB', need, readAllowance: async () => 0n });
  ok('BNB needs no approval', r === 'not needed' && sg.sent.length === 0); }
// 6. wallet rejects the approval
{ const sg = fakeSigner({ walletAllowance: () => 0n, reject: true }); let e = null;
  try { await approveForDeposit({ signer: sg, token: 'USDT', need, readAllowance: async () => 0n }); } catch (x) { e = x; }
  ok('rejecting the approval stops before the deposit', e && /rejected/.test(e.message)); }
// 7. deposit retry once on an allowance error
const H = (fails, msg) => { let n = 0; return { calls: () => n, depositAndWithdraw: async () => { n++; if (n <= fails) throw new Error(msg); return { depositTxHash: '0xdep', scheduleId: 's1' }; } }; };
{ const h = H(1, 'execution reverted: "BEP20: transfer amount exceeds allowance"'); const st = [];
  const r = await sendPrivately({ hinkal: h, recipient: '0x1ba97f34f30e55619a5642ba49fc3d22657d497c', amount: '5', token: 'USDT', completionTime: 0, retryWaits: [10, 10, 10, 10], onStatus: (s) => st.push(s.step) });
  ok('allowance error: one retry, then the deposit goes', r.depositTxHash === '0xdep' && h.calls() === 2 && st.includes('deposit-retry'), `${h.calls()} calls`); }
{ const h = H(9, 'BEP20: transfer amount exceeds allowance'); let e = null;
  try { await sendPrivately({ hinkal: h, recipient: '0x1ba97f34f30e55619a5642ba49fc3d22657d497c', amount: '5', token: 'USDT', completionTime: 0, retryWaits: [10, 10, 10, 10] }); } catch (x) { e = x; }
  ok('allowance error every time: 5 tries, then stops', e && h.calls() === 5, `${h.calls()} calls`); }
{ const h = H(3, 'exceeds allowance'); const r = await sendPrivately({ hinkal: h, recipient: '0x1ba97f34f30e55619a5642ba49fc3d22657d497c', amount: '5', token: 'USDT', completionTime: 0, retryWaits: [10, 10, 10, 10] });
  ok('slow wallet node: goes through on the 4th try', r.depositTxHash === '0xdep' && h.calls() === 4, `${h.calls()} calls`); }
{ const h = H(1, 'something else'); let e = null;
  try { await sendPrivately({ hinkal: h, recipient: '0x1ba97f34f30e55619a5642ba49fc3d22657d497c', amount: '5', token: 'USDT', completionTime: 0 }); } catch (x) { e = x; }
  ok('other errors: no retry', e && h.calls() === 1); }
{ const h = H(1, 'exceeds allowance'); let e = null;
  try { await sendPrivately({ hinkal: h, recipient: '0x1ba97f34f30e55619a5642ba49fc3d22657d497c', amount: '0.01', token: 'BNB', completionTime: 0 }); } catch (x) { e = x; }
  ok('BNB: no retry on that error', e && h.calls() === 1); }
console.log(`${pass} pass, ${fail} fail`);
