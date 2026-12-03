// Attack bots on Solana devnet, against one fresh coin of the deployed program. Test money only.
// Every attack runs with perfect ordering (the attacker's transactions land exactly where it wants),
// which is the worst case. After each attack the market is checked from the chain.
//   A. launch bundle: one source funds 12 new wallets that all buy at once right after launch
//   B. sandwich: buy just before a victim's curve buy and sell right after, at five victim sizes
//   C. wallet limit on Solana: buy 25M, move them to a second token account of the same key, buy again
//   D. rounding: 20 tiny buy-then-sell round trips on the curve
// Plus a curve phase: the 40 load-test wallets fill the sale and then trade mostly on the curve.
// Result: attacker profit or loss for each attack, invariant violations (must be 0), and the coin's
// address for the first-100-wallets report.
// Needs PROGRAM_ID, DEPLOYER_KEY. Optional RPC_URL, ROUNDS (curve phase, default 12).
const assert = require("assert");
const fs = require("fs");
const crypto = require("crypto");
const web3 = require("@solana/web3.js");
const J = require("../../web/solana/jisr-solana.js");
J.setCurveVersion(3);
J.setFees(Number(process.env.FEE_BPS || 125)); // 500 for deployments made before 3 December 2026
J.setHookProgram(process.env.HOOK_PROGRAM_ID || null);
J.setStamps(process.env.STAMPS === "1");
const { Connection, Keypair, PublicKey, Transaction, SystemProgram, TransactionInstruction, LAMPORTS_PER_SOL } = web3;

const RPC = process.env.RPC_URL || "https://api.devnet.solana.com";
const GAP_MS = +(process.env.GAP_MS || 250);
let nextSlot = 0;
async function throttledFetch(url, opts) {
  for (let i = 0; ; i++) {
    const now = Date.now(), at = Math.max(now, nextSlot); nextSlot = at + GAP_MS;
    if (at > now) await new Promise((r) => setTimeout(r, at - now));
    const res = await fetch(url, opts);
    if (res.status !== 429 || i >= 40) return res;
    nextSlot = Date.now() + Math.min(15000, 1500 * (i + 1));
  }
}
const conn = new Connection(RPC, { commitment: "confirmed", disableRetryOnRateLimit: true, fetch: throttledFetch });
const programId = new PublicKey(process.env.PROGRAM_ID);
const deployer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(process.env.DEPLOYER_KEY, "utf8"))));
const ROUNDS = +(process.env.ROUNDS || 12), CONC = 4;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stableMint = J.TEST_DOLLAR.mintKey().publicKey;
const U = 1000000n, MC = 1000000n * J.COIN;
const key = (name) => Keypair.fromSeed(crypto.createHash("sha256").update("landing pad devnet " + name).digest());
const res = { attacks: {}, violations: [], sent: 0, ok: 0, failed: 0, failReasons: {}, curveTrades: 0 };
let seed = 7n;
const rnd = () => { seed = (seed * 6364136223846793005n + 1442695040888963407n) & ((1n << 64n) - 1n); return Number(seed >> 11n) / 2 ** 53; };

let bhCache = null, bhAt = 0;
async function blockhash() { if (!bhCache || Date.now() - bhAt > 15000) { bhCache = await conn.getLatestBlockhash(); bhAt = Date.now(); } return bhCache; }
async function send(ixs, payer, extra) {
  res.sent++;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const tx = new Transaction().add(...ixs); tx.feePayer = payer.publicKey;
      tx.recentBlockhash = (await blockhash()).blockhash; tx.sign(payer, ...(extra || []));
      const s = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: true });
      for (let k = 0; k < 60; k++) {
        await sleep(2000);
        const st = (await conn.getSignatureStatuses([s])).value[0];
        if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) {
          if (st.err) { res.failed++; const r = JSON.stringify(st.err).slice(0, 80); res.failReasons[r] = (res.failReasons[r] || 0) + 1; return null; }
          res.ok++; return s;
        }
      }
      bhCache = null; // expired: try again with a fresh blockhash
    } catch (e) { if (attempt === 3) { res.failed++; const r = "client: " + String(e.message).slice(0, 60); res.failReasons[r] = (res.failReasons[r] || 0) + 1; return null; } await sleep(2000); }
  }
  res.failed++; return null;
}
async function pool(tasks, n) { let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < tasks.length) { const k = i++; await tasks[k](); } })); }
const market = (coin) => J.getMarket(conn, programId, coin);
const stableOf = async (w) => (await J.getBalances(conn, w.publicKey, stableMint)).stable;
const coinsOf = async (w, coin) => (await J.getBalances(conn, w.publicKey, stableMint, coin)).coin;

