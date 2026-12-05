/* Landing Pad simulator: a pretend blockchain that lives only in this browser tab.
   No wallet, no network, no real money. Every price, fee and reserve is worked out by the same integer
   arithmetic as the Solana program (../solana/crates/jisr-math), including the protection proposal
   (plan 2), which is not live on any network yet. State is kept in this browser only. */
(function () {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  /* ---------- the rules, copied from jisr-math ---------- */
  const COIN = 1000000n, USD = 1000000n;
  const TOTAL_SUPPLY = 1000000000n * COIN, SALE_SUPPLY = 800000000n * COIN, CURVE_SUPPLY = 200000000n * COIN;
  const CURVE_MAX = 190000000n * COIN, MAX_WALLET = 25000000n * COIN;
  const BPS = 10000n, FEE_BPS = 125n, CREATOR_BPS = 30n, PLATFORM_BPS = 50n, PRICE_SCALE = 10n ** 18n;
  const SALE_PRICE = USD * PRICE_SCALE / (10000n * COIN); // $0.0001 a coin
  const LEVELS = [0, 3000, 5000, 7000];
  const mulDiv = (a, b, d, up) => { const p = a * b, q = p / d; return up && p % d !== 0n ? q + 1n : q; };
  const floorValue = (m, coins, up) => mulDiv(coins, m.floorPrice, PRICE_SCALE, up);
  /* Two curves. Version 1, live today: one curve up to 190M coins (about $40M). Version 3 (plan 3): fast for the
     first 100M curve coins, to about $100M, then a constant-product pool about $10M deep on the last 100M coins,
     up to 197M (about $112B). Same arithmetic as the contracts. */
  const P1 = 100000000n * COIN, P1V = 103250000n * COIN, P1G = P1V - P1, P2 = CURVE_SUPPLY - P1;
  const maxOf = (m) => m.v === 3 ? 197000000n * COIN : CURVE_MAX;
  function premium(m, s, up) {
    if (s === 0n) return 0n;
    if (m.v !== 3) return mulDiv(mulDiv(s, s, CURVE_SUPPLY - s, up), m.salePrice, PRICE_SCALE, up);
    if (s <= P1) return mulDiv(mulDiv(s, s, P1V - s, up), m.salePrice, PRICE_SCALE, up);
    const t = s - P1, first = mulDiv(mulDiv(P1, P1, P1G, up), m.salePrice, PRICE_SCALE, up);
    const pool = mulDiv(mulDiv(mulDiv(t, P2, P2 - t, up), P1V, P1G, up), P1V, P1G, up);
    return first + mulDiv(pool, m.salePrice, PRICE_SCALE, up) - mulDiv(t, m.salePrice, PRICE_SCALE, !up);
  }
  const outstanding = (m) => m.floorOut + m.curveOut;
  function currentPrice(m) {
    if (m.curveOut === 0n) return m.floorPrice;
    let scaled;
    if (m.v !== 3) { const left = CURVE_SUPPLY - m.curveOut; scaled = mulDiv(mulDiv(m.salePrice, CURVE_SUPPLY, left, false), CURVE_SUPPLY, left, false); }
    else if (m.curveOut <= P1) { const left = P1V - m.curveOut; scaled = mulDiv(mulDiv(m.salePrice, P1V, left, false), P1V, left, false); }
    else { const left = CURVE_SUPPLY - m.curveOut, start = mulDiv(mulDiv(m.salePrice, P1V, P1G, false), P1V, P1G, false); scaled = mulDiv(mulDiv(start, P2, left, false), P2, left, false); }
    return m.floorPrice + scaled - m.salePrice;
  }
  function quoteBuy(m, coinsOut, bps) {
    if (coinsOut <= 0n) throw new Error("Enter an amount greater than zero.");
    const room = SALE_SUPPLY - m.floorOut, fromFloor = coinsOut < room ? coinsOut : room, fromCurve = coinsOut - fromFloor;
    if (m.curveOut + fromCurve > maxOf(m)) throw new Error("The coins above the floor are sold out.");
    const floorPart = floorValue(m, coinsOut, true);
    const premiumPart = fromCurve > 0n ? premium(m, m.curveOut + fromCurve, true) - premium(m, m.curveOut, false) : 0n;
    const base = floorPart + premiumPart;
    // plan 2: part of the money set aside in the buyer's name; nothing inside the sale
    const b = BigInt(bps || 0), kept = b > 0n && fromCurve > 0n ? base * b / (BPS - b) : 0n;
    const total = mulDiv(base + kept, BPS, BPS - FEE_BPS, true);
    const creatorFee = total * CREATOR_BPS / BPS, platformFee = total * PLATFORM_BPS / BPS;
    return { fromFloor, fromCurve, floorPart, premiumPart, kept, total, creatorFee, platformFee, communityFee: total - base - kept - creatorFee - platformFee };
  }
  function quoteSell(m, coinsIn) {
    if (coinsIn <= 0n) throw new Error("Enter an amount greater than zero.");
    const fromCurve = coinsIn < m.curveOut ? coinsIn : m.curveOut, fromFloor = coinsIn - fromCurve;
    if (fromFloor > m.floorOut) throw new Error("More coins offered than are outstanding.");
    const floorPart = floorValue(m, coinsIn, false);
    let premiumPart = 0n;
    if (fromCurve > 0n) {
      const high = premium(m, m.curveOut, false), low = premium(m, m.curveOut - fromCurve, true);
      premiumPart = high > low ? high - low : 0n;
      if (premiumPart > m.premiumReserve) premiumPart = m.premiumReserve;
    }
    const gross = floorPart + premiumPart;
    const creatorFee = gross * CREATOR_BPS / BPS, platformFee = gross * PLATFORM_BPS / BPS, communityFee = gross * (FEE_BPS - CREATOR_BPS - PLATFORM_BPS) / BPS;
    return { fromCurve, fromFloor, floorPart, premiumPart, gross, creatorFee, platformFee, communityFee, net: gross - creatorFee - platformFee - communityFee };
  }
  function raise(m) {
    if (!m.graduated) return;
    const out = outstanding(m), coins = out > SALE_SUPPLY ? out : SALE_SUPPLY, p = m.floorReserve * PRICE_SCALE / coins;
    if (p > m.floorPrice) m.floorPrice = p;
  }
  function applyBuy(m, q) {
    m.floorOut += q.fromFloor; m.curveOut += q.fromCurve;
    m.floorReserve += q.floorPart + q.communityFee; m.premiumReserve += q.premiumPart;
    m.creatorFees += q.creatorFee; m.platformFees += q.platformFee; m.protectedTotal += q.kept;
    if (!m.graduated && m.floorOut === SALE_SUPPLY) m.graduated = true;
    raise(m);
  }
  function applySell(m, q, back) {
    m.curveOut -= q.fromCurve; m.floorOut -= q.fromFloor;
    m.floorReserve = m.floorReserve - q.floorPart + q.communityFee; m.premiumReserve -= q.premiumPart;
    m.creatorFees += q.creatorFee; m.platformFees += q.platformFee; m.protectedTotal -= back;
    raise(m);
  }
  const protectionBack = (kept, coinsIn, held) => kept === 0n || held === 0n ? 0n : coinsIn >= held ? kept : kept * coinsIn / held;
  function coinsForBudget(m, budget, held, bps) {
    // a buy that sets money aside (plan 2) is outside the 2.5% wallet limit
    if (bps) { const c = coinsUpTo(m, budget, SALE_SUPPLY - m.floorOut + maxOf(m) - m.curveOut, bps); if (c > 0n && quoteBuy(m, c, bps).kept > 0n) return c; }
    return coinsUpTo(m, budget, MAX_WALLET - held, bps);
  }
  function coinsUpTo(m, budget, limit, bps) {
    let hi = limit;
    const left = SALE_SUPPLY - m.floorOut + maxOf(m) - m.curveOut;
    if (left < hi) hi = left;
    if (hi <= 0n || budget <= 0n) return 0n;
    const fits = (c) => quoteBuy(m, c, bps).total <= budget;
    if (fits(hi)) return hi;
    let lo = 0n;
    while (hi - lo > 1n) { const mid = (lo + hi) / 2n; if (fits(mid)) lo = mid; else hi = mid; }
    return lo;
  }

  /* ---------- the pretend chain ---------- */
  const KEY = "lp.sandbox.v1", START_CASH = 10000n * USD;
  let S;
  const fresh = () => ({ block: 1, cash: START_CASH, coins: [], cur: -1, log: [] });
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(S, (k, v) => typeof v === "bigint" ? "n:" + v : v)); } catch (_) { /* private mode: state lives until the tab closes */ }
  }
  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) return JSON.parse(raw, (k, v) => typeof v === "string" && /^n:-?\d+$/.test(v) ? BigInt(v.slice(2)) : v);
    } catch (_) { /* fall through to a fresh chain */ }
    return null;
  }
  const hash = () => { let h = ""; const a = "0123456789abcdef"; for (let i = 0; i < 16; i++) h += a[Math.floor(Math.random() * 16)]; return "0x" + h; };
  function tx(text, kind) { S.block += 1; S.log.unshift({ b: S.block, h: hash(), t: text, k: kind || "" }); if (S.log.length > 80) S.log.length = 80; }
  const coin = () => S.coins[S.cur];
  const me = (c) => c.holders.you || (c.holders.you = { coins: 0n, kept: 0n, paid: 0n, got: 0n });
  function point(c) { c.hist.push({ p: currentPrice(c.m), f: c.m.floorPrice }); if (c.hist.length > 400) c.hist.splice(1, 1); }

  /* ---------- formatting ---------- */
  const usd = (u, d) => { const n = Number(u) / 1e6; const dd = d == null ? (Math.abs(n) >= 100 ? 0 : 2) : d; return (n < 0 ? "-$" : "$") + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: dd, maximumFractionDigits: dd }); };
  const px = (p) => { const n = Number(p) / 1e18 * 1e6 / 1e6; return "$" + (n < 0.01 ? n.toFixed(7).replace(/0+$/, "").replace(/\.$/, "") : n.toFixed(4)); };
  const coinsTxt = (c) => { const n = Number(c / COIN); return n >= 1e6 ? (n / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 }) + "M" : n.toLocaleString("en-US"); };
  const cap = (m) => currentPrice(m) * TOTAL_SUPPLY / PRICE_SCALE;
  const capTxt = (v) => { const n = Number(v) / 1e6; return n >= 1e9 ? "$" + (n / 1e9).toLocaleString("en-US", { maximumFractionDigits: 2 }) + "B" : n >= 1e6 ? "$" + (n / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 }) + "M" : "$" + Math.round(n).toLocaleString("en-US"); };
  const parseUsd = (t) => { const n = Number(String(t).replace(/[$,\s]/g, "")); return n > 0 && n < 1e12 ? BigInt(Math.round(n * 1e6)) : 0n; };

  /* ---------- actions ---------- */
  function launch(name, symbol, v) {
    const c = { name, symbol, m: { v: v === 3 ? 3 : 1, salePrice: SALE_PRICE, floorPrice: SALE_PRICE, floorOut: 0n, curveOut: 0n, floorReserve: 0n, premiumReserve: 0n, creatorFees: 0n, platformFees: 0n, protectedTotal: 0n, graduated: false }, holders: {}, hist: [], bots: 0 };
    point(c);
    S.coins.push(c); S.cur = S.coins.length - 1;
    tx("You launched " + name + " (" + symbol + ") on " + (v === 3 ? "the Landing Pad curve (up to about $100B)" : "the first test curve (up to about $40M)") + ". 1,000M coins, all in the market. You received none.", "launch");
  }
  function buy(c, who, budget, bps, isYou) {
    const h = c.holders[who] || (c.holders[who] = { coins: 0n, kept: 0n, paid: 0n, got: 0n });
    const coins = coinsForBudget(c.m, budget, h.coins, bps);
    if (coins <= 0n) return null;
    const q = quoteBuy(c.m, coins, bps);
    applyBuy(c.m, q);
    h.coins += coins; h.kept += q.kept; h.paid += q.total;
    if (isYou) S.cash -= q.total;
    S.cash += q.creatorFee; // you launched every coin here, so the 1% creator fee is paid to you with each trade
    point(c);
    return { coins, q };
  }
  function sell(c, who, coins, isYou) {
    const h = c.holders[who]; if (!h || coins <= 0n || coins > h.coins) return null;
    const q = quoteSell(c.m, coins), back = protectionBack(h.kept, coins, h.coins);
    applySell(c.m, q, back);
    h.coins -= coins; h.kept -= back; h.got += q.net + back;
    if (isYou) S.cash += q.net + back;
    S.cash += q.creatorFee;
    point(c);
    return { q, back };
  }
  // the crowd: other pretend wallets, each with its own taste for protection
  const rnd = (a, b) => a + Math.random() * (b - a);
  function crowdBuys(c, n) {
    let done = 0, spent = 0n;
    for (let i = 0; i < n; i++) {
      const who = "w" + (++c.bots), budget = BigInt(Math.round(Math.exp(rnd(Math.log(80), Math.log(4000))))) * USD;
      const bps = LEVELS[Math.floor(Math.random() * 4)];
      const r = buy(c, who, budget, bps, false);
      if (r) { done++; spent += r.q.total; }
    }
    if (done) tx(done + " other wallets bought " + c.symbol + " for " + usd(spent, 0) + " in total. Price now " + px(currentPrice(c.m)) + ".", "crowd");
    return done;
  }
  function crowdSells(c, share) {
    let done = 0, paid = 0n;
    for (const [who, h] of Object.entries(c.holders)) {
      if (who === "you" || who === "big" || h.coins === 0n || Math.random() > share) continue;
      const r = sell(c, who, h.coins, false);
      if (r) { done++; paid += r.q.net + r.back; }
    }
    if (done) tx(done + " other wallets sold everything for " + usd(paid, 0) + ". Price now " + px(currentPrice(c.m)) + ".", "crash");
    return done;
  }
  function crowdTrades(c, n) {
    let b = 0, s = 0;
    for (let i = 0; i < n; i++) {
      const others = Object.entries(c.holders).filter(([w, h]) => w !== "you" && w !== "big" && h.coins > 0n);
      if (Math.random() < 0.58 || !others.length) {
        const who = Math.random() < 0.5 && others.length ? others[Math.floor(Math.random() * others.length)][0] : "w" + (++c.bots);
        if (buy(c, who, BigInt(Math.round(Math.exp(rnd(Math.log(50), Math.log(2500))))) * USD, LEVELS[Math.floor(Math.random() * 4)], false)) b++;
      } else {
        const [who, h] = others[Math.floor(Math.random() * others.length)];
        const part = Math.random() < 0.4 ? h.coins : h.coins * BigInt(1 + Math.floor(Math.random() * 9)) / 10n;
        if (sell(c, who, part, false)) s++;
      }
    }
    tx("The market traded: " + b + " buys and " + s + " sells by other wallets. Price now " + px(currentPrice(c.m)) + ".", "crowd");
  }

  // a big buyer with as much money as it takes: pushes the market cap to a target, or sells everything
  function bigBuy(c, target, bps) {
    const m = c.m, who = "big";
    let lo = 0n, hi = SALE_SUPPLY - m.floorOut + maxOf(m) - m.curveOut;
    if (hi <= 0n || cap(m) >= target) return false;
    while (hi - lo > COIN) { const mid = (lo + hi) / 2n, t = Object.assign({}, m, { floorOut: m.floorOut + (mid < SALE_SUPPLY - m.floorOut ? mid : SALE_SUPPLY - m.floorOut) }); t.curveOut = m.curveOut + (mid - (t.floorOut - m.floorOut)); if (cap(t) >= target) hi = mid; else lo = mid; }
    // without protection a wallet stops at 2.5% of supply, so the big buyer protects 30% unless told otherwise
    const h = c.holders[who] || (c.holders[who] = { coins: 0n, kept: 0n, paid: 0n, got: 0n });
    const q = quoteBuy(m, hi, bps); applyBuy(m, q); h.coins += hi; h.kept += q.kept; h.paid += q.total; S.cash += q.creatorFee; point(c);
    tx("A big buyer bought " + coinsTxt(hi) + " " + c.symbol + " for " + usd(q.total, 0) + (q.kept ? ", " + usd(q.kept, 0) + " of it kept in its name" : "") + ". Market cap now " + capTxt(cap(m)) + ".", "crowd");
    return true;
  }
  function bigSell(c) {
    const h = c.holders.big; if (!h || h.coins === 0n) return false;
    const paid = h.paid, r = sell(c, "big", h.coins, false); if (!r) return false;
    const got = r.q.net + r.back;
    tx("The big buyer sold everything for " + usd(got, 0) + (r.back ? " (" + usd(r.back, 0) + " of it its kept money)" : "") + ". Its result: " + (h.got - paid >= 0n ? "+" : "") + usd(h.got - paid, 0) + ". Market cap now " + capTxt(cap(c.m)) + ".", "crash");
    return true;
  }

  /* ---------- drawing ---------- */
  const UI = { tab: "buy", bps: 0, amt: "1000", sellPct: 100 };
  function render() {
    $("#cash").textContent = usd(S.cash, 2);
    $("#blk").textContent = S.block.toLocaleString("en-US");
    const list = $("#coins"); list.textContent = "";
    S.coins.forEach((c, i) => {
      const b = el("button", "coin-pick" + (i === S.cur ? " on" : ""));
      b.type = "button"; b.dataset.i = i;
      b.append(el("b", "", c.symbol), el("span", "", capTxt(cap(c.m))));
      list.append(b);
    });
    const c = coin();
    $("#empty").hidden = !!c; $("#board").hidden = !c;
    renderLog();
    if (!c) return;
    const m = c.m, mine = me(c);
    $("#cName").textContent = c.name + " (" + c.symbol + ")";
    $("#cStage").textContent = m.graduated ? (m.curveOut > 0n ? "On the curve, above the $100K threshold" : "Sale sold out, price at the floor") : "In the sale: one price, " + coinsTxt(SALE_SUPPLY - m.floorOut) + " coins left";
    $("#vPrice").textContent = px(currentPrice(m));
    $("#vCap").textContent = capTxt(cap(m));
    $("#vFloor").textContent = px(m.floorPrice);
    $("#vRes").textContent = usd(m.floorReserve + m.premiumReserve, 0);
    $("#vOut").textContent = coinsTxt(outstanding(m));
    $("#vProt").textContent = usd(m.protectedTotal, 0);
    // your position
    const value = mine.coins > 0n ? quoteSell(m, mine.coins).net + mine.kept : 0n, pnl = value + mine.got - mine.paid;
    $("#pCoins").textContent = coinsTxt(mine.coins);
    $("#pKept").textContent = usd(mine.kept, 2);
    $("#pPaid").textContent = usd(mine.paid, 2);
    $("#pVal").textContent = usd(value, 2);
    $("#pPnl").textContent = (pnl >= 0n ? "+" : "") + usd(pnl, 2);
    $("#pPnl").className = pnl >= 0n ? "up" : "down";
    $("#pCreator").textContent = usd(m.creatorFees, 2);
    drawChart(c);
    renderTrade();
  }
  function drawChart(c) {
    const svg = $("#chart"), W = 640, H = 240, L = 70, R = 12, T = 12, B = 26, h = c.hist;
    const top = h.reduce((t, p) => p.p > t ? p.p : t, 0n) * 11n / 10n || 1n, n = Math.max(1, h.length - 1);
    const low = h.reduce((t, p) => p.f < t ? p.f : t, top), wide = top > low * 200n; // past 200x, a log scale keeps both ends readable
    const lt = Math.log(Number(top)), ll = Math.log(Number(low) * 0.9);
    const x = (i) => L + i / n * (W - L - R), y = (v) => T + (1 - (wide ? (Math.log(Math.max(Number(v), Number(low) * 0.9)) - ll) / (lt - ll) : Number(v * 10000n / top) / 10000)) * (H - T - B);
    const d = (k) => h.map((p, i) => (i ? "L" : "M") + x(i).toFixed(1) + " " + y(p[k]).toFixed(1)).join(" ");
    let g = "";
    for (let i = 0; i <= 3; i++) { const v = wide ? BigInt(Math.round(Math.exp(ll + (lt - ll) * i / 3))) : top * BigInt(i) / 3n; g += '<line class="grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v).toFixed(1) + '" y2="' + y(v).toFixed(1) + '"/><text class="tick" x="' + (L - 6) + '" y="' + (y(v) + 4).toFixed(1) + '" text-anchor="end">' + px(v) + "</text>"; }
    g += '<text class="tick" x="' + L + '" y="' + (H - 6) + '">first trade</text><text class="tick" x="' + (W - R) + '" y="' + (H - 6) + '" text-anchor="end">now</text>';
    g += '<path class="lf" d="' + d("f") + '"/><path class="lp" d="' + d("p") + '"/>';
    svg.innerHTML = g;
  }
  function renderTrade() {
    const c = coin(); if (!c) return;
    $("#tBuy").setAttribute("aria-selected", UI.tab === "buy"); $("#tSell").setAttribute("aria-selected", UI.tab === "sell");
    $("#buyBox").hidden = UI.tab !== "buy"; $("#sellBox").hidden = UI.tab !== "sell";
    [...document.querySelectorAll("#prot button")].forEach((b) => b.setAttribute("aria-pressed", Number(b.dataset.v) === UI.bps));
    [...document.querySelectorAll("#pcts button")].forEach((b) => b.setAttribute("aria-pressed", Number(b.dataset.v) === UI.sellPct));
    const out = $("#quote"), go = $("#go"); out.textContent = ""; go.disabled = true;
    const row = (k, v, cls) => { const d = el("div", "kv" + (cls ? " " + cls : "")); d.append(el("span", "", k), el("b", "", v)); out.append(d); };
    try {
      if (UI.tab === "buy") {
        const budget = parseUsd(UI.amt);
        if (!budget) { out.append(el("p", "hint", "Enter an amount in test dollars.")); return; }
        if (budget > S.cash) { out.append(el("p", "warn", "Your test wallet holds " + usd(S.cash, 2) + ".")); return; }
        const coins = coinsForBudget(c.m, budget, me(c).coins, UI.bps);
        if (coins <= 0n) { out.append(el("p", "warn", me(c).coins >= MAX_WALLET && !UI.bps ? "You already hold 2.5% of this coin, the most one wallet may hold." : "That is too little to buy a coin.")); return; }
        const q = quoteBuy(c.m, coins, UI.bps);
        row("You pay", usd(q.total, 2));
        row("You receive", coinsTxt(coins) + " " + c.symbol, "big");
        row("Into the floor reserve", usd(q.floorPart, 2));
        if (q.premiumPart > 0n) row("Premium above the floor (can be lost)", usd(q.premiumPart, 2));
        if (q.kept > 0n) row("Kept in your name, back when you sell", usd(q.kept, 2), "prot");
        if (UI.bps && q.kept === 0n) out.append(el("p", "hint", "This buy is still inside the sale, at the floor price: there is nothing above the floor to protect."));
        row("Fee 1.25%: creator, launchpad, reserve", usd(q.creatorFee + q.platformFee + q.communityFee, 2));
        if (q.total < budget - budget / 200n) out.append(el("p", "hint", q.kept > 0n ? "Trimmed: the coins above the floor are nearly sold out." : "Trimmed by the 2.5% wallet limit or the coins left. A protected buy above the threshold has no wallet limit."));
        go.textContent = "Buy " + c.symbol; go.disabled = false; go.className = "btn primary";
      } else {
        const h = me(c);
        if (h.coins === 0n) { out.append(el("p", "hint", "You hold no " + c.symbol + " yet. Buy some first.")); return; }
        const coins = UI.sellPct === 100 ? h.coins : h.coins * BigInt(UI.sellPct) / 100n;
        const q = quoteSell(c.m, coins), back = protectionBack(h.kept, coins, h.coins);
        row("You sell", coinsTxt(coins) + " " + c.symbol);
        row("From the market, after the 1.25% fee", usd(q.net, 2));
        if (back > 0n) row("Your protected money, with no fee", usd(back, 2), "prot");
        row("You receive", usd(q.net + back, 2), "big");
        go.textContent = "Sell " + c.symbol; go.disabled = false; go.className = "btn sell";
      }
    } catch (e) { out.append(el("p", "warn", e.message)); }
  }
  function renderLog() {
    const ul = $("#log"); ul.textContent = "";
    S.log.slice(0, 30).forEach((r) => {
      const li = el("li", r.k);
      li.append(el("span", "b", "#" + r.b.toLocaleString("en-US")), el("span", "h", r.h), el("span", "t", r.t));
      ul.append(li);
    });
  }

  /* ---------- wiring ---------- */
  function wire() {
    $("#launch").addEventListener("submit", (e) => {
      e.preventDefault();
      const name = $("#nName").value.trim(), sym = $("#nSym").value.trim().toUpperCase(), err = $("#nErr");
      if (name.length < 2 || name.length > 32) { err.textContent = "Give the coin a name of 2 to 32 characters."; return; }
      if (!/^[A-Z0-9]{2,10}$/.test(sym)) { err.textContent = "The ticker needs 2 to 10 letters or numbers."; return; }
      err.textContent = ""; launch(name, sym, Number($("#nCurve").value)); $("#nName").value = ""; $("#nSym").value = ""; save(); render();
    });
    $("#coins").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; S.cur = Number(b.dataset.i); save(); render(); });
    $("#tBuy").addEventListener("click", () => { UI.tab = "buy"; renderTrade(); });
    $("#tSell").addEventListener("click", () => { UI.tab = "sell"; renderTrade(); });
    $("#amt").addEventListener("input", (e) => { UI.amt = e.target.value; renderTrade(); });
    $("#prot").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; UI.bps = Number(b.dataset.v); renderTrade(); });
    $("#pcts").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; UI.sellPct = Number(b.dataset.v); renderTrade(); });
    $("#go").addEventListener("click", () => {
      const c = coin(); if (!c) return;
      try {
        if (UI.tab === "buy") {
          const r = buy(c, "you", parseUsd(UI.amt), UI.bps, true);
          if (r) tx("You bought " + coinsTxt(r.coins) + " " + c.symbol + " for " + usd(r.q.total, 2) + (r.q.kept > 0n ? ", with " + usd(r.q.kept, 2) + " kept in your name" : "") + ".", "you");
        } else {
          const h = me(c), coins = UI.sellPct === 100 ? h.coins : h.coins * BigInt(UI.sellPct) / 100n, r = sell(c, "you", coins, true);
          if (r) tx("You sold " + coinsTxt(coins) + " " + c.symbol + " for " + usd(r.q.net + r.back, 2) + (r.back > 0n ? ", of which " + usd(r.back, 2) + " was your protected money" : "") + ".", "you");
        }
      } catch (e) { tx(e.message, "err"); }
      save(); render();
    });
    $("#crowdIn").addEventListener("click", () => { const c = coin(); if (c) { crowdBuys(c, 25); save(); render(); } });
    $("#crowdBig").addEventListener("click", () => { const c = coin(); if (c) { crowdBuys(c, 150); save(); render(); } });
    $("#crowdMix").addEventListener("click", () => { const c = coin(); if (c) { crowdTrades(c, 60); save(); render(); } });
    $("#crash").addEventListener("click", () => { const c = coin(); if (c) { crowdSells(c, 1); save(); render(); } });
    for (const [id, target] of [["big100m", 100000000n], ["big1b", 1000000000n], ["big10b", 10000000000n]])
      $("#" + id).addEventListener("click", () => { const c = coin(); if (c && !bigBuy(c, target * USD, 3000)) tx("The market cap is already there, or the curve has no coins left.", "crowd"); save(); render(); });
    $("#bigSell").addEventListener("click", () => { const c = coin(); if (c && !bigSell(c)) tx("The big buyer holds nothing in this coin.", "crowd"); save(); render(); });
    $("#reset").addEventListener("click", () => { S = fresh(); tx("A new pretend chain started. Your test wallet holds $10,000.", "launch"); save(); render(); });
  }

  S = load() || fresh();
  if (!S.log.length) tx("A new pretend chain started. Your test wallet holds $10,000.", "launch");
  wire(); render();
  window.LP_SANDBOX = { quoteBuy, quoteSell, coinsForBudget, protectionBack, currentPrice };
})();
