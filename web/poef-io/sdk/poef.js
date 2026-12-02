/*! PoEF client 0.1.0 — a read-only client for the public PoEF service (https://landingpad.fun/poef-api/v1).
 * Copyright 2026 Landing Pad. Free to use for reading and checking PoEF records; the PoEF study, its method and
 * the service itself are proprietary and are not part of this file.
 *
 * Works in browsers (window.PoEF) and in Node 18+ (require). No dependencies.
 *
 * The one rule this client keeps: a record that is missing, does not match, or is not final is reported as such,
 * never as a pass. No record from the service is VERIFIED today: that needs an independent audit and a live network.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.PoEF = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  var VERSION = "0.1.0";
  var DEFAULT_BASE = "https://landingpad.fun/poef-api/v1";
  var DEFAULT_ANCHORS = "https://landingpad.fun/poef/anchors.json";

  function client(opts) {
    opts = opts || {};
    var base = String(opts.baseUrl || DEFAULT_BASE).replace(/\/+$/, "");
    var anchorsUrl = opts.anchorsUrl || DEFAULT_ANCHORS;
    var timeout = opts.timeoutMs || 15000;
    var f = opts.fetch || (typeof fetch === "function" ? fetch.bind(typeof self !== "undefined" ? self : globalThis) : null);
    if (!f) throw new Error("PoEF client needs fetch (a browser, or Node 18 or newer)");

    function call(path, init) {
      var ctl = typeof AbortController === "function" ? new AbortController() : null;
      var timer = setTimeout(function () { if (ctl) ctl.abort(); }, timeout);
      return f(base + path, Object.assign({}, init || {}, ctl ? { signal: ctl.signal } : {})).then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          clearTimeout(timer);
          if (!r.ok) { var e = new Error((j && (j.detail || j.error)) || "HTTP " + r.status); e.status = r.status; e.body = j; throw e; }
          return j;
        });
      }, function (e) { clearTimeout(timer); throw e; });
    }
    var q = function (batch) { return batch === undefined || batch === null ? "" : "?batch=" + encodeURIComponent(batch); };
    var id = encodeURIComponent;

    var api = {
      version: VERSION,
      baseUrl: base,
      /** The list of routes and states the service answers. */
      routes: function () { return call(""); },
      health: function () { return call("/health"); },
      /** Markets the service reports on (test networks). */
      markets: function () { return call("/markets"); },
      market: function (m) {
        return {
          state: function () { return call("/markets/" + id(m) + "/state"); },
          history: function () { return call("/markets/" + id(m) + "/history"); },
          fairness: function (batch) { return call("/markets/" + id(m) + "/fairness" + q(batch)); },
          engines: function (batch) { return call("/markets/" + id(m) + "/engines" + q(batch)); },
          extraction: function (batch) { return call("/markets/" + id(m) + "/extraction" + q(batch)); },
          solvency: function () { return call("/markets/" + id(m) + "/solvency"); },
          genesis: function () { return call("/markets/" + id(m) + "/genesis"); },
          accountability: function () { return call("/markets/" + id(m) + "/accountability"); },
          reserves: function () { return call("/markets/" + id(m) + "/reserves"); },
          reservesHistory: function () { return call("/markets/" + id(m) + "/reserves/history"); }
        };
      },
      /** Reserve reports of recent Landing Pad test coins. */
      reserves: function () { return call("/reserves"); },
      /** Every order a wallet placed in the recorded batches. */
      wallet: function (address) { return call("/wallets/" + id(address)); },
      /** The stored record of one batch, with an independent replay. */
      certificate: function (recordId) { return call("/certificates/" + id(recordId)); },
      proof: function (recordId) { return call("/proofs/" + id(recordId)); },
      /** Check a settlement you supply against the reference rules. */
      verify: function (payload) { return call("/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) }); },
      /** The public, append-only list of record hashes. */
      anchors: function () {
        return f(anchorsUrl, { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : { records: [] }; }, function () { return { records: [] }; });
      },
      /** Fetch a record and check it: hash worked out here, against the stored hash and the public list. */
      check: function (recordId) {
        return Promise.all([api.certificate(recordId), api.anchors()]).then(function (a) { return checkRecord(a[0], a[1]); });
      }
    };
    return api;
  }

  /* SHA-256 of a text, as 0x-prefixed hex: Web Crypto in browsers, the crypto module in Node. */
  function sha256Hex(text) {
    var g = typeof globalThis !== "undefined" ? globalThis : self;
    if (g.crypto && g.crypto.subtle && typeof TextEncoder === "function") {
      return g.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)).then(function (d) {
        return "0x" + Array.prototype.map.call(new Uint8Array(d), function (b) { return ("0" + b.toString(16)).slice(-2); }).join("");
      });
    }
    // eslint-disable-next-line no-undef
    return Promise.resolve("0x" + require("crypto").createHash("sha256").update(text, "utf8").digest("hex"));
  }

  /* The hash of a record is the SHA-256 of its JSON text without the "registry" field. */
  function recordHash(record) {
    var copy = {};
    Object.keys(record).forEach(function (k) { if (k !== "registry") copy[k] = record[k]; });
    return sha256Hex(JSON.stringify(copy));
  }

  /* Badge of a record. Order matters: the first condition that holds decides. VERIFIED is shown only for a record
     whose own state is VERIFIED, whose hash matches and which is in the public list. */
  function checkRecord(record, anchors) {
    return recordHash(record).then(function (mine) {
      var stored = record.registry && record.registry.sha256;
      var hashOk = !!stored && stored === mine;
      var listed = ((anchors && anchors.records) || []).filter(function (r) { return r.id === record.id; })[0] || null;
      var anchored = !!listed && listed.sha256 === mine;
      var badge;
      if (!stored) badge = "NOT FINAL";
      else if (!hashOk || (listed && !anchored)) badge = "DOES NOT MATCH";
      else if (record.state === "FAILED") badge = "FAILED";
      else if (!anchored) badge = "NOT ANCHORED YET";
      else if (record.state === "VERIFIED") badge = "VERIFIED";
      else if (record.state === "TESTNET") badge = "TESTNET RECORD";
      else badge = String(record.state || "UNKNOWN");
      return { id: record.id, state: record.state, badge: badge, pass: badge === "VERIFIED", hash: mine, storedHash: stored || null, hashMatches: hashOk,
        anchored: anchored, anchoredAt: listed ? listed.anchored_at : null };
    });
  }

  /* What an application shows for a check result. "Powered by PoEF" only for a VERIFIED record. */
  function display(result) {
    if (!result) return { badge: "PoEF integration in development", status: "UNKNOWN", text: "Verification unavailable" };
    if (result.pass) return { badge: "Powered by PoEF", status: "PASS", text: "Settlement verified" };
    if (result.badge === "FAILED" || result.badge === "DOES NOT MATCH") return { badge: "PoEF integration in development", status: "FAIL", text: result.badge };
    return { badge: "PoEF integration in development", status: "NOT VERIFIED", text: result.badge };
  }

  return { VERSION: VERSION, client: client, recordHash: recordHash, checkRecord: checkRecord, display: display, sha256Hex: sha256Hex };
});
