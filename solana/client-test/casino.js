// Drives the classic-curve (casino) program on a local Solana node through the same client file the web page
// uses (web/solana/casino.js), and checks every result against the page's own curve arithmetic.
// Run by .github/workflows/solana.yml. Needs: a local node with the program loaded as an upgradeable program
// whose upgrade authority is the test's deployer wallet (see DEPLOYER below), and CASINO_PROGRAM_ID.
//   node solana/client-test/casino.js --deployer   prints that wallet's address, for starting the node
const assert = require("assert");
const web3 = require("@solana/web3.js");
const C = require("../../web/solana/casino.js");
const { Connection, Keypair, PublicKey, Transaction, LAMPORTS_PER_SOL } = web3;

// The wallet that "deployed" the program on the test node. Only it can start the program. A fixed test key.
const DEPLOYER = Keypair.fromSeed(Uint8Array.from({ length: 32 }, (_, i) => (i * 11 + 5) & 255));
if (process.argv.includes("--deployer")) { console.log(DEPLOYER.publicKey.toBase58()); process.exit(0); }
const programId = new PublicKey(process.env.CASINO_PROGRAM_ID);
const conn = new Connection(process.env.RPC_URL || "http://127.0.0.1:8899", "confirmed");
let steps = 0;
const step = (name) => { steps++; console.log("  ok  " + name); };

async function send(ixs, payer, extraSigners) {
  const tx = new Transaction().add(...ixs);
  tx.feePayer = payer.publicKey;
  const bh = await conn.getLatestBlockhash();
  tx.recentBlockhash = bh.blockhash;
  tx.sign(payer, ...(extraSigners || []));
  const sig = await conn.sendRawTransaction(tx.serialize());
  const res = await conn.confirmTransaction({ signature: sig, blockhash: bh.blockhash, lastValidBlockHeight: bh.lastValidBlockHeight }, "confirmed");
  if (res.value.err) throw new Error("transaction failed: " + JSON.stringify(res.value.err));
  return sig;
}
async function fails(promise, what) {
  try { await promise; } catch (e) { return String(e.message || e); }
  throw new Error("expected a failure: " + what);
}
async function fund(kp, sol) {
  const sig = await conn.requestAirdrop(kp.publicKey, sol * LAMPORTS_PER_SOL);
  const bh = await conn.getLatestBlockhash();
  await conn.confirmTransaction({ signature: sig, blockhash: bh.blockhash, lastValidBlockHeight: bh.lastValidBlockHeight }, "confirmed");
}
const lamports = async (key) => BigInt(await conn.getBalance(key, "confirmed"));
const curveOf = (c) => [c.virtualTokens, c.virtualSol, c.realTokens, c.realSol, c.complete].map(String);
const coinOf = (mint) => C.getCoin(conn, programId, mint);
/* The curve account must hold exactly its rent, the pool's SOL and the creator's part that waits. */
async function holdsWhatItOwes(c) {
  const info = await conn.getAccountInfo(c.curve), rent = BigInt(await conn.getMinimumBalanceForRentExemption(info.data.length));
  assert.equal(BigInt(info.lamports), rent + c.realSol + c.creatorFees + c.platformFees, "the curve account holds its rent, the pool and the two waiting parts of the fee, nothing else");
}

