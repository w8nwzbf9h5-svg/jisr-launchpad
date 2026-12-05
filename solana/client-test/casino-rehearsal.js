// Rehearses the deployment of the classic-curve (casino) program against a local Solana node, with the same
// script the real deployment uses (scripts/solana-casino-deploy.sh): deploy, start, name the admin, make final.
// A stranger tries to start the program in between and must fail. Then the result is checked from outside.
// Run by .github/workflows/solana.yml. Needs a local node WITHOUT the program, and:
//   CASINO_KEY   key file of the program's address (the program was built for it)
//   CASINO_SO    the built program
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const web3 = require("@solana/web3.js");
const C = require("../../web/solana/casino.js");

const RPC = process.env.RPC_URL || "http://127.0.0.1:8899";
const conn = new web3.Connection(RPC, "confirmed");
const ROOT = path.join(__dirname, "..", "..");
let steps = 0;
const step = (name) => { steps++; console.log("  ok  " + name); };
const load = (file) => web3.Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(file, "utf8"))));

async function send(ixs, payer) {
  const tx = new web3.Transaction().add(...ixs);
  tx.feePayer = payer.publicKey;
  const bh = await conn.getLatestBlockhash();
  tx.recentBlockhash = bh.blockhash;
  tx.sign(payer);
  const sig = await conn.sendRawTransaction(tx.serialize());
  const res = await conn.confirmTransaction({ signature: sig, blockhash: bh.blockhash, lastValidBlockHeight: bh.lastValidBlockHeight }, "confirmed");
  if (res.value.err) throw new Error("transaction failed: " + JSON.stringify(res.value.err));
}
async function fails(promise, what) {
  try { await promise; } catch (e) { return String(e.message || e); }
  throw new Error("expected a failure: " + what);
}
async function fund(key, sol) {
  const sig = await conn.requestAirdrop(key, sol * web3.LAMPORTS_PER_SOL);
  const bh = await conn.getLatestBlockhash();
  await conn.confirmTransaction({ signature: sig, blockhash: bh.blockhash, lastValidBlockHeight: bh.lastValidBlockHeight }, "confirmed");
}
/* The upgrade authority, read from the network: null when the program is final. */
async function upgradeAuthority(programId) {
  const info = await conn.getAccountInfo(C.programDataAddress(programId));
  if (!info) return undefined;
  return info.data[12] === 1 ? new web3.PublicKey(info.data.slice(13, 45)).toBase58() : null;
}

// The stranger's part, run by the deploy script between the upload and the start: try to start the program first.
if (process.argv[2] === "--stranger") {
  (async () => {
    const stranger = load(process.argv[3]), programId = new web3.PublicKey(process.env.CASINO_PROGRAM_ID);
    const why = await fails(send([C.initializeIx(programId, stranger.publicKey, stranger.publicKey)], stranger), "a stranger starting the program before its deployer");
    console.log("the stranger was refused: " + why.split("\n")[0].slice(0, 160));
    fs.writeFileSync(process.argv[3] + ".refused", "yes");
  })().catch((e) => { console.error(e); process.exit(1); });
} else {
  (async () => {
    for (let i = 0; ; i++) { try { await conn.getVersion(); break; } catch (e) { if (i > 60) throw new Error("the local Solana node did not start"); await new Promise((r) => setTimeout(r, 1000)); } }
    const programId = load(process.env.CASINO_KEY).publicKey;
    const deployer = web3.Keypair.generate(), stranger = web3.Keypair.generate(), admin = web3.Keypair.generate(), platform = web3.Keypair.generate(), user = web3.Keypair.generate();
    const deployerFile = "/tmp/casino-rehearsal-deployer.json", strangerFile = "/tmp/casino-rehearsal-stranger.json";
    fs.writeFileSync(deployerFile, JSON.stringify(Array.from(deployer.secretKey)));
    fs.writeFileSync(strangerFile, JSON.stringify(Array.from(stranger.secretKey)));
    for (const [k, sol] of [[deployer, 20], [stranger, 2], [admin, 2], [user, 20]]) await fund(k.publicKey, sol);

    const run = spawnSync("bash", [path.join(ROOT, "scripts", "solana-casino-deploy.sh")], {
      encoding: "utf8", env: Object.assign({}, process.env, {
        RPC_URL: RPC, DEPLOYER_KEY: deployerFile, CASINO_KEY: process.env.CASINO_KEY, CASINO_SO: process.env.CASINO_SO,
        PLATFORM_WALLET: platform.publicKey.toBase58(), ADMIN_WALLET: admin.publicKey.toBase58(),
        REHEARSAL_AFTER_DEPLOY: "node " + JSON.stringify(__filename) + " --stranger " + strangerFile
      })
    });
    console.log(run.stdout.split("\n").map((l) => "      " + l).join("\n"));
    if (run.status !== 0) { console.error(run.stderr); throw new Error("the deployment script failed"); }
    assert(run.stdout.includes("JISR_CASINO_ID=" + programId.toBase58()));
    assert(fs.existsSync(strangerFile + ".refused"), "the stranger tried and was refused");
    step("a stranger cannot start the program between its upload and its start");

    let cfg = await C.getConfig(conn, programId);
    assert.deepEqual([cfg.admin.toBase58(), cfg.pendingAdmin.toBase58(), cfg.platformWallet.toBase58(), cfg.coinCount],
      [deployer.publicKey.toBase58(), admin.publicKey.toBase58(), platform.publicKey.toBase58(), 0n], "started with our settings, with the admin wallet named to take over");
    assert.equal(await upgradeAuthority(programId), null, "the program is final: nobody can change it");
    step("deployed, started with our settings and made final by the deployment script");

    await fails(send([C.initializeIx(programId, deployer.publicKey, deployer.publicKey)], deployer), "starting the program again");
    await fails(send([C.acceptAdminIx(programId, stranger.publicKey)], stranger), "a stranger taking the admin role");
    await send([C.acceptAdminIx(programId, admin.publicKey)], admin);
    cfg = await C.getConfig(conn, programId);
    assert.deepEqual([cfg.admin.toBase58(), cfg.pendingAdmin], [admin.publicKey.toBase58(), null]);
    await fails(send([C.setPlatformWalletIx(programId, deployer.publicKey, deployer.publicKey)], deployer), "the deployer key using the admin role after the hand-over");
    step("the admin wallet accepts the role; the deployer key has no power left");

    await send(C.createIxs(programId, user.publicKey, 0, "Rehearsal Coin", "RHSL", ""), user);
    const mint = C.mintAddress(programId, 0);
    let c = await C.getCoin(conn, programId, mint);
    const tokens = C.tokensForBudget(c, C.SOL), q = C.quoteBuy(c, tokens);
    await send(C.buyIxs(programId, user.publicKey, mint, tokens, q.total), user);
    c = await C.getCoin(conn, programId, mint);
    await send(C.sellIxs(programId, user.publicKey, mint, tokens, C.quoteSell(c, tokens).net), user);
    await fund(platform.publicKey, 1);
    await send(C.collectPlatformIxs(programId, mint, platform.publicKey), user);
    c = await C.getCoin(conn, programId, mint);
    assert.equal(c.platformFees, 0n);
    assert(c.platformFeesPaid > 0n);
    step("the deployed program launches a coin, trades it and pays the platform's part");

    for (const f of [deployerFile, strangerFile, strangerFile + ".refused"]) fs.rmSync(f, { force: true });
    console.log("\n  " + steps + " rehearsal steps passed for the classic-curve program " + programId.toBase58());
  })().catch((e) => { console.error(e); process.exit(1); });
}
