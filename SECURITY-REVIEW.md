# Landing Pad: internal security review

> **This is an internal review, not an independent audit.** It was carried out by AI, working for the
> project, with the methods and free tools that security audit firms publish and use, plus a
> line-by-line read of the code. No outside security firm has audited these contracts. Nobody should
> treat this review as an outside audit. [AUDIT.md](AUDIT.md) is the package prepared for one.

| | |
|---|---|
| Latest review | 6 December 2026 (round 4: the two options, pair assets, fee sharing, re-inject) |
| First round | 28 November 2026 |
| Commit reviewed | `7ffb852` plus the fuzzing tests added in this round |
| Code in scope | about 1,300 lines (comments, blank lines and tests not counted) |

## Round 4 (5 to 6 December 2026): the two options, pair assets, fee sharing, re-inject

Scope, all of it code written after round 3: `contracts/FeeBook.sol`, the changes in `CoinMarket.sol`, `Coin.sol`
and `LaunchpadFactory.sol` (pair assets, fee plan, holders' rewards, re-inject), `ClassicMarket.sol` and
`ClassicFactory.sol` (option 1, the classic curve), the lane change in `BatchLane.sol`; on Solana the `reinject`
instruction of `programs/jisr`, the whole of `programs/jisr-casino` (option 1), and their maths in `jisr-math`.

Method: two reviewers working separately, each reading every line in scope. One looked at accounting and money
flows, the other at access control, reentrancy, denial of service and deployment. Each wrote tests that reproduce
what they found. Every finding below was then fixed and its reproduction turned into a regression test
(`test/review.test.js`, and the casino and re-inject tests under `solana/programs/*/tests`). Both reviewers
were AI. This is not an outside audit.

| # | Severity | Finding | What was done |
|---|---|---|---|
| H-1 | High | Solana classic curve: every buy and sale paid the platform wallet directly, so a platform wallet that cannot be written to, or holds no SOL, stopped all trading | The platform's part now waits in the coin's own account and is collected separately (`collect_platform_fee`). A trade pays no outside wallet |
| H-2 | High | Solana classic curve: the first caller of `initialize` became admin for good | Only the wallet that deployed the program (its upgrade authority) can start it; the admin role is handed on in two steps; a deployment script starts the program before making it final, and is rehearsed on every change |
| H-3 | High | EVM classic curve: a platform wallet the pair token refuses to pay stopped every buy and sale, for good | Paid by try-send; what cannot be paid waits (`platformOwed`, `sweepPlatformFees`); the owner can change the wallet on the factory |
| M-1 | Medium | Holders' rewards: rounding let holders claim more than was earned, which could make every trade revert once an unpaid fee wallet became payable | The debt is rounded up and a claim cannot go below zero: all holders together can never be given more than came in |
| M-2 | Medium | The batch lane paid the creator's part of matched trades to the creator, whatever the coin's fee plan said | The lane sends it through the market, which splits it by the plan (`addCreatorFees`) |
| M-3 | Medium | A fee wallet that burns its payout gas added about 200,000 gas per wallet to every trade | 120,000 gas per payout, and after one failure trades stop trying that wallet until somebody asks for the payout |
| O1 | Medium | A wallet holding a speck of dust took the whole holders' part of the next large trade | The trader's own coins share in the holders' part of the fee of their trade, on buys and on sales |
| O2 | Low | Classic curve with a very low-priced pair asset: a state a few units short of the end refused every buy | Such a buy takes the curve as complete and trades on the pool |
| L-1 | Low | One fee wallet that cannot be paid blocked the asked-for payout of all the others | Each wallet is tried; the call fails only if nothing at all could be paid |
| L-2 | Low | A pair asset could be listed with a virtual reserve the market's arithmetic cannot carry | Capped at 1e36 |
| L-3 | Low | Solana re-inject: the 2.5% count started again when a protection account was emptied and remade | The account stays while the wallet holds the coin |
| L-4 | Low | A holder the pair token refuses to pay could not receive their rewards | `claimRewardsTo(address)` |
| L-6 | Low | The classic market did not check what a buy really paid in | Checked, as on the Landing Pad market |
| O3 | Low | Solana classic curve: a launch failed when name, ticker and link were 37 bytes together | The rent covers the two bytes the token program adds in that case |
| O4 | Low | Solana classic curve: the buy that completes the curve could be made to fail by a one-unit buy before it | A buy on the curve that asks for more than is left gets what is left |
| N1, N2 | Low | In the fix for H-3: a contract wallet named directly as platform wallet, and the asked-for payout capped at trade gas | The wallet is read safely; the asked-for payout gets all the gas |
| S1 | Low | The bridge helper accepted coins paired with another asset | Refused |

Known and accepted, not fixed:

- **Launch order on the Solana classic curve (L-5, O5).** A coin's address comes from a counter, so two launches
  sent at the same moment cannot both land; the second must be sent again. No money is at risk. The Landing Pad
  program on Solana has the same pattern.
- **Wallet limit and re-inject on Solana (O6).** On Solana a wallet can hold 2.5% of supply bought plainly and
  another 2.5% bought by re-inject; on the EVM networks re-injected coins count toward the one 2.5% limit.
- **Rewards of contracts that cannot claim.** Coins held by a contract with no way to call `claimRewards` earn
  rewards that stay in the market.
- **Pair assets are trusted.** A token that takes a fee on transfer is refused; a token that can be paused, frozen by
  its issuer or changes balances by itself can freeze or break the markets paired with it, and only those. Only
  plain tokens should be listed.
- **Owner powers.** The Landing Pad factory owner can change the platform wallet, set the fee up to the 2% cap, and
  list or close pair assets. The classic factory owner can change the platform wallet and list or close pair
  assets. Neither can touch a reserve, pause a coin or change a live market. On Solana each admin can change the
  platform wallet (and, on the Landing Pad program, the fee up to 2%) and hand the role on.

Not covered in this round: the fair lane on Solana (`lane.rs`, round 3), the bridge helper beyond S1, the web pages
beyond the transaction builders, fuzzing of the new code, and any run against real USDC or a real cluster.

## Round 3 (3 December 2026): the fair lane, test build

Scope: `contracts/periphery/BatchLane.sol` (with the `Coin` and `LaunchpadFactory` changes it needs) and
`solana/programs/jisr/src/lane.rs` with the lane maths in `jisr-math`. Not deployed on any real network.
The Landing Pad factory creates its lane in its constructor, so a real-network deployment of this build includes it.

| Check | Result |
|---|---|
| Slither on `BatchLane` | Reentrancy and unused-return warnings only; every entry point is `nonReentrant`, the market is checked against the factory before any call, and the market and coin are the factory's own contracts |
| Stateful fuzzing, EVM (`test/batch-lane-fuzz.test.js`, 40 runs) | After every step the lane holds exactly what it owes, the market keeps its money rules, no money is created or lost |
| Fuzzing, Solana maths (20,000 random batches) | Every filled order meets its limit; the lane never pays out more than it takes in; floor coverage kept |
| Solana program tests (in-process) and client test on a real local node | Matching, net buy, net sell, equal sides, limits, refunds, full batches, creator refused, claims once only |
| `cargo clippy` | Style warnings only |
| Manual review (Anchor checklist, OWASP SC Top 10) | Every lane account is pinned by seeds or address; owners sign and must match the order; batch accounts are zero-copy (the client test on a real node found a stack overflow with the first version, now fixed) |

Findings, all Low or Info, accepted for the test build:
- **L-7** A bot can trade on the market just before a settlement. Bounded by each order's limit; studied in
  `docs/FAIR-LANE.md` (no profit below a 5% tolerance; the page uses 2%).
- **L-8** Coins from a batch count against the 2.5% wallet limit when taken; a buyer near the limit must
  sell first or (EVM) take them in parts to several wallets.
- **I-7** The first order of a Solana batch pays the batch's rent (about 0.018 SOL), not returned.
- **I-8** A batch holds 25 orders per side; a larger order pushes out the smallest, which is refunded in full.

## 1. Scope

| Part | File |
|---|---|
| EVM | `contracts/CoinMarket.sol`, `contracts/LaunchpadFactory.sol`, `contracts/Coin.sol`, `contracts/periphery/BridgeSeller.sol` |
| Solana | `solana/programs/jisr/src/lib.rs`, `solana/crates/jisr-math/src/lib.rs` (the transfer-check program `jisr-hook` was read where trades depend on it) |

Out of scope: the web pages, the metadata service, the PoEF check engine, test stand-ins under
`contracts/mocks/`, and the deployment scripts (read only where a finding depends on them).

## 2. What the owner can and cannot do (the design under review)

| The owner (EVM factory owner, Solana admin) can | The owner cannot |
|---|---|
| Change the wallet that receives the platform part of the fee | Pause or freeze buying, selling or launching |
| Set the trading fee and how it is split, **never above 2% in total** (`MAX_FEE_BPS = 200`) | Cap trades, block wallets, or blacklist anyone |
| Run a lower (or different) promotional fee for at most 90 days, within the same 2% cap | Touch any reserve, the creator's fees, or any holder's coins |
| Hand the role on (two steps on EVM) | Mint coins, change the price curve, or upgrade any contract |

Security fixes ship as a **new version** (a "hard fork"): a new factory or program is deployed and
new coins launch there. Existing coins keep running on the code they were launched with; nobody can
change it under them.

## 3. Method

The process follows the steps that published audit firms describe (Trail of Bits, OpenZeppelin,
ConsenSys Diligence, the Secureum audit process): scope, threat model, automated analysis, manual
review against known weakness lists, property-based fuzzing, and a fix-and-retest loop.

### 3.1 Automated tools (all free and open source)

| Tool | Used for | Result |
|---|---|---|
| Slither 0.11 (Trail of Bits) | Static analysis of the Solidity contracts | No real issue; every warning triaged (section 5, I-1) |
| Stateful fuzzing in Hardhat (seeded, replayable) | Random buys, sells, fee changes, promotions, fee claims and time jumps, with the money rules checked after every step | 120 runs × 120 steps and the 6-run CI set: **no rule broken** |
| Stateful fuzzing of `jisr-math` (Rust, seeded) | The same rules on the Solana maths, the fee changing at random between 0 and 2% | 20,000 runs × 200 steps (4 million steps), curve driven to its end: **no rule broken** |
| `cargo clippy` | Rust lints on the Solana program and maths | Style and deprecation warnings only |
| `cargo audit` (RustSec) | Known flaws in Solana dependencies | None reachable inside the deployed program (I-2) |
| `npm audit` | Known flaws in EVM tooling | Development tools only; nothing ships in a contract |

Echidna, Medusa and Mythril could not be installed in this environment, so the fuzzing above was
written as seeded tests in the project's own test suites instead. It checks the same kind of
properties Echidna would, and runs in CI on every change. Sec3 X-ray was not run here either (R3).

### 3.2 Checklists used for the manual review

- **OWASP Smart Contract Top 10:** access control, price/oracle manipulation, logic errors, missing
  input validation, reentrancy, unchecked external calls, flash-loan style attacks, integer
  overflow and rounding, insecure randomness, denial of service.
- **SWC registry** (Smart Contract Weakness Classification) for the EVM side.
- **Solana:** the Neodyme "common pitfalls" list, the sec3 and QuillAudits Solana checklists and the
  Anchor security checklist: missing signer checks, missing owner checks, account confusion and
  type cosplay, PDA seed and bump checks, arbitrary CPI targets, unchecked accounts, arithmetic
  overflow, closing accounts, duplicate mutable accounts, Token-2022 extensions and transfer hooks.

### 3.3 The money rules that were fuzzed and read for

1. The market always holds at least what it owes (floor reserve + premium reserve + unpaid fees + protected amounts).
2. The floor reserve always covers every outstanding coin at the floor price.
3. Money is conserved: nothing is created or lost between the traders and the market.
4. Coins in people's hands always equal the market's outstanding count.
5. The floor price never falls.
6. After any history of trades and fee changes, everyone can sell everything back and be paid.

## 4. Summary

**No critical, high or medium issue is open in the contracts.** No path was found that lets anyone,
including the owner, take reserve money, break the floor coverage, lower the floor price, or stop
holders from selling. The fee change added in this round cannot do any of those things: the fee only
splits what a trader pays on top of the price, and the fuzzing changed it at random between trades
without breaking any rule.

| ID | Severity | Title | Status |
|---|---|---|---|
| M-1 | Medium | Solana `initialize` can be sent by anyone, first come | Handled by the deploy procedure; on-chain check still recommended |
| L-1 | Low | BridgeSeller: USDC sent to it directly stays there for good | **Fixed** (round 1) |
| L-2 | Low | Solana `set_platform_wallet` accepts the empty address | **Fixed** (round 1) |
| L-3 | Low | EVM: a trader can delay a fee payout by sending a trade with little gas | Accepted (no money lost) |
| L-4 | Low | A coin's creator fee wallet can never change | Accepted (design) |
| L-5 | Low | The owner can raise the fee just before someone's trade | Bounded by the 2% cap and the trader's price limit; multisig recommended |
| L-6 | Low | A stolen owner key could send fees to another wallet | Bounded to the fee; no reserve at risk; multisig recommended |
| I-1 | Info | Slither reentrancy warnings on `CoinMarket` | False positives |
| I-2 | Info | Dependency advisories | Not reachable on-chain |
| I-3 | Info | A test that did not check what it claimed | **Fixed** (round 1) |
| I-4 | Info | Out-of-date comment on Solana `initialize` | **Fixed** (round 1) |
| I-5 | Info | Solana `buy` and `sell` take no deadline | Accepted |
| I-6 | Info | Quantum computers and signature cryptography | Explained (section 6) |

## 5. Findings

### M-1. Solana `initialize` can be sent by anyone, first come

`initialize` records the stablecoin, the platform wallet and the admin, and has no access check.
Whoever sends it first after deployment decides those settings. Reserves are not at risk either way;
the platform fee and the admin role are.

Handling: `scripts/solana-deploy.sh` deploys the program still upgradeable, sends `initialize`, reads
every setting back, and only then removes the upgrade authority; if the settings are not ours it
closes the program. Recommendation R1 below adds the check on-chain.

### L-1, L-2. Fixed in round 1

BridgeSeller gained `flushStable`, which can only move stray USDC into a coin's floor reserve.
Solana `set_platform_wallet` refuses the empty address. Both have tests.

### L-3. EVM: a trader can delay a fee payout by sending a trade with little gas

Each payout gets at most 200,000 gas; a trader who sends just enough gas can make the payout fail
while the trade completes. The fee stays owed and is paid by the next trade or by
`claimCreatorFees` / `sweepPlatformFees`, which anyone may call. No money is lost. Accepted.

### L-4. A coin's creator fee wallet can never change

If the creator's wallet is lost or blocked by the stablecoin issuer, that coin's creator fees stay in
its market. This is the price of having no admin over markets. Accepted.

### L-5. The owner can raise the fee just before someone's trade (new in round 2)

Every market reads the fee from the factory (EVM) or the config account (Solana) at the moment of the
trade. An owner could raise the fee just before a trade lands. The damage is bounded twice: the total
can never pass 2%, and every trade carries the trader's own limit (`maxStableIn` / `minStableOut` on
EVM and Solana, `msg.value` for native buys), so a trade that would cost more than the trader agreed
to fails instead. Fee changes are public events (`FeesChanged`, `PromotionSet`). Recommendation R5.

