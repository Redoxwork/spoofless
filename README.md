# Spoofless

**Pay someone on BNB Chain without telling address-poisoning scammers who you paid.**

In 9 counts of real BNB payments on Dec 23, 2026, between 16% and 32% of public USDT and USDC payments (middle: 28%) got a fake copy of the payee's address planted in the payer's history within 20 minutes. Payments made only through Hinkal: **0 of 71** in the latest count.

Wallets warn you when a fake address shows up. Spoofless gives scammers nothing to copy: it sends your payment through [Hinkal](https://hinkal-team.gitbook.io/hinkal)'s private pool, so your wallet history shows a deposit into Hinkal and never the person you paid. Scammers have nothing to copy.

## Built with

- [Hinkal SDK](https://www.npmjs.com/package/@hinkal/common) (`@hinkal/common`, MIT licence, copyright Hinkal Protocol) for the private deposit and payout. Spoofless is not made by or affiliated with Hinkal.
- [Reown AppKit](https://docs.reown.com/appkit/overview) (WalletConnect) for connecting wallets: Trust, MetaMask, Binance Wallet, OKX and others, BNB Chain only. Portions © 2025 Reown, Inc. All Rights Reserved. Its licence is in `app/public/licenses.txt`.
- ethers (MIT) and the Geist fonts (SIL Open Font License).

## Why this matters

Address-poisoning bots watch every stablecoin payment. Right after you pay someone, they make an address that starts and ends like your payee's and plant it in your history, hoping you copy it next time. A USENIX Security 2025 study counted about 270 million such attacks on Ethereum and BNB Chain, with at least $83.8 million lost, and 252.7 million poisoning transfers on BNB Chain alone.

## Proof on real BNB data (`count/`)

Public data only, no keys in the code. Run it yourself: `node count/count.mjs` (Node 22, no installs). A GitHub Action runs it daily.

| Count finished | Public payments faked | Hinkal-only payments faked |
|---|---|---|
| 2026-12-23 11:36 UTC | 61 of 218 | 0 of 43 |
| 2026-12-23 11:38 UTC | 94 of 328 | 1 of 72 |
| 2026-12-23 11:40 UTC | 34 of 109 | 1 of 72 |
| 2026-12-23 11:43 UTC | 30 of 94 | 0 of 71 |
| 2026-12-23 12:10 UTC | 28 of 105 | 0 of 43 |
| 2026-12-23 12:24 UTC | 31 of 176 | 0 of 43 |
| 2026-12-23 12:54 UTC | 102 of 352 | 0 of 71 |
| 2026-12-23 13:20 UTC | 68 of 240 | 0 of 71 |
| 2026-12-23 13:22 UTC | 42 of 270 | 0 of 71 |

The public sample changes each run, so that number moves. Hinkal-only means the payer did not also pay the same person in public; one payer who did got faked, which is why Spoofless warns about mixing the two. The two counts that show 1 ran before that check existed, and their 1 is that same payer.

Check a few yourself (latest count):

| Amount | Real payment | Fake that followed | Fakes in 20 min |
|---|---|---|---|
| 10.00 USDT | [payment](https://bscscan.com/tx/0x3d0faeaa95514e8fa7842e2e7ec06abe4d0c124dc51b235892df7a7f522f5054) | [first fake, +73s](https://bscscan.com/tx/0x3099dee76577ad46c6792f9e9268f1bf8819c6bf994765313b66e7772940789f) | 7 |
| 315.00 USDT | [payment](https://bscscan.com/tx/0x3507bbdd542f56bd2e38caab0e07b971e92f80ae277dd7a6366682f7bb05f9ac) | [first fake, +73s](https://bscscan.com/tx/0xb43c6d95a7894ac58603ed31518714ed9e3d714b0b1202ae8f0106dab42174c9) | 5 |
| 448.46 USDT | [payment](https://bscscan.com/tx/0x2ce7f57dd68eda55e5a1fcfde2109776d094783fc72849eac37b922aecf1b92f) | [first fake, +32s](https://bscscan.com/tx/0x50c154f797579f58899d46822f99e4b9982ed4d05156a7af0de7a0ec06dd24b7) | 5 |

### Our own real sends

On 2026-12-24 we paid through the live app twice, between two of our own wallets, in Standard mode.

| Step | 5 USDT, wallet A to wallet B | 0.009 BNB, wallet B to wallet A |
|---|---|---|
| Approve | [5.1 USDT](https://bscscan.com/tx/0x8aab86d198c5e810cac57d44d46ef5661fd2b6f3a3b2e44fbef8546fd5d61a09) to Hinkal's deposit contract | not needed for BNB |
| Deposit into Hinkal's pool | [5.03 USDT](https://bscscan.com/tx/0xf23d58ae02f8c8252293301d006e2946a4b245d8628b9b9d54c828c50fb367c0), 07:11 UTC | [0.009069 BNB](https://bscscan.com/tx/0x9ec6b77d40b0562aa7c534af2427336b5eecd7f8039e1fce08c03e1c4025db7f), 08:17 UTC |
| Payout from the pool | [5 USDT](https://bscscan.com/tx/0xd8b860b12a690fb8a720b66c802cd0ad0b8a50b49c4f48bfdc0e766d51f8a57f), 07:15 UTC, block 141174901 | [0.009 BNB](https://bscscan.com/tx/0x94ac2b0dea020b551aa3250efae807ce26870e5d15fd94eca01ec176d003b0d2) (internal transaction), 09:10 UTC, block 141190312 |
| Wait | about 4 minutes | 53 minutes |
| Fakes on the sender, 20 min after | 0 (live Scan, 07:23 and 07:33 UTC) | not counted: our fake counts cover USDT and USDC |

Neither wallet's history shows a transfer to or from the other, so there is no payee for a poisoner to copy. The BNB payout's relayer fee (0.0000687 BNB) was part of the deposit and went from the pool to Hinkal's relayer in the same transaction.

The USDT payout came after about 4 minutes, near the short end of Standard's random wait, so its amount and time could still be matched. The BNB payout waited 53 minutes. Split mode makes matching harder still.

The USDT send found a bug: the deposit failed with "transfer amount exceeds allowance" when the wallet approved exactly 5 USDT, because Hinkal pulls the amount plus fees. Spoofless now asks for the full amount with a small cushion, shows it, reads the approval on BNB Chain before the deposit, and stops with both numbers if the wallet approves too little.

### We attacked our own rule

Our first rule called an address fake when it shared the first 4 and last 4 characters with the payee. On real BNB histories, it caught 67 of 119 near-fakes and **missed 52**, which copied only 3 characters at one end. The app now also warns on those (3 at each end, about 1 in 16.7 million by chance), with a softer message and a way to say "I checked, it's a different person". Under the wider rule: 58 of 270 public payments faked, 0 of 70 Hinkal-only payments. Every miss is listed with BscScan links in `summary.json` and on the app's Proof page.

### Limits we found

- **Timing:** 57 of 72 Hinkal payouts on BNB matched just one deposit by amount and time (median gap 2 minutes). Spoofless defaults to Standard, a random wait of 2 to 60 minutes, to weaken this. You can also pick Instant (easiest to link), Schedule (a time you choose within 24 hours, the longest Hinkal allows) or Split (two unequal payouts, so neither matches your deposit).
- **Pool look-alikes:** 1 of 155 depositors got a fake of the Hinkal pool address. Spoofless never asks you to paste it.
- **What Spoofless can't hide:** that you used Hinkal, and the amount and time if both are unusual.

## The app (`app/`)

![How a Spoofless payment moves: you deposit into the Hinkal pool, Hinkal pays the payee later, and no transfer from you to the payee ever exists](docs/flow.svg)


A web app that pays any BNB Chain address through Hinkal, so your wallet history shows a deposit into Hinkal and never the person you paid.

```mermaid
flowchart LR
  A[Paste address] --> B{Look-alike of someone<br/>you paid before?}
  B -- yes --> C[Stop: show real vs fake<br/>and pay the real one]
  B -- no --> D[Preview: what the world will see]
  C --> D
  D --> E[Deposit into Hinkal<br/>your wallet signs]
  E --> F[Hinkal pays them<br/>after the wait you picked]
  F --> G[20-minute watch for fakes<br/>in your history]
```

What is in it:

- **Home, Spot the fake**: a real BNB wallet from the Dec 23 count shows its real payee next to the three look-alike addresses scammers planted after the payment. You guess which one was really paid, the fakes are revealed with BscScan links, then the same payment through Spoofless leaves one Hinkal deposit and nothing to copy.
- **Pay**: checks the pasted address against your own recent payments (not a blocklist), shows the full address in groups, warns on first-time recipients, then a preview of what is public and what is hidden.
- **Payment modes**: Instant, Standard (random 2 to 60 minutes, the default), Schedule (pick a time within 24 hours) and Split (two unequal parts), each with its arrival time and how much it hides.
- **Coins**: USDT, USDC or BNB, all through Hinkal's BNB Chain pool. The fake-address counts above come from USDT and USDC payments, the ones scammers copy most.
- **Pay-me link**: the person being paid makes a link with their address and sends it. The payer opens it and Pay fills in the address, so nobody copies one out of a wallet history.
- **Fees shown before you send**: Hinkal's 0.25% plus its relayer fee per payout (Split pays it twice), priced by Hinkal when you send. BNB gas for the deposit shows in your wallet. Spoofless adds nothing.
- **Scan**: any BNB wallet, no connect needed. A radar shows each fake by how many minutes after the payment it landed, with BscScan links.
- **Activity and tracker**: every private payment with its deposit and payout on BscScan, a copyable receipt and a "it's on its way" message.
- **Proof**: the numbers from `count/`, our own two real sends, and real payment and fake pairs that open on BscScan.
- **Network meter**: calm, busy or crowded, read from how full the last 5 BNB blocks are and the gas price, from a public BNB node.
- Works on phone, tablet and desktop. Respects reduced motion. No accounts, no cookies, no analytics: contacts and activity stay in your browser.

What it can not hide: that you used Hinkal, and the amount and time if both are unusual (the random delay helps). Paying the same person in public as well brings the fakes back.

Run it:

```
cd app
npm install
npm run dev
```

Optional: set `VITE_BSC_RPCS` to a comma-separated list of BNB RPC endpoints. The Hinkal SDK loads only when a private send starts.
