# Landing Pad: White Paper

Version 0.1 · 22 November 2026 · Test network stage

Landing Pad is a launchpad for meme coins in which every coin has a price floor backed by money held in a contract that nobody can withdraw from. This paper describes how it works, what it protects against, what it does not, and what is built today.

## 1. The problem

Most meme coin launches end the same way. Early buyers and the creator hold coins that cost them almost nothing, and they sell into later buyers. On a classic bonding curve the money in the pool is only a fraction of the market value, so the price has nothing under it when selling starts. The usual defences (locks, vesting, sell taxes) depend on someone keeping a promise or on a rule that can be changed.

Landing Pad removes the cheap early coins and puts real money under every coin.

## 2. How a coin works

Every coin launched on Landing Pad has the same terms. The creator chooses only the name, the ticker, the picture, the description and the links.

| Term | Value |
|---|---|
| Total supply | 1,000,000,000 coins, created once |
| Sale | The first 800,000,000 coins at one fixed price |
| Sale price (dollar reserve) | $0.0001 per coin, a $100,000 market cap |
| Above the floor | The last 200,000,000 coins, priced on a rising curve |
| Trading fee | 1.25% of every buy and every sell |
| Wallet limit | 2.5% of supply (25,000,000 coins) per wallet |
| Coins given to the creator | None |

### 2.1 One price for everyone

The first 800 million coins are sold at the same price to everybody, the creator included. There is no cheap early round, so nobody holds coins that cost less than yours.

### 2.2 The covered floor

Each coin that leaves the market puts one floor price into the coin's **floor reserve**. The reserve therefore always holds enough to buy back every coin in circulation at the floor price. Any holder can sell back to the market at any time and receive the floor price, less the 1.25% fee.

Worked example with a dollar reserve:

| Step | Amount |
|---|---|
| You pay | $1,000.00 |
| Fee on the buy (1.25%) | $12.50 |
| Coins you receive | 9,875,000 |
| You sell all of them back at the floor | $987.50 before the fee |
| Fee on the sale (1.25%) | $12.34 |
| You receive | $975.16 |

A buy followed by a sale at the floor costs 2.48% in fees. That is the most a floor-price buyer can lose to the mechanism itself. The risks in section 6 are separate.

### 2.3 Graduation and the rising floor

When all 800 million sale coins have been sold, the coin has **graduated**. From then on, the 0.45% of every trade that stays in the reserve makes the reserve larger than it needs to be, and the floor price is raised to match:

> floor price = floor reserve ÷ the larger of (coins in circulation, 800,000,000)

The floor price is never lowered. At graduation the reserve holds about $80,365 for a $100,000 coin, so the floor starts about 0.46% above the sale price and climbs with trading volume.

### 2.4 Above the floor

The last 200 million coins cost the floor price plus a premium that grows as they sell out. The premium is held in a separate **premium reserve** and is paid back when coins are sold along the same line.

| Curve coins sold | Price of the next coin | Market value at that price |
|---|---|---|
| 0 | $0.0001 | $100,000 |
| 100,000,000 | about $0.0004 | about $400,000 |
| 150,000,000 | about $0.0016 | about $1,600,000 |
| 190,000,000 (the curve ends) | about $0.04 | about $40,000,000 |

The floor covers the floor price only. A buyer who pays a premium above the floor can lose that premium if others sell first.

### 2.5 Where the 1.25% goes

| Share | Goes to | Purpose |
|---|---|---|
| 0.30% | The coin's creator | Paid only when people trade the coin |
| 0.45% | The coin's floor reserve | Raises the floor for every holder after graduation |
| 0.50% | The launchpad's platform wallet | Runs the launchpad |

### 2.6 The wallet limit

No wallet can hold more than 2.5% of a coin's supply. This applies to every wallet, the creator's included. It limits how much one address can sell at once. It cannot stop one person from using several wallets: a blockchain cannot tell that two addresses belong to the same person.

### 2.7 On the test networks: three plans