async function check(coin, label, prev) {
  const m = await market(coin);
  const vault = J.tokenAmount(await conn.getAccountInfo(J.ata(m.address, stableMint)));
  const owed = m.floorReserve + m.premiumReserve + m.creatorFees + m.platformFees + (m.protectedTotal || 0n);
  const out = m.floorOut + m.curveOut, liability = (out * m.floorPrice + J.PRICE_SCALE - 1n) / J.PRICE_SCALE;
  if (vault < owed) res.violations.push(`${label}: vault ${vault} < owed ${owed}`);
  if (m.floorReserve < liability) res.violations.push(`${label}: floor reserve ${m.floorReserve} < liability ${liability}`);
  if (prev && m.floorPrice < prev.floorPrice) res.violations.push(`${label}: floor price fell`);
  return m;
}
async function fundSol(ws, sol) {
  const infos = await conn.getMultipleAccountsInfo(ws.map((w) => w.publicKey));
  const needy = ws.filter((w, i) => !infos[i] || infos[i].lamports < sol * 0.7 * LAMPORTS_PER_SOL);
  for (let i = 0; i < needy.length; i += 8)
    assert(await send(needy.slice(i, i + 8).map((w) => SystemProgram.transfer({ fromPubkey: deployer.publicKey, toPubkey: w.publicKey, lamports: Math.round(sol * LAMPORTS_PER_SOL) })), deployer), "funding");
}
const dollars = (w, n) => send(J.testDollarFaucetIxs(w.publicKey, w.publicKey, n * U), w, [J.TEST_DOLLAR.faucetKey()]);
async function buy(w, coin, c, bps) {
  const m = await market(coin);
  if (m.curveOut > 0n || c > J.SALE_SUPPLY - m.floorOut) res.curveTrades++;
  if (bps) { const q = J.quoteBuyProtected(m, c, bps); if (q.kept > 0n) return send(J.buyProtectedIxs(programId, w.publicKey, stableMint, coin, c, bps, q.total * 105n / 100n), w); }
  return send(J.buyIxs(programId, w.publicKey, stableMint, coin, c, J.quoteBuy(m, c).total * 105n / 100n), w);
}
async function sellAll(w, coin, protectedSell) {
  const h = await coinsOf(w, coin); if (h === 0n) return true;
  if (process.env.STAMPS === "1") await sleep(4500); // past the 10-slot hold after the wallet's last buy (R-20)
  // the protected sell needs the wallet's protection account; a wallet that never bought with protection has none
  if (protectedSell && !(await conn.getAccountInfo(J.protectionAddress(programId, J.marketAddress(programId, coin), w.publicKey)))) protectedSell = false;
  const m = await market(coin); if (m.curveOut > 0n) res.curveTrades++;
  const ix = protectedSell ? J.sellProtectedIxs(programId, w.publicKey, stableMint, coin, h, 0n) : J.sellIxs(programId, w.publicKey, stableMint, coin, h, 0n);
  return !!(await send(ix, w));
}

