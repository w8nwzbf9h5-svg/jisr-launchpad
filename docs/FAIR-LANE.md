# The fair lane (batch trading), test build

Every coin keeps instant trading. The fair lane is an optional second way to trade it: orders are collected
for two minutes, buys and sells are matched with each other first, only the difference is traded on the
coin's market, and everyone in the batch gets one price per side. Contract: `contracts/periphery/BatchLane.sol`.

## Prices in a batch

With N the difference that goes to the market:

| Batch | Buyers pay, per coin | Sellers receive, per coin |
|---|---|---|
| More buys (N coins bought) | the market's all-in price for N coins | the market's price before fees for N coins, less the fee |
| More sells (N coins sold) | the market's price before fees for N coins, plus the fee | the market's all-in price for N coins |
| Equal | the current price, plus the fee | the current price, less the fee |

Each order carries its own limit. An order the batch price does not meet is left out and refunded in full.
The fee on coins matched inside the batch is split like the market's fee (creator, platform, floor reserve).

## The attack studied before publishing: a bot trading just before the settlement

A batch's orders are public. A bot can see that a batch will buy N coins on the market, buy instantly just
before the settlement, and sell a block later (the same-block rule stops it selling in the same block).

Buyers are protected by their limit: the price shown when they ordered, plus a tolerance. If the bot pushes
the price past the limits, the buyers are left out and refunded, and the bot is left holding coins it bought
at a pumped price, with two fees to pay on the way out.

Model (`npx hardhat run scripts/model-lane-frontrun.js`), the real curve with 860M coins already sold,
the bot choosing its most profitable size from 0 to 80M coins:

| Net batch buy | Buyers' tolerance | Bot's best size | Bot's profit | Same bot against one instant buyer of the same size | First bot size that pushes the buyers out, and the bot's result |
|---|---|---|---|---|---|
| 10M | 1% | 0 (no profit possible) | 0 | 0 | 1M: −15 USD |
| 10M | 5% | 0 (no profit possible) | 0 | 0 | 1M: −15 USD |
| 10M | 10% | 1M | 391 USD | 391 USD | 2M: −30 USD |
| 10M | 30% | 4M | 1,786 USD | 1,786 USD | 6M: −100 USD |
| 40M | 1% to 30% | 0 (no profit possible) | 0 | 0 | 1M: −15 USD |

What it shows:

1. With a tolerance up to 5%, the bot cannot profit: the price it may move is smaller than the two fees it
   pays. Pushing further only leaves the buyers out and the bot stuck at a loss.
2. With a loose tolerance (10% or more), the bot can earn something, exactly as much as it would from one
   instant buyer with the same tolerance. The lane is never worse than instant trading, and the part of a
   batch matched inside it cannot be touched at all.
3. A bot that joins the batch as an ordinary buyer pays the same price as everyone else in it. It has no
   place in front of anyone.

Decision: the trading page sets a 2% tolerance on lane orders by default and warns above 5%.
Not solved, stated plainly: anyone who buys before promoting a coin profits from the buyers who follow,
in any market. No mechanism stops that.

## Solana

The same rules, in the main program (`solana/programs/jisr/src/lane.rs`, maths in `jisr-math`):
`lane_order_buy`, `lane_order_sell`, `lane_settle`, `lane_claim`, `lane_withdraw`.

- Buyers' deposits sit in the coin's lane vault, a stablecoin account owned by the market and separate from
  its own vault, so `reinforce` never counts them. Sellers' coins sit in the market's coin vault.
- Settlement only records the batch price and which orders were filled. Each order then claims its own
  result, so a batch never needs every trader's accounts in one transaction.
- Coins taken from the lane count against the 2.5% wallet limit and wait the usual 10 slots before they can
  be sold or sent on, like any buy. A sell order can be placed only 10 slots after the seller's last buy.
- A batch is a zero-copy account (about 2.5 KB); the first order of a batch pays its rent (about 0.018 SOL).

## Limits of this build

- At most 25 orders per side and batch; a larger order replaces the smallest one, which is refunded at once.
- Coins bought in a batch can be taken from the block after the settlement; a wallet holds at most 2.5% of
  supply, so a large batch buy is taken in parts to several wallets.
- The coin's creator cannot use the lane (the creator's launch rules apply only to instant trading).
- Anyone may settle a closed batch; nobody is paid to do it. The trading page settles it after the window.
- Not on any real network yet. The Landing Pad factory creates its lane when it is deployed, so a real-network deployment of the current build includes it.

## Tests

- `test/batch-lane.test.js`: one price per side, net buy, net sell, equal sides, limits and refunds,
  creator and unknown markets refused, full batches.
- `test/batch-lane-fuzz.test.js`: random orders, limits, fee changes, settlements and withdrawals mixed with
  instant trading. After every step the lane holds exactly what it owes, the market keeps every money rule,
  and no money is created or lost. 40 runs passing.