(async () => {
  for (let i = 0; ; i++) { try { await conn.getVersion(); break; } catch (e) { if (i > 60) throw new Error("the local Solana node did not start"); await new Promise((r) => setTimeout(r, 1000)); } }
  const admin = DEPLOYER, platform = Keypair.generate(), stranger = Keypair.generate(), creator = Keypair.generate(), alice = Keypair.generate(), bob = Keypair.generate(), heir = Keypair.generate();
  for (const [k, sol] of [[admin, 5], [platform, 1], [stranger, 2], [creator, 5], [alice, 50], [bob, 200], [heir, 1]]) await fund(k, sol);

  // 1. start the program, launch a coin
  assert.equal(await C.getConfig(conn, programId), null, "nothing before the program is started");
  await fails(send([C.initializeIx(programId, stranger.publicKey, stranger.publicKey)], stranger), "a stranger starting the program");
  await send([C.initializeIx(programId, admin.publicKey, platform.publicKey)], admin);
  await fails(send([C.initializeIx(programId, admin.publicKey, stranger.publicKey)], admin), "starting the program twice");
  let cfg = await C.getConfig(conn, programId);
  assert.deepEqual([cfg.admin.toBase58(), cfg.platformWallet.toBase58(), cfg.pendingAdmin], [admin.publicKey.toBase58(), platform.publicKey.toBase58(), null], "only the wallet that deployed the program starts it");
  assert.equal(cfg.coinCount, 0n);
  await fails(send(C.createIxs(programId, creator.publicKey, 0, "X", "XX", ""), creator), "a one-letter name");
  await send(C.createIxs(programId, creator.publicKey, 0, "Casino Cat", "CCAT", "https://meta.example/ccat.json"), creator);
  const mint = C.mintAddress(programId, 0);
  let c = await coinOf(mint);
  assert.deepEqual([c.name, c.symbol, c.uri, c.mintAuthority], ["Casino Cat", "CCAT", "https://meta.example/ccat.json", false], "the coin carries its name, and nobody can mint more");
  assert.deepEqual(curveOf(c), curveOf(C.newCurve()), "pump.fun's starting numbers");
  assert.equal(C.tokenAmount(await conn.getAccountInfo(C.ata(c.curve, mint))), C.TOTAL_SUPPLY, "the whole supply sits with the curve");
  assert.equal((await C.getBalances(conn, creator.publicKey, mint)).coin, 0n, "the creator gets no coins");
  assert.equal((await C.getCoins(conn, programId, 1n, 60)).length, 1, "the board lists the coin");
  await holdsWhatItOwes(c);
  step("start and launch: only the deployer starts the program; the coin has its name in its own mint, 1,000,000,000 supply with the curve, no mint right left");

  // 2. buy: 1 SOL, fee included
  const tokens = C.tokensForBudget(c, C.SOL);
  let q = C.quoteBuy(c, tokens);
  assert(q.total <= C.SOL && q.total > C.SOL - 1000n, "the budget is used to the last lamports");
  await fails(send(C.buyIxs(programId, alice.publicKey, mint, tokens, q.total - 1n), alice), "a buy past the buyer's limit");
  let pBefore = await lamports(platform.publicKey);
  await send(C.buyIxs(programId, alice.publicKey, mint, tokens, q.total), alice);
  let after = await coinOf(mint);
  assert.deepEqual(curveOf(after), curveOf(C.afterBuy(c, q)), "the curve moved as the page's arithmetic says");
  assert.equal(after.creatorFees, q.creatorFee, "0.30% waits for the creator");
  assert.equal(after.platformFees, q.platformFee, "0.50% waits for the platform wallet");
  assert.equal(await lamports(platform.publicKey), pBefore, "a trade pays no outside wallet");
  assert.equal((await C.getBalances(conn, alice.publicKey, mint)).coin, tokens);
  await holdsWhatItOwes(after);
  step("buy: the price, the 1.25% fee and its three parts match the arithmetic");

  // 3. sell half
  c = after;
  const half = tokens / 2n;
  q = C.quoteSell(c, half);
  await fails(send(C.sellIxs(programId, alice.publicKey, mint, half, q.net + 1n), alice), "a sale under the seller's limit");
  const aBefore = await lamports(alice.publicKey);
  await send(C.sellIxs(programId, alice.publicKey, mint, half, q.net), alice);
  after = await coinOf(mint);
  assert.deepEqual(curveOf(after), curveOf(C.afterSell(c, q)), "the curve moved back as the arithmetic says");
  assert.equal((await lamports(alice.publicKey)) - aBefore, q.net - 5000n, "the seller received the quoted amount, less the network fee");
  assert.equal(after.platformFees, c.platformFees + q.platformFee);
  assert.equal(after.creatorFees, c.creatorFees + q.creatorFee);
  await holdsWhatItOwes(after);
  step("sell: the seller receives the quoted SOL and the fee is split the same way");

  // 3b. the platform's part: collected to the wallet in the config only, and shown on the account
  await fails(send(C.collectPlatformIxs(programId, mint, alice.publicKey), alice), "collecting the platform's part to another wallet");
  await send(C.collectPlatformIxs(programId, mint, platform.publicKey), alice);
  assert.equal((await lamports(platform.publicKey)) - pBefore, after.platformFees);
  c = await coinOf(mint);
  assert.deepEqual([c.platformFees, c.platformFeesPaid], [0n, after.platformFees]);
  await holdsWhatItOwes(c);
  after = c;
  step("platform's part: waits on the coin, paid to the platform wallet only, and the amount collected is on the account");

  // 4. the creator's part: collected, shown, and the right handed on
  c = after;
  await fails(send(C.collectIxs(programId, mint, alice.publicKey), alice), "collecting to a wallet that does not hold the right");
  let wBefore = await lamports(creator.publicKey);
  await send(C.collectIxs(programId, mint, creator.publicKey), alice); // anyone may send it; the SOL goes to the creator
  after = await coinOf(mint);
  assert.equal((await lamports(creator.publicKey)) - wBefore, c.creatorFees);
  assert.deepEqual([after.creatorFees, after.creatorFeesPaid], [0n, c.creatorFees], "the account shows what was collected");
  await fails(send(C.moveFeeRightIxs(programId, mint, alice.publicKey, alice.publicKey), alice), "a stranger moving the right");
  await send(C.moveFeeRightIxs(programId, mint, creator.publicKey, heir.publicKey), creator);
  c = await coinOf(mint);
  assert.deepEqual([c.creator.toBase58(), c.feeWallet.toBase58()], [creator.publicKey.toBase58(), heir.publicKey.toBase58()], "the account shows who launched the coin and who receives its fees now");
  q = C.quoteBuy(c, 1000000n * C.UNIT);
  await send(C.buyIxs(programId, alice.publicKey, mint, q.tokens, q.total), alice);
  await fails(send(C.collectIxs(programId, mint, creator.publicKey), alice), "the creator collecting after handing the right on");
  wBefore = await lamports(heir.publicKey);
  await send(C.collectIxs(programId, mint, heir.publicKey), alice);
  assert.equal((await lamports(heir.publicKey)) - wBefore, q.creatorFee, "later fees go to the new holder of the right");
  after = await coinOf(mint);
  assert.equal(after.creatorFeesPaid, c.creatorFeesPaid + q.creatorFee);
  await holdsWhatItOwes(after);
  step("creator's part: collected to the holder of the right only, the amount collected is on the account, and the right can be handed on");

  // 5. the curve sells out and goes on as an open pool
  c = after;
  // a buy that asks for more than the curve has left gets what is left, so the completing buy cannot be
  // made to fail by somebody buying a unit just before it
  q = C.quoteBuy(c, c.realTokens);
  await fails(send(C.buyIxs(programId, bob.publicKey, mint, q.tokens + 5n, q.total - 1n), bob), "a completing buy past the buyer's limit");
  await send(C.buyIxs(programId, bob.publicKey, mint, q.tokens + 5n, q.total), bob);
  assert.equal((await C.getBalances(conn, bob.publicKey, mint)).coin, q.tokens, "the buyer got what the curve had left");
  after = await coinOf(mint);
  assert.deepEqual(curveOf(after), curveOf(C.afterBuy(c, q)));
  assert.equal(after.complete, true, "the curve is complete");
  assert.equal(after.realTokens, C.TOTAL_SUPPLY - C.CURVE_SUPPLY, "206,900,000 coins go on in the pool");
  assert(after.realSol > 85n * C.SOL && after.realSol < 87n * C.SOL, "about 85 SOL paid in");
  assert.equal(C.curvePct(after), 100);
  await holdsWhatItOwes(after);
  await fails(send(C.buyIxs(programId, bob.publicKey, mint, after.realTokens + 1n, 500n * C.SOL), bob), "more coins than the pool holds");
  c = after;
  q = C.quoteBuy(c, 1000000n * C.UNIT);
  await send(C.buyIxs(programId, bob.publicKey, mint, q.tokens, q.total), bob);
  after = await coinOf(mint);
  assert.deepEqual(curveOf(after), curveOf(C.afterBuy(c, q)), "the pool sells");
  c = after;
  const held = (await C.getBalances(conn, bob.publicKey, mint)).coin;
  q = C.quoteSell(c, held);
  await send(C.sellIxs(programId, bob.publicKey, mint, held, q.net), bob);
  after = await coinOf(mint);
  assert.deepEqual(curveOf(after), curveOf(C.afterSell(c, q)), "and buys back");
  await holdsWhatItOwes(after);
  step("completion: at about 85 SOL the curve becomes an open pool in the same program and keeps trading both ways");

  // 6. a second coin, and the admin's one power
  cfg = await C.getConfig(conn, programId);
  assert.equal(cfg.coinCount, 1n);
  await send(C.createIxs(programId, alice.publicKey, 1, "Second Coin", "TWO", ""), alice);
  const coins = await C.getCoins(conn, programId, 2n, 60);
  assert.deepEqual(coins.map((x) => x.symbol), ["TWO", "CCAT"], "newest first");
  await fails(send([C.setPlatformWalletIx(programId, alice.publicKey, alice.publicKey)], alice), "a stranger changing the platform wallet");
  await send([C.setPlatformWalletIx(programId, admin.publicKey, heir.publicKey)], admin);
  assert.equal((await C.getConfig(conn, programId)).platformWallet.toBase58(), heir.publicKey.toBase58());
  step("a second coin has its own curve; only the admin changes the platform wallet");

  // 7. no platform wallet the admin can name stops trading: an address nothing may write to, and an empty wallet
  for (const bad of [web3.SYSVAR_CLOCK_PUBKEY, web3.SystemProgram.programId, Keypair.generate().publicKey]) {
    await send([C.setPlatformWalletIx(programId, admin.publicKey, bad)], admin);
    c = await coinOf(mint);
    q = C.quoteBuy(c, 1000n * C.UNIT);
    await send(C.buyIxs(programId, alice.publicKey, mint, q.tokens, q.total), alice);
    c = await coinOf(mint);
    await send(C.sellIxs(programId, alice.publicKey, mint, 1000n * C.UNIT, 0n), alice);
    await holdsWhatItOwes(await coinOf(mint));
  }
  step("trading goes on whatever the platform wallet is: a trade pays no outside wallet");

  // 8. the admin role is handed on in two steps
  await fails(send([C.proposeAdminIx(programId, alice.publicKey, alice.publicKey)], alice), "a stranger naming the next admin");
  await fails(send([C.acceptAdminIx(programId, alice.publicKey)], alice), "accepting a role nobody offered");
  await send([C.proposeAdminIx(programId, admin.publicKey, heir.publicKey)], admin);
  assert.equal((await C.getConfig(conn, programId)).pendingAdmin.toBase58(), heir.publicKey.toBase58());
  await fails(send([C.acceptAdminIx(programId, alice.publicKey)], alice), "a wallet that was not named accepting");
  await send([C.acceptAdminIx(programId, heir.publicKey)], heir);
  cfg = await C.getConfig(conn, programId);
  assert.deepEqual([cfg.admin.toBase58(), cfg.pendingAdmin], [heir.publicKey.toBase58(), null]);
  await fails(send([C.setPlatformWalletIx(programId, admin.publicKey, admin.publicKey)], admin), "the old admin using the role");
  await send([C.setPlatformWalletIx(programId, heir.publicKey, platform.publicKey)], heir);
  step("admin role: named by the admin, taken by the named wallet; the old admin keeps nothing");

  console.log("\nAll " + steps + " checks passed against the classic-curve program " + programId.toBase58());
})().catch((e) => { console.error(e); process.exit(1); });
