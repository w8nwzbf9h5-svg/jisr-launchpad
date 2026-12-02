# Internal security review, 2 December 2026

A reviewer who had not seen the work read the Ethereum contracts and the Solana program (read-only). This is an
internal review, not an independent audit. No critical or high finding; no way found to take reserve money, to
make a market unable to pay its holders, or to use admin powers on reserves, on either chain.

| # | Severity | Finding | Status |
|---|---|---|---|
| 1 | Medium | Solana: the 2.5% wallet limit was checked only on buys; coins could be moved to a second account and bought again | Fixed: coins are Token-2022 tokens, and a transfer-check program (`jisr_hook`) allows transfers only to a wallet's main account and up to 2.5%. Confirmed on devnet: the same attack is now refused |
| 2 | Low | Solana: anyone can send the one-time setup (`initialize`) before the deployer | Handled by the deployment script: it reads the settings back and takes the program down, before it is made final, if they are not ours (rehearsed on every change). A check inside the program is not added: it would make the program depend on its upgrade account, which tests and local nodes do not have |
| 3 | Low | `BridgeSeller` (optional bridge helper, Ethereum): it cannot take in more than 25M coins in one sale, and money set aside by protection stays in the market when selling through it | Known limits of the helper: sell larger amounts in parts; take set-aside money back with `reclaimProtection` once the wallet holds no coins, or sell directly |
| 4 | Low, by design | Protection lets a wallet pass the 2.5% limit for about 2.1% extra cost | Stated on the pages. On Solana a wallet above 2.5% through protection cannot receive transfers from other wallets |
| 5 | Info | A very large gift to a reserve (`reinforce`) could be front-run after graduation; it pays only if the gift raises the floor by more than about 10% | Send a large gift and the `reinforce` call together, privately |
| 6 | Info | Coins sent straight to a market are locked for good | Only the sender loses |
| 7 | Info | Solana protection accounts were never closed (about 0.0015 SOL of rent each) | Fixed: an emptied protection account is closed and its rent returned (on a full protected sale or a reclaim) |
| 8 | Info | Solana accepted stablecoins with any number of decimals; above 9 the reserves overflow | Fixed: setup refuses more than 9 decimals |
| 9 | Info | Trust assumptions: the swap router (Ethereum), the stablecoin issuer's freeze power, the creator's address, removal of Solana's upgrade authority, normal price slippage | Documented |

Since the review, the attack tests on devnet found that a buyer who allows a large price change can be sandwiched on
large buys high on the curve. The Solana page now allows only 0.2% for a buy that moves the price more than 8% and
says why; this lowers a bot's possible gain about fivefold but does not remove it. Settling trades in batches
(PoEF) or private sending would.
