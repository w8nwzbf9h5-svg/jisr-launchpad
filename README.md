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
| Fees | 5% of each trade: 1% to the coin's creator, 2% to the launchpad, 2% into the coin's reserve. Paid out automatically. |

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
- **[Launchpad on Solana devnet](https://landingpad.fun/solana.html)** (Phantom).
- **[Launchpad on Ethereum Sepolia](https://landingpad.fun/app.html)** (MetaMask).
- **[White paper](https://landingpad.fun/whitepaper.html)**, with figures, in ten languages:
  [English](WHITEPAPER.md) · [العربية](WHITEPAPER-AR.md) · [中文](WHITEPAPER-ZH.md) · [Español](WHITEPAPER-ES.md) · [हिन्दी](WHITEPAPER-HI.md) · [Français](WHITEPAPER-FR.md) · [Русский](WHITEPAPER-RU.md) · [Português](WHITEPAPER-PT.md) · [Türkçe](WHITEPAPER-TR.md) · [Bahasa Indonesia](WHITEPAPER-ID.md)

## Three plans on the test networks

| Plan | What changes | Where to try it |
|---|---|---|
| 1 | The coin as described above. | Earlier test deployments. |
| 2 | Optional protection: before a buy above the sale, keep 0%, 30%, 50% or 70% of the money in your own name. It buys no coins, does not move the price and comes back with no fee when you sell. A protected buy has no 2.5% wallet limit. | Sepolia and Solana devnet (the default test pages). |
| 3 | A two-phase curve: fast for the first 100M curve coins, to about $100M; then a constant-product pool about $10M deep on the last 100M coins, so the price moves slowly, up to about $112B. | The "to $100B" option on the Sepolia page, and [Solana devnet, plan 3](https://landingpad.fun/solana.html?net=devnet3). |

The [no-wallet simulator](https://landingpad.fun/sandbox) runs plans 2 and 3 in the browser, and
[`scripts/attack-sim.js`](scripts/attack-sim.js) runs pump-and-dump scenarios against the contracts.

The simulator also carries a newer proposal that is in no contract and on no network: the Ticket, a buy on
which the floor part of the price is left unpaid and the coins stay locked until the ticket is closed or paid
off. [`scripts/test-sandbox.js`](scripts/test-sandbox.js) checks its prices and that it never leaves the
reserve short.

## Where it runs today

| Network | Address | State |
|---|---|---|
| Solana devnet, plan 2 | program `GA9iZ7pTKbZCb15WzjpmoBu45zGEPUxRWFJD3zAKSk5W` | Final: its upgrade authority is removed |
| Solana devnet, plan 3 | program `DLADaheHNKzh8fnXX7893u8r6c3qAcByLqVEahbBJ4JZ` | Final: its upgrade authority is removed |
| Ethereum Sepolia, plan 2 | factory `0xB9d7b3021fe6B6ba389aFbdB01533b5c08B79AD6` | Protected buys with no wallet limit |
| Ethereum Sepolia, plan 3 | factory `0xd0fb3Fc72Bb98FeE8C1c52c94DdF0DEF6bd52f19` | Plan 2 with the two-phase curve |

## Status

| | |
|---|---|
| Ethereum-family contracts | Built. 58 contract tests and 26 browser test steps. |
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
