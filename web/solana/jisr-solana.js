/* Landing Pad on Solana: everything the page needs to read the program and build its transactions.
   No DOM and no wallet code here, so the same file runs in the browser and in the automated test
   that drives a real local Solana node (solana/client-test/run.js).
   Amounts are BigInt in base units: a coin has 6 decimals; the stablecoin has its own. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("@solana/web3.js"));
  else root.JisrSolana = factory(root.solanaWeb3);
})(typeof self !== "undefined" ? self : this, function (web3) {
  "use strict";
  const { PublicKey, TransactionInstruction, SystemProgram, Keypair, ComputeBudgetProgram } = web3;

  const TOKEN_PROGRAM = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
  const ATA_PROGRAM = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
  /* Programs from 2026-12-02 make each coin a Token-2022 token whose transfers between wallets are checked by a
     second, small program (the transfer hook: one account per wallet, 2.5% at most). Set its address for such a
     program with setHookProgram; left unset, coins are plain SPL tokens as in the earlier builds. */
  const TOKEN_2022 = new PublicKey("TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb");
  let HOOK = null;
  const setHookProgram = (id) => { HOOK = id ? new PublicKey(id) : null; };
  /* Builds from deployment 13 on keep a stamp per wallet and coin (when it last bought); trades and transfers name it. */
  let STAMPS = false;
  const setStamps = (on) => { STAMPS = !!on; };
  const stampAddress = (programId, coinMint, owner) => pda([enc.encode("stamp"), coinMint.toBytes(), owner.toBytes()], programId);
  const stampKeys = (programId, coinMint, owner, withVault) => (STAMPS ? [meta(stampAddress(programId, coinMint, owner), withVault)].concat(withVault ? [meta(stampAddress(programId, coinMint, marketAddress(programId, coinMint)))] : [], [meta(programId)]) : []);
  const hookProgram = () => HOOK;
  const coinTokenProgram = () => (HOOK ? TOKEN_2022 : TOKEN_PROGRAM);
  /* Metaplex Token Metadata: where wallets and explorers read a token's name, ticker and picture link. */
  const METADATA_PROGRAM = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
  const MAX_METADATA_URI = 200;
  const enc = new TextEncoder(), dec = new TextDecoder();

  /* ---------- the model, as in solana/crates/jisr-math (every formula and rounding is the same) ---------- */
  const COIN = 1000000n, COIN_DECIMALS = 6;
  const TOTAL_SUPPLY = 1000000000n * COIN, SALE_SUPPLY = 800000000n * COIN, CURVE_SUPPLY = 200000000n * COIN;
  const CURVE_MAX = 190000000n * COIN, MAX_WALLET = 25000000n * COIN;
  const BPS = 10000n, PRICE_SCALE = 10n ** 18n;
  // The fee a program charges: 1.25% (0.30% creator, 0.50% launchpad, 0.45% reserve) for the program in this
  // repository; deployments made before 3 December 2026 charge 5% (1%, 2%, 2%). Pages set it per deployment.
  let FEE_BPS = 125n, CREATOR_BPS = 30n, PLATFORM_BPS = 50n;
  const setFees = (bps) => { if (Number(bps) === 500) { FEE_BPS = 500n; CREATOR_BPS = 100n; PLATFORM_BPS = 200n; } else { FEE_BPS = 125n; CREATOR_BPS = 30n; PLATFORM_BPS = 50n; } };
  /* The fee in force from a program's settings (deployment 15 on): the promotion until it ends, else the base fee. */
  const feesFromConfig = (cfg, nowSec) => { if (!cfg || !cfg.fees) return null; const f = cfg.promo && (nowSec || Math.floor(Date.now() / 1000)) < cfg.promo.ends ? cfg.promo : cfg.fees; return f; };
  const setFeeParts = (c, p, r) => { CREATOR_BPS = BigInt(c); PLATFORM_BPS = BigInt(p); FEE_BPS = BigInt(c + p + r); };
  const feeBps = () => Number(FEE_BPS);
  const U64_MAX = 2n ** 64n - 1n;
  const mulDiv = (a, b, d, up) => { const p = a * b, q = p / d; return up && p % d !== 0n ? q + 1n : q; };
  const u64 = (v) => { if (v < 0n || v > U64_MAX) throw new Error("Overflow"); return v; };
  const floorValue = (m, coins, up) => u64(mulDiv(coins, m.floorPrice, PRICE_SCALE, up));
  /* Plan 3 programs (config curveVersion: 3) have a two-phase curve: fast for the first 100M coins, then a
     constant-product pool on the last 100M, up to 197M. Earlier programs have one curve up to 190M. */
  let VERSION = 1;
  const setCurveVersion = (v) => { VERSION = v === 3 ? 3 : 1; };
  const P1 = 100000000n * COIN, P1V = 103250000n * COIN, P1G = P1V - P1, P2 = CURVE_SUPPLY - P1;
  const curveMax = () => VERSION === 3 ? 197000000n * COIN : CURVE_MAX;
  function premium(m, s, up) {
    if (s === 0n) return 0n;
    if (VERSION !== 3) return u64(mulDiv(mulDiv(s, s, CURVE_SUPPLY - s, up), m.salePrice, PRICE_SCALE, up));
    if (s <= P1) return u64(mulDiv(mulDiv(s, s, P1V - s, up), m.salePrice, PRICE_SCALE, up));
    const t = s - P1, first = mulDiv(mulDiv(P1, P1, P1G, up), m.salePrice, PRICE_SCALE, up);
    const pool = mulDiv(mulDiv(mulDiv(t, P2, P2 - t, up), P1V, P1G, up), P1V, P1G, up);
    return u64(first + mulDiv(pool, m.salePrice, PRICE_SCALE, up) - mulDiv(t, m.salePrice, PRICE_SCALE, !up));
  }
  const outstanding = (m) => m.floorOut + m.curveOut;

  function currentPrice(m) {
    if (m.curveOut === 0n) return m.floorPrice;
    let scaled;
    if (VERSION !== 3) { const left = CURVE_SUPPLY - m.curveOut; scaled = mulDiv(mulDiv(m.salePrice, CURVE_SUPPLY, left, false), CURVE_SUPPLY, left, false); }
    else if (m.curveOut <= P1) { const left = P1V - m.curveOut; scaled = mulDiv(mulDiv(m.salePrice, P1V, left, false), P1V, left, false); }
    else { const left = CURVE_SUPPLY - m.curveOut, start = mulDiv(mulDiv(m.salePrice, P1V, P1G, false), P1V, P1G, false); scaled = mulDiv(mulDiv(start, P2, left, false), P2, left, false); }
    return m.floorPrice + scaled - m.salePrice;
  }
  function quoteBuy(m, coinsOut) {
    if (coinsOut <= 0n) throw new Error("ZeroAmount");
    const room = SALE_SUPPLY - m.floorOut, fromFloor = coinsOut < room ? coinsOut : room, fromCurve = coinsOut - fromFloor;
    const newCurve = m.curveOut + fromCurve;
    if (newCurve > curveMax()) throw new Error("SoldOut");
    const floorPart = floorValue(m, coinsOut, true);
    const premiumPart = fromCurve > 0n ? premium(m, newCurve, true) - premium(m, m.curveOut, false) : 0n;
    const base = floorPart + premiumPart;
    const total = u64(mulDiv(base, BPS, BPS - FEE_BPS, true));
    const creatorFee = total * CREATOR_BPS / BPS, platformFee = total * PLATFORM_BPS / BPS;
    return { fromFloor, fromCurve, floorPart, premiumPart, total, creatorFee, platformFee, communityFee: total - base - creatorFee - platformFee, fee: total - base };
  }
  function quoteSell(m, coinsIn) {
    if (coinsIn <= 0n) throw new Error("ZeroAmount");
    const fromCurve = coinsIn < m.curveOut ? coinsIn : m.curveOut, fromFloor = coinsIn - fromCurve;
    if (fromFloor > m.floorOut) throw new Error("NotOutstanding");
    const floorPart = floorValue(m, coinsIn, false);
    let premiumPart = 0n;
    if (fromCurve > 0n) {
      const high = premium(m, m.curveOut, false), low = premium(m, m.curveOut - fromCurve, true);
      premiumPart = high > low ? high - low : 0n;
      if (premiumPart > m.premiumReserve) premiumPart = m.premiumReserve;
    }
    const gross = floorPart + premiumPart;
    const creatorFee = gross * CREATOR_BPS / BPS, platformFee = gross * PLATFORM_BPS / BPS, communityFee = gross * (FEE_BPS - CREATOR_BPS - PLATFORM_BPS) / BPS;
    return { fromCurve, fromFloor, floorPart, premiumPart, gross, creatorFee, platformFee, communityFee, fee: creatorFee + platformFee + communityFee, net: gross - creatorFee - platformFee - communityFee };
  }
  /* Protection (plan 2): a buy with `bps` (0, 3000, 5000 or 7000) of the money set aside in the buyer's
     name. Mirrors jisr-math quote_buy_protected: nothing is set aside on a buy that takes no coin from the curve. */
  function quoteBuyProtected(m, coinsOut, bps) {
    const q = quoteBuy(m, coinsOut), b = BigInt(bps || 0);
    if (b === 0n || q.fromCurve === 0n) return Object.assign(q, { kept: 0n });
    const base = q.floorPart + q.premiumPart, kept = base * b / (BPS - b), total = u64(mulDiv(base + kept, BPS, BPS - FEE_BPS, true));
    const creatorFee = total * CREATOR_BPS / BPS, platformFee = total * PLATFORM_BPS / BPS;
    return Object.assign(q, { kept, total, creatorFee, platformFee, communityFee: total - base - kept - creatorFee - platformFee, fee: total - base - kept });
  }
  /* How far a buy of `coins` moves the price of the next coin, as a fraction (0.08 = 8%). */
  function buyImpact(m, coins) {
    const q = quoteBuy(m, coins), before = currentPrice(m);
    const after = currentPrice(Object.assign({}, m, { curveOut: m.curveOut + q.fromCurve, floorOut: m.floorOut + q.fromFloor }));
    return before > 0n ? Number((after - before) * 1000000n / before) / 1e6 : 0;
  }
  /* A trading bot can buy just before a large buy and sell right after it. Its two trades cost it about 10% in
     fees, so it gains only when the buy moves the price by more than that. The number of equal parts that keeps
     each part's move under `maxImpact` (default 8%), bought one after another; 1 when the buy is small enough. */
  function safeParts(m, coins, maxImpact) {
    const lim = maxImpact || 0.08;
    let n = 1, mm = Object.assign({}, m);
    for (; n <= 64; n++) {
      let ok = true, left = coins; mm = Object.assign({}, m);
      for (let i = n; i > 0; i--) {
        const part = left / BigInt(i); if (buyImpact(mm, part) > lim) { ok = false; break; }
        const q = quoteBuy(mm, part); mm = Object.assign({}, mm, { curveOut: mm.curveOut + q.fromCurve, floorOut: mm.floorOut + q.fromFloor }); left -= part;
      }
      if (ok) return n;
    }
    return n;
  }
  /* What a holder gets back from `kept` on selling `coinsIn` of the `held` coins they hold: the same share. */
  const protectionReturn = (kept, coinsIn, held) => kept === 0n || held === 0n ? 0n : coinsIn >= held ? kept : kept * coinsIn / held;
  /* The most coins a budget buys, and the most a wallet holding `held` may still take. Whole base units. */
  function coinsForBudget(m, budget, held, bps) {
    // a buy that sets money aside (plan 2) is outside the 2.5% wallet limit
    if (bps) { const c = coinsForBudgetUpTo(m, budget, SALE_SUPPLY - m.floorOut + curveMax() - m.curveOut, bps); if (c > 0n && quoteBuyProtected(m, c, bps).kept > 0n) return c; }
    return coinsForBudgetUpTo(m, budget, MAX_WALLET - (held || 0n), bps);
  }
  function coinsForBudgetUpTo(m, budget, limit, bps) {
    let hi = limit;
    const left = SALE_SUPPLY - m.floorOut + curveMax() - m.curveOut;
    if (left < hi) hi = left;
    if (hi <= 0n || budget <= 0n) return 0n;
    const cost = (c) => (bps ? quoteBuyProtected(m, c, bps) : quoteBuy(m, c)).total;
    if (cost(hi) <= budget) return hi;
    let lo = 0n;
    while (hi - lo > 1n) { const mid = (lo + hi) / 2n; if (cost(mid) <= budget) lo = mid; else hi = mid; }
    return lo;
  }
  /* What the whole supply is worth at a price, in stablecoin base units. */
  const marketCap = (price) => price * TOTAL_SUPPLY / PRICE_SCALE;

  /* ---------- addresses ---------- */
  const pda = (seeds, programId) => PublicKey.findProgramAddressSync(seeds, programId)[0];
  const le8 = (v) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(v), true); return b; };
  const configAddress = (programId) => pda([enc.encode("config")], programId);
  const coinMintAddress = (programId, index) => pda([enc.encode("coin"), le8(index)], programId);
  const marketAddress = (programId, coinMint) => pda([enc.encode("market"), coinMint.toBytes()], programId);
  const metadataAddress = (coinMint) => pda([enc.encode("metadata"), METADATA_PROGRAM.toBytes(), coinMint.toBytes()], METADATA_PROGRAM);
  /* The link written into a coin's wallet metadata: the metadata address, then the market's address and
     ".json". Whatever answers there returns the coin's name, picture and links: either files published
     with the site (scripts/build-metadata.js) or the small service in metadata-service/worker.mjs.
     With no address the link is empty, and wallets show the name and ticker without a picture. */
  const metadataUri = (base, market) => base ? String(base).replace(/\/+$/, "") + "/" + market.toBase58() + ".json" : "";
  /* A wallet's one standard token account for a mint. `owner` may be a program address (the market's vaults). */
  const protectionAddress = (programId, market, owner) => pda([enc.encode("protect"), market.toBytes(), owner.toBytes()], programId);
  /* The money `owner` has set aside on a coin (plan 2). 0 when they never protected a buy there. */
  async function getProtection(conn, programId, coinMint, owner) {
    const info = await conn.getAccountInfo(protectionAddress(programId, marketAddress(programId, coinMint), owner));
    if (!info || !info.owner.equals(programId)) return 0n;
    try { return decodeProtection(info.data).amount; } catch (_) { return 0n; }
  }
  /* The same account in full: the money set aside and the coins already bought with it by re-inject. */
  async function getProtectionAccount(conn, programId, coinMint, owner) {
    const info = await conn.getAccountInfo(protectionAddress(programId, marketAddress(programId, coinMint), owner));
    if (!info || !info.owner.equals(programId)) return { amount: 0n, reinjected: 0n };
    try { const p = decodeProtection(info.data); return { amount: p.amount, reinjected: p.reinjected }; } catch (_) { return { amount: 0n, reinjected: 0n }; }
  }
  const ata = (owner, mint, tokenProgram) => pda([owner.toBytes(), (tokenProgram || TOKEN_PROGRAM).toBytes(), mint.toBytes()], ATA_PROGRAM);
  /* A wallet's account for a coin (Token-2022 when the program has the transfer hook). */
  const coinAta = (owner, coinMint) => ata(owner, coinMint, coinTokenProgram());
  /* The coin's list of extra accounts for the transfer check. */
  const extraMetasAddress = (coinMint) => pda([enc.encode("extra-account-metas"), coinMint.toBytes()], HOOK);

  /* ---------- reading accounts ---------- */
  const DISC = {
    initialize: [175, 175, 109, 31, 13, 152, 155, 237], set_platform_wallet: [148, 153, 158, 72, 12, 69, 43, 12],
    propose_admin: [121, 214, 199, 212, 87, 39, 117, 234], set_fees: [137, 178, 49, 58, 0, 245, 242, 190], set_promotion: [143, 85, 122, 50, 110, 153, 239, 102], accept_admin: [112, 42, 45, 90, 116, 181, 13, 170],
    create_coin: [208, 85, 34, 37, 235, 182, 111, 78], buy: [102, 6, 61, 18, 1, 218, 235, 234], sell: [51, 230, 133, 164, 1, 127, 131, 173],
    claim_creator_fees: [0, 23, 125, 234, 156, 118, 134, 89], sweep_platform_fees: [190, 168, 25, 182, 75, 123, 135, 189], reinforce: [254, 170, 163, 213, 240, 38, 189, 205],
    buy_protected: [7, 97, 46, 240, 88, 144, 191, 88], sell_protected: [33, 1, 6, 27, 110, 5, 98, 127], reclaim_protection: [64, 14, 172, 171, 78, 11, 194, 60], reinject: [227, 120, 98, 144, 13, 97, 94, 130],
    lane_order_buy: [168, 113, 167, 60, 92, 47, 83, 21], lane_order_sell: [129, 135, 103, 77, 130, 206, 103, 241], lane_settle: [78, 127, 137, 197, 254, 5, 93, 107],
    lane_claim: [171, 20, 65, 194, 193, 230, 184, 209], lane_withdraw: [248, 15, 101, 53, 162, 173, 44, 48],
    LaneBatch: [39, 39, 177, 119, 4, 84, 144, 121], LaneAccount: [157, 252, 80, 14, 250, 113, 49, 121],
    Config: [155, 12, 170, 224, 30, 250, 204, 130], Market: [219, 190, 213, 55, 0, 227, 198, 154], Protection: [41, 63, 154, 141, 26, 157, 118, 214]
  };
  function reader(data, name) {
    const u8 = data instanceof Uint8Array ? data : new Uint8Array(data), view = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    if (u8.length < 8 || !DISC[name].every((b, i) => u8[i] === b)) throw new Error("Not a " + name + " account");
    let o = 8;
    const r = {
      key: () => { const k = new PublicKey(u8.slice(o, o + 32)); o += 32; return k; },
      u8: () => u8[o++],
      u64: () => { const v = view.getBigUint64(o, true); o += 8; return v; },
      i64: () => { const v = view.getBigInt64(o, true); o += 8; return v; },
      u128: () => { const lo = view.getBigUint64(o, true), hi = view.getBigUint64(o + 8, true); o += 16; return (hi << 64n) | lo; },
      left: () => u8.length - o,
      str: () => { const n = view.getUint32(o, true); o += 4; if (o + n > u8.length) throw new Error("Bad text length"); const s = dec.decode(u8.slice(o, o + n)); o += n; return s; }
    };
    return r;
  }
  function decodeConfig(data) {
    const r = reader(data, "Config");
    const c = { admin: r.key(), pendingAdmin: r.key(), platformWallet: r.key(), stableMint: r.key(), salePrice: r.u128(), coinCount: r.u64(), bump: r.u8() };
    // the fee set by the admin (programs from deployment 15 on); older configs end before it
    if (r.left() >= 6 + 6 + 8) {
      const u16 = () => Number(r.u8()) | (Number(r.u8()) << 8);
      c.fees = { creator: u16(), platform: u16(), reserve: u16() };
      c.promo = { creator: u16(), platform: u16(), reserve: u16(), ends: Number(r.i64()) };
    }
    return c;
  }
  function decodeMarket(data) {
    const r = reader(data, "Market");
    return {
      creator: r.key(), coinMint: r.key(), index: r.u64(), salePrice: r.u128(), floorPrice: r.u128(), floorOut: r.u64(), curveOut: r.u64(),
      floorReserve: r.u64(), premiumReserve: r.u64(), creatorFees: r.u64(), platformFees: r.u64(), graduated: r.u8() !== 0, bump: r.u8(),
      name: r.str(), symbol: r.str(), uri: r.str(),
      // added with protection (plan 2); markets of older program builds end before it
      protectedTotal: r.left() >= 8 ? r.u64() : 0n,
      // launch rules for the creator's wallet (programs from deployment 11 on): launch time, coins bought, sold
      launchedAt: r.left() >= 8 ? r.i64() : null, creatorBought: r.left() >= 8 ? r.u64() : 0n, creatorSold: r.left() >= 8 ? r.u64() : 0n
    };
  }
  function decodeProtection(data) {
    const r = reader(data, "Protection");
    const p = { owner: r.key(), market: r.key(), amount: r.u64(), bump: r.u8() };
    // coins bought by re-inject so far (builds that have re-inject); older accounts end before it
    p.reinjected = r.left() >= 8 ? r.u64() : 0n;
    return p;
  }
  /* Token account: the amount is the 8 bytes at offset 64. A missing account holds nothing. */
  const tokenAmount = (info) => info && info.data && info.data.length >= 72 ? new DataView(info.data.buffer, info.data.byteOffset, info.data.byteLength).getBigUint64(64, true) : 0n;
  /* Mint: decimals is the byte at offset 44; the mint authority is at 4..36 when the 4 bytes before it are 1. */
  function decodeMint(info) {
    if (!info || !info.data || info.data.length < 82 || !(info.owner.equals(TOKEN_PROGRAM) || info.owner.equals(TOKEN_2022))) return null;
    const d = info.data, v = new DataView(d.buffer, d.byteOffset, d.byteLength);
    return { authority: v.getUint32(0, true) === 1 ? new PublicKey(d.slice(4, 36)) : null, decimals: d[44], supply: v.getBigUint64(36, true) };
  }

  /* Token-2022 coins keep their metadata in the mint itself (the TokenMetadata extension, type 19). Same shape as
     decodeMetadata; isMutable is false once the update authority is removed. Null when the mint has none. */
  function decodeTokenMetadata(info) {
    if (!info || !info.owner.equals(TOKEN_2022) || info.data.length < 170) return null;
    const d = info.data, v = new DataView(d.buffer, d.byteOffset, d.byteLength);
    for (let o = 166; o + 4 <= d.length;) {
      const type = v.getUint16(o, true), len = v.getUint16(o + 2, true), start = o + 4;
      if (type === 19) {
        let p = start;
        const ua = d.slice(p, p + 32); p += 32;
        const mint = new PublicKey(d.slice(p, p + 32)); p += 32;
        const str = () => { const n = v.getUint32(p, true); const t = dec.decode(d.slice(p + 4, p + 4 + n)); p += 4 + n; return t; };
        const name = str(), symbol = str(), uri = str();
        const updateAuthority = ua.every((b) => b === 0) ? null : new PublicKey(ua);
        return { name, symbol, uri, mint, updateAuthority, isMutable: updateAuthority !== null, sellerFee: 0, hasCreators: false };
      }
      if (type === 0) break;
      o = start + len;
    }
    return null;
  }
  /* What wallets show for a coin, whichever kind it is: Token-2022 metadata in the mint, or a Metaplex account. */
  async function getCoinMetadata(conn, coinMint) {
    const mintInfo = await conn.getAccountInfo(coinMint);
    if (mintInfo && mintInfo.owner.equals(TOKEN_2022)) return Object.assign({ address: coinMint }, decodeTokenMetadata(mintInfo) || { missing: true });
    const addr = metadataAddress(coinMint), md = decodeMetadata(await conn.getAccountInfo(addr));
    return md ? Object.assign({ address: addr }, md) : { address: addr, missing: true };
  }
  /* A coin's Metaplex metadata account: what wallets show. Null if the account is missing or is not one. */
  function decodeMetadata(info) {
    if (!info || !info.owner.equals(METADATA_PROGRAM) || info.data.length < 80 || info.data[0] !== 4) return null;
    const d = info.data, v = new DataView(d.buffer, d.byteOffset, d.byteLength);
    let o = 65;
    const str = () => { const n = v.getUint32(o, true); const t = dec.decode(d.slice(o + 4, o + 4 + n)); o += 4 + n; return t.replace(/\0+$/, ""); };
    const name = str(), symbol = str(), uri = str(), sellerFee = v.getUint16(o, true), hasCreators = d[o + 2] !== 0;
    // with no creators the next two bytes are "primary sale happened" and "is mutable"
    return { updateAuthority: new PublicKey(d.slice(1, 33)), mint: new PublicKey(d.slice(33, 65)), name, symbol, uri, sellerFee, hasCreators, isMutable: hasCreators ? null : d[o + 4] !== 0 };
  }

  async function getConfig(conn, programId) {
    const info = await conn.getAccountInfo(configAddress(programId));
    return info ? decodeConfig(info.data) : null;
  }
  /* Markets by coin number, newest first: `count` coins ending at number `upTo` (exclusive). */
  async function getMarkets(conn, programId, upTo, count) {
    const idx = [];
    for (let i = Number(upTo) - 1; i >= 0 && idx.length < count; i--) idx.push(i);
    const addrs = idx.map((i) => marketAddress(programId, coinMintAddress(programId, i)));
    const out = [];
    for (let k = 0; k < addrs.length; k += 100) {
      const infos = await conn.getMultipleAccountsInfo(addrs.slice(k, k + 100));
      infos.forEach((info, j) => { if (info) { const m = decodeMarket(info.data); m.address = addrs[k + j]; out.push(m); } });
    }
    return out;
  }
  async function getMarket(conn, programId, coinMint) {
    const address = marketAddress(programId, coinMint), info = await conn.getAccountInfo(address);
    if (!info) return null;
    const m = decodeMarket(info.data); m.address = address; return m;
  }
  /* A wallet's balances of the stablecoin and of one coin (either may be absent). */
  async function getBalances(conn, owner, stableMint, coinMint) {
    const keys = [ata(owner, stableMint)].concat(coinMint ? [coinAta(owner, coinMint)] : []);
    const infos = await conn.getMultipleAccountsInfo(keys);
    return { stable: tokenAmount(infos[0]), coin: coinMint ? tokenAmount(infos[1]) : 0n };
  }

  /* ---------- building instructions ---------- */
  const meta = (pubkey, isWritable, isSigner) => ({ pubkey, isWritable: !!isWritable, isSigner: !!isSigner });
  function bytes(parts) {
    let n = 0; for (const p of parts) n += p.length;
    const out = new Uint8Array(n); let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }
  const text = (s) => { const b = enc.encode(s), l = new Uint8Array(4); new DataView(l.buffer).setUint32(0, b.length, true); return bytes([l, b]); };
  const ix = (programId, name, keys, args) => new TransactionInstruction({ programId, keys, data: bytes([Uint8Array.from(DISC[name])].concat(args || [])) });

  /* Create the wallet's token account for a mint if it does not exist yet. Safe to include every time. */
  const ensureAtaIx = (payer, owner, mint, tokenProgram) => new TransactionInstruction({
    programId: ATA_PROGRAM, data: Uint8Array.from([1]),
    keys: [meta(payer, true, true), meta(ata(owner, mint, tokenProgram), true), meta(owner), meta(mint), meta(SystemProgram.programId), meta(tokenProgram || TOKEN_PROGRAM)]
  });
  const ensureCoinAtaIx = (payer, owner, coinMint) => ensureAtaIx(payer, owner, coinMint, coinTokenProgram());
  /* The accounts the program needs to move a coin through the transfer check (none for earlier builds). */
  const hookKeys = (coinMint) => (HOOK ? [meta(TOKEN_2022), meta(coinMint), meta(HOOK), meta(extraMetasAddress(coinMint))] : []);

  function initializeIx(programId, admin, stableMint, platformWallet) {
    return ix(programId, "initialize", [meta(admin, true, true), meta(configAddress(programId), true), meta(stableMint), meta(SystemProgram.programId)], [platformWallet.toBytes()]);
  }
  /* Admin only: the fee (creator, launchpad, floor reserve, in basis points; never above 2% in total), and a promotion until `ends`. */
  const le2 = (v) => Uint8Array.of(v & 255, (v >> 8) & 255);
  function setFeesIx(programId, admin, c, p, r) {
    return ix(programId, "set_fees", [meta(admin, false, true), meta(configAddress(programId), true)], [le2(c), le2(p), le2(r)]);
  }
  function setPromotionIx(programId, admin, c, p, r, ends) {
    return ix(programId, "set_promotion", [meta(admin, false, true), meta(configAddress(programId), true)], [le2(c), le2(p), le2(r), le8(BigInt.asUintN(64, BigInt(ends)))]);
  }
  function setPlatformWalletIx(programId, admin, newWallet) {
    return ix(programId, "set_platform_wallet", [meta(admin, false, true), meta(configAddress(programId), true)], [newWallet.toBytes()]);
  }
  /* Handing the admin role on takes two steps: the admin names the next one, and that wallet accepts. */
  function proposeAdminIx(programId, admin, newAdmin) {
    return ix(programId, "propose_admin", [meta(admin, false, true), meta(configAddress(programId), true)], [newAdmin.toBytes()]);
  }
  function acceptAdminIx(programId, newAdmin) {
    return ix(programId, "accept_admin", [meta(newAdmin, false, true), meta(configAddress(programId), true)]);
  }
  /* Launch coin number `index` (the config's current coin count). Returns the instructions and the new addresses.
     `metadataLink` is the link for the coin's wallet metadata (see metadataUri); "" writes the name and ticker
     with no link; null writes no wallet metadata at all, so the Metaplex program is not called.
     Leave it out (undefined) only for the first devnet build, which had no such step and takes one argument less. */
  function createCoinIxs(programId, creator, stableMint, index, name, symbol, uri, metadataLink) {
    const coinMint = coinMintAddress(programId, index), market = marketAddress(programId, coinMint), withMeta = metadataLink !== undefined || !!HOOK;
    return {
      coinMint, market, metadata: metadataAddress(coinMint),
      ixs: [
        ComputeBudgetProgram.setComputeUnitLimit({ units: 400000 }),
        ix(programId, "create_coin", [
          meta(creator, true, true), meta(configAddress(programId), true), meta(stableMint), meta(coinMint, true), meta(market, true),
          meta(coinAta(market, coinMint), true), meta(ata(market, stableMint), true), meta(TOKEN_PROGRAM)
        ].concat(HOOK ? [meta(TOKEN_2022)] : [], [meta(ATA_PROGRAM), meta(SystemProgram.programId)], HOOK ? [meta(HOOK), meta(extraMetasAddress(coinMint), true)] : [], withMeta && !HOOK ? [meta(metadataAddress(coinMint), true), meta(METADATA_PROGRAM)] : []),
        [text(name), text(symbol), text(uri)].concat(!withMeta ? [] : metadataLink == null ? [Uint8Array.from([0])] : [Uint8Array.from([1]), text(metadataLink)]))
      ]
    };
  }
  /* Buy exactly `coinsOut`, paying at most `maxStableIn`. Includes creating the buyer's coin account. */
  function buyIxs(programId, buyer, stableMint, coinMint, coinsOut, maxStableIn) {
    const market = marketAddress(programId, coinMint);
    return [
      ensureCoinAtaIx(buyer, buyer, coinMint),
      ix(programId, "buy", [
        meta(buyer, STAMPS, true), meta(configAddress(programId)), meta(market, true), meta(coinAta(market, coinMint), true), meta(ata(market, stableMint), true),
        meta(ata(buyer, stableMint), true), meta(coinAta(buyer, coinMint), true)
      ].concat(hookKeys(coinMint), [meta(TOKEN_PROGRAM)], stampKeys(programId, coinMint, buyer, true), STAMPS ? [meta(SystemProgram.programId)] : []), [le8(coinsOut), le8(maxStableIn)])
    ];
  }
  /* Sell `coinsIn` for at least `minStableOut`, paid to the seller's own stablecoin account (created if missing). */
  function sellIxs(programId, seller, stableMint, coinMint, coinsIn, minStableOut) {
    const market = marketAddress(programId, coinMint);
    return [
      ensureAtaIx(seller, seller, stableMint),
      ix(programId, "sell", [
        meta(seller, false, true), meta(configAddress(programId)), meta(market, true), meta(coinAta(market, coinMint), true), meta(ata(market, stableMint), true),
        meta(coinAta(seller, coinMint), true), meta(ata(seller, stableMint), true)
      ].concat(hookKeys(coinMint), [meta(TOKEN_PROGRAM)], stampKeys(programId, coinMint, seller, false)), [le8(coinsIn), le8(minStableOut)])
    ];
  }
  /* Plan 2: buy with `bps` of the money set aside in the buyer's name. */
  function buyProtectedIxs(programId, buyer, stableMint, coinMint, coinsOut, bps, maxStableIn) {
    const market = marketAddress(programId, coinMint);
    return [
      ensureCoinAtaIx(buyer, buyer, coinMint),
      ix(programId, "buy_protected", [
        meta(buyer, true, true), meta(configAddress(programId)), meta(market, true), meta(protectionAddress(programId, market, buyer), true),
        meta(coinAta(market, coinMint), true), meta(ata(market, stableMint), true), meta(ata(buyer, stableMint), true), meta(coinAta(buyer, coinMint), true)
      ].concat(hookKeys(coinMint), [meta(TOKEN_PROGRAM), meta(SystemProgram.programId)], stampKeys(programId, coinMint, buyer, true)), [le8(coinsOut), le8(bps), le8(maxStableIn)])
    ];
  }
  /* Plan 2: sell and receive, with the sale, the seller's share of the money set aside in their name. */
  function sellProtectedIxs(programId, seller, stableMint, coinMint, coinsIn, minStableOut) {
    const market = marketAddress(programId, coinMint);
    return [
      ensureAtaIx(seller, seller, stableMint),
      ix(programId, "sell_protected", [
        meta(seller, true, true), meta(configAddress(programId)), meta(market, true), meta(protectionAddress(programId, market, seller), true),
        meta(coinAta(market, coinMint), true), meta(ata(market, stableMint), true), meta(coinAta(seller, coinMint), true), meta(ata(seller, stableMint), true)
      ].concat(hookKeys(coinMint), [meta(TOKEN_PROGRAM)], stampKeys(programId, coinMint, seller, false)), [le8(coinsIn), le8(minStableOut)])
    ];
  }
  /* Re-inject: buy `coinsOut` coins with money already set aside in the buyer's name. A normal buy at the current
     price with the normal fee; no stablecoin moves. `maxProtectedIn` is the most set-aside money to spend. */
  function reinjectIxs(programId, buyer, coinMint, coinsOut, maxProtectedIn) {
    const market = marketAddress(programId, coinMint);
    return [
      ensureCoinAtaIx(buyer, buyer, coinMint),
      ix(programId, "reinject", [
        meta(buyer, true, true), meta(configAddress(programId)), meta(market, true), meta(protectionAddress(programId, market, buyer), true),
        meta(coinAta(market, coinMint), true), meta(coinAta(buyer, coinMint), true)
      ].concat(hookKeys(coinMint), [meta(SystemProgram.programId)], stampKeys(programId, coinMint, buyer, true)), [le8(coinsOut), le8(maxProtectedIn)])
    ];
  }
  /* The most coins a re-inject of `budget` buys: a plain buy, and at most 2.5% of supply over the life of the
     protection account (`reinjected` is what was bought this way before). */
  const reinjectCoins = (m, budget, reinjected) => coinsForBudgetUpTo(m, budget, MAX_WALLET - (reinjected || 0n), 0);
  /* Plan 2: take back everything set aside, once the wallet holds none of the coin. */
  function reclaimProtectionIxs(programId, owner, stableMint, coinMint) {
    const market = marketAddress(programId, coinMint);
    return [
      ensureAtaIx(owner, owner, stableMint),
      ix(programId, "reclaim_protection", [
        meta(owner, true, true), meta(configAddress(programId)), meta(market, true), meta(protectionAddress(programId, market, owner), true),
        meta(coinAta(owner, coinMint))
      ].concat(HOOK ? [meta(TOKEN_2022)] : [], [meta(ata(market, stableMint), true), meta(ata(owner, stableMint), true), meta(TOKEN_PROGRAM)]))
    ];
  }
  /* ---------- the fair lane (batches; builds that have it) ---------- */
  const LANE_WINDOW = 120, LANE_MAX = 25;
  const laneBatchAddress = (programId, market, id) => pda([enc.encode("lane"), market.toBytes(), le8(id)], programId);
  const laneVaultAddress = (programId, market) => pda([enc.encode("lane_vault"), market.toBytes()], programId);
  const laneAccountAddress = (programId, market, owner) => pda([enc.encode("lane_account"), market.toBytes(), owner.toBytes()], programId);
  const laneBatchNow = (unixSecs) => Math.floor(unixSecs / LANE_WINDOW);
  /* A batch as stored (zero-copy layout): orders per side, the price, which orders were filled and claimed, whether settled. */
  function decodeLaneBatch(data) {
    const u8 = data instanceof Uint8Array ? data : new Uint8Array(data), v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    if (u8.length < 8 || !DISC.LaneBatch.every((b, i) => u8[i] === b)) throw new Error("Not a LaneBatch account");
    let o = 8;
    const market = new PublicKey(u8.slice(o, o + 32)); o += 32;
    const id = v.getBigUint64(o, true); o += 8;
    const slots = () => { const out = []; for (let i = 0; i < LANE_MAX; i++) { out.push({ owner: new PublicKey(u8.slice(o, o + 32)), coins: v.getBigUint64(o + 32, true), limit: v.getBigUint64(o + 40, true) }); o += 48; } return out; };
    const buys = slots(), sells = slots();
    const u128 = () => { const lo = v.getBigUint64(o, true), hi = v.getBigUint64(o + 8, true); o += 16; return (hi << 64n) + lo; };
    const buyNum = u128(), sellNum = u128(), den = u128();
    const filledBuys = v.getUint32(o, true), filledSells = v.getUint32(o + 4, true), claimedBuys = v.getUint32(o + 8, true), claimedSells = v.getUint32(o + 12, true); o += 16;
    const nBuys = u8[o], nSells = u8[o + 1], settled = u8[o + 2] === 1;
    return { market, id, buys: buys.slice(0, nBuys), sells: sells.slice(0, nSells), settled, filledBuys, filledSells, claimedBuys, claimedSells, buyNum, sellNum, den };
  }
  function decodeLaneAccount(data) {
    const u8 = data instanceof Uint8Array ? data : new Uint8Array(data), v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    if (u8.length < 8 || !DISC.LaneAccount.every((b, i) => u8[i] === b)) throw new Error("Not a LaneAccount account");
    return { market: new PublicKey(u8.slice(8, 40)), owner: new PublicKey(u8.slice(40, 72)), stableOwed: v.getBigUint64(72, true), coinsOwed: v.getBigUint64(80, true) };
  }
  /* The owner of the order a new one would push out of a full side (the smallest; the latest among equals), or the trader. */
  function laneDisplaced(batch, buy, trader) {
    const side = batch ? (buy ? batch.buys : batch.sells) : [];
    if (side.length < LANE_MAX) return trader;
    const size = (s) => (buy ? s.limit : s.coins);
    let small = 0;
    for (let i = 1; i < side.length; i++) if (size(side[i]) <= size(side[small])) small = i;
    return side[small].owner;
  }
  const SYSVAR_RENT = new PublicKey("SysvarRent111111111111111111111111111111111");
  /* Order to buy `coins` in batch `id`, depositing `maxStable` (the most it pays; the rest comes back). */
  function laneOrderBuyIxs(programId, owner, stableMint, coinMint, id, coins, maxStable, displaced) {
    const market = marketAddress(programId, coinMint);
    return [ix(programId, "lane_order_buy", [
      meta(owner, true, true), meta(configAddress(programId)), meta(market), meta(laneBatchAddress(programId, market, id), true), meta(laneAccountAddress(programId, market, displaced || owner), true),
      meta(laneVaultAddress(programId, market), true), meta(stableMint), meta(ata(owner, stableMint), true), meta(TOKEN_PROGRAM), meta(SystemProgram.programId), meta(SYSVAR_RENT)
    ], [le8(id), le8(coins), le8(maxStable), (displaced || owner).toBytes()])];
  }
  /* Order to sell `coins` in batch `id`, for at least `minStable` (the coins are deposited now). */
  function laneOrderSellIxs(programId, owner, coinMint, id, coins, minStable, displaced) {
    const market = marketAddress(programId, coinMint);
    return [ix(programId, "lane_order_sell", [
      meta(owner, true, true), meta(configAddress(programId)), meta(market), meta(laneBatchAddress(programId, market, id), true), meta(laneAccountAddress(programId, market, displaced || owner), true),
      meta(coinAta(market, coinMint), true), meta(coinAta(owner, coinMint), true), meta(TOKEN_2022), meta(coinMint), meta(HOOK), meta(extraMetasAddress(coinMint)),
      meta(stampAddress(programId, coinMint, owner)), meta(programId), meta(SystemProgram.programId)
    ], [le8(id), le8(coins), le8(minStable), (displaced || owner).toBytes()])];
  }
  /* Settle a closed batch (anyone may). */
  function laneSettleIxs(programId, stableMint, coinMint, id) {
    const market = marketAddress(programId, coinMint);
    return [
      ComputeBudgetProgram.setComputeUnitLimit({ units: 1400000 }),
      ix(programId, "lane_settle", [meta(configAddress(programId)), meta(market, true), meta(laneBatchAddress(programId, market, id), true), meta(laneVaultAddress(programId, market), true), meta(ata(market, stableMint), true), meta(TOKEN_PROGRAM)], [le8(id)])
    ];
  }
  const lanePayKeys = (programId, owner, stableMint, coinMint) => {
    const market = marketAddress(programId, coinMint);
    return [
      meta(owner, true, true), meta(configAddress(programId)), meta(market), meta(laneVaultAddress(programId, market), true), meta(ata(owner, stableMint), true),
      meta(coinAta(market, coinMint), true), meta(coinAta(owner, coinMint), true), meta(stampAddress(programId, coinMint, owner), true), meta(stampAddress(programId, coinMint, market)),
      meta(TOKEN_2022), meta(coinMint), meta(HOOK), meta(extraMetasAddress(coinMint)), meta(programId), meta(TOKEN_PROGRAM), meta(SystemProgram.programId)
    ];
  };
  /* Take one order's result from a settled batch: coins and change for a buy, money for a sell, or everything back. */
  function laneClaimIxs(programId, owner, stableMint, coinMint, id, buy, index) {
    const market = marketAddress(programId, coinMint);
    return [
      ensureAtaIx(owner, owner, stableMint), ensureCoinAtaIx(owner, owner, coinMint),
      ix(programId, "lane_claim", [meta(owner, false, true), meta(laneBatchAddress(programId, market, id), true)].concat(lanePayKeys(programId, owner, stableMint, coinMint)), [le8(id), Uint8Array.of(buy ? 1 : 0), Uint8Array.of(index)])
    ];
  }
  /* Take what orders pushed out by larger ones left in the wallet's lane account. */
  function laneWithdrawIxs(programId, owner, stableMint, coinMint) {
    const market = marketAddress(programId, coinMint);
    return [
      ensureAtaIx(owner, owner, stableMint), ensureCoinAtaIx(owner, owner, coinMint),
      ix(programId, "lane_withdraw", [meta(owner, false, true), meta(laneAccountAddress(programId, market, owner), true)].concat(lanePayKeys(programId, owner, stableMint, coinMint)))
    ];
  }

  /* Move coins from one wallet to another (TransferChecked), with the accounts the transfer check needs. */
  function coinTransferIx(programId, coinMint, fromOwner, toOwner, amount) {
    const d = new Uint8Array(10); d[0] = 12; new DataView(d.buffer).setBigUint64(1, BigInt(amount), true); d[9] = COIN_DECIMALS;
    const keys = [meta(coinAta(fromOwner, coinMint), true), meta(coinMint), meta(coinAta(toOwner, coinMint), true), meta(fromOwner, false, true)];
    if (HOOK) keys.push(meta(coinAta(marketAddress(programId, coinMint), coinMint)), meta(marketAddress(programId, coinMint)));
    if (HOOK && STAMPS) keys.push(meta(programId), meta(stampAddress(programId, coinMint, fromOwner)));
    if (HOOK) keys.push(meta(HOOK), meta(extraMetasAddress(coinMint)));
    return new TransactionInstruction({ programId: coinTokenProgram(), keys, data: d });
  }
  /* Pay the creator's fees to the creator, or the launchpad's fees to the platform wallet. Anyone may send these. */
  function payoutIxs(programId, payer, stableMint, coinMint, name, receiver) {
    const market = marketAddress(programId, coinMint);
    return [
      ensureAtaIx(payer, receiver, stableMint),
      ix(programId, name, [meta(configAddress(programId)), meta(market, true), meta(ata(market, stableMint), true), meta(ata(receiver, stableMint), true), meta(TOKEN_PROGRAM)])
    ];
  }
  const claimCreatorFeesIxs = (programId, payer, stableMint, coinMint, creator) => payoutIxs(programId, payer, stableMint, coinMint, "claim_creator_fees", creator);
  const sweepPlatformFeesIxs = (programId, payer, stableMint, coinMint, platformWallet) => payoutIxs(programId, payer, stableMint, coinMint, "sweep_platform_fees", platformWallet);
  /* Fee payouts to add to a trade, so that fees go out whenever anyone trades instead of waiting for
     someone to press Pay. Returns the payout instructions, for the creator and for the launchpad, that are
     certain to go through:
       - the trade itself earns that receiver a fee (`creatorDue`, `platformDue`), so there is something to pay;
       - the receiver's stablecoin account exists, is a token account, and is not frozen.
     Anything else is left out. A trade must never fail, or cost the trader more, because of a fee wallet:
     fees that are not paid out here stay in the coin's market, and the Pay buttons still work. */
  async function readyPayoutIxs(conn, programId, stableMint, coinMint, creator, platformWallet, creatorDue, platformDue) {
    const infos = await conn.getMultipleAccountsInfo([ata(creator, stableMint), ata(platformWallet, stableMint)]);
    // a token account is 165 bytes; byte 108 is its state: 1 in use, 2 frozen
    const ready = (info) => !!info && info.owner.equals(TOKEN_PROGRAM) && info.data.length >= 165 && info.data[108] === 1;
    const out = [];
    if (creatorDue && ready(infos[0])) out.push(payoutIxs(programId, creator, stableMint, coinMint, "claim_creator_fees", creator)[1]);
    if (platformDue && ready(infos[1])) out.push(payoutIxs(programId, platformWallet, stableMint, coinMint, "sweep_platform_fees", platformWallet)[1]);
    return out;
  }
  function reinforceIx(programId, stableMint, coinMint) {
    const market = marketAddress(programId, coinMint);
    return ix(programId, "reinforce", [meta(configAddress(programId)), meta(market, true), meta(ata(market, stableMint))]);
  }

  /* ---------- the test dollar (test networks only) ----------
     A token anyone can mint, for trying the launchpad with money that has no value. Its two keys are
     made from the fixed public phrases below on purpose: they are not secrets and guard nothing. */
  const TEST_DOLLAR = {
    decimals: 6,
    mintKey: () => Keypair.fromSeed(enc.encode("jisr-devnet-test-dollar-mint-001")),
    faucetKey: () => Keypair.fromSeed(enc.encode("jisr-devnet-test-dollar-faucet-1"))
  };
  /* Create the test dollar. Signers: the payer and TEST_DOLLAR.mintKey(). `rent` is the rent-exempt minimum for 82 bytes. */
  function createTestDollarIxs(payer, rent) {
    const mint = TEST_DOLLAR.mintKey().publicKey, authority = TEST_DOLLAR.faucetKey().publicKey;
    return [
      SystemProgram.createAccount({ fromPubkey: payer, newAccountPubkey: mint, lamports: rent, space: 82, programId: TOKEN_PROGRAM }),
      // InitializeMint2: decimals, mint authority, no freeze authority
      new TransactionInstruction({ programId: TOKEN_PROGRAM, keys: [meta(mint, true)], data: bytes([Uint8Array.from([20, TEST_DOLLAR.decimals]), authority.toBytes(), Uint8Array.from([0])]) })
    ];
  }
  /* Give `owner` some test dollars. Signers: the payer and TEST_DOLLAR.faucetKey(). */
  function testDollarFaucetIxs(payer, owner, amount) {
    const mint = TEST_DOLLAR.mintKey().publicKey, authority = TEST_DOLLAR.faucetKey().publicKey;
    return [
      ensureAtaIx(payer, owner, mint),
      new TransactionInstruction({ programId: TOKEN_PROGRAM, keys: [meta(mint, true), meta(ata(owner, mint), true), meta(authority, false, true)], data: bytes([Uint8Array.from([7]), le8(amount)]) })
    ];
  }

  /* ---------- coin details ----------
     The program keeps up to 400 bytes of text per coin. The page stores a small JSON there:
     d = description, i = picture link, p = a tiny picture (WebP, base64, no prefix), x / t / w = X, Telegram
     and website links. Read as untrusted text. */
  function packMeta(m) {
    const o = {};
    if (m.description) o.d = String(m.description);
    if (m.image) o.i = String(m.image);
    if (m.photo) o.p = String(m.photo);
    if (m.x) o.x = String(m.x);
    if (m.telegram) o.t = String(m.telegram);
    if (m.website) o.w = String(m.website);
    return Object.keys(o).length ? JSON.stringify(o) : "";
  }
  function unpackMeta(uri) {
    const link = (v) => typeof v === "string" && /^https:\/\/[^\s"'<>]{3,300}$/.test(v) ? v : "";
    let o = null;
    try { o = JSON.parse(uri); } catch (_) { /* not JSON: treat as a bare link */ }
    if (!o || typeof o !== "object") return { description: "", image: link(uri), x: "", telegram: "", website: "" };
    return { description: typeof o.d === "string" ? o.d.slice(0, 300) : "", image: link(o.i) || photoUrl(o.p), x: link(o.x), telegram: link(o.t), website: link(o.w) };
  }
  // a picture stored with the coin itself: plain base64 that starts like a WebP file ("RIFF....WEBP")
  function photoUrl(v) {
    return typeof v === "string" && v.length <= 400 && /^UklGR[A-Za-z0-9+/]+={0,2}$/.test(v) ? "data:image/webp;base64," + v : "";
  }
  const byteLength = (s) => enc.encode(s).length;

  return {
    TOKEN_PROGRAM, TOKEN_2022, ATA_PROGRAM, METADATA_PROGRAM, setHookProgram, setStamps, stampAddress, hookProgram, coinTokenProgram, coinAta, extraMetasAddress, ensureCoinAtaIx, coinTransferIx, decodeTokenMetadata, getCoinMetadata, MAX_METADATA_URI, COIN, COIN_DECIMALS, TOTAL_SUPPLY, SALE_SUPPLY, CURVE_SUPPLY, CURVE_MAX, MAX_WALLET, PRICE_SCALE, MAX_URI_BYTES: 400,
    quoteBuy, quoteBuyProtected, protectionReturn, buyImpact, safeParts, quoteSell, coinsForBudget, currentPrice, marketCap, outstanding,
    configAddress, coinMintAddress, marketAddress, protectionAddress, getProtection, getProtectionAccount, reinjectIxs, reinjectCoins, decodeProtection, metadataAddress, metadataUri, ata,
    decodeConfig, decodeMarket, decodeMint, decodeMetadata, tokenAmount, getConfig, getMarkets, getMarket, getBalances,
    LANE_WINDOW, LANE_MAX, laneBatchAddress, laneVaultAddress, laneAccountAddress, laneBatchNow, decodeLaneBatch, decodeLaneAccount, laneDisplaced, laneOrderBuyIxs, laneOrderSellIxs, laneSettleIxs, laneClaimIxs, laneWithdrawIxs,
    ensureAtaIx, initializeIx, setPlatformWalletIx, setFeesIx, setPromotionIx, proposeAdminIx, acceptAdminIx, createCoinIxs, buyIxs, sellIxs, buyProtectedIxs, sellProtectedIxs, reclaimProtectionIxs, claimCreatorFeesIxs, sweepPlatformFeesIxs, readyPayoutIxs, reinforceIx,
    TEST_DOLLAR, createTestDollarIxs, testDollarFaucetIxs, packMeta, unpackMeta, photoUrl, byteLength, setCurveVersion, curveMax, setFees, feeBps, setFeeParts, feesFromConfig
  };
});
