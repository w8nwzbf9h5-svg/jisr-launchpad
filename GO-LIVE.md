# Going live: the checklist

What has to happen, in order, before Landing Pad handles real money, and how each deployment is done.
The technical package for the security review is [AUDIT.md](AUDIT.md).

## Where things stand

| Item | State |
|---|---|
| EVM contracts (both options, pair assets, fee sharing, re-inject) | Built. 135 contract tests and the browser tests pass. The reviewed build (security review round 4) is live on Sepolia since 6 Dec 2026: Landing Pad factory `0xA840608c8fb179D674B1698F2F74BA143d38946E`, classic-curve factory `0x08e836D39EECca057C6ecc852EE702244C243C15`. The site lists only these two factories, and on Solana devnet only deployment 18: every earlier test deployment and its test coins were taken off the site on 6 Dec 2026. |
| Solana programs (Landing Pad with re-inject; classic curve) | Built, tested in GitHub Actions on every change, and live on devnet as final programs (deployment 18, the reviewed build). |
| Internal security review of the new code | Done, two reviewers, every finding fixed: [SECURITY-REVIEW.md](SECURITY-REVIEW.md), round 4. |
| Cross-network sale (Circle CCTP) | Built and tested against stand-ins. Not yet run on Circle's live test bridge. |
| Real-network deployment, EVM | **Live on Base since 10 Dec 2026.** Landing Pad factory `0xA23Ae8d66C6C1c87546E1FCce6df5Da68D174F9e`, classic-curve factory `0xdA7C99637A2DE4E45935D81A7f942a79BfD0B028`, both priced in native USDC, owner and platform wallet `0xcD416859b9F8A1a0D92CE152cEc40D55E1FB97e8`. The two deployments cost about 0.00014 ETH. Other EVM networks: from the deploy page, same steps. Source verified on 10 Dec 2026, on Basescan and on Sourcify (exact match): both factories, the coin and market templates (`0xf2c09d863e6f2b65d1c251f151e6253222f482d0`, `0xf4ff760dfbf22e6dbbc22476c829f9def88738d9`) and the fair lane (`0x2f3962c052cbe18e585f4498ae0efb63e6f2cfb1`). Licence shown: none (proprietary). The compiler input used is `web/build/std-input.json`. |
| Real-network deployment, Solana | **Live on Solana since 20 Dec 2026** (run 50617293641, commit 72470c5). Landing Pad program `7JoeQgstPzCtNgZu5KgTa6KDGcnyBpVBDDDm8NMmHE13`, its transfer check `FeVjDDZNmfe2N3zeE7cJ65SvUx9p9UKDC4qHDt9ypK4F`, classic-curve program `DKZSHzRMrTViZkuG3u8TJQ82aAYckm6sygYBZFuvn8kn`. All three are final: none has an upgrade authority (read back from the chain). Priced in USDC `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`. Admin and platform wallet `4tk7ARArYfYGLQsjSC3rEdkmeegQyorn2TLmQFEmUaP5`, which accepted the admin role of both programs from the site the same day. Rent kept by the network for good: 3.648 SOL (rate 2,575 lamports a byte). The one-time deployer wallet is empty and its key no longer exists. The pages reach the network through a public endpoint that answers web pages (`mainnet.rpcUrl` in `web/solana/config.js`); the Solana Foundation's own endpoint refuses them. Not audited by an outside firm. |
| Independent security audit | **Not done.** The owner decided to go live without one for now. |
| Anything on a real network | **Nothing yet.** |

## 1. Before real money

1. **Finish the tests on the test networks.**
   - Sepolia, from MetaMask: take test dollars, launch a coin, buy, sell.
   - Cross-network sale on Circle's test bridge (needs a launchpad on a test network whose currency is test USDC).
2. **Independent security audit.** Send the reviewer this repository and point them at `AUDIT.md`.
   The contracts hold other people's money, and the Solana program cannot be changed after
   deployment, so a fault found later cannot be fixed in place.
3. **Fix what the audit finds**, run every test again, and deploy the fixed build to the test networks.
4. **Decide before deploying** (these cannot be changed afterwards, except the platform wallet):

   | Decision | Notes |
   |---|---|
   | Which networks first | Each network is its own launchpad with its own coins. |
   | Reserve currency on each network | USDC where the network has native USDC (needed for the cross-network sale). It is fixed for good on each launchpad. |
   | Platform wallet | Receives the 2% fee. It can be changed later by the admin. |
   | Admin wallet | The only power is changing the platform wallet. Keep it safe: whoever holds it can redirect future fees. |
   | Your own RPC provider | The public endpoints are rate-limited. The pages need one address per network. |
   | Address of the metadata service (Solana) | Wallets get a coin's picture through it. It is written into each coin at launch and can never be changed, so choose an address you will keep, ideally on your own domain, **before** any real coin is launched. See `metadata-service/README.md`. |

## 2. Deploying on an EVM network (Ethereum, Base, Arbitrum, BNB Chain and others)

You do this yourself from the deploy page, with your wallet. No key leaves your wallet.

The page deploys the same build on every network: the contracts of security review round 4, both options
(the earlier "release 1" file is gone). The Landing Pad factory creates its fair lane (the batch
market of review rounds 3 and 4) when it is deployed, and every coin priced in the factory's first asset can be
traded through it. It cannot be switched off afterwards. Deploying this build on a real network therefore puts
the lane live too. Cost on Base, measured on 6 Dec 2026: about 15 million
gas for the two factories, under one dollar; keep about 0.001 ETH in the wallet.

