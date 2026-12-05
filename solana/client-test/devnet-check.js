// A short check of a fresh deployment on Solana devnet (a real public network; test money only), sent through
// the same client files the web pages use. Paid by the public devnet deployer (scripts/devnet-deployer.js).
//
//   Landing Pad program (PROGRAM_ID, HOOK_PROGRAM_ID): launch a coin, one protected buy that sells out the
//     sale and reaches the curve, then RE-INJECT: buy coins with the money set aside. Checked from the chain:
//     the coins arrive, no stablecoin moves, the set-aside money goes down by the quoted price and fee.
//     Then the wallet sells everything and gets the rest of its set-aside money back.
//   Classic-curve program (CASINO_PROGRAM_ID): start it if nobody has, launch a coin, buy, sell, collect the
//     creator's part. Every number is compared with the page's own arithmetic.
//
// Either part is skipped when its program id is not given. Optional: RPC_URL, OUT (a JSON summary).
const assert = require("assert");
const fs = require("fs");
const crypto = require("crypto");
const web3 = require("@solana/web3.js");
const J = require("../../web/solana/jisr-solana.js");
const C = require("../../web/solana/casino.js");
const { Connection, Keypair, PublicKey, Transaction, SystemProgram, LAMPORTS_PER_SOL } = web3;

const RPC = process.env.RPC_URL || "https://api.devnet.solana.com";
const GAP_MS = +(process.env.GAP_MS || 250);
let nextAt = 0;
async function throttledFetch(url, opts) {
  for (let i = 0; ; i++) {
    const now = Date.now(), at = Math.max(now, nextAt); nextAt = at + GAP_MS;
    if (at > now) await new Promise((r) => setTimeout(r, at - now));
    const res = await fetch(url, opts);
    if (res.status !== 429 || i >= 40) return res;
    nextAt = Date.now() + Math.min(15000, 1500 * (i + 1));
  }
}
const conn = new Connection(RPC, { commitment: "confirmed", disableRetryOnRateLimit: true, fetch: throttledFetch });
const deployer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(process.env.DEPLOYER_KEY, "utf8"))));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = { network: "devnet", steps: [] };
const step = (name, extra) => { out.steps.push(Object.assign({ step: name }, extra || {})); console.log("  ok  " + name); };

async function retry(fn) {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) {
      const msg = String(e.message || e);
      if (i < 6 && !e.onchain && /429|Too Many|timed out|fetch failed|ECONNRESET|blockhash not found|block height exceeded|503|502/i.test(msg)) { await sleep(1500 * (i + 1)); continue; }
      throw e;
    }
  }
}
/* Sign, send and wait by polling (the public websocket endpoint refuses shared machines). Throws on a program error. */
async function send(ixs, payer, extra) {
  return retry(async () => {
    const tx = new Transaction().add(...ixs);
    tx.feePayer = payer.publicKey;
    tx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash;
    tx.sign(payer, ...(extra || []));
    const s = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: true });
    for (let k = 0; k < 60; k++) {
      await sleep(2000);
      const st = (await conn.getSignatureStatuses([s])).value[0];
      if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) {
        if (st.err) { const e = new Error("program error " + JSON.stringify(st.err) + " in " + s); e.onchain = true; throw e; }
        return s;
      }
    }
    throw new Error("timed out waiting for confirmation");
  });
}
async function fails(promise, what) {
  try { await promise; } catch (e) { if (e.onchain) return; throw e; }
  throw new Error("expected the network to refuse: " + what);
}
/* A test wallet made from a public phrase (the same on every run), topped up with SOL for fees from the deployer. */
async function wallet(name, sol) {
  const kp = Keypair.fromSeed(crypto.createHash("sha256").update("landing pad devnet check wallet " + name).digest());
  const has = await retry(() => conn.getBalance(kp.publicKey));
  if (has < sol * LAMPORTS_PER_SOL) await send([SystemProgram.transfer({ fromPubkey: deployer.publicKey, toPubkey: kp.publicKey, lamports: Math.ceil(sol * LAMPORTS_PER_SOL - has) })], deployer);
  return kp;
}