Plan 1 is the coin described above. Two changes run on the test networks only (Sepolia and Solana devnet), with test money that has no value, so that anyone can try them and vote on them. Neither runs on a real network.

**Plan 2: optional protection.** Before a buy above the sale, the buyer may set aside 0%, 30%, 50% or 70% of the money in their own name. That part buys no coins and does not move the price. When the buyer sells, it comes back with no fee, in proportion to the coins sold, and a wallet that has sold everything can take back what is left. A protected buy has no wallet limit; other buys keep the 2.5% limit. Protection lowers the loss of a buyer who sells last. It does not remove it.

**Plan 3: a two-phase curve.** In phase one, the first 100 million curve coins rise fast, to a market value near $100 million. In phase two, the last 100 million coins trade like a constant-product pool that starts about $10 million deep, so the price moves slowly, up to about $112 billion when 197 million curve coins are sold.

| Market value | Curve coins sold | Money paid in, about |
|---|---|---|
| $100 million | 100 million | $0.4 million |
| $1 billion | 168 million | $22 million |
| $10 billion | 190 million | $90 million |
| $100 billion | 196.8 million | $307 million |

In phase two, moving the price by 1% takes about $50,000 of buying at $100 million and about $160,000 at $1 billion, and selling comes down just as gradually. Below $100 million the curve rises faster than in plan 1. In every plan, a buyer who pays above the floor and sells after others can lose what was paid above the floor; the floor covers the floor price only.

## 3. Who controls what

| Thing | Who can move its funds or change it |
|---|---|
| A coin's reserves | Nobody. Money leaves only to a seller by the formula, to the creator as the 0.30% fee, or to the platform wallet as the 0.50% fee |
| A coin | Its holders only. No new coins, no pause, no blacklist, no fee above 2% |
| The platform wallet | The launchpad team. It receives the 0.50% fee |
| The factory owner | Can change the platform wallet and set the trading fee and its split, never above 2% in total, including promotions of up to 90 days. Nothing else: no pause, no freeze, no access to reserves. Security fixes ship as a new version |

The coin and market contracts have no owner, no upgrade path, no pause and no withdrawal function. The creator has no special rights after launch. The test suite pins the full list of functions that can change state, so adding an admin function fails the build.

The cost of this design: if a bug is found after launch, nobody can pause or patch a live market.

**Rules against sandwich trades.** A sandwich is a bot buying just before a trader and selling just after, keeping the difference. The newest test builds refuse the fast version of it. On EVM networks a wallet cannot sell or send a coin in the same block in which it bought it (factory `0x457E3C01DDD350600015CA1c8481631dFDffe4Ac` on Sepolia). On Solana a coin must be held for 10 slots, about 4 seconds, before it can be sold or sent; the Token-2022 transfer hook checks this on every wallet-to-wallet transfer. An attack run of 718 transactions on Solana devnet broke neither rule. A slower sandwich that waits past the hold can still profit from a trader who allows a wide price slippage. Removing it completely needs batch settlement, which is what PoEF does (section 7).

## 4. For creators

- Launching costs one network transaction. There is no listing fee.
- The creator receives no coins. To hold the coin, the creator buys at the sale price like everyone else, within the same 2.5% limit; with protected buys (plan 2) the creator's wallet stops at 5%.
- The creator earns 0.30% of every trade in the coin, paid out to the creator's wallet automatically as the coin trades.
- Launch rules for the creator's own wallet, enforced by the contracts: it sells nothing for 30 days after launch; from then on 3% of the coins it bought unlocks each day (99% on day 63, all of them on day 64); and it cannot move coins to another wallet until day 64. The rules bind one wallet. A creator who buys through other wallets is not stopped by them; the first-100-buyers report on each coin page shows wallets linked to the creator.

## 5. Networks and currencies

