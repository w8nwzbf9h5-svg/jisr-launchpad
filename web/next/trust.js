/* The trust panel on the home page: four checks worked out in the visitor's browser from public data, the
   live version of the screen concepts 40 and 42. Nothing here is a rating or a promise; every figure says
   where it came from, and a figure that cannot be read says so instead of showing a number.
   1. Floor cover: reserve held against what it takes to buy back every coin sold, at the floor price,
      over every coin of the Solana devnet programs the site lists.
   2. Fairness score: the average of each bought coin's economic fairness score (../solana/fairness.js).
   3. Programs that can still be changed: the Solana programs' upgrade authority, read from the chain.
   4. PoEF records that match: each published record's hash worked out here, against the stored hash and
      the public list in ../poef/anchors.json. */
(function () {
  "use strict";
  var root = document.getElementById("trust");
  if (!root) return;
  var $ = function (s) { return root.querySelector(s); };
  var API = "https://landingpad.fun/poef-api/v1/";
  function set(key, value, note, tone) {
    var b = $('[data-t="' + key + '"]'), n = $('[data-tn="' + key + '"]');
    if (b) { b.textContent = value; b.className = tone ? "t-" + tone : ""; }
    if (n && note) n.textContent = note;
  }
  function within(ms, p) { return Promise.race([p, new Promise(function (_, no) { setTimeout(function () { no(new Error("slow")); }, ms); })]); }

  function solana() {
    var J = window.JisrSolana, web3 = window.solanaWeb3, C = window.JISR_SOLANA || {};
    if (!J || !web3 || !C.programId) return Promise.reject(new Error("no solana"));
    var conn = new web3.Connection(C.rpcUrl, { commitment: "confirmed", disableRetryOnRateLimit: true });
    var progs = (C.programs && C.programs.length ? C.programs : [{ programId: C.programId, hookProgramId: C.hookProgramId || "" }]);
    var markets = within(25000, Promise.all(progs.map(function (p) {
      var pid = new web3.PublicKey(p.programId);
      return J.getConfig(conn, pid).then(function (cfg) { return cfg ? J.getMarkets(conn, pid, cfg.coinCount, 200) : []; }).catch(function () { return []; });
    })).then(function (all) { return [].concat.apply([], all); }));
    markets.then(function (ms) {
      var reserve = 0n, owed = 0n, scores = [], waits = [];
      ms.forEach(function (m) {
        var out = m.floorOut + m.curveOut;
        if (out === 0n) return;
        var liability = (out * m.floorPrice + J.PRICE_SCALE - 1n) / J.PRICE_SCALE;
        reserve += m.floorReserve; owed += liability;
        waits.push(fetch("../launch/" + m.coinMint.toBase58() + ".json", { cache: "no-cache" }).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }).then(function (rep) {
          var risk = rep && window.LaunchRisk ? (rep.risk || window.LaunchRisk.score(rep)) : null;
          var f = window.CoinFairness && window.CoinFairness.score({
            cover: Number(m.floorReserve * 10000n / (liability || 1n)) / 100,
            floorOut: Number(m.floorOut / J.COIN), curveOut: Number(m.curveOut / J.COIN),
            creatorBoughtBps: typeof m.creatorBought === "bigint" ? Number(m.creatorBought * 10000n / J.TOTAL_SUPPLY) : null,
            risk: risk && typeof risk.score === "number" ? risk : null
          });
          if (f) scores.push(f.score);
        }));
      });
      if (owed === 0n) set("cover", "no buys yet", "No coin on the current Solana devnet program has been bought yet.", "");
      else {
        var pct = Number(reserve * 10000n / owed) / 100;
        set("cover", (pct >= 100 ? "100% or more" : pct.toFixed(1) + "%"), "Reserve against the cost of buying back every coin sold, at the floor price, over " + waits.length + " bought coins on the " + progs.length + " Solana devnet programs the site lists.", pct >= 100 ? "ok" : "bad");
      }
      return Promise.all(waits).then(function () {
        if (!scores.length) { set("fair", "no data yet", "No coin has buyers to score yet.", ""); return; }
        var avg = scores.reduce(function (a, b) { return a + b; }, 0) / scores.length;
        set("fair", avg.toFixed(1) + " / 100", "Average over " + scores.length + " coins with buyers. Arithmetic on chain facts, not a rating of any creator.", avg >= 75 ? "ok" : "");
      });
    }).catch(function () { set("cover", "not available now", "The test network did not answer. Reload to try again.", ""); set("fair", "not available now", "", ""); });

    // upgrade authority of each program: a program deployed as final has none
    var ids = [];
    progs.forEach(function (p) { ids.push(p.programId); if (p.hookProgramId) ids.push(p.hookProgramId); });
    var loader = "BPFLoaderUpgradeab1e11111111111111111111111";
    within(15000, Promise.all(ids.map(function (id) {
      return conn.getAccountInfo(new web3.PublicKey(id)).then(function (info) {
        if (!info) return null;
        if (info.owner.toBase58() !== loader) return 0; // older loaders cannot be upgraded at all
        var dataAddr = new web3.PublicKey(info.data.slice(4, 36));
        return conn.getAccountInfo(dataAddr).then(function (pd) { return pd && pd.data[12] === 1 ? 1 : 0; });
      });
    }))).then(function (r) {
      if (r.some(function (x) { return x === null; })) throw new Error("missing");
      var n = r.reduce(function (a, b) { return a + b; }, 0);
      set("final", String(n), n === 0 ? "The " + ids.length + " Solana devnet programs were deployed as final: nobody can change them, and no instruction lets the admin move reserves or coins." : "A program can still be changed by its upgrade key.", n === 0 ? "ok" : "bad");
    }).catch(function () { set("final", "not available now", "The test network did not answer. Reload to try again.", ""); });
  }

  function sha256Hex(text) {
    return crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)).then(function (d) { return "0x" + Array.prototype.map.call(new Uint8Array(d), function (b) { return ("0" + b.toString(16)).slice(-2); }).join(""); });
  }
  function records() {
    if (!window.crypto || !crypto.subtle) { set("poef", "not available", "This browser cannot work out the hashes (it needs a secure page).", ""); return; }
    within(25000, fetch("../poef/anchors.json", { cache: "no-cache" }).then(function (r) { return r.json(); }).then(function (a) {
      var list = (a.records || []).slice(-12);
      if (!list.length) return [0, 0];
      return Promise.all(list.map(function (an) {
        return fetch(API + "certificates/" + encodeURIComponent(an.id)).then(function (r) { return r.ok ? r.json() : null; }).then(function (c) {
          if (!c) return false;
          var copy = {}; Object.keys(c).forEach(function (k) { if (k !== "registry") copy[k] = c[k]; });
          return sha256Hex(JSON.stringify(copy)).then(function (h) { return h === an.sha256 && c.registry && c.registry.sha256 === h; });
        }).catch(function () { return false; });
      })).then(function (r) { return [r.filter(Boolean).length, r.length]; });
    })).then(function (x) {
      if (!x[1]) { set("poef", "none yet", "No record is in the public list yet.", ""); return; }
      set("poef", x[0] + " of " + x[1], "Test-network records whose hash, worked out in your browser, matches the stored hash and the public list. None is marked verified.", x[0] === x[1] ? "ok" : "bad");
    }).catch(function () { set("poef", "not available now", "The PoEF service did not answer. Reload to try again.", ""); });
  }

  var started = false;
  function start() {
    if (started) return; started = true;
    var wait = 0, tick = function () {
      if (window.JisrSolana && window.solanaWeb3 && window.JISR_SOLANA) { solana(); return; }
      if ((wait += 300) > 15000) { set("cover", "not available now", "", ""); set("fair", "not available now", "", ""); set("final", "not available now", "", ""); return; }
      setTimeout(tick, 300);
    };
    tick(); records();
  }
  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (e) { if (e.some(function (x) { return x.isIntersecting; })) { io.disconnect(); start(); } }, { rootMargin: "300px" });
    io.observe(root);
  } else start();
})();