async function landingPad() {
  const programId = new PublicKey(process.env.PROGRAM_ID), stableMint = J.TEST_DOLLAR.mintKey().publicKey, U = 1000000n, M = 1000000n * J.COIN;
  J.setCurveVersion(3); J.setFees(125); J.setHookProgram(process.env.HOOK_PROGRAM_ID || null); J.setStamps(true);
  console.log("Landing Pad program " + programId.toBase58());
  if (!(await retry(() => conn.getAccountInfo(stableMint)))) await send(J.createTestDollarIxs(deployer.publicKey, await conn.getMinimumBalanceForRentExemption(82)), deployer, [J.TEST_DOLLAR.mintKey()]);
  let cfg = await retry(() => J.getConfig(conn, programId));
  if (!cfg) { await send([J.initializeIx(programId, deployer.publicKey, stableMint, deployer.publicKey)], deployer); cfg = await J.getConfig(conn, programId); }
  const f = J.feesFromConfig(cfg); if (f) J.setFeeParts(f.creator, f.platform, f.reserve);
  const made = J.createCoinIxs(programId, deployer.publicKey, stableMint, cfg.coinCount, "Re-inject Check", "RINJ", J.packMeta({ description: "Devnet check of re-inject. Test money only." }), J.metadataUri("https://landingpad.fun/meta", J.marketAddress(programId, J.coinMintAddress(programId, cfg.coinCount))));
  await send(made.ixs, deployer);
  const coin = made.coinMint, market = () => retry(() => J.getMarket(conn, programId, coin));
  const bal = (kp) => retry(() => J.getBalances(conn, kp.publicKey, stableMint, coin));
  const prot = (kp) => retry(() => J.getProtectionAccount(conn, programId, coin, kp.publicKey));
  out.landingPad = { program: programId.toBase58(), coin: coin.toBase58(), market: made.market.toBase58() };
  step("coin launched", { coin: coin.toBase58() });

  // one wallet buys the whole sale and a little of the curve in a single protected buy (30% set aside)
  const a = await wallet("reinject " + coin.toBase58().slice(0, 8), 0.05);
  await send(J.testDollarFaucetIxs(a.publicKey, a.publicKey, 400000n * U), a, [J.TEST_DOLLAR.faucetKey()]);
  let m = await market();
  const first = J.SALE_SUPPLY + M, q1 = J.quoteBuyProtected(m, first, 3000);
  assert(q1.kept > 0n, "the buy reaches the curve, so part of it is set aside");
  await send(J.buyProtectedIxs(programId, a.publicKey, stableMint, coin, first, 3000, q1.total), a);
  let p = await prot(a);
  assert.equal(p.amount, q1.kept, "the set-aside money is recorded in the buyer's name");
  m = await market();
  assert.equal(m.protectedTotal, q1.kept);
  step("protected buy: the sale is sold out and money is set aside", { setAside: String(q1.kept) });

  // re-inject: 20M coins bought with the set-aside money
  const coins = 20n * M, rq = J.quoteBuy(m, coins), was = await bal(a);
  assert(rq.total <= p.amount, "the set-aside money covers the re-inject");
  const vault = () => retry(async () => J.tokenAmount(await conn.getAccountInfo(J.ata(made.market, stableMint))));
  const vaultWas = await vault();
  await fails(send(J.reinjectIxs(programId, a.publicKey, coin, coins, rq.total - 1n), a), "a re-inject past the buyer's limit");
  await sleep(5000); // past the hold window of the protected buy is not needed for a buy; this only spaces the requests
  const sig = await send(J.reinjectIxs(programId, a.publicKey, coin, coins, rq.total), a);
  const now = await bal(a), p2 = await prot(a), m2 = await market();
  assert.equal(now.coin - was.coin, coins, "the re-injected coins arrive");
  assert.equal(now.stable, was.stable, "a re-inject takes nothing from the wallet");
  assert.equal(await vault(), vaultWas, "no stablecoin enters or leaves the vault");
  assert.equal(p.amount - p2.amount, rq.total, "the set-aside money paid the price and the fee");
  assert.equal(p2.reinjected, coins, "the account counts the coins bought by re-inject");
  assert.equal(m.protectedTotal - m2.protectedTotal, rq.total);
  assert.equal(m2.curveOut - m.curveOut, coins, "recorded like any other buy");
  assert.equal(m2.creatorFees - m.creatorFees, rq.creatorFee, "with the normal fee");
  out.landingPad.reinject = { tx: sig, coins: String(coins), paidFromSetAside: String(rq.total), setAsideBefore: String(p.amount), setAsideAfter: String(p2.amount) };
  step("re-inject: coins bought with the set-aside money, no stablecoin moved", { tx: sig });

  // more than 2.5% of supply cannot be re-injected by one wallet on a coin
  const over = J.MAX_WALLET - coins + 1n;
  if (J.quoteBuy(m2, over).total <= p2.amount) { await fails(send(J.reinjectIxs(programId, a.publicKey, coin, over, p2.amount), a), "re-inject past 2.5% of supply"); step("re-inject stops at 2.5% of supply for one wallet"); }

  // the wallet leaves: everything sold, the rest of the set-aside money comes back
  await sleep(6000); // a wallet can sell about 4 seconds after its last buy
  const held = (await bal(a)).coin, m3 = await market(), sq = J.quoteSell(m3, held), cash = (await bal(a)).stable, left = (await prot(a)).amount;
  await send(J.sellProtectedIxs(programId, a.publicKey, stableMint, coin, held, sq.net + left), a);
  assert.equal((await bal(a)).stable - cash, sq.net + left, "the sale pays the market's price plus all the money still set aside");
  const end = await market();
  assert.equal(end.protectedTotal, 0n);
  assert.equal(end.floorOut + end.curveOut, 0n, "every coin is back in the market");
  step("exit: every coin sold, the remaining set-aside money returned");
}