- **Networks.** The contracts work on any EVM network: Ethereum, BNB Chain, Base, Arbitrum, Optimism, Polygon, Avalanche, Robinhood Chain and others. A coin lives on the network it was launched on.
- **Reserve currency.** Each launchpad deployment prices and backs its coins in one token: a dollar stablecoin (USDT or USDC), or another standard token such as a tokenized stock. With a stock token the floor is a number of shares, so its dollar value moves with the stock.
- **Paying with the network's own currency.** Where a swap router is connected, buyers can pay and be paid in ETH or BNB. The payment is converted on the way in and out; the reserve holds only the reserve token.
- **Receiving on another network.** On a launchpad backed by USDC, a seller can sell on the coin's network and receive the dollars on another network. The transfer goes through Circle's own USDC bridge (CCTP), and the launchpad holds nothing in between. Circle takes its own fee from the amount. This is not available on a launchpad backed by USDT or a stock token, or on BNB Chain and Robinhood Chain, which Circle's bridge does not serve.

## 6. Risks

Read this section before using the launchpad with anything of value.

- **Not audited.** The contracts have passed their own tests, including randomised trading and attack simulations. They have not been reviewed by an independent security auditor. A bug could lose funds. An internal security review by AI, using the methods and free tools of audit firms (Slither, stateful fuzzing, cargo-audit, OWASP and Solana checklists), found no critical, high or medium issue open; it is not an outside audit (SECURITY-REVIEW.md, 3 December 2026).
- **No rescue.** Nobody can pause or fix a live market. This protects the reserve from people and removes the safety net against bugs.
- **Fees.** Buying and selling at the floor costs 2.48% in total.
- **Premium risk.** The floor protects the floor price. Money paid above the floor is not protected.
- **Reserve token risk.** A stablecoin can lose its peg, and its issuer can freeze an address. A stock token follows its stock and may restrict who can hold it. The contracts cannot defend against any of these.
- **Swap risk.** Paying in the network's own currency depends on the router and its liquidity, and can cost more than paying in the reserve token.
- **Bridge risk.** A sale paid out on another network depends on Circle's bridge to deliver the dollars there. If Circle is slow or stops, the delivery waits. The contracts cannot speed it up or reverse the sale.
- **Linked wallets.** The 2.5% limit is per address.
- **Coins sent to the market by plain transfer** instead of through a sale are lost to the sender.
- **The floor is a mechanism.** It is the amount the contract will pay, in the reserve token, for a coin. It is not a promise of profit and it is not insurance.

## 7. PoEF: Proof of Economic Fairness

PoEF is Landing Pad's research protocol for markets that can be checked. It has two parts: a batch market whose settlement rules are written into the contract, and a set of checks that anyone can run on every settled batch. Landing Pad coins do not trade through PoEF yet; it runs on its own test markets, and its integration into Landing Pad is in development.

**One price per batch.** Orders are collected for a fixed window (five minutes on the Sepolia test market) with their money or coins held in escrow. When the window closes, anyone can submit the settlement, and the contract works it out again from the orders and rejects anything that differs. Every order in the batch trades at one clearing price, the price at which the most coins change hands. Where one side has more than the other at that price, the short side is shared in proportion to size. Arriving first therefore earns no better price, and a bot has nothing to step in front of. The market contract has no owner, no upgrade path and no admin function, and it stores the hash of its rules text, so the rules it enforces can be compared with the published ones.

**Eight engines.** Each settled batch is checked by eight engines. Each one says what it checked and what it does not cover.

| Engine | What it checks |
|---|---|
| Fair Genesis | The market contract is the published build, with the published parameters and no owner, and it started empty |
| Fair Inclusion | Every order the contract acknowledged is in the batch, and none arrived outside the window |
| Fair Execution | The price and every fill are what the public rules give for the accepted orders |
| Fair Exit | When there is not enough for every seller, each gets the same share, and nobody sells below their limit |
| Solvency | What the market holds covers everything it owes to unclaimed orders, plus fees |
| Anti-Extraction | Inside one batch, arriving first gains nothing: one price, and the same fills in any arrival order |
| Economic Integrity | Every unit in equals every unit out, to the last one |
| Accountability | A batch left to expire is proven from the market's own state and paid for from the operator's bond |

