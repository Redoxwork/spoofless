# Spoofless

Pay someone on BNB Chain without telling address-poisoning scammers who you paid.

Address-poisoning bots watch every stablecoin payment. Right after you pay someone, they make an address that starts and ends like your payee's and plant it in your wallet history, hoping you copy it next time. A USENIX Security 2025 study counted about 270 million of these attacks on Ethereum and BNB Chain, with at least $83.8 million lost.

Spoofless sends your payment through Hinkal's private pool, so your wallet history never shows who you paid, and there is nothing to fake.

## History count (`count/`)

Reads public BNB Chain data only and answers one question: after a real payment, how often does a fake copy of the payee's address land in the payer's history within 20 minutes?

- **Public payments:** a sample of recent wallet-to-wallet USDT/USDC payments of $10 to $500.
- **Hinkal payments:** payouts from Hinkal's BNB pool, linked to the deposit an outsider would guess paid for them.

Run it yourself: `node count/count.mjs` (Node 22, no installs). Results land in `results/`.