### L-6. A stolen owner key could send fees to another wallet (new in round 2)

Whoever holds the owner key can set the platform wallet and the fee split. A thief could therefore
redirect up to 2% of future trading volume. They could not touch any reserve, any holder's coins or
past fees already owed to creators. Recommendation R5: hold the role in a multisig.

### I-1. Slither reentrancy warnings on `CoinMarket` — false positives

Slither reports `reentrancy-eth`, `reentrancy-balance`, `reentrancy-no-eth` and `reentrancy-benign` on
`buyWithNative`, `sellForNative` and `_payFees`. Checked by hand:

- every state-changing external function of `CoinMarket` is `nonReentrant` (`buy`, `buyProtected`,
  `buyWithNative`, `sell`, `sellForNative`, `reclaimProtection`, `claimCreatorFees`,
  `sweepPlatformFees`, `reinforce`), and `onTransferOut` accepts calls only from the coin itself;
- the router is fixed at deployment and trusted only for delivery; the amount it delivers is measured,
  and a short delivery reverts;
- in `buyWithNative` all bookkeeping is finished before the refund is sent, so a view read during the
  refund sees a consistent market.

The `incorrect-equality`, `divide-before-multiply`, `unused-return`, `timestamp`, `missing-zero-check`
and `return-bomb` reports were read one by one; none is a real issue (for example, the creator is
always `msg.sender` of `createCoin`, and timestamps are used only for day-scale locks and promotions).