On the Sepolia test market, batch 8 passed seven engines; Accountability did not apply, because a batch that settles has nothing to compensate. Fair Genesis and Solvency are also run on Landing Pad coin markets: fixed supply, coin and market contracts that are copies of the published templates, every coin outside the market bought from it, and the creator within 5%.

**Records anyone can recompute.** A settled batch becomes a record: the orders, the price, every fill and the engine results, with an independent replay. Once a batch is final, its record is stored with the SHA-256 hash of its text, and the list of record hashes is published in the public code repository every six hours. A visitor's browser can fetch a record, hash it and compare; changing a single unit makes the check fail.

**Where it runs.**

- Ethereum Sepolia: batch market `0xC3fDE2dE316849cD1Acf5F07bbCC978f5589Cd8b`, rules hash `0x40dd5e91…2c4477`.
- Solana devnet: batch program `FLRUDiWr8DfhZEz9cfpSdqzupFRpV8EquxRQZq6TKwxB`, market `BKd5Fm52SezRKEPBeJVsRnDAXfx5VuNPW96uLhGRhaSt`, traded from the PoEF page with Phantom. A copy of the settlement rules in JavaScript gives the same fills as the reference engine in 400 of 400 test cases.
- Other markets: anyone can deploy the published batch market build (`poef-market-0.2.json`: creation code, ABI and constructor) on Sepolia with their own tokens and settings, and register it at `landingpad.fun/poef-api/v1/registrations`. Any other code is refused. Its batches are then read, replayed and recorded the same way. Registration is not an endorsement.
- For developers: a read-only client, `poef.js`, and an OpenAPI description at `landingpad.fun/poef-api/v1/openapi.json`.

**Limits.** PoEF covers the orders that reached the contract. An order kept out before it arrived leaves no trace. Anti-Extraction speaks about one batch, not about strategies across several. The contracts are not audited, and no record is marked VERIFIED; that state needs an audit and a live network. The settlement rules are public in the contracts. The research study, the simulation lab and the service code are proprietary; copying or reusing them without written permission is not allowed.

## 8. Status

| Part | State |
|---|---|
| EVM contracts | Built and tested (95 contract tests) |
| Web app and deploy page | Built and tested (26 browser tests), live |
| Test deployment | Live on the Sepolia test network, with test money that has no value |
| Independent security audit | Not done |
| Deployment on real networks | Not done. Soon, after the internal security review |
| Solana | Program and page built and tested together. Live on Solana devnet, a test network, with test money, and deployed so that it can never be changed. Not on the real network |
| Rules against sandwich trades | Live on the test networks: same-block rule on Sepolia, 10-slot hold on Solana devnet |
| PoEF batch markets | Live on Sepolia and Solana devnet with test tokens. Eight engines, stored records, published hashes. Not audited |
| PoEF trading for Landing Pad coins | In development |
| Selling on one network and receiving on another (bridge) | Built and tested against stand-ins for Circle's contracts. Not yet run through Circle's live bridge |

Test deployment on Sepolia:

- Launchpad factory: `0xB9d7b3021fe6B6ba389aFbdB01533b5c08B79AD6` (plan 2), `0xd0fb3Fc72Bb98FeE8C1c52c94DdF0DEF6bd52f19` (plan 3), `0x457E3C01DDD350600015CA1c8481631dFDffe4Ac` (newest, with the same-block rule)
- Solana devnet: `GA9iZ7pTKbZCb15WzjpmoBu45zGEPUxRWFJD3zAKSk5W` (plan 2), `DLADaheHNKzh8fnXX7893u8r6c3qAcByLqVEahbBJ4JZ` (plan 3), `9Ns5zaDEQDESF2r1ZkxGTxUkicviLHaQvToqnXQYzzww` (newest: Token-2022 with the 10-slot hold)
- Site: https://landingpad.fun/
- Code: https://github.com/w8nwzbf9h5-svg/jisr-launchpad

## 9. Notice

This paper describes software. It is not an offer of any coin, and it is not financial advice. Coins launched on Landing Pad are created by their creators, not by the launchpad. Anyone using the launchpad is responsible for their own decisions.
