/* Home page: the model you can operate, and checks read live from the networks.
   No server and no stored data. The arithmetic is the launchpad's own (solana/jisr-solana.js mirrors
   the contracts line for line), so the numbers shown here are the numbers a real trade would produce. */
(function () {
  "use strict";
  const J = window.JisrSolana, web3 = window.solanaWeb3;
  const $ = (s) => document.querySelector(s);
  /* tr: a sentence with {name} marks and their values, in the visitor's language (i18n.js); English when there is none. */
  const tr = (window.JISR_I18N && window.JISR_I18N.t) || ((text, vars) => (vars ? text.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m)) : text));
  /* A sentence with its figures in bold: every {name} in `text` becomes a <b> holding vars[name]. */
  const rich = (into, text, vars) => text.split(/(\{\w+\})/).forEach((part) => {
    const k = /^\{(\w+)\}$/.exec(part);
    if (k && k[1] in vars) { const b = document.createElement("b"); b.textContent = vars[k[1]]; into.append(b); } else if (part) into.append(part);
  });
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  /* ---------- money and coin formatting ---------- */
  const USD = 1000000n; // one dollar in the reserve currency's smallest unit
  const usd = (units, digits) => { const n = Number(units) / 1e6; return "$" + n.toLocaleString("en-US", { minimumFractionDigits: digits == null ? 2 : digits, maximumFractionDigits: digits == null ? 2 : digits }); };
  const price = (p) => { const n = Number(p) / 1e18; return "$" + (n < 0.01 ? n.toFixed(6).replace(/0+$/, "").replace(/\.$/, "") : n.toFixed(4)); };
  const coinsTxt = (c) => { const n = Number(c / J.COIN); return n >= 1e6 ? (n / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 }) + "M" : n.toLocaleString("en-US"); };

  /* ---------- the model ---------- */
  const SALE_PRICE = J.PRICE_SCALE / 10000n; // $0.0001 a coin
  const fresh = () => ({ salePrice: SALE_PRICE, floorPrice: SALE_PRICE, floorOut: 0n, curveOut: 0n, floorReserve: 0n, premiumReserve: 0n, graduated: false });
  /* After the sale has sold out, the floor is raised to what the reserve can pay for every coin. Never lowered. */
  function raise(m) {
    if (!m.graduated) return m;
    const out = J.outstanding(m), over = out > J.SALE_SUPPLY ? out : J.SALE_SUPPLY, p = m.floorReserve * J.PRICE_SCALE / over;
    if (p > m.floorPrice) m.floorPrice = p;
    return m;
  }
  function applyBuy(m, q) {
    const n = Object.assign({}, m);
    n.floorOut += q.fromFloor; n.curveOut += q.fromCurve; n.floorReserve += q.floorPart + q.communityFee; n.premiumReserve += q.premiumPart;
    if (n.floorOut === J.SALE_SUPPLY) n.graduated = true;
    return raise(n);
  }
  function applySell(m, q) {
    const n = Object.assign({}, m);
    n.curveOut -= q.fromCurve; n.floorOut -= q.fromFloor; n.floorReserve = n.floorReserve - q.floorPart + q.communityFee; n.premiumReserve -= q.premiumPart;
    return raise(n);
  }
  /* A coin with `soldM` million coins in buyers' hands and `volume` dollars traded after the sale sold out. */
  function stateAt(soldM, volume) {
    let m = fresh();
    if (soldM > 0) m = applyBuy(m, J.quoteBuy(m, BigInt(soldM) * 1000000n * J.COIN));
    if (m.graduated && volume > 0) { m.floorReserve += BigInt(volume) * USD * 45n / 10000n; raise(m); }
    return m;
  }
  const liability = (m) => { const v = J.outstanding(m) * m.floorPrice; return v / J.PRICE_SCALE + (v % J.PRICE_SCALE ? 1n : 0n); };

  /* ---------- the chart ---------- */
  const W = 640, H = 250, M = { l: 44, r: 22, t: 14, b: 28 }, XMAX = 950, YMAX = 18;
  const px = (x) => M.l + x / XMAX * (W - M.l - M.r), py = (y) => M.t + (1 - y / YMAX) * (H - M.t - M.b);
  const r1 = (n) => Math.round(n * 10) / 10;
  const mult = (s, f) => (s <= 800 ? f : f + Math.pow(200 / (1000 - s), 2) - 1); // price of the next coin, in sale prices
  const S = { sold: 320, volume: 0, budget: "1000" };

  function drawFrame() {
    const g = [];
    [1, 4, 8, 12, 16].forEach((y) => g.push('<line class="grid" x1="' + M.l + '" x2="' + (W - M.r) + '" y1="' + r1(py(y)) + '" y2="' + r1(py(y)) + '"/><text class="tick" x="' + (M.l - 8) + '" y="' + (r1(py(y)) + 4) + '" text-anchor="end">' + y + "×</text>"));
    [0, 200, 400, 600, 800, 950].forEach((x) => g.push('<text class="tick" x="' + r1(px(x)) + '" y="' + (H - 8) + '" text-anchor="middle">' + x + "</text>"));
    g.push('<rect class="band" x="' + r1(px(800)) + '" y="' + M.t + '" width="' + r1(px(950) - px(800)) + '" height="' + (H - M.t - M.b) + '"/>');
    g.push('<line class="grid" x1="' + r1(px(800)) + '" x2="' + r1(px(800)) + '" y1="' + M.t + '" y2="' + (H - M.b) + '"/>');
    g.push('<path class="sold" id="mSold"/><path class="ln ln-floor" id="mFloor"/><path class="ln ln-price" id="mPrice"/>');
    g.push('<line class="stem" id="mStem" y2="' + (H - M.b) + '"/><circle class="ring" id="mRing" r="9"/><circle class="knob" id="mKnob" r="6"/>');
    $("#mSvg").innerHTML = g.join("");
    $("#mZoneA").style.cssText = "left:" + r1(px(0) / W * 100) + "%;width:" + r1((px(800) - px(0)) / W * 100) + "%";
  }
  function drawLines(f) {
    const pts = [[px(0), py(f)]];
    for (let s = 800; s <= XMAX; s += 2) pts.push([px(s), py(Math.min(YMAX, mult(s, f)))]);
    const d = pts.map((p, i) => (i ? "L" : "M") + r1(p[0]) + " " + r1(p[1])).join(" ");
    $("#mPrice").setAttribute("d", d);
    $("#mFloor").setAttribute("d", "M" + r1(px(800)) + " " + r1(py(f)) + " L" + r1(px(XMAX)) + " " + r1(py(f)));
    const upTo = pts.filter((p) => p[0] <= px(S.sold) + 0.01), kx = px(S.sold), ky = py(Math.min(YMAX, mult(S.sold, f)));
    $("#mSold").setAttribute("d", S.sold > 0 ? upTo.concat([[kx, ky]]).map((p, i) => (i ? "L" : "M") + r1(p[0]) + " " + r1(p[1])).join(" ") + " L" + r1(kx) + " " + r1(py(0)) + " L" + r1(px(0)) + " " + r1(py(0)) + " Z" : "");
    ["mRing", "mKnob"].forEach((id) => { $("#" + id).setAttribute("cx", r1(kx)); $("#" + id).setAttribute("cy", r1(ky)); });
    const stem = $("#mStem"); stem.setAttribute("x1", r1(kx)); stem.setAttribute("x2", r1(kx)); stem.setAttribute("y1", r1(ky));
  }

  /* ---------- everything that depends on the three inputs ---------- */
  function render() {
    const m = stateAt(S.sold, S.volume), f = Number(m.floorPrice) / Number(m.salePrice);
    drawLines(f);
    $("#mSoldOut").textContent = tr("{n}M of 1,000M", { n: S.sold });
    $("#mVolOut").textContent = "$" + (S.volume / 1e6).toFixed(1) + "M";
    const volOn = m.graduated;
    $("#mVol").disabled = !volOn; $("#mVolBox").classList.toggle("off", !volOn);
    $("#mVolHint").textContent = volOn ? tr("0.45% of every trade stays in the reserve, and the floor is raised to match.") : tr("This starts once the sale has sold out, at 800M coins.");
    const p = J.currentPrice(m), need = liability(m);
    $("#rPrice").textContent = price(p);
    $("#rCap").textContent = "$" + Math.round(Number(p) / 1e18 * 1e9).toLocaleString("en-US");
    $("#rFloor").textContent = price(m.floorPrice);
    $("#rReserve").textContent = usd(m.floorReserve, 0);
    $("#rNeed").textContent = usd(need, 0);
    const cover = need > 0n ? Number(m.floorReserve * 10000n / need) / 100 : null;
    $("#rCover").textContent = cover == null ? tr("No coins sold yet") : cover.toFixed(1) + "%";
    $("#rFill").style.width = cover == null ? "0%" : Math.min(100, 100 * 100 / cover).toFixed(2) + "%";
    $("#rSpare").textContent = cover == null ? tr("Nothing is owed until a coin is sold.") : tr("If every holder sold now, the reserve would pay {pay} and keep {keep}.", { pay: usd(need, 0), keep: usd(m.floorReserve - need, 0) });
    renderBuy(m);
  }
  function renderBuy(m) {
    const out = $("#bOut"), bar = $("#bBar"), key = $("#bKey");
    bar.textContent = ""; key.textContent = "";
    const n = Number(String(S.budget).replace(/,/g, ""));
    if (!(n > 0) || n > 1e9) { out.textContent = tr("Enter an amount in dollars."); return; }
    const budget = BigInt(Math.round(n * 100)) * USD / 100n;
    let coins = 0n;
    try { coins = J.coinsForBudget(m, budget, 0n); } catch (_) { coins = 0n; }
    if (coins <= 0n) { out.textContent = n < 0.01 ? tr("That is too little to buy a coin.") : tr("No coins are left to buy at this point."); return; }
    const q = J.quoteBuy(m, coins), after = applyBuy(m, q), back = J.quoteSell(after, coins);
    out.textContent = "";
    rich(out, tr("You pay {pay} and receive {coins} coins. Sell them straight back and you receive {back}."), { pay: usd(q.total), coins: coinsTxt(coins), back: usd(back.net) });
    if (coins === J.MAX_WALLET) out.append(" " + tr("One wallet may hold 25M coins at most, so the buy stops there."));
    const parts = [["sw-floor", tr("Into the floor reserve, to buy these coins back"), q.floorPart]];
    if (q.premiumPart > 0n) parts.push(["sw-prem", tr("Premium above the floor, held for when coins are sold back"), q.premiumPart]);
    parts.push(["sw-extra", tr("Stays in the reserve (0.45%)"), q.communityFee], ["sw-plat", tr("Launchpad (0.50%)"), q.platformFee], ["sw-crea", tr("Creator (0.30%)"), q.creatorFee]);
    parts.forEach((p) => {
      const seg = el("i", p[0]); seg.style.flex = Number(p[2]) + " 0 0"; bar.append(seg);
      const li = el("li"); li.append(el("i", p[0]), el("span", "", p[1]), el("b", "", usd(p[2]))); key.append(li);
    });
    bar.setAttribute("aria-label", parts.map((p) => p[1] + " " + usd(p[2])).join(", "));
  }

  /* ---------- three plans, side by side ----------
     Plan 1: the launchpad today. Plan 2: optional protection. Plan 3: protection with the two-phase curve.
     Plans 2 and 3 run on the test networks only. Floating-point model of one coin: 800M coins at the sale
     price, then 200M on the curve; the floor held at the sale price. */
  function wirePlans() {
    const svg = $("#plSvg"); if (!svg) return;
    const A = 1e-4, N = 1e9, CAP = 25e6, FEE = 0.0125;
    // one curve: premium above the sale price when s curve coins are out, the position for a market cap, and its end
    const ONE = { pf: (s) => A * s * s / (200e6 - s), at: (mc) => 200e6 * (1 - 1 / Math.sqrt(mc / N / A)), end: 190e6 };
    const V = 103.25e6, P1 = 100e6, G = V - P1, R2 = (V / G) * (V / G);
    const TWO = {
      pf: (s) => s <= P1 ? A * s * s / (V - s) : A * P1 * P1 / G + A * R2 * 100e6 * (s - P1) / (200e6 - s) - A * (s - P1),
      at: (mc) => { const r = mc / N / A; return r <= R2 ? V - V / Math.sqrt(r) : P1 + 100e6 * (1 - Math.sqrt(R2 / r)); }, end: 197e6
    };
    const capOf = (c, s) => { let lo = 1e5, hi = 2e11; for (let i = 0; i < 80; i++) { const m = Math.sqrt(lo * hi); if (c.at(m) < s) lo = m; else hi = m; } return lo; };
    const TOP1 = capOf(ONE, ONE.end), TOP3 = capOf(TWO, TWO.end);
    const sAt = (c, mc) => mc <= 1e5 ? 0 : Math.min(c.end, c.at(mc));
    const AT = [1e5, 2.5e5, 5e5, 1e6, 2e6, 5e6, 1e7, 1e8, 1e9];
    const S = { amt: 1000, at: 3, k: 0.5 };
    const money = (v) => v == null ? "—" : "$" + Math.round(v).toLocaleString("en-US");
    const capTxt = (v) => v >= 1e9 ? "$" + (v / 1e9).toLocaleString("en-US") + "B" : v >= 1e6 ? "$" + (v / 1e6).toLocaleString("en-US") + "M" : "$" + (v / 1e3) + "K";
    function buy(c, net, s0, limit) { // coins for net dollars starting at curve position s0 (0 = still in the sale)
      if (s0 <= 0) return Math.min(limit, net / A);
      let lo = 0, hi = Math.min(limit, c.end - s0);
      for (let i = 0; i < 70; i++) { const q = (lo + hi) / 2; if (q * A + c.pf(s0 + q) - c.pf(s0) < net) lo = q; else hi = q; }
      return lo;
    }
    const sell = (c, q, mc) => { const s1 = sAt(c, mc), cut = Math.min(q, s1); return (q * A + c.pf(s1) - c.pf(s1 - cut)) * (1 - FEE); };
    // returns what you get back if you sell everything at a market cap, or null where the plan's curve has no price
    function plan(c, k, top) {
      const at = AT[S.at]; if (at > top * 1.0001) return () => null;
      const net = S.amt * (1 - FEE), s0 = sAt(c, at), prot = s0 > 0 ? k : 0, kept = net * prot;
      const q = buy(c, net - kept, s0, prot > 0 ? Infinity : CAP), unused = (net - kept) - (q * A + (s0 > 0 ? c.pf(s0 + q) - c.pf(s0) : 0));
      return (mc) => mc > top * 1.0001 ? null : sell(c, q, mc) + (kept + Math.max(0, unused)) * (1 - FEE);
    }
    const W = 640, H = 300, L = 84, R = 16, T = 16, B = 40, X0 = Math.log(1e5), X1 = Math.log(1e11);
    const x = (mc) => L + (Math.log(mc) - X0) / (X1 - X0) * (W - L - R);
    const short = (v) => v >= 1e9 ? "$" + (v / 1e9).toLocaleString("en-US", { maximumFractionDigits: 1 }) + "B" : v >= 1e6 ? "$" + (v / 1e6).toLocaleString("en-US", { maximumFractionDigits: 1 }) + "M" : v >= 1e3 ? "$" + (v / 1e3).toLocaleString("en-US", { maximumFractionDigits: 1 }) + "K" : "$" + Math.round(v);
    function render() {
      const p1 = plan(ONE, 0, TOP1), p2 = plan(ONE, S.k, TOP1), p3 = plan(TWO, S.k, TOP3), at = AT[S.at], xs = [];
      for (let i = 0; i <= 160; i++) xs.push(Math.exp(X0 + (X1 - X0) * i / 160));
      const vals = [p1, p2, p3].flatMap((f) => xs.map(f)).filter((v) => v != null && v > 0);
      // value axis on a log scale, so a crash and a big rise both stay readable
      const lo = Math.pow(10, Math.floor(Math.log10(Math.max(1, Math.min(...vals, S.amt) * 0.8)))), hi = Math.pow(10, Math.ceil(Math.log10(Math.max(S.amt, ...vals) * 1.05)));
      const y = (v) => T + (1 - (Math.log10(Math.max(v, lo)) - Math.log10(lo)) / (Math.log10(hi) - Math.log10(lo))) * (H - T - B);
      const path = (f) => { let d = "", on = false; xs.forEach((m) => { const v = f(m); if (v == null) { on = false; return; } d += (on ? "L" : "M") + x(m).toFixed(1) + " " + y(v).toFixed(1); on = true; }); return d; };
      let g = "";
      for (let v = lo; v <= hi * 1.001; v *= 10) g += '<line class="grid" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v).toFixed(1) + '" y2="' + y(v).toFixed(1) + '"/><text class="tick" x="' + (L - 8) + '" y="' + (y(v) + 6).toFixed(1) + '" text-anchor="end">' + short(v) + "</text>";
      [1e5, 1e7, 1e9, 1e11].forEach((m, i) => { g += '<text class="tick" x="' + x(m).toFixed(1) + '" y="' + (H - 12) + '" text-anchor="' + (i === 0 ? "start" : i === 3 ? "end" : "middle") + '">' + capTxt(m) + "</text>"; });
      g += '<line class="lp" x1="' + L + '" x2="' + (W - R) + '" y1="' + y(S.amt).toFixed(1) + '" y2="' + y(S.amt).toFixed(1) + '"/>';
      g += '<line class="at" x1="' + x(at).toFixed(1) + '" x2="' + x(at).toFixed(1) + '" y1="' + T + '" y2="' + (H - B) + '"/><text class="atl" x="' + (x(at) + 6).toFixed(1) + '" y="' + (T + 16) + '">' + tr("You buy") + "</text>";
      g += '<path class="l1" d="' + path(p1) + '"/><path class="l2" d="' + path(p2) + '"/><path class="l3" d="' + path(p3) + '"/>';
      svg.innerHTML = g;
      $("#plAtOut").textContent = capTxt(at);
      $("#plAtHint").textContent = S.at === 0 ? tr("Still in the sale: every coin at the floor price, so both plans are the same.")
        : at > TOP1 ? tr("Plans 1 and 2 end near $40M. Only plan 3 still has a price here.")
        : tr("Above the threshold: what you pay over the floor can be lost, and plan 2 protects part of it.");
      const rows = [[tr("Falls to the floor"), 1e5], [tr("Stays the same"), at], [tr("Doubles"), at * 2], [tr("Grows 10×"), at * 10]];
      [["#plC1", p1], ["#plC2", p2], ["#plC3", p3]].forEach(([id, f]) => {
        const dl = $(id); dl.textContent = "";
        rows.forEach((r) => { const d = el("div"); d.append(el("dt", "", r[0]), el("dd", "", money(f(r[1])))); dl.append(d); });
      });
      $("#plKOut").textContent = $("#plKOut3").textContent = Math.round(S.k * 100) + "%";
      $("#plSay").textContent = S.at === 0 ? tr("Bought in the sale, a crash to the floor still returns about {v}.", { v: money(p1(1e5)) })
        : at > TOP1 ? tr("Only plan 3 reaches this market cap. In a crash it returns {a}; if the price grows 10×, {c}.", { a: money(p3(1e5)), c: money(p3(at * 10)) })
        : at * 10 > TOP1 ? tr("In a crash plan 2 returns {a} instead of {b}. If the price doubles, plan 2 returns {c} instead of {d}.", { a: money(p2(1e5)), b: money(p1(1e5)), c: money(p2(at * 2)), d: money(p1(at * 2)) })
        : tr("In a crash plan 2 returns {a} instead of {b}. If the price grows 10×, plan 2 returns {c} instead of {d}.", { a: money(p2(1e5)), b: money(p1(1e5)), c: money(p2(at * 10)), d: money(p1(at * 10)) });
    }
    const amt = $("#plAmt"), atIn = $("#plAt");
    amt.addEventListener("input", () => { const n = Number(String(amt.value).replace(/,/g, "")); S.amt = n > 0 && n < 1e8 ? n : 0; if (S.amt) render(); });
    atIn.addEventListener("input", () => { S.at = Number(atIn.value); render(); });
    $("#plK").addEventListener("click", (ev) => { const b = ev.target.closest("button"); if (!b) return; S.k = Number(b.dataset.k); [...$("#plK").children].forEach((c) => { c.classList.toggle("on", c === b); c.setAttribute("aria-checked", c === b ? "true" : "false"); }); render(); });
    render();
  }

  function wireMachine() {
    drawFrame();
    const sold = $("#mSoldIn"), vol = $("#mVol"), buy = $("#bAmt"), chart = $("#mChart");
    sold.value = S.sold; vol.value = S.volume; buy.value = S.budget;
    sold.addEventListener("input", () => { S.sold = Number(sold.value); render(); });
    vol.addEventListener("input", () => { S.volume = Number(vol.value); render(); });
    buy.addEventListener("input", () => { S.budget = buy.value; render(); });
    const drag = (ev) => {
      const box = chart.getBoundingClientRect(), x = (ev.clientX - box.left) / box.width * W;
      S.sold = Math.max(0, Math.min(XMAX, Math.round((x - M.l) / (W - M.l - M.r) * XMAX / 5) * 5));
      sold.value = S.sold; render();
    };
    let down = false;
    chart.addEventListener("pointerdown", (ev) => { down = true; try { chart.setPointerCapture(ev.pointerId); } catch (_) { /* older browsers */ } drag(ev); });
    chart.addEventListener("pointermove", (ev) => { if (down) drag(ev); });
    ["pointerup", "pointercancel"].forEach((n) => chart.addEventListener(n, () => { down = false; }));
    render();
  }

  /* ---------- the stress test ----------
     A crowd of wallets trades one coin at random, or one attacker trades with himself through forty
     wallets (a wallet may hold 2.5% of a coin, so pushing the price takes many). Every trade is priced by the functions above. After each trade the page checks what the
     launchpad promises: the reserve can buy back every coin in circulation at the floor price, the floor
     has not gone down, and no dollar has appeared or vanished. At the end every holder sells everything. */
  function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  /* `curve` is 1 for today's curve or 3 for the plan 3 curve (fast to about $100M, then a deep pool up to about
     $100B). The pricing library holds one curve at a time, so it is switched for the run and put back after. */
  function simulate(mode, seed, curve) {
    J.setCurveVersion(curve === 3 ? 3 : 1);
    try { const r = mode === "whale" ? simulateWhale(seed, curve === 3 ? 3 : 1) : simulateCrowd(mode, seed); r.curve = curve === 3 ? 3 : 1; return r; }
    finally { J.setCurveVersion(1); }
  }
  /* A whale: 40 wallets buy the whole sale, then one wallet with as much money as it takes pushes the market cap
     to $1B on the plan 3 curve (or to the end of today's curve, about $40M) in 10 buys, keeping 30% of each buy
     in its own name so the 2.5% wallet limit does not stop it. It then sells in 10 equal parts, and the 40 early
     wallets sell after it. The same three rules are checked after every trade; kept money counts as dollars. */
  function simulateWhale(seed, curve) {
    const rand = rng(seed), N = 40, EARLY = 2500n * USD, WHALE = 80000000n * USD, BPS = 3000, SUPPLY = 1000000000n * J.COIN;
    const wallets = []; for (let i = 0; i < N; i++) wallets.push({ cash: EARLY, coins: 0n });
    const whale = { cash: WHALE, coins: 0n, kept: 0n }, total = EARLY * BigInt(N) + WHALE;
    let m = fresh(), creator = 0n, platform = 0n, broken = 0, checks = 0, lastFloor = m.floorPrice, buys = 0, sells = 0, graduatedAt = -1;
    const series = [], capOf = (x) => J.currentPrice(x) * SUPPLY / J.PRICE_SCALE;
    const check = () => {
      checks++;
      const held = wallets.reduce((t, w) => t + w.cash, 0n) + whale.cash + whale.kept;
      if (m.floorReserve < liability(m) || m.floorPrice < lastFloor || held + m.floorReserve + m.premiumReserve + creator + platform !== total) broken++;
      lastFloor = m.floorPrice;
    };
    const point = (kind) => series.push({ kind, price: Number(J.currentPrice(m)) / 1e18, floor: Number(m.floorPrice) / 1e18, reserve: Number(m.floorReserve) / 1e6, owed: Number(liability(m)) / 1e6, out: Number(J.outstanding(m) / J.COIN) });
    const sellAll = (w) => { const q = J.quoteSell(m, w.coins); m = applySell(m, q); w.cash += q.net; w.coins = 0n; creator += q.creatorFee; platform += q.platformFee; sells++; };
    point("start");
    // the sale: 40 wallets, 20M coins each, in a random order
    wallets.map((w, i) => i).sort(() => rand() - 0.5).forEach((i) => {
      const w = wallets[i], q = J.quoteBuy(m, 20000000n * J.COIN);
      m = applyBuy(m, q); w.cash -= q.total; w.coins += 20000000n * J.COIN; creator += q.creatorFee; platform += q.platformFee; buys++;
      if (m.graduated && graduatedAt < 0) graduatedAt = series.length;
      check(); point("buy");
    });
    // the curve coins the target market cap needs
    const target = curve === 3 ? 1000000000n * USD : null, end = J.curveMax();
    let need = end;
    if (target) { let lo = 0n, hi = end; while (hi - lo > J.COIN) { const mid = (lo + hi) / 2n; if (capOf(Object.assign({}, m, { curveOut: mid })) >= target) hi = mid; else lo = mid; } need = hi; }
    const pumpFrom = series.length; let paid = 0n;
    for (let k = 0; k < 10; k++) {
      const coins = k === 9 ? need - m.curveOut : need / 10n, q = J.quoteBuyProtected(m, coins, BPS);
      m = applyBuy(m, q); whale.cash -= q.total; whale.coins += coins; whale.kept += q.kept; paid += q.total; creator += q.creatorFee; platform += q.platformFee; buys++;
      check(); point("buy");
    }
    const peakCap = capOf(m), keptAtPeak = whale.kept, whaleCoins = whale.coins, dumpFrom = series.length, steps = [];
    for (let k = 0; k < 10; k++) {
      const coins = k === 9 ? whale.coins : whaleCoins / 10n, q = J.quoteSell(m, coins), back = J.protectionReturn(whale.kept, coins, whale.coins);
      m = applySell(m, q); whale.cash += q.net + back; whale.kept -= back; whale.coins -= coins; creator += q.creatorFee; platform += q.platformFee; sells++;
      check(); point("sell"); steps.push(capOf(m));
    }
    const exitFrom = series.length; let exits = 0;
    wallets.map((w, i) => i).sort(() => rand() - 0.5).forEach((i) => { sellAll(wallets[i]); exits++; check(); point("exit"); });
    const earlyEnd = wallets.reduce((t, w) => t + w.cash, 0n), cashEnd = earlyEnd + whale.cash;
    return { mode: "whale", seed, series, exitFrom, pumpFrom, dumpFrom, graduatedAt, trades: buys + sells, buys, sells, checks, broken, holders: N, exits, peak: Number(SUPPLY / J.COIN),
      left: J.outstanding(m), floorRise: Number(m.floorPrice * 10000n / SALE_PRICE) / 100 - 100, reserveLeft: m.floorReserve + m.premiumReserve, creator, platform, start: total, end: cashEnd, loss: total - cashEnd,
      peakCap, steps, whalePaid: paid, whaleKept: keptAtPeak, whaleBack: whale.cash - (WHALE - paid), whaleCoins, earlyStart: EARLY * BigInt(N), earlyEnd };
  }
  function simulateCrowd(mode, seed) {
    const rand = rng(seed), attack = mode === "attacker";
    const N = attack ? 40 : 60, START = (attack ? 12000n : 6000n) * USD, TRADES = attack ? 500 : 600;
    const wallets = []; for (let i = 0; i < N; i++) wallets.push({ cash: START, coins: 0n });
    const total = START * BigInt(N);
    let m = fresh(), creator = 0n, platform = 0n, broken = 0, checks = 0, lastFloor = m.floorPrice, buys = 0, sells = 0, graduatedAt = -1;
    const series = [];
    const check = () => {
      checks++;
      const held = wallets.reduce((t, w) => t + w.cash, 0n);
      if (m.floorReserve < liability(m) || m.floorPrice < lastFloor || held + m.floorReserve + m.premiumReserve + creator + platform !== total) broken++;
      lastFloor = m.floorPrice;
    };
    const point = (kind) => series.push({ kind, price: Number(J.currentPrice(m)) / 1e18, floor: Number(m.floorPrice) / 1e18, reserve: Number(m.floorReserve) / 1e6, owed: Number(liability(m)) / 1e6, out: Number(J.outstanding(m) / J.COIN) });
    const buy = (w, budget) => {
      let coins = 0n; try { coins = J.coinsForBudget(m, budget, w.coins); } catch (_) { coins = 0n; }
      if (coins <= 0n) return false;
      const q = J.quoteBuy(m, coins); if (q.total > w.cash) return false;
      m = applyBuy(m, q); w.cash -= q.total; w.coins += coins; creator += q.creatorFee; platform += q.platformFee; buys++;
      if (m.graduated && graduatedAt < 0) graduatedAt = series.length;
      return true;
    };
    const sell = (w, coins) => {
      if (coins <= 0n || coins > w.coins) return false;
      const q = J.quoteSell(m, coins);
      m = applySell(m, q); w.cash += q.net; w.coins -= coins; creator += q.creatorFee; platform += q.platformFee; sells++;
      return true;
    };
    point("start");
    for (let i = 0; i < TRADES; i++) {
      const w = wallets[Math.floor(rand() * N)], wantBuy = rand() < (attack ? 0.55 : 0.6);
      let done = false;
      if (wantBuy && w.cash > 50n * USD) done = buy(w, BigInt(Math.floor(Number(w.cash) * (0.08 + rand() * (attack ? 0.6 : 0.4)))));
      if (!done && w.coins > 0n) done = sell(w, rand() < 0.3 ? w.coins : w.coins * BigInt(1 + Math.floor(rand() * 8)) / 10n);
      if (!done) continue;
      check(); point(wantBuy ? "buy" : "sell");
    }
    const tradesDone = buys + sells, peak = series.reduce((t, p) => Math.max(t, p.out), 0), exitFrom = series.length;
    // the end: every holder sells everything, in a random order
    const order = wallets.map((w, i) => i).sort(() => rand() - 0.5);
    let exits = 0, holders = 0;
    order.forEach((i) => { const w = wallets[i]; if (w.coins > 0n) { holders++; if (sell(w, w.coins)) exits++; check(); point("exit"); } });
    const cashEnd = wallets.reduce((t, w) => t + w.cash, 0n);
    return { mode, seed, series, exitFrom, graduatedAt, trades: tradesDone, buys, sells, checks, broken, holders, exits, peak, left: J.outstanding(m),
      floorRise: Number(m.floorPrice * 10000n / SALE_PRICE) / 100 - 100, reserveLeft: m.floorReserve + m.premiumReserve, creator, platform, start: total, end: cashEnd, loss: total - cashEnd };
  }

  const T = { w: 640, h: 230, l: 58, r: 14, t: 12, b: 24 };
  function drawStress(r, upTo) {
    const s = r.series.slice(0, upTo), n = r.series.length - 1 || 1;
    const x = (i) => T.l + i / n * (T.w - T.l - T.r);
    // a whale moves the price by thousands of times, so its chart is drawn on a log scale, labelled in market cap
    const wide = r.mode === "whale", low = 0.00008, capTick = (v) => { const c = v * 1e9; return "$" + (c >= 1e9 ? (c / 1e9) + "B" : c >= 1e6 ? (c / 1e6) + "M" : (c / 1e3) + "K"); };
    $("#sKeyP").textContent = wide ? tr("Market cap, on a scale where each step is 10 times") : tr("Price of the next coin, in sale prices");
    $("#sKeyF").textContent = wide ? tr("Market cap at the floor price") : tr("Floor price");
    const top = Math.max.apply(null, r.series.map((p) => p.price)) * (wide ? 1.6 : 1.08);
    const yp = wide ? (v) => T.t + (1 - Math.log(Math.max(v, low) / low) / Math.log(top / low)) * (T.h - T.t - T.b) : (v) => T.t + (1 - v / top) * (T.h - T.t - T.b);
    const d = (key, y) => s.map((p, i) => (i ? "L" : "M") + r1(x(i)) + " " + r1(y(p[key]))).join(" ");
    $("#sPrice").setAttribute("d", d("price", yp)); $("#sFloor").setAttribute("d", d("floor", yp));
    const topR = Math.max.apply(null, r.series.map((p) => Math.max(p.reserve, p.owed))) * 1.1 || 1, B = { t: 8, b: 20, h: 130 }, yr = (v) => B.t + (1 - v / topR) * (B.h - B.t - B.b);
    $("#sRes").setAttribute("d", s.length ? d("reserve", yr) + " L" + r1(x(s.length - 1)) + " " + r1(yr(0)) + " L" + r1(x(0)) + " " + r1(yr(0)) + " Z" : "");
    $("#sOwed").setAttribute("d", d("owed", yr));
    // round tick values: prices as multiples of the $0.0001 sale price, money in thousands of dollars
    const steps = (max, count) => { const raw = max / count, pow = Math.pow(10, Math.floor(Math.log10(raw))), nice = [1, 2, 2.5, 5, 10].find((k) => k * pow >= raw) * pow; const out = []; for (let v = nice; v <= max * 1.0001; v += nice) out.push(v); return out; };
    const sale = 0.0001, tick = (v) => "$" + v.toFixed(6).replace(/0+$/, ""), money = (v) => "$" + (v >= 1e6 ? (v / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 }) + "M" : v >= 1000 ? (v / 1000).toLocaleString("en-US", { maximumFractionDigits: 1 }) + "K" : Math.round(v));
    const rowAt = (y, label) => '<line class="grid" x1="' + T.l + '" x2="' + (T.w - T.r) + '" y1="' + r1(y) + '" y2="' + r1(y) + '"/><text class="tick" x="' + (T.l - 8) + '" y="' + (r1(y) + 4) + '" text-anchor="end">' + label + "</text>";
    $("#sTicks").innerHTML = (wide ? [1e-4, 1e-3, 1e-2, 1e-1, 1, 10, 100].filter((v) => v < top).map((v) => rowAt(yp(v), capTick(v))) : steps(top / sale, 4).map((k) => rowAt(yp(k * sale), (Math.round(k * 100) / 100) + "\u00d7"))).join("") +
      (upTo > r.exitFrom ? '<line class="mark" x1="' + r1(x(r.exitFrom)) + '" x2="' + r1(x(r.exitFrom)) + '" y1="' + T.t + '" y2="' + (T.h - T.b) + '"/>' : "");
    $("#sTicksB").innerHTML = steps(topR, 2).map((v) => rowAt(yr(v), money(v))).join("");
    const p = s[s.length - 1] || r.series[0], doneTrades = Math.min(r.trades, Math.max(0, Math.min(upTo, r.exitFrom) - 1));
    $("#sT").textContent = doneTrades.toLocaleString("en-US"); $("#sOut").textContent = (p.out / 1e6).toFixed(1) + "M";
    $("#sFl").textContent = tick(p.floor); $("#sChk").textContent = Math.max(0, upTo - 1).toLocaleString("en-US");
  }
  let stressTimer = 0, stressCurve = 3; // the Landing Pad curve (two phases, to about $100B)
  function runStress(mode, opts) {
    opts = opts || {};
    const curve = opts.curve == null ? stressCurve : opts.curve;
    const r = simulate(mode, opts.seed == null ? Math.floor(Math.random() * 1e9) : opts.seed, curve), out = $("#sSay"), calm = opts.animate === false || (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    cancelAnimationFrame(stressTimer);
    $("#stressBox").hidden = false; out.textContent = "";
    $("#sBroken").textContent = "…"; $("#sBroken").parentNode.className = "";
    const finish = () => {
      drawStress(r, r.series.length);
      $("#sBroken").textContent = r.broken === 0 ? tr("0 times") : tr("{n} times", { n: r.broken }); $("#sBroken").parentNode.className = r.broken === 0 ? "good" : "bad";
      const lines = [], capTxt = (v) => { const n = Number(v) / 1e6; return n >= 1e9 ? "$" + (n / 1e9).toLocaleString("en-US", { maximumFractionDigits: 2 }) + "B" : n >= 1e6 ? "$" + (n / 1e6).toLocaleString("en-US", { maximumFractionDigits: n >= 1e7 ? 0 : 1 }) + "M" : "$" + (n / 1e3).toLocaleString("en-US", { maximumFractionDigits: 0 }) + "K"; };
      lines.push(r.curve === 3 ? tr("Curve: plan 3, fast to about $100M, then a deep pool up to about $100B.") : tr("Curve: today's, one curve that ends near a $40M market cap."));
      if (mode === "whale") {
        const res = r.whaleBack - r.whalePaid, early = r.earlyEnd - r.earlyStart;
        lines.push(tr("40 wallets bought the whole sale. Then one whale pushed the market cap to {peak} in 10 buys, keeping 30% of each buy in its own name: it paid {paid}, of which {kept} was kept.", { peak: capTxt(r.peakCap), paid: usd(r.whalePaid, 0), kept: usd(r.whaleKept, 0) }));
        lines.push(tr("It then sold in 10 equal parts. The market cap after each part: {steps}.", { steps: r.steps.map(capTxt).join(" \u2192 ") }));
        lines.push(tr("The whale got back {back}: a result of {res}. The 40 early wallets sold after it, every sale was paid in full, and their result together was {early}.", { back: usd(r.whaleBack, 0), res: (res >= 0n ? "+" : "\u2212") + usd(res >= 0n ? res : -res, 0), early: (early >= 0n ? "+" : "\u2212") + usd(early >= 0n ? early : -early, 0) }));
      } else if (mode === "attacker") {
        lines.push(tr("One attacker traded with himself through 40 wallets, because one wallet may hold only 2.5% of a coin: {buys} buys and {sells} sells, pushing {peak}M coins into circulation at the peak.", { buys: r.buys, sells: r.sells, peak: (r.peak / 1e6).toFixed(0) }) + (r.graduatedAt >= 0 ? " " + tr("That pushed the price up the curve.") : ""));
        lines.push(tr("He put in {start} and left with {end}: a loss of {loss}. That money went to the creator ({creator}), the launchpad ({platform}) and the coin's reserve ({reserve}).", { start: usd(r.start, 0), end: usd(r.end, 0), loss: usd(r.loss, 0), creator: usd(r.creator, 0), platform: usd(r.platform, 0), reserve: usd(r.reserveLeft, 0) }));
      } else {
        lines.push(tr("60 wallets made {buys} buys and {sells} sells.", { buys: r.buys, sells: r.sells }) + " " + (r.graduatedAt >= 0 ? tr("The sale sold out, and the floor finished {rise}% above the sale price.", { rise: r.floorRise.toFixed(1) }) : tr("The sale did not sell out this time, so the floor stayed at the sale price.")));
        lines.push(tr("Then all {n} holders sold everything, in a random order.", { n: r.holders }) + " " + (r.exits === r.holders ? tr("Every one of those sales was paid in full.") : tr("{n} of those sales could not be paid.", { n: r.holders - r.exits })) + " " + tr("{left} is left in the reserve, with no coins in circulation.", { left: usd(r.reserveLeft, 0) }));
      }
      lines.push(tr("After each of the {n} trades the page checked three things: the reserve covers every coin at the floor, the floor has not gone down, and no dollar appeared or vanished.", { n: r.checks.toLocaleString("en-US") }) + " " + (r.broken === 0 ? tr("None failed.") : tr("{n} failed.", { n: r.broken })));
      lines.forEach((t) => out.append(el("p", "", t)));
      $("#stress").dataset.done = mode;
    };
    if (calm) { finish(); return r; }
    const t0 = performance.now(), dur = 5200;
    const frame = (now) => {
      const k = Math.min(1, (now - t0) / dur), upTo = Math.max(1, Math.round(k * r.series.length));
      drawStress(r, upTo);
      if (k < 1) stressTimer = requestAnimationFrame(frame); else finish();
    };
    delete $("#stress").dataset.done;
    stressTimer = requestAnimationFrame(frame);
    return r;
  }

  /* ---------- live checks ---------- */
  const short = (a) => a.slice(0, 4) + "…" + a.slice(-4);
  const SOL = window.JISR_SOLANA || {}, EVM_ID = "11155111";
  const evm = ((window.JISR_CONFIG || {}).chains || {})[EVM_ID] || {};
  const solLink = (addr) => (SOL.explorer || "https://explorer.solana.com") + "/address/" + addr + (SOL.clusterParam || "");
  const base = ((window.JISR_CONFIG || {}).chains || {})["8453"] || {};
  async function ethCall(method, params, rpc) {
    const r = await fetch(rpc || evm.rpcUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    const body = await r.json();
    if (body.error) throw new Error(body.error.message || "RPC error");
    return body.result;
  }

  /* Each check asks the network one question and returns what it found. `ok` is the answer the launchpad promises. */
  function plan() {
    const list = [], ctx = {};
    // a check that builds on an earlier answer has nothing to say when that answer never came
    const need = (key) => { if (!(key in ctx)) throw new Error("the earlier answer is missing"); };
    if (SOL.programId) {
      const conn = new web3.Connection(SOL.rpcUrl, { commitment: "confirmed", disableRetryOnRateLimit: true }), pid = new web3.PublicKey(SOL.programId);
      list.push({ head: SOL.name });
      list.push({ label: tr("The launchpad program is on the network"), run: async () => {
        const info = await conn.getAccountInfo(pid);
        return { ok: !!info && info.executable, text: info && info.executable ? tr("Program {id} is deployed and runs", { id: short(SOL.programId) }) : tr("Program not found"), link: solLink(SOL.programId) };
      } });
      list.push({ label: tr("Nobody can change the program"), run: async () => {
        const loader = new web3.PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
        const data = web3.PublicKey.findProgramAddressSync([pid.toBytes()], loader)[0], info = await conn.getAccountInfo(data);
        if (!info) return { ok: false, text: tr("The program's data account was not found") };
        // layout: 4 bytes kind, 8 bytes slot, then 1 byte that says whether an upgrade authority exists
        const none = info.data[12] === 0;
        return { ok: none, text: none ? tr("Upgrade authority: none. The code is final, for us too") : tr("An upgrade authority still exists"), link: solLink(data.toBase58()) };
      } });
      list.push({ label: tr("The launchpad is started"), run: async () => {
        const cfg = await J.getConfig(conn, pid);
        ctx.cfg = cfg;
        if (!ctx.cfg) return { ok: false, text: tr("Not started yet") };
        return { ok: true, text: (ctx.cfg.coinCount === 1n ? tr("Started. {n} coin launched; fees go to {to}") : tr("Started. {n} coins launched; fees go to {to}")).replace("{n}", String(ctx.cfg.coinCount)).replace("{to}", short(ctx.cfg.platformWallet.toBase58())), link: solLink(J.configAddress(pid).toBase58()) };
      } });
      list.push({ label: tr("The newest coins are fully covered"), run: async () => {
        need("cfg");
        if (!ctx.cfg || ctx.cfg.coinCount === 0n) { ctx.markets = []; return { ok: true, text: tr("No coins yet, so nothing is owed") }; }
        const found = await J.getMarkets(conn, pid, ctx.cfg.coinCount, 3);
        const vaults = await conn.getMultipleAccountsInfo(found.map((m) => J.ata(m.address, ctx.cfg.stableMint)));
        ctx.markets = found;
        let all = true; const lines = [];
        ctx.markets.forEach((m, i) => {
          const held = J.tokenAmount(vaults[i]), owed = liability(m), set = m.floorReserve + m.premiumReserve + m.creatorFees + m.platformFees + (m.protectedTotal || 0n);
          const fine = held >= set && m.floorReserve >= owed; if (!fine) all = false;
          lines.push(tr("${symbol}: holds {held}, owes holders {owed} at the floor", { symbol: m.symbol, held: usd(held), owed: usd(owed) }));
        });
        return { ok: all, text: lines[0], more: lines.slice(1), link: solLink(ctx.markets[0].address.toBase58()) };
      } });
      list.push({ label: tr("No more coins can ever be made"), run: async () => {
        need("markets");
        if (!ctx.markets.length) return { ok: true, text: tr("No coins yet") };
        const m = ctx.markets[0], mint = J.decodeMint(await conn.getAccountInfo(m.coinMint));
        const fine = !!mint && mint.authority === null && mint.supply === J.TOTAL_SUPPLY;
        return { ok: fine, text: fine ? tr("${symbol}: supply fixed at 1,000,000,000; the right to mint is gone", { symbol: m.symbol }) : tr("${symbol}: the mint is not locked", { symbol: m.symbol }), link: solLink(m.coinMint.toBase58()) };
      } });
      list.push({ label: tr("A coin's name cannot be edited"), run: async () => {
        need("markets");
        if (!ctx.markets.length) return { ok: true, text: tr("No coins yet") };
        const m = ctx.markets[0], got = await J.getCoinMetadata(conn, m.coinMint), addr = got.address, md = got.missing ? null : got;
        if (!md) return { ok: true, text: tr("${symbol} was launched without wallet metadata", { symbol: m.symbol }) };
        const fine = md.isMutable === false && (md.updateAuthority === null || md.updateAuthority.equals(m.address));
        return { ok: fine, text: fine ? tr("“{name}” is written for wallets and locked", { name: md.name }) : tr("The name of ${symbol} can still be changed", { symbol: m.symbol }), link: solLink(addr.toBase58()) };
      } });
    }
    if (evm.factory && evm.rpcUrl) {
      const scan = (evm.explorer || "https://sepolia.etherscan.io").replace(/\/+$/, "") + "/address/" + evm.factory;
      list.push({ head: evm.name || "Ethereum Sepolia" });
      list.push({ label: tr("The launchpad contract is on the network"), run: async () => {
        const code = await ethCall("eth_getCode", [evm.factory, "latest"]);
        return { ok: !!code && code.length > 2, text: code && code.length > 2 ? tr("Factory {id} is deployed, {n} bytes of code", { id: short(evm.factory), n: ((code.length - 2) / 2).toLocaleString("en-US") }) : tr("No contract at that address"), link: scan };
      } });
      list.push({ label: tr("Coins launched there"), run: async () => {
        const n = parseInt(await ethCall("eth_call", [{ to: evm.factory, data: "0x678fd289" }, "latest"]), 16); // coinCount()
        return { ok: Number.isFinite(n), text: n === 1 ? tr("{n} coin launched through this contract", { n }) : tr("{n} coins launched through this contract", { n }), link: scan };
      } });
    }
    return list;
  }

  let running = false;
  async function runChecks() {
    if (running) return;
    running = true;
    const ol = $("#cList"), btn = $("#cRun"), sum = $("#cSum"), items = plan();
    btn.disabled = true; ol.textContent = ""; sum.textContent = tr("Asking the networks…");
    let ok = 0, bad = 0, silent = 0;
    for (const it of items) {
      if (it.head) { ol.append(el("li", "head", it.head)); continue; }
      const li = el("li", "run"), st = el("span", "st", tr("… asking")), ms = el("span", "ms", ""), tx = el("span", "tx", it.label);
      li.append(st, ms, tx); ol.append(li);
      const t0 = performance.now();
      try {
        const r = await it.run();
        ms.textContent = Math.round(performance.now() - t0) + " ms";
        li.className = r.ok ? "ok" : "bad"; st.textContent = r.ok ? tr("✓ ok") : tr("✕ failed"); if (r.ok) ok++; else bad++;
        tx.textContent = "";
        if (r.link) { const a = el("a", "", r.text); a.href = r.link; a.target = "_blank"; a.rel = "noopener"; tx.append(a); } else tx.append(r.text);
        (r.more || []).forEach((line) => tx.append(el("small", "", line)));
        tx.append(el("small", "", it.label));
      } catch (e) {
        ms.textContent = Math.round(performance.now() - t0) + " ms";
        li.className = "na"; st.textContent = tr("– no answer"); silent++;
        tx.append(el("small", "", tr("The public endpoint did not answer. It limits how often it can be asked.")));
      }
      await new Promise((r) => setTimeout(r, 180)); // public endpoints are shared; ask one question at a time
    }
    const all = ok + bad + silent;
    sum.textContent = (bad ? tr("{n} of {all} checks failed.", { n: bad, all }) : tr("{n} of {all} checks answered as promised.", { n: ok, all })) + " " +
      (silent ? tr("{n} got no answer; press Run again in a moment.", { n: silent }) + " " : "") + tr("Each line links to the same fact on a public block explorer.");
    btn.disabled = false; running = false;
  }

  function start() {
    if (!J || !web3) { $("#bOut").textContent = tr("This page could not load its scripts. Reload to try again."); return; }
    wireMachine();
    wirePlans();
    $("#cRun").addEventListener("click", runChecks);
    $("#sCrowd").addEventListener("click", () => runStress("crowd"));
    $("#sAttack").addEventListener("click", () => runStress("attacker"));
    $("#sWhale").addEventListener("click", () => runStress("whale"));
    const whaleLabel = () => { $("#sWhale").textContent = stressCurve === 3 ? tr("Run a whale to $1B") : tr("Run a whale to the end of the curve"); };
    $("#sCurve").addEventListener("click", (ev) => {
      const b = ev.target.closest("button"); if (!b) return;
      stressCurve = Number(b.dataset.c);
      [...$("#sCurve").children].forEach((c) => { c.classList.toggle("on", c === b); c.setAttribute("aria-checked", c === b ? "true" : "false"); });
      whaleLabel();
      if ($("#stress").dataset.done) runStress($("#stress").dataset.done);
    });
    whaleLabel();
    // the checks start when they scroll into view, so a visitor sees them answer
    const box = $("#proof");
    if ("IntersectionObserver" in window) {
      const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); runChecks(); } }, { rootMargin: "0px 0px -20% 0px" });
      io.observe(box);
    } else runChecks();
  }
  /* The welcome window. Every visitor sees it each time the home page loads, shortly after it appears; "How to help test" opens it
     again. Whether it has been seen is kept in this browser only, and the page works the same if that fails. */
  /* any button that carries an address copies it */
  document.addEventListener("click", async (e) => {
    const b = e.target.closest && e.target.closest("[data-copy]"); if (!b) return;
    try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = tr("Copied"); } catch (_) { b.textContent = tr("Select the address to copy it"); }
    setTimeout(() => { b.textContent = tr("Copy address"); }, 2500);
  });
  function welcome() {
    const box = $("#welcome"), again = $("#wOpen");
    if (!box || typeof box.showModal !== "function") { if (again) again.hidden = true; return; }
    const KEY = "jisr.welcomed.v4"; // renamed when the window gains news, so every visitor sees it once more
    const seen = () => { try { return localStorage.getItem(KEY) === "1"; } catch (_) { return false; } };
    const open = () => { if (box.open) return; box.showModal(); box.scrollTop = 0; const f = $("#wCheckCa"); if (f) f.focus({ preventScroll: true }); box.scrollTop = 0; };
    box.addEventListener("close", () => { try { localStorage.setItem(KEY, "1"); } catch (_) {} });
    box.addEventListener("close", () => { const v = $("#wVid"); if (v) v.pause(); }); // the video stops with the window
    // a click on the dimmed page around the window closes it
    box.addEventListener("click", (e) => { const r = box.getBoundingClientRect(); if (e.target === box && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)) box.close(); });
    if (again) again.addEventListener("click", open);
    const toRoad = $("#wRoad");
    if (toRoad) toRoad.addEventListener("click", () => box.close());
    const toAir = $("#wAir");
    if (toAir) toAir.addEventListener("click", () => box.close());
    const toContact = $("#wContact");
    if (toContact) toContact.addEventListener("click", () => box.close());
    // shown on every visit and every reload of the home page (the owner's choice); a link to a section skips it
    if (!/^#(board|launch|how|coin-)/.test(location.hash)) setTimeout(open, 700);
    // the launch offer: how many of the first 100 discounted unlimited passes are left, read from the order service
    const left = $("#wOfferLeft"), offer = $("#wOffer");
    if (left) fetch("/poef-api/v1/orders/promo").then((r) => (r.ok ? r.json() : null)).then((p) => {
      if (!p) return; if (!p.active) { if (offer) offer.hidden = true; return; }
      left.textContent = p.left + " of " + p.cap + " discounted passes left";
    }).catch(() => {});
    // the certificate's launch offer: once its 100 are used, the card shows the list price
    const cPrice = $("#wCertPrice"), cLeft = $("#wCertLeft");
    if (cPrice) fetch("/poef-api/v1/cert").then((r) => (r.ok ? r.json() : null)).then((d) => {
      const o = d && d.launch_offer; if (!o || o.active) return;
      const s = cPrice.querySelector("s"), b = cPrice.querySelector("strong"); if (s) s.remove(); if (b) b.textContent = "$" + o.list_usd; if (cLeft) cLeft.hidden = true;
    }).catch(() => {});
  }
  /* ---------- live figures ----------
     The road to mainnet (tester feedback, the market cap of the project's coin) and the scoreboard at the
     foot of the page (coins launched, visits, and the same two marks) are read from public services and from
     the networks, then read again every half minute while the page is open and in view. A figure counts up
     to its value when it first comes on screen and moves to the new value when it changes. If a source does
     not answer, its figure says so and the last good value stays. */
  const LIVE = { at: 0, busy: false, ok: false, fbAt: 0, visitsAt: 0, coins: null, visits: null, today: null, fb: null, cap: null };
  const EVERY = 30000, calm = !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
  const whole = (n) => Math.round(n).toLocaleString("en-US");
  const money = (n) => (n >= 1e6 ? "$" + (n / 1e6).toFixed(2) + "M" : n >= 1e5 ? "$" + (n / 1e3).toFixed(1) + "K" : "$" + whole(n));
  const inView = new WeakSet();
  const eye = typeof IntersectionObserver === "function" ? new IntersectionObserver((seen) => {
    seen.forEach((e) => {
      if (!e.isIntersecting || inView.has(e.target)) return;
      inView.add(e.target); eye.unobserve(e.target);
      if (e.target.id === "nTiles") { e.target.classList.add("is-in"); return; }
      if (e.target._to != null) run(e.target, 0, e.target._to);
    });
  }, { threshold: 0.25 }) : null;
  function run(el, from, to) {
    cancelAnimationFrame(el._raf);
    if (calm || from === to) { el._now = to; el.textContent = el._fmt(to); return; }
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / 900), v = k === 1 ? to : from + (to - from) * (1 - Math.pow(1 - k, 3));
      el._now = v; el.textContent = el._fmt(v);
      if (k < 1) el._raf = requestAnimationFrame(step);
    };
    el._raf = requestAnimationFrame(step);
  }
  /* Show a number in an element. `fmt` turns the number into the words on the page. */
  function figure(id, to, fmt) {
    const el = $(id);
    if (!el) return;
    const first = el._to == null, was = first ? 0 : el._to;
    el._to = to; el._fmt = fmt; el.classList.remove("is-words");
    if (first && eye && !inView.has(el)) { el._now = to; el.textContent = fmt(to); eye.observe(el); return; }
    if (!first && was === to) return;
    const tile = el.closest(".tile");
    if (!first && tile) {
      tile.classList.remove("went-up", "went-down"); void tile.offsetWidth;
      tile.classList.add(to > was ? "went-up" : "went-down");
    }
    run(el, first ? 0 : (el._now != null ? el._now : was), to);
  }
  /* A figure that could not be read: say so, unless a good value is already showing. */
  function missing(id, words) { const el = $(id); if (el && el._to == null) { el.textContent = words; el.classList.add("is-words"); } }
  const fill = (id, part) => { const el = $(id); if (el) el.style.width = Math.max(part > 0 ? 1.5 : 0, Math.min(100, part * 100)).toFixed(1) + "%"; };
  const say = (id, words) => { const el = $(id); if (el && el.textContent !== words) el.textContent = words; };
  const within = (ms, work) => Promise.race([work, new Promise((_, no) => setTimeout(() => no(new Error("too slow")), ms))]);
  async function getJson(url, opts) {
    const stop = typeof AbortController === "function" ? new AbortController() : null, timer = setTimeout(() => { if (stop) stop.abort(); }, 10000);
    try {
      const r = await fetch(url, Object.assign({}, opts, stop ? { signal: stop.signal } : {}));
      if (!r.ok) throw new Error("no answer");
      return await r.json();
    } finally { clearTimeout(timer); }
  }

  /* Coins launched on Base (real money) and on the test networks, read from each launchpad's own count. */
  async function readCoins() {
    if (!$("#rCoins")) return false;
    let total = 0, known = false, sol = null, eth = null, onBase = null;
    if (base.factory && base.rpcUrl) {
      const seen = {}, facs = [base.factory].concat(base.extraFactories || []).filter((f) => /^0x[0-9a-fA-F]{40}$/.test(f || "") && !seen[f.toLowerCase()] && (seen[f.toLowerCase()] = true));
      for (const f of facs) {
        try {
          const n = parseInt(await within(12000, ethCall("eth_call", [{ to: f, data: "0x678fd289" }, "latest"], base.rpcUrl)), 16); // coinCount()
          if (Number.isFinite(n)) { onBase = (onBase || 0) + n; known = true; }
        } catch (_) { /* this factory is left out of the count */ }
      }
      if (onBase != null) total += onBase;
    }
    // every program and every factory the site lists is counted: the plan 2 and plan 3 tests, and earlier factories
    if (SOL.programId) {
      const conn = new web3.Connection(SOL.rpcUrl, { commitment: "confirmed", disableRetryOnRateLimit: true });
      const ids = (SOL.programs && SOL.programs.length ? SOL.programs.map((p) => p.programId) : [SOL.programId]);
      for (const id of ids) {
        try {
          const cfg = await within(12000, J.getConfig(conn, new web3.PublicKey(id)));
          sol = (sol || 0) + (cfg ? Number(cfg.coinCount) : 0); known = true;
        } catch (_) { /* this program is left out of the count */ }
      }
      if (sol != null) total += sol;
    }
    if (evm.factory && evm.rpcUrl) {
      const seen = {}, facs = [evm.factory].concat(evm.extraFactories || []).filter((f) => /^0x[0-9a-fA-F]{40}$/.test(f || "") && !seen[f.toLowerCase()] && (seen[f.toLowerCase()] = true));
      for (const f of facs) {
        try {
          const n = parseInt(await within(12000, ethCall("eth_call", [{ to: f, data: "0x678fd289" }, "latest"])), 16); // coinCount()
          if (Number.isFinite(n)) { eth = (eth || 0) + n; known = true; }
        } catch (_) { /* this factory is left out of the count */ }
      }
      if (eth != null) total += eth;
    }
    if (!known) { missing("#rCoins", tr("not available now")); return false; }
    LIVE.coins = total;
    figure("#rCoins", total, whole);
    const parts = [];
    if (onBase != null) parts.push(tr("{n} on {net}", { n: onBase, net: "Base" }));
    if (sol != null) parts.push(tr("{n} on {net}", { n: sol, net: String(SOL.name || "Solana").split(" \u00b7 ")[0] }));
    if (eth != null) parts.push(tr("{n} on {net}", { n: eth, net: evm.name || "Ethereum Sepolia" }));
    say("#rCoinsBy", parts.join(", ") + ".");
    const solBar = $("#nSolBar"), ethBar = $("#nEvmBar");
    if (solBar && ethBar) { solBar.style.flexGrow = String(sol || 0); ethBar.style.flexGrow = String(eth || 0); solBar.hidden = !sol; ethBar.hidden = !eth; }
    return true;
  }
  /* Visits: the running total and today's count, from the counter in visits.js. The first reading is the
     one that counted this visit; later readings only look. */
  async function readVisits() {
    if (!$("#rVisits")) return false;
    LIVE.visitsAt = Date.now();
    let total = null, today = null;
    try {
      if (!readVisits.began) {
        readVisits.began = true;
        total = await (window.JISR_VISITS || Promise.resolve(null));
        today = await (window.JISR_VISITS_TODAY || Promise.resolve(null));
      } else if (window.JISR_VISITS_READ) {
        const got = await window.JISR_VISITS_READ(); total = got.total; today = got.today;
      }
    } catch (_) { /* shown as not available below */ }
    // today's count is shown once it has something to say; on its first day it starts from nothing
    if (today != null) { LIVE.today = today; figure("#nToday", today, whole); }
    const line = $("#tVisits .t-today");
    if (line) line.hidden = !(LIVE.today > 0);
    if (total == null) { missing("#rVisits", tr("not available now")); return false; }
    LIVE.visits = total;
    figure("#rVisits", total, whole);
    return true;
  }
  /* Tester feedback: the reports on the public tracker plus the ones counted by hand from messages. The
     tracker allows sixty questions an hour from one address, so it is asked at most once a minute. */
  async function readFeedback() {
    const L = window.JISR_LAUNCH;
    if (!L) return false;
    LIVE.fbAt = Date.now();
    const hand = Number(L.feedbackOnX) || 0, goal = L.feedbackGoal;
    const show = (n) => {
      LIVE.fb = n;
      figure("#rFb", n, (v) => tr("{n} of {goal}", { n: whole(v), goal })); figure("#nFb", n, whole);
      fill("#rFbBar", n / goal); fill("#nFbBar", n / goal);
      const left = Math.max(0, goal - n);
      say("#nFbNote", left ? (left === 1 ? tr("{n} more piece opens the launchpad.", { n: 1 }) : tr("{n} more pieces open the launchpad.", { n: whole(left) })) : tr("The mark is reached."));
    };
    try {
      const list = await getJson("https://api.github.com/repos/" + L.repo + "/issues?state=all&per_page=100", { headers: { accept: "application/vnd.github+json" } });
      show(list.filter((i) => !i.pull_request).length + hand);
      return true;
    } catch (_) {
      if (LIVE.fb == null && hand) show(hand);
      missing("#rFb", tr("not available now")); missing("#nFb", tr("not available now"));
      return false;
    }
  }
  /* The project's coin: market cap, price, volume and trades, from DEX Screener. */
  async function readCap() {
    const L = window.JISR_LAUNCH;
    if (!L) return false;
    try {
      let pairs = [];
      try { pairs = await getJson("https://api.dexscreener.com/tokens/v1/solana/" + L.coin); } catch (_) { pairs = []; }
      let best = (Array.isArray(pairs) ? pairs : []).slice().sort((a, b) => (Number(b.marketCap) || 0) - (Number(a.marketCap) || 0))[0];
      if (!best || !(Number(best.marketCap) > 0)) {
        // DEX Screener drops a quiet pump.fun coin from its list; GeckoTerminal still reads it from the chain
        const g = await getJson("https://api.geckoterminal.com/api/v2/networks/solana/tokens/" + L.coin, { headers: { accept: "application/json" } });
        const a = (g && g.data && g.data.attributes) || {};
        best = { marketCap: Number(a.market_cap_usd) || Number(a.fdv_usd) || 0, priceUsd: a.price_usd, volume: { h24: a.volume_usd ? a.volume_usd.h24 : null } };
      }
      const cap = best ? Number(best.marketCap) || 0 : 0;
      if (!(cap > 0)) throw new Error("no figure");
      LIVE.cap = cap;
      figure("#rMc", cap, (v) => "$" + whole(v)); figure("#nCap", cap, money);
      figure("#pCap", cap, (v) => "$" + whole(v)); figure("#wCap", cap, (v) => "$" + whole(v)); fill("#pCapBar", cap / L.capGoal);
      fill("#rCapBar", cap / L.capGoal); fill("#nCapBar", cap / L.capGoal);
      const part = cap / L.capGoal * 100, day = best.priceChange && Number(best.priceChange.h24);
      const by = { n: Math.abs(day).toLocaleString("en-US", { maximumFractionDigits: 1 }) };
      const moved = Number.isFinite(day) && day !== 0 ? (day > 0 ? tr("Up {n}% in a day.", by) : tr("Down {n}% in a day.", by)) + " " : "";
      say("#nCapNote", moved + (part >= 100 ? tr("The mark is reached.") : part < 0.1 ? tr("Under 0.1% of the way to $1M.") : tr("{n}% of the way to $1M.", { n: part.toFixed(part < 10 ? 1 : 0) })));
      const usd = (n) => "$" + Number(n).toLocaleString("en-US", { maximumFractionDigits: n >= 100 ? 0 : 2 }), tx = best.txns && best.txns.h24;
      if ($("#lpPrice")) {
        say("#lpPrice", "$" + Number(best.priceUsd).toLocaleString("en-US", { maximumSignificantDigits: 4 }));
        say("#lpCap", usd(cap));
        say("#lpVol", best.volume && best.volume.h24 != null ? usd(best.volume.h24) : tr("not available"));
        say("#lpTx", tx ? tr("{buys} buys, {sells} sells", { buys: tx.buys, sells: tx.sells }) : tr("not available"));
        if (best.url && /^https:\/\/dexscreener\.com\//.test(best.url)) $("#rDex").href = best.url;
      }
      return true;
    } catch (_) {
      missing("#rMc", tr("see it on pump.fun")); missing("#nCap", tr("not available now"));
      missing("#pCap", tr("see it on pump.fun")); missing("#wCap", tr("see it on pump.fun"));
      if (LIVE.cap == null) ["#lpPrice", "#lpCap", "#lpVol", "#lpTx"].forEach((id) => { if ($(id)) $(id).textContent = tr("see it on pump.fun"); });
      return false;
    }
  }
  /* Read everything that is due. `asked` is true when the visitor pressed Refresh. */
  async function refresh(asked) {
    if (LIVE.busy) return;
    LIVE.busy = true; status();
    const now = Date.now(), jobs = [readCoins(), readCap()];
    if (now - LIVE.fbAt > (asked ? 60000 : 300000)) jobs.push(readFeedback());
    if (now - LIVE.visitsAt > (asked ? 10000 : 55000)) jobs.push(readVisits());
    const got = await Promise.all(jobs.map((j) => j.catch(() => false)));
    LIVE.ok = got.some(Boolean) || (LIVE.ok && !got.length);
    LIVE.at = Date.now(); LIVE.busy = false; status();
  }
  /* The line above the scoreboard: whether the figures are live and how old they are. */
  function status() {
    const box = $("#nLive");
    if (!box) return;
    const age = Math.max(0, Math.round((Date.now() - LIVE.at) / 1000));
    box.dataset.state = LIVE.busy ? "busy" : LIVE.ok ? "ok" : "off";
    $("#nRefresh").disabled = LIVE.busy;
    say("#nAgo", LIVE.busy ? (LIVE.at ? tr("Reading again…") : tr("Reading the networks…"))
      : !LIVE.ok ? tr("The figures could not be read. Trying again shortly.")
      : age < 2 ? tr("Live. Read just now.") : tr("Live. Read {n} s ago.", { n: age }));
  }
  function road() {
    const L = window.JISR_LAUNCH;
    if (!L) return;
    ["#rCopy", "#pCopy"].forEach((id) => {
      const copy = $(id);
      if (copy) copy.addEventListener("click", async () => {
        try { await navigator.clipboard.writeText(L.coin); copy.textContent = tr("Copied"); } catch (_) { copy.textContent = tr("Select the address to copy it"); }
        setTimeout(() => { copy.textContent = tr("Copy address"); }, 2500);
      });
    });
    const tiles = $("#nTiles");
    if (tiles) { if (eye) eye.observe(tiles); else tiles.classList.add("is-in"); }
    // the total this browser saw last time is shown at once, until the counter answers
    if (window.JISR_VISITS_LAST && $("#rVisits")) $("#rVisits").textContent = whole(window.JISR_VISITS_LAST);
    const again = $("#nRefresh");
    if (again) again.addEventListener("click", () => refresh(true));
    refresh(false);
    setInterval(() => {
      if (document.visibilityState === "hidden") return;
      if (!LIVE.busy && LIVE.at && Date.now() - LIVE.at >= EVERY) refresh(false); else status();
    }, 1000);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && LIVE.at && Date.now() - LIVE.at >= EVERY) refresh(false); });
  }
  /* The vote: the core design and two open questions, three answers and an optional remark, sent to the project's inbox
     the same way the contact form is. One vote is kept per browser. The answers are sent in English whatever
     language the page is in, so they can be counted together. */
  function vote() {
    const form = $("#vForm"), L = window.JISR_LAUNCH || {};
    if (!form) return;
    const note = $("#vNote"), send = $("#vSend"), to = L.contactEmail || "", names = ["vCore", "vBrakeSplit", "vShare"];
    const say = (text, cls) => { note.textContent = text; note.className = "c-note" + (cls ? " " + cls : ""); };
    const picked = (name) => { const on = form.querySelector('input[name="' + name + '"]:checked'); return on ? on.value : ""; };
    let done = false, busy = false;
    try { done = localStorage.getItem("jisr.voted4") === "1"; } catch (_) {}
    const close = () => { send.disabled = true; form.querySelectorAll("input").forEach((i) => { i.disabled = true; }); };
    if (done) { close(); say(tr("Your vote from this browser is already in. Thank you."), "good"); return; }
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (busy || done) return;
      const got = names.map(picked);
      if (got.some((v) => !v)) { say(tr("Choose an answer for each proposal."), "bad"); return; }
      busy = true; send.disabled = true; say(tr("Sending…"));
      const why = $("#vWhy").value.trim();
      const fallback = () => { say(tr("We could not send it from here. Please email it to {to}.", { to }), "bad"); send.disabled = false; };
      try {
        const body = { _subject: "Landing Pad vote", _template: "table", _captcha: "false", topic: "Vote on proposed rules",
          core_design: got[0], brake_share_to_protected: got[1], floor_share: got[2], message: why || "(no remark)", page: location.href };
        const r = await fetch("https://formsubmit.co/ajax/" + encodeURIComponent(L.contactKey || to), { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(body) });
        const j = await r.json().catch(() => ({}));
        if (r.ok && String(j.success) === "true") {
          done = true; try { localStorage.setItem("jisr.voted4", "1"); } catch (_) {}
          close(); say(tr("Your vote is in. Thank you."), "good");
        } else fallback();
      } catch (_) { fallback(); }
      busy = false;
    });
  }
  /* Contact: Send message posts the message to FormSubmit, which emails it to the project's inbox. The visitor
     stays on this page. If sending fails for any reason they are given the address to write to, so a message
     is never lost silently. */
  function contact() {
    const msg = $("#cMsg"), L = window.JISR_LAUNCH || {};
    if (!msg) return;
    const topic = $("#cTopic"), email = $("#cEmail"), note = $("#cNote"), send = $("#cSend"), to = L.contactEmail || "";
    const say = (text, cls) => { note.textContent = text; note.className = "c-note" + (cls ? " " + cls : ""); };
    // "You may show this message on the site": the name to show with it is asked for only then
    const show = $("#cShow"), name = $("#cName"), nameL = $("#cNameL");
    if (show && name && nameL) show.addEventListener("change", () => { name.hidden = nameL.hidden = !show.checked; });
    let busy = false;
    function update() {
      const text = msg.value.trim();
      send.disabled = busy || text.length < 10;
      if (busy || note.dataset.kept === "1") return;
      say(text.length >= 10 ? tr("Ready to send.") : text ? tr("Add a few more words so we can understand it.") : tr("Write your message, then press Send message."));
    }
    [msg, email].forEach((e) => e.addEventListener("input", () => { note.dataset.kept = ""; update(); }));
    topic.addEventListener("change", update);
    $("#cForm").addEventListener("submit", async (e) => {
      e.preventDefault();
      const text = msg.value.trim(), from = email.value.trim();
      if (busy || text.length < 10) return;
      if ($("#cTrap").value) return;                                   // filled in only by a robot
      if (from && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(from)) { say(tr("That email address does not look right. Fix it, or leave it empty."), "bad"); note.dataset.kept = "1"; return; }
      busy = true; update(); say(tr("Sending…"));
      const fallback = () => { say(tr("We could not send it from here. Please email it to {to}.", { to }), "bad"); note.dataset.kept = "1"; };
      try {
        const body = { _subject: "Landing Pad contact: " + topic.value, _template: "table", _captcha: "false", topic: topic.value, message: text, page: location.href };
        if (from) { body.email = from; body._replyto = from; }
        // the sender's own choice, written into the email: without "yes" the message is never shown on the site
        const may = !!(show && show.checked);
        body.show_on_site = may ? "yes" : "no";
        if (may && name && name.value.trim()) body.name_to_show = name.value.trim().slice(0, 40);
        const r = await fetch("https://formsubmit.co/ajax/" + encodeURIComponent(L.contactKey || to), { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(body) });
        const j = await r.json().catch(() => ({}));
        if (r.ok && String(j.success) === "true") { msg.value = ""; if (show) { show.checked = false; name.value = ""; name.hidden = nameL.hidden = true; } say(from ? tr("Sent. Thank you, we will reply to {to}.", { to: from }) : tr("Sent. Thank you."), "good"); note.dataset.kept = "1"; }
        else fallback();
      } catch (_) { fallback(); }
      busy = false; update();
    });
    update();
  }
  /* What testers told us: the messages in feedback.js, newest first. Each was allowed by its sender and read by
     the owner before it was put there. The words are set as text, never as markup. */
  function voices() {
    const box = $("#fbList"), list = (window.JISR_FEEDBACK || []).filter((f) => f && typeof f.text === "string" && f.text.trim());
    if (!box || !list.length) return;
    const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const lang = document.documentElement.lang || "en";
    const day = (d) => { const t = new Date(String(d) + "T00:00:00Z"); try { return isNaN(t) ? "" : t.toLocaleDateString(lang, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }); } catch (_) { return String(d); } };
    const TOPIC = { "Bug or problem": tr("Bug or problem"), "Question": tr("Question"), "Idea or feedback": tr("Idea or feedback"), "Partnership": tr("Partnership") };
    const STATE = { Fixed: tr("Fixed"), Planned: tr("Planned"), Answered: tr("Answered") };
    const comma = document.documentElement.dir === "rtl" ? "، " : ", ";
    box.textContent = "";
    list.slice().sort((a, b) => String(b.date).localeCompare(String(a.date))).forEach((f) => {
      const fig = el("figure", "fb");
      // the words stay as written, in their own direction whatever the page's language
      const words = fig.appendChild(el("blockquote", "", f.text.trim()));
      words.setAttribute("translate", "no"); words.setAttribute("dir", "auto");
      const about = [TOPIC[f.topic] || "", day(f.date), f.name ? tr("from {name}", { name: String(f.name).slice(0, 40) }) : "", f.translated ? tr("translated") : ""].filter(Boolean);
      fig.appendChild(el("figcaption", "", about.join(comma)));
      if (f.reply || STATE[f.status]) {
        const r = el("div", "fb-reply"), head = el("b", "", tr("Our reply"));
        if (STATE[f.status]) { head.appendChild(document.createTextNode(comma)); head.appendChild(el("span", "fb-state", STATE[f.status])); }
        r.appendChild(head);
        if (f.reply) r.appendChild(el("span", "", String(f.reply))).setAttribute("dir", "auto");
        fig.appendChild(r);
      }
      box.appendChild(fig);
    });
  }
  /* Tester airdrop entry: a full form (test coin, testing wallet, what was done, structured feedback, payout wallet)
     sent to the project's inbox the same way as the contact form. Nothing is paid from here: every entry is
     checked on the test network and read by a person before LPAD is sent. */
  function airdrop() {
    const form = $("#adForm"), L = window.JISR_LAUNCH || {};
    if (!form) return;
    const to = L.contactEmail || "", note = $("#adNote"), send = $("#adSend");
    const coin = $("#adCoin"), tester = $("#adTester"), bad = $("#adBad"), good = $("#adGood"), idea = $("#adIdea");
    const score = $("#adScore"), pay = $("#adPay"), handle = $("#adX"), email = $("#adEmail"), agree = $("#adAgree"), count = $("#adBadCount");
    const MIN = 60;
    const net = () => { const r = form.querySelector('input[name="adNet"]:checked'); return r ? r.value : ""; };
    const sol = (a) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a), evm = (a) => /^0x[0-9a-fA-F]{40}$/.test(a);
    const onNet = (a) => (net() === "Ethereum Sepolia" ? evm(a) : sol(a));
    const did = () => [...form.querySelectorAll(".ad-did input:checked")].map((i) => i.value);
    const say = (text, cls) => { note.textContent = text; note.className = "c-note" + (cls ? " " + cls : ""); };
    let busy = false, sent = false;
    try { sent = localStorage.getItem("jisr.airdrop") === "1"; } catch (_) {}
    function problem() {
      const c = coin.value.trim(), t = tester.value.trim(), p = pay.value.trim(), b = bad.value.trim(), e = email.value.trim();
      if (!onNet(c)) return tr("Add the address of your test coin on {net}.", { net: net() });
      if (!onNet(t)) return tr("Add the wallet you tested with on {net}.", { net: net() });
      if (!did().length) return tr("Tick what you did in your test.");
      if (b.length < MIN) return tr("Tell us a little more about what confused you or broke ({n} more characters).", { n: MIN - b.length });
      if (!score.value) return tr("Choose how likely you are to use Landing Pad, from 0 to 10.");
      if (!sol(p)) return tr("Add the Solana wallet address that should receive your LPAD.");
      if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return tr("That email address does not look right. Fix it, or leave it empty.");
      if (!agree.checked) return tr("Tick the box to confirm this is your only entry.");
      return "";
    }
    function update() {
      const left = Math.max(0, MIN - bad.value.trim().length);
      count.textContent = left ? tr("{n} more characters", { n: left }) : "";
      tester.placeholder = coin.placeholder = net() === "Ethereum Sepolia" ? "0x…" : "";
      if (sent) { send.disabled = true; return; }
      const why = problem();
      send.disabled = busy || !!why;
      if (!busy && note.dataset.kept !== "1") say(why || tr("Ready to send."), why ? "" : "good");
    }
    form.addEventListener("input", () => { note.dataset.kept = ""; update(); });
    form.addEventListener("change", () => { note.dataset.kept = ""; update(); });
    $("#adConnect").addEventListener("click", async () => {
      try {
        if (net() === "Ethereum Sepolia") {
          if (!window.ethereum) { say(tr("No Ethereum wallet found in this browser. Paste the address instead."), "bad"); note.dataset.kept = "1"; return; }
          const a = await window.ethereum.request({ method: "eth_requestAccounts" });
          if (a && a[0]) tester.value = a[0];
        } else {
          const w = (window.phantom && window.phantom.solana) || window.solana;
          if (!w) { say(tr("No Solana wallet found in this browser. Paste the address instead."), "bad"); note.dataset.kept = "1"; return; }
          const r = await w.connect();
          if (r && r.publicKey) tester.value = r.publicKey.toString();
        }
        note.dataset.kept = ""; update();
      } catch (_) { say(tr("The wallet did not share its address. Paste it instead."), "bad"); note.dataset.kept = "1"; }
    });
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (busy || sent || problem()) return;
      if ($("#adTrap").value) return;
      busy = true; update(); say(tr("Sending…"));
      const fallback = () => { say(tr("We could not send it from here. Please email it to {to}.", { to }), "bad"); note.dataset.kept = "1"; };
      try {
        const body = { _subject: "Landing Pad airdrop entry", _template: "table", _captcha: "false", topic: "Airdrop entry",
          network: net(), test_coin: coin.value.trim(), test_wallet: tester.value.trim(), did: did().join(", "),
          confused_or_broke: bad.value.trim(), worked_well: good.value.trim() || "(none)", one_change: idea.value.trim() || "(none)",
          likely_0_10: score.value, payout_wallet_solana: pay.value.trim(), handle: handle.value.trim() || "(none)", page: location.href };
        const from = email.value.trim();
        if (from) { body.email = from; body._replyto = from; }
        const r = await fetch("https://formsubmit.co/ajax/" + encodeURIComponent(L.contactKey || to), { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify(body) });
        const j = await r.json().catch(() => ({}));
        if (r.ok && String(j.success) === "true") {
          sent = true; try { localStorage.setItem("jisr.airdrop", "1"); } catch (_) {}
          say(tr("Your entry is in. We check it on the test network and reply within a week. Thank you for testing."), "good"); note.dataset.kept = "1";
        } else fallback();
      } catch (_) { fallback(); }
      busy = false; update();
    });
    if (sent) { say(tr("Your entry from this browser is already in. Thank you for testing."), "good"); note.dataset.kept = "1"; }
    update();
  }
  window.JISR_HOME = { stateAt, applyBuy, liability, state: S, render, runChecks, simulate, runStress, road, refresh, live: LIVE };
  start();
  welcome();
  road();
  vote();
  voices();
  contact();
  airdrop();
})();
