// Writes the launch report of each recent Solana coin: web/launch/<coin address>.json (scripts/first-wallets.js).
// Run by the site's publishing workflow (also every six hours), so the coin page can show who the first
// 100 buyers were and how they were funded, without asking the network hundreds of questions itself.
// The files are made from the chain each time and are not kept in the repository.
//
// A coin whose report cannot be read is skipped and keeps no file; the page then says the report is not ready.
// The whole run stops after BUDGET_MIN minutes (default 20) so the site is never held up for long.
const fs = require("fs");
const path = require("path");
const web3 = require("@solana/web3.js");
const J = require("../web/solana/jisr-solana.js");
const { report, throttled } = require("./first-wallets.js");

const root = path.join(__dirname, "..");
const outDir = path.join(root, "web", "launch");
const PER_NET = +(process.env.PER_NETWORK || 12), BUDGET = +(process.env.BUDGET_MIN || 20) * 60000, t0 = Date.now();

function settings(net) {
  const src = fs.readFileSync(path.join(root, "web", "solana", "config.js"), "utf8");
  const window = {};
  new Function("window", "location", "URLSearchParams", src)(window, { search: "?net=" + net }, URLSearchParams);
  return window.JISR_SOLANA && window.JISR_SOLANA.key === net ? window.JISR_SOLANA : null;
}

(async () => {
  fs.mkdirSync(outDir, { recursive: true });
  let done = 0, skipped = 0;
  for (const net of ["devnet4", "devnet3", "devnet", "mainnet"]) {
    const c = settings(net);
    if (!c || !c.programId) continue;
    const priv = net === "mainnet" ? process.env.SOLANA_MAINNET_RPC : process.env.SOLANA_DEVNET_RPC;
    const conn = new web3.Connection(priv || c.rpcUrl, { commitment: "confirmed", disableRetryOnRateLimit: true, fetch: throttled(priv ? 40 : 250) });
    J.setCurveVersion(c.curveVersion); J.setHookProgram(c.hookProgramId || null);
    const programId = new web3.PublicKey(c.programId);
    // shared sources link nobody: the site's own test-SOL helper, and any listed in the network's settings
    const known = Object.assign({}, c.knownSources || {});
    if (c.feeHelperSeed) known[web3.Keypair.fromSeed(Buffer.from(c.feeHelperSeed, "hex")).publicKey.toBase58()] = "Landing Pad test-SOL helper (shared by many testers)";
    let cfg;
    try { cfg = await J.getConfig(conn, programId); } catch (e) { console.log(net + ": cannot read the settings: " + e.message); continue; }
    if (!cfg || cfg.coinCount === 0n) { console.log(net + ": no coins"); continue; }
    const n = Number(cfg.coinCount) < PER_NET ? Number(cfg.coinCount) : PER_NET;
    const markets = await J.getMarkets(conn, programId, cfg.coinCount, n);
    for (const m of markets) {
      if (Date.now() - t0 > BUDGET) { console.log("time budget used; stopping"); break; }
      try {
        const r = await report(conn, programId, m.coinMint, { n: 100, known });
        r.network = net;
        fs.writeFileSync(path.join(outDir, m.coinMint.toBase58() + ".json"), JSON.stringify(r));
        done++; console.log(net + " " + m.symbol + ": " + r.level + ", " + r.first_wallets + " first wallets");
      } catch (e) { skipped++; console.log(net + " " + m.symbol + ": skipped (" + String(e.message).slice(0, 80) + ")"); }
    }
  }
  console.log(done + " reports written, " + skipped + " skipped");
})().catch((e) => { console.error(e); process.exit(0); }); // never stop the site from publishing
