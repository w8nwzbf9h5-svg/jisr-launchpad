/* The public record ledger on the PoEF page (Verify): every anchored record, hashed in this browser and compared
   with the stored hash and the public list, plus a check of any record by id. Uses poef-io/sdk/poef.js. */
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
  function maybe() { if (document.body.dataset.page === "verify") ledger(); }
  window.addEventListener("hashchange", function () { setTimeout(maybe, 0); }); maybe();
})();
