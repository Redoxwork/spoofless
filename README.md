# Spoofless

Pay someone on BNB Chain without telling address-poisoning scammers who you paid.

Address-poisoning bots watch every stablecoin payment. Right after you pay someone, they make an address that starts and ends like your payee's and plant it in your wallet history, hoping you copy it next time. A USENIX Security 2025 study counted about 270 million of these attacks on Ethereum and BNB Chain, with at least $83.8 million lost.

Spoofless sends your payment through Hinkal's private pool, so your wallet history never shows who you paid, and there is nothing to fake.

## History count (`count/`)

Reads public BNB Chain data only and answers one question: after a real payment, how often does a fake copy of the payee's address land in the payer's history within 20 minutes?

- **Public payments:** a sample of recent wallet-to-wallet USDT/USDC payments of $10 to $500.
- **Hinkal payments:** payouts from Hinkal's BNB pool, linked to the deposit an outsider would guess paid for them.

Run it yourself: `node count/count.mjs` (Node 22, no installs). Results land in `results/`.

## The app (`app/`)

A web app that pays any BNB Chain address through Hinkal, so your wallet history shows a deposit into Hinkal and never the person you paid.

```mermaid
flowchart LR
  A[Paste address] --> B{Look-alike of someone<br/>you paid before?}
  B -- yes --> C[Stop: show real vs fake<br/>and pay the real one]
  B -- no --> D[Preview: what the world will see]
  C --> D
  D --> E[Deposit into Hinkal<br/>your wallet signs]
  E --> F[Hinkal pays them<br/>at a random later time]
  F --> G[20-minute watch for fakes<br/>in your history]
```

What is in it:

- **Pay**: checks the pasted address against your own recent payments (not a blocklist), shows the full address in groups, warns on first-time recipients, then a preview of what is public and what is hidden.
- **Scan**: any BNB wallet, no connect needed. A radar shows each fake by how many minutes after the payment it landed, with BscScan links.
- **Activity and tracker**: every private payment with its deposit and payout on BscScan, a copyable receipt and a "it's on its way" message.
- **Proof**: the numbers from `count/`, with real payment and fake pairs that open on BscScan.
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
