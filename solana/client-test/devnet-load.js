// Load test on Solana devnet (a real public network: real validators, real fees in devnet SOL, real
// transaction ordering). Test money only. Drives one fresh coin on the deployed program with many
// wallets sending trades at the same time, and after every round checks the market from the chain:
//   - the vault holds at least everything the market owes (floor + premium + fees + protected)
//   - the floor reserve can buy back every outstanding coin at the floor price
//   - the floor price never goes down
//   - every coin is accounted for (market + all wallets = total supply)
// At the end every wallet sells everything; every sale must succeed and the vault keeps only dust.
// Needs: PROGRAM_ID, DEPLOYER_KEY (key file of the funded devnet deployer). Optional: RPC_URL, WALLETS, ROUNDS, SEED.
const assert = require("assert");
const fs = require("fs");
const web3 = require("@solana/web3.js");
const J = require("../../web/solana/jisr-solana.js");
J.setCurveVersion(3);
J.setFees(Number(process.env.FEE_BPS || 125)); // 500 for deployments made before 3 December 2026
J.setHookProgram(process.env.HOOK_PROGRAM_ID || null);
J.setStamps(process.env.STAMPS === "1");
const { Connection, Keypair, PublicKey, Transaction, SystemProgram, LAMPORTS_PER_SOL } = web3;

const RPC = process.env.RPC_URL || "https://api.devnet.solana.com";
// The public devnet endpoint allows about 100 requests per 10 seconds per address: every request goes
// through one queue spaced GAP_MS apart, and a 429 answer is retried with a growing pause.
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
const NW = +(process.env.WALLETS || 48), ROUNDS = +(process.env.ROUNDS || 40), CONC = +(process.env.CONCURRENCY || 4);
let seed = BigInt(process.env.SEED || 20261202);
const rnd = () => { seed = (seed * 6364136223846793005n + 1442695040888963407n) & ((1n << 64n) - 1n); return Number(seed >> 11n) / 2 ** 53; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stableMint = J.TEST_DOLLAR.mintKey().publicKey;
const stats = { sent: 0, ok: 0, failed: 0, failReasons: {}, feesLamports: 0, latencies: [], checks: 0, violations: [], curveTrades: 0, rounds: 0 };

async function retry(fn, what) {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) {
      const msg = String(e.message || e);
      if (i < 6 && /429|Too Many|timed out|fetch failed|ECONNRESET|blockhash not found|block height exceeded|503|502/i.test(msg)) { await sleep(1500 * (i + 1)); continue; }
      throw e;
    }
  }
}
let bhCache = null, bhAt = 0;
async function blockhash() { if (!bhCache || Date.now() - bhAt > 15000) { bhCache = await conn.getLatestBlockhash(); bhAt = Date.now(); } return bhCache; }
async function send(ixs, payer, extra) {
  const t0 = Date.now();
  stats.sent++;
  try {
    const sig = await retry(async () => {
      const tx = new Transaction().add(...ixs);
      tx.feePayer = payer.publicKey;
      const bh = await blockhash();
      tx.recentBlockhash = bh.blockhash;
      tx.sign(payer, ...(extra || []));
      const s = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: true });
      // confirmed by polling (the public websocket endpoint refuses shared machines with 429)
      for (let k = 0; k < 60; k++) {
        await sleep(2000);
        const st = (await conn.getSignatureStatuses([s])).value[0];
        if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) {
          if (st.err) { const e = new Error("program error " + JSON.stringify(st.err)); e.onchain = true; e.sig = s; throw e; }
          return s;
        }
      }
      throw new Error("timed out waiting for confirmation");
    });
    stats.ok++; stats.latencies.push(Date.now() - t0);
    return sig;
  } catch (e) {
    stats.failed++;
    const k = e.onchain ? String(e.message).slice(0, 80) : "client: " + String(e.message).slice(0, 60);
    stats.failReasons[k] = (stats.failReasons[k] || 0) + 1;
    if (e.sig) { try { const t = await conn.getTransaction(e.sig, { maxSupportedTransactionVersion: 0 }); if (t) stats.feesLamports += t.meta.fee; } catch (_) {} }
    return null;
  }
}
async function pool(tasks, n) { const out = []; let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < tasks.length) { const k = i++; out[k] = await tasks[k](); } })); return out; }

