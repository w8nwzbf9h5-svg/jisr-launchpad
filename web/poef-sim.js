/* PoEF simulation, page side. This file only collects the orders, sends them to the PoEF simulation
   service and draws the answer. The settlement and the check run on the service, not here.
   Test data only: no wallet, no money, nothing is stored. */
(function () {
  "use strict";
  var API = "https://landingpad.fun/poef-api/v1/simulate";
  var CAP = { orders: 40, lots: 1000000, ticks: 200, fee: 500, owner: 24 };
  var root = document.getElementById("sim");
  if (!root || !window.fetch) return;
  var $ = function (id) { return document.getElementById(id); };
  var fmt = function (x) { return Number(x).toLocaleString("en-US"); };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var rows = [], nextN = 1, arrival = [], tamper = null, seenPool = {}, seenBatch = {}, ticket = 0, timer = null;

  function row(owner, side, lots, limit) { var r = { n: nextN++, owner: owner, side: side, lots: lots, limit: limit }; arrival.push(r.n); return r; }
  var PRESETS = {
    worked: function () { return [row("Ana", "buy", 60, 10), row("Ben", "buy", 40, 11), row("Cal", "sell", 30, 9), row("Dee", "sell", 30, 10), row("Eli", "sell", 40, 11)]; },
    prorata: function () { return [row("Seller 1", "sell", 4000, 10), row("Seller 2", "sell", 2500, 10), row("Seller 3", "sell", 1500, 10), row("Seller 4", "sell", 1000, 10), row("Seller 5", "sell", 1000, 10), row("Buyer", "buy", 5000, 10)]; },
    nosellers: function () { return [row("Ana", "buy", 50, 20), row("Ben", "buy", 70, 30)]; },
    random: function () { var out = []; for (var i = 0; i < 9; i++) out.push(row("Trader " + (i + 1), Math.random() < 0.5 ? "buy" : "sell", 5 + Math.floor(Math.random() * 90), 6 + Math.floor(Math.random() * 10))); return out; }
  };
  function load(name) { nextN = 1; arrival = []; rows = PRESETS[name](); freshBatch(); drawRows(); run(); }
  function freshBatch() { tamper = null; seenPool = {}; seenBatch = {}; }

  var whole = function (v, lo, hi) { var x = Number(v); return Number.isInteger(x) && x >= lo && x <= hi; };
  function good(r) { return String(r.owner).trim().length > 0 && String(r.owner).length <= CAP.owner && whole(r.lots, 1, CAP.lots) && whole(r.limit, 1, CAP.ticks); }
  function clampSetting(id, lo, hi, dflt) { var x = Math.round(Number($(id).value)); if (!isFinite(x)) x = dflt; x = Math.min(hi, Math.max(lo, x)); return x; }

  function drawRows() {
    var html = "";
    rows.forEach(function (r) {
      var bad = good(r) ? "" : ' class="sim-bad"';
      html += '<tr data-n="' + r.n + '"' + bad + '><td class="sim-n">' + r.n + '</td>' +
        '<td><input data-k="owner" aria-label="Owner of order ' + r.n + '" maxlength="' + CAP.owner + '" value="' + esc(r.owner) + '"></td>' +
        '<td><select data-k="side" aria-label="Side of order ' + r.n + '"><option value="buy"' + (r.side === "buy" ? " selected" : "") + '>Buy</option><option value="sell"' + (r.side === "sell" ? " selected" : "") + '>Sell</option></select></td>' +
        '<td><input data-k="lots" type="number" inputmode="numeric" min="1" max="' + CAP.lots + '" step="1" aria-label="Lots in order ' + r.n + '" value="' + esc(r.lots) + '"></td>' +
        '<td><input data-k="limit" type="number" inputmode="numeric" min="1" max="' + CAP.ticks + '" step="1" aria-label="Limit price of order ' + r.n + '" value="' + esc(r.limit) + '"></td>' +
        '<td><button type="button" class="sim-x" data-k="del" aria-label="Remove order ' + r.n + '">&times;</button></td></tr>';
    });
    $("simRows").innerHTML = html || '<tr><td colspan="6" class="sim-dim">No orders yet. Add one, or pick an example.</td></tr>';
    var full = rows.length >= CAP.orders; $("simAddBuy").disabled = full; $("simAddSell").disabled = full;
  }

  function payload() {
    var by = {}; rows.forEach(function (r) { by[r.n] = r; });
    var list = arrival.map(function (n) { return by[n]; }).filter(function (r) { return r && good(r); });
    var left = rows.length - list.length;
    $("simLeft").textContent = left ? (left === 1 ? "1 order is incomplete and was left out." : left + " orders are incomplete and were left out.") + " Lots: 1 to " + fmt(CAP.lots) + ". Limit price: 1 to " + CAP.ticks + "." : "";
    return { reference_tick: clampSetting("simRef", 1, CAP.ticks, 10), fee_bps: clampSetting("simFee", 0, CAP.fee, 0), tamper: tamper,
      orders: list.map(function (r) { return { n: r.n, owner: String(r.owner).trim(), side: r.side, lots: Number(r.lots), limit_tick: Number(r.limit) }; }) };
  }

  function soon() { clearTimeout(timer); timer = setTimeout(run, 450); }
  function run() {
    clearTimeout(timer);
    var mine = ++ticket, body = payload();
    $("simState").textContent = "Settling…"; root.setAttribute("aria-busy", "true");
    fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (res) { if (mine !== ticket) return; root.removeAttribute("aria-busy"); if (!res.ok || !res.j || !res.j.settlement) return problem(res.j && res.j.detail ? "The service refused this batch: " + res.j.detail + "." : "The simulation service refused the request."); show(res.j); })
      .catch(function () { if (mine !== ticket) return; root.removeAttribute("aria-busy"); problem("The simulation service did not answer, so nothing is shown. Check your connection and try again."); });
  }
  function problem(text) {
    $("simState").textContent = ""; $("simOut").hidden = true; $("simErr").hidden = false; $("simErrText").textContent = text;
  }

  function chart(d) {
    var c = d.curve, W = 520, H = 250, L = 46, R = 14, T = 18, B = 34, pw = W - L - R, ph = H - T - B, n = c.length;
    if (!n) return "";
    var max = 1; c.forEach(function (p) { max = Math.max(max, p.demand, p.supply); });
    var bw = pw / n, x = function (i) { return L + i * bw; }, y = function (v) { return T + ph - (v / max) * ph; };
    var step = function (key) { var s = ""; c.forEach(function (p, i) { s += (i ? "L" : "M") + x(i).toFixed(1) + " " + y(p[key]).toFixed(1) + "H" + x(i + 1).toFixed(1); }); return s; };
    var grid = "", labels = "", hits = "", every = Math.ceil(n / 9), tick = d.settlement.tick;
    [0, 0.5, 1].forEach(function (f) { var v = Math.round(max * f), yy = y(v).toFixed(1); grid += '<path d="M' + L + " " + yy + "H" + (W - R) + '" stroke="#22364f" stroke-width="1"/><text x="' + (L - 8) + '" y="' + (Number(yy) + 4) + '" text-anchor="end">' + fmt(v) + "</text>"; });
    c.forEach(function (p, i) {
      if (i % every === 0 || p.tick === tick) labels += '<text x="' + (x(i) + bw / 2).toFixed(1) + '" y="' + (H - 12) + '" text-anchor="middle"' + (p.tick === tick ? ' fill="#e4edf7" font-weight="600"' : "") + ">" + p.tick + "</text>";
      hits += '<rect class="sim-hit" x="' + x(i).toFixed(1) + '" y="' + T + '" width="' + bw.toFixed(1) + '" height="' + ph + '" fill="transparent" tabindex="0" data-t="' + p.tick + '" data-d="' + p.demand + '" data-s="' + p.supply + '"/>';
    });
    var mark = "";
    c.forEach(function (p, i) { if (p.tick === tick) { var cx = (x(i) + bw / 2).toFixed(1); mark = '<path d="M' + cx + " " + T + "V" + (T + ph) + '" stroke="#d4b570" stroke-width="1.5" stroke-dasharray="5 4"/><circle cx="' + cx + '" cy="' + y(d.settlement.volume).toFixed(1) + '" r="5" fill="#d4b570" stroke="#15263a" stroke-width="2"/>'; } });
    var label = tick === null ? "Demand and supply never meet in this price range, so nothing trades." : "Demand and supply by price. The settlement is at price " + tick + ", where " + fmt(d.settlement.volume) + " lots trade.";
    return '<svg role="img" aria-label="' + esc(label) + '" viewBox="0 0 ' + W + " " + H + '" style="width:100%;height:auto;display:block">' +
      '<g fill="#9fb2c8" font-size="12" font-family="Inter, sans-serif">' + grid + labels + "</g>" +
      '<path d="' + step("demand") + '" fill="none" stroke="#e4edf7" stroke-width="2" stroke-linejoin="round"/>' +
      '<path d="' + step("supply") + '" fill="none" stroke="#55d6ab" stroke-width="2" stroke-linejoin="round"/>' + mark + hits + "</svg>";
  }

  function pill(v) { var col = v === "PASS" ? "#55d6ab" : v === "FAIL" ? "#cf6666" : "#9fb2c8"; return '<span style="color:' + col + ';font-weight:600">' + v + "</span>"; }
  function hash(h) { return '<span title="' + esc(h) + '">' + esc(h.slice(0, 16)) + "…" + esc(h.slice(-8)) + "</span>"; }

  function show(d) {
    $("simErr").hidden = true; $("simOut").hidden = false; $("simState").textContent = "";
    var s = d.settlement, traded = s.tick !== null, t = d.check.tampered;
    $("simPrice").innerHTML = traded ? '<span class="sim-big">' + s.tick + '</span><span class="sim-dim"> one price for every order' + (t === "raise_price" ? " (tampered)" : "") + "</span>" : '<span class="sim-big">No trade</span><span class="sim-dim"> every order gets its escrow back</span>';
    $("simStats").innerHTML =
      "<div><dt>Lots traded</dt><dd>" + fmt(s.volume) + "</dd></div><div><dt>Demand at this price</dt><dd>" + fmt(s.demand) + "</dd></div><div><dt>Supply at this price</dt><dd>" + fmt(s.supply) + "</dd></div><div><dt>Fees collected</dt><dd>" + fmt(s.fee_total) + "</dd></div>";
    $("simChart").innerHTML = chart(d);
    var f = "";
    d.fills.forEach(function (o) {
      var money = o.net === 0 ? "0" : o.net < 0 ? "paid " + fmt(-o.net) : "received " + fmt(o.net);
      f += "<tr><td>" + esc(o.owner) + "</td><td>" + (o.side === "buy" ? "Buy" : "Sell") + '</td><td class="num">' + o.limit_tick + '</td><td class="num">' + fmt(o.wanted) + '</td><td class="num"' + (o.lots === 0 ? ' style="color:#9fb2c8"' : "") + ">" + fmt(o.lots) + '</td><td class="num">' + money + '</td><td class="num">' + fmt(o.fee) + '</td><td class="num">' + fmt(o.escrow_returned) + (o.side === "sell" ? " lots" : "") + "</td></tr>";
    });
    $("simFills").innerHTML = f || '<tr><td colspan="8" class="sim-dim">No orders in this batch.</td></tr>';

    var by = {}; d.arrival.forEach(function (b) { by[b.n] = b; });
    var buyers = arrival.filter(function (n) { return by[n]; }).map(function (n) { return by[n]; }), a = "";
    buyers.forEach(function (b, i) { a += '<tr><td class="num">' + (i + 1) + "</td><td>" + esc(b.owner) + '</td><td class="num">' + fmt(b.pool_lots) + '</td><td class="num">' + fmt(b.batch_lots) + "</td></tr>"; });
    $("simArrival").innerHTML = a || '<tr><td colspan="4" class="sim-dim">No buy orders in this batch.</td></tr>';
    if (!t) {
      var key = function (k) { return JSON.stringify(d.arrival.map(function (b) { return [b.n, b[k]]; }).sort(function (p, q) { return p[0] - q[0]; })); };
      seenPool[key("pool_lots")] = 1; seenBatch[key("batch_lots")] = 1;
    }
    var np = Object.keys(seenPool).length, nb = Object.keys(seenBatch).length;
    $("simSeen").textContent = buyers.length < 2 ? "Add a second buy order to compare arrival orders." : "Different results seen so far: pool " + np + ", batch " + nb + ".";
    $("simShuffle").disabled = buyers.length < 2;

    var ok = d.check.valid, v = "";
    $("simVerdict").innerHTML = ok ? pill("PASS") + " The replay found nothing wrong with this settlement." : pill("FAIL") + " The replay refused this settlement" + (t ? ", which was changed on purpose." : ".");
    d.check.violations.forEach(function (x) { v += "<li>" + esc(x.charAt(0).toUpperCase() + x.slice(1)) + ".</li>"; });
    $("simBad").innerHTML = v; $("simNote").textContent = d.check.note || "";
    $("simRestore").hidden = !tamper;
    $("simHashes").innerHTML = "<div><dt>State</dt><dd>" + (d.state === "DEMO" ? '<span style="color:#d4b570;font-weight:600">DEMO</span>, not a certificate' : pill("FAIL") + "ED") + "</dd></div><div><dt>Rule set</dt><dd class=\"sim-mono\">" + hash(s.rule_hash) + "</dd></div><div><dt>Accepted orders</dt><dd class=\"sim-mono\">" + hash(s.accepted_root) + "</dd></div><div><dt>Allocation</dt><dd class=\"sim-mono\">" + hash(s.allocation_root) + "</dd></div>";
    var e = d.engines, names = [["execution", "Execution"], ["economic_integrity", "Economic integrity"], ["genesis", "Genesis"], ["inclusion", "Inclusion"], ["exit", "Exit"], ["solvency", "Solvency"], ["anti_extraction", "Anti-extraction"], ["accountability", "Accountability"]], g = "";
    names.forEach(function (p) { g += "<div><dt>" + p[1] + "</dt><dd>" + pill(e[p[0]]) + "</dd></div>"; });
    $("simEngines").innerHTML = g;
    var l = ""; d.known_limitations.forEach(function (x) { l += "<li>" + esc(x) + "</li>"; }); $("simLimits").innerHTML = l;
  }

  // chart hover and keyboard focus: one tooltip, positioned over the band
  var tip = $("simTip");
  function tipOn(el) { var box = $("simChart").getBoundingClientRect(), r = el.getBoundingClientRect();
    tip.innerHTML = "<b>Price " + el.getAttribute("data-t") + "</b><br>Demand " + fmt(el.getAttribute("data-d")) + "<br>Supply " + fmt(el.getAttribute("data-s"));
    tip.hidden = false; var left = r.left - box.left + r.width / 2; tip.style.left = Math.min(Math.max(left, 70), box.width - 70) + "px"; tip.style.top = (r.top - box.top + 6) + "px"; }
  $("simChart").addEventListener("pointermove", function (ev) { var el = ev.target.closest && ev.target.closest(".sim-hit"); if (el) tipOn(el); else tip.hidden = true; });
  $("simChart").addEventListener("pointerleave", function () { tip.hidden = true; });
  $("simChart").addEventListener("focusin", function (ev) { if (ev.target.classList && ev.target.classList.contains("sim-hit")) tipOn(ev.target); });
  $("simChart").addEventListener("focusout", function () { tip.hidden = true; });

  $("simRows").addEventListener("input", function (ev) {
    var tr = ev.target.closest("tr"), k = ev.target.getAttribute("data-k"); if (!tr || !k || k === "del") return;
    var r = rows.filter(function (x) { return x.n === Number(tr.getAttribute("data-n")); })[0]; if (!r) return;
    r[k] = k === "owner" || k === "side" ? ev.target.value : ev.target.value === "" ? "" : Number(ev.target.value);
    tr.className = good(r) ? "" : "sim-bad"; freshBatch(); soon();
  });
  $("simRows").addEventListener("click", function (ev) {
    if (ev.target.getAttribute("data-k") !== "del") return;
    var n = Number(ev.target.closest("tr").getAttribute("data-n"));
    rows = rows.filter(function (x) { return x.n !== n; }); arrival = arrival.filter(function (x) { return x !== n; }); freshBatch(); drawRows(); run();
  });
  function add(side) { if (rows.length >= CAP.orders) return; var ref = clampSetting("simRef", 1, CAP.ticks, 10); rows.push(row("Trader " + nextN, side, 10, ref)); freshBatch(); drawRows(); run();
    var last = $("simRows").querySelector('tr:last-child input[data-k="owner"]'); if (last) last.focus(); }
  $("simAddBuy").addEventListener("click", function () { add("buy"); });
  $("simAddSell").addEventListener("click", function () { add("sell"); });
  $("simPreset").addEventListener("change", function () { if (this.value) load(this.value); this.value = ""; });
  ["simRef", "simFee"].forEach(function (id) { $(id).addEventListener("input", function () { freshBatch(); soon(); }); $(id).addEventListener("change", function () { this.value = clampSetting(id, id === "simRef" ? 1 : 0, id === "simRef" ? CAP.ticks : CAP.fee, id === "simRef" ? 10 : 0); }); });
  $("simShuffle").addEventListener("click", function () {
    var before = arrival.join(","); for (var tries = 0; tries < 8 && arrival.join(",") === before; tries++) for (var i = arrival.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = arrival[i]; arrival[i] = arrival[j]; arrival[j] = t; }
    tamper = null; run();
  });
  root.addEventListener("click", function (ev) { var k = ev.target.getAttribute && ev.target.getAttribute("data-tamper"); if (k === null || k === undefined) return; tamper = k || null; run(); });
  $("simRetry").addEventListener("click", run);

  // start when the page is shown, so a visitor who never opens it sends nothing
  var started = false;
  function start() { if (started || root.hidden) return; started = true; load("worked"); }
  window.addEventListener("hashchange", function () { setTimeout(start, 0); });
  setTimeout(start, 0);
})();
