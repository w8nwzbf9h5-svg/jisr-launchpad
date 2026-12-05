/* PoEF simulation, page side. This file collects the orders, sends them to the PoEF simulation service and
   draws the answers. The settlement, the check and the comparison market all run on the service, not here.
   Test data only: no wallet, no money, nothing is stored. */
(function () {
  "use strict";
  var API = "https://landingpad.fun/poef-api/v1/";
  var CAP = { orders: 40, lots: 1000000, ticks: 200, fee: 500, owner: 24, bot: 16 };
  var INK = "#e4edf7", GREEN = "#55d6ab", GOLD = "#d4b570", DIM = "#9fb2c8", RISK = "#cf6666", LINE = "#22364f";
  var root = document.getElementById("sim");
  if (!root || !window.fetch) return;
  var $ = function (id) { return document.getElementById(id); };
  var fmt = function (x) { return Number(x).toLocaleString("en-US", { maximumFractionDigits: 2 }); };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var calm = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var rows = [], nextN = 1, arrival = [], tamper = null, ticket = 0, timer = null, last = null, sent = null;
  var stage = { step: 5, shown: 0, timers: [], playing: false };

  // ---------- orders ----------
  function row(owner, side, lots, limit) { var r = { n: nextN++, owner: owner, side: side, lots: lots, limit: limit }; arrival.push(r.n); return r; }
  var PRESETS = {
    worked: function () { return [row("Cal", "sell", 30, 9), row("Dee", "sell", 30, 10), row("Eli", "sell", 40, 11), row("Ana", "buy", 60, 10), row("Ben", "buy", 40, 11)]; },
    crowded: function () { return [row("Issuer", "sell", 1000, 5), row("Big buyer", "buy", 2400, 6), row("Mia", "buy", 400, 6), row("Noor", "buy", 400, 6), row("Omar", "buy", 400, 6), row("Pia", "buy", 200, 6), row("Sam", "buy", 200, 6)]; },
    frontrun: function () { return [row("Cal", "sell", 30, 9), row("Dee", "sell", 30, 10), row("Eli", "sell", 40, 12), row("Ana", "buy", 60, 12), row("Ben", "buy", 40, 12)]; },
    nosellers: function () { return [row("Ana", "buy", 50, 20), row("Ben", "buy", 70, 30)]; },
    random: function () { var out = []; for (var i = 0; i < 12; i++) out.push(row("Trader " + (i + 1), i < 5 ? "sell" : "buy", 10 + Math.floor(Math.random() * 90), 6 + Math.floor(Math.random() * 10))); return out; }
  };
  function load(name) { nextN = 1; arrival = []; rows = PRESETS[name](); fresh(); drawRows(); run(true, name === "frontrun"); mark(name); }
  function mark(name) { [].forEach.call(root.querySelectorAll("[data-preset]"), function (b) { b.setAttribute("aria-pressed", b.getAttribute("data-preset") === name ? "true" : "false"); }); }
  function fresh() { tamper = null; $("simShuf").hidden = true; $("simBot").hidden = true; mark(""); }
  var whole = function (v, lo, hi) { var x = Number(v); return v !== "" && Number.isInteger(x) && x >= lo && x <= hi; };
  function good(r) { return String(r.owner).trim().length > 0 && String(r.owner).length <= CAP.owner && whole(r.lots, 1, CAP.lots) && whole(r.limit, 1, CAP.ticks); }
  function setting(id, lo, hi, dflt) { var x = Math.round(Number($(id).value)); if (!isFinite(x)) x = dflt; return Math.min(hi, Math.max(lo, x)); }

  function drawRows() {
    var html = "";
    rows.forEach(function (r) {
      html += '<tr data-n="' + r.n + '"' + (good(r) ? "" : ' class="sim-bad"') + '><td class="sim-n">' + r.n + "</td>" +
        '<td><input data-k="owner" aria-label="Owner of order ' + r.n + '" maxlength="' + CAP.owner + '" value="' + esc(r.owner) + '"></td>' +
        '<td><select data-k="side" aria-label="Side of order ' + r.n + '"><option value="buy"' + (r.side === "buy" ? " selected" : "") + '>Buy</option><option value="sell"' + (r.side === "sell" ? " selected" : "") + ">Sell</option></select></td>" +
        '<td><input data-k="lots" type="number" inputmode="numeric" min="1" max="' + CAP.lots + '" step="1" aria-label="Lots in order ' + r.n + '" value="' + esc(r.lots) + '"></td>' +
        '<td><input data-k="limit" type="number" inputmode="numeric" min="1" max="' + CAP.ticks + '" step="1" aria-label="Limit price of order ' + r.n + '" value="' + esc(r.limit) + '"></td>' +
        '<td><button type="button" class="sim-x" data-k="del" aria-label="Remove order ' + r.n + '">&times;</button></td></tr>';
    });
    $("simRows").innerHTML = html || '<tr><td colspan="6" class="sim-dim">No orders yet. Add one, or pick a scenario above.</td></tr>';
    var full = rows.length >= CAP.orders; $("simAddBuy").disabled = full; $("simAddSell").disabled = full;
  }
  function payload() {
    var by = {}; rows.forEach(function (r) { by[r.n] = r; });
    var list = arrival.map(function (n) { return by[n]; }).filter(function (r) { return r && good(r); });
    var left = rows.length - list.length;
    $("simLeft").textContent = left ? (left === 1 ? "1 order is incomplete and was left out." : left + " orders are incomplete and were left out.") + " Lots: 1 to " + fmt(CAP.lots) + ". Limit price: 1 to " + CAP.ticks + "." : "";
    return { reference_tick: setting("simRef", 1, CAP.ticks, 10), fee_bps: setting("simFee", 0, CAP.fee, 0),
      orders: list.map(function (r) { return { n: r.n, owner: String(r.owner).trim(), side: r.side, lots: Number(r.lots), limit_tick: Number(r.limit) }; }) };
  }

  // ---------- service ----------
  function post(path, body) {
    return fetch(API + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j && j.detail ? "The service refused this batch: " + j.detail + "." : "The simulation service refused the request."); return j; }); });
  }
  function soon() { clearTimeout(timer); timer = setTimeout(function () { run(false); }, 450); }
  function run(animate, withBot) {
    clearTimeout(timer);
    var mine = ++ticket, body = payload(); body.tamper = tamper;
    $("simState").textContent = "Settling…"; root.setAttribute("aria-busy", "true");
    post("simulate", body).then(function (d) {
      if (mine !== ticket) return; root.removeAttribute("aria-busy"); $("simState").textContent = ""; $("simErr").hidden = true; $("simOut").hidden = false;
      last = d; sent = body; draw(d); if (animate && !calm) play(); else showStep(5);
      if (withBot) bot();
    }).catch(function (e) {
      if (mine !== ticket) return; root.removeAttribute("aria-busy"); $("simState").textContent = ""; stopPlay();
      $("simOut").hidden = true; $("simErr").hidden = false;
      $("simErrText").textContent = /refused/.test(e.message) ? e.message : "The simulation service did not answer, so nothing is shown. Check your connection and try again.";
    });
  }

  // charts are drawn at the size of their box, so the text stays readable on a phone
  function widthOf(id, max) { var w = $(id).clientWidth || max; return Math.max(300, Math.min(max, Math.round(w))); }
  // ---------- demand and supply chart ----------
  // Demand at a price is the lots buyers would take at that price or better; supply is what sellers would give.
  function curveFor(orders, ticks) {
    return ticks.map(function (t) { var dm = 0, sp = 0; orders.forEach(function (o) { if (o.side === "buy" && o.limit_tick >= t) dm += o.lots; if (o.side === "sell" && o.limit_tick <= t) sp += o.lots; }); return { tick: t, demand: dm, supply: sp }; });
  }
  function dsChart(d, count, withPrice) {
    var ticks = d.curve.map(function (p) { return p.tick; }), n = ticks.length; if (!n) return "";
    var c = curveFor(sent.orders.slice(0, count), ticks), max = 1; d.curve.forEach(function (p) { max = Math.max(max, p.demand, p.supply); });
    var W = widthOf("simChart", 640), H = Math.round(W < 480 ? W * 0.74 : W * 0.515), L = 52, R = 16, T = 22, B = 46, pw = W - L - R, ph = H - T - B, bw = pw / n;
    var x = function (i) { return L + i * bw; }, y = function (v) { return T + ph - (v / max) * ph; };
    var step = function (key) { var s = ""; c.forEach(function (p, i) { s += (i ? "L" : "M") + x(i).toFixed(1) + " " + y(p[key]).toFixed(1) + "H" + x(i + 1).toFixed(1); }); return s; };
    var g = "", labels = "", hits = "", every = Math.ceil(n / (W < 480 ? 6 : 10)), tick = withPrice ? d.settlement.tick : null;
    [0, 0.5, 1].forEach(function (f) { var v = Math.round(max * f), yy = y(v); g += '<path d="M' + L + " " + yy.toFixed(1) + "H" + (W - R) + '" stroke="' + LINE + '"/><text x="' + (L - 8) + '" y="' + (yy + 4).toFixed(1) + '" text-anchor="end">' + fmt(v) + "</text>"; });
    c.forEach(function (p, i) {
      if (i % every === 0 || p.tick === tick) labels += '<text x="' + (x(i) + bw / 2).toFixed(1) + '" y="' + (H - 26) + '" text-anchor="middle"' + (p.tick === tick ? ' fill="' + INK + '" font-weight="600"' : "") + ">" + p.tick + "</text>";
      hits += '<rect class="sim-hit" x="' + x(i).toFixed(1) + '" y="' + T + '" width="' + bw.toFixed(1) + '" height="' + ph + '" fill="transparent" tabindex="0" data-tip="' + esc("<b>Price " + p.tick + "</b><br>Demand " + fmt(p.demand) + " lots<br>Supply " + fmt(p.supply) + " lots") + '"/>';
    });
    var mark = "";
    if (tick !== null) c.forEach(function (p, i) { if (p.tick !== tick) return; var cx = x(i) + bw / 2, cy = y(d.settlement.volume), right = cx < W * 0.6;
      mark = '<g class="sim-pop"><rect x="' + x(i).toFixed(1) + '" y="' + cy.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + (T + ph - cy).toFixed(1) + '" fill="' + GOLD + '" opacity=".14"/><path d="M' + cx.toFixed(1) + " " + T + "V" + (T + ph) + '" stroke="' + GOLD + '" stroke-width="2" stroke-dasharray="6 5"/><circle cx="' + cx.toFixed(1) + '" cy="' + cy.toFixed(1) + '" r="6.5" fill="' + GOLD + '" stroke="#15263a" stroke-width="2"/>' +
        '<text x="' + (cx + (right ? 12 : -12)).toFixed(1) + '" y="' + Math.max(T + 12, cy - 12).toFixed(1) + '" text-anchor="' + (right ? "start" : "end") + '" fill="' + INK + '" stroke="#15263a" stroke-width="5" paint-order="stroke" font-size="14" font-weight="600" font-family="Inter, sans-serif">' + fmt(d.settlement.volume) + " lots at " + tick + "</text></g>"; });
    var aria = d.settlement.tick === null ? "Demand and supply by price. They never meet, so nothing trades." : "Demand and supply by price. The batch settles at price " + d.settlement.tick + ", where " + fmt(d.settlement.volume) + " lots trade.";
    return '<svg role="img" aria-label="' + esc(aria) + '" viewBox="0 0 ' + W + " " + H + '" style="width:100%;height:auto;display:block"><g fill="' + DIM + '" font-size="12" font-family="Inter, sans-serif">' + g + labels +
      '<text x="' + (L + pw / 2) + '" y="' + (H - 6) + '" text-anchor="middle">Price per lot</text><text x="14" y="' + (T + ph / 2) + '" text-anchor="middle" transform="rotate(-90 14 ' + (T + ph / 2) + ')">Lots</text></g>' +
      (count ? '<path d="' + step("demand") + '" fill="none" stroke="' + INK + '" stroke-width="2.5" stroke-linejoin="round"/><path d="' + step("supply") + '" fill="none" stroke="' + GREEN + '" stroke-width="2.5" stroke-linejoin="round"/>' : "") + mark + hits + "</svg>";
  }

  // ---------- the stage: one batch, step by step ----------
  var STEPS = ["Orders arrive", "The window closes", "One price is found", "Everyone is filled at that price", "The result is checked"];
  function caption(step, d) {
    var s = d.settlement, n = sent.orders.length, traded = s.tick !== null;
    if (step <= 1) return "Orders arrive during the batch window. Nothing trades yet, and no order is ahead of another: arriving first earns nothing.";
    if (step === 2) return "The window closes. The batch is now fixed: these " + n + (n === 1 ? " order" : " orders") + " and no others.";
    if (step === 3) return traded ? "One price is chosen for the whole batch: " + s.tick + ". It is the price where the most lots can change hands, " + fmt(s.volume) + " here. Demand at that price is " + fmt(s.demand) + " lots and supply is " + fmt(s.supply) + "." : "There is no price at which a buyer and a seller agree, so nothing trades and nobody is charged.";
    if (step === 4) return traded ? "Every filled order trades at " + s.tick + ". Orders with a better limit are served first. When there are not enough lots at the price, what is left is shared in proportion to order size. Unused escrow goes back to its owner." : "Every order gets its whole escrow back.";
    return d.check.valid ? "An independent check takes only the orders, works the result out again and compares. It matches, so this record is marked DEMO. On a live network, a settlement that failed this check would be refused." : "The independent check worked the result out again from the orders and it does not match. This settlement is refused.";
  }
  function chips(d, count) {
    var h = ""; sent.orders.forEach(function (o, i) { h += '<span class="sim-chip' + (i < count ? " on" : "") + (i === count - 1 && stage.step === 1 ? " new" : "") + '"><i style="background:' + (o.side === "buy" ? INK : GREEN) + '"></i>' + esc(o.owner) + " " + (o.side === "buy" ? "buys" : "sells") + " " + fmt(o.lots) + " at " + o.limit_tick + "</span>"; });
    return h || '<span class="sim-dim">No orders in this batch.</span>';
  }
  function bars(d) {
    var max = 1, s = d.settlement, h = ""; d.fills.forEach(function (f) { max = Math.max(max, f.wanted); });
    d.fills.slice().sort(function (a, b) { return a.side === b.side ? (a.side === "buy" ? b.limit_tick - a.limit_tick : a.limit_tick - b.limit_tick) : a.side === "buy" ? -1 : 1; }).forEach(function (f) {
      var w = Math.max(10, f.wanted / max * 100), part = f.wanted ? f.lots / f.wanted * 100 : 0, buy = f.side === "buy", why = "";
      if (s.tick === null) why = "no trade, escrow returned";
      else if (f.lots === 0) why = buy ? "limit " + f.limit_tick + " is below the price" : "limit " + f.limit_tick + " is above the price";
      else if (f.lots < f.wanted) why = "shared: not enough lots at this price";
      else why = buy ? "paid " + fmt(-f.net) : "received " + fmt(f.net);
      h += '<div class="sim-bar"><div class="sim-bar-n">' + esc(f.owner) + ' <span class="sim-dim">' + (buy ? "buy" : "sell") + " at " + f.limit_tick + '</span></div><div class="sim-bar-t" style="width:' + w.toFixed(1) + '%"><i data-w="' + part.toFixed(1) + '" style="background:' + (buy ? INK : GREEN) + '"></i></div><div class="sim-bar-v"><b>' + fmt(f.lots) + "</b> of " + fmt(f.wanted) + ' <span class="sim-dim">' + why + "</span></div></div>";
    });
    return h;
  }
  function showStep(step, count) {
    var d = last; if (!d) return; stage.step = step;
    var n = sent.orders.length, shown = step >= 2 ? n : (count === undefined ? n : count);
    $("simChips").innerHTML = chips(d, shown);
    $("simChart").innerHTML = dsChart(d, shown, step >= 3);
    $("simChart").className = step === 2 ? "sim-locked" : "";
    $("simCaption").textContent = caption(step, d);
    [].forEach.call($("simSteps").children, function (li, i) { li.className = i + 1 === step ? "on" : i + 1 < step ? "done" : ""; if (i + 1 === step) li.setAttribute("aria-current", "step"); else li.removeAttribute("aria-current"); });
    var s = d.settlement, traded = s.tick !== null;
    $("simPrice").innerHTML = step < 3 ? '<span class="sim-big" style="color:' + DIM + '">?</span><span class="sim-dim"> the price is not known until the window closes</span>' : traded ? '<span class="sim-big">' + s.tick + '</span><span class="sim-dim"> one price for every order' + (d.check.tampered === "raise_price" ? " (tampered)" : "") + "</span>" : '<span class="sim-big">No trade</span><span class="sim-dim"> every order gets its escrow back</span>';
    $("simStats").innerHTML = step < 3 ? "" : "<div><dt>Lots traded</dt><dd>" + fmt(s.volume) + "</dd></div><div><dt>Demand at this price</dt><dd>" + fmt(s.demand) + "</dd></div><div><dt>Supply at this price</dt><dd>" + fmt(s.supply) + "</dd></div><div><dt>Fees collected</dt><dd>" + fmt(s.fee_total) + "</dd></div>";
    var fb = $("simBars"); fb.style.opacity = step >= 4 ? 1 : 0.18;
    [].forEach.call(fb.querySelectorAll("i[data-w]"), function (i) { i.style.width = (step >= 4 ? i.getAttribute("data-w") : 0) + "%"; });
    var st = $("simStamp"); st.hidden = step < 5; st.className = "sim-stamp " + (d.check.valid ? "ok" : "no"); st.innerHTML = step < 5 ? "" : SHIELD + "<span>" + (d.check.valid ? "Replay check: PASS" : "Replay check: FAIL") + "</span>";
    $("simPlay").textContent = stage.playing ? "Pause" : step >= 5 ? "Play again" : "Play";
  }
  var SHIELD = '<svg aria-hidden="true" width="26" height="34" viewBox="0 0 150 200" fill="none" stroke="currentColor"><path stroke-width="9" d="M75 5 145 33V110C145 150 105 180 75 195 45 180 5 150 5 110V33Z"/><path class="sim-tick" stroke-width="12" stroke-linecap="round" stroke-linejoin="round" d="M45 100 68 124 108 76"/></svg>';
  function stopPlay() { stage.timers.forEach(clearTimeout); stage.timers = []; stage.playing = false; }
  function play(from) {
    stopPlay(); if (!last) return; stage.playing = true;
    var n = sent.orders.length, per = n > 14 ? 220 : n > 8 ? 380 : 620, t = 0, at = function (ms, fn) { stage.timers.push(setTimeout(fn, ms)); };
    var start = from && from > 1 ? from : 1;
    if (start === 1) { showStep(1, 0); for (var i = 1; i <= n; i++) (function (k) { at(t += per, function () { showStep(1, k); }); })(i); t += 900; }
    [2, 3, 4, 5].forEach(function (s) { if (s < start) return; at(t, function () { if (s === 5) stage.playing = false; showStep(s); }); t += s === 2 ? 1500 : s === 3 ? 2600 : 2600; });
  }

  // ---------- drawing everything else ----------
  function pill(v) { var col = v === "PASS" ? GREEN : v === "FAIL" ? RISK : DIM; return '<span style="color:' + col + ';font-weight:600">' + v + "</span>"; }
  function hash(h) { return '<span title="' + esc(h) + '">' + esc(h.slice(0, 16)) + "…" + esc(h.slice(-8)) + "</span>"; }
  function avg(money, lots) { return lots ? fmt(Math.round(money / lots * 100) / 100) : "–"; }

  function tradeChart(trades, d, names) {
    var s = d.settlement, lim = sent.orders.map(function (o) { return o.limit_tick; }), lo = Math.min.apply(null, lim) - 1, hi = Math.max.apply(null, lim) + 1, k = trades.length;
    var W = widthOf("simTrades", 560), H = Math.round(W < 480 ? W * 0.7 : 270), L = 44, R = 16, T = 20, B = 44, pw = W - L - R, ph = H - T - B;
    var y = function (p) { return T + ph - (p - lo) / Math.max(1, hi - lo) * ph; }, x = function (i) { return L + (k === 1 ? pw / 2 : pw * (0.06 + 0.88 * i / (k - 1))); };
    var g = "", every = Math.ceil((hi - lo + 1) / 7);
    for (var p = lo; p <= hi; p++) if ((p - lo) % every === 0) g += '<path d="M' + L + " " + y(p).toFixed(1) + "H" + (W - R) + '" stroke="' + LINE + '"/><text x="' + (L - 8) + '" y="' + (y(p) + 4).toFixed(1) + '" text-anchor="end">' + p + "</text>";
    var path = "", dots = "";
    trades.forEach(function (t, i) { var bot = t.buyer > 100000 || t.seller > 100000; path += (i ? "L" : "M") + x(i).toFixed(1) + " " + y(t.price).toFixed(1);
      dots += '<circle class="sim-hit" cx="' + x(i).toFixed(1) + '" cy="' + y(t.price).toFixed(1) + '" r="7" fill="' + (bot ? RISK : INK) + '" stroke="#15263a" stroke-width="2" tabindex="0" data-tip="' + esc("<b>Trade " + (i + 1) + " at " + t.price + "</b><br>" + esc(names(t.buyer)) + " buys " + fmt(t.lots) + " lots<br>from " + esc(names(t.seller))) + '"/>'; });
    var batch = s.tick === null ? "" : '<path d="M' + L + " " + y(s.tick).toFixed(1) + "H" + (W - R) + '" stroke="' + GOLD + '" stroke-width="2.5"/><text x="' + (W - R - 4) + '" y="' + (y(s.tick) - 8).toFixed(1) + '" text-anchor="end" fill="' + INK + '" font-size="13" font-weight="600">Batch: every lot at ' + s.tick + "</text>";
    var none = k ? "" : '<text x="' + (L + pw / 2) + '" y="' + (T + ph / 2) + '" text-anchor="middle" font-size="14">No trades in this arrival order</text>';
    return '<svg role="img" aria-label="' + esc("Price of each trade on the first-come book, in order. " + (k ? k + " trades, at prices from " + Math.min.apply(null, trades.map(function (t) { return t.price; })) + " to " + Math.max.apply(null, trades.map(function (t) { return t.price; })) + "." : "No trades.") + (s.tick === null ? "" : " The batch trades every lot at " + s.tick + ".")) + '" viewBox="0 0 ' + W + " " + H + '" style="width:100%;height:auto;display:block"><g fill="' + DIM + '" font-size="12" font-family="Inter, sans-serif">' + g + none +
      '<text x="' + (L + pw / 2) + '" y="' + (H - 8) + '" text-anchor="middle">Trades on the book, first to last</text><text x="12" y="' + (T + ph / 2) + '" text-anchor="middle" transform="rotate(-90 12 ' + (T + ph / 2) + ')">Price</text>' + batch + "</g>" +
      (k > 1 ? '<path d="' + path + '" fill="none" stroke="' + INK + '" stroke-width="2" opacity=".55"/>' : "") + dots + "</svg>";
  }

  function draw(d) {
    var s = d.settlement, t = d.check.tampered, by = {}; sent.orders.forEach(function (o) { by[o.n] = o; });
    var names = function (n) { return n > 100000 ? "the bot" : by[n] ? by[n].owner : "?"; };
    $("simBars").innerHTML = bars(d);
    // full table
    var f = ""; d.fills.forEach(function (o) { var money = o.net === 0 ? "0" : o.net < 0 ? "paid " + fmt(-o.net) : "received " + fmt(o.net);
      f += "<tr><td>" + esc(o.owner) + "</td><td>" + (o.side === "buy" ? "Buy" : "Sell") + '</td><td class="num">' + o.limit_tick + '</td><td class="num">' + fmt(o.wanted) + '</td><td class="num">' + fmt(o.lots) + '</td><td class="num">' + money + '</td><td class="num">' + fmt(o.fee) + '</td><td class="num">' + fmt(o.escrow_returned) + (o.side === "sell" ? " lots" : "") + "</td></tr>"; });
    $("simFills").innerHTML = f || '<tr><td colspan="8" class="sim-dim">No orders in this batch.</td></tr>';
    // first come, first served
    $("simOrder").innerHTML = sent.orders.map(function (o, i) { return '<span class="sim-chip on"><b>' + (i + 1) + "</b> " + esc(o.owner) + "</span>"; }).join('<span class="sim-dim" aria-hidden="true">→</span>');
    $("simTrades").innerHTML = tradeChart(d.fcfs.trades, d, names);
    var c = "", pos = {}, bookBuy = 0, batchBuy = 0, bookLots = 0, lowP = null, highP = null; sent.orders.forEach(function (o, i) { pos[o.n] = i + 1; });
    d.fcfs.trades.forEach(function (x) { lowP = lowP === null ? x.price : Math.min(lowP, x.price); highP = highP === null ? x.price : Math.max(highP, x.price); });
    d.fcfs.orders.slice().sort(function (a, b) { return pos[a.n] - pos[b.n]; }).forEach(function (o) {
      if (o.side === "buy") { bookBuy += o.money; batchBuy += o.batch_money; bookLots += o.lots; }
      var differs = o.lots !== o.batch_lots || (o.lots && s.tick !== null && o.money !== o.lots * s.tick);
      c += "<tr" + (differs ? ' class="sim-diff"' : "") + '><td class="num">' + pos[o.n] + "</td><td>" + esc(o.owner) + ' <span class="sim-dim">' + o.side + '</span></td><td class="num">' + fmt(o.lots) + '</td><td class="num">' + avg(o.money, o.lots) + '</td><td class="num">' + fmt(o.batch_lots) + '</td><td class="num">' + (o.batch_lots ? s.tick : "–") + "</td></tr>"; });
    $("simCompare").innerHTML = c || '<tr><td colspan="6" class="sim-dim">No orders in this batch.</td></tr>';
    var note = !d.fcfs.trades.length ? "Nothing trades on the book in this arrival order." : lowP === highP ? "On the book every trade happened at " + lowP + "." : "On the book, the same coins traded at prices from " + lowP + " to " + highP + ", depending on who was there first.";
    if (d.fcfs.trades.length && s.tick !== null) note += " There, " + fmt(bookLots) + " lots changed hands for " + fmt(bookBuy) + ". In the batch, " + fmt(s.volume) + " lots changed hands for " + fmt(batchBuy) + ", every one at " + s.tick + ".";
    if (s.tick !== null && bookLots > s.volume) note += " The book traded more lots here because it matched each pair at its own price. A batch uses one price for everyone, so an order on the wrong side of that price waits for the next batch.";
    if (s.tick !== null && bookLots < s.volume) note += " The batch traded more lots here: orders that missed each other on the book meet at the one price.";
    $("simCompareNote").textContent = note + (d.fcfs.trades.length ? " A batch does not make coins cheaper. It takes away the luck, good or bad, of arriving first." : "");
    $("simTradesKey").hidden = true;
    $("simShuffle").disabled = sent.orders.length < 2; $("simMany").disabled = sent.orders.length < 2; $("simBotGo").disabled = sent.orders.length < 2;
    if (window.PoEFFair && d.fairness) window.PoEFFair.report($("simFair"), d.fairness.mandatory, [{ name: "PoEF batch", color: GOLD, index: d.fairness.batch }, { name: "First-come book", color: INK, index: d.fairness.book }], d.fairness.note);
    // check
    var ok = d.check.valid, v = "";
    $("simVerdict").innerHTML = ok ? pill("PASS") + " The replay found nothing wrong with this settlement." : pill("FAIL") + " The replay refused this settlement" + (t ? ", which was changed on purpose." : ".");
    d.check.violations.forEach(function (x) { v += "<li>" + esc(x.charAt(0).toUpperCase() + x.slice(1)) + ".</li>"; });
    $("simBad").innerHTML = v; $("simNote").textContent = d.check.note || ""; $("simRestore").hidden = !tamper;
    $("simHashes").innerHTML = "<div><dt>State</dt><dd>" + (d.state === "DEMO" ? '<span style="color:' + GOLD + ';font-weight:600">DEMO</span>, not a certificate' : pill("FAIL") + "ED") + '</dd></div><div><dt>Rule set</dt><dd class="sim-mono">' + hash(s.rule_hash) + '</dd></div><div><dt>Accepted orders</dt><dd class="sim-mono">' + hash(s.accepted_root) + '</dd></div><div><dt>Allocation</dt><dd class="sim-mono">' + hash(s.allocation_root) + "</dd></div>";
    var e = d.engines, g = ""; [["execution", "Execution"], ["economic_integrity", "Economic integrity"], ["genesis", "Genesis"], ["inclusion", "Inclusion"], ["exit", "Exit"], ["solvency", "Solvency"], ["anti_extraction", "Anti-extraction"], ["accountability", "Accountability"]].forEach(function (p) { g += "<div><dt>" + p[1] + "</dt><dd>" + pill(e[p[0]]) + "</dd></div>"; });
    $("simEngines").innerHTML = g;
    var l = ""; d.known_limitations.forEach(function (x) { l += "<li>" + esc(x) + "</li>"; }); $("simLimits").innerHTML = l;
  }

  // ---------- 300 arrival orders ----------
  function many() {
    var body = payload(), mine = ticket, rounds = 6, done = 0, book = {}, batch = {}, checked = 0, total = 0, agg = {}, btn = $("simMany");
    btn.disabled = true; $("simShuf").hidden = false; $("simShufOut").innerHTML = ""; $("simShufState").textContent = "Shuffling: 0 of 300 arrival orders…";
    (function next() {
      post("shuffle", body).then(function (r) {
        if (mine !== ticket) return;
        r.book_results.forEach(function (k) { book[k] = 1; }); r.batch_results.forEach(function (k) { batch[k] = 1; }); checked += r.batch_checked; total += r.shuffles;
        r.orders.forEach(function (o) { var a = agg[o.n] || (agg[o.n] = { o: o, hist: {}, low: null, high: null }); o.book.forEach(function (p) { a.hist[p[0]] = (a.hist[p[0]] || 0) + p[1]; });
          if (o.price_low !== null) { a.low = a.low === null ? o.price_low : Math.min(a.low, o.price_low); a.high = a.high === null ? o.price_high : Math.max(a.high, o.price_high); } });
        $("simShufState").textContent = "Shuffling: " + total + " of 300 arrival orders…"; drawMany(agg, book, batch, checked, total, r.batch_tick);
        if (++done < rounds) next(); else { $("simShufState").textContent = ""; btn.disabled = false; }
      }).catch(function (e) { if (mine !== ticket) return; $("simShufState").textContent = /refused/.test(e.message) ? e.message : "The service did not answer. The numbers below cover " + total + " arrival orders."; btn.disabled = false; });
    })();
  }
  function drawMany(agg, book, batch, checked, total, tick) {
    var nb = Object.keys(book).length, nt = Object.keys(batch).length, by = {}, h; sent.orders.forEach(function (o, i) { by[o.n] = i; });
    h = '<div class="sim-tiles"><div><b>' + fmt(nb) + "</b><span>different results on the first-come book, in " + total + ' arrival orders</span></div><div class="gold"><b>' + nt + "</b><span>result in the batch, worked out again for " + checked + " of them</span></div></div>";
    var W = widthOf("simShufOut", 760), small = W < 480, rowH = 34, list = Object.keys(agg).map(function (k) { return agg[k]; }).sort(function (a, b) { return by[a.o.n] - by[b.o.n]; }), H = 30 + list.length * rowH + 26, L = small ? 86 : 140, R = 24, pw = W - L - R, max = 1;
    list.forEach(function (a) { max = Math.max(max, a.o.wanted); });
    var x = function (v) { return L + v / max * pw; }, svg = "", top = 0;
    list.forEach(function (a) { Object.keys(a.hist).forEach(function (k) { top = Math.max(top, a.hist[k]); }); });
    list.forEach(function (a, i) {
      var cy = 30 + i * rowH + rowH / 2, keys = Object.keys(a.hist).map(Number).sort(function (p, q) { return p - q; }), lo = keys[0], hi = keys[keys.length - 1];
      svg += '<text x="' + (L - 12) + '" y="' + (cy + 4) + '" text-anchor="end" fill="' + INK + '" font-size="13">' + esc(a.o.owner.length > (small ? 9 : 14) ? a.o.owner.slice(0, small ? 8 : 13) + "…" : a.o.owner) + '</text><path d="M' + L + " " + cy + "H" + (W - R) + '" stroke="' + LINE + '"/>';
      if (hi > lo) svg += '<path d="M' + x(lo).toFixed(1) + " " + cy + "H" + x(hi).toFixed(1) + '" stroke="' + INK + '" stroke-width="2" opacity=".35"/>';
      keys.forEach(function (k) { var r = 3.5 + 5.5 * Math.sqrt(a.hist[k] / top); svg += '<circle class="sim-hit" cx="' + x(k).toFixed(1) + '" cy="' + cy + '" r="' + r.toFixed(1) + '" fill="' + INK + '" fill-opacity=".8" stroke="#15263a" stroke-width="1.5" tabindex="0" data-tip="' + esc("<b>" + esc(a.o.owner) + "</b><br>" + fmt(k) + " lots in " + a.hist[k] + " of " + total + " arrival orders" + (a.low === null ? "" : "<br>price paid per lot: " + (a.low === a.high ? fmt(a.low) : fmt(a.low) + " to " + fmt(a.high)))) + '"/>'; });
      var bx = x(a.o.batch_lots); svg += '<path d="M' + bx.toFixed(1) + " " + (cy - 9) + "l8 9-8 9-8-9Z" + '" fill="' + GOLD + '" stroke="#15263a" stroke-width="1.5"/>';
    });
    [0, 0.5, 1].forEach(function (f) { var v = Math.round(max * f); svg += '<text x="' + x(v).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="middle">' + fmt(v) + "</text>"; });
    h += '<div class="sim-legend"><span><i class="dot" style="background:' + INK + '"></i>First-come book (bigger dot: more often)</span><span><i class="dia" style="background:' + GOLD + '"></i>Batch</span></div>' +
      '<div class="sim-plot"><svg role="img" aria-label="' + esc("Lots each trader ends up with across " + total + " arrival orders. On the book it depends on arrival; in the batch it is one value.") + '" viewBox="0 0 ' + W + " " + H + '" style="width:100%;height:auto;display:block"><g fill="' + DIM + '" font-size="12" font-family="Inter, sans-serif">' + svg + '<text x="' + (L + pw / 2) + '" y="18" text-anchor="middle">Lots each trader ends up with</text></g></svg><div class="sim-tip" hidden></div></div>';
    var vary = list.filter(function (a) { return Object.keys(a.hist).length > 1; }).length, pv = list.filter(function (a) { return a.low !== null && a.low !== a.high; }).length;
    h += "<p>" + (vary ? vary + " of " + list.length + " traders got a different number of lots depending on arrival. " : "Everyone got the same number of lots in every arrival order. ") + (pv ? pv + " paid or received a different price per lot. " : "") + "In the batch, each trader's lots and the price" + (tick === null ? "" : " (" + tick + ")") + " never changed. Point at a dot to read it.</p>";
    $("simShufOut").innerHTML = h;
  }

  // ---------- the front-running bot ----------
  function bot() {
    var body = payload(), mine = ticket; $("simBot").hidden = false; $("simBotOut").innerHTML = '<p class="sim-dim">Looking for the bot\'s best move…</p>'; $("simBotGo").disabled = true;
    post("bot", body).then(function (r) {
      if (mine !== ticket) return; $("simBotGo").disabled = false;
      if (!r.found) { $("simBotOut").innerHTML = "<p>" + esc(r.note) + " Try the Front-runner scenario above, or let sellers arrive before buyers.</p>"; return; }
      var by = {}; sent.orders.forEach(function (o) { by[o.n] = o; });
      var extra = 0; r.victims.forEach(function (v) { extra += v.paid_with - v.paid_without; });
      var b = r.batch, inBatch = b.bot_lots === 0 ? "bought nothing: its bid of " + b.bot_limit + " is below the batch price of " + b.tick : "bought " + fmt(b.bot_lots) + " lots at " + b.tick + ", the same price as every other buyer";
      $("simBotOut").innerHTML = '<div class="sim-tiles"><div class="risk"><b>+' + fmt(r.profit) + '</b><span>the bot kept on the first-come book</span></div><div><b>' + (extra >= 0 ? "+" : "") + fmt(extra) + '</b><span>extra paid by the buyers behind it</span></div><div class="gold"><b>0</b><span>gained from being first in the batch</span></div></div>' +
        "<p><b style=\"color:" + INK + "\">On the book.</b> Just before " + esc(r.before) + "'s order arrived, the bot bought " + fmt(r.bought) + " lots for " + fmt(r.cost) + " and put them back on sale at " + r.resale + ". It sold " + fmt(r.sold) + " of them for " + fmt(r.revenue) + (r.left ? " and was left holding " + fmt(r.left) + " lots, counted here as worth nothing" : "") + ".</p>" +
        "<p><b style=\"color:" + INK + "\">In the batch.</b> The bot cannot put coins back on sale: a sell order needs coins already in escrow, and it owns none until the batch has settled. All it can do is bid. Here it " + inBatch + ".</p>" +
        '<ul class="sim-vic">' + r.victims.map(function (v) { var dm = v.paid_with - v.paid_without, dl = v.lots_with - v.lots_without; return "<li><b>" + esc(v.owner) + "</b> " + (dm === 0 && dl === 0 ? "was not affected" : "paid " + fmt(v.paid_with) + " for " + fmt(v.lots_with) + " lots instead of " + fmt(v.paid_without) + " for " + fmt(v.lots_without)) + ".</li>"; }).join("") + "</ul>" +
        '<p class="sim-dim">The bot can still bet that a later batch will settle higher, like any trader. What it loses is the gain from seeing an order and stepping in front of it. The chart above now shows the book with the bot in it; the red dots are its trades.</p>';
      var names = function (n) { return n > 100000 ? "the bot" : by[n] ? by[n].owner : "?"; };
      if (last) { $("simTrades").innerHTML = tradeChart(r.trades, last, names); $("simTradesKey").hidden = false; }
    }).catch(function (e) { if (mine !== ticket) return; $("simBotGo").disabled = false; $("simBotOut").innerHTML = '<p style="color:#e9b3b3">' + esc(/refused/.test(e.message) ? e.message : "The service did not answer. Try again.") + "</p>"; });
  }

  // ---------- tooltips: one per chart box ----------
  function tipOn(el) { var box = el.closest(".sim-plot"); if (!box) return; var tip = box.querySelector(".sim-tip"), b = box.getBoundingClientRect(), r = el.getBoundingClientRect();
    tip.innerHTML = el.getAttribute("data-tip"); tip.hidden = false; var left = r.left - b.left + r.width / 2; tip.style.left = Math.min(Math.max(left, 96), b.width - 96) + "px"; tip.style.top = (r.top - b.top - 4) + "px"; }
  function tipOff(ev) { var box = ev.target.closest && ev.target.closest(".sim-plot"); if (box) box.querySelector(".sim-tip").hidden = true; }
  root.addEventListener("pointermove", function (ev) { var el = ev.target.closest && ev.target.closest(".sim-hit"); if (el) tipOn(el); else [].forEach.call(root.querySelectorAll(".sim-tip"), function (t) { t.hidden = true; }); });
  root.addEventListener("pointerleave", function () { [].forEach.call(root.querySelectorAll(".sim-tip"), function (t) { t.hidden = true; }); });
  root.addEventListener("focusin", function (ev) { if (ev.target.classList && ev.target.classList.contains("sim-hit")) tipOn(ev.target); });
  root.addEventListener("focusout", tipOff);

  var rs = null, lastW = window.innerWidth;
  window.addEventListener("resize", function () { if (window.innerWidth === lastW) return; lastW = window.innerWidth; clearTimeout(rs); rs = setTimeout(function () { if (!last || root.hidden || stage.playing) return; draw(last); showStep(stage.step); }, 200); });

  // ---------- controls ----------
  $("simRows").addEventListener("input", function (ev) {
    var tr = ev.target.closest("tr"), k = ev.target.getAttribute("data-k"); if (!tr || !k || k === "del") return;
    var r = rows.filter(function (x) { return x.n === Number(tr.getAttribute("data-n")); })[0]; if (!r) return;
    r[k] = k === "owner" || k === "side" ? ev.target.value : ev.target.value === "" ? "" : Number(ev.target.value);
    tr.className = good(r) ? "" : "sim-bad"; fresh(); soon();
  });
  $("simRows").addEventListener("click", function (ev) {
    if (ev.target.getAttribute("data-k") !== "del") return; var n = Number(ev.target.closest("tr").getAttribute("data-n"));
    rows = rows.filter(function (x) { return x.n !== n; }); arrival = arrival.filter(function (x) { return x !== n; }); fresh(); drawRows(); run(false);
  });
  function add(side) { if (rows.length >= CAP.orders) return; rows.push(row("Trader " + nextN, side, 10, setting("simRef", 1, CAP.ticks, 10))); fresh(); drawRows(); run(false);
    var el = $("simRows").querySelector('tr:last-child input[data-k="owner"]'); if (el) el.focus(); }
  $("simAddBuy").addEventListener("click", function () { add("buy"); });
  $("simAddSell").addEventListener("click", function () { add("sell"); });
  ["simRef", "simFee"].forEach(function (id) { $(id).addEventListener("input", function () { fresh(); soon(); }); $(id).addEventListener("change", function () { this.value = setting(id, id === "simRef" ? 1 : 0, id === "simRef" ? CAP.ticks : CAP.fee, id === "simRef" ? 10 : 0); }); });
  $("simShuffle").addEventListener("click", function () {
    var before = arrival.join(","); for (var tries = 0; tries < 8 && arrival.join(",") === before; tries++) for (var i = arrival.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = arrival[i]; arrival[i] = arrival[j]; arrival[j] = t; }
    tamper = null; $("simBot").hidden = true; run(false);
  });
  $("simMany").addEventListener("click", many);
  $("simBotGo").addEventListener("click", bot);
  $("simRetry").addEventListener("click", function () { run(false); });
  $("simPlay").addEventListener("click", function () { if (stage.playing) { stopPlay(); showStep(stage.step, undefined); } else play(stage.step >= 5 ? 1 : stage.step + 1 > 1 ? stage.step : 1); });
  $("simSteps").addEventListener("click", function (ev) { var li = ev.target.closest("li"); if (!li) return; stopPlay(); showStep([].indexOf.call($("simSteps").children, li) + 1); });
  $("simSteps").addEventListener("keydown", function (ev) { if (ev.key !== "Enter" && ev.key !== " ") return; var li = ev.target.closest("li"); if (!li) return; ev.preventDefault(); stopPlay(); showStep([].indexOf.call($("simSteps").children, li) + 1); });
  root.addEventListener("click", function (ev) {
    var el = ev.target.closest && ev.target.closest("[data-tamper],[data-preset]"); if (!el) return;
    if (el.hasAttribute("data-preset")) return load(el.getAttribute("data-preset"));
    tamper = el.getAttribute("data-tamper") || null; run(false);
  });
  $("simSteps").innerHTML = STEPS.map(function (s) { return '<li tabindex="0" role="button">' + s + "</li>"; }).join("");

  // start when the page is shown, so a visitor who never opens it sends nothing
  var started = false;
  function start() { if (started || root.hidden) return; started = true; load("worked"); }
  window.addEventListener("hashchange", function () { setTimeout(start, 0); });
  setTimeout(start, 0);
})();
