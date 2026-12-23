import { ethers } from 'ethers';
import { checkRecipient, connectHinkal, pickCompletionTime, sendPrivately, waitForPayout, BNB_CHAIN_ID } from './privateSend.js';

const $ = (id) => document.getElementById(id);
const log = (line) => { $('log').textContent += `${new Date().toLocaleTimeString()}  ${line}\n`; };
let hinkal;

async function ensureBnb(provider) {
  const net = await provider.getNetwork();
  if (Number(net.chainId) === BNB_CHAIN_ID) return;
  await provider.send('wallet_switchEthereumChain', [{ chainId: '0x38' }]);
}

$('connect').addEventListener('click', async () => {
  try {
    if (!window.ethereum) throw new Error('No wallet found. Open this page inside your wallet app\'s browser.');
    const provider = new ethers.BrowserProvider(window.ethereum);
    await provider.send('eth_requestAccounts', []);
    await ensureBnb(provider);
    const signer = await provider.getSigner();
    $('status').textContent = 'Sign the Hinkal message in your wallet. It costs nothing.';
    hinkal = await connectHinkal(signer);
    $('status').textContent = `Connected: ${await signer.getAddress()}`;
    $('connect').hidden = true;
    $('send').hidden = false;
  } catch (e) {
    $('status').textContent = e.shortMessage || e.message;
  }
});

$('to').addEventListener('input', () => {
  const v = $('to').value.trim();
  $('warn').textContent = v && !checkRecipient(v).ok ? checkRecipient(v).reason : '';
});

$('send').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  try {
    const completionTime = pickCompletionTime();
    const res = await sendPrivately({
      hinkal, recipient: $('to').value, amount: $('amount').value, completionTime,
      onStatus: (s) => log(s.step === 'scheduled' ? `Deposit sent: ${s.depositTxHash}. Payout lands by ${new Date(s.completionTime * 1000).toLocaleTimeString()}.` : s.text || s.step),
    });
    await waitForPayout(hinkal, res.scheduleId, { onStatus: (s) => log(`Payout: ${s.status}${s.txHash ? ' ' + s.txHash : ''}`) });
    log('Done. Your wallet history shows Hinkal, not who you paid.');
  } catch (e) {
    log(`Stopped: ${e.shortMessage || e.message}`);
  }
});