1. Open `admin.html` in MetaMask's browser and connect.
2. Switch MetaMask to the network. The wallet needs that network's coin for fees.
3. In section 3 enter the reserve currency's address (native USDC for each network is listed in
   `web/config.js`; confirm it against the issuer's own site), your platform wallet, and the owner
   wallet. Leave the swap router empty unless you want people to pay with ETH or BNB. Press the
   check button: the page reads the token and shows what it found before anything is deployed.
4. Confirm the transactions. The page shows the new launchpad's address and a short text to paste.
   Then press the classic-curve button on the same page: it deploys option 1's factory with the same reserve
   currency and platform wallet.
5. Send that text to be put in `web/deployments.js`, together with the RPC address for that network.
   The site then shows the network.
6. For the cross-network sale, deploy the bridge helper from section 6 of the same page (USDC launchpads only).
7. Publish the contracts' source on the network's explorer, so anyone can read what is deployed.

The detailed Arabic walk-through is in [DEPLOY-AR.md](DEPLOY-AR.md).

## 3. Deploying on Solana

The program is deployed by a job in this repository that you start by hand. It needs a wallet key,
so it uses a **new wallet made only for this**, which is emptied afterwards.

**Cost:** it depends on the network's rent rate on the day, which Solana is lowering in steps (SIMD-0437). The
programs are final, so their rent can never be taken back. The job reads the rate and works the amount out itself.

| Rent rate (lamports a byte) | Kept for good | Needed in the deployer wallet |
|---|---|---|
| 5,080 (mainnet on 6 Dec 2026) | 7.20 SOL | 9.49 SOL |
| 2,575 (step 3, announced as next) | 3.65 SOL | 4.86 SOL |
| 1,322 (step 4) | 1.87 SOL | 2.54 SOL |
| 696 (step 5) | 0.99 SOL | 1.39 SOL |

The earlier figure here (5.5 SOL, 3.6 kept) came from devnet, where step 3 is already on.

The job deploys both programs: Landing Pad (option 2) and the classic curve (option 1). Without the secret below it
makes a one-time wallet, publishes its address while it runs, and waits up to 2 hours for the SOL; what is left at
the end goes to your admin wallet. No private key is pasted anywhere. **That wallet lives only inside the run: SOL
that reaches it after the run has ended is lost.** So have the SOL in Phantom first, and send only while the run is
waiting. Do not withdraw to it from an exchange.

1. In Phantom, create a new wallet. Send it the amount in the table above. Use it for nothing else.
2. In Phantom: Settings, Manage Accounts, that wallet, **Show Private Key**. Copy it.
3. On GitHub, in this repository: Settings, Secrets and variables, Actions, **New repository secret**.
   Name: `SOLANA_MAINNET_DEPLOYER`. Value: the private key. Save.
   Optional second secret `SOLANA_MAINNET_RPC`: the address of your RPC provider.
4. Actions tab, **Deploy Solana program to MAINNET (real money)**, Run workflow. Fill in:
   - the confirmation sentence `deploy to mainnet`;
   - your admin wallet (your main Phantom wallet);
   - your platform wallet;
   - the stablecoin (USDC is filled in).
5. The job builds the program for a new address, runs its tests, deploys it, starts it with your
   settings, names your admin wallet, and removes the upgrade authority. If anything does not read
   back exactly as asked, it takes the program down and returns the SOL. The run's summary shows the
   program's address.
6. Set up the metadata service (`metadata-service/README.md`) with the program's address, and put its
   address in `web/solana/config.js` as `mainnet.metadataBase`. Do this before the page is switched on:
   a coin launched without it has no picture in wallets, for good.
7. Put the program's address in `web/solana/config.js` (`mainnet.programId`) and the RPC address in `mainnet.rpcUrl`.
8. Open the Solana page with your admin wallet. The **Launchpad admin** card offers **Accept the admin role**. Accept.
   Do the same on the classic-curve page (`solana-classic.html`): each program has its own admin role. Accept both
   before the deployer wallet is thrown away: until then the deployer key is the admin.
9. Send what is left in the deployer wallet back to yourself, and delete the secret
   `SOLANA_MAINNET_DEPLOYER` on GitHub. After step 8 that key has no power over anything.

What the job cannot protect against: a private key pasted into GitHub is visible to anyone who can
administer this repository. That is why the wallet must be new, hold only the deployment money, and
be emptied in step 9.

## 4. After going live

- Fees are paid out automatically as coins trade: the creator's 1% to the creator, the launchpad's 2% to
  the platform wallet. On EVM every trade does it in the contract. On Solana every trade made on the
  page carries the payouts. A fee waits in the coin's market only when its wallet could not receive it;
  then anyone can press Pay, and the money goes only to the creator and to the platform wallet.
- On EVM this adds about 33,000 gas to each trade (roughly 30%). That is negligible on Base, Arbitrum
  and BNB Chain, and noticeable on Ethereum itself.
- The admin card on the Solana page, and the owner functions of the EVM factory, change the platform wallet.
- Nothing else can be changed. There is no pause and no emergency withdrawal. If a fault is found in a
  deployed launchpad, the only remedy is to stop listing it on the site, tell holders to sell back at
  the floor, and deploy a corrected launchpad.
