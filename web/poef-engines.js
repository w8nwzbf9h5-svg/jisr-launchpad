/* The engines board, page side. For one batch of the Sepolia test market it asks the PoEF service what each of the
   eight engines checked and shows the answers as they are: PASS, FAIL, UNKNOWN or not applicable, with the checks
   behind each and what the engine does not cover. Nothing is worked out or invented here; an answer that could not
   be read is shown as UNKNOWN. */
(function () {
  "use strict";
  var grid = document.getElementById("enGrid"), F = window.PoEFFair;
  if (!grid || !F) return;
  var MAIN = "sepolia-poef", DEMO = "sepolia-poef-2-demo";
  var GREEN = "#55d6ab", RISK = "#cf6666", DIM = "#9fb2c8", GOLD = F.GOLD;
  var COLOR = { PASS: GREEN, FAIL: RISK, UNKNOWN: DIM, "NOT APPLICABLE": DIM };
  var WORD = { PASS: "PASS", FAIL: "FAIL", UNKNOWN: "UNKNOWN", "NOT APPLICABLE": "N/A" };
  var NAMES = [["genesis", "Genesis"], ["inclusion", "Inclusion"], ["execution", "Execution"], ["exit", "Exit"], ["solvency", "Solvency"], ["anti_extraction", "Anti-Extraction"], ["economic_integrity", "Economic Integrity"], ["accountability", "Accountability"]];
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var money = function (x) { return x === null || x === undefined ? "–" : Number(x).toLocaleString("en-US", { maximumFractionDigits: 2 }) + " tUSD"; };
  var pill = function (s) { return '<span class="pf-pill" style="color:' + (COLOR[s] || DIM) + ";border-color:" + (COLOR[s] || DIM) + '">' + (WORD[s] || esc(s)) + "</span>"; };
  var label = function (k) { var t = String(k).replace(/_/g, " "); return t.charAt(0).toUpperCase() + t.slice(1); };
  var sel = document.getElementById("enBatch"), run = document.getElementById("enRun"), sum = document.getElementById("enSum"), strip = document.getElementById("enStrip");
  var card = function (k) { return grid.querySelector('[data-engine="' + k + '"]'); };
  var unknown = function (why) { return { status: "UNKNOWN", reason: why, checks: [] }; };
  var soft = function (p, why) { return p.then(function (r) { return r; }, function () { return unknown(why); }); };

  function checks(list) {
    return (list || []).map(function (c) { return "<li>" + pill(c.status) + "<span>" + esc(label(c.key)) + (c.detail ? '<span class="pf-what">' + esc(c.detail) + "</span>" : "") + "</span></li>"; }).join("");
  }
  function paint(k, r, extra) {
    var el = card(k); if (!el) return;
    var st = el.querySelector(".en-st"), ul = el.querySelector(".en-checks"), ex = el.querySelector(".en-extra"), sc = el.querySelector(".en-scope");
    el.dataset.status = r.status; el.classList.remove("en-wait");
    st.innerHTML = pill(r.status);
    var rows = checks(r.checks);
    if (r.reason) rows = "<li>" + pill(r.status) + "<span>" + esc(label(r.reason)) + "</span></li>" + rows;
    ul.innerHTML = rows; ul.hidden = !rows;
    ex.innerHTML = extra || ""; ex.hidden = !extra;
    if (r.scope) sc.textContent = "Scope: " + r.scope;
  }
  function waiting() {
    NAMES.forEach(function (n) { var el = card(n[0]); if (!el) return; el.classList.add("en-wait"); delete el.dataset.status; el.querySelector(".en-st").innerHTML = '<span class="pf-pill" style="color:' + DIM + ";border-color:" + DIM + '">Checking</span>'; });
    strip.innerHTML = "";
  }
  function summary(res, what) {
    var n = { PASS: 0, FAIL: 0, UNKNOWN: 0, "NOT APPLICABLE": 0 };
    NAMES.forEach(function (x) { var s = res[x[0]] ? res[x[0]].status : "UNKNOWN"; n[s in n ? s : "UNKNOWN"]++; });
    strip.innerHTML = NAMES.map(function (x) { var s = res[x[0]] ? res[x[0]].status : "UNKNOWN"; return '<a href="#en-' + x[0] + '" style="border-color:' + (COLOR[s] || DIM) + '"><i style="background:' + (COLOR[s] || DIM) + '"></i>' + x[1] + " <b style=\"color:" + (COLOR[s] || DIM) + '">' + (WORD[s] || s) + "</b></a>"; }).join("");
    var parts = [n.PASS + " of 8 engines passed what they checked"];
    if (n.FAIL) parts.push(n.FAIL + " failed");
    if (n.UNKNOWN) parts.push(n.UNKNOWN + " could not be decided");
    if (n["NOT APPLICABLE"]) parts.push(n["NOT APPLICABLE"] + (n["NOT APPLICABLE"] === 1 ? " does" : " do") + " not apply to this batch");
    sum.innerHTML = "<b>" + esc(what) + ":</b> " + parts.join(", ") + '. <span class="sim-dim">Read ' + new Date().toISOString().slice(11, 19) + " UTC from the Sepolia test network.</span>";
  }

  var demoExpired = null, busy = false;
  function go() {
    var v = sel.value; if (!v || busy) return;
    var id = v.split(":")[0], batch = Number(v.split(":")[1]), what = sel.options[sel.selectedIndex].textContent;
    busy = true; run.disabled = true; waiting(); sum.textContent = "Reading the test network and running the eight engines…";
    var base = "markets/" + id + "/";
    // the genesis record first: the service keeps it and the engines read it from there
    var six = F.get(base + "genesis").catch(function () { return null; }).then(function () { return F.get(base + "engines?batch=" + batch); });
    var ext = soft(F.get(base + "extraction?batch=" + batch), "the service did not answer for this engine just now");
    var sol = soft(F.get(base + "solvency"), "the service did not answer for this engine just now");
    var bond = F.get(base + "accountability").catch(function () { return null; });
    var coins = F.get("reserves").catch(function () { return null; });
    var shown = id !== DEMO && demoExpired !== null ? F.get("markets/" + DEMO + "/engines?batch=" + demoExpired).catch(function () { return null; }) : Promise.resolve(null);
    Promise.all([six, ext, sol, bond, coins, shown]).then(function (a) {
      var e = a[0].engines || {}, res = {};
      ["genesis", "inclusion", "execution", "exit", "economic_integrity", "accountability"].forEach(function (k) { res[k] = e[k] || unknown("the service returned nothing for this engine"); });
      res.anti_extraction = a[1]; res.solvency = a[2];
      // solvency: the market's own holdings, plus the Landing Pad reserve reports the service reads
      var solX = a[2].batches_summed != null ? "Summed over " + a[2].batches_summed + " batches with orders; " + (a[2].orders_not_yet_claimed || 0) + " orders not yet claimed." : "";
      if (a[4] && a[4].reports) { var reps = a[4].reports.filter(function (r) { return r.symbol !== "LPAD"; }), ok = reps.filter(function (r) { return r.solvency && r.solvency.status === "PASS"; }).length; if (reps.length) solX += (solX ? "<br>" : "") + "Landing Pad test coins read by the same engine: " + ok + " of " + reps.length + ' pass both reserve conditions. <a href="#fairness">See each coin</a>'; }
      // anti-extraction: the first-come book comparison in plain words
      var extX = a[1].first_come_book && a[1].first_come_book.note ? esc(a[1].first_come_book.note) + (a[1].first_come_book.front_runner_gain ? " Here: " + money(a[1].first_come_book.front_runner_gain) + "." : "") : "";
      // accountability: the bond behind this market, and the engine at work on a batch that was left to expire
      var accX = "", acc = res.accountability;
      if (acc.harm != null) accX += "Owed for the missed trade: " + money(acc.harm) + ". Set aside from the bond: " + money(acc.set_aside) + ".";
      if (a[3] && a[3].free !== undefined) accX += (accX ? "<br>" : "") + "Bond behind this market: " + money(a[3].free) + " free, " + money(a[3].set_aside) + " set aside for proven failures.";
      var d = a[5] && a[5].engines && a[5].engines.accountability;
      if (d && d.status === "PASS") accX += (accX ? "<br>" : "") + '<span style="color:' + GREEN + '">The engine at work:</span> batch ' + demoExpired + " of the demonstration market could have traded and was left to expire. The failure was proven from the market's own state" + (d.harm != null ? " and " + money(d.harm) + " was set aside from its bond for the missed trade" : "") + '. <button type="button" class="en-link" data-go="' + DEMO + ":" + demoExpired + '">Run the engines on that batch</button>';
      paint("genesis", res.genesis); paint("inclusion", res.inclusion); paint("execution", res.execution); paint("exit", res.exit);
      paint("solvency", res.solvency, solX); paint("anti_extraction", res.anti_extraction, extX); paint("economic_integrity", res.economic_integrity); paint("accountability", acc, accX);
      summary(res, what);
      var cert = document.getElementById("enCert"); if (cert) { cert.hidden = !a[0].certificate; if (a[0].certificate) cert.innerHTML = 'The full record of this batch, with every order and its SHA-256, is certificate <b>' + esc(a[0].certificate) + '</b>. <a href="#fairness">Open the Fairness page</a>'; }
    }).catch(function () {
      NAMES.forEach(function (n) { paint(n[0], unknown("the service did not answer just now, so nothing is claimed")); });
      sum.textContent = "The PoEF service did not answer just now. Nothing is shown as passed. Try again in a minute.";
    }).then(function () { busy = false; run.disabled = false; });
  }

  function option(id, b, text) { var o = document.createElement("option"); o.value = id + ":" + b; o.textContent = text; sel.appendChild(o); }
  function start() {
    var none = function () { return { settled_batches: [], expired_batches: [] }; };
    Promise.all([F.get("markets/" + MAIN + "/history").catch(none), F.get("markets/" + DEMO + "/history").catch(none)]).then(function (h) {
      sel.innerHTML = "";
      (h[0].settled_batches || []).forEach(function (b) { option(MAIN, b.batch, "Batch " + b.batch + ", settled" + (b.price != null ? " at " + Number(b.price).toFixed(2) : "") + (b.orders ? ", " + b.orders + " orders" : "")); });
      (h[0].expired_batches || []).forEach(function (b) { option(MAIN, b.batch, "Batch " + b.batch + ", left to expire"); });
      (h[1].expired_batches || []).forEach(function (b) { if (demoExpired === null) demoExpired = b.batch; option(DEMO, b.batch, "Demonstration market, batch " + b.batch + ", left to expire"); });
      (h[1].settled_batches || []).forEach(function (b) { option(DEMO, b.batch, "Demonstration market, batch " + b.batch + ", settled" + (b.price != null ? " at " + Number(b.price).toFixed(2) : "")); });
      if (!sel.options.length) { sum.textContent = "No batch has been settled on the test market yet, so there is nothing for the engines to check. Place orders on the Testnet page and come back."; run.disabled = true; NAMES.forEach(function (n) { paint(n[0], unknown("no batch to check yet")); }); return; }
      sel.disabled = false; go();
    });
  }
  sel.addEventListener("change", go);
  run.addEventListener("click", go);
  grid.addEventListener("click", function (e) { var b = e.target.closest && e.target.closest("[data-go]"); if (!b) return; sel.value = b.getAttribute("data-go"); go(); document.getElementById("engines").scrollIntoView({ block: "start" }); });
  strip.addEventListener("click", function (e) { var a = e.target.closest && e.target.closest("a"); if (!a) return; e.preventDefault(); var t = document.getElementById(a.getAttribute("href").slice(1)); if (t) { t.scrollIntoView({ block: "center" }); t.classList.add("en-flash"); setTimeout(function () { t.classList.remove("en-flash"); }, 1200); } });
  // run when the page is first shown, not before: the board reads the network
  var started = false, sec = document.getElementById("engines");
  function maybe() { if (!started && !sec.hidden) { started = true; start(); } }
  window.addEventListener("hashchange", function () { setTimeout(maybe, 0); });
  window.addEventListener("load", function () { setTimeout(maybe, 0); });
  setTimeout(maybe, 0);
})();
