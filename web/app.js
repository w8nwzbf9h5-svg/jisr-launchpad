/* Landing Pad web app. No build step: plain script, ethers v6 from vendor/.
   Everything shown on screen is read from the chain. Nothing is stored on a server. */
(function () {
  "use strict";
  const { ethers } = window;
  const CFG = window.JISR_CONFIG;
  // Text helper: the site translator when it is loaded, plain {name} filling otherwise
  const tr = (window.JISR_I18N && window.JISR_I18N.t) || ((text, vars) => (vars ? text.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m)) : text));

  const E18 = 10n ** 18n, SCALE = 10n ** 36n, BPS = 10000n;
  const TOTAL = 1_000_000_000n * E18, SALE = 800_000_000n * E18, CURVE = 200_000_000n * E18, CURVE_MAX = 190_000_000n * E18;
  const MAX_WALLET = 25_000_000n * E18, CREATOR_MAX = 50_000_000n * E18;
  // Each market's own fee, read from the contract (1.25% on new markets, 5% on older ones); these are the fallback
  const FEE0 = 500n, CREATOR0 = 100n, PLATFORM0 = 200n;
  const FEE_CACHE = {};
  const feeOf = (m) => (m && m.fee) || { fee: FEE0, creator: CREATOR0, platform: PLATFORM0 };
  const pctOf = (bps) => (Number(bps) / 100).toString();

  const FACTORY_ABI = [
    "function coinCount() view returns (uint256)",
    "function coins(uint256) view returns (address)",
    "function marketOf(address) view returns (address)",
    "function stable() view returns (address)",
    "function router() view returns (address)",
    "function wrappedNative() view returns (address)",
    "function platformWallet() view returns (address)",
    "function saleMarketCap() view returns (uint256)",
    "function createCoin(string name, string symbol, string metadataURI) returns (address coin, address market)",
    "event CoinCreated(address indexed creator, address indexed coin, address indexed market, string name, string symbol, string metadataURI)",
    "error BadName()"
  ];
  /* Option 1, the classic curve: its own factory and market (ClassicFactory.sol, ClassicMarket.sol). No floor. */
  const CLASSIC_FACTORY_ABI = [
    "function coinCount() view returns (uint256)", "function coins(uint256) view returns (address)", "function marketOf(address) view returns (address)",
    "function stable() view returns (address)", "function platformWallet() view returns (address)", "function virtualStable() view returns (uint256)",
    "function metadataURI(address) view returns (string)",
    "function createCoin(string name, string symbol, string metadataURI) returns (address coin, address market)",
    "event CoinCreated(address indexed creator, address indexed coin, address indexed market, string name, string symbol, string metadataURI)",
    "error BadName()"
  ];
  const CLASSIC_ABI = [
    "function price() view returns (uint256)", "function realStable() view returns (uint256)", "function stableSide() view returns (uint256)", "function coinSide() view returns (uint256)",
    "function graduated() view returns (bool)", "function creator() view returns (address)", "function virtualStable() view returns (uint256)",
    "function feeBps() view returns (uint256)", "function creatorBps() view returns (uint256)", "function platformBps() view returns (uint256)",
    "function quoteBuy(uint256 stableIn) view returns (uint256 coinsOut, uint256 used, bool reachesGraduation)", "function quoteSell(uint256 coinsIn) view returns (uint256)",
    "function buy(uint256 stableIn, uint256 minCoinsOut, uint256 deadline) returns (uint256)", "function sell(uint256 coinsIn, uint256 minStableOut, uint256 deadline) returns (uint256)",
    "event Bought(address indexed buyer, uint256 stablePaid, uint256 coinsOut)", "event Sold(address indexed seller, uint256 coinsIn, uint256 stableOut)",
    "error Expired()", "error Slippage()", "error ZeroAmount()"
  ];
  /* Factories that list pair assets (deployments.js gives them a "pairs" list) and their markets' fee book. */
  const PAIR_ABI = [
    "function pairs(address) view returns (uint256 start, bool listed, bool open)", "function coinCountOf(address) view returns (uint256)", "function coinsOfPair(address, uint256) view returns (address)",
    "function createCoinWith(string name, string symbol, string metadataURI, address pair, (address[] wallets, uint16[] shares, uint16 holdersShare) plan) returns (address coin, address market)",
    "event CoinCreated(address indexed creator, address indexed coin, address indexed market, string name, string symbol, string metadataURI)",
    "error BadName()", "error BadPair()", "error BadFeePlan()"
  ];
  const FEEBOOK_ABI = [
    "function feeSlotCount() view returns (uint256)", "function feeSlots(uint256) view returns (address wallet, uint16 share, bool waiting, uint256 owed, uint256 paid)", "function holdersShare() view returns (uint16)",
    "function rewardsEarned() view returns (uint256)", "function rewardsClaimed() view returns (uint256)", "function rewardsOf(address) view returns (uint256)", "function rewardPaid(address) view returns (uint256)",
    "function claimRewards() returns (uint256)", "function moveFeeRight(uint256 slot, address to)", "function giveFeeShare(uint256 slot, address to, uint16 share)",
    "function claimCreatorFees() returns (uint256)", "function payFees() returns (uint256)",
    "event FeeRightMoved(uint256 indexed slot, address indexed from, address indexed to)", "event FeeShareGiven(uint256 indexed slot, address indexed to, uint256 share)",
    "error BadFeePlan()", "error NotFeeOwner()", "error PayoutFailed()"
  ];
  const CLASSIC_VCOINS = 73_000_000n * 10n ** 18n, CLASSIC_GRAD = Math.sqrt(1073 / 73) - 1; // real money at graduation = virtual reserve x this
  const MARKET_ABI = [
    "function creator() view returns (address)",
    "function salePrice() view returns (uint256)",
    "function floorPrice() view returns (uint256)",
    "function floorOut() view returns (uint256)",
    "function curveOut() view returns (uint256)",
    "function floorReserve() view returns (uint256)",
    "function premiumReserve() view returns (uint256)",
    "function creatorFees() view returns (uint256)",
    "function platformFees() view returns (uint256)",
    "function graduated() view returns (bool)",
    "function FEE_BPS() view returns (uint256)",
    "function CREATOR_BPS() view returns (uint256)",
    "function PLATFORM_BPS() view returns (uint256)",
    "function currentPrice() view returns (uint256)",
    "function floorLiability() view returns (uint256)",
    "function buy(uint256 coinsOut, uint256 maxStableIn, uint256 deadline) returns (uint256)",
    "function buyWithNative(uint256 coinsOut, uint256 deadline) payable returns (uint256, uint256)",
    "function sell(uint256 coinsIn, uint256 minStableOut, address to, uint256 deadline) returns (uint256)",
    "function sellForNative(uint256 coinsIn, uint256 minNativeOut, address to, uint256 deadline) returns (uint256)",
    "function claimCreatorFees() returns (uint256)",
    // optional protection (draft proposal): only on markets whose network config sets "protection"
    "function buyProtected(uint256 coinsOut, uint256 protectBps, uint256 maxStableIn, uint256 deadline) returns (uint256, uint256)",
    "function protectedOf(address) view returns (uint256)",
    "function reinject(uint256 coinsOut, uint256 maxProtectedIn, uint256 deadline) returns (uint256)",
    "function uncappedOf(address) view returns (uint256)",
    "function protectionReturnFor(address holder, uint256 coinsIn) view returns (uint256)",
    "function reclaimProtection(address to) returns (uint256)",
    "function sweepPlatformFees() returns (uint256)",
    "event Bought(address indexed buyer, uint256 coins, uint256 stablePaid, bool paidInNative)",
    "event Sold(address indexed seller, address indexed to, uint256 coins, uint256 stableOut, bool paidInNative)",
    "error ZeroAmount()", "error Expired()", "error Slippage()", "error SoldOut()", "error NotOutstanding()",
    "error ShortPayment()", "error RefundFailed()", "error OnlyRouter()", "error WalletLimit()", "error NativeNotSupported()", "error BadProtection()",
    "error CreatorLocked()", "error CreatorCap()", "error SameBlock()"
  ];
  const COIN_ABI = [
    "function name() view returns (string)",
    "function symbol() view returns (string)",
    "function metadataURI() view returns (string)",
    "function balanceOf(address) view returns (uint256)",
    "function allowance(address,address) view returns (uint256)",
    "function approve(address,uint256) returns (bool)",
    "error WalletLimit()", "error CreatorLocked()", "error CreatorCap()", "error SameBlock()"
  ];
  const ERC20_ABI = [
    "function symbol() view returns (string)",
    "function decimals() view returns (uint8)",
    "function balanceOf(address) view returns (uint256)",
    "function allowance(address,address) view returns (uint256)",
    "function approve(address,uint256)",
    "function mint(address,uint256)"
  ];
  // The helper that sells a coin here and sends the USDC to another network through Circle's CCTP.
  const BRIDGE_ABI = [
    "function sellAndBridge(address coin, uint256 coinsIn, uint256 minStableOut, uint32 destinationDomain, bytes32 mintRecipient, uint256 maxFee, uint32 minFinalityThreshold, bool forward, uint256 deadline) returns (uint256)",
    "error ZeroAmount()", "error UnknownCoin()", "error NoRecipient()", "error FeeTooHigh()"
  ];
  const TRANSMITTER_ABI = ["function receiveMessage(bytes message, bytes attestation) returns (bool)"];
  const ROUTER_ABI = [
    "function getAmountsIn(uint256 amountOut, address[] path) view returns (uint256[])",
    "function getAmountsOut(uint256 amountIn, address[] path) view returns (uint256[])"
  ];
  const ERRORS = {
    WalletLimit: "One wallet can hold 2.5% of a coin's supply at most.",
    CreatorCap: "The creator's wallet can hold 5% of the supply at most.",
    CreatorLocked: "The creator's coins are locked: nothing can be sold for 30 days after launch, then 3% of what was bought unlocks each day, and nothing can be sent to another wallet until day 64.",
    SameBlock: "You bought this coin a moment ago. A wallet cannot sell or send a coin in the same block it bought it; wait for the next block and try again.",
    Slippage: "The price moved before your trade went through. Try again.",
    Expired: "The request took too long. Try again.",
    SoldOut: "The last coins above the floor are sold out.",
    ZeroAmount: "Enter an amount first.",
    ShortPayment: "The payment arrived short. Nothing was bought.",
    BadName: "The name needs 2 to 32 characters and the ticker 2 to 10.",
    NotOutstanding: "Those coins cannot be sold here.",
    RefundFailed: "Your wallet refused the refund of unused funds.",
    NativeNotSupported: "This network has no swap route, so pay and receive in the reserve currency.",
    BadPair: "This asset is not open for new launches.",
    BadFeePlan: "The fee shares must add up to 100%, with each wallet named once and at most five wallets.",
    NotFeeOwner: "Only the wallet that holds this fee share can change it.",
    PayoutFailed: "The token refused the payment to that wallet. It stays recorded as owed."
  };

  /* ---------- pricing, mirrored from CoinMarket.sol so quotes need one read ---------- */
  function mulDiv(a, b, d, up) { const p = a * b; let q = p / d; if (up && p % d !== 0n) q += 1n; return q; }
  /* Plan 3 factories (listed in deployments.js as "plan3") have a two-phase curve: fast for the first 100M coins,
     then a constant-product pool on the last 100M, up to 197M. Earlier factories have one curve up to 190M. */
  const P1 = 100_000_000n * E18, P1V = 103_250_000n * E18, P1G = P1V - P1, P2 = CURVE - P1;
  const curveMax = () => S.cfg && S.cfg.plan3 ? 197_000_000n * E18 : CURVE_MAX;
  function premium(m, s, up) {
    if (s === 0n) return 0n;
    if (!S.cfg || !S.cfg.plan3) return mulDiv(mulDiv(s, s, CURVE - s, up), m.salePrice, SCALE, up);
    if (s <= P1) return mulDiv(mulDiv(s, s, P1V - s, up), m.salePrice, SCALE, up);
    const t = s - P1, first = mulDiv(mulDiv(P1, P1, P1G, up), m.salePrice, SCALE, up);
    const pool = mulDiv(mulDiv(mulDiv(t, P2, P2 - t, up), P1V, P1G, up), P1V, P1G, up);
    return first + mulDiv(pool, m.salePrice, SCALE, up) - mulDiv(t, m.salePrice, SCALE, !up);
  }
  function quoteBuy(m, coins) {
    const fromFloor = coins < SALE - m.floorOut ? coins : SALE - m.floorOut;
    const fromCurve = coins - fromFloor;
    if (m.curveOut + fromCurve > curveMax()) return null;
    const floorPart = mulDiv(coins, m.floorPrice, SCALE, true);
    const premiumPart = fromCurve > 0n ? premium(m, m.curveOut + fromCurve, true) - premium(m, m.curveOut, false) : 0n;
    const base = floorPart + premiumPart;
    const { fee: FEE, creator: CREATOR, platform: PLATFORM } = feeOf(m);
    const total = mulDiv(base, BPS, BPS - FEE, true);
    const creatorFee = total * CREATOR / BPS, platformFee = total * PLATFORM / BPS;
    return { fromFloor, fromCurve, floorPart, premiumPart, total, creatorFee, platformFee, communityFee: total - base - creatorFee - platformFee };
  }
  function quoteSell(m, coins) {
    const fromCurve = coins < m.curveOut ? coins : m.curveOut;
    const fromFloor = coins - fromCurve;
    if (fromFloor > m.floorOut) return null;
    const floorPart = mulDiv(coins, m.floorPrice, SCALE, false);
    let premiumPart = 0n;
    if (fromCurve > 0n) {
      const hi = premium(m, m.curveOut, false), lo = premium(m, m.curveOut - fromCurve, true);
      premiumPart = hi > lo ? hi - lo : 0n;
      if (premiumPart > m.premiumReserve) premiumPart = m.premiumReserve;
    }
    const gross = floorPart + premiumPart;
    const { fee: FEE, creator: CREATOR, platform: PLATFORM } = feeOf(m);
    const creatorFee = gross * CREATOR / BPS, platformFee = gross * PLATFORM / BPS, communityFee = gross * (FEE - CREATOR - PLATFORM) / BPS;
    return { fromCurve, fromFloor, floorPart, premiumPart, gross, creatorFee, platformFee, communityFee, net: gross - creatorFee - platformFee - communityFee };
  }
  /* A buy with `bps` of the money set aside in the buyer's name (draft proposal). Mirrors
     CoinMarket._withProtection: nothing is set aside on a buy that takes no coin from the curve. */
  function quoteBuyProtected(m, coins, bps) {
    const q = quoteBuy(m, coins); if (!q || !bps || q.fromCurve === 0n) return q && Object.assign(q, { kept: 0n });
    const { fee: FEE, creator: CREATOR, platform: PLATFORM } = feeOf(m);
    const base = q.floorPart + q.premiumPart, b = BigInt(bps), kept = base * b / (BPS - b), total = mulDiv(base + kept, BPS, BPS - FEE, true);
    const creatorFee = total * CREATOR / BPS, platformFee = total * PLATFORM / BPS;
    return Object.assign(q, { kept, total, creatorFee, platformFee, communityFee: total - base - kept - creatorFee - platformFee });
  }
  /* Most coins a budget buys, fees included, without passing the wallet limit. */
  function coinsForBudget(m, budget, room, bps, cap) {
    // a buy that sets money aside (plan 2) is outside the 2.5% wallet limit; the creator's 5% (cap) still holds
    if (bps && S.cfg.noCap) { let all = (SALE - m.floorOut) + (curveMax() - m.curveOut); if (cap !== undefined && cap !== null && cap < all) all = cap; const c = coinsUpTo(m, budget, all, bps); if (c > 0n && quoteBuyProtected(m, c, bps).kept > 0n) return c; }
    return coinsUpTo(m, budget, room, bps);
  }
  function coinsUpTo(m, budget, room, bps) {
    let hi = (SALE - m.floorOut) + (curveMax() - m.curveOut);
    if (room < hi) hi = room;
    if (hi <= 0n) return 0n;
    const fits = c => { const q = bps ? quoteBuyProtected(m, c, bps) : quoteBuy(m, c); return q && q.total <= budget; };
    if (fits(hi)) return hi;
    let lo = 0n;
    while (hi - lo > 10n ** 12n) { const mid = (lo + hi) / 2n; if (fits(mid)) lo = mid; else hi = mid; }
    return lo;
  }
  window.JISR_MATH = { quoteBuy, quoteBuyProtected, quoteSell, coinsForBudget };

  /* ---------- state ---------- */
  const S = {
    chainId: null, cfg: null, ro: null, wallet: null, signer: null, account: null,
    factory: null, stable: null, router: null, weth: null,
    view: "board", cur: null, m: null, board: [],
    mode: "instant", laneTol: 200,
    tab: "buy", protect: 0, payWith: "stable", recvIn: "stable", recvOn: "", feeCache: {}, buyAmt: "", sellAmt: "", plan: null, busy: false, quoteSeq: 0
  };
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const short = a => a ? a.slice(0, 6) + "…" + a.slice(-4) : "";

  /* ---------- formatting ---------- */
  const usdNum = v => Number(ethers.formatUnits(v, S.stable.dec));
  function fQuote(n) {
    const a = Math.abs(n); let t;
    if (a === 0) t = "0";
    else if (a >= 1e6) t = (n / 1e6).toFixed(2) + "M";
    else if (a >= 1e4) t = (n / 1e3).toFixed(1) + "K";
    else if (a >= 1) t = n.toLocaleString("en-US", { maximumFractionDigits: 2 });
    else t = String(Number(n.toPrecision(3)));
    return t + " " + S.stable.symbol;
  }
  /* A value in the reserve currency: "$1,234" for a dollar stablecoin, "4.2 mTSLA" for anything else. */
  function fUsd(v) {
    const n = typeof v === "bigint" ? usdNum(v) : v, a = Math.abs(n);
    if (S.stable && !S.stable.isUsd) return fQuote(n);
    if (a < 0.005) return "$0";
    if (a >= 1e6) return "$" + (n / 1e6).toFixed(2) + "M";
    if (a >= 1e4) return "$" + (n / 1e3).toFixed(1) + "K";
    if (a >= 100) return "$" + Math.round(n).toLocaleString("en-US");
    return "$" + n.toFixed(2);
  }
  const priceNum = p => Number(ethers.formatUnits(p, 18 + S.stable.dec));
  function fPrice(p) {
    const n = priceNum(p), d = Math.max(2, Math.ceil(-Math.log10(n)) + 2), t = n.toFixed(Math.min(14, d));
    return S.stable && !S.stable.isUsd ? t + " " + S.stable.symbol : "$" + t;
  }
  function fTok(v) {
    const n = Number(ethers.formatUnits(v, 18));
    if (n >= 1e9) return (n / 1e9).toFixed(2) + "B";
    if (n >= 1e6) return (n / 1e6).toFixed(n >= 1e8 ? 0 : 2) + "M";
    if (n >= 1e3) return (n / 1e3).toFixed(1) + "K";
    return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  }
  function fNative(v) { return Number(Number(ethers.formatEther(v)).toPrecision(5)).toLocaleString("en-US", { maximumFractionDigits: 8 }) + " " + S.cfg.native; }
  function fStable(v) { return usdNum(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " " + S.stable.symbol; }
  const mcap = p => priceNum(p) * 1e9;

  /* ---------- coin details stored with the coin ----------
     The contract keeps one text field per coin. The app writes a small JSON object into it: description,
     picture and links. Anyone can launch a coin, so everything read back is treated as untrusted:
     text is escaped, pictures must be https links or small PNG/JPEG/WebP data, links must be https. */
  const MAX_IMAGE_CHARS = 24000;
  function cleanImage(v) {
    if (typeof v !== "string") return "";
    if (/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(v) && v.length <= MAX_IMAGE_CHARS) return v;
    if (/^https:\/\/[^\s"'<>]{4,300}$/.test(v)) return v;
    return "";
  }
  function cleanLink(v, hosts) {
    if (typeof v !== "string") return "";
    let u; try { u = new URL(v.trim()); } catch (_) { return ""; }
    if (u.protocol !== "https:" || u.username || u.password) return "";
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    if (hosts && !hosts.includes(host)) return "";
    return u.href.length <= 200 ? u.href : "";
  }
  const LINKS = [["x", "X", ["x.com", "twitter.com"]], ["telegram", "Telegram", ["t.me", "telegram.me"]], ["website", "Website", null]];
  function parseMeta(uri) {
    const out = { description: "", image: "", links: [] };
    if (typeof uri !== "string" || !uri) return out;
    let o = null;
    if (uri[0] === "{") { try { o = JSON.parse(uri); } catch (_) { o = null; } }
    if (!o || typeof o !== "object") { out.image = cleanImage(uri); return out; }
    if (typeof o.description === "string") out.description = o.description.slice(0, 280);
    out.image = cleanImage(o.image);
    for (const [key, label, hosts] of LINKS) { const href = cleanLink(o[key], hosts); if (href) out.links.push({ label, href }); }
    return out;
  }
  function ava(m, cls) {
    const img = m.meta && m.meta.image;
    return img
      ? '<span class="ava ' + (cls || "") + '"><img src="' + esc(img) + '" alt="" loading="lazy" referrerpolicy="no-referrer"></span>'
      : '<span class="ava ' + (cls || "") + '" aria-hidden="true">' + esc(m.symbol.slice(0, 2)) + "</span>";
  }
  /* Shrink a chosen photo to a small centred square so it can be stored with the coin. */
  async function shrinkPhoto(file) {
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) throw new Error("Choose a PNG, JPEG or WebP picture.");
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("That file could not be read as a picture.")); i.src = url; });
      const side = Math.min(img.naturalWidth, img.naturalHeight);
      if (!side) throw new Error("That picture is empty.");
      for (const [px, q] of [[128, 0.8], [112, 0.7], [96, 0.65], [80, 0.6], [64, 0.55]]) {
        const c = document.createElement("canvas"); c.width = px; c.height = px;
        const g = c.getContext("2d");
        g.fillStyle = "#ffffff"; g.fillRect(0, 0, px, px);
        g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, px, px);
        let data = c.toDataURL("image/webp", q);
        if (!data.startsWith("data:image/webp")) data = c.toDataURL("image/jpeg", q);
        if (data.length <= 9000 || px === 64) return data;
      }
    } finally { URL.revokeObjectURL(url); }
  }

  /* ---------- toast + errors ---------- */
  let toastTimer;
  function toast(msg, ms) { const el = $("#toast"); el.textContent = msg; el.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, ms || 5000); }
  function explain(e) {
    if (!e) return "Something went wrong.";
    if (window.JISR_WALLET.rejected(e)) return "You cancelled the request in your wallet.";
    if (window.JISR_WALLET.notPermitted(e)) return "Your wallet has not allowed this site to use your account on " + (S.cfg ? S.cfg.name : "this network") + ". Open this site's permissions in your wallet and allow the account on that network, or disconnect and connect again.";
    const name = (e.revert && e.revert.name) || findErrorName(e);
    if (name && ERRORS[name]) return ERRORS[name];
    const txt = window.JISR_WALLET.detail(e) || String(e);
    if (/insufficient funds/i.test(txt)) return "Your wallet does not have enough " + (S.cfg ? S.cfg.native : "funds") + " for this and the network fee.";
    if (/EXCESSIVE_INPUT_AMOUNT|INSUFFICIENT_OUTPUT_AMOUNT/.test(txt)) return ERRORS.Slippage;
    if (/exceeds balance|ERC20InsufficientBalance/.test(txt)) return "Your wallet does not hold enough for this trade.";
    return txt.length > 160 ? txt.slice(0, 160) + "…" : txt;
  }
  function findErrorName(e) {
    const data = e.data || (e.info && e.info.error && e.info.error.data) || (e.error && e.error.data);
    const hex = typeof data === "string" ? data : data && data.data;
    if (typeof hex !== "string" || hex.length < 10) return null;
    for (const abi of [MARKET_ABI, FACTORY_ABI]) {
      try { const p = new ethers.Interface(abi).parseError(hex); if (p) return p.name; } catch (_) { /* keep looking */ }
    }
    return null;
  }

  /* ---------- network + wallet ---------- */
  /* One entry per factory. A network can have several, one for each currency coins can be priced in. */
  function markets() {
    const out = [];
    for (const id of Object.keys(CFG.chains)) {
      const c = CFG.chains[id];
      [c.factory].concat(c.extraFactories || []).filter(f => ethers.isAddress(f || "")).forEach((f, i) => out.push({ key: id + ":" + i, id, factory: f, listed: i === 0, pairApi: i === 0 && Array.isArray(c.pairs) }));
      if (ethers.isAddress(c.classic || "")) out.push({ key: id + ":c", id, factory: c.classic, classic: true, listed: true, pairApi: Array.isArray(c.classicPairs) });
      // further pair assets of the two options: the first asset of each list is the one above
      (Array.isArray(c.pairs) ? c.pairs : []).slice(1).filter(t => ethers.isAddress(t || "")).forEach((t, j) => out.push({ key: id + ":0:" + (j + 1), id, factory: c.factory, pair: t, listed: true, pairApi: true }));
      if (ethers.isAddress(c.classic || "")) (Array.isArray(c.classicPairs) ? c.classicPairs : []).slice(1).filter(t => ethers.isAddress(t || "")).forEach((t, j) => out.push({ key: id + ":c:" + (j + 1), id, factory: c.classic, classic: true, pair: t, listed: true, pairApi: true }));
    }
    return out;
  }
  /* What a factory's coins can do: protected buys (plan 2), no wallet limit on them, and the two-phase curve
     (plan 3). Read from the factory's own market contract, so a newly deployed factory is priced correctly with
     nothing to list by hand. The lists in deployments.js are used only until the network has answered, or if it
     does not. */
  const featNow = new Map(), featAsked = new Map();
  const featKey = (id, factory) => id + ":" + String(factory).toLowerCase();
  function featListed(id, factory) {
    const c = CFG.chains[id] || {}, f = String(factory).toLowerCase(), has = l => Array.isArray(l) ? l.some(x => String(x).toLowerCase() === f) : false;
    const protection = Array.isArray(c.protection) ? has(c.protection) : !!c.protection;
    return { protection, noCap: protection && (Array.isArray(c.noCap) ? has(c.noCap) : !!c.noCap), plan3: has(c.plan3) };
  }
  const featOf = (id, factory) => featNow.get(featKey(id, factory)) || featListed(id, factory);
  function features(id, factory, ro) {
    const key = featKey(id, factory);
    if (!featAsked.has(key)) featAsked.set(key, (async () => {
      try {
        const absent = e => { if (e && (e.code === "CALL_EXCEPTION" || e.code === "BAD_DATA")) return null; throw e; };
        const tpl = await new ethers.Contract(factory, ["function marketTemplate() view returns (address)"], ro).marketTemplate();
        const t = new ethers.Contract(tpl, ["function CURVE_VERSION() view returns (uint256)", "function FEE_BPS() view returns (uint256)", "function protectedTotal() view returns (uint256)", "function uncappedOf(address) view returns (uint256)"], ro);
        const fs = new ethers.Contract(factory, ["function currentFees() view returns (uint256, uint256, uint256)", "function batchLane() view returns (address)"], ro);
        const [ver, prot, unc, fee, cur, lane] = await Promise.all([t.CURVE_VERSION().catch(absent), t.protectedTotal().catch(absent), t.uncappedOf(ethers.ZeroAddress).catch(absent), t.FEE_BPS().catch(absent), fs.currentFees().catch(absent), fs.batchLane().catch(absent)]);
        // factories from 3 December 2026 on set the fee themselves (at most 2%); before, it was fixed in the market
        const parts = cur ? cur.map(Number) : fee !== null && Number(fee) === 125 ? [30, 50, 45] : [100, 200, 200];
        const f = { protection: prot !== null, noCap: prot !== null && unc !== null, plan3: ver === 3n, feeBps: parts[0] + parts[1] + parts[2], feeParts: parts, lane: lane && lane !== ethers.ZeroAddress ? lane : null };
        featNow.set(key, f); return f;
      } catch (_) { featAsked.delete(key); return featListed(id, factory); } // the network did not answer: ask again next time
    })());
    return featAsked.get(key);
  }
  async function setChain(key) {
    const mk = markets().find(x => x.key === key) || markets()[0];
    S.marketKey = mk.key; S.chainId = mk.id; S.cfg = Object.assign({}, CFG.chains[mk.id], { factory: mk.factory, classic: !!mk.classic, pair: mk.pair || null, pairApi: !!mk.pairApi }, mk.classic ? { protection: false, noCap: false, plan3: false } : featOf(mk.id, mk.factory));
    // the cross-network sale helper deployed for this factory, if any
    const brs = CFG.chains[mk.id].bridges || {}, brKey = Object.keys(brs).find(k => k.toLowerCase() === mk.factory.toLowerCase());
    S.cfg.bridge = brKey && ethers.isAddress(brs[brKey] || "") ? brs[brKey] : null;
    S.recvOn = "";
    try { localStorage.setItem("jisr.market", mk.key); } catch (_) { /* optional */ }
    S.ro = S.cfg.rpcUrl ? new ethers.JsonRpcProvider(S.cfg.rpcUrl, Number(S.chainId), { staticNetwork: true }) : S.wallet;
    S.board = []; S.m = null; S.signer = null;
    if (!S.ro) { strip("Connect a wallet on " + S.cfg.name + " to load this network."); renderAll(); return; }
    if (!mk.listed && !document.querySelector('#netSel option[value="' + mk.key + '"]')) $("#netSel").insertAdjacentHTML("beforeend", '<option value="' + mk.key + '">' + esc(S.cfg.name + " · earlier test version") + "</option>");
    paintOption();
    if (S.cfg.classic) { await setClassic(); return; }
    S.factory = new ethers.Contract(S.cfg.factory, FACTORY_ABI, S.ro);
    const cfg = S.cfg;
    S.pairs = cfg.pairApi ? new ethers.Contract(cfg.factory, PAIR_ABI, S.ro) : null;
    let [stableAddr, routerAddr, weth, cap, feat] = await Promise.all([S.factory.stable(), S.factory.router(), S.factory.wrappedNative(), S.factory.saleMarketCap(), features(mk.id, mk.factory, S.ro)]);
    Object.assign(cfg, feat);
    if (cfg.pair && cfg.pair.toLowerCase() !== stableAddr.toLowerCase()) {
      // a further pair asset: its own sale value, no swap route for the network's currency and no batch lane
      stableAddr = cfg.pair; routerAddr = ethers.ZeroAddress; weth = ethers.ZeroAddress; cfg.lane = null;
      cap = (await S.pairs.pairs(cfg.pair)).start;
    }
    cfg.pairToken = stableAddr; paintFeePlan();
    const st = new ethers.Contract(stableAddr, ERC20_ABI, S.ro);
    const [symbol, dec] = await Promise.all([st.symbol(), st.decimals()]);
    S.stable = { addr: stableAddr, symbol, dec: Number(dec), c: st, isUsd: /usd|dai/i.test(symbol) };
    S.hasNative = routerAddr !== ethers.ZeroAddress && weth !== ethers.ZeroAddress;
    S.router = S.hasNative ? new ethers.Contract(routerAddr, ROUTER_ABI, S.ro) : null; S.weth = weth;
    if (!S.hasNative) { S.payWith = "stable"; S.recvIn = "stable"; }
    $("#specPrice").textContent = "Fixed, " + fUsd(cap) + " market cap";
    $("#specPay").textContent = S.hasNative ? symbol + " or " + S.cfg.native : symbol;
    $("#specNet").textContent = "On " + S.cfg.name;
    $("#tPrice").textContent = fPrice(cap * 10n ** 9n);
    $("#tCap").textContent = fUsd(cap);
    const fp = cfg.feeParts || [100, 200, 200], pct = (b) => (b / 100).toFixed(2).replace(/0$/, "").replace(/\.0$/, "");
    [["#tFee", fp[0] + fp[1] + fp[2]], ["#tFeeCreator", fp[0]], ["#tFeeReserve", fp[2]], ["#tFeePlatform", fp[1]]].forEach(([id, b]) => { const e = $(id); if (e) e.textContent = id === "#tFeeCreator" ? tr("{p}% of every trade", { p: pct(b) }) : pct(b) + "%"; });
    setLabel(S.marketKey, S.cfg.name + " · " + symbol);
    $("#lNet").value = S.marketKey; $("#netSel").value = S.marketKey;
    $("#lNetHint").textContent = "This coin will live on " + S.cfg.name + " only, priced and reserved in " + symbol + "." +
      (S.stable.isUsd ? "" : " " + symbol + " is not a dollar stablecoin: the floor is a number of " + symbol + ", so its dollar value moves with it.");
    if (S.account) await bindSigner();
    strip(S.cfg.test ? "Test network. Coins and money here have no value." : "Real money. No outside firm has audited these contracts. Use them at your own risk.");
    await refresh();
  }
  /* The launch page shows which of the two options is chosen, and that option's terms. */
  let padTerms = null;
  function paintOption() {
    const classic = !!(S.cfg && S.cfg.classic), box = $("#lTerms"), has = k => markets().some(x => x.id === S.chainId && x.listed && !!x.classic === (k === "classic"));
    document.querySelectorAll("[data-act=lopt]").forEach(b => {
      const on = (b.dataset.v === "classic") === classic, there = has(b.dataset.v);
      b.setAttribute("aria-pressed", on ? "true" : "false"); b.classList.toggle("on", on); b.disabled = !there;
      const n = b.querySelector(".lopt-na"); if (n) n.hidden = there;
    });
    paintFeePlan();
    document.querySelectorAll("[data-hero]").forEach(h => { h.hidden = (h.dataset.hero === "classic") !== classic; });
    if (!box) return;
    if (padTerms === null) padTerms = box.innerHTML;
    const kv = (a, b) => '<div class="kv"><span>' + a + '</span><b class="num">' + b + "</b></div>";
    box.innerHTML = !classic ? padTerms : '<span class="label">Launch terms, fixed for every classic-curve coin</span>' +
      kv("Total supply", "1,000,000,000") + kv("Price", "One curve from the first coin") + kv("Market cap at the start", '<span id="tcStart">about $4.2K</span>') +
      kv("End of the curve", '<span id="tcEnd">about $61.6K, after about $12.8K paid in</span>') + kv("After the curve", "An open pool, no cap") +
      kv("Floor", "None: the price can fall to nearly zero") + kv("Trading fee", "1.25%") + kv("Your creator share", "0.30% of every trade") +
      kv("Stays in the coin's pool", "0.45%") + kv("Launchpad share", "0.50%") + kv("Most one wallet can hold", "No limit") + kv("Who can withdraw the pool", "Nobody");
    const p = $("#lIntro"); if (p) p.textContent = classic
      ? "Option 1, the classic curve: the pump.fun way. One curve from the first coin, no floor, then an open pool. Launching sends one transaction from your wallet."
      : "Option 2, Landing Pad: one price for everyone to $100K with a floor, then a curve, with optional protection and re-inject. Launching sends one transaction from your wallet.";
  }
  async function setClassic() {
    S.factory = new ethers.Contract(S.cfg.factory, CLASSIC_FACTORY_ABI, S.ro);
    S.pairs = S.cfg.pairApi ? new ethers.Contract(S.cfg.factory, PAIR_ABI, S.ro) : null;
    let [stableAddr, virt] = await Promise.all([S.factory.stable(), S.factory.virtualStable()]);
    if (S.cfg.pair && S.cfg.pair.toLowerCase() !== stableAddr.toLowerCase()) { stableAddr = S.cfg.pair; virt = (await S.pairs.pairs(S.cfg.pair)).start; }
    S.cfg.pairToken = stableAddr; paintFeePlan();
    const st = new ethers.Contract(stableAddr, ERC20_ABI, S.ro);
    const [symbol, dec] = await Promise.all([st.symbol(), st.decimals()]);
    S.stable = { addr: stableAddr, symbol, dec: Number(dec), c: st, isUsd: /usd|dai/i.test(symbol) };
    S.hasNative = false; S.router = null; S.weth = null; S.payWith = "stable"; S.recvIn = "stable"; S.mode = "instant"; S.protect = 0;
    S.cfg.virtualStable = virt;
    const v = usdNum(virt), start = v / 1.073, end = v / 0.073, paid = v * CLASSIC_GRAD, money = n => (S.stable.isUsd ? "$" : "") + (n >= 1000 ? (n / 1000).toFixed(1) + "K" : n >= 10 ? n.toFixed(0) : n.toFixed(2)) + (S.stable.isUsd ? "" : " " + symbol);
    $("#cSpecStart").textContent = "About " + money(start);
    $("#cSpecPay").textContent = symbol; $("#cSpecNet").textContent = "On " + S.cfg.name;
    const a = $("#tcStart"), b = $("#tcEnd"); if (a) a.textContent = "about " + money(start); if (b) b.textContent = "about " + money(end) + ", after about " + money(paid) + " paid in";
    setLabel(S.marketKey, S.cfg.name + " · " + symbol);
    $("#lNet").value = S.marketKey; $("#netSel").value = S.marketKey;
    $("#lNetHint").textContent = "This coin will live on " + S.cfg.name + " only, priced in " + symbol + ". It has no floor.";
    if (S.account) await bindSigner();
    strip(S.cfg.test ? "Test network. Coins and money here have no value." : "Real money. No outside firm has audited these contracts. Use them at your own risk.");
    await refresh();
  }
  // a network offers two options: Landing Pad (floor, curve, protection) and the classic curve
  const optionName = key => String(key).split(":")[1] === "c" ? "Classic curve" : "Landing Pad";
  function setLabel(key, text) {
    const id = key.split(":")[0], name = (CFG.chains[id] || {}).name || "";
    const cur = text.startsWith(name + " · ") ? text.slice(name.length + 3) : "";
    const mk = markets().find(x => x.key === key);
    text = name + " · " + (mk && !mk.listed ? "earlier test version" : optionName(key)) + (cur ? " · " + cur : "");
    document.querySelectorAll('option[value="' + key + '"]').forEach(o => { o.textContent = text; });
  }
  /* Fill in each network's currency name in the menus, in the background. */
  async function labelMarkets() {
    for (const mk of markets().filter(x => x.listed)) {
      const c = CFG.chains[mk.id];
      if (!c.rpcUrl || mk.key === S.marketKey) continue;
      try {
        const ro = new ethers.JsonRpcProvider(c.rpcUrl, Number(mk.id), { staticNetwork: true });
        const [st] = await Promise.all([mk.pair || new ethers.Contract(mk.factory, FACTORY_ABI, ro).stable(), mk.classic ? null : features(mk.id, mk.factory, ro)]);
        setLabel(mk.key, c.name + " · " + await new ethers.Contract(st, ERC20_ABI, ro).symbol());
      } catch (_) { /* leave the plain name */ }
    }
  }
  function strip(msg) { $("#strip").hidden = !msg; $("#stripTxt").innerHTML = msg ? "<b>" + esc(S.cfg && S.cfg.name ? S.cfg.name : "Notice") + ".</b> " + esc(msg) : ""; }
  async function bindSigner() {
    const net = await S.wallet.getNetwork();
    if (String(net.chainId) !== S.chainId) {
      const hex = "0x" + Number(S.chainId).toString(16);
      try { await S.wallet.send("wallet_switchEthereumChain", [{ chainId: hex }]); }
      catch (e) {
        // The wallet may not know this network yet: offer to add it, which also switches to it.
        let added = false;
        if (S.cfg.rpcUrl && !window.JISR_WALLET.rejected(e)) {
          const add = { chainId: hex, chainName: S.cfg.name, nativeCurrency: { name: S.cfg.native, symbol: S.cfg.native, decimals: 18 }, rpcUrls: [S.cfg.rpcUrl] };
          if (S.cfg.explorer) add.blockExplorerUrls = [S.cfg.explorer];
          try { await S.wallet.send("wallet_addEthereumChain", [add]); added = true; } catch (_) {}
        }
        if (!added) { S.signer = null; toast(window.JISR_WALLET.isPhantom() && S.chainId === "11155111" ? "Phantom is not on " + S.cfg.name + ". In Phantom open Settings, Developer Settings, turn on Testnet Mode and choose Ethereum Sepolia, then connect again." : "Switch your wallet to " + S.cfg.name + " to trade here.", 12000); return; }
      }
      S.wallet = new ethers.BrowserProvider(window.ethereum);
    }
    S.signer = window.JISR_WALLET.signer(S.wallet, S.account);
  }
  async function connect() {
    if (!window.ethereum) {
      if (window.JISR_WALLET.onPhone()) { window.JISR_WALLET.chooseWallet(S.chainId === "11155111" ? "Test network: in Phantom, first turn on Testnet Mode (Settings, Developer Settings) and choose Ethereum Sepolia." : ""); return; }
      toast("No wallet found. Open this page in a wallet's browser, or install a wallet extension."); return;
    }
    try {
      S.wallet = new ethers.BrowserProvider(window.ethereum);
      const accounts = await S.wallet.send("eth_requestAccounts", []);
      S.account = ethers.getAddress(accounts[0]);
      if (S.chainId) { if (!S.ro) await setChain(S.chainId); else await bindSigner(); }
      if (window.ethereum.on && !S.listening) {
        S.listening = true;
        window.ethereum.on("accountsChanged", () => location.reload());
        // a claim switches the wallet to another network and back on purpose; do not restart the page for that
        window.ethereum.on("chainChanged", () => { if (!S.holdReload) location.reload(); });
      }
      await refresh();
      pollXfers();
    } catch (e) { toast(explain(e)); }
  }

  /* ---------- reading the chain ---------- */
  /* The coin's own address, in full, with a button that copies it: people paste it into wallets, explorers and chats. */
  function addrRow(m) {
    const ex = S.cfg.explorer ? ' <a class="chip sm" href="' + esc(S.cfg.explorer.replace(/\/$/, "")) + "/token/" + esc(m.coinAddr) + '" target="_blank" rel="noopener noreferrer">Explorer ↗</a>' : "";
    return '<div class="caddr"><small>Coin address on ' + esc(S.cfg.name) + '</small><span class="num" translate="no">' + esc(m.coinAddr) + '</span>' +
      '<span class="chips"><button class="chip sm" data-copy="' + esc(m.coinAddr) + '">Copy address</button>' +
      '<button class="chip sm" data-watch="' + esc(m.coinAddr) + '" data-sym="' + esc(m.symbol) + '" data-img="' + esc((m.meta && m.meta.image) || "") + '">Add to wallet</button>' + ex + "</span>" +
      (m.graduated ? "" : '<p class="hint">Until this coin graduates it is sold only on this page, through its own market. A swap inside a wallet or on an exchange will not find it yet.</p>') + "</div>";
  }
  /* "Add to wallet": asks the connected wallet to list the coin, so its balance shows there. It moves nothing. */
  document.addEventListener("click", async (e) => {
    const b = e.target.closest && e.target.closest("[data-watch]"); if (!b) return;
    if (!window.ethereum) { toast("Open this page in a wallet's browser, or install a wallet, to add the coin to it.", 7000); return; }
    const opt = { address: b.dataset.watch, symbol: (b.dataset.sym || "").slice(0, 11), decimals: 18 };
    if (/^https:\/\//.test(b.dataset.img || "")) opt.image = b.dataset.img;
    try {
      const ok = await window.ethereum.request({ method: "wallet_watchAsset", params: { type: "ERC20", options: opt } });
      toast(ok ? "Added. Look for it in your wallet's list of coins." : "The wallet did not add it.", 6000);
    } catch (_) { toast("This wallet cannot add a coin from a page. In the wallet, add a custom token on " + S.cfg.name + " and paste the address.", 9000); }
  });
  document.addEventListener("click", async (e) => {
    const b = e.target.closest && e.target.closest("[data-copy]"); if (!b) return;
    const was = b.textContent;
    try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = "Copied"; } catch (_) { b.textContent = "Select the address to copy it"; }
    setTimeout(() => { b.textContent = was; }, 2500);
  });
  async function readClassic(coinAddr, full) {
    const marketAddr = await S.factory.marketOf(coinAddr);
    const mk = new ethers.Contract(marketAddr, CLASSIC_ABI, S.ro), coin = new ethers.Contract(coinAddr, COIN_ABI, S.ro);
    const b = await Promise.all([coin.name(), coin.symbol(), mk.price(), mk.graduated(), mk.stableSide(), mk.coinSide(), mk.virtualStable(), S.factory.metadataURI(coinAddr)]);
    const m = { classic: true, coinAddr, marketAddr, name: b[0], symbol: b[1], price: b[2], graduated: b[3], stableSide: b[4], coinSide: b[5], virtualStable: b[6], meta: parseMeta(b[7]) };
    if (!FEE_CACHE[marketAddr]) {
      try { const f = await Promise.all([mk.feeBps(), mk.creatorBps(), mk.platformBps()]); FEE_CACHE[marketAddr] = { fee: f[0], creator: f[1], platform: f[2] }; }
      catch (_) { /* keep the fallback; try again on the next read */ }
    }
    m.fee = FEE_CACHE[marketAddr] || { fee: 125n, creator: 30n, platform: 50n };
    m.real = m.graduated ? m.stableSide : m.stableSide - m.virtualStable;             // money really in the pool
    m.out = TOTAL + (m.graduated ? 0n : CLASSIC_VCOINS) - m.coinSide;                 // coins held by buyers
    m.gradPrice = m.virtualStable * 10n ** 36n / CLASSIC_VCOINS;                      // the price at which the curve ends
    if (!full) return m;
    const more = await Promise.all([mk.creator(), S.account ? coin.balanceOf(S.account) : 0n]);
    m.creator = more[0]; m.held = more[1];
    return m;
  }
  const classicPct = m => m.graduated ? 100 : Math.max(0, Math.min(100, usdNum(m.real) / (usdNum(m.virtualStable) * CLASSIC_GRAD) * 100));
  async function readMarket(coinAddr, full) {
    if (S.cfg.classic) return readClassic(coinAddr, full);
    const marketAddr = await S.factory.marketOf(coinAddr);
    const mk = new ethers.Contract(marketAddr, MARKET_ABI, S.ro), coin = new ethers.Contract(coinAddr, COIN_ABI, S.ro);
    const base = await Promise.all([coin.name(), coin.symbol(), mk.salePrice(), mk.floorPrice(), mk.floorOut(), mk.curveOut(), mk.graduated(), mk.currentPrice(), coin.metadataURI()]);
    const m = { coinAddr, marketAddr, name: base[0], symbol: base[1], salePrice: base[2], floorPrice: base[3], floorOut: base[4], curveOut: base[5], graduated: base[6], price: base[7], meta: parseMeta(base[8]) };
    if (!FEE_CACHE[marketAddr]) {
      try { const f = await Promise.all([mk.FEE_BPS(), mk.CREATOR_BPS(), mk.PLATFORM_BPS()]); FEE_CACHE[marketAddr] = { fee: f[0], creator: f[1], platform: f[2] }; }
      catch (_) { /* keep the fallback; try again on the next read */ }
    }
    m.fee = FEE_CACHE[marketAddr];
    if (!full) return m;
    const more = await Promise.all([mk.creator(), mk.floorReserve(), mk.premiumReserve(), mk.creatorFees(), mk.platformFees(), mk.floorLiability(),
      S.account ? coin.balanceOf(S.account) : 0n]);
    Object.assign(m, { creator: more[0], floorReserve: more[1], premiumReserve: more[2], creatorFees: more[3], platformFees: more[4], liability: more[5], held: more[6] });
    m.kept = S.cfg.protection && S.account ? await mk.protectedOf(S.account).catch(() => 0n) : 0n;
    m.uncapped = S.cfg.protection && S.account ? await mk.uncappedOf(S.account).catch(() => 0n) : 0n;
    // coins launched since the creator rules: the creator's wallet holds 5% of supply at most, protected buys included
    m.creatorMax = await new ethers.Contract(coinAddr, ["function CREATOR_MAX() view returns (uint256)"], S.ro).CREATOR_MAX().catch(() => null);
    return m;
  }
  /* The factory, among those this page lists, that launched a coin. Null if none did. */
  /* One fee slot. Markets made before the security review answer with four fields (no `waiting`). */
  const FEESLOT_OLD = new ethers.Interface(["function feeSlots(uint256) view returns (address wallet, uint16 share, uint256 owed, uint256 paid)"]);
  async function feeSlotOf(fb, i) {
    const data = await S.ro.call({ to: fb.target, data: fb.interface.encodeFunctionData("feeSlots", [i]) });
    return (data.length > 2 + 64 * 4 ? fb.interface : FEESLOT_OLD).decodeFunctionResult("feeSlots", data);
  }
  async function readFeeBook(m) {
    try {
      const fb = new ethers.Contract(m.marketAddr, FEEBOOK_ABI, S.ro);
      const n = Number(await fb.feeSlotCount());
      const [slots, holders, earned, claimed, mine, minePaid] = await Promise.all([
        Promise.all(Array.from({ length: n }, (_, i) => feeSlotOf(fb, i))), fb.holdersShare(), fb.rewardsEarned(), fb.rewardsClaimed(),
        S.account ? fb.rewardsOf(S.account) : 0n, S.account ? fb.rewardPaid(S.account) : 0n]);
      let moves = [];
      try {
        const latest = await S.ro.getBlockNumber(), from = Math.max(0, latest - CFG.tradeLookbackBlocks);
        const [mv, gv] = await Promise.all([fb.queryFilter(fb.filters.FeeRightMoved(), from, latest), fb.queryFilter(fb.filters.FeeShareGiven(), from, latest)]);
        moves = mv.map(e => ({ blk: e.blockNumber, i: e.index, text: "Fee right of wallet " + (Number(e.args[0]) + 1) + " moved from " + short(e.args[1]) + " to " + short(e.args[2]) }))
          .concat(gv.map(e => ({ blk: e.blockNumber, i: e.index, text: "Wallet " + (Number(e.args[0]) + 1) + " gave " + pctOf(e.args[2]) + "% of the creator's part to " + (e.args[1] === ethers.ZeroAddress ? "holders" : short(e.args[1])) })));
        moves.sort((x, y) => y.blk - x.blk || y.i - x.i);
      } catch (_) { /* the history is optional */ }
      return { market: m.marketAddr, slots: slots.map(x => ({ wallet: x.wallet, share: x.share, owed: x.owed, paid: x.paid })), holders, earned, claimed, mine, minePaid, moves };
    } catch (_) { return null; } // a market from before the fee book
  }
  function feeBookHtml(m) {
    const f = S.feeBook; if (!f || f.market !== m.marketAddr) return "";
    const me = S.account ? S.account.toLowerCase() : "", sym = esc(S.stable.symbol), cPart = pctOf(feeOf(m).creator);
    const owedAny = f.slots.some(x => x.owed > 0n);
    let h = '<div class="card" id="feeBook"><span class="label">Creator fees and holder rewards</span>' +
      '<p class="note">The creator\'s part of the fee is ' + cPart + "% of every trade, paid in " + sym + ". This is who receives it, what each was paid, and what still waits.</p><div class=\"wallbox\">";
    f.slots.forEach((x, i) => {
      const mineSlot = me && x.wallet.toLowerCase() === me;
      h += '<div class="kv"><span>Wallet ' + (i + 1) + ' <span class="addr">' + short(x.wallet) + "</span>" + (mineSlot ? " (you)" : "") + (m.creator && x.wallet.toLowerCase() === m.creator.toLowerCase() ? " · creator" : "") + " · " + pctOf(x.share) + '%</span><b class="num">paid ' + fUsd(x.paid) + (x.owed > 0n ? " · waiting " + fUsd(x.owed) : " · nothing waiting") + "</b></div>";
      if (mineSlot && x.share > 0) h += '<div class="chips" style="margin:2px 0 8px"><button class="chip sm" data-act="feeMove" data-v="' + i + '">Hand this fee right to another wallet</button><button class="chip sm" data-act="feeGive" data-v="' + i + '">Give part of it away</button></div>';
    });
    h += '<div class="kv"><span>Holders · ' + pctOf(f.holders) + '%</span><b class="num">earned ' + fUsd(f.earned) + " · claimed " + fUsd(f.claimed) + "</b></div></div>" +
      (owedAny ? '<div class="chips" style="margin-top:8px"><button class="chip sm" data-act="feePay">Pay what is waiting</button></div>' : "") +
      (S.account ? '<div class="kv" style="margin-top:8px"><span>Your holder rewards</span><b class="num">' + fUsd(f.mine) + " to claim · " + fUsd(f.minePaid) + " claimed</b></div>" +
        '<div class="chips" style="margin-top:6px"><button class="chip sm" data-act="feeClaim"' + (f.mine === 0n ? " disabled" : "") + ">Claim " + fUsd(f.mine) + "</button></div>" : "") +
      (f.moves.length ? '<div class="sub" style="margin-top:8px">' + f.moves.slice(0, 6).map(x => esc(x.text)).join("<br>") + "</div>" : "") +
      '<p class="note">Holder rewards go to the coins held in wallets at the moment each fee comes in, and are claimed in ' + sym + ". No trading, no rewards.</p></div>";
    return h;
  }
  async function feeTx(label, fn, done) {
    await run(label, async () => { const fb = new ethers.Contract(S.m.marketAddr, FEEBOOK_ABI, S.signer); const tx = await fn(fb); await tx.wait(); toast(done, 7000); });
  }
  function feeAct(a, v) {
    const m = S.m; if (!m) return;
    if (a === "feeClaim") return feeTx("Claim rewards", fb => fb.claimRewards(), "Your holder rewards are in your wallet.");
    if (a === "feePay") return feeTx("Pay fees", fb => m.classic ? fb.payFees() : fb.claimCreatorFees(), "The waiting fees were paid to their wallets.");
    if (a === "feeMove") {
      const to = (window.prompt("Wallet that takes over this fee right, with anything still waiting. This cannot be undone by you.") || "").trim();
      if (!to) return; if (!ethers.isAddress(to)) { toast("That is not a wallet address."); return; }
      return feeTx("Hand over the fee right", fb => fb.moveFeeRight(Number(v), to), "The fee right now belongs to " + short(to) + ".");
    }
    if (a === "feeGive") {
      const pct = Number((window.prompt("How much of the creator's part to give away, in percent of the whole creator's part (for example 25). It cannot be taken back.") || "").replace(",", "."));
      if (!(pct > 0 && pct <= 100)) return;
      const to = (window.prompt("Give it to which wallet? Leave empty to give it to the coin's holders.") || "").trim();
      if (to && !ethers.isAddress(to)) { toast("That is not a wallet address."); return; }
      return feeTx("Give a fee share", fb => fb.giveFeeShare(Number(v), to || ethers.ZeroAddress, Math.round(pct * 100)), "Given: " + pct + "% of the creator's part to " + (to ? short(to) : "holders") + ".");
    }
  }
  async function findCoinMarket(coinAddr) {
    for (const mk of markets()) {
      const c = CFG.chains[mk.id];
      if (mk.key === S.marketKey || !c.rpcUrl) continue;
      try {
        const ro = new ethers.JsonRpcProvider(c.rpcUrl, Number(mk.id), { staticNetwork: true });
        if (await new ethers.Contract(mk.factory, FACTORY_ABI, ro).marketOf(coinAddr) !== ethers.ZeroAddress) return mk.key;
      } catch (_) { /* that network did not answer: keep looking */ }
    }
    return null;
  }
  async function loadBoard() {
    const byPair = S.pairs && S.cfg.pairToken;
    const n = Number(byPair ? await S.pairs.coinCountOf(S.cfg.pairToken) : await S.factory.coinCount());
    const from = Math.max(0, n - CFG.boardSize), idx = [];
    for (let i = n - 1; i >= from; i--) idx.push(i);
    const addrs = await Promise.all(idx.map(i => byPair ? S.pairs.coinsOfPair(S.cfg.pairToken, i) : S.factory.coins(i)));
    S.board = await Promise.all(addrs.map(a => readMarket(a, false)));
  }
  async function loadWallet() {
    if (!S.account || !S.ro) { S.bal = null; return; }
    const [native, stable] = await Promise.all([S.ro.getBalance(S.account), S.stable.c.balanceOf(S.account)]);
    S.bal = { native, stable };
  }
  async function loadTrades(m) {
    try {
      if (m.classic) {
        const mk = new ethers.Contract(m.marketAddr, CLASSIC_ABI, S.ro);
        const latest = await S.ro.getBlockNumber(), from = Math.max(0, latest - CFG.tradeLookbackBlocks);
        const [b, s] = await Promise.all([mk.queryFilter(mk.filters.Bought(), from, latest), mk.queryFilter(mk.filters.Sold(), from, latest)]);
        const rows = b.map(e => ({ side: "buy", who: e.args[0], usd: e.args[1], coins: e.args[2], native: false, blk: e.blockNumber, i: e.index }))
          .concat(s.map(e => ({ side: "sell", who: e.args[0], coins: e.args[1], usd: e.args[2], native: false, blk: e.blockNumber, i: e.index })));
        rows.sort((x, y) => y.blk - x.blk || y.i - x.i);
        return rows.slice(0, 10);
      }
      const mk = new ethers.Contract(m.marketAddr, MARKET_ABI, S.ro);
      const latest = await S.ro.getBlockNumber(), from = Math.max(0, latest - CFG.tradeLookbackBlocks);
      const [b, s] = await Promise.all([mk.queryFilter(mk.filters.Bought(), from, latest), mk.queryFilter(mk.filters.Sold(), from, latest)]);
      const rows = b.map(e => ({ side: "buy", who: e.args[0], coins: e.args[1], usd: e.args[2], native: e.args[3], blk: e.blockNumber, i: e.index }))
        .concat(s.map(e => ({ side: "sell", who: e.args[0], coins: e.args[2], usd: e.args[3], native: e.args[4], blk: e.blockNumber, i: e.index })));
      rows.sort((x, y) => y.blk - x.blk || y.i - x.i);
      return rows.slice(0, 10);
    } catch (_) { return []; }
  }
  async function refresh() {
    if (!S.factory) { renderAll(); return; }
    S.loading = (S.loading || 0) + 1; document.body.dataset.loading = "1";
    try {
      await loadWallet();
      if (S.view === "coin" && S.cur) {
        // a coin link can point at a coin launched through another factory than the chosen one: find it and switch
        const here = await S.factory.marketOf(S.cur);
        if (here !== ethers.ZeroAddress && S.pairs && S.cfg.pairToken) {
          const tok = (await new ethers.Contract(here, ["function stable() view returns (address)"], S.ro).stable()).toLowerCase();
          if (tok !== S.cfg.pairToken.toLowerCase()) {
            const first = (await S.factory.stable()).toLowerCase(), fac = S.cfg.factory.toLowerCase();
            const mk2 = markets().find(x => x.id === S.chainId && x.factory.toLowerCase() === fac && (x.pair ? x.pair.toLowerCase() === tok : first === tok));
            if (mk2 && mk2.key !== S.marketKey) { S.loading -= 1; if (!S.loading) delete document.body.dataset.loading; $("#netSel").value = mk2.key; await setChain(mk2.key); return; }
          }
        }
        if (here !== ethers.ZeroAddress) { S.missing = null; S.m = await readMarket(S.cur, true); S.trades = await loadTrades(S.m); S.feeBook = await readFeeBook(S.m); }
        else if (S.missing !== S.cur) {
          const key = await findCoinMarket(S.cur);
          if (key) { $("#netSel").value = key; await setChain(key); }
          else S.missing = S.cur;
        }
      }
      else await loadBoard();
    } catch (e) { toast("Could not read " + S.cfg.name + ". " + explain(e)); }
    S.loading -= 1; if (!S.loading) delete document.body.dataset.loading;
    renderAll();
  }

  /* ---------- rendering ---------- */
  const VIEWS = ["board", "coin", "launch", "how"];
  function go(view, coin) {
    if (coin) S.cur = coin;
    if (view === "coin" && !S.cur) view = "board";
    S.view = view; S.plan = null;
    try { const h = view === "coin" ? "coin-" + S.cur : view; if (location.hash !== "#" + h) location.hash = h; } catch (_) { /* optional */ }
    renderAll();
    try { window.scrollTo(0, 0); } catch (_) { /* optional */ }
    refresh();
  }
  function renderAll() {
    VIEWS.forEach(v => { $("#v-" + v).hidden = S.view !== v; });
    ["board", "launch", "how"].forEach(v => { const b = $("#nav-" + v), on = S.view === v || (v === "board" && S.view === "coin"); if (on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); });
    const wb = $("#walletBtn");
    wb.classList.toggle("on", !!S.account);
    $("#walletTxt").textContent = S.account ? short(S.account) + (S.bal ? " · " + fUsd(S.bal.stable) : "") : "Connect wallet";
    const faucet = S.cfg && S.cfg.faucet && S.account ? ' <button class="linkbtn" data-act="faucet">Get 10,000 test ' + esc(S.stable ? S.stable.symbol : "USD") + '</button> <button class="linkbtn" data-act="faucet" data-v="1000000">Get 1,000,000</button>' : "";
    $("#foot").innerHTML = (S.cfg ? "Network: " + esc(S.cfg.name) + ". Factory <span class=\"addr\">" + esc(S.cfg.factory) + "</span>." : "No network configured.") + faucet +
      " Not audited. Use at your own risk. <a class=\"linkbtn\" href=\"whitepaper.html\">White paper</a> <a class=\"linkbtn\" href=\"https://x.com/landingpadfun\" rel=\"noopener\">X</a> <a class=\"linkbtn\" href=\"https://t.me/landingpadfun\" rel=\"noopener\">Telegram</a> <a class=\"linkbtn\" href=\"https://github.com/w8nwzbf9h5-svg/jisr-launchpad\" rel=\"noopener\">GitHub</a> <a class=\"linkbtn\" href=\"./#contact\">Contact us</a>";
    renderXfers();
    // on a test network, offer the test money at the top of the page too, where a new visitor sees it
    const oldFaucet = $("#stripFaucet"); if (oldFaucet) oldFaucet.remove();
    if (faucet && !$("#strip").hidden) $("#stripTxt").insertAdjacentHTML("beforeend", ' <span id="stripFaucet">' + faucet + "</span>");
    if (S.view === "board") renderBoard();
    if (S.view === "coin") renderCoin();
  }
  function pills(m) {
    if (m.classic) return m.graduated ? '<span class="pill floor">Open pool</span>' : '<span class="pill">' + Math.floor(classicPct(m)) + "% of the curve</span>";
    if (!m.graduated) return '<span class="pill">' + (m.floorOut * 100n / SALE) + "% sold</span>";
    return '<span class="pill floor">Graduated</span><span class="pill floor">' + (m.curveOut === 0n ? "On the floor" : "Above the floor") + "</span>";
  }
  function progressPct(m) { return m.classic ? classicPct(m) : m.graduated ? 100 : Number(m.floorOut * 1000n / SALE) / 10; }
  function renderBoard() {
    const el = $("#rows");
    if (!S.factory) { el.innerHTML = '<div class="empty">No network is set up yet. Deploy the factory, then add its address to deployments.js.</div>'; return; }
    if (!S.board.length) { el.innerHTML = '<div class="empty">No coins yet on ' + esc(S.cfg.name) + '. <button class="linkbtn" data-act="nav" data-v="launch">Launch the first one</button>.</div>'; return; }
    el.innerHTML = S.board.map(m =>
      '<button class="row" data-act="open" data-v="' + esc(m.coinAddr) + '">' +
      ava(m) +
      '<span><span class="name">' + esc(m.name) + '</span><br><span class="tick">$' + esc(m.symbol) + " · " + short(m.coinAddr) + "</span></span>" +
      '<span class="mc">' + fUsd(mcap(m.price)) + "<small>MARKET CAP</small></span>" +
      '<span class="prog"><span class="runway' + (m.graduated ? " done" : "") + '" role="img" aria-label="' + Math.floor(progressPct(m)) + ' percent of the sale sold"><i style="width:' + progressPct(m) + '%"></i></span></span>' +
      '<span class="st">' + pills(m) + "</span></button>").join("");
  }
  // ---- PoEF: the reserve of this coin market, read from its contract by the PoEF service, independently of this page ----
  const POEF_API = "https://landingpad.fun/poef-api/v1/", poefSeen = {};
  const pill = (st) => '<span class="num" style="display:inline-block;min-width:74px;text-align:center;border:1px solid;border-radius:4px;padding:1px 7px;font-size:12px;font-weight:600;color:' + (st === "PASS" ? "#55d6ab" : st === "FAIL" ? "#e08a8a" : "inherit") + '">' + esc(st === "NOT APPLICABLE" ? "N/A" : st) + "</span>";
  function poefHtml(m) {
    if (String(S.chainId) !== "11155111") return '<p class="note">PoEF reads coin markets on Ethereum Sepolia only for now. This network is not covered yet, so nothing is shown here.</p>';
    const r = poefSeen[m.marketAddr.toLowerCase()];
    if (!r) return '<p class="note">Reading this market through the PoEF service…</p>';
    if (r.error) return '<p class="note">The PoEF service could not read this market just now. Nothing is shown rather than something made up. <a href="poef.html#fairness">About PoEF</a></p>';
    const money = (x) => (x == null ? "–" : "$" + (x >= 1 ? x.toLocaleString("en-US", { maximumFractionDigits: 2 }) : Number(x.toPrecision(3))));
    const pct = (x) => (x == null ? "–" : x > 1 ? "100%+" : (x * 100).toFixed(x < 0.1 ? 2 : 1) + "%");
    return '<div class="kv"><span>' + pill(r.solvency.reserve_integrity) + " Reserve covers the floor</span><b class=\"num\">" + money(r.floor_reserve) + " of " + money(r.floor_liability) + "</b></div>" +
      '<div class="kv"><span>' + pill(r.solvency.funded_liabilities) + " Contract holds what it accounts for</span><b class=\"num\">" + (r.accounted_total == null ? "not reported by this market" : money(r.held_by_contract) + " of " + money(r.accounted_total)) + "</b></div>" +
      '<div class="kv"><span>Reserve floor per coin, F = R ÷ S</span><b class="num">' + money(r.reserve_per_coin) + "</b></div>" +
      '<div class="kv"><span>Market cap backed by the reserve</span><b class="num">' + pct(r.coverage_of_market_cap) + "</b></div>" +
      '<p class="note">Read from the market contract by the PoEF service at block ' + Number(r.read_at_block).toLocaleString("en-US") + ", separately from this page. Test network. This is a reading of two conditions, not a certification and not an audit; it says nothing about the price. <a href=\"poef.html#fairness\">How PoEF checks</a></p>";
  }
  async function poefLoad(m) {
    if (String(S.chainId) !== "11155111" || !m || !m.marketAddr) return;
    const key = m.marketAddr.toLowerCase(), had = poefSeen[key];
    if (had && Date.now() - had.at < 60000) return;
    let r; try { const x = await fetch(POEF_API + "markets/sepolia-lp-" + key + "/reserves"); r = x.ok ? await x.json() : { error: true }; if (!r.solvency) r = { error: true }; } catch (e) { r = { error: true }; }
    r.at = Date.now(); poefSeen[key] = r;
    const card = document.getElementById("poefCard"); if (card && S.m && S.m.marketAddr.toLowerCase() === key) card.innerHTML = '<span class="label">Independent check, PoEF</span>' + poefHtml(S.m);
  }

  function renderCoin() {
    const m = S.m, el = $("#v-coin");
    if (S.missing === S.cur) { el.innerHTML = '<button class="back" data-act="nav" data-v="board">← All coins</button><div class="empty">This coin was not found on the networks this page lists. Check the link.</div>'; return; }
    if (!m || m.coinAddr !== S.cur) { el.innerHTML = '<button class="back" data-act="nav" data-v="board">← All coins</button><div class="empty">Loading the coin…</div>'; return; }
    if (m.classic) { renderCoinClassic(m, el); return; }
    poefLoad(m);
    const cover = m.liability > 0n ? Number(m.floorReserve * 1000n / m.liability) / 10 : null;
    const rise = Number(m.floorPrice * 10000n / m.salePrice) / 100 - 100;
    const left = mulDiv((SALE - m.floorOut) * m.floorPrice / SCALE, BPS, BPS - feeOf(m).fee, true);
    const third = m.graduated ? "<div><strong>" + fUsd(mcap(m.floorPrice)) + "</strong><small>Floor</small></div>" : "<div><strong>" + fUsd(left) + "</strong><small>Left in the sale</small></div>";
    const isCreator = S.account && S.account.toLowerCase() === m.creator.toLowerCase();
    el.innerHTML =
      '<button class="back" data-act="nav" data-v="board">← All coins</button>' +
      '<div class="chead">' + ava(m) + "<div><h1>" + esc(m.name) + "</h1>" +
      '<p><span class="num">$' + esc(m.symbol) + '</span> · created by <span class="num">' + short(m.creator) + "</span>" + (isCreator ? " (you)" : "") + " · " + esc(S.cfg.name) + "</p></div></div>" +
      addrRow(m) +
      (m.meta.description || m.meta.links.length ? '<div class="about">' +
        (m.meta.description ? '<p id="cDesc">' + esc(m.meta.description) + "</p>" : "") +
        (m.meta.links.length ? '<div class="chips" id="cLinks">' + m.meta.links.map(l => '<a class="chip sm" href="' + esc(l.href) + '" target="_blank" rel="noopener noreferrer nofollow">' + esc(l.label) + " ↗</a>").join("") + "</div>" : "") +
        '<p class="hint">Written by the coin\'s creator. The launchpad does not check it.</p></div>' : "") +
      '<div class="cgrid"><div class="col">' +
        '<div class="card stats o1"><div><strong id="sMc">' + fUsd(mcap(m.price)) + "</strong><small>Market cap</small></div><div><strong>" + fPrice(m.price) + "</strong><small>" + (m.graduated ? "Price" : "Fixed sale price") + "</small></div>" + third + "</div>" +
        '<div class="card o2"><div class="gradline"><span class="label">' + (m.graduated ? "Graduated" : "Sale progress") + '</span><span class="pills">' + pills(m) + "</span></div>" +
          '<div class="runway' + (m.graduated ? " done" : "") + '"><i style="width:' + progressPct(m) + '%"></i></div>' +
          '<p class="note">' + fTok(m.floorOut + m.curveOut) + " of 1.00B coins are held by buyers.</p></div>" +
        '<div class="card"><span class="label">Floor cover</span><div class="wallbox">' +
          '<div class="kv"><span>' + esc(S.stable.symbol) + ' in the floor reserve</span><b class="num" id="sReserve">' + fUsd(m.floorReserve) + "</b></div>" +
          '<div class="kv"><span>Needed to buy back every coin</span><b class="num">' + fUsd(m.liability) + "</b></div>" +
          '<div class="kv"><span>Cover</span><b class="num">' + (cover === null ? "No coins sold yet" : Math.floor(cover * 10) / 10 + "%") + "</b></div>" +
          '<div class="kv"><span>Floor price</span><b class="num">' + fPrice(m.floorPrice) + (rise > 0.005 ? " · up " + rise.toFixed(2) + "%" : "") + "</b></div>" +
          (S.stable.isUsd ? "" : '<div class="flag">Priced in ' + esc(S.stable.symbol) + ", not in dollars. The floor is a number of " + esc(S.stable.symbol) + ", so its dollar value moves with it.</div>") +
          '<p class="note">The contract that holds this reserve has no owner and no withdrawal function. <span class="addr">' + esc(m.marketAddr) + "</span></p></div></div>" +
        '<div class="card" id="poefCard"><span class="label">Independent check, PoEF</span>' + poefHtml(m) + "</div>" +
        feeBookHtml(m) +
        '<div class="card"><span class="label">Fees waiting</span>' +
          (S.feeBook && S.feeBook.market === m.marketAddr ? "" : '<div class="kv"><span>Creator, ' + pctOf(feeOf(m).creator) + '%</span><b class="num">' + fUsd(m.creatorFees) + "</b></div>") +
          '<div class="kv"><span>Launchpad, ' + pctOf(feeOf(m).platform) + '%</span><b class="num">' + fUsd(m.platformFees) + "</b></div>" +
          '<div class="chips" style="margin-top:8px">' + (S.feeBook && S.feeBook.market === m.marketAddr ? "" : '<button class="chip sm" data-act="claimCreator"' + (m.creatorFees === 0n ? " disabled" : "") + '>Pay the creator</button>') + '<button class="chip sm" data-act="sweepPlatform"' + (m.platformFees === 0n ? " disabled" : "") + ">Pay the launchpad</button></div>" +
          '<p class="note">Every trade pays the fees out automatically. A fee waits here only when its wallet could not receive it at that moment; then anyone can press Pay, and the money can only go to the creator and to the launchpad wallet.</p></div>' +
        '<div class="card"><span class="label">Latest trades</span><div class="trades">' +
          ((S.trades || []).length ? S.trades.map(t => '<div class="tr"><span class="pill ' + t.side + '">' + t.side + "</span><span>" + (t.side === "buy" ? "paid " : "to ") + esc(t.native ? S.cfg.native : S.stable.symbol) +
            '<br><span class="who">' + short(t.who) + "</span></span><span class=\"amt\">" + fUsd(t.usd) + "<small>" + fTok(t.coins) + "</small></span></div>").join("") : '<p class="note">No recent trades.</p>') +
        "</div></div>" +
      '</div><div class="side"><div class="card" id="trade"></div><div class="card" id="laneCard" hidden></div></div></div>';
    renderTrade();
    renderLane().catch(() => {});
  }
  function renderCoinClassic(m, el) {
    const isCreator = S.account && m.creator && S.account.toLowerCase() === m.creator.toLowerCase(), f = feeOf(m);
    const third = m.graduated ? "<div><strong>" + fUsd(m.real) + "</strong><small>In the pool</small></div>" : "<div><strong>" + fUsd(mcap(m.gradPrice)) + "</strong><small>End of the curve</small></div>";
    el.innerHTML =
      '<button class="back" data-act="nav" data-v="board">← All coins</button>' +
      '<div class="chead">' + ava(m) + "<div><h1>" + esc(m.name) + "</h1>" +
      '<p><span class="num">$' + esc(m.symbol) + '</span> · created by <span class="num">' + short(m.creator) + "</span>" + (isCreator ? " (you)" : "") + " · " + esc(S.cfg.name) + " · classic curve</p></div></div>" +
      addrRow(m) +
      (m.meta.description || m.meta.links.length ? '<div class="about">' +
        (m.meta.description ? '<p id="cDesc">' + esc(m.meta.description) + "</p>" : "") +
        (m.meta.links.length ? '<div class="chips" id="cLinks">' + m.meta.links.map(l => '<a class="chip sm" href="' + esc(l.href) + '" target="_blank" rel="noopener noreferrer nofollow">' + esc(l.label) + " ↗</a>").join("") + "</div>" : "") +
        '<p class="hint">Written by the coin\'s creator. The launchpad does not check it.</p></div>' : "") +
      '<div class="cgrid"><div class="col">' +
        '<div class="card stats o1"><div><strong id="sMc">' + fUsd(mcap(m.price)) + "</strong><small>Market cap</small></div><div><strong>" + fPrice(m.price) + "</strong><small>Price</small></div>" + third + "</div>" +
        '<div class="card o2"><div class="gradline"><span class="label">' + (m.graduated ? "Open pool" : "Curve progress") + '</span><span class="pills">' + pills(m) + "</span></div>" +
          '<div class="runway' + (m.graduated ? " done" : "") + '"><i style="width:' + progressPct(m) + '%"></i></div>' +
          '<p class="note">' + fTok(m.out) + " of 1.00B coins are held by buyers." + (m.graduated ? " The curve has ended: the coin trades in an open pool with no cap." : " At the end of the curve the coin goes on as an open pool, at the same price.") + "</p></div>" +
        '<div class="card"><span class="label">The pool</span><div class="wallbox">' +
          '<div class="kv"><span>' + esc(S.stable.symbol) + ' really in the pool</span><b class="num" id="sReserve">' + fUsd(m.real) + "</b></div>" +
          '<div class="kv"><span>Trading fee</span><b class="num">' + pctOf(f.fee) + "%: creator " + pctOf(f.creator) + " · launchpad " + pctOf(f.platform) + " · stays in the pool " + pctOf(f.fee - f.creator - f.platform) + "</b></div></div>" +
          '<div class="flag">No floor. Nothing backs the price: if holders sell, it can fall to nearly zero. This is option 1, the classic curve.</div>' +
          '<p class="note">The contract has no owner and no withdrawal function: it pays sellers by formula, and the fee shares to the creator and the launchpad. <span class="addr">' + esc(m.marketAddr) + "</span></p></div>" +
        feeBookHtml(m) +
        '<div class="card"><span class="label">Latest trades</span><div class="trades">' +
          ((S.trades || []).length ? S.trades.map(t => '<div class="tr"><span class="pill ' + t.side + '">' + t.side + "</span><span>" + (t.side === "buy" ? "paid " : "to ") + esc(S.stable.symbol) +
            '<br><span class="who">' + short(t.who) + "</span></span><span class=\"amt\">" + fUsd(t.usd) + "<small>" + fTok(t.coins) + "</small></span></div>").join("") : '<p class="note">No recent trades.</p>') +
        "</div></div>" +
      '</div><div class="side"><div class="card" id="trade"></div></div></div>';
    renderTrade();
  }
  function renderTradeClassic(m, el) {
    let h = '<div class="tabs" role="tablist"><button role="tab" data-act="tab" data-v="buy" aria-selected="' + (S.tab === "buy") + '">Buy</button><button role="tab" data-act="tab" data-v="sell" aria-selected="' + (S.tab === "sell") + '">Sell</button></div>';
    if (S.tab === "buy") {
      h += '<div class="field"><label for="buyAmt">You pay</label><div class="amt-in"><input id="buyAmt" inputmode="decimal" autocomplete="off" placeholder="0.0" value="' + esc(S.buyAmt) + '"><span>' + esc(S.stable.symbol) + "</span></div>" +
        '<div class="hint">Balance: ' + (S.bal ? fStable(S.bal.stable) : "connect a wallet to see it") + "</div></div>" +
        '<div class="hint">Classic curve: no floor and no protection. The price moves with every buy and sell.</div>' +
        '<div id="quote"></div><button class="btn primary wide" id="goBtn" data-act="buy">Buy $' + esc(m.symbol) + "</button>";
    } else {
      h += '<div class="field"><label for="sellAmt">You sell</label><div class="amt-in"><input id="sellAmt" inputmode="decimal" autocomplete="off" placeholder="0" value="' + esc(S.sellAmt) + '"><span>' + esc(m.symbol) + "</span></div>" +
        '<div class="hint">You hold ' + (S.account ? fTok(m.held) : "nothing yet: connect a wallet") + '</div><div class="chips">' + [25, 50, 100].map(v => '<button class="chip sm" data-act="pct" data-v="' + v + '">' + v + "%</button>").join("") + "</div></div>" +
        '<div id="quote"></div><button class="btn sell wide" id="goBtn" data-act="sell">Sell $' + esc(m.symbol) + "</button>";
    }
    el.innerHTML = h;
    updateQuote();
  }
  /* A classic-curve quote is asked from the contract itself (quoteBuy, quoteSell), so the page and the contract cannot disagree. */
  async function buildPlanClassic() {
    const m = S.m, mk = new ethers.Contract(m.marketAddr, CLASSIC_ABI, S.ro), f = feeOf(m);
    const feeLine = base => '<div class="kv"><span>Trading fee, ' + pctOf(f.fee) + '%</span><b>' + fUsd(base * f.fee / BPS) + "</b></div>" +
      '<div class="sub">Creator ' + fUsd(base * f.creator / BPS) + " · stays in the pool " + fUsd(base * (f.fee - f.creator - f.platform) / BPS) + " · launchpad " + fUsd(base * f.platform / BPS) + "</div>";
    if (S.tab === "buy") {
      const amt = parseAmt(S.buyAmt, S.stable.dec);
      if (amt === null) return { html: '<div class="warn">That amount is not a number.</div>' };
      if (amt === 0n) return { html: '<div class="hint">Enter an amount to see what you get.</div>' };
      const [coins, used, reaches] = await mk.quoteBuy(amt);
      if (coins === 0n) return { html: '<div class="warn">That is too small to buy any coins.</div>' };
      const html = '<div class="kv"><span>Cost</span><b>' + fUsd(used) + "</b></div>" + feeLine(used) +
        '<div class="kv big"><span>You receive</span><b>' + fTok(coins) + " " + esc(m.symbol) + "</b></div>" +
        (reaches ? '<div class="flag"><b>This buy ends the curve.</b> It stops at the end price' + (used < amt ? ", so only " + fUsd(used) + " of your " + fUsd(amt) + " is used" : "") + ". The coin goes on as an open pool.</div>" : "") +
        '<div class="flag">No floor: what you pay can be lost if others sell.</div>';
      if (S.bal && amt > S.bal.stable) return { html: html + '<div class="warn">Your balance is lower than this amount.</div>' };
      return { ok: true, html, plan: { kind: "buy", classic: true, amt, coins, used } };
    }
    const amt = parseAmt(S.sellAmt, 18);
    if (amt === null) return { html: '<div class="warn">That amount is not a number.</div>' };
    if (amt === 0n) return { html: '<div class="hint">Enter how many coins to sell.</div>' };
    if (S.account && amt > m.held) return { html: '<div class="warn">You hold ' + fTok(m.held) + ". Lower the amount.</div>" };
    const out = await mk.quoteSell(amt);
    if (out === 0n) return { html: '<div class="warn">That amount cannot be sold.</div>' };
    const gross = mulDiv(out, BPS, BPS - f.fee, false);
    const html = '<div class="kv"><span>Sale value</span><b>' + fUsd(gross) + "</b></div>" + feeLine(gross) +
      '<div class="kv big"><span>You receive</span><b>' + fStable(out) + "</b></div>";
    return { ok: true, html, plan: { kind: "sell", classic: true, coins: amt, out } };
  }
  async function doBuyClassic() {
    await run("Buy", async () => {
      S.m = await readMarket(S.cur, true);
      const r = await buildPlan(); if (!r.ok) { toast("The quote changed. Check it and try again."); return; }
      const p = r.plan, mk = new ethers.Contract(S.m.marketAddr, CLASSIC_ABI, S.signer);
      await ensureAllowance(S.stable.addr, S.m.marketAddr, p.amt);
      toast("Confirm the buy in your wallet…", 60000);
      const tx = await mk.buy(p.amt, slipDown(p.coins), deadline());
      toast("Buying… waiting for the network.", 60000);
      await tx.wait();
      S.buyAmt = "";
      toast("Bought " + fTok(p.coins) + " " + S.m.symbol + ".");
    });
  }
  async function doSellClassic() {
    await run("Sell", async () => {
      S.m = await readMarket(S.cur, true);
      const r = await buildPlan(); if (!r.ok) { toast("The quote changed. Check it and try again."); return; }
      const p = r.plan, mk = new ethers.Contract(S.m.marketAddr, CLASSIC_ABI, S.signer);
      await ensureAllowance(S.m.coinAddr, S.m.marketAddr, p.coins);
      toast("Confirm the sale in your wallet…", 60000);
      const tx = await mk.sell(p.coins, slipDown(p.out), deadline());
      toast("Selling… waiting for the network.", 60000);
      await tx.wait();
      S.sellAmt = "";
      toast("Sold " + fTok(p.coins) + " " + S.m.symbol + " for " + fStable(p.out) + ".");
    });
  }
  function payChips(act, sel) {
    return [["stable", S.stable.symbol]].concat(S.hasNative ? [["native", S.cfg.native]] : []).map(([v, l]) => '<button class="chip" data-act="' + act + '" data-v="' + v + '" aria-pressed="' + (sel === v) + '">' + esc(l) + "</button>").join("");
  }
  function renderTrade() {
    const m = S.m, el = $("#trade"); if (!m || !el) return;
    if (m.classic) { renderTradeClassic(m, el); return; }
    let h = '<div class="tabs" role="tablist"><button role="tab" data-act="tab" data-v="buy" aria-selected="' + (S.tab === "buy") + '">Buy</button><button role="tab" data-act="tab" data-v="sell" aria-selected="' + (S.tab === "sell") + '">Sell</button></div>';
    const unit = S.payWith === "stable" ? S.stable.symbol : S.cfg.native;
    if (S.cfg.lane) {
      h += '<div class="stack"><div class="chips" role="group" aria-label="How to trade">' + [["instant", "Instant"], ["batch", "Fair batch"]].map(([v, l]) => '<button class="chip" data-act="mode" data-v="' + v + '" aria-pressed="' + (S.mode === v) + '">' + l + "</button>").join("") +
        '</div><div class="hint">' + (S.mode === "batch" ? "Orders are collected for 2 minutes. Buys and sells in the batch are matched first, and everyone in it gets one price. Nobody can trade between two orders of the same batch. Paid in " + esc(S.stable.symbol) + " only." : "Your trade goes through now, at the price of this moment.") + "</div>" +
        (S.mode === "batch" ? '<div class="chips" role="group" aria-label="Price tolerance">' + [[100, "1%"], [200, "2%"], [500, "5%"], [1000, "10%"]].map(([v, l]) => '<button class="chip sm" data-act="laneTol" data-v="' + v + '" aria-pressed="' + (S.laneTol === v) + '">' + l + "</button>").join("") +
          '</div><div class="hint">How far the batch price may be from this quote. Further away, your order is left out and you get everything back.' + (S.laneTol > 500 ? " <b>Above 5%, a bot that trades just before the batch could take part of the difference.</b>" : "") + "</div>" : "") + "</div>";
    }
    if (S.tab === "buy") {
      const bal = S.bal ? (S.payWith === "stable" ? fStable(S.bal.stable) : fNative(S.bal.native)) : "connect a wallet to see it";
      h += '<div class="field"><label for="buyAmt">You pay</label><div class="amt-in"><input id="buyAmt" inputmode="decimal" autocomplete="off" placeholder="0.0" value="' + esc(S.buyAmt) + '"><span>' + esc(unit) + "</span></div>" +
        '<div class="hint">Balance: ' + bal + "</div></div>" +
        '<div class="stack"><div class="chips" role="group" aria-label="Pay with">' + payChips("payWith", S.payWith) + "</div></div>" +
        (S.cfg.protection && S.payWith === "stable" ? '<div class="stack"><div class="flabel">Protect part of this buy</div><div class="chips" role="group" aria-label="Protect part of this buy">' +
          [[0, "None"], [3000, "30%"], [5000, "50%"], [7000, "70%"]].map(([v, l]) => '<button class="chip" data-act="protect" data-v="' + v + '" aria-pressed="' + (S.protect === v) + '">' + l + "</button>").join("") +
          '</div><div class="hint">The protected part buys no coins and does not move the price. It is kept in your name and comes back, with no fee, when you sell. A protected buy has no 2.5% wallet limit. The more you protect, the smaller your loss in a fall and the smaller your gain in a rise.</div></div>' : "") +
        '<div id="quote"></div><button class="btn primary wide" id="goBtn" data-act="buy">Buy $' + esc(m.symbol) + "</button>";
    } else {
      h += '<div class="field"><label for="sellAmt">You sell</label><div class="amt-in"><input id="sellAmt" inputmode="decimal" autocomplete="off" placeholder="0" value="' + esc(S.sellAmt) + '"><span>' + esc(m.symbol) + "</span></div>" +
        '<div class="hint">You hold ' + (S.account ? fTok(m.held) : "nothing yet: connect a wallet") + '</div><div class="chips">' + [25, 50, 100].map(v => '<button class="chip sm" data-act="pct" data-v="' + v + '">' + v + "%</button>").join("") + "</div></div>" +
        (S.recvOn ? "" : '<div class="stack"><div class="flabel">Receive in</div><div class="chips" role="group" aria-label="Receive in">' + payChips("recvIn", S.recvIn) + "</div></div>") +
        (bridgeDests().length ? '<div class="stack"><div class="flabel">Receive on</div><div class="chips" role="group" aria-label="Receive on">' +
          [{ id: "", name: S.cfg.name.replace(/ testnet$/, "") }].concat(bridgeDests()).map(d => '<button class="chip" data-act="recvOn" data-v="' + esc(d.id) + '" aria-pressed="' + (S.recvOn === d.id) + '">' + esc(d.name) + "</button>").join("") + "</div></div>" : "") +
        '<div id="quote"></div><button class="btn sell wide" id="goBtn" data-act="sell">Sell $' + esc(m.symbol) + "</button>";
    }
    el.innerHTML = h;
    updateQuote();
  }
  function feeRows(q, base) {
    const f = feeOf(S.m).fee;
    return '<div class="kv"><span>' + esc(tr("Trading fee, {p}%", { p: (Number(f) / 100).toString() })) + '</span><b>' + fUsd(base * f / BPS) + "</b></div>" +
      '<div class="sub">Creator ' + fUsd(q.creatorFee) + " · floor reserve " + fUsd(q.communityFee) + " · launchpad " + fUsd(q.platformFee) + "</div>";
  }
  const path = (a, b) => [a, b];
  const slipUp = v => v + v * BigInt(CFG.slippageBps) / BPS, slipDown = v => v - v * BigInt(CFG.slippageBps) / BPS;
  function parseAmt(txt, dec) { try { const t = String(txt).replace(/,/g, ".").trim(); if (!t) return 0n; return ethers.parseUnits(t, dec); } catch (_) { return null; } }

  /* Work out the trade the inputs describe. Returns {ok, html, plan}. */
  async function buildPlan() {
    if (S.m && S.m.classic) return buildPlanClassic();
    const m = S.m;
    if (S.tab === "buy") {
      const amt = parseAmt(S.buyAmt, S.payWith === "stable" ? S.stable.dec : 18);
      if (amt === null) return { html: '<div class="warn">That amount is not a number.</div>' };
      if (amt === 0n) return { html: '<div class="hint">Enter an amount to see what you get.</div>' };
      const mine = !!(S.account && m.creator && m.creatorMax && S.account.toLowerCase() === m.creator.toLowerCase());
      const cRoom = mine ? CREATOR_MAX - (m.held || 0n) : null;
      if (mine && cRoom <= 0n) return { html: '<div class="warn">You created this coin, and your wallet already holds 5% of its supply, the most the creator\'s wallet can hold. Another wallet can buy more.</div>' };
      let room = MAX_WALLET + (m.uncapped || 0n) - (m.held || 0n); if (mine && cRoom < room) room = cRoom;
      const protecting = S.cfg.noCap && S.payWith === "stable" && S.protect > 0;
      if (room <= 0n && !protecting) return { html: '<div class="warn">You already hold 2.5% of this coin, the most one wallet can hold without protection. A protected buy has no wallet limit.</div>' };
      let budget = amt;
      if (S.payWith === "native") budget = (await S.router.getAmountsOut(slipDown(amt), path(S.weth, S.stable.addr)))[1];
      const bps = S.cfg.protection && S.payWith === "stable" ? S.protect : 0;
      const coins = coinsForBudget(m, budget, room, bps, cRoom);
      const q = coins > 0n ? (bps ? quoteBuyProtected(m, coins, bps) : quoteBuy(m, coins)) : null;
      if (!q) return { html: '<div class="warn">That is too small to buy any coins.</div>' };
      const trimmed = q.total < budget - budget / 200n;
      const after = Object.assign({}, m, { floorOut: m.floorOut + q.fromFloor, curveOut: m.curveOut + q.fromCurve });
      const back = quoteSell(Object.assign(after, { premiumReserve: m.premiumReserve + q.premiumPart }), coins);
      const floorBack = mulDiv(coins, m.floorPrice, SCALE, false) * (BPS - feeOf(m).fee) / BPS;
      let html = '<div class="kv"><span>Cost</span><b>' + fUsd(q.total) + "</b></div>" + feeRows(q, q.total) +
        '<div class="kv"><span>If you sell back at the floor</span><b>' + fUsd(floorBack) + "</b></div>" +
        '<div class="kv big"><span>You receive</span><b>' + fTok(coins) + " " + esc(m.symbol) + "</b></div>" +
        (q.kept > 0n ? '<div class="kv"><span>Kept in your name, back when you sell</span><b>' + fUsd(q.kept) + "</b></div>" : "") +
        (bps && q.kept === 0n ? '<div class="sub">This buy is still inside the sale, at the floor price, so there is nothing above the floor to protect.</div>' : "") +
        (S.payWith === "native" ? '<div class="sub">Your ' + esc(S.cfg.native) + " is swapped to " + esc(S.stable.symbol) + " on the way in. Anything unused comes straight back.</div>" : "") +
        (q.fromCurve > 0n ? '<div class="flag">' + fTok(q.fromCurve) + " of these coins are priced above the floor. Selling right away would return " + fUsd(back ? back.net : 0n) + ".</div>" : "") +
        (!m.graduated && m.floorOut + q.fromFloor === SALE ? '<div class="flag"><b>This buy sells out the sale.</b> The coin graduates.</div>' : "") +
        (mine ? '<div class="sub">You created this coin. The creator\'s wallet holds 5% of its supply at most, with or without protection; larger buys need another wallet.</div>' : "") +
        (trimmed ? '<div class="flag"><b>Trimmed.</b> The wallet limit of 2.5%, or the coins left, caps this buy at ' + fUsd(q.total) + ". The rest stays in your wallet.</div>" : "");
      if (S.bal && amt > (S.payWith === "stable" ? S.bal.stable : S.bal.native)) return { html: html + '<div class="warn">Your balance is lower than this amount.</div>' };
      if (S.cfg.lane && S.mode === "batch") {
        if (S.payWith !== "stable" || bps) return { html: '<div class="warn">The fair batch takes ' + esc(S.stable.symbol) + " only, with no protection.</div>" };
        const most = q.total + q.total * BigInt(S.laneTol) / BPS;
        return { ok: true, plan: { kind: "buy", coins, q, batch: true, most }, html:
          '<div class="kv"><span>Price now, fee included</span><b>' + fUsd(q.total) + "</b></div>" +
          '<div class="kv big"><span>You receive</span><b>' + fTok(coins) + " " + esc(m.symbol) + "</b></div>" +
          '<div class="kv"><span>You deposit, at most</span><b>' + fUsd(most) + "</b></div>" +
          '<div class="sub">The batch closes in ' + laneLeft() + ". You pay the batch price, the same for every buyer in it; the rest of your deposit comes back with your coins.</div>" };
      }
      return { ok: true, html, plan: { kind: "buy", coins, q, value: amt, bps } };
    }
    const amt = parseAmt(S.sellAmt, 18);
    if (amt === null) return { html: '<div class="warn">That amount is not a number.</div>' };
    if (amt === 0n) return { html: '<div class="hint">Enter how many coins to sell.</div>' };
    if (S.account && amt > m.held) return { html: '<div class="warn">You hold ' + fTok(m.held) + ". Lower the amount.</div>" };
    const q = quoteSell(m, amt);
    if (!q || q.net === 0n) return { html: '<div class="warn">That amount cannot be sold.</div>' };
    const dest = S.recvOn ? bridgeDests().find(d => d.id === S.recvOn) : null;
    if (dest) {
      // sold here, paid out on another network through Circle
      const f = await bridgeFees(dest.domain), maxFee = bridgeMaxFee(q.net, f), minOut = slipDown(q.net);
      const top = '<div class="kv"><span>Sale value</span><b>' + fUsd(q.gross) + "</b></div>" + feeRows(q, q.gross);
      if (maxFee >= minOut) return { html: top + '<div class="warn">This sale is too small to send to ' + esc(dest.name) + ": Circle's fee for the transfer is about " + fStable(maxFee) + ".</div>" };
      return { ok: true, plan: { kind: "sell", coins: amt, q, nativeOut: 0n, bridge: { dest } }, html: top +
        '<div class="kv"><span>Transfer fee (Circle), up to</span><b>' + fStable(maxFee) + "</b></div>" +
        '<div class="kv big"><span>You receive on ' + esc(dest.name) + "</span><b>about " + fStable(q.net - maxFee) + "</b></div>" +
        '<div class="sub">' + (f.forward
          ? "Sent to your own address on " + esc(dest.name) + ". Circle delivers it there, usually within a few minutes."
          : "Sent to your own address on " + esc(dest.name) + ". When Circle confirms it, usually within 20 minutes, you claim it from this page. Claiming needs a little " + esc(CFG.chains[dest.id].native) + " on " + esc(dest.name) + " for the network fee.") + "</div>" };
    }
    if (S.cfg.lane && S.mode === "batch") {
      const least = q.net - q.net * BigInt(S.laneTol) / BPS;
      return { ok: true, plan: { kind: "sell", coins: amt, q, batch: true, least }, html:
        '<div class="kv"><span>Price now, after the fee</span><b>' + fUsd(q.net) + "</b></div>" +
        '<div class="kv big"><span>You receive, at least</span><b>' + fUsd(least) + "</b></div>" +
        '<div class="sub">The batch closes in ' + laneLeft() + ". Every seller in it gets the same price. Your coins are held for the batch and come back if your order is left out.</div>" };
    }
    let back = 0n;
    if (S.cfg.protection && S.account && m.kept > 0n) back = await new ethers.Contract(m.marketAddr, MARKET_ABI, S.ro).protectionReturnFor(S.account, amt);
    q.net += back;
    let nativeOut = 0n;
    if (S.recvIn === "native") nativeOut = (await S.router.getAmountsOut(q.net, path(S.stable.addr, S.weth)))[1];
    const html = '<div class="kv"><span>Sale value</span><b>' + fUsd(q.gross) + "</b></div>" + feeRows(q, q.gross) +
      (back > 0n ? '<div class="kv"><span>Your protected money, back with no fee</span><b>' + fUsd(back) + "</b></div>" : "") +
      '<div class="kv big"><span>You receive</span><b>' + (S.recvIn === "native" ? fNative(nativeOut) : fStable(q.net)) + "</b></div>" +
      (S.recvIn === "native" ? '<div class="sub">About ' + fUsd(q.net) + ", swapped to " + esc(S.cfg.native) + ".</div>" : "") +
      (!m.graduated ? '<div class="flag">Sold back at the fixed sale price. These coins go back on sale.</div>' : "");
    return { ok: true, html, plan: { kind: "sell", coins: amt, q, nativeOut } };
  }
  async function updateQuote() {
    const q = $("#quote"), btn = $("#goBtn"); if (!q || !btn) return;
    const seq = ++S.quoteSeq;
    let r;
    try { r = await buildPlan(); } catch (e) { r = { html: '<div class="warn">' + esc(explain(e)) + "</div>" }; }
    if (seq !== S.quoteSeq) return;
    S.plan = r.ok ? r.plan : null;
    q.innerHTML = '<div class="quote num">' + r.html + "</div>";
    if (!S.account) { btn.textContent = "Connect wallet"; btn.dataset.act = "connect"; btn.disabled = false; }
    else if (!S.signer) { btn.textContent = "Switch wallet to " + S.cfg.name; btn.dataset.act = "connect"; btn.disabled = false; }
    else btn.disabled = !r.ok || S.busy;
    reinjectCard().catch(() => {});
  }

  /* ---------- re-inject: buy with the money set aside in your name ----------
     A normal buy at the current price, with the normal fee, paid from the set-aside balance. The coins it
     buys are ordinary coins: they count toward the wallet limit and are not protected. Shown only on a
     market whose contract has the function. */
  const REINJECT_SEL = "5330f81c", reinjHas = {};
  /* A market is a minimal proxy (EIP-1167) of the factory's template: the proxy's own code is 45 bytes and names
     the template, so the function is looked for in the template's code. */
  async function hasReinject(addr) {
    if (!(addr in reinjHas)) {
      try {
        let code = (await S.ro.getCode(addr)).toLowerCase();
        const px = /^0x363d3d373d3d3d363d73([0-9a-f]{40})5af43d82803e903d91602b57fd5bf3$/.exec(code);
        if (px) code = (await S.ro.getCode("0x" + px[1])).toLowerCase();
        reinjHas[addr] = code.includes(REINJECT_SEL);
      } catch (e) { return false; }
    }
    return reinjHas[addr];
  }
  function reinjectPlan(m, pct) {
    const budget = m.kept * BigInt(pct) / 100n, room = MAX_WALLET + (m.uncapped || 0n) - (m.held || 0n);
    const coins = room > 0n ? coinsUpTo(m, budget, room, 0) : 0n;
    if (coins <= 0n) return { coins: 0n, room };
    const q = quoteBuy(m, coins); return { coins, q, room, left: m.kept - q.total };
  }
  async function reinjectCard() {
    const host = $("#quote"), m = S.m; let box = $("#reinj");
    if (!host || !m || !S.account || !S.cfg.protection || !(m.kept > 0n) || !(await hasReinject(m.marketAddr))) { if (box) box.remove(); return; }
    if (!box) { box = document.createElement("div"); box.id = "reinj"; box.className = "quote num"; box.style.marginTop = "12px"; host.parentNode.insertBefore(box, host.nextSibling); }
    const pct = S.reinjPct || 50, r = reinjectPlan(m, pct);
    const pick = [25, 50, 100].map(v => '<button type="button" class="btn' + (v === pct ? " primary" : "") + '" data-reinj-pct="' + v + '">' + v + "%</button>").join(" ");
    box.innerHTML = '<div class="kv"><span>Set aside in your name</span><b>' + fUsd(m.kept) + "</b></div>" +
      '<div class="sub">Re-inject: put part of it back into this coin as a normal buy at the current price.</div><div style="display:flex;gap:8px;flex-wrap:wrap;margin:8px 0">' + pick + "</div>" +
      (r.coins > 0n
        ? '<div class="kv"><span>Coins you receive</span><b>' + fTok(r.coins) + " " + esc(m.symbol) + "</b></div>" +
          '<div class="kv"><span>Paid from your set-aside money, fee included</span><b>' + fUsd(r.q.total) + "</b></div>" +
          '<div class="kv"><span>Fee (' + (Number(feeOf(m).fee) / 100).toFixed(2) + '%)</span><b>' + fUsd(r.q.creatorFee + r.q.platformFee + r.q.communityFee) + "</b></div>" +
          '<div class="kv"><span>Still set aside after this</span><b>' + fUsd(r.left) + "</b></div>" +
          '<div class="flag">These coins are not protected. If others sell before you, you can lose what they cost above the floor. They count toward the 2.5% wallet limit.</div>' +
          '<button type="button" class="btn primary" data-reinj-go="1"' + (S.busy || !S.signer ? " disabled" : "") + ">Re-inject " + fUsd(r.q.total) + "</button>"
        : '<div class="warn">' + (r.room <= 0n ? "This wallet is at the 2.5% limit for ordinary coins, so nothing can be re-injected now." : "That amount is too small to buy a coin.") + "</div>");
  }
  async function reinjectGo() {
    const m = S.m; if (!m || S.busy) return; const r = reinjectPlan(m, S.reinjPct || 50); if (!(r.coins > 0n)) return;
    S.busy = true;
    try {
      const mk = new ethers.Contract(m.marketAddr, MARKET_ABI, S.signer), most = slipUp(r.q.total) > m.kept ? m.kept : slipUp(r.q.total);
      toast("Confirm the re-inject in your wallet…", 60000);
      const tx = await mk.reinject(r.coins, most, deadline());
      toast("Re-injecting… waiting for the network.", 60000); await tx.wait();
      toast("Re-injected: " + fTok(r.coins) + " " + m.symbol + " bought with your set-aside money.");
    } catch (e) { toast(explain(e), 9000); }
    S.busy = false; await refresh();
  }
  document.addEventListener("click", e => {
    const t = e.target.closest && e.target.closest("[data-reinj-pct],[data-reinj-go]"); if (!t) return;
    if (t.dataset.reinjPct) { S.reinjPct = Number(t.dataset.reinjPct); reinjectCard().catch(() => {}); } else reinjectGo();
  });

  /* ---------- transactions ---------- */
  /* ---------- selling here, receiving on another network (Circle CCTP) ---------- */
  const cctpEnv = () => S.cfg.cctpEnv || CFG.cctp[S.cfg.test ? "test" : "main"];
  /* Networks the proceeds of a sale on this network can be sent to. */
  function bridgeDests() {
    if (!S.cfg || !S.cfg.bridge || S.cfg.cctp == null) return [];
    return Object.keys(CFG.chains).filter(id => id !== String(S.chainId) && CFG.chains[id].cctp != null && CFG.chains[id].cctp !== S.cfg.cctp && !!CFG.chains[id].test === !!S.cfg.test)
      .map(id => ({ id, name: CFG.chains[id].name.replace(/ testnet$/, ""), domain: CFG.chains[id].cctp }));
  }
  /* Circle's current fees for a route. Read from Circle each time, because the delivery fee follows gas prices. */
  async function bridgeFees(dstDomain, fresh) {
    const key = S.chainId + ":" + S.cfg.cctp + ">" + dstDomain, hit = S.feeCache[key];
    if (!fresh && hit && Date.now() - hit.at < 60000) return hit.v;
    let list;
    try {
      const r = await fetch(cctpEnv().api + "/v2/burn/USDC/fees/" + S.cfg.cctp + "/" + dstDomain + "?forward=true");
      if (!r.ok) throw new Error("status " + r.status);
      list = await r.json();
    } catch (_) { throw new Error("Could not read Circle's transfer fees. Try again in a moment."); }
    const pick = t => (Array.isArray(list) ? list : []).find(x => x && Number(x.finalityThreshold) === t);
    const e = pick(1000) || pick(2000);
    if (!e) throw new Error("Circle does not offer this route right now.");
    const ff = e.forwardFee && typeof e.forwardFee === "object" ? e.forwardFee : null;
    const fwdNum = ff ? Number(ff.med != null ? ff.med : ff.medium != null ? ff.medium : ff.high != null ? ff.high : ff.low) : 0;
    const rate = Number(e.minimumFee);
    if (!(rate >= 0) || rate > 100 || !(fwdNum >= 0)) throw new Error("Circle's fee answer was not understood. Try again in a moment.");
    // rate is in basis points and may have decimals; keep it as hundredths of a basis point
    const v = { threshold: Number(e.finalityThreshold), rateX100: BigInt(Math.ceil(rate * 100)), forwardFee: BigInt(Math.ceil(fwdNum)), forward: fwdNum > 0 };
    S.feeCache[key] = { at: Date.now(), v };
    return v;
  }
  /* The most Circle may take from an amount: its delivery fee plus its percentage fee, rounded up. */
  const bridgeMaxFee = (amount, f) => f.forwardFee + (amount * f.rateX100 + 999999n) / 1000000n;

  /* Cross-network sales made from this browser, kept so their progress can be shown and a delivery claimed. */
  const XFER_KEY = "jisr.xfers", HEX = /^0x[0-9a-fA-F]+$/, TXH = /^0x[0-9a-fA-F]{64}$/;
  function xfers() { try { const a = JSON.parse(localStorage.getItem(XFER_KEY) || "[]"); return Array.isArray(a) ? a.filter(x => x && TXH.test(x.hash || "")) : []; } catch (_) { return []; } }
  function putXfers(a) { try { localStorage.setItem(XFER_KEY, JSON.stringify(a.slice(0, 20))); } catch (_) { /* optional */ } }
  function saveXfer(x) { putXfers([x].concat(xfers().filter(y => y.hash !== x.hash))); renderXfers(); pollXfers(); }
  function patchXfer(hash, patch) { putXfers(xfers().map(x => x.hash === hash ? Object.assign({}, x, patch) : x)); }
  const myXfers = () => S.account ? xfers().filter(x => String(x.account).toLowerCase() === S.account.toLowerCase()) : [];
  /* A transfer Circle should deliver is offered for claiming only if delivery has not happened after 15 minutes. */
  const claimable = x => x.state === "ready" && (!x.forward || Date.now() - x.at > 15 * 60000);
  function renderXfers() {
    const el = $("#xfers"); if (!el) return;
    const list = myXfers();
    el.hidden = !list.length;
    if (!list.length) { el.innerHTML = ""; return; }
    const link = (chainId, hash, text) => { const ex = (CFG.chains[chainId] || {}).explorer; return ex && TXH.test(hash || "") ? ' <a class="linkbtn" target="_blank" rel="noopener" href="' + esc(ex + "/tx/" + hash) + '">' + esc(text) + "</a>" : ""; };
    el.innerHTML = "<h2>Sales sent to another network</h2>" + list.map(x => {
      const dst = CFG.chains[x.dst] || { name: "another network", native: "ETH" }, name = String(dst.name).replace(/ testnet$/, "");
      let amt; try { amt = Number(ethers.formatUnits(BigInt(x.amount) - BigInt(x.fee || "0"), Number(x.dec) || 6)).toLocaleString("en-US", { maximumFractionDigits: 2 }); } catch (_) { amt = "?"; }
      const status = x.state === "delivered" ? "<b class=\"ok\">Delivered on " + esc(name) + ".</b>" + link(x.dst, x.doneTx, "View")
        : claimable(x) ? "Ready on " + esc(name) + '. <button class="chip sm" data-act="claimXfer" data-v="' + esc(x.hash) + '">Claim on ' + esc(name) + "</button><span class=\"sub\"> Needs a little " + esc(dst.native) + " there for the network fee.</span>"
        : x.state === "ready" ? "Confirmed. Circle is delivering it on " + esc(name) + "…"
        : "Waiting for Circle to confirm the sale. This usually takes a few minutes…";
      return '<div class="xfer"><div><b class="num">about ' + esc(amt) + " " + esc(x.sym || "USDC") + "</b> to " + esc(name) + ' <span class="sub">from selling $' + esc(x.coin || "") + "</span>" + link(x.src, x.hash, "Sale") + "</div><div>" + status +
        (x.state === "delivered" ? ' <button class="linkbtn" data-act="hideXfer" data-v="' + esc(x.hash) + '">Hide</button>' : "") + "</div></div>";
    }).join("");
  }
  let xferTimer = null;
  async function pollXfers() {
    clearTimeout(xferTimer);
    const open = myXfers().filter(x => x.state !== "delivered");
    if (!open.length) return;
    for (const x of open) {
      try {
        if (!/^https:\/\//.test(x.api || "")) continue;
        const r = await fetch(x.api + "/v2/messages/" + Number(x.srcDomain) + "?transactionHash=" + x.hash);
        if (!r.ok) continue; // not seen by Circle yet
        const j = await r.json(), m = j && Array.isArray(j.messages) ? j.messages[0] : null;
        if (!m) continue;
        if (TXH.test(m.forwardTxHash || "")) patchXfer(x.hash, { state: "delivered", doneTx: m.forwardTxHash });
        else if (m.status === "complete" && HEX.test(m.attestation || "") && HEX.test(m.message || "") && m.message.length > 2) patchXfer(x.hash, { state: "ready", message: m.message, attestation: m.attestation });
      } catch (_) { /* try again on the next round */ }
    }
    renderXfers();
    if (myXfers().some(x => x.state !== "delivered")) xferTimer = setTimeout(pollXfers, 15000);
  }
  /* Complete a transfer on the destination network from the user's own wallet. Anyone may do this for any transfer. */
  async function claimXfer(hash) {
    const x = myXfers().find(y => y.hash === hash);
    if (!x || !claimable(x) || S.busy || !window.ethereum) return;
    const dst = CFG.chains[x.dst]; if (!dst || !ethers.isAddress(x.transmitter || "")) return;
    const name = dst.name.replace(/ testnet$/, ""), hex = "0x" + Number(x.dst).toString(16);
    S.busy = true; S.holdReload = true; document.body.classList.add("busy");
    try {
      toast("Switch your wallet to " + name + " to claim…", 60000);
      try { await window.ethereum.request({ method: "wallet_switchEthereumChain", params: [{ chainId: hex }] }); }
      catch (e) {
        if (window.JISR_WALLET.rejected(e) || !dst.rpcUrl) throw e;
        const add = { chainId: hex, chainName: dst.name, nativeCurrency: { name: dst.native, symbol: dst.native, decimals: 18 }, rpcUrls: [dst.rpcUrl] };
        if (dst.explorer) add.blockExplorerUrls = [dst.explorer];
        await window.ethereum.request({ method: "wallet_addEthereumChain", params: [add] });
      }
      const signer = window.JISR_WALLET.signer(new ethers.BrowserProvider(window.ethereum), S.account);
      toast("Confirm the claim in your wallet…", 60000);
      const tx = await new ethers.Contract(x.transmitter, TRANSMITTER_ABI, signer).receiveMessage(x.message, x.attestation);
      toast("Claiming… waiting for the network.", 60000);
      await tx.wait();
      patchXfer(hash, { state: "delivered", doneTx: tx.hash });
      toast("Claimed on " + name + ".");
    } catch (e) {
      if (/nonce already used/i.test(window.JISR_WALLET.detail(e) + " " + String(e && e.message))) { patchXfer(hash, { state: "delivered" }); toast("This transfer was already delivered."); }
      else toast(explain(e), 8000);
    } finally {
      // go back to the network this page trades on
      try { S.wallet = new ethers.BrowserProvider(window.ethereum); await bindSigner(); } catch (_) { S.signer = null; }
      S.busy = false; S.holdReload = false; document.body.classList.remove("busy");
      renderXfers(); pollXfers();
    }
  }

  async function run(label, fn) {
    if (S.busy) return;
    if (!S.signer) { await connect(); if (!S.signer) return; }
    S.busy = true; document.body.classList.add("busy");
    try { toast(label + ": confirm in your wallet…", 60000); await fn(); }
    catch (e) { toast(explain(e), 8000); }
    finally { S.busy = false; document.body.classList.remove("busy"); await refresh(); }
  }
  async function ensureAllowance(tokenAddr, spender, need) {
    const t = new ethers.Contract(tokenAddr, ERC20_ABI, S.signer);
    const has = await t.allowance(S.account, spender);
    if (has >= need) return;
    if (has > 0n) await (await t.approve(spender, 0n)).wait(); // some stablecoins require a reset first
    toast("Step 1 of 2: allow this trade in your wallet…", 60000);
    await (await t.approve(spender, need)).wait();
  }
  /* ---------- the fair lane (factories that have it) ---------- */
  const LANE_ABI = ["function orderBuy(address market, uint256 coins, uint256 maxStable) returns (uint256)", "function orderSell(address market, uint256 coins, uint256 minStable) returns (uint256)",
    "function settle(address market, uint256 id)", "function currentBatch() view returns (uint256)", "function stableOwed(address) view returns (uint256)", "function coinsOwed(address, address) view returns (uint256)",
    "function withdrawStable(address to) returns (uint256)", "function withdrawCoins(address coin, address to, uint256 amount) returns (uint256)",
    "function ordersOf(address market, uint256 id) view returns ((address owner, uint256 coins, uint256 limit)[] buys, (address owner, uint256 coins, uint256 limit)[] sells, bool settled)"];
  const laneC = (runner) => new ethers.Contract(S.cfg.lane, LANE_ABI, runner);
  const laneKey = () => "jisr.lane:" + S.chainId + ":" + (S.account || "") + ":" + (S.m ? S.m.marketAddr : "");
  const laneIds = () => { try { return JSON.parse(localStorage.getItem(laneKey()) || "[]"); } catch (_) { return []; } };
  const laneRemember = (id) => { try { const n = Number(id); localStorage.setItem(laneKey(), JSON.stringify(laneIds().filter((x) => x !== n).concat([n]).slice(-30))); } catch (_) {} };
  const laneForget = (id) => { try { localStorage.setItem(laneKey(), JSON.stringify(laneIds().filter((x) => x !== id))); } catch (_) {} };
  function laneLeft() { return (120 - Math.floor(Date.now() / 1000) % 120) + " seconds"; }
  async function renderLane() {
    const el = $("#laneCard"); if (!el) return;
    if (!S.cfg.lane || !S.m) { el.hidden = true; return; }
    el.hidden = false;
    if (!S.account) { el.innerHTML = '<span class="label">Your batch orders</span><p class="note">Connect a wallet to see them.</p>'; return; }
    const c = laneC(S.ro), rows = [], now = Math.floor(Date.now() / 1000), me = S.account.toLowerCase();
    for (const id of laneIds()) {
      const [buys, sells, settled] = await c.ordersOf(S.m.marketAddr, id).catch(() => [[], [], true]);
      const mine = buys.filter((o) => o.owner.toLowerCase() === me).length + sells.filter((o) => o.owner.toLowerCase() === me).length;
      if (!mine || settled) { laneForget(id); continue; }
      const closed = now >= (id + 1) * 120;
      rows.push('<div class="kv"><span>' + mine + " order" + (mine > 1 ? "s" : "") + " in the batch closing " + new Date((id + 1) * 120000).toLocaleTimeString() + "</span><b>" +
        (closed ? '<button class="chip sm" data-act="laneSettle" data-v="' + id + '">Settle the batch</button>' : ((id + 1) * 120 - now) + " s left") + "</b></div>");
    }
    const [owedS, owedC] = await Promise.all([c.stableOwed(S.account), c.coinsOwed(S.m.coinAddr, S.account)]);
    if (owedS > 0n || owedC > 0n) rows.push('<div class="kv"><span>Ready for you: ' + [owedC > 0n ? fTok(owedC) + " " + esc(S.m.symbol) : "", owedS > 0n ? fStable(owedS) : ""].filter(Boolean).join(" and ") + '</span><b><button class="chip sm" data-act="laneTake">Take it</button></b></div>');
    el.innerHTML = '<span class="label">Your batch orders</span>' + (rows.length ? '<div class="wallbox">' + rows.join("") + "</div>" : '<p class="note">None open on this coin.</p>') +
      '<p class="hint">Anyone may settle a closed batch. Coins can be taken from the block after the settlement; a wallet holds at most 2.5% of supply.</p>';
  }
  async function doLaneSettle(id) {
    await run("Settle", async () => { const tx = await laneC(S.signer).settle(S.m.marketAddr, Number(id)); await tx.wait(); toast("The batch is settled."); });
  }
  async function doLaneTake() {
    await run("Take", async () => {
      const c = laneC(S.signer), [owedS, owedC] = await Promise.all([laneC(S.ro).stableOwed(S.account), laneC(S.ro).coinsOwed(S.m.coinAddr, S.account)]);
      if (owedC > 0n) { const room = MAX_WALLET - (S.m.held || 0n); const take = owedC < room ? owedC : room; if (take > 0n) await (await c.withdrawCoins(S.m.coinAddr, S.account, take)).wait(); }
      if (owedS > 0n) await (await c.withdrawStable(S.account)).wait();
      toast("Back in your wallet.");
    });
  }

  const deadline = () => BigInt(Math.floor(Date.now() / 1000) + CFG.deadlineSeconds);
  async function doBuy() {
    if (S.m && S.m.classic) return doBuyClassic();
    await run("Buy", async () => {
      S.m = await readMarket(S.cur, true);
      const r = await buildPlan(); if (!r.ok) { toast("The quote changed. Check it and try again."); return; }
      const p = r.plan, mk = new ethers.Contract(S.m.marketAddr, MARKET_ABI, S.signer);
      if (p.batch) {
        await ensureAllowance(S.stable.addr, S.cfg.lane, p.most);
        toast("Confirm the order in your wallet…", 60000);
        const ltx = await laneC(S.signer).orderBuy(S.m.marketAddr, p.coins, p.most);
        await ltx.wait(); laneRemember(await laneC(S.ro).currentBatch());
        S.buyAmt = ""; toast("Your order is in the batch. Your coins come after it closes and is settled.", 8000); return;
      }
      let tx;
      if (S.payWith === "stable") {
        const maxIn = slipUp(p.q.total);
        await ensureAllowance(S.stable.addr, S.m.marketAddr, maxIn);
        // ask the network first: a wallet often hides why a trade would fail
        try { const ro = new ethers.Contract(S.m.marketAddr, MARKET_ABI, S.ro); await (p.bps ? ro.buyProtected.staticCall(p.coins, p.bps, maxIn, deadline(), { from: S.account }) : ro.buy.staticCall(p.coins, maxIn, deadline(), { from: S.account })); }
        catch (e) { const n = (e.revert && e.revert.name) || findErrorName(e); if (n && ERRORS[n]) { toast(ERRORS[n], 9000); return; } }
        toast("Confirm the buy in your wallet…", 60000);
        tx = p.bps ? await mk.buyProtected(p.coins, p.bps, maxIn, deadline()) : await mk.buy(p.coins, maxIn, deadline());
      } else {
        tx = await mk.buyWithNative(p.coins, deadline(), { value: p.value });
      }
      toast("Buying… waiting for the network.", 60000);
      await tx.wait();
      S.buyAmt = "";
      toast("Bought " + fTok(p.coins) + " " + S.m.symbol + ".");
    });
  }
  async function doSell() {
    if (S.m && S.m.classic) return doSellClassic();
    await run("Sell", async () => {
      S.m = await readMarket(S.cur, true);
      const r = await buildPlan(); if (!r.ok) { toast("The quote changed. Check it and try again."); return; }
      const p = r.plan, mk = new ethers.Contract(S.m.marketAddr, MARKET_ABI, S.signer);
      if (p.batch) {
        await ensureAllowance(S.m.coinAddr, S.cfg.lane, p.coins);
        toast("Confirm the order in your wallet…", 60000);
        const ltx = await laneC(S.signer).orderSell(S.m.marketAddr, p.coins, p.least);
        await ltx.wait(); laneRemember(await laneC(S.ro).currentBatch());
        S.sellAmt = ""; toast("Your order is in the batch. Your money comes after it closes and is settled.", 8000); return;
      }
      if (p.bridge) {
        const dest = p.bridge.dest, env = cctpEnv();
        const f = await bridgeFees(dest.domain, true), minOut = slipDown(p.q.net), maxFee = bridgeMaxFee(p.q.net, f);
        if (maxFee >= minOut) { toast("This sale is too small to cover the transfer fee."); return; }
        await ensureAllowance(S.m.coinAddr, S.cfg.bridge, p.coins);
        toast("Confirm the sale in your wallet…", 60000);
        const br = new ethers.Contract(S.cfg.bridge, BRIDGE_ABI, S.signer);
        const btx = await br.sellAndBridge(S.m.coinAddr, p.coins, minOut, dest.domain, ethers.zeroPadValue(S.account, 32), maxFee, f.threshold, f.forward, deadline());
        toast("Selling… waiting for the network.", 60000);
        await btx.wait();
        saveXfer({ hash: btx.hash, account: S.account, src: String(S.chainId), srcDomain: S.cfg.cctp, dst: dest.id, amount: p.q.net.toString(), fee: maxFee.toString(),
          sym: S.stable.symbol, dec: S.stable.dec, coin: S.m.symbol, forward: f.forward, at: Date.now(), api: env.api, transmitter: env.transmitter, state: "pending" });
        S.sellAmt = "";
        toast("Sold " + fTok(p.coins) + " " + S.m.symbol + ". " + fStable(p.q.net) + " is on its way to " + dest.name + ".", 8000);
        return;
      }
      await ensureAllowance(S.m.coinAddr, S.m.marketAddr, p.coins);
      toast("Confirm the sale in your wallet…", 60000);
      const tx = S.recvIn === "native"
        ? await mk.sellForNative(p.coins, slipDown(p.nativeOut), S.account, deadline())
        : await mk.sell(p.coins, slipDown(p.q.net), S.account, deadline());
      toast("Selling… waiting for the network.", 60000);
      await tx.wait();
      S.sellAmt = "";
      toast("Sold " + fTok(p.coins) + " " + S.m.symbol + " for " + (S.recvIn === "native" ? fNative(p.nativeOut) : fStable(p.q.net)) + ".");
    });
  }
  /* The plan for the creator's part of the fee, from the launch form: holders, up to three other wallets, and
     the creator takes the rest. Shares are hundredths of a percent and add up to 10,000. */
  function feePlan() {
    const num = id => { const e = $(id); const v = e ? Number(String(e.value).replace(",", ".")) : 0; return Number.isFinite(v) ? Math.round(v * 100) : NaN; };
    const holders = num("#fpHolders"), wallets = [], shares = [];
    if (!(holders >= 0 && holders <= 10000)) return { error: "The holders' share must be between 0 and 100%." };
    let given = holders;
    for (const i of [1, 2, 3]) {
      const w = ($("#fpW" + i) ? $("#fpW" + i).value : "").trim(), sh = num("#fpS" + i);
      if (!w && !sh) continue;
      if (!ethers.isAddress(w)) return { error: "Wallet " + i + " in the fee plan is not a wallet address." };
      if (!(sh > 0 && sh <= 10000)) return { error: "Give wallet " + i + " a share above 0%, or clear it." };
      if (wallets.some(x => x.toLowerCase() === w.toLowerCase()) || (S.account && w.toLowerCase() === S.account.toLowerCase())) return { error: "Each wallet can appear once in the fee plan. Your own share is what is left." };
      wallets.push(ethers.getAddress(w)); shares.push(sh); given += sh;
    }
    if (given > 10000) return { error: "The fee shares add up to more than 100%." };
    if (given < 10000 && S.account) { wallets.unshift(S.account); shares.unshift(10000 - given); }
    return { wallets, shares, holders, mine: 10000 - given };
  }
  function paintFeePlan() {
    const box = $("#fpBox"); if (!box) return;
    box.hidden = !S.pairs;
    const p = feePlan(), out = $("#fpMine"); if (out) out.textContent = p.error ? p.error : "You keep " + (p.mine / 100) + "% of the creator's part. Holders get " + (p.holders / 100) + "%.";
  }
  async function doLaunch() {
    const name = $("#lName").value.trim(), symbol = $("#lTicker").value.trim().toUpperCase(), err = $("#lErr");
    if (name.length < 2 || name.length > 32) { err.textContent = "Give the coin a name of 2 to 32 characters."; return; }
    if (!/^[A-Z0-9]{2,10}$/.test(symbol)) { err.textContent = "The ticker needs 2 to 10 letters or numbers, with no spaces."; return; }
    const meta = {};
    const desc = $("#lDesc").value.trim();
    if (desc) meta.description = desc.slice(0, 280);
    const imgLink = $("#lImgUrl").value.trim();
    if (S.photo) meta.image = S.photo;
    else if (imgLink) { if (!cleanImage(imgLink)) { err.textContent = "The picture link must start with https://"; return; } meta.image = imgLink; }
    for (const [key, label, hosts] of LINKS) {
      const v = $("#l-" + key).value.trim(); if (!v) continue;
      const href = cleanLink(/^https?:\/\//i.test(v) ? v : "https://" + v, hosts);
      if (!href) { err.textContent = "The " + label + " link is not valid." + (hosts ? " It should be on " + hosts[0] + "." : " It must start with https://"); return; }
      meta[key] = href;
    }
    const uri = Object.keys(meta).length ? JSON.stringify(meta) : "";
    const plan = feePlan();
    if (plan.error) { err.textContent = plan.error; return; }
    err.textContent = "";
    await run("Launch", async () => {
      const f = new ethers.Contract(S.cfg.factory, S.pairs ? PAIR_ABI : FACTORY_ABI, S.signer);
      const tx = S.pairs ? await f.createCoinWith(name, symbol, uri, S.cfg.pairToken, [plan.wallets, plan.shares, plan.holders]) : await f.createCoin(name, symbol, uri);
      toast("Launching… waiting for the network.", 60000);
      const rc = await tx.wait();
      let coin = null;
      for (const l of rc.logs) { try { const p = f.interface.parseLog(l); if (p && p.name === "CoinCreated") coin = p.args.coin; } catch (_) { /* other contract's log */ } }
      $("#launchForm").reset(); setPhoto(null);
      toast("$" + symbol + " is live on " + S.cfg.name + ".");
      if (coin) { S.cur = coin; S.view = "coin"; S.tab = "buy"; try { location.hash = "coin-" + coin; } catch (_) { /* optional */ } }
    });
  }
  function setPhoto(data) {
    S.photo = data || null;
    $("#lImgPrev").innerHTML = data ? '<span class="ava big"><img src="' + esc(data) + '" alt="Chosen picture"></span><button type="button" class="linkbtn" data-act="clearPhoto">Remove the picture</button>' : "";
    $("#lImgUrl").disabled = !!data;
  }
  async function simpleTx(label, method, done) {
    await run(label, async () => {
      const mk = new ethers.Contract(S.m.marketAddr, MARKET_ABI, S.signer);
      await (await mk[method]()).wait();
      toast(done);
    });
  }
  async function faucet(n) {
    const amt = /^\d{1,9}$/.test(n || "") ? BigInt(n) : 10000n;
    await run("Test money", async () => {
      const t = new ethers.Contract(S.stable.addr, ERC20_ABI, S.signer);
      await (await t.mint(S.account, amt * 10n ** BigInt(S.stable.dec))).wait();
      toast(Number(amt).toLocaleString("en-US") + " test " + S.stable.symbol + " added to your wallet.");
    });
  }

  /* ---------- events ---------- */
  let quoteTimer;
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-act]"); if (!b || b.disabled) return;
    const a = b.dataset.act, v = b.dataset.v;
    if (a === "nav") go(v);
    else if (a === "open") { S.tab = "buy"; S.buyAmt = ""; S.sellAmt = ""; S.m = null; go("coin", v); }
    else if (a === "connect") connect();
    else if (a === "refresh") refresh();
    else if (a === "tab") { S.tab = v; renderTrade(); }
    else if (a === "lopt") { const mk = markets().find(x => x.id === S.chainId && x.listed && !!x.classic === (v === "classic")); if (mk && mk.key !== S.marketKey) setChain(mk.key).catch(err => toast(explain(err))); }
    else if (a === "payWith") { S.payWith = v; S.buyAmt = ""; renderTrade(); }
    else if (a === "protect") { S.protect = Number(v); renderTrade(); }
    else if (a === "mode") { S.mode = v; if (v === "batch") { S.payWith = "stable"; S.recvIn = "stable"; S.recvOn = ""; } renderTrade(); }
    else if (a === "laneTol") { S.laneTol = Number(v); renderTrade(); }
    else if (a === "laneSettle") doLaneSettle(v);
    else if (a === "laneTake") doLaneTake();
    else if (a === "recvIn") { S.recvIn = v; renderTrade(); }
    else if (a === "recvOn") { S.recvOn = v; if (v) S.recvIn = "stable"; renderTrade(); }
    else if (a === "claimXfer") claimXfer(v);
    else if (a === "hideXfer") { putXfers(xfers().filter(x => x.hash !== v)); renderXfers(); }
    else if (a === "pct") { if (S.m && S.m.held > 0n) { S.sellAmt = ethers.formatUnits(S.m.held * BigInt(v) / 100n, 18); renderTrade(); } }
    else if (a === "buy") doBuy();
    else if (a === "sell") doSell();
    else if (a === "feeClaim" || a === "feePay" || a === "feeMove" || a === "feeGive") feeAct(a, v);
    else if (a === "claimCreator") simpleTx("Pay the creator", "claimCreatorFees", "Creator fees paid to the creator.");
    else if (a === "sweepPlatform") simpleTx("Pay the launchpad", "sweepPlatformFees", "Launchpad fees paid to the launchpad wallet.");
    else if (a === "faucet") faucet(b.dataset.v);
    else if (a === "clearPhoto") { $("#lImgFile").value = ""; setPhoto(null); }
  });
  $("#lImgFile").addEventListener("change", async e => {
    const f = e.target.files && e.target.files[0]; if (!f) return;
    try { setPhoto(await shrinkPhoto(f)); $("#lErr").textContent = ""; }
    catch (err) { setPhoto(null); e.target.value = ""; $("#lErr").textContent = err.message; }
  });
  document.addEventListener("input", e => { if (e.target && /^fp[HWS]/.test(e.target.id || "")) paintFeePlan(); });
  $("#lNet").addEventListener("change", e => { $("#netSel").value = e.target.value; setChain(e.target.value).catch(err => toast(explain(err))); });
  document.addEventListener("input", e => {
    if (e.target.id === "buyAmt") S.buyAmt = e.target.value; else if (e.target.id === "sellAmt") S.sellAmt = e.target.value; else return;
    clearTimeout(quoteTimer); quoteTimer = setTimeout(updateQuote, 200);
  });
  $("#launchForm").addEventListener("submit", e => { e.preventDefault(); doLaunch(); });
  $("#netSel").addEventListener("change", e => { S.view = "board"; S.cur = null; setChain(e.target.value).catch(err => toast(explain(err))); });
  window.addEventListener("hashchange", () => {
    const h = location.hash.replace("#", "");
    if (h.startsWith("coin-") && ethers.isAddress(h.slice(5))) { if (S.cur !== h.slice(5) || S.view !== "coin") { S.m = null; go("coin", h.slice(5)); } }
    else if (VIEWS.includes(h) && h !== S.view) go(h);
  });

  /* ---------- start ---------- */
  async function start() {
    // the menus offer the two options only; coins of earlier test factories still open from their own links
    const list = markets().filter(x => x.listed), ids = list.map(x => x.key), sel = $("#netSel");
    const opts = list.map(x => '<option value="' + x.key + '">' + esc(CFG.chains[x.id].name + " · " + optionName(x.key)) + "</option>").join("") || "<option>No network</option>";
    sel.innerHTML = opts; $("#lNet").innerHTML = opts;
    const h = location.hash.replace("#", "");
    if (h.startsWith("coin-") && ethers.isAddress(h.slice(5))) { S.view = "coin"; S.cur = h.slice(5); }
    else if (VIEWS.includes(h) && h !== "coin") S.view = h;
    if (!ids.length) { strip("No network is set up yet."); renderAll(); return; }
    let saved = null; try { saved = localStorage.getItem("jisr.market"); } catch (_) { /* optional */ }
    const id = ids.includes(saved) ? saved : ids[0];
    sel.value = id;
    renderAll();
    try { await setChain(id); } catch (e) { toast("Could not reach " + CFG.chains[id.split(":")[0]].name + ". " + explain(e), 9000); renderAll(); }
    labelMarkets();
    // Background refresh. Skipped while someone is typing or has a trade half entered, so the page never moves under a finger.
    setInterval(() => {
      const typing = document.activeElement && ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName);
      const midTrade = S.view === "coin" && (S.buyAmt || S.sellAmt);
      if (!S.busy && !document.hidden && !typing && !midTrade) refresh();
    }, 20000);
  }
  window.JISR_APP = { state: S, refresh, pollXfers };
  start();
})();
