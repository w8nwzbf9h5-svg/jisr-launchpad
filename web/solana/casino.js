/* Landing Pad on Solana, the classic curve (casino) program: everything a page needs to read it and build
   its transactions. No DOM and no wallet code, so the same file runs in the browser and in the automated
   test that drives a real local Solana node (solana/client-test/casino.js).
   The numbers are pump.fun's: 1,000,000,000 coins with 6 decimals, a curve of 30 virtual SOL against
   1,073,000,000 coins, 793,100,000 of them for sale; then an open pool in the same program.
   Amounts are BigInt in base units: lamports for SOL, 6 decimals for coins. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("@solana/web3.js"));
  else root.LandingCasino = factory(root.solanaWeb3);
})(typeof self !== "undefined" ? self : this, function (web3) {
  "use strict";
  const { PublicKey, TransactionInstruction, SystemProgram, ComputeBudgetProgram } = web3;
  const TOKEN_2022 = new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
  const ATA_PROGRAM = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
  const UPGRADEABLE_LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
  const enc = new TextEncoder(), dec = new TextDecoder();

  const UNIT = 1000000n, DECIMALS = 6, SOL = 1000000000n;
  const TOTAL_SUPPLY = 1000000000n * UNIT, CURVE_SUPPLY = 793100000n * UNIT;
  const START_VIRTUAL_TOKENS = 1073000000n * UNIT, START_VIRTUAL_SOL = 30n * SOL;
  const BPS = 10000n, FEE_BPS = 125n, CREATOR_BPS = 30n, PLATFORM_BPS = 50n;
  const MAX_URI = 200;

  /* ---------- the curve's arithmetic, the same as the program's (solana/crates/jisr-math/src/casino.rs) ---------- */
  const ceilDiv = (a, b) => (a + b - 1n) / b;
  const newCurve = () => ({ virtualTokens: START_VIRTUAL_TOKENS, virtualSol: START_VIRTUAL_SOL, realTokens: CURVE_SUPPLY, realSol: 0n, complete: false });
  /* Lamports for one whole coin, scaled by 1e9. */
  const price = (c) => c.virtualSol * UNIT * 1000000000n / c.virtualTokens;
  /* What the whole supply is worth at the current price, in lamports. */
  const marketCap = (c) => c.virtualSol * TOTAL_SUPPLY / c.virtualTokens;
  function solForTokens(c, tokens) {
    if (tokens <= 0n) throw new Error("ZeroAmount");
    if (tokens > c.realTokens || tokens >= c.virtualTokens) throw new Error("SoldOut");
    return ceilDiv(c.virtualSol * c.virtualTokens, c.virtualTokens - tokens) - c.virtualSol;
  }
  function tokensForSol(c, sol) {
    if (sol <= 0n) return 0n;
    const out = c.virtualTokens - ceilDiv(c.virtualSol * c.virtualTokens, c.virtualSol + sol);
    return out < c.realTokens ? out : c.realTokens;
  }
  /* A buy of exactly `tokens`: what moves through the curve, the fee on top, the total and where the fee goes. */
  function quoteBuy(c, tokens) {
    const sol = solForTokens(c, tokens), fee = ceilDiv(sol * FEE_BPS, BPS);
    const creatorFee = sol * CREATOR_BPS / BPS, platformFee = sol * PLATFORM_BPS / BPS;
    return { tokens, sol, fee, total: sol + fee, creatorFee, platformFee, poolFee: fee - creatorFee - platformFee };
  }
  /* The most coins a budget of `lamports` buys, the fee included. */
  function tokensForBudget(c, lamports) {
    if (lamports <= 0n) return 0n;
    let t = tokensForSol(c, lamports * BPS / (BPS + FEE_BPS));
    // rounding can leave the total one or two lamports over the budget: step down until it fits
    for (let i = 0; i < 4 && t > 0n && quoteBuy(c, t).total > lamports; i++) t -= 1n;
    return t;
  }
  /* A sale of `tokens`: what the curve pays, the fee out of it, and what the seller receives. */
  function quoteSell(c, tokens) {
    if (tokens <= 0n) throw new Error("ZeroAmount");
    const sol = c.virtualSol - ceilDiv(c.virtualSol * c.virtualTokens, c.virtualTokens + tokens);
    if (sol > c.realSol) throw new Error("NotOutstanding");
    const fee = ceilDiv(sol * FEE_BPS, BPS), creatorFee = sol * CREATOR_BPS / BPS, platformFee = sol * PLATFORM_BPS / BPS;
    return { tokens, sol, fee, net: sol - fee, creatorFee, platformFee, poolFee: fee - creatorFee - platformFee };
  }
  /* The curve after a buy or a sale, for checking what the chain did against this arithmetic. */
  function afterBuy(c, q) {
    const n = Object.assign({}, c, { virtualTokens: c.virtualTokens - q.tokens, realTokens: c.realTokens - q.tokens, virtualSol: c.virtualSol + q.sol + q.poolFee, realSol: c.realSol + q.sol + q.poolFee });
    if (!n.complete && n.realTokens === 0n) {
      n.complete = true;
      const rest = TOTAL_SUPPLY - CURVE_SUPPLY, tokens = n.realSol * n.virtualTokens / n.virtualSol;
      n.virtualTokens = tokens < rest ? tokens : rest; n.realTokens = n.virtualTokens; n.virtualSol = n.realSol;
    }
    return n;
  }
  const afterSell = (c, q) => Object.assign({}, c, { virtualTokens: c.virtualTokens + q.tokens, realTokens: c.realTokens + q.tokens, virtualSol: c.virtualSol - (q.sol - q.poolFee), realSol: c.realSol - (q.sol - q.poolFee) });
  /* Share of the curve's coins sold so far, 0 to 100; 100 once the curve is complete. */
  const curvePct = (c) => c.complete ? 100 : Number((CURVE_SUPPLY - c.realTokens) * 10000n / CURVE_SUPPLY) / 100;

  /* ---------- addresses ---------- */
  const pda = (seeds, programId) => PublicKey.findProgramAddressSync(seeds, programId)[0];
  const le8 = (v) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(v), true); return b; };
  const configAddress = (programId) => pda([enc.encode("config")], programId);
  const mintAddress = (programId, index) => pda([enc.encode("coin"), le8(index)], programId);
  const curveAddress = (programId, mint) => pda([enc.encode("curve"), mint.toBytes()], programId);
  const ata = (owner, mint) => pda([owner.toBytes(), TOKEN_2022.toBytes(), mint.toBytes()], ATA_PROGRAM);
  /* The program's own data account, kept by the loader: it names the wallet that can still upgrade the program. */
  const programDataAddress = (programId) => pda([programId.toBytes()], UPGRADEABLE_LOADER);

  /* ---------- reading accounts ---------- */
  const DISC = {
    initialize: [175, 175, 109, 31, 13, 152, 155, 237], set_platform_wallet: [148, 153, 158, 72, 12, 69, 43, 12], create: [24, 30, 200, 40, 5, 28, 7, 119],
    buy: [102, 6, 61, 18, 1, 218, 235, 234], sell: [51, 230, 133, 164, 1, 127, 131, 173], collect_creator_fee: [20, 22, 86, 123, 198, 28, 219, 132], move_fee_right: [216, 240, 2, 131, 151, 6, 203, 227],
    collect_platform_fee: [151, 88, 172, 250, 117, 185, 59, 209], propose_admin: [121, 214, 199, 212, 87, 39, 117, 234], accept_admin: [112, 42, 45, 90, 116, 181, 13, 170],
    Config: [155, 12, 170, 224, 30, 250, 204, 130], Curve: [191, 180, 249, 66, 180, 71, 51, 182]
  };
  function reader(data, name) {
    const u8 = data instanceof Uint8Array ? data : new Uint8Array(data), view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    if (u8.length < 8 || !DISC[name].every((b, i) => u8[i] === b)) throw new Error("Not a " + name + " account");
    let o = 8;
    return {
      key: () => { const k = new PublicKey(u8.slice(o, o + 32)); o += 32; return k; },
      u8: () => u8[o++],
      u64: () => { const v = view.getBigUint64(o, true); o += 8; return v; }
    };
  }
  function decodeConfig(data) {
    const r = reader(data, "Config");
    const c = { admin: r.key(), pendingAdmin: r.key(), platformWallet: r.key(), coinCount: r.u64(), bump: r.u8() };
    if (c.pendingAdmin.equals(PublicKey.default)) c.pendingAdmin = null; // nobody is named
    return c;
  }
  function decodeCurve(data) {
    const r = reader(data, "Curve");
    return {
      mint: r.key(), creator: r.key(), feeWallet: r.key(), index: r.u64(), virtualTokens: r.u64(), virtualSol: r.u64(), realTokens: r.u64(), realSol: r.u64(),
      complete: r.u8() !== 0, creatorFees: r.u64(), creatorFeesPaid: r.u64(), platformFees: r.u64(), platformFeesPaid: r.u64(), bump: r.u8()
    };
  }
  /* The coin's name, ticker and link, kept in its own mint (Token-2022 metadata, extension type 19). */
  function decodeName(info) {
    if (!info || !info.owner.equals(TOKEN_2022) || info.data.length < 170) return null;
    const d = info.data, v = new DataView(d.buffer, d.byteOffset, d.byteLength);
    for (let o = 166; o + 4 <= d.length;) {
      const type = v.getUint16(o, true), len = v.getUint16(o + 2, true), start = o + 4;
      if (type === 19) {
        let p = start + 64;
        const str = () => { const n = v.getUint32(p, true); const t = dec.decode(d.slice(p + 4, p + 4 + n)); p += 4 + n; return t; };
        return { name: str(), symbol: str(), uri: str(), mintAuthority: v.getUint32(0, true) === 1 };
      }
      if (type === 0 && len === 0) break;
      o = start + len;
    }
    return null;
  }
  const tokenAmount = (info) => info && info.data && info.data.length >= 72 ? new DataView(info.data.buffer, info.data.byteOffset, info.data.byteLength).getBigUint64(64, true) : 0n;

  async function getConfig(conn, programId) {
    const info = await conn.getAccountInfo(configAddress(programId));
    return info && info.owner.equals(programId) ? decodeConfig(info.data) : null;
  }
  /* The newest `count` coins: each curve account with the name read from the coin's mint. */
  async function getCoins(conn, programId, upTo, count) {
    const n = Number(upTo), from = Math.max(0, n - (count || 60)), mints = [];
    for (let i = n - 1; i >= from; i--) mints.push(mintAddress(programId, i));
    if (!mints.length) return [];
    const keys = mints.map((m) => curveAddress(programId, m)).concat(mints), infos = [];
    for (let i = 0; i < keys.length; i += 100) infos.push(...(await conn.getMultipleAccountsInfo(keys.slice(i, i + 100))));
    const out = [];
    mints.forEach((mint, i) => {
      const c = infos[i], m = infos[mints.length + i];
      if (!c || !c.owner.equals(programId)) return;
      try { out.push(Object.assign(decodeCurve(c.data), { curve: keys[i], lamports: BigInt(c.lamports) }, decodeName(m) || { name: "", symbol: "", uri: "" })); } catch (_) { /* not a curve account */ }
    });
    return out;
  }
  async function getCoin(conn, programId, mint) {
    const curve = curveAddress(programId, mint), [c, m] = await conn.getMultipleAccountsInfo([curve, mint]);
    if (!c || !c.owner.equals(programId)) return null;
    return Object.assign(decodeCurve(c.data), { curve, lamports: BigInt(c.lamports) }, decodeName(m) || { name: "", symbol: "", uri: "" });
  }
  /* A wallet's SOL and its balance of one coin. */
  async function getBalances(conn, owner, mint) {
    const [w, t] = await conn.getMultipleAccountsInfo(mint ? [owner, ata(owner, mint)] : [owner]);
    return { sol: BigInt(w ? w.lamports : 0), coin: tokenAmount(t) };
  }

  /* ---------- instructions ---------- */
  const meta = (pubkey, isWritable, isSigner) => ({ pubkey, isWritable: !!isWritable, isSigner: !!isSigner });
  function bytes(parts) {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }
  const text = (s) => { const b = enc.encode(s), l = new Uint8Array(4); new DataView(l.buffer).setUint32(0, b.length, true); return bytes([l, b]); };
  const ix = (programId, name, keys, args) => new TransactionInstruction({ programId, keys, data: bytes([Uint8Array.from(DISC[name])].concat(args || [])) });

  /* Start the program. Only the wallet that deployed it (its upgrade authority) can, and only once. */
  const initializeIx = (programId, admin, platformWallet) =>
    ix(programId, "initialize", [meta(admin, true, true), meta(configAddress(programId), true), meta(programDataAddress(programId)), meta(SystemProgram.programId)], [platformWallet.toBytes()]);
  /* The admin role is handed on in two steps: the admin names a wallet, and that wallet accepts. */
  const proposeAdminIx = (programId, admin, newAdmin) => ix(programId, "propose_admin", [meta(admin, false, true), meta(configAddress(programId), true)], [newAdmin.toBytes()]);
  const acceptAdminIx = (programId, newAdmin) => ix(programId, "accept_admin", [meta(newAdmin, false, true), meta(configAddress(programId), true)]);
  const setPlatformWalletIx = (programId, admin, wallet) => ix(programId, "set_platform_wallet", [meta(admin, false, true), meta(configAddress(programId), true)], [wallet.toBytes()]);
  /* Launch coin number `index` (the config's coin count). The creator gets no coins. */
  function createIxs(programId, creator, index, name, symbol, uri) {
    const mint = mintAddress(programId, index), curve = curveAddress(programId, mint);
    return [
      ComputeBudgetProgram.setComputeUnitLimit({ units: 400000 }),
      ix(programId, "create", [
        meta(creator, true, true), meta(configAddress(programId), true), meta(mint, true), meta(curve, true), meta(ata(curve, mint), true),
        meta(TOKEN_2022), meta(ATA_PROGRAM), meta(SystemProgram.programId)
      ], [text(name), text(symbol), text(uri || "")])
    ];
  }
  /* Buy exactly `tokens`; `maxSolCost` is the most lamports the buyer agrees to pay, the fee included.
     Everything goes into the coin's curve account: a trade pays no outside wallet. */
  function buyIxs(programId, buyer, mint, tokens, maxSolCost) {
    const curve = curveAddress(programId, mint);
    return [ix(programId, "buy", [
      meta(buyer, true, true), meta(curve, true), meta(mint), meta(ata(curve, mint), true), meta(ata(buyer, mint), true),
      meta(TOKEN_2022), meta(ATA_PROGRAM), meta(SystemProgram.programId)
    ], [le8(tokens), le8(maxSolCost)])];
  }
  /* Sell `tokens`; `minSolOutput` is the least lamports the seller agrees to receive, after the fee. */
  function sellIxs(programId, seller, mint, tokens, minSolOutput) {
    const curve = curveAddress(programId, mint);
    return [ix(programId, "sell", [
      meta(seller, true, true), meta(curve, true), meta(mint), meta(ata(curve, mint), true), meta(ata(seller, mint), true), meta(TOKEN_2022)
    ], [le8(tokens), le8(minSolOutput)])];
  }
  /* Pay the platform's part collected on one coin so far to the platform wallet in the config. Anyone may send it. */
  const collectPlatformIxs = (programId, mint, platformWallet) =>
    [ix(programId, "collect_platform_fee", [meta(configAddress(programId)), meta(curveAddress(programId, mint), true), meta(platformWallet, true)])];
  /* Pay the creator's part collected so far to the wallet that holds the right to it. Anyone may send it. */
  const collectIxs = (programId, mint, feeWallet) => [ix(programId, "collect_creator_fee", [meta(curveAddress(programId, mint), true), meta(feeWallet, true)])];
  /* Hand the right to the creator's part to another wallet. Signed by the wallet that holds it now. */
  const moveFeeRightIxs = (programId, mint, feeWallet, to) => [ix(programId, "move_fee_right", [meta(feeWallet, false, true), meta(curveAddress(programId, mint), true)], [to.toBytes()])];

  return {
    TOKEN_2022, ATA_PROGRAM, UNIT, DECIMALS, SOL, TOTAL_SUPPLY, CURVE_SUPPLY, START_VIRTUAL_TOKENS, START_VIRTUAL_SOL, BPS, FEE_BPS, CREATOR_BPS, PLATFORM_BPS, MAX_URI,
    newCurve, price, marketCap, solForTokens, tokensForSol, tokensForBudget, quoteBuy, quoteSell, afterBuy, afterSell, curvePct,
    configAddress, mintAddress, curveAddress, programDataAddress, ata, decodeConfig, decodeCurve, decodeName, tokenAmount, getConfig, getCoins, getCoin, getBalances,
    initializeIx, proposeAdminIx, acceptAdminIx, setPlatformWalletIx, createIxs, buyIxs, sellIxs, collectIxs, collectPlatformIxs, moveFeeRightIxs
  };
});