### I-2. Dependency advisories — not reachable on-chain

`cargo audit` lists 12 advisories. Eleven come only from test and client tools (`rustls`,
`rustls-webpki`, `webpki-roots`, `ed25519-dalek` 1.0, `curve25519-dalek` 3.2). The one in the
program's own tree is `curve25519-dalek` 4.1.3 (RUSTSEC-2026-0620, an AVX-512 arithmetic bug), pulled
in by the Token-2022 confidential-transfer code. It is not reachable: the program never uses
confidential transfers, and Solana programs run on the SBF virtual machine, which has no AVX-512.
`npm audit` findings are all in development tools.

### I-5. Solana `buy` and `sell` take no deadline

A Solana transaction expires with its blockhash (about a minute), and the price limits bound the
amount. Accepted.

## 6. Quantum computers and cryptography (I-6)

The contracts do not choose their own cryptography. Who may sign a transaction is decided by each
chain: secp256k1 ECDSA on Ethereum, Base, BNB and Arbitrum, and Ed25519 on Solana. No smart contract
can replace those. The contracts use hashing only for addresses (Keccak-256 and SHA-256), which
current quantum research does not break in practice.

What the design does to limit the risk: the contracts hold **no key with power over money**. No
upgrade key, no pause key, no mint key after launch, no freeze authority. If a quantum computer one
day breaks a signature scheme, the worst an attacker could do here is what the owner key can do:
change the fee within 2% and the fee wallet. Holders' own wallets are protected by their chain, and
the chains are preparing their own move to post-quantum signatures.

