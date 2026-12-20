# Landing Pad

A launchpad for meme coins where every coin is sold at one fixed price, and every coin sold puts its
floor price into a reserve that nobody can withdraw. Any holder can sell back to that reserve at the
floor price at any time.

**Public test:** https://landingpad.fun/

> Test networks only. The coins and the money there have no value. The contracts have not had an
> independent security audit, and nothing is deployed on a real network.

## What makes it different

| | |
|---|---|
| One price for everyone | The first 800 million coins of every coin cost the same for every buyer, the creator included. No cheap early round. |
| A floor that is paid for | The reserve always holds enough to buy back every coin in circulation at the floor price. |
| A floor that rises | Once the sale has sold out, 2% of every trade stays in the reserve and the floor is raised to match. It is never lowered. |
| Nobody holds the keys | Reserves have no owner, no pause and no withdrawal. On Solana the program itself cannot be changed. |
| No free coins | The creator receives none. A wallet may hold 2.5% of a coin at most. |
| Fees | 1.25% of each trade, the same as pump.fun: 0.30% to the coin's creator, 0.50% to the launchpad, 0.45% into the coin's reserve. Paid out automatically. Test deployments made before 3 December 2026 charge 5%. |

Worked example: $1,000 buys 9,500,000 coins; selling them straight back returns $902.50.

## See it work

