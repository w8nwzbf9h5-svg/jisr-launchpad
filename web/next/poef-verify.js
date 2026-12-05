/* The public record ledger on the PoEF page (Verify): every anchored record, hashed in this browser and compared
   with the stored hash and the public list, plus a check of any record by id. Uses ../poef-io/sdk/poef.js. */
(function () {
  "use strict";
  var tb = document.querySelector("#pvLedger tbody"); if (!tb || !window.PoEF) return;
  var poef = PoEF.client(), started = false;
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var col = function (b) { return b === "VERIFIED" ? "#55d6ab" : b === "TESTNET RECORD" ? "#d4b570" : b === "DOES NOT MATCH" || b === "FAILED" ? "#ff8a7a" : "#9fb2c8"; };
  var pill = function (b) { return '<span class="pf-pill" style="color:' + col(b) + ";border-color:" + col(b) + '">' + esc(b) + "</span>"; };
  var short = function (h) { return h ? h.slice(0, 18) + "…" + h.slice(-8) : "–"; };
  function ledger() {
    if (started) return; started = true;
    poef.anchors().then(function (a) {
      var list = (a.records || []).slice().reverse();
      if (!list.length) { tb.innerHTML = '<tr><td colspan="4" class="sim-dim">No record is in the public list yet.</td></tr>'; return; }
      tb.innerHTML = list.map(function (r, i) { return '<tr id="pv' + i + '"><td><a href="#verify" data-pv="' + esc(r.id) + '" style="color:#e4edf7">' + esc(r.id) + '</a></td><td class="sim-mono">checking…</td><td>' + esc(String(r.anchored_at || "").slice(0, 10)) + "</td><td>" + pill("CHECKING") + "</td></tr>"; }).join("");
      var i = 0;
      (function next() { if (i >= list.length) return; var k = i++, row = document.getElementById("pv" + k);
        poef.certificate(list[k].id).then(function (rec) { return PoEF.checkRecord(rec, a); }).then(function (res) { row.children[1].textContent = short(res.hash); row.children[1].title = res.hash; row.children[3].innerHTML = pill(res.badge); },
          function () { row.children[1].textContent = "the service did not answer"; row.children[3].innerHTML = pill("UNKNOWN"); }).then(next); })();
    });
  }
  function one(id) {
    var out = document.getElementById("pvOut"); out.innerHTML = '<p class="sim-dim">Reading the record and working out its hash…</p>';
    poef.check(id).then(function (r) {
      out.innerHTML = '<div style="border:1px solid #2c4566;border-radius:10px;padding:16px;background:#0b1422"><p style="margin:0 0 8px">' + pill(r.badge) + ' <b style="margin-left:8px">' + esc(r.id) + "</b> · state " + esc(r.state) + "</p>" +
        '<p class="sim-mono" style="margin:0 0 4px;word-break:break-all">Worked out here: ' + esc(r.hash) + "</p>" +
        '<p class="sim-mono" style="margin:0 0 4px;word-break:break-all">Stored with the record: ' + esc(r.storedHash || "none") + (r.hashMatches ? " (matches)" : " (does not match)") + "</p>" +
        '<p class="sim-dim" style="margin:0">' + (r.anchored ? "In the public list since " + esc(String(r.anchoredAt).slice(0, 16).replace("T", " ")) + " UTC." : "Not in the public list yet.") + ' <a href="https://landingpad.fun/poef-api/v1/certificates/' + encodeURIComponent(r.id) + '" target="_blank" rel="noopener" style="color:#d4b570">The record as JSON</a></p></div>';
    }, function () { out.innerHTML = '<p class="sim-dim">No record found for that id. Ids look like sepolia-poef-2-8 or solana-poef-1-0.</p>'; });
  }
  document.getElementById("pvForm").addEventListener("submit", function (e) { e.preventDefault(); var id = document.getElementById("pvId").value.trim(); if (id) one(id); });
  tb.addEventListener("click", function (e) { var a = e.target.closest && e.target.closest("[data-pv]"); if (!a) return; e.preventDefault(); document.getElementById("pvId").value = a.getAttribute("data-pv"); one(a.getAttribute("data-pv")); });
  // the live card: the latest settled Sepolia batch, its stored record and the eight engines
  var liveDone = false;
  function live() {
    var box = document.getElementById("pvLive"); if (!box || liveDone) return; liveDone = true;
    var API = "https://landingpad.fun/poef-api/v1/", get = function (p) { return fetch(API + p).then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }); };
    get("markets/sepolia-poef-2/engines").then(function (e) {
      return Promise.all([e, get("certificates/" + encodeURIComponent(e.certificate)), get("markets/sepolia-poef-2/extraction?batch=" + e.batch), get("markets/sepolia-poef-2/solvency")]);
    }).then(function (a) {
      var e = a[0], c = a[1], ex = a[2], so = a[3], en = e.engines || {};
      var st = { genesis: en.genesis && en.genesis.status, inclusion: en.inclusion && en.inclusion.status, execution: en.execution && en.execution.status, exit: en.exit && en.exit.status,
        solvency: so && so.status, anti_extraction: ex && ex.status, economic_integrity: en.economic_integrity && en.economic_integrity.status, accountability: en.accountability && en.accountability.status };
      var names = [["execution", "Execution"], ["economic_integrity", "Economic integrity"], ["genesis", "Genesis"], ["inclusion", "Inclusion"], ["exit", "Exit"], ["solvency", "Solvency"], ["anti_extraction", "Anti-extraction"], ["accountability", "Accountability"]];
      var colr = function (v) { return v === "PASS" ? "#55d6ab" : v === "FAIL" ? "#ff8a7a" : "#9fb2c8"; };
      var cell = function (k, v) { return '<dt style="color:#9fb2c8">' + k + '</dt><dd style="margin:0;font-family:ui-monospace,Menlo,monospace;overflow-wrap:anywhere">' + v + "</dd>"; };
      var sh = function (h) { return h ? esc(String(h).slice(0, 16)) + "…" + esc(String(h).slice(-8)) : "–"; };
      var stl = c.settlement || {};
      box.innerHTML = '<div style="display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;align-items:baseline"><h3 style="margin:0;font-size:19px;font-weight:600">Batch record, ' + esc(c.market || "tCOIN / tUSD") + ", batch " + esc(c.batch) + "</h3>" + pill(c.state === "TESTNET" ? "TESTNET RECORD" : c.state) + "</div>" +
        '<dl style="margin:16px 0 0;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 16px;font-size:14px">' +
        cell("Network", esc(c.network)) + cell("Settled", stl.volume ? esc(stl.volume) + " coins at " + esc(Number(stl.price).toFixed(2)) : "no trade") +
        cell("Rule set", sh(c.rule_hash)) + cell("Accepted orders", sh(c.input_commitment)) + cell("Allocation", sh(c.resulting_state_commitment)) + cell("Finality", esc(String(c.finality || "").split(":")[0])) +
        cell("Stored hash", c.registry && c.registry.sha256 ? sh(c.registry.sha256) : "not stored yet") + cell("Method", "Independent replay") + "</dl>" +
        '<ul style="list-style:none;margin:16px 0 0;padding:16px 0 0;border-top:1px solid #2c4566;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px 16px;font-size:14px">' +
        names.map(function (n) { var v = st[n[0]] || "UNKNOWN"; return '<li style="display:flex;justify-content:space-between;gap:8px"><span>' + n[1] + '</span><strong style="color:' + colr(v) + ';font-weight:600">' + esc(v) + "</strong></li>"; }).join("") + "</ul>" +
        '<p class="sim-dim" style="margin:14px 0 0;font-size:13px">Read live from the PoEF service. Accountability is NOT APPLICABLE when a batch settled: a settlement that breaks the rules cannot settle, so there is nothing to compensate. <a href="#verify" data-pv="' + esc(c.id) + '" style="color:#d4b570">Check this record\'s hash</a></p>';
    }).catch(function () { box.innerHTML = '<p class="sim-dim" style="margin:0">The PoEF service did not answer. Reload to try again.</p>'; liveDone = false; });
  }
  document.getElementById("pvLive") && document.getElementById("pvLive").addEventListener("click", function (e) { var a = e.target.closest && e.target.closest("[data-pv]"); if (!a) return; e.preventDefault(); document.getElementById("pvId").value = a.getAttribute("data-pv"); one(a.getAttribute("data-pv")); });
  function maybe() { if (document.body.dataset.page === "verify") { ledger(); live(); } }
  window.addEventListener("hashchange", function () { setTimeout(maybe, 0); }); maybe();
})();
