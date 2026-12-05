/* PoEF fairness views, page side: the mandatory-conditions list, the fairness index radar, batch certificates,
   Landing Pad reserve reports and three calculators. Every figure shown is read from the PoEF service
   (landingpad.fun/poef-api), which reads the test network; nothing is computed or invented here except the
   three calculators, which only apply the formulas printed beside them to the numbers the visitor types. */
(function () {
  "use strict";
  var API = "https://landingpad.fun/poef-api/v1/";
  var INK = "#e4edf7", GREEN = "#55d6ab", GOLD = "#d4b570", DIM = "#9fb2c8", RISK = "#cf6666", LINE = "#2c4566";
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var fmt = function (x, d) { return x === null || x === undefined ? "–" : Number(x).toLocaleString("en-US", { maximumFractionDigits: d === undefined ? 2 : d }); };
  var money = function (x) { if (x === null || x === undefined) return "–"; var a = Math.abs(x); return "$" + (a >= 1e9 ? fmt(x / 1e9, 2) + "B" : a >= 1e6 ? fmt(x / 1e6, 2) + "M" : a >= 1e4 ? fmt(x / 1e3, 1) + "K" : a >= 1 ? fmt(x, 2) : a === 0 ? "0" : Number(x).toPrecision(3)); };
  var short = function (a) { return a ? a.slice(0, 6) + "…" + a.slice(-4) : "–"; };
  var get = function (path) { return fetch(API + path).then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j && j.detail ? j.detail : "unavailable"); return j; }); }); };
  var STATUS = { PASS: GREEN, FAIL: RISK, UNKNOWN: DIM, "NOT APPLICABLE": DIM, MEASURED: INK, VALID: GREEN, INVALID: RISK };
  var pill = function (s) { return '<span class="pf-pill" style="color:' + (STATUS[s] || DIM) + ";border-color:" + (STATUS[s] || DIM) + '">' + esc(s === "NOT APPLICABLE" ? "N/A" : s) + "</span>"; };

  // ---- radar: one polygon per series over the six dimensions; unmeasured axes are greyed and left out of the shape ----
  function radar(series, label) {
    var dims = series[0].index.dimensions, n = dims.length, W = 460, H = 320, cx = W / 2, cy = H / 2 + 6, R = 104, out = "";
    var pt = function (i, v) { var a = -Math.PI / 2 + i * 2 * Math.PI / n; return [cx + Math.cos(a) * R * v, cy + Math.sin(a) * R * v]; };
    [0.25, 0.5, 0.75, 1].forEach(function (f) { var p = dims.map(function (_, i) { return pt(i, f).map(function (x) { return x.toFixed(1); }).join(","); }).join(" "); out += '<polygon points="' + p + '" fill="none" stroke="' + LINE + '" stroke-width="' + (f === 1 ? 1.5 : 1) + '"/>'; });
    dims.forEach(function (d, i) { var e = pt(i, 1), l = pt(i, 1.2), off = series.every(function (s) { return s.index.dimensions[i].status !== "MEASURED"; });
      out += '<path d="M' + cx + " " + cy + "L" + e[0].toFixed(1) + " " + e[1].toFixed(1) + '" stroke="' + LINE + '"/><text x="' + l[0].toFixed(1) + '" y="' + (l[1] + 4).toFixed(1) + '" text-anchor="' + (Math.abs(l[0] - cx) < 12 ? "middle" : l[0] > cx ? "start" : "end") + '" fill="' + (off ? DIM : INK) + '" font-size="12.5">' + esc(d.name) + (off ? " (" + (series[0].index.dimensions[i].status === "UNKNOWN" ? "unknown" : "n/a") + ")" : "") + "</text>"; });
    series.forEach(function (s) {
      var pts = s.index.dimensions.map(function (d, i) { return d.status === "MEASURED" ? pt(i, Math.max(0.02, d.value)) : null; }), shape = pts.filter(Boolean);
      if (shape.length >= 3) out += '<polygon points="' + shape.map(function (p) { return p[0].toFixed(1) + "," + p[1].toFixed(1); }).join(" ") + '" fill="' + s.color + '" fill-opacity=".16" stroke="' + s.color + '" stroke-width="2.5" stroke-linejoin="round"/>';
      else if (shape.length === 2) out += '<path d="M' + shape[0][0].toFixed(1) + " " + shape[0][1].toFixed(1) + "L" + shape[1][0].toFixed(1) + " " + shape[1][1].toFixed(1) + '" stroke="' + s.color + '" stroke-width="2.5"/>';
      pts.forEach(function (p, i) { if (p) out += '<circle class="pf-hit" cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="5" fill="' + s.color + '" stroke="#15263a" stroke-width="2" tabindex="0"><title>' + esc(s.name + ", " + s.index.dimensions[i].name + ": " + Math.round(s.index.dimensions[i].value * 1000) / 10 + " of 100") + "</title></circle>"; });
    });
    var aria = label + ". " + series.map(function (s) { return s.name + ": " + (s.index.efi === null ? "index unknown" : "index " + s.index.efi + " of 100") + "; " + s.index.dimensions.map(function (d) { return d.name + " " + (d.status === "MEASURED" ? Math.round(d.value * 100) : d.status.toLowerCase()); }).join(", "); }).join(". ");
    return '<svg role="img" aria-label="' + esc(aria) + '" viewBox="0 0 ' + W + " " + H + '" style="width:100%;max-width:420px;height:auto;display:block;margin:0 auto" font-family="Inter, sans-serif">' + out + "</svg>";
  }
  function score(s) {
    var i = s.index, num = i.efi === null ? '<b style="color:' + DIM + '">' + (i.status === "UNKNOWN" ? "Unknown" : "N/A") + "</b>" : '<b style="color:' + s.color + '">' + i.efi + '</b><span class="pf-of"> of 100</span>';
    var sub = i.efi === null ? (i.unknown && i.unknown.length ? "missing: " + i.unknown.join(", ").toLowerCase() : "nothing to measure") : i.measured + " of " + i.of + " dimensions measured" + (i.weight_sensitivity && i.weight_sensitivity.low !== i.weight_sensitivity.high ? "; " + i.weight_sensitivity.low + " to " + i.weight_sensitivity.high + " if one weight is halved or doubled" : "");
    return '<div class="pf-score"><span class="pf-key"><i style="background:' + s.color + '"></i>' + esc(s.name) + "</span>" + num + '<span class="pf-sub">' + esc(sub) + "</span></div>";
  }
  function dimsTable(series) {
    var h = '<div class="sim-scroll"><table class="sim-t pf-dims"><thead><tr><th>Dimension</th>' + series.map(function (s) { return '<th class="num">' + esc(s.name) + "</th>"; }).join("") + "</tr></thead><tbody>";
    series[0].index.dimensions.forEach(function (d, k) { h += "<tr><td><b>" + esc(d.name) + '</b><span class="pf-what">' + esc(d.what) + "</span></td>" + series.map(function (s) { var x = s.index.dimensions[k]; return '<td class="num">' + (x.status === "MEASURED" ? fmt(x.value * 100, 1) : pill(x.status)) + "</td>"; }).join("") + "</tr>"; });
    return h + "</tbody></table></div>";
  }
  function mandatory(m) {
    if (!m) return "";
    var failed = m.conditions.filter(function (c) { return c.status === "FAIL"; }).map(function (c) { return c.name; });
    var h = '<div class="pf-gate ' + (m.all_pass ? "ok" : failed.length ? "no" : "unk") + '">'  + (m.all_pass ? "<b>All mandatory conditions pass.</b> The index below describes the outcome." : (failed.length ? "<b>Failed.</b> " + esc(failed.join(", ")) + (failed.length === 1 ? " does" : " do") + " not hold, so this settlement is not valid whatever the index says." : "<b>Not a certification.</b> " + esc(m.blocking.join(", ")) + (m.blocking.length === 1 ? " has" : " have") + " not been checked independently, so this record cannot be called valid whatever the index says.")) + '</div><ul class="pf-man">';
    m.conditions.forEach(function (c) { h += "<li>" + pill(c.status) + "<span><b>" + esc(c.name) + "</b>" + (c.basis ? '<span class="pf-what">' + (c.status === "FAIL" ? "Did not hold. The check: " : "") + esc(c.basis) + "</span>" : "") + "</span></li>"; });
    return h + "</ul>";
  }
  // a whole report: mandatory conditions first, then the index, as the two separate layers they are
  function report(el, m, series, note) {
    el.innerHTML = '<div class="pf-two"><div><h4>Layer 1: mandatory conditions</h4>' + mandatory(m) + '</div><div><h4>Layer 2: fairness index <span class="sim-dim" style="font-weight:400">(a description, not a proof)</span></h4><div class="pf-scores">' + series.map(score).join("") + "</div>" + radar(series, "Fairness index by dimension") + "</div></div>" +
      "<details class=\"pf-more\"><summary>How each dimension was measured</summary>" + dimsTable(series) + "</details>" + (note ? '<p class="pf-note">' + esc(note) + "</p>" : "");
  }

  // the checks behind three engines, and who traded
  function details(c) {
    var list = function (checks) { return '<ul class="pf-man pf-tight">' + checks.map(function (k) { return "<li>" + pill(k.status) + "<span><b>" + esc(k.key.replace(/_/g, " ")) + '</b><span class="pf-what">' + esc(k.detail) + "</span></span></li>"; }).join("") + "</ul>"; }, h = "";
    if (c.inclusion && c.inclusion.checks) h += '<h4 style="margin-top:18px">Inclusion: what was checked</h4>' + list(c.inclusion.checks) + '<p class="pf-note">' + esc(c.inclusion.scope) + "</p>";
    if (c.genesis && c.genesis.checks) h += '<h4 style="margin-top:18px">Genesis of the market contract: what was checked</h4>' + list(c.genesis.checks);
    if (c.accountability) { var a = c.accountability; h += '<h4 style="margin-top:18px">Accountability</h4><ul class="pf-man pf-tight"><li>' + pill(a.status) + "<span><b>" + esc(a.reason || "") + "</b>" + (a.harm != null ? '<span class="pf-what">Owed for the missed trade: ' + money(a.harm) + ". Set aside from the bond: " + money(a.set_aside) + ".</span>" : "") + '<span class="pf-what">' + esc(a.scope) + "</span></span></li></ul>"; }
    if (c.concentration) { var k = c.concentration, sh = function (x) { return x.top_share === null ? "nothing filled" : fmt(x.top_share * 100, 1) + "% went to the largest of " + x.wallets + (x.wallets === 1 ? " wallet" : " wallets"); };
      h += '<h4 style="margin-top:18px">Who traded</h4><dl class="sim-kv pf-kv"><div><dt>Wallets with orders</dt><dd>' + k.wallets_with_orders + "</dd></div><div><dt>Coins bought</dt><dd>" + sh(k.buy) + "</dd></div><div><dt>Coins sold</dt><dd>" + sh(k.sell) + '</dd></div></dl><p class="pf-note">One person can use several wallets, so these shares are a lower bound on concentration, not a measure of it.</p>'; }
    return h;
  }

  /* ---- the record checked in the visitor's own browser ----
     1. The SHA-256 of the record's text is worked out here, not taken from the service.
     2. That hash is looked up in ../poef/anchors.json, a file in the public repository that a scheduled job appends to
        and never edits: its git history shows when each hash was first published.
     3. The badge follows from published rules. It never says VERIFIED: that needs an audit and a live network. */
  var ANCHORS = null;
  function anchors() { if (!ANCHORS) ANCHORS = fetch("../poef/anchors.json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : { records: [] }; }).catch(function () { return { records: [] }; }); return ANCHORS; }
  function sha256Hex(text) { return crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)).then(function (d) { return "0x" + Array.prototype.map.call(new Uint8Array(d), function (b) { return ("0" + b.toString(16)).slice(-2); }).join(""); }); }
  function badgeOf(c, hashOk, anchored) {
    if (!c.registry || !c.registry.stored) return ["NOT FINAL", DIM, "The record is not stored yet, so it can still change. No badge until it is final."];
    if (!hashOk) return ["DOES NOT MATCH", RISK, "The text served now does not give the hash stored with it. Treat this record as unreliable."];
    if (c.state === "FAILED") return ["TESTNET · FAILED", RISK, "The record is intact and it shows a failure of this batch."];
    if (c.state !== "TESTNET") return ["TESTNET · " + c.state, DIM, "The record is intact; its state is " + c.state + "."];
    if (!anchored) return ["TESTNET · NOT ANCHORED YET", DIM, "The record is intact. Its hash is not in the public list yet; the list is updated every six hours."];
    if (!c.mandatory || !c.mandatory.all_pass) return ["TESTNET RECORD · CONDITIONS OPEN", GOLD, "Intact and published. Not every mandatory condition is PASS: " + ((c.mandatory && c.mandatory.blocking) || []).join(", ") + ". These wait for an audit of the contract."];
    return ["TESTNET RECORD", GOLD, "Intact, published, and every mandatory condition is PASS or NOT APPLICABLE. Still a test network record: never VERIFIED until an audit and a live network."];
  }
  function checkRecord(el, c) {
    if (!el) return;
    var copy = {}; Object.keys(c).forEach(function (k) { if (k !== "registry") copy[k] = c[k]; });
    Promise.all([sha256Hex(JSON.stringify(copy)), anchors()]).then(function (a) {
      var mine = a[0], stored = c.registry && c.registry.sha256, hashOk = !!stored && mine === stored;
      var an = (a[1].records || []).filter(function (r) { return r.id === c.id; })[0], anchored = !!an && an.sha256 === mine;
      var b = badgeOf(c, hashOk, anchored);
      el.innerHTML = '<div class="pf-badge" style="border:1px solid ' + b[1] + ";color:" + b[1] + ';display:inline-block;padding:6px 12px;border-radius:8px;font-weight:600;letter-spacing:.02em">' + esc(b[0]) + '</div><p class="pf-mean" style="margin-top:8px">' + esc(b[2]) + "</p>" +
        '<dl class="sim-kv pf-kv">' + "<div><dt>Hash worked out in your browser</dt><dd><span class=\"sim-mono\">" + esc(mine) + "</span></dd></div>" +
        "<div><dt>Hash stored with the record</dt><dd>" + (stored ? '<span class="sim-mono">' + esc(stored) + "</span> " + pill(hashOk ? "PASS" : "FAIL") : "none") + "</dd></div>" +
        "<div><dt>Published in the public list</dt><dd>" + (an ? "since " + esc(String(an.anchored_at).slice(0, 16).replace("T", " ")) + " UTC " + pill(an.sha256 === mine ? "PASS" : "FAIL") + ' <a href="https://github.com/w8nwzbf9h5-svg/jisr-launchpad/commits/main/web/poef/anchors.json" target="_blank" rel="noopener">history</a>' : "not yet") + "</dd></div></dl>" +
        '<details><summary>Badge rules</summary><ul class="pf-limits"><li>NOT FINAL: the record is not stored yet.</li><li>DOES NOT MATCH: the hash worked out here differs from the stored one.</li><li>TESTNET · FAILED or another state: the record is intact and shows that state.</li><li>NOT ANCHORED YET: intact, but its hash is not in the public list yet.</li><li>TESTNET RECORD · CONDITIONS OPEN: intact and published, with mandatory conditions still UNKNOWN.</li><li>TESTNET RECORD: intact, published, every mandatory condition PASS or NOT APPLICABLE.</li><li>VERIFIED is never shown on a test network.</li></ul></details>';
    }).catch(function () { el.innerHTML = '<p class="sim-dim">This browser could not work out the hash (it needs a secure page and Web Crypto).</p>'; });
  }

  // ---- certificate of one batch on the test network ----
  function certificate(el, id) {
    el.innerHTML = '<p class="sim-dim">Reading the network and replaying the batch…</p>';
    return get("certificates/" + encodeURIComponent(id)).then(function (c) {
      var ex = c.explorer, link = function (kind, v, t) { return v ? '<a href="' + ex + "/" + kind + "/" + v + '" target="_blank" rel="noopener">' + esc(t) + "</a>" : "–"; }, col = { TESTNET: GOLD, FAILED: RISK, UNKNOWN: DIM, EXPIRED: DIM }[c.state] || DIM;
      var row = function (k, v) { return "<div><dt>" + k + "</dt><dd>" + v + "</dd></div>"; }, mono = function (v) { return v ? '<span class="sim-mono" title="' + esc(v) + '">' + esc(v.slice(0, 18)) + "…" + esc(v.slice(-8)) + "</span>" : "–"; };
      var h = '<div class="pf-cert"><div class="pf-cert-h"><svg aria-hidden="true" width="34" height="45" viewBox="0 0 150 200" fill="none" stroke="' + GOLD + '"><path stroke-width="7" d="M75 5 145 33V110C145 150 105 180 75 195 45 180 5 150 5 110V33Z"/><path stroke-width="6" d="M75 40V145M35 65H115M50 145H100M35 65 20 105H50ZM115 65 100 105H130Z"/></svg><div><div class="pf-cert-t">PoEF batch record</div><div class="sim-dim">' + esc(c.market) + ", batch " + c.batch + ", " + esc(c.network) + '</div></div><span class="pf-state" style="color:' + col + ";border-color:" + col + '">' + esc(c.state) + '</span></div><p class="pf-mean">' + esc(c.state) + ": " + esc(c.state_meaning) + ".</p>";
      h += '<dl class="sim-kv pf-kv">' + row("Network", esc(c.network) + ", chain " + c.chain_id) + row("Contract", link("address", c.contract, short(c.contract)) + " (" + esc(c.contract_version) + ")") + row("Rule set", mono(c.rule_hash)) + row("Orders commitment", mono(c.input_commitment)) + row("Previous state", '<span class="sim-dim">' + esc(c.previous_state_note) + "</span>") +
        row("Allocation commitment", mono(c.resulting_state_commitment)) + row("Settlement", c.settlement ? (c.settlement.price_tick === null ? "no trade" : "price " + fmt(c.settlement.price, 2) + ", " + fmt(c.settlement.volume, 0) + " coins") + (c.settlement.transaction ? ", " + link("tx", c.settlement.transaction, "transaction") + " in block " + fmt(c.settlement.block, 0) : "") : "not settled") +
        row("Method", esc(c.verification_method)) + row("Checked", "at block " + fmt(c.verified_at_block, 0) + (c.verified_at ? ", " + esc(c.verified_at.replace("T", " ").replace(".000Z", " UTC")) : "")) + row("Finality", esc(c.finality)) + row("Proof validity", pill(c.proof_validity)) + row("Data availability", esc(c.data_availability)) + row("Registry", c.registry && c.registry.stored ? "stored " + esc(String(c.registry.stored_at).replace("T", " ").slice(0, 19)) + " UTC, SHA-256 " + mono(c.registry.sha256) + '<span class="pf-what">A stored record is never overwritten. The hash is of its text as stored.</span>' : '<span class="sim-dim">' + esc(c.registry ? c.registry.note : "not stored") + "</span>") + "</dl>";
      if (c.replay) { h += '<h4 style="margin-top:18px">Independent replay, order by order</h4><div class="sim-scroll"><table class="sim-t"><thead><tr><th>Owner</th><th>Side</th><th class="num">Coins</th><th class="num">Limit</th><th class="num">Contract filled</th><th class="num">Replay gives</th><th>Match</th></tr></thead><tbody>';
        c.replay.orders.forEach(function (o) { h += "<tr><td>" + link("address", o.owner, short(o.owner)) + "</td><td>" + (o.side === "buy" ? "Buy" : "Sell") + (o.replaced ? ' <span class="sim-dim">(replaced, left the batch)</span>' : "") + '</td><td class="num">' + fmt(o.lots, 0) + '</td><td class="num">' + (o.limit_tick / 100).toFixed(2) + '</td><td class="num">' + fmt(o.contract_filled, 0) + '</td><td class="num">' + fmt(o.replay_filled, 0) + "</td><td>" + pill(o.match ? "PASS" : "FAIL") + "</td></tr>"; }); h += "</tbody></table></div>"; }
      var names = [["genesis", "Genesis"], ["inclusion", "Inclusion"], ["execution", "Execution"], ["exit", "Exit"], ["solvency", "Solvency"], ["anti_extraction", "Anti-extraction"], ["economic_integrity", "Economic integrity"], ["accountability", "Accountability"]];
      h += '<div id="pfCertCheck" class="pf-check" style="margin-top:14px"><p class="sim-dim">Checking this record in your browser…</p></div>';
      h += '<h4 style="margin-top:18px">The eight proof engines for this batch</h4><ul class="pf-man pf-eng">' + names.map(function (p) { return "<li>" + pill(c.engines[p[0]]) + "<span><b>" + p[1] + "</b>" + (c.engine_notes[p[0]] ? '<span class="pf-what">' + esc(c.engine_notes[p[0]]) + "</span>" : "") + "</span></li>"; }).join("") + "</ul>" + details(c) + '<div id="pfCertFair" style="margin-top:18px"></div><h4 style="margin-top:18px">What this record does not cover</h4><ul class="pf-limits">' + c.known_limitations.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + '</ul><p class="sim-dim" style="margin-top:10px">Record ' + esc(c.id) + ". The same record as data: <a href=\"" + API + "certificates/" + encodeURIComponent(c.id) + '" target="_blank" rel="noopener">open the JSON</a>.</p></div>';
      el.innerHTML = h;
      report(el.querySelector("#pfCertFair"), c.mandatory, [{ name: "This batch", color: GOLD, index: c.fairness_index }], c.fairness_index.note);
      checkRecord(el.querySelector("#pfCertCheck"), c);
      return c;
    }).catch(function () { el.innerHTML = '<p style="color:#e9b3b3">The record could not be read just now: the service or the test network did not answer. Nothing is shown rather than something made up.</p>'; });
  }

  // ---- Landing Pad reserve reports ----
  function reserves(el) {
    el.innerHTML = '<p class="sim-dim">Reading the reserves from the test network…</p>';
    return get("reserves").then(function (j) {
      var list = j.reports.filter(function (r) { return r.symbol !== "LPAD"; }); // a test coin with that ticker would be mistaken for the pump.fun coin, which has no reserve
      if (!list.length) { el.innerHTML = '<p class="sim-dim">No Landing Pad test coin was found.</p>'; return; }
      var h = '<div class="pf-res">';
      list.forEach(function (r) {
        var cover = r.coverage_of_market_cap === null ? null : Math.min(1, r.coverage_of_market_cap), over = r.coverage_of_market_cap !== null && r.coverage_of_market_cap > 1, ratio = r.market_price && r.floor_price ? r.floor_price / r.market_price : null;
        h += '<div class="pf-coin"><div class="pf-coin-h"><b>' + esc(r.symbol || "?") + '</b><span class="sim-dim">' + esc(r.name || "") + "</span>" + pill(r.solvency.status) + '</div><dl class="pf-coin-n"><div><dt>Market price</dt><dd>' + money(r.market_price) + "</dd></div><div><dt>Reserve floor per coin</dt><dd style=\"color:" + GOLD + '">' + money(r.floor_price) + "</dd></div><div><dt>Market cap</dt><dd>" + money(r.market_cap) + "</dd></div><div><dt>Money in reserve</dt><dd>" + money((r.floor_reserve || 0) + (r.premium_reserve || 0)) + "</dd></div></dl>" +
          '<div class="pf-barl"><span>Market cap that is backed by reserve</span><b>' + (cover === null ? "–" : over ? "100%+" : fmt(cover * 100, 1) + "%") + '</b></div><div class="pf-bar" role="img" aria-label="' + (cover === null ? "coverage unknown" : fmt(Math.min(100, r.coverage_of_market_cap * 100), 1) + " percent of the market cap is backed by money in reserve") + '"><i style="width:' + (cover === null ? 0 : Math.max(1.5, cover * 100)).toFixed(1) + '%"></i></div>' +
          '<div class="pf-barl"><span>Floor as a share of the market price</span><b>' + (ratio === null ? "–" : fmt(Math.min(1, ratio) * 100, ratio < 0.01 ? 2 : 1) + "%") + '</b></div><div class="pf-bar gold" role="img" aria-label="' + (ratio === null ? "unknown" : "the floor is " + fmt(Math.min(1, ratio) * 100, 2) + " percent of the market price") + '"><i style="width:' + (ratio === null ? 0 : Math.max(1.5, Math.min(1, ratio) * 100)).toFixed(1) + '%"></i></div>' +
          '<ul class="pf-man pf-tight"><li>' + pill(r.solvency.reserve_integrity) + "<span><b>Reserve integrity</b><span class=\"pf-what\">floor reserve " + money(r.floor_reserve) + " against " + money(r.floor_liability) + " needed to buy back every coin at the floor</span></span></li><li>" + pill(r.solvency.funded_liabilities) + "<span><b>Funded liabilities</b><span class=\"pf-what\">" + (r.accounted_total === null ? "this older market does not report one of its balances, so the sum cannot be checked" : "contract holds " + money(r.held_by_contract) + " against " + money(r.accounted_total) + " it accounts for") + '</span></span></li></ul><div class="sim-dim pf-src">' + esc(r.network) + ", market " + '<a href="https://sepolia.etherscan.io/address/' + r.market + '" target="_blank" rel="noopener">' + short(r.market) + "</a>, block " + fmt(r.read_at_block, 0) + '</div><div class="pf-hist" data-hist="' + esc(r.id) + '"></div></div>';
      });
      el.innerHTML = h + "</div>";
      // market cap against the money in reserve, over the time this service has been recording
      Array.prototype.forEach.call(el.querySelectorAll("[data-hist]"), function (box) {
        get("markets/" + box.getAttribute("data-hist") + "/reserves/history").then(function (hh) {
          var p = hh.points || []; if (p.length < 2) { box.innerHTML = '<p class="pf-note">' + (p.length ? "Recording began " + esc(new Date(p[0].t * 1000).toISOString().slice(0, 16).replace("T", " ")) + " UTC. One point so far; a chart appears with the second (one point an hour at most)." : "No point has been recorded yet.") + "</p>"; return; }
          var W = 300, H = 120, L = 6, R = 78, T = 10, B = 20, t0 = p[0].t, t1 = p[p.length - 1].t, top = Math.max.apply(null, p.map(function (q) { return Math.max(q.market_cap || 0, (q.floor_reserve || 0) + (q.premium_reserve || 0)); })) || 1;
          var x = function (t) { return L + ((t - t0) / Math.max(1, t1 - t0)) * (W - L - R); }, y = function (v) { return T + (1 - v / top) * (H - T - B); }, line = function (f, c) { return '<path d="M' + p.map(function (q) { return x(q.t).toFixed(1) + " " + y(f(q)).toFixed(1); }).join("L") + '" fill="none" stroke="' + c + '" stroke-width="2"/>'; };
          var cap = function (q) { return q.market_cap || 0; }, res = function (q) { return (q.floor_reserve || 0) + (q.premium_reserve || 0); }, last = p[p.length - 1], yc = y(cap(last)), yr = Math.max(y(res(last)), yc + 14);
          box.innerHTML = '<svg role="img" aria-label="Market cap and money in reserve over ' + p.length + " recorded points. Latest: market cap " + money(cap(last)) + ", reserve " + money(res(last)) + '" viewBox="0 0 ' + W + " " + H + '" style="width:100%;height:auto;display:block;margin-top:10px" font-family="Inter, sans-serif"><path d="M' + L + " " + (H - B) + "H" + (W - R) + '" stroke="' + LINE + '"/>' + line(cap, INK) + line(res, GOLD) +
            '<text x="' + (W - R + 6) + '" y="' + (yc + 4).toFixed(1) + '" fill="' + INK + '" font-size="11">Market cap</text><text x="' + (W - R + 6) + '" y="' + (yr + 4).toFixed(1) + '" fill="' + GOLD + '" font-size="11">In reserve</text><text x="' + L + '" y="' + (H - 5) + '" fill="' + DIM + '" font-size="10">' + new Date(t0 * 1000).toISOString().slice(5, 16).replace("T", " ") + '</text><text x="' + (W - R) + '" y="' + (H - 5) + '" text-anchor="end" fill="' + DIM + '" font-size="10">' + new Date(t1 * 1000).toISOString().slice(5, 16).replace("T", " ") + " UTC</text></svg>" +
            '<p class="pf-note">' + p.length + " recorded points since " + new Date(t0 * 1000).toISOString().slice(0, 10) + ". One scale for both lines, in test dollars: the gap between them is the part of the market cap that no money backs.</p>";
        }).catch(function () { box.innerHTML = ""; });
      });
    }).catch(function () { el.innerHTML = '<p style="color:#e9b3b3">The reserves could not be read just now: the service or the test network did not answer. Nothing is shown rather than something made up.</p>'; });
  }

  // ---- calculators: the formulas printed beside them, applied to what the visitor types ----
  function calc(root) {
    var v = function (id) { var x = Number(root.querySelector("#" + id).value); return isFinite(x) ? x : 0; }, put = function (id, html) { root.querySelector("#" + id).innerHTML = html; };
    function run() {
      var C = Math.max(0, v("pfC")), fb = Math.min(100, Math.max(0, v("pfFb"))) / 100, fs = Math.min(100, Math.max(0, v("pfFs"))) / 100, out = C * (1 - fb) * (1 - fs);
      put("pfFeeOut", "You get back <b>" + money(out) + "</b> of " + money(C) + " if the price does not move: <b>" + (C ? fmt((1 - out / C) * 100, 2) : 0) + "%</b> goes to fees. The price must rise <b>" + (out > 0 ? fmt((C / out - 1) * 100, 2) : "–") + "%</b> just to break even.");
      var R = Math.max(0, v("pfR")), S = Math.max(0, v("pfS")), Pm = Math.max(0, v("pfP")), F = S ? R / S : 0;
      put("pfFloorOut", "Reserve floor <b>" + money(F) + "</b> per coin. " + (Pm && S ? "At a market price of " + money(Pm) + " the market cap is " + money(Pm * S) + " and the reserve covers <b>" + fmt(Math.min(100, R / (Pm * S) * 100), 2) + "%</b> of it. A holder who bought at " + money(Pm) + " and could only redeem at the floor would get back <b>" + fmt(Math.min(100, F / Pm * 100), 2) + "%</b>." : "Enter a market price to see the coverage."));
      var q = Math.max(0, v("pfQ")), pa = Math.max(0, v("pfPa")), pr = Math.max(0, v("pfPr")), bond = Math.max(0, v("pfBond")), other = Math.max(0, v("pfOther")), Hh = Math.max(0, q * (pa - pr)), total = Hh + other, pay = total > 0 ? Math.min(Hh, bond * Hh / total) : 0;
      put("pfHarmOut", "Harm <b>" + money(Hh) + "</b> = " + fmt(q, 0) + " × (" + money(pa) + " − " + money(pr) + "). " + (Hh === 0 ? "No harm: the buyer did not pay more than the reference." : "With a bond of " + money(bond) + " and " + money(other) + " of other proven claims, this claim is paid <b>" + money(pay) + "</b>" + (pay < Hh ? ", " + fmt(pay / Hh * 100, 1) + "% of its harm: the bond is shared in proportion and nothing is promised beyond it." : " in full.")));
    }
    root.addEventListener("input", run); run();
  }

  window.PoEFFair = { report: report, radar: radar, certificate: certificate, reserves: reserves, calc: calc, get: get, GOLD: GOLD, INK: INK };

  // ---- the Fairness page ----
  var page = document.getElementById("fairness"); if (!page) return;
  var started = false;
  function start() {
    if (started || page.hidden) return; started = true;
    calc(page); reserves(document.getElementById("pfReserves"));
    var live = document.getElementById("pfLive");
    get("markets/sepolia-poef/fairness").then(function (f) {
      if (!f.fairness_index || f.batch === undefined) { live.innerHTML = '<p class="sim-dim">No batch has been settled on the current test market yet, so there is nothing to measure. Earlier batches are listed below.</p>'; return; }
      document.getElementById("pfLiveTitle").textContent = "Batch " + f.batch + " on Sepolia, measured from the network";
      report(live, f.mandatory, [{ name: "Batch " + f.batch, color: GOLD, index: f.fairness_index }], f.fairness_index.note);
      var a = document.getElementById("pfLiveCert"); a.hidden = false; a.setAttribute("data-cert", f.certificate);
    }).catch(function () { live.innerHTML = '<p style="color:#e9b3b3">The test network could not be read just now. Nothing is shown rather than something made up.</p>'; });
    var when = function (t) { return t ? esc(String(t).replace("T", " ").slice(0, 16)) : "–"; }, share = function (x) { return x == null ? "–" : fmt(x * 100, 0) + "%"; };
    var table = function (rows) { return '<div class="sim-scroll"><table class="sim-t"><thead><tr><th>Batch</th><th>Settled, UTC</th><th class="num">Price</th><th class="num">Coins</th><th class="num">Fairness index</th><th class="num">Wallets</th><th class="num">Largest buyer</th><th class="num">Largest seller</th><th>Record</th></tr></thead><tbody>' + rows.map(function (b) {
      return "<tr><td>Batch " + b.batch + (b.state === "EXPIRED" ? ' <span class="sim-dim">expired</span>' : "") + "</td><td>" + when(b.time) + '</td><td class="num">' + (b.volume ? (b.price_tick != null ? (b.price_tick / 100).toFixed(2) : fmt(b.price, 2)) : "no trade") + '</td><td class="num">' + fmt(b.volume || 0, 0) + '</td><td class="num">' + (b.recorded ? (b.efi == null ? "–" : b.efi) : '<span class="sim-dim">not recorded yet</span>') + '</td><td class="num">' + (b.recorded ? b.wallets : "–") + '</td><td class="num">' + (b.recorded ? share(b.top_buy) : "–") + '</td><td class="num">' + (b.recorded ? share(b.top_sell) : "–") + '</td><td><button type="button" class="sim-b quiet pf-small" data-cert="' + esc(b.certificate) + '">Open the record</button></td></tr>'; }).join("") + "</tbody></table></div>"; };
    // the fairness index of each recorded batch, oldest to newest
    var timeline = function (rows) { var pts = rows.filter(function (r) { return r.recorded && r.efi != null; }).reverse(); if (!pts.length) return "";
      var W = 720, H = 190, L = 40, R = 16, T = 12, B = 34, n = pts.length, x = function (i) { return n === 1 ? (L + W - R) / 2 : L + (i / (n - 1)) * (W - L - R); }, y = function (v) { return T + (1 - v / 100) * (H - T - B); }, o = "";
      [0, 50, 100].forEach(function (v) { o += '<path d="M' + L + " " + y(v).toFixed(1) + "H" + (W - R) + '" stroke="' + LINE + '"/><text x="' + (L - 6) + '" y="' + (y(v) + 4).toFixed(1) + '" text-anchor="end" fill="' + DIM + '" font-size="11">' + v + "</text>"; });
      if (n > 1) o += '<path d="M' + pts.map(function (p, i) { return x(i).toFixed(1) + " " + y(p.efi).toFixed(1); }).join("L") + '" fill="none" stroke="' + GOLD + '" stroke-width="2"/>';
      pts.forEach(function (p, i) { o += '<circle class="pf-hit" tabindex="0" cx="' + x(i).toFixed(1) + '" cy="' + y(p.efi).toFixed(1) + '" r="5" fill="' + GOLD + '" stroke="#15263a" stroke-width="2"><title>Batch ' + p.batch + ", " + when(p.time) + " UTC: fairness index " + p.efi + " of 100, " + p.measured + " of 6 dimensions measured</title></circle>"; if (n <= 12 || i === 0 || i === n - 1) o += '<text x="' + x(i).toFixed(1) + '" y="' + (H - 12) + '" text-anchor="middle" fill="' + DIM + '" font-size="11">' + p.batch + "</text>"; });
      return '<svg role="img" aria-label="Fairness index of each recorded batch, oldest to newest: ' + pts.map(function (p) { return "batch " + p.batch + " " + p.efi; }).join(", ") + '" viewBox="0 0 ' + W + " " + H + '" style="width:100%;max-width:760px;height:auto;display:block" font-family="Inter, sans-serif">' + o + '</svg><p class="sim-dim" style="margin:2px 0 12px;font-size:13px">Fairness index of each recorded batch, by batch number, oldest on the left. A batch that follows the rules scores at or near 100 by design; a lower point would mark a settlement that deviated.</p>'; };
    var history = function (id, el, empty) { return get("markets/" + id + "/history").then(function (h) {
      var rows = (h.settled_batches || []).concat(h.expired_batches || []).slice(0, 14); if (!rows.length) { el.innerHTML = '<p class="sim-dim">' + empty + "</p>"; return; }
      el.innerHTML = timeline(h.settled_batches || []) + table(rows) + '<p class="pf-note">' + esc(h.note || "") + "</p>";
    }).catch(function () { el.innerHTML = '<p class="sim-dim">The history could not be read just now.</p>'; }); };
    history("sepolia-poef", document.getElementById("pfHistory"), "No batch has been settled on the current test market yet.");
    if (document.getElementById("pfHistoryOld")) history("sepolia-poef-1", document.getElementById("pfHistoryOld"), "No batch was settled there.");
    // genesis and bond of the current market
    var checks = function (list) { return '<ul class="pf-man pf-tight">' + list.map(function (k) { return "<li>" + pill(k.status) + "<span><b>" + esc(k.key.replace(/_/g, " ")) + '</b><span class="pf-what">' + esc(k.detail) + "</span></span></li>"; }).join("") + "</ul>"; };
    var g = document.getElementById("pfGenesis"); if (g) get("markets/sepolia-poef/genesis").then(function (r) { g.innerHTML = '<p style="margin:0 0 10px">' + pill(r.status) + " &nbsp;Contract " + esc(short(r.contract)) + ", deployed in block " + fmt(r.deploy_block, 0) + ".</p>" + checks(r.checks) + '<p class="pf-note">' + esc(r.scope) + "</p>"; }).catch(function () { g.innerHTML = '<p class="sim-dim">The genesis record could not be read just now.</p>'; });
    var bd = document.getElementById("pfBond"); if (bd) get("markets/sepolia-poef/accountability").then(function (r) {
      if (!r.address || r.free === undefined) { bd.innerHTML = '<p class="sim-dim">' + esc(r.reason || "The bond could not be read just now.") + "</p>"; return; }
      bd.innerHTML = '<dl class="pf-coin-n" style="grid-template-columns:repeat(auto-fit,minmax(150px,1fr))"><div><dt>In the bond, free</dt><dd style="color:' + GOLD + '">' + money(r.free) + "</dd></div><div><dt>Set aside for proven failures</dt><dd>" + money(r.set_aside) + "</dd></div><div><dt>Pays</dt><dd>" + (r.rate_bps / 100) + "% of a missed trade</dd></div><div><dt>Operator</dt><dd>" + esc(short(r.operator)) + '</dd></div></dl><p style="margin:0">' + esc(r.promise) + '</p><p class="pf-note">Test dollars with no value. The operator here is the project\'s own test address, so this shows the mechanism working, not an independent guarantee. ' + (r.exit_announced_until ? "The operator has announced an exit: the promise ends " + when(r.exit_announced_until) + " UTC." : "No exit has been announced.") + "</p>";
    }).catch(function () { bd.innerHTML = '<p class="sim-dim">The bond could not be read just now.</p>'; });
    // one wallet's orders across the recorded batches
    var wIn = document.getElementById("pfWallet"), wOut = document.getElementById("pfWalletOut"), wGo = document.getElementById("pfWalletGo");
    var look = function () { var a = wIn.value.trim(); if (!/^0x[0-9a-fA-F]{40}$/.test(a)) { wOut.innerHTML = '<p style="color:#e9b3b3">That is not a wallet address: it should be 0x followed by 40 letters and digits.</p>'; return; }
      wOut.innerHTML = '<p class="sim-dim">Looking through the recorded batches…</p>';
      get("wallets/" + a).then(function (w) { if (!w.orders.length) { wOut.innerHTML = '<p class="sim-dim">No order from this wallet is in a recorded batch. A batch is recorded once it is final.</p>'; return; }
        wOut.innerHTML = "<p>" + w.orders.length + (w.orders.length === 1 ? " order in " : " orders in ") + w.batches + (w.batches === 1 ? " batch" : " batches") + ": bought " + fmt(w.bought, 0) + " coins, sold " + fmt(w.sold, 0) + "; " + w.unfilled_orders + ' not filled.</p><div class="sim-scroll"><table class="sim-t"><thead><tr><th>Batch</th><th>Settled, UTC</th><th>Side</th><th class="num">Coins</th><th class="num">Limit</th><th class="num">Filled</th><th class="num">Price</th><th>Record</th></tr></thead><tbody>' + w.orders.map(function (o) {
          return "<tr><td>" + esc(o.market_id.replace("sepolia-", "")) + ", batch " + o.batch + "</td><td>" + when(o.time) + "</td><td>" + (o.side === "buy" ? "Buy" : "Sell") + (o.replaced ? ' <span class="sim-dim">(replaced)</span>' : "") + '</td><td class="num">' + fmt(o.lots, 0) + '</td><td class="num">' + (o.limit_tick / 100).toFixed(2) + '</td><td class="num">' + fmt(o.filled, 0) + '</td><td class="num">' + (o.price == null ? "–" : fmt(o.price, 2)) + '</td><td><button type="button" class="sim-b quiet pf-small" data-cert="' + esc(o.certificate) + '">Open</button></td></tr>'; }).join("") + "</tbody></table></div>"; })
        .catch(function () { wOut.innerHTML = '<p class="sim-dim">The registry could not be read just now.</p>'; }); };
    if (wGo) { wGo.addEventListener("click", look); wIn.addEventListener("keydown", function (e) { if (e.key === "Enter") look(); }); }
  }
  page.addEventListener("click", function (ev) { var b = ev.target.closest && ev.target.closest("[data-cert]"); if (!b) return; var box = document.getElementById("pfCertBox"); box.hidden = false; certificate(document.getElementById("pfCert"), b.getAttribute("data-cert")); box.scrollIntoView({ block: "start" }); });
  window.addEventListener("hashchange", function () { setTimeout(start, 0); });
  setTimeout(start, 0);
})();