(async () => {
  const t0 = Date.now();
  const startSol = await conn.getBalance(deployer.publicKey);
  console.log(`attack test: program ${programId.toBase58()}, deployer holds ${startSol / LAMPORTS_PER_SOL} SOL`);
  let cfg = await J.getConfig(conn, programId);
  if (!cfg) { // a fresh deployment: one-time setup with the test dollar, the deployer as admin and platform wallet
    if (!(await conn.getAccountInfo(stableMint))) await send(J.createTestDollarIxs(deployer.publicKey, await conn.getMinimumBalanceForRentExemption(82)), deployer, [J.TEST_DOLLAR.mintKey()]);
    assert(await send([J.initializeIx(programId, deployer.publicKey, stableMint, deployer.publicKey)], deployer), "initialize");
    cfg = await J.getConfig(conn, programId);
  }
  const made = J.createCoinIxs(programId, deployer.publicKey, stableMint, cfg.coinCount, "Attack Test", "ATCK", J.packMeta({ description: "Devnet attack test coin. Test money only." }), J.metadataUri("https://meta.example/", J.marketAddress(programId, J.coinMintAddress(programId, cfg.coinCount))));
  const bundler = key("bundler"), bundle = Array.from({ length: 12 }, (_, i) => key("bundle " + Date.now() + " " + i));
  const crowd = Array.from({ length: 40 }, (_, i) => Keypair.fromSeed(crypto.createHash("sha256").update("landing pad devnet load wallet " + i).digest()));
  const sand = key("sandwich bot"), victim = key("sandwich victim"), limitBot = key("limit bot"), dustBot = key("dust bot");
  // prepare everyone before the launch, so the bundle can buy in the first seconds
  await fundSol([bundler], 0.2);
  for (let i = 0; i < bundle.length; i += 8)
    assert(await send(bundle.slice(i, i + 8).map((w) => SystemProgram.transfer({ fromPubkey: bundler.publicKey, toPubkey: w.publicKey, lamports: 0.012 * LAMPORTS_PER_SOL })), bundler), "bundle funding");
  await fundSol([sand, victim, limitBot, dustBot], 0.05);
  await fundSol(crowd, 0.03);
  await pool(bundle.concat(crowd, [limitBot, dustBot]).map((w) => () => dollars(w, 1000000n)), CONC);
  for (const w of [sand, victim]) for (let k = 0; k < 4; k++) await dollars(w, 5000000n); // $20M each: the curve's top is expensive
  console.log("  wallets ready");

  // A. launch bundle
  assert(await send(made.ixs, deployer), "coin created");
  const coin = made.coinMint;
  console.log(`  coin ${coin.toBase58()}`);
  let prev = await check(coin, "launch", null);
  await Promise.all(bundle.map((w) => buy(w, coin, 5n * MC, 0)));
  prev = await check(coin, "after bundle", prev);
  res.attacks.A_launch_bundle = { wallets: bundle.length, funded_by: bundler.publicKey.toBase58(), coins_bought_each: "5M", note: "detection is in the first-100-wallets report" };

  // curve phase: the crowd fills the sale, then trades mostly on the curve
  await pool(crowd.map((w) => async () => { const m = await market(coin); const left = J.SALE_SUPPLY - m.floorOut; if (left > 0n) await buy(w, coin, left < 20n * MC ? left : 20n * MC, 0); }), CONC);
  prev = await check(coin, "sale filled", prev);
  const prot = new Set();
  for (let r = 0; r < ROUNDS; r++) {
    await pool(crowd.map((w) => async () => {
      const h = await coinsOf(w, coin);
      if (r < ROUNDS / 2 || rnd() < 0.7 || h === 0n) { /* first half: buying only, so the curve fills; then mixed */ const bps = [3000, 5000, 7000][Math.floor(rnd() * 3)]; const c = BigInt(Math.floor((0.2 + rnd() * 3) * 1e6)) * J.COIN; if (await buy(w, coin, c, bps)) prot.add(w.publicKey.toBase58()); }
      else { const c = h * BigInt(1 + Math.floor(rnd() * 60)) / 100n; if (c > 0n) { res.curveTrades++; await send(prot.has(w.publicKey.toBase58()) ? J.sellProtectedIxs(programId, w.publicKey, stableMint, coin, c, 0n) : J.sellIxs(programId, w.publicKey, stableMint, coin, c, 0n), w); } }
    }), CONC);
    prev = await check(coin, "curve round " + (r + 1), prev);
    console.log(`  curve round ${r + 1}: curve out ${prev.curveOut / J.COIN}, floor x${Number(prev.floorPrice * 1000n / prev.salePrice) / 1000}`);
    if (r === Math.floor(ROUNDS / 2) - 1) {
  // B. sandwich at five victim sizes (in coins on the curve)
    const sandwiches = [];
    for (const vc of [1n, 3n, 6n, 10n, 15n]) {
      const before = await stableOf(sand);
      const ok1 = await buy(sand, coin, vc * MC, 3000);                 // front-run
      const vok = !!(await buy(victim, coin, vc * MC, 0));               // victim, 5% slippage allowed
      await sellAll(sand, coin, true);                                   // back-run, set-aside money returned
      const after = await stableOf(sand);
      sandwiches.push({ victim_coins_millions: Number(vc), attacker_front_run_landed: !!ok1, victim_buy_landed: vok, attacker_result_usd: Number(after - before) / 1e6 });
      await sellAll(victim, coin, false);
      prev = await check(coin, "sandwich " + vc, prev);
    }
    res.attacks.B_sandwich = sandwiches;
  
      }
  }

  // C. wallet limit on Solana: 25M to the main account, move them to a second account of the same key, buy again
  {
    const m = await market(coin);
    const tp = J.coinTokenProgram(), size = J.hookProgram() ? 171 : 165; // Token-2022 accounts of a hooked mint carry one small extension
    const second = Keypair.generate(), rent = await conn.getMinimumBalanceForRentExemption(size);
    const first = await buy(limitBot, coin, J.MAX_WALLET, 0);
    const init3 = new TransactionInstruction({ programId: tp, keys: [{ pubkey: second.publicKey, isSigner: false, isWritable: true }, { pubkey: coin, isSigner: false, isWritable: false }],
      data: Buffer.concat([Buffer.from([18]), limitBot.publicKey.toBuffer()]) });
    // TransferChecked (12), with the accounts the transfer check needs when the coin has one
    const checked = (from, to, amount) => { const d = Buffer.alloc(10); d[0] = 12; d.writeBigUInt64LE(amount, 1); d[9] = 6;
      const keys = [{ pubkey: from, isSigner: false, isWritable: true }, { pubkey: coin, isSigner: false, isWritable: false }, { pubkey: to, isSigner: false, isWritable: true }, { pubkey: limitBot.publicKey, isSigner: true, isWritable: false }];
      if (J.hookProgram()) keys.push({ pubkey: J.coinAta(J.marketAddress(programId, coin), coin), isSigner: false, isWritable: false }, { pubkey: J.marketAddress(programId, coin), isSigner: false, isWritable: false }, { pubkey: J.hookProgram(), isSigner: false, isWritable: false }, { pubkey: J.extraMetasAddress(coin), isSigner: false, isWritable: false });
      return new TransactionInstruction({ programId: tp, keys, data: d }); };
    const move = checked(J.coinAta(limitBot.publicKey, coin), second.publicKey, J.MAX_WALLET);
    const moved = await send([SystemProgram.createAccount({ fromPubkey: limitBot.publicKey, newAccountPubkey: second.publicKey, lamports: rent, space: size, programId: tp }), init3, move], limitBot, [second]);
    const again = await buy(limitBot, coin, J.MAX_WALLET, 0);
    res.attacks.C_wallet_limit_solana = { first_buy_25M: !!first, moved_to_second_account: !!moved, second_buy_25M: !!again, one_key_holds_above_limit: !!(first && moved && again),
      note: J.hookProgram() ? "Token-2022 transfer check active: moving coins to a second account must be refused" : "known finding R-19; on EVM the coin checks every transfer" };
    // put the coins back and sell, so the exit check covers them
    const back = Buffer.alloc(9); back[0] = 3; back.writeBigUInt64LE(J.MAX_WALLET, 1);
    if (moved) await send([checked(second.publicKey, J.coinAta(limitBot.publicKey, coin), J.MAX_WALLET)], limitBot);
    void m;
    prev = await check(coin, "wallet limit attack", prev);
  }

  // D. rounding round trips
  {
    const before = await stableOf(dustBot); let trips = 0;
    for (let i = 0; i < 20; i++) { if (await buy(dustBot, coin, 1000n * J.COIN + BigInt(i), 0)) { if (await sellAll(dustBot, coin, false)) trips++; } }
    res.attacks.D_rounding_round_trips = { trips, attacker_result_usd: Number((await stableOf(dustBot)) - before) / 1e6 };
    prev = await check(coin, "rounding attack", prev);
  }

  // E. same-slot round trip (R-20): buy and sell, or buy and move to a second wallet, inside one transaction, so
  // both legs land in the same slot. The rule must refuse both; the same steps in separate slots still work.
  {
    const m = await market(coin);
    const buyIx = J.buyIxs(programId, sand.publicKey, stableMint, coin, MC, J.quoteBuy(m, MC).total * 105n / 100n);
    const sellIx = J.sellIxs(programId, sand.publicKey, stableMint, coin, MC, 0n);
    const sameSlotSell = !!(await send([].concat(buyIx, sellIx), sand));
    const toIx = J.ensureCoinAtaIx ? [].concat(J.ensureCoinAtaIx(sand.publicKey, victim.publicKey, coin)) : [];
    const moveIx = J.hookProgram() ? [J.coinTransferIx(programId, coin, sand.publicKey, victim.publicKey, MC)] : [];
    const sameSlotMove = moveIx.length ? !!(await send([].concat(toIx, buyIx, moveIx), sand)) : null;
    const laterBuy = !!(await buy(sand, coin, MC, 0));
    const laterSell = laterBuy ? await sellAll(sand, coin, false) : false;
    res.attacks.E_same_slot_round_trip = { buy_and_sell_in_one_slot_landed: sameSlotSell, buy_and_move_in_one_slot_landed: sameSlotMove, separate_slots_buy_then_sell_work: laterBuy && laterSell,
      note: process.env.STAMPS === "1" ? "R-20: a sale or transfer within 10 slots (about 4 s) of a buy is refused, in one transaction or in the next slots" : "R-20: both same-slot legs must be refused; a validator that leads several slots in a row can still sell in the next one" };
    if (sameSlotSell) res.violations.push("R-20: a buy and a sell landed in one slot");
    if (sameSlotMove) res.violations.push("R-20: a buy and a move to another wallet landed in one slot");
    prev = await check(coin, "same-slot attack", prev);
  }

  // everyone leaves
  await pool(crowd.concat(bundle, [sand, victim, limitBot, dustBot]).map((w) => async () => { if (!(await sellAll(w, coin, true))) { if ((await coinsOf(w, coin)) > 0n) res.violations.push("exit: a full sale by " + w.publicKey.toBase58() + " failed"); } }), CONC);
  const end = await check(coin, "after everyone sold", prev);
  if (end.floorOut + end.curveOut !== 0n) res.violations.push("exit: " + (end.floorOut + end.curveOut) + " coins still outstanding");

  const summary = Object.assign({ program: programId.toBase58(), coin: coin.toBase58(), market: made.market.toBase58(), curve_trades: res.curveTrades,
    transactions_sent: res.sent, confirmed: res.ok, failed: res.failed, fail_reasons: res.failReasons, violations: res.violations,
    deployer_sol_spent: (startSol - (await conn.getBalance(deployer.publicKey))) / LAMPORTS_PER_SOL, minutes: ((Date.now() - t0) / 60000).toFixed(1) }, { attacks: res.attacks });
  console.log(JSON.stringify(summary, null, 1));
  fs.writeFileSync(process.env.OUT || "devnet-attack.json", JSON.stringify(summary, null, 1));
  if (res.violations.length) process.exit(1);
})().catch((e) => { console.error(e); process.exit(2); });