async function casino() {
  const programId = new PublicKey(process.env.CASINO_PROGRAM_ID);
  console.log("Classic-curve program " + programId.toBase58());
  let cfg = await retry(() => C.getConfig(conn, programId));
  // the program is started by its deployment, before it is made final; nobody else can start it
  assert(cfg, "the classic-curve program was not started by its deployment");
  const index = cfg.coinCount, mint = C.mintAddress(programId, index), coinOf = () => retry(() => C.getCoin(conn, programId, mint));
  const curveOf = (c) => [c.virtualTokens, c.virtualSol, c.realTokens, c.realSol, c.complete].map(String);
  await send(C.createIxs(programId, deployer.publicKey, index, "Classic Check", "CLSC", ""), deployer);
  let c = await coinOf();
  assert.deepEqual([c.name, c.symbol, c.mintAuthority], ["Classic Check", "CLSC", false]);
  assert.deepEqual(curveOf(c), curveOf(C.newCurve()), "pump.fun's starting numbers");
  out.casino = { program: programId.toBase58(), coin: mint.toBase58(), curve: c.curve.toBase58() };
  step("classic coin launched", { coin: mint.toBase58() });

  const a = await wallet("classic", 0.2);
  const tokens = C.tokensForBudget(c, C.SOL / 10n), q = C.quoteBuy(c, tokens);
  const buy = await send(C.buyIxs(programId, a.publicKey, mint, tokens, q.total), a);
  let after = await coinOf();
  assert.deepEqual(curveOf(after), curveOf(C.afterBuy(c, q)), "the curve moved as the page's arithmetic says");
  assert.equal(after.creatorFees, q.creatorFee);
  assert.equal(after.platformFees, q.platformFee, "the platform's part waits on the coin");
  assert.equal((await retry(() => C.getBalances(conn, a.publicKey, mint))).coin, tokens);
  step("classic buy of 0.1 SOL matches the arithmetic", { tx: buy, coins: String(tokens) });

  c = after;
  const half = tokens / 2n, sq = C.quoteSell(c, half), solWas = BigInt(await retry(() => conn.getBalance(a.publicKey)));
  const sell = await send(C.sellIxs(programId, a.publicKey, mint, half, sq.net), a);
  after = await coinOf();
  assert.deepEqual(curveOf(after), curveOf(C.afterSell(c, sq)));
  assert.equal(BigInt(await retry(() => conn.getBalance(a.publicKey))) - solWas, sq.net - 5000n, "the seller received the quoted SOL, less the network fee");
  step("classic sale matches the arithmetic", { tx: sell });

  const due = after.creatorFees, wWas = BigInt(await retry(() => conn.getBalance(deployer.publicKey)));
  await send(C.collectIxs(programId, mint, deployer.publicKey), a);
  after = await coinOf();
  assert.equal(BigInt(await retry(() => conn.getBalance(deployer.publicKey))) - wWas, due);
  assert.deepEqual([after.creatorFees, after.creatorFeesPaid], [0n, due], "the account shows what was collected");
  const info = await retry(() => conn.getAccountInfo(after.curve)), rent = BigInt(await conn.getMinimumBalanceForRentExemption(info.data.length));
  void info;
  const pDue = after.platformFees, pWas = BigInt(await retry(() => conn.getBalance(cfg.platformWallet)));
  await send(C.collectPlatformIxs(programId, mint, cfg.platformWallet), a);
  after = await coinOf();
  assert.equal(BigInt(await retry(() => conn.getBalance(cfg.platformWallet))) - pWas, pDue);
  assert.deepEqual([after.platformFees, after.platformFeesPaid], [0n, pDue]);
  const info2 = await retry(() => conn.getAccountInfo(after.curve));
  assert.equal(BigInt(info2.lamports), rent + after.realSol + after.creatorFees + after.platformFees, "the curve account holds exactly what it owes");
  step("creator's and platform's parts collected and shown on the account", { creator: String(due), platform: String(pDue) });
  // a second start is refused: the program is final, so no wallet can be its deployer any more
  await fails(send([C.initializeIx(programId, a.publicKey, a.publicKey)], a), "starting the program again");
  step("the program cannot be started again");
}

(async () => {
  console.log("devnet check, paid by " + deployer.publicKey.toBase58() + " (" + (await conn.getBalance(deployer.publicKey)) / LAMPORTS_PER_SOL + " SOL)");
  let failed = null;
  for (const [id, run] of [[process.env.PROGRAM_ID, landingPad], [process.env.CASINO_PROGRAM_ID, casino]]) {
    if (!id) continue;
    try { await run(); } catch (e) { failed = failed || e; console.error("FAILED: " + (e.message || e)); out.failed = (out.failed || []).concat(String(e.message || e)); }
  }
  if (process.env.OUT) fs.writeFileSync(process.env.OUT, JSON.stringify(out, null, 1));
  if (failed) process.exit(1);
  console.log("\nAll " + out.steps.length + " devnet checks passed.");
})().catch((e) => { console.error(e); process.exit(1); });