async function check(coin, wallets, label, prev) {
  const m = await retry(() => J.getMarket(conn, programId, coin));
  const vault = J.tokenAmount(await retry(() => conn.getAccountInfo(J.ata(m.address, stableMint))));
  const owed = m.floorReserve + m.premiumReserve + m.creatorFees + m.platformFees + (m.protectedTotal || 0n);
  const bad = (s) => { stats.violations.push(label + ": " + s); console.log("  VIOLATION " + label + ": " + s); };
  if (vault < owed) bad(`vault ${vault} < owed ${owed}`);
  const out = m.floorOut + m.curveOut;
  const liability = (out * m.floorPrice + J.PRICE_SCALE - 1n) / J.PRICE_SCALE;
  if (m.floorReserve < liability) bad(`floor reserve ${m.floorReserve} < floor liability ${liability}`);
  if (prev && m.floorPrice < prev.floorPrice) bad(`floor price fell ${prev.floorPrice} -> ${m.floorPrice}`);
  const keys = [J.coinAta(m.address, coin)].concat(wallets.map((w) => J.coinAta(w.publicKey, coin)));
  let total = 0n;
  for (let i = 0; i < keys.length; i += 100) { const infos = await retry(() => conn.getMultipleAccountsInfo(keys.slice(i, i + 100))); for (const a of infos) total += J.tokenAmount(a); }
  if (total !== J.TOTAL_SUPPLY) bad(`coins accounted ${total} != total supply ${J.TOTAL_SUPPLY}`);
  stats.checks++;
  return m;
}