## 7. Checked and found sound

- **Reserve coverage and conservation:** fuzzed on both chains with random fees (section 3), and read
  line by line. Every rounding goes the reserve's way.
- **Fee change cannot stop trading:** `currentFees()` is a plain read of factory storage and cannot
  revert; the Solana `fees_now()` reads the config account, which every trade already loads. The
  owner has no way to make it fail.
- **Fee bounds:** `setFees` and `setPromotion` refuse a total above 200 basis points
  (`FeeTooHigh`, Solana error 6014) and a promotion longer than 90 days (`BadPromotion`, 6015). Only
  the owner may call them (`onlyOwner`; Solana `has_one = admin`). Tested.
- **Floor-raising rule:** a gift through `reinforce` lifts the floor by at most
  `gift / max(outstanding, 800M)` per coin, so the giver cannot profit.
- **Solana accounts:** every one of the 18 unchecked accounts is pinned by an exact address or by PDA
  seeds; every other account is tied by seeds, `has_one`, mint, authority or associated-address
  constraints. The config account is checked by seeds and bump in every instruction.
- **No admin over money:** confirmed on both chains (section 2).

## 8. Recommendations

- **R1.** Before the main-network Solana deployment, restrict `initialize` to the program's upgrade
  authority (M-1), or keep the scripted deploy-initialize-verify sequence and publish its transaction.
- **R2.** Keep an outside audit as the goal as volume grows. AUDIT.md is ready for it.
- **R3.** Add Sec3 X-ray and Slither to CI so every change is scanned.
- **R4.** Run a public bug bounty with clear rewards once real money is in the contracts.
- **R5.** Hold the EVM factory owner role in a Safe multisig and the Solana admin in a Squads
  multisig, so one stolen key cannot change the fee or the fee wallet (L-5, L-6).

## 9. Test results (3 December 2026)

| Suite | Result |
|---|---|
| EVM contracts (Hardhat), including the new fuzzing file | 85 passing |
| EVM long fuzzing campaign (`FUZZ_RUNS=120 FUZZ_STEPS=120`) | 120 passing |
| Solana maths (`jisr-math`), including the new fuzzing test | 14 passing; long campaign 20,000 runs passing |
| Solana program, in-process integration | 8 passing |

To replay: `npx hardhat test test/fuzz-invariants.test.js` (set `FUZZ_SEED`, `FUZZ_RUNS`,
`FUZZ_STEPS`), and `JISR_FUZZ_RUNS=20000 cargo test -p jisr-math --release fuzz` in `solana/`.