- **[Home page](https://landingpad.fun/)**: operate the model yourself, and watch your browser read the proof from the chain.
- **Ten languages.** The home page reads in English, Arabic, Chinese, Spanish, Hindi, French, Russian, Portuguese, Indonesian and Turkish; the menu in the top bar switches. The translations are plain text files in [`i18n/`](i18n), built into `web/lang/` by `node scripts/i18n.js build`. The launchpad and chart pages are still English only.
- **Community:** [Telegram](https://t.me/landingpadfun) and [X](https://x.com/landingpadfun).
- **[Vote on three proposed rule changes](https://landingpad.fun/#vote)**: no price ceiling, a brake on mass selling, and a share of every premium for the floor. The vote is advisory. A [simulator](https://landingpad.fun/simulator.html) shows what each change would do. Nothing in the contracts has changed.
- **[Videos](https://landingpad.fun/videos.html)**: a 90-second explainer and six short clips on the reserve, the floor, the fee and the stress test. Free to share.
- **[Learn](https://landingpad.fun/learn/)**: four plain-English guides (why meme coins crash, how the floor works, where the fee goes, a rug pull checklist).
- **[Press kit](https://landingpad.fun/press.html)**: descriptions, press release, facts, logo, screenshots and a [one-page PDF](https://landingpad.fun/press/landing-pad-one-pager.pdf).
- **[Governance](https://landingpad.fun/governance.html)**: how changes will be decided. No change is forced on anyone's money; shared decisions need both a coin house and a one-person-one-vote house.
- **[Charts](https://landingpad.fun/markets.html)**: every coin with its price chart, trades and holders, read from the chain.
- **[Launchpad on Solana](https://landingpad.fun/solana.html)**, real money (Phantom). The free test network: **[Solana devnet](https://landingpad.fun/solana.html?net=devnet8)**.
- **[Launchpad on Ethereum Sepolia](https://landingpad.fun/app.html)** (MetaMask).
- **[White paper](https://landingpad.fun/whitepaper.html)**, with figures, in ten languages:
  [English](WHITEPAPER.md) · [العربية](WHITEPAPER-AR.md) · [中文](WHITEPAPER-ZH.md) · [Español](WHITEPAPER-ES.md) · [हिन्दी](WHITEPAPER-HI.md) · [Français](WHITEPAPER-FR.md) · [Русский](WHITEPAPER-RU.md) · [Português](WHITEPAPER-PT.md) · [Türkçe](WHITEPAPER-TR.md) · [Bahasa Indonesia](WHITEPAPER-ID.md)

## Two options at launch

Every coin picks one of two options when it is launched.

| Option | What it is | Contracts |
|---|---|---|
| 1. Classic curve | The pump.fun way: one curve from the first coin and no floor. It starts near a $4.2K market cap and ends near $61.6K after about $12.8K paid in, then goes on as an open pool with no cap. | [`ClassicFactory.sol`](contracts/ClassicFactory.sol), [`ClassicMarket.sol`](contracts/ClassicMarket.sol) |
| 2. Landing Pad | One price for everyone to a $100K market cap with a floor paid for in advance, then 200 million coins on a two-phase curve with room to grow to about $100B. Optional protection on buys above the floor (0%, 30%, 50% or 70% set aside in the buyer's name), and re-inject: put that money back into the coin later, with the normal fee. | [`LaunchpadFactory.sol`](contracts/LaunchpadFactory.sol), [`CoinMarket.sol`](contracts/CoinMarket.sol) |

On both options:

- **Pair asset.** A coin is priced, traded and paid in one asset chosen at launch from the assets the factory lists: a dollar stablecoin, a tokenized stock, another coin.
- **Fee plan.** The fee is 1.25% of every trade. The creator's part (0.30%) is split at launch between up to five wallets and the coin's holders, from 0 to 100%. A share can later be handed over or given away, never taken back. The contract records what each wallet was paid and what still waits ([`FeeBook.sol`](contracts/FeeBook.sol)).
- **Holder rewards.** The holders' part goes to the coins held in wallets when each fee comes in, and is claimed in the pair asset.

The [no-wallet simulator](https://landingpad.fun/sandbox.html) runs the Landing Pad option in the browser, and
[`scripts/attack-sim.js`](scripts/attack-sim.js) runs pump-and-dump scenarios against the contracts.

## Where it runs today

| Network | Address | State |
|---|---|---|
| **Base (real network)**, Landing Pad | factory `0xA23Ae8d66C6C1c87546E1FCce6df5Da68D174F9e` | Live since 10 Dec 2026. Priced in native USDC; buyers can also pay in ETH. Includes the fair lane. Not audited by an outside firm |
| **Base (real network)**, Classic curve | factory `0xdA7C99637A2DE4E45935D81A7f942a79BfD0B028` | Live since 10 Dec 2026. Priced in native USDC. Not audited by an outside firm |
| **Solana (real network)**, Landing Pad | program `7JoeQgstPzCtNgZu5KgTa6KDGcnyBpVBDDDm8NMmHE13` | Live since 20 Dec 2026. Priced in USDC. Protection, re-inject, fair lane. Final: no upgrade authority. Not audited by an outside firm |
| **Solana (real network)**, Classic curve | program `DKZSHzRMrTViZkuG3u8TJQ82aAYckm6sygYBZFuvn8kn` | Live since 20 Dec 2026. Paid in SOL. Final: no upgrade authority. Not audited by an outside firm |
| Ethereum Sepolia, Landing Pad | factory `0xA840608c8fb179D674B1698F2F74BA143d38946E` | Pair assets: test dollar (mUSD) and a test stock (mTSLA) |
| Ethereum Sepolia, Classic curve | factory `0x08e836D39EECca057C6ecc852EE702244C243C15` | Pair assets: test dollar (mUSD) and a test stock (mTSLA) |
| Solana devnet, Landing Pad | program `7CSD4gugam5yDiRoPmTBh4qj3RCmKYW5QL5zRL7eYu3Z` | Test dollar, protection, re-inject, fair lane. Pair assets, fee sharing and holder rewards are not on Solana yet |
| Solana devnet, Classic curve | program `AoPUGYpiZSU9K1VmdhvPtPF89MPoW1Ge38m14ELck15` ([source](solana/programs/jisr-casino)) | pump.fun's curve numbers, paid in SOL; the creator's part of the fee is collected on the coin and can be handed to another wallet |

## Status

| | |
|---|---|
| Ethereum-family contracts | Built. 121 contract tests, and browser tests that launch, buy, sell, re-inject and claim rewards on a local chain. |
| Solana program | Built. Tested on every change against a local node and the real Metaplex program. |
| Selling to another network | Built with Circle's CCTP. Tested against stand-ins, not yet on Circle's live test bridge. |
| Independent security audit | **Not done.** |
| Real networks | **Nothing deployed.** |

## Documents

| Document | For |
|---|---|
| [White paper](WHITEPAPER.md) | Everyone: how a coin works, who controls what, the risks |
| [AUDIT.md](AUDIT.md) | A security reviewer: scope, rules that must always hold, known weak points |
| [GO-LIVE.md](GO-LIVE.md) | What must happen before real money, and how each deployment is done |
| [docs/DEVELOPER.md](docs/DEVELOPER.md) | People working on the code |
| [DEPLOY-AR.md](DEPLOY-AR.md) | دليل النشر من المحفظة بالعربية |

## Rights

Copyright © 2026 Landing Pad. **All rights reserved.** This repository is published so that the
code can be read and verified. It is not open source: copying, modifying, deploying or reusing any
part of it needs written permission. See [LICENSE](LICENSE).
