/* Trading on the PoEF batch market on Solana devnet with Phantom: test tokens, orders, settlement, claims.
   The program enforces the rules; this page only builds the instructions. Test network only, not audited.
   Needs: ../vendor/solana-web3.iife.min.js (window.solanaWeb3), poef-solana-rules.js (window.PoEFSolanaRules). */
(function () {
  "use strict";
  var box = document.getElementById("tnSolTrade"); if (!box) return;
  var w3 = null, conn = null, me = null, DEP = null, PROGRAM, MARKET, timer = null;
  var RPC = "https://api.devnet.solana.com";
  var TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", ATA = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL", SYS = "11111111111111111111111111111111";
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var $ = function (id) { return document.getElementById(id); };
  var ERR = { 6000: "the market parameters are not valid", 6001: "the order is outside the allowed sizes or prices", 6002: "that batch is not the open one; try again", 6003: "an account is not the one this market uses", 6004: "this side of the batch is full, and an order gets in only if it locks more than the smallest one there", 6005: "the batch is no longer open", 6006: "the batch is still open", 6007: "the time to settle this batch has passed", 6008: "the settlement has the wrong number of fills" };

  function load(src) { return new Promise(function (ok, no) { var s = document.createElement("script"); s.src = src; s.onload = ok; s.onerror = no; document.head.appendChild(s); }); }
  async function ready() {
    if (!window.solanaWeb3) await load("../vendor/solana-web3.iife.min.js");
    if (!window.PoEFSolanaRules) await load("poef-solana-rules.js");
    w3 = window.solanaWeb3; conn = new w3.Connection(RPC, "confirmed");
    if (!DEP) DEP = await (await fetch("poef-solana.json", { cache: "no-cache" })).json();
    PROGRAM = new w3.PublicKey(DEP.program); MARKET = new w3.PublicKey(DEP.market);
  }
  var enc = new TextEncoder();
  var u64 = function (n) { var b = new Uint8Array(8), x = BigInt(n); for (var i = 0; i < 8; i++) { b[i] = Number(x & 255n); x >>= 8n; } return b; };
  var u32 = function (n) { var b = new Uint8Array(4); new DataView(b.buffer).setUint32(0, n, true); return b; };
  var u16 = function (n) { var b = new Uint8Array(2); new DataView(b.buffer).setUint16(0, n, true); return b; };
  var cat = function (parts) { var n = parts.reduce(function (a, p) { return a + p.length; }, 0), out = new Uint8Array(n), o = 0; parts.forEach(function (p) { out.set(p, o); o += p.length; }); return out; };
  async function disc(name) { var h = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode("global:" + name))); return h.slice(0, 8); }
  var pda = function (seeds, prog) { return w3.PublicKey.findProgramAddressSync(seeds, prog || PROGRAM)[0]; };
  var batchKey = function (epoch) { return pda([enc.encode("batch"), MARKET.toBytes(), u64(epoch)]); };
  var ata = function (owner, mint) { return pda([owner.toBytes(), new w3.PublicKey(TOKEN).toBytes(), mint.toBytes()], new w3.PublicKey(ATA)); };
  var meta = function (k, w, s) { return { pubkey: typeof k === "string" ? new w3.PublicKey(k) : k, isWritable: !!w, isSigner: !!s }; };
  var epochNow = function () { return Math.floor((Date.now() / 1000 - DEP.genesis) / DEP.params.window); };
  var price = function (tick) { return (tick * DEP.params.tickQuote / 1e6).toFixed(2); };

  function decodeBatch(d) {
    var v = new DataView(d.buffer, d.byteOffset, d.byteLength), at = 8, b = { volume: Number(v.getBigUint64(at + 40, true)), tick: v.getUint32(at + 48, true), count: v.getUint16(at + 52, true), state: d[at + 57], orders: [] };
    for (var i = 0; i < Math.min(b.count, 64); i++) { var o = at + 64 + i * 88;
      b.orders.push({ index: i, owner: new w3.PublicKey(d.slice(o, o + 32)).toBase58(), idBytes: d.slice(o + 32, o + 64), lots: Number(v.getBigUint64(o + 64, true)), filled: Number(v.getBigUint64(o + 72, true)), limit_tick: v.getUint32(o + 80, true), side: d[o + 86] === 0 ? "buy" : "sell", replaced: (d[o + 87] & 1) !== 0, claimed: (d[o + 87] & 2) !== 0 }); }
    return b;
  }
  async function batches(list) {
    var infos = await conn.getMultipleAccountsInfo(list.map(batchKey)), out = {};
    infos.forEach(function (a, i) { if (a) out[list[i]] = decodeBatch(a.data); });
    return out;
  }
  async function send(label, ixs) {
    say(label + ": approve it in Phantom…");
    var p = window.phantom && window.phantom.solana || window.solana, tx;
    tx = new w3.Transaction(); ixs.forEach(function (ix) { tx.add(ix); });
    tx.feePayer = me; var bh = await conn.getLatestBlockhash(); tx.recentBlockhash = bh.blockhash;
    var signed = await p.signTransaction(tx);
    var sig = await conn.sendRawTransaction(signed.serialize());
    say(label + ": sent, waiting for the network…");
    var r = await conn.confirmTransaction({ signature: sig, blockhash: bh.blockhash, lastValidBlockHeight: bh.lastValidBlockHeight }, "confirmed");
    if (r.value.err) throw new Error(JSON.stringify(r.value.err));
    say(label + ': done. <a href="https://explorer.solana.com/tx/' + sig + '?cluster=devnet" target="_blank" rel="noopener">See it on the explorer</a>.', "ok");
    setTimeout(refresh, 1500);
  }
  function why(e) {
    var t = String(e && (e.message || e) || ""), m = /"Custom":\s*(\d+)/.exec(t) || /custom program error: 0x([0-9a-f]+)/i.exec(t);
    if (/reject|cancel/i.test(t)) return "you cancelled it in Phantom";
    if (m) { var c = /0x/i.test(m[0]) ? parseInt(m[1], 16) : Number(m[1]); if (ERR[c]) return ERR[c]; if (c === 1) return "not enough test tokens in this wallet"; }
    if (/insufficient|debit an account/i.test(t)) return "this wallet needs a little devnet SOL for fees (faucet.solana.com)";
    return t.slice(0, 160);
  }
  function say(html, tone) { var o = $("tsOut"); if (o) { o.innerHTML = html; o.style.color = tone === "bad" ? "#e9b3b3" : tone === "ok" ? "#9be3b8" : "#c5d2e2"; } }

  async function faucet() {
    var base = new w3.PublicKey(DEP.baseMint), quote = new w3.PublicKey(DEP.quoteMint);
    var ix = new w3.TransactionInstruction({ programId: PROGRAM, data: await disc("faucet"),
      keys: [meta(me, true, true), meta(MARKET), meta(base, true), meta(quote, true), meta(ata(me, base), true), meta(ata(me, quote), true), meta(TOKEN), meta(ATA), meta(SYS)] });
    await send("Get test tokens", [ix]);
  }
  async function place() {
    var side = $("tsSide").value === "sell" ? 1 : 0, lots = Math.floor(Number($("tsLots").value)), px = Number($("tsPrice").value);
    var tick = Math.round(px * 1e6 / DEP.params.tickQuote);
    if (!(lots > 0) || !(tick >= DEP.params.minTick && tick <= DEP.params.maxTick)) { say("Enter a whole number of coins and a price between " + price(DEP.params.minTick) + " and " + price(DEP.params.maxTick) + ".", "bad"); return; }
    var e = epochNow(), mint = new w3.PublicKey(side ? DEP.baseMint : DEP.quoteMint), vault = new w3.PublicKey(side ? DEP.baseVault : DEP.quoteVault);
    var ix = new w3.TransactionInstruction({ programId: PROGRAM, data: cat([await disc("place_order"), u64(e), Uint8Array.of(side), u64(lots), u32(tick)]),
      keys: [meta(me, true, true), meta(MARKET), meta(batchKey(e), true), meta(ata(me, mint), true), meta(vault, true), meta(TOKEN), meta(SYS)] });
    await send((side ? "Sell " : "Buy ") + lots + " at " + price(tick) + " in batch " + e, [ix]);
  }
  async function settle(epoch, b) {
    var s = window.PoEFSolanaRules.settlement(b.orders, DEP.params.minTick, DEP.params.maxTick, DEP.params.referenceTick);
    var fills = cat([u32(s.fills.length)].concat(s.fills.map(function (f) { return u64(f); })));
    var ix = new w3.TransactionInstruction({ programId: PROGRAM, data: cat([await disc("settle"), u64(epoch), u32(s.volume > 0n ? s.tick : 0), u64(s.volume), fills]), keys: [meta(me, false, true), meta(MARKET, true), meta(batchKey(epoch), true)] });
    await send("Settle batch " + epoch + (s.volume > 0n ? " at " + price(s.tick) + " for " + s.volume + " coins" : ", no trade"), [ix]);
  }
  async function claim(epoch, list) {
    var base = new w3.PublicKey(DEP.baseMint), quote = new w3.PublicKey(DEP.quoteMint), d = await disc("claim"), ixs = [];
    for (var i = 0; i < list.length; i++) ixs.push(new w3.TransactionInstruction({ programId: PROGRAM, data: cat([d, u64(epoch), u16(list[i].index)]),
      keys: [meta(me, false, true), meta(MARKET), meta(batchKey(epoch), true), meta(ata(me, base), true), meta(ata(me, quote), true), meta(DEP.baseVault, true), meta(DEP.quoteVault, true), meta(TOKEN)] }));
    await send("Claim " + list.length + " order" + (list.length > 1 ? "s" : "") + " in batch " + epoch, ixs.slice(0, 8));
  }

  async function refresh() {
    if (!me) return;
    var e = epochNow(), look = []; for (var k = 0; k < 24 && e - k >= 0; k++) look.push(e - k);
    var got = await batches(look), mine = me.toBase58(), rows = [];
    var bal = await Promise.all([DEP.baseMint, DEP.quoteMint].map(function (m) { return conn.getTokenAccountBalance(ata(me, new w3.PublicKey(m))).then(function (r) { return r.value.uiAmountString; }, function () { return "0"; }); }));
    $("tsBal").textContent = "You hold " + bal[0] + " tBASE and " + bal[1] + " tQUOTE.";
    var left = DEP.genesis + (e + 1) * DEP.params.window - Date.now() / 1000;
    var open = got[e]; $("tsOpen").innerHTML = "Open batch " + e + ", closes in " + Math.max(0, Math.round(left)) + " s. " + (open ? open.orders.filter(function (o) { return !o.replaced; }).length + " orders so far." : "No orders yet.");
    look.slice(1).forEach(function (ep) { var b = got[ep]; if (!b) return;
      var ends = DEP.genesis + (ep + 1) * DEP.params.window, late = Date.now() / 1000 > ends + DEP.params.settleGrace;
      var my = b.orders.filter(function (o) { return o.owner === mine && !o.claimed; });
      var status = b.state === 1 ? (b.volume ? "Settled at " + price(b.tick) + ", " + b.volume + " coins" : "Settled: no trade") : b.state === 2 ? "Expired" : late ? "Too late to settle" : "Closed, waiting for a settlement";
      var acts = "";
      if (b.state === 0 && !late) acts += '<button class="btn" data-ts="settle" data-ep="' + ep + '">Settle it</button> ';
      if (my.length && (b.state === 1 || b.state === 2 || my.some(function (o) { return o.replaced; }))) acts += '<button class="btn primary" data-ts="claim" data-ep="' + ep + '">Claim my ' + my.length + "</button>";
      if (b.state === 0 || my.length) rows.push("<tr><td>" + ep + "</td><td>" + esc(status) + '</td><td class="num">' + b.orders.length + "</td><td>" + acts + "</td></tr>");
    });
    $("tsList").innerHTML = rows.length ? '<table class="sim-t"><thead><tr><th>Batch</th><th>State</th><th class="num">Orders</th><th></th></tr></thead><tbody>' + rows.join("") + "</tbody></table>" : '<p class="sim-dim">No recent batch needs a settlement or holds an order of yours to claim.</p>';
    box._got = got;
  }

  box.innerHTML = '<h4 style="margin:18px 0 8px">Trade it with Phantom</h4>' +
    '<p class="sim-dim" style="font-size:13.5px">Devnet only: switch Phantom to Devnet (Settings, Developer settings). You need a little devnet SOL for fees, from faucet.solana.com.</p>' +
    '<div class="row2" style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn primary" id="tsConnect">Connect Phantom</button><button class="btn" id="tsFaucet" disabled>Get 10,000 test tokens of each</button></div>' +
    '<p id="tsBal" class="sim-dim" style="margin:8px 0"></p><p id="tsOpen" style="margin:6px 0"></p>' +
    '<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:end;margin:8px 0"><label>Side <select id="tsSide"><option value="buy">Buy</option><option value="sell">Sell</option></select></label>' +
    '<label>Coins <input id="tsLots" inputmode="numeric" value="10" style="width:90px"></label><label>Price (tQUOTE) <input id="tsPrice" inputmode="decimal" value="' + "1.00" + '" style="width:90px"></label>' +
    '<button class="btn primary" id="tsPlace" disabled>Place order</button></div>' +
    '<div id="tsList"></div><p id="tsOut" style="margin-top:8px"></p>';

  $("tsConnect").addEventListener("click", async function () {
    try {
      await ready();
      var p = window.phantom && window.phantom.solana || window.solana;
      if (!p || !p.isPhantom) { say('Phantom was not found in this browser. <a href="https://phantom.app" target="_blank" rel="noopener">Get Phantom</a>, or open this page in Phantom\'s browser.', "bad"); return; }
      var r = await p.connect(); me = r.publicKey;
      $("tsConnect").textContent = "Connected " + me.toBase58().slice(0, 4) + "…" + me.toBase58().slice(-4);
      $("tsFaucet").disabled = $("tsPlace").disabled = false;
      say("Connected. Orders go into the open batch; when it closes, anyone can settle it and each owner claims.");
      await refresh(); clearInterval(timer); timer = setInterval(function () { refresh().catch(function () {}); }, 10000);
    } catch (e) { say("Could not connect: " + esc(why(e)), "bad"); }
  });
  $("tsFaucet").addEventListener("click", function () { faucet().catch(function (e) { say("Not done: " + esc(why(e)), "bad"); }); });
  $("tsPlace").addEventListener("click", function () { place().catch(function (e) { say("Not placed: " + esc(why(e)), "bad"); }); });
  box.addEventListener("click", function (ev) {
    var t = ev.target && ev.target.closest && ev.target.closest("[data-ts]"); if (!t) return;
    var ep = Number(t.getAttribute("data-ep")), b = box._got && box._got[ep]; if (!b) return;
    var mine = me.toBase58(), task = t.getAttribute("data-ts") === "settle" ? settle(ep, b) : claim(ep, b.orders.filter(function (o) { return o.owner === mine && !o.claimed; }));
    task.catch(function (e) { say("Not done: " + esc(why(e)), "bad"); });
  });
})();