(async () => {
  const t0 = Date.now();
  console.log("devnet load test (" + (RPC.includes("helius") ? "private RPC" : "public RPC") + "): program " + programId.toBase58() + ", deployer " + deployer.publicKey.toBase58() + ", " + NW + " wallets, " + ROUNDS + " rounds");
  const start = await conn.getBalance(deployer.publicKey);
  console.log("  deployer holds " + start / LAMPORTS_PER_SOL + " SOL");

  // setup: test dollar exists (shared across deployments), program initialized
  if (!(await conn.getAccountInfo(stableMint))) {
    const rent = await conn.getMinimumBalanceForRentExemption(82);
    assert(await send(J.createTestDollarIxs(deployer.publicKey, rent), deployer, [J.TEST_DOLLAR.mintKey()]), "test dollar created");
  }
  let cfg = await J.getConfig(conn, programId);
  if (!cfg) {
    assert(await send([J.initializeIx(programId, deployer.publicKey, stableMint, deployer.publicKey)], deployer), "initialize");
    cfg = await J.getConfig(conn, programId);
  }
  const made = J.createCoinIxs(programId, deployer.publicKey, stableMint, cfg.coinCount, "Load Test", "LOAD", J.packMeta({ description: "Devnet load test coin. Test money only." }), J.metadataUri("https://meta.example/", J.marketAddress(programId, J.coinMintAddress(programId, cfg.coinCount))));
  assert(await send(made.ixs, deployer), "coin created");
  const coin = made.coinMint;
  console.log("  coin " + coin.toBase58() + ", market " + made.market.toBase58());

  // wallets: SOL for fees and token accounts, test dollars from the public faucet key
  // the same wallets on every run (test keys made from a public phrase), so a rerun does not pay for them again
  const crypto = require("crypto");
  const wallets = Array.from({ length: NW }, (_, i) => Keypair.fromSeed(crypto.createHash("sha256").update("landing pad devnet load wallet " + i).digest()));
  const sols = [];
  for (let i = 0; i < NW; i += 100) { const infos = await conn.getMultipleAccountsInfo(wallets.slice(i, i + 100).map((w) => w.publicKey)); for (const a of infos) sols.push(a ? a.lamports : 0); }
  const needy = wallets.filter((w, i) => sols[i] < 0.02 * LAMPORTS_PER_SOL);
  for (let i = 0; i < needy.length; i += 8) {
    const batch = needy.slice(i, i + 8);
    assert(await send(batch.map((w) => SystemProgram.transfer({ fromPubkey: deployer.publicKey, toPubkey: w.publicKey, lamports: 0.03 * LAMPORTS_PER_SOL })), deployer), "funding");
  }
  await pool(wallets.map((w) => () => send(J.testDollarFaucetIxs(w.publicKey, w.publicKey, 60000n * 1000000n), w, [J.TEST_DOLLAR.faucetKey()])), CONC);
  console.log("  " + NW + " wallets funded with 0.03 SOL and $60,000 test dollars each");

  let prev = await check(coin, wallets, "start", null);
  const protectedW = new Set();
  const sellIxsFor = (w, c) => protectedW.has(w.publicKey.toBase58()) ? J.sellProtectedIxs(programId, w.publicKey, stableMint, coin, c, 0n) : J.sellIxs(programId, w.publicKey, stableMint, coin, c, 0n);
  const held = new Map(wallets.map((w) => [w.publicKey.toBase58(), 0n]));
  for (let r = 0; r < ROUNDS; r++) {
    const m = prev;
    const tasks = wallets.map((w) => async () => {
      const k = w.publicKey.toBase58(), h = (await retry(() => J.getBalances(conn, w.publicKey, stableMint, coin))).coin;
      held.set(k, h);
      const x = rnd();
      if (x < 0.6 || h === 0n) {
        // buy: early rounds fill the sale, later ones mix sizes; a third of buys choose protection
        const bps = rnd() < 0.33 ? [3000n, 5000n, 7000n][Math.floor(rnd() * 3)] : 0n;
        const budget = BigInt(Math.floor((r < ROUNDS / 3 ? 2000 + rnd() * 2500 : 20 + rnd() * 3000) * 1e6));
        let c = J.coinsForBudget(m, budget, h, Number(bps)); if (!c || c <= 0n) return null;
        if (bps) { const q = J.quoteBuyProtected(m, c, Number(bps)); if (!q || q.kept === 0n) return send(J.buyIxs(programId, w.publicKey, stableMint, coin, c, J.quoteBuy(m, c).total * 105n / 100n), w);
          if (m.curveOut > 0n || c > J.SALE_SUPPLY - m.floorOut) stats.curveTrades++;
          const sg = await send(J.buyProtectedIxs(programId, w.publicKey, stableMint, coin, c, Number(bps), q.total * 105n / 100n), w); if (sg) protectedW.add(k); return sg; }
        if (m.curveOut > 0n || c > J.SALE_SUPPLY - m.floorOut) stats.curveTrades++;
        return send(J.buyIxs(programId, w.publicKey, stableMint, coin, c, J.quoteBuy(m, c).total * 105n / 100n), w);
      } else {
        const c = rnd() < 0.3 ? h : h * BigInt(1 + Math.floor(rnd() * 99)) / 100n; if (c <= 0n) return null;
        if (m.curveOut > 0n) stats.curveTrades++;
        // minimum out set to 0: the vault's solvency is checked separately; this is the protected-aware sell path
        return send(sellIxsFor(w, c), w);
      }
    });
    await pool(tasks, CONC);
    prev = await check(coin, wallets, "round " + (r + 1), prev);
    stats.rounds++;
    console.log(`  round ${r + 1}: floor out ${prev.floorOut / J.COIN}M?`.replace("M?", "") + ` coins, curve out ${prev.curveOut / J.COIN}, floor price x${Number(prev.floorPrice * 1000n / prev.salePrice) / 1000}, ok ${stats.ok}, failed ${stats.failed}`);
  }

  // everyone leaves
  await pool(wallets.map((w) => async () => { const h = (await retry(() => J.getBalances(conn, w.publicKey, stableMint, coin))).coin; if (h > 0n) { const s = await send(sellIxsFor(w, h), w); if (!s) stats.violations.push("exit: a full sale by " + w.publicKey.toBase58() + " failed"); } }), CONC);
  const end = await check(coin, wallets, "after everyone sold", prev);
  const vault = J.tokenAmount(await conn.getAccountInfo(J.ata(end.address, stableMint)));
  const outLeft = end.floorOut + end.curveOut;
  if (outLeft !== 0n) stats.violations.push("exit: " + outLeft + " coins still outstanding");

  stats.latencies.sort((a, b) => a - b);
  const pct = (p) => stats.latencies[Math.min(stats.latencies.length - 1, Math.floor(p * stats.latencies.length))];
  const summary = {
    rpc: RPC.replace(/api-key=[^&]+/, "api-key=…"), program: programId.toBase58(), coin: coin.toBase58(), market: made.market.toBase58(), wallets: NW, rounds: stats.rounds,
    transactions_sent: stats.sent, confirmed: stats.ok, failed: stats.failed, fail_reasons: stats.failReasons,
    curve_trades_attempted: stats.curveTrades, chain_checks: stats.checks, violations: stats.violations,
    vault_left_units: String(vault), premium_left_units: String(end.premiumReserve), floor_reserve_left_units: String(end.floorReserve),
    latency_ms_p50: pct(0.5), latency_ms_p95: pct(0.95), deployer_sol_spent: (start - (await conn.getBalance(deployer.publicKey))) / LAMPORTS_PER_SOL,
    minutes: ((Date.now() - t0) / 60000).toFixed(1)
  };
  console.log(JSON.stringify(summary, null, 1));
  fs.writeFileSync(process.env.OUT || "devnet-load.json", JSON.stringify(summary, null, 1));
  if (stats.violations.length) { console.error("VIOLATIONS: " + stats.violations.length); process.exit(1); }
})().catch((e) => { console.error(e); process.exit(2); });
