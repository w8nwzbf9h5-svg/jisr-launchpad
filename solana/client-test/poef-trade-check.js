// Live check, on Solana devnet, of the instructions the PoEF page builds (web/poef-solana-trade.js): test tokens,
// a buy and a sell in the open batch, the settlement worked out by web/poef-solana-rules.js, and both claims.
// Two fresh wallets paid by the public devnet deployer. Test tokens only.
"use strict";
const w3 = require("@solana/web3.js"), crypto = require("crypto"), fs = require("fs");
const R = require("../../web/poef-solana-rules.js"), DEP = require("../../web/poef-solana.json");
const conn = new w3.Connection(process.env.RPC_URL || "https://api.devnet.solana.com", "confirmed");
const payer = w3.Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(process.env.DEPLOYER_KEY, "utf8"))));
const P = new w3.PublicKey(DEP.program), M = new w3.PublicKey(DEP.market), TOKEN = new w3.PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"), ATA = new w3.PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
const enc = new TextEncoder(), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n)); return b; }, u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; }, u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16LE(n); return b; };
const disc = (name) => crypto.createHash("sha256").update("global:" + name).digest().subarray(0, 8);
const pda = (seeds, prog) => w3.PublicKey.findProgramAddressSync(seeds, prog || P)[0];
const batchKey = (e) => pda([enc.encode("batch"), M.toBytes(), u64(e)]), ata = (o, m) => pda([o.toBytes(), TOKEN.toBytes(), m.toBytes()], ATA);
const meta = (k, w, s) => ({ pubkey: k, isWritable: !!w, isSigner: !!s });
const base = new w3.PublicKey(DEP.baseMint), quote = new w3.PublicKey(DEP.quoteMint);
const epochNow = () => Math.floor((Date.now() / 1000 - DEP.genesis) / DEP.params.window);
async function send(ixs, signers) { const tx = new w3.Transaction().add(...ixs); return w3.sendAndConfirmTransaction(conn, tx, signers, { commitment: "confirmed" }); }
function decode(d) { const at = 8, b = { volume: Number(d.readBigUInt64LE(at + 40)), tick: d.readUInt32LE(at + 48), count: d.readUInt16LE(at + 52), state: d[at + 57], orders: [] };
  for (let i = 0; i < b.count; i++) { const o = at + 64 + i * 88; b.orders.push({ index: i, owner: new w3.PublicKey(d.subarray(o, o + 32)).toBase58(), idBytes: Uint8Array.from(d.subarray(o + 32, o + 64)), lots: Number(d.readBigUInt64LE(o + 64)), filled: Number(d.readBigUInt64LE(o + 72)), limit_tick: d.readUInt32LE(o + 80), side: d[o + 86] === 0 ? "buy" : "sell", replaced: (d[o + 87] & 1) !== 0 }); }
  return b; }
(async () => {
  const a = w3.Keypair.generate(), b = w3.Keypair.generate();
  await send([w3.SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: a.publicKey, lamports: 0.02e9 }), w3.SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: b.publicKey, lamports: 0.02e9 })], [payer]);
  for (const u of [a, b]) await send([new w3.TransactionInstruction({ programId: P, data: disc("faucet"), keys: [meta(u.publicKey, true, true), meta(M), meta(base, true), meta(quote, true), meta(ata(u.publicKey, base), true), meta(ata(u.publicKey, quote), true), meta(TOKEN), meta(ATA), meta(w3.SystemProgram.programId)] })], [u]);
  console.log("ok  faucet for two wallets");
  // wait for the start of a batch with time to spare
  while (DEP.genesis + (epochNow() + 1) * DEP.params.window - Date.now() / 1000 < 60) await sleep(5000);
  const e = epochNow();
  const order = (u, side, lots, tick) => new w3.TransactionInstruction({ programId: P, data: Buffer.concat([disc("place_order"), u64(e), Buffer.from([side]), u64(lots), u32(tick)]),
    keys: [meta(u.publicKey, true, true), meta(M), meta(batchKey(e), true), meta(ata(u.publicKey, side ? base : quote), true), meta(new w3.PublicKey(side ? DEP.baseVault : DEP.quoteVault), true), meta(TOKEN), meta(w3.SystemProgram.programId)] });
  await send([order(a, 0, 12, 101)], [a]); await send([order(b, 1, 7, 99)], [b]);
  console.log("ok  a buy and a sell in batch " + e);
  while (Date.now() / 1000 < DEP.genesis + (e + 1) * DEP.params.window + 3) await sleep(3000);
  const bt = decode((await conn.getAccountInfo(batchKey(e))).data), s = R.settlement(bt.orders, DEP.params.minTick, DEP.params.maxTick, DEP.params.referenceTick);
  const fills = Buffer.concat([u32(s.fills.length)].concat(s.fills.map((f) => u64(f))));
  await send([new w3.TransactionInstruction({ programId: P, data: Buffer.concat([disc("settle"), u64(e), u32(s.volume > 0n ? s.tick : 0), u64(s.volume), fills]), keys: [meta(a.publicKey, false, true), meta(M, true), meta(batchKey(e), true)] })], [a]);
  const after = decode((await conn.getAccountInfo(batchKey(e))).data);
  console.log("ok  settled by the page's rules at tick " + after.tick + " for " + after.volume + " lots; orders in batch: " + after.count);
  for (const u of [a, b]) { const mine = after.orders.filter((o) => o.owner === u.publicKey.toBase58());
    for (const o of mine) await send([new w3.TransactionInstruction({ programId: P, data: Buffer.concat([disc("claim"), u64(e), u16(o.index)]), keys: [meta(u.publicKey, false, true), meta(M), meta(batchKey(e), true), meta(ata(u.publicKey, base), true), meta(ata(u.publicKey, quote), true), meta(new w3.PublicKey(DEP.baseVault), true), meta(new w3.PublicKey(DEP.quoteVault), true), meta(TOKEN)] })], [u]); }
  console.log("ok  both owners claimed");
  console.log(JSON.stringify({ batch: e, tick: after.tick, volume: after.volume }));
  process.exit(0); // the connection keeps a socket open
})().catch((e) => { console.error(e); process.exit(1); });
