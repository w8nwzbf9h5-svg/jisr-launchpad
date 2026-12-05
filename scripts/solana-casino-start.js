// Starts a freshly deployed classic-curve (casino) program on Solana and hands the admin role on.
// Run by scripts/solana-casino-deploy.sh, between deploying the program and making it final.
//
//   RPC_URL=... CASINO_PROGRAM_ID=... node scripts/solana-casino-start.js <deployer key file> <platform wallet> <admin wallet>
//
// What it does, in order:
//   1. sends `initialize` from the deployer key, which records the platform wallet. Only the wallet that can
//      still upgrade the program (the deployer) can send it, so nobody can get in first;
//   2. reads the settings back and compares every field with what was asked for;
//   3. names <admin wallet> as the next admin, unless it is the deployer itself. That wallet takes over when
//      it accepts on the classic-curve page.
// Exit code 3: the settings read back are not ours. The caller must take the program down, not make it final.
// Running this script twice with the same arguments is safe.
const fs = require("fs");
const web3 = require("@solana/web3.js");
const C = require("../web/solana/casino.js");

const [keyFile, platformArg, adminArg] = process.argv.slice(2);
if (!keyFile || !platformArg || !adminArg || !process.env.CASINO_PROGRAM_ID || !process.env.RPC_URL) {
  console.error("usage: RPC_URL=... CASINO_PROGRAM_ID=... node scripts/solana-casino-start.js <deployer key file> <platform wallet> <admin wallet>");
  process.exit(2);
}
const key = (text, what) => { try { return new web3.PublicKey(text); } catch (_) { console.error(what + " is not a Solana address: " + text); process.exit(2); } };
const programId = key(process.env.CASINO_PROGRAM_ID, "CASINO_PROGRAM_ID");
const platformWallet = key(platformArg, "The platform wallet");
const adminWallet = key(adminArg, "The admin wallet");
for (const [k, what] of [[platformWallet, "platform wallet"], [adminWallet, "admin wallet"]]) {
  if (!web3.PublicKey.isOnCurve(k.toBytes())) { console.error("The " + what + " must be a wallet address, not a token account or a program: " + k.toBase58()); process.exit(2); }
}
const deployer = web3.Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(keyFile, "utf8"))));
const conn = new web3.Connection(process.env.RPC_URL, "confirmed");
const priority = Number(process.env.PRIORITY || 0); // micro-lamports per compute unit, for a busy network

async function send(ixs) {
  for (let attempt = 1; ; attempt++) {
    try {
      const tx = new web3.Transaction();
      if (priority > 0) tx.add(web3.ComputeBudgetProgram.setComputeUnitPrice({ microLamports: priority }));
      tx.add(...ixs);
      tx.feePayer = deployer.publicKey;
      const bh = await conn.getLatestBlockhash();
      tx.recentBlockhash = bh.blockhash;
      tx.sign(deployer);
      const sig = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: true });
      for (let k = 0; ; k++) {
        await new Promise((r) => setTimeout(r, 2000));
        const st = (await conn.getSignatureStatuses([sig])).value[0];
        if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) {
          if (st.err) throw new Error("InstructionError: transaction failed: " + JSON.stringify(st.err));
          return sig;
        }
        if (k > 45) throw new Error("timed out waiting for confirmation");
      }
    } catch (e) {
      // a program error will not go away by trying again; a network hiccup or an expired request might
      if (attempt >= 4 || /custom program error|"Custom"|InstructionError|already in use/i.test(String(e.message || e))) throw e;
      console.log("  trying again (" + attempt + "): " + String(e.message || e).split("\n")[0]);
      await new Promise((r) => setTimeout(r, 3000));
    }
  }
}
const same = (a, b) => !!a && !!b && a.toBase58() === b.toBase58();

(async () => {
  console.log("Classic-curve program " + programId.toBase58());
  let cfg = await C.getConfig(conn, programId);
  if (!cfg) {
    try { console.log("initialize: " + (await send([C.initializeIx(programId, deployer.publicKey, platformWallet)]))); }
    catch (e) { console.log("initialize did not go through: " + String(e.message || e).split("\n")[0]); }
    cfg = await C.getConfig(conn, programId);
  }
  if (!cfg) { console.error("The program could not be started."); process.exit(1); }

  // Every field must be ours. After the hand-over the admin is the admin wallet, which is also fine.
  const adminOk = same(cfg.admin, deployer.publicKey) || same(cfg.admin, adminWallet);
  if (!adminOk || !same(cfg.platformWallet, platformWallet) || cfg.coinCount !== 0n) {
    console.error("The program was started with settings that are not ours.");
    console.error("  admin " + cfg.admin.toBase58() + ", platform wallet " + cfg.platformWallet.toBase58() + ", coins " + cfg.coinCount);
    process.exit(3);
  }
  if (!same(cfg.admin, adminWallet) && !same(cfg.pendingAdmin, adminWallet)) {
    console.log("propose_admin: " + (await send([C.proposeAdminIx(programId, deployer.publicKey, adminWallet)])));
    cfg = await C.getConfig(conn, programId);
    if (!same(cfg.pendingAdmin, adminWallet)) { console.error("Naming the next admin did not take effect."); process.exit(1); }
  }
  console.log(JSON.stringify({ casinoProgramId: programId.toBase58(), admin: cfg.admin.toBase58(), nextAdmin: same(cfg.admin, adminWallet) ? null : cfg.pendingAdmin.toBase58(), platformWallet: cfg.platformWallet.toBase58() }));
})().catch((e) => { console.error(e); process.exit(1); });
