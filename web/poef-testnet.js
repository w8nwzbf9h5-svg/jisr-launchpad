/* PoEF on the Sepolia test network, page side. Reads the batch market contract and, when a visitor connects
   a wallet, sends their orders, settlements and claims to it. The rules are enforced by the contract itself.
   Test network only: test tokens with no value. Not audited. */
(function () {
  "use strict";
  var root = document.getElementById("testnet");
  if (!root || !window.ethers) return;
  var E = window.ethers;
  var CFG = window.POEF_TESTNET || { chainId: 11155111, name: "Sepolia", rpc: "https://ethereum-sepolia-rpc.publicnode.com", explorer: "https://sepolia.etherscan.io",
    market: "0xC3fDE2dE316849cD1Acf5F07bbCC978f5589Cd8b", coin: "0xd5b57B9810507cDd2b68227D7470EF203BC8bFC8", usd: "0xbF83fF72c634Ecd60F71339726Db61B3B7aE568F", deployBlock: 12251178,
    bond: "0x0506E05Bf4ded9cF30d5E701bBf7D3F967077f9E", certPrefix: "sepolia-poef-2-" }; // test deployment 2: rules 0.2
  var ORDER = "tuple(address owner, uint8 side, bool claimed, uint32 limitTick, uint64 lots, uint64 filled, bytes32 id, bool replaced)";
  var ABI = ["function currentEpoch() view returns (uint256)", "function closesAt(uint256) view returns (uint256)", "function stateOf(uint256) view returns (uint8)", "function window() view returns (uint32)", "function settleGrace() view returns (uint32)",
    "function sideCap() view returns (uint16)", "function admission(uint8 side, uint64 lots, uint32 limitTick) view returns (bool admitted, uint256 replaces)", "function feeBps() view returns (uint16)", "function referenceTick() view returns (uint32)", "function RULES() view returns (string)", "function RULE_HASH() view returns (bytes32)",
    "function ordersOf(uint256) view returns (" + ORDER + "[])", "function batches(uint256) view returns (bool settled, bool expired, uint32 tick, uint64 volume, bytes32 acceptedHash, bytes32 allocationHash, uint16 buys, uint16 sells, uint16 replaced)",
    "function escrowFor(uint8, uint64, uint32) view returns (uint256)", "function preview(uint256) view returns (uint32 tick, uint64 volume, uint64[] fills)",
    "function check(uint256, uint32, uint64, uint64[]) view returns (bool ok, uint8 code, uint256 index, uint256 expected)",
    "function placeOrder(uint8 side, uint64 lots, uint32 limitTick) returns (uint256, uint256, bytes32)", "function settle(uint256 epoch, uint32 tick, uint64 volume, uint64[] fills)", "function expire(uint256 epoch)", "function claim(uint256 epoch, uint256 index) returns (uint256, uint256)",
    "event OrderPlaced(uint256 indexed epoch, uint256 index, bytes32 id, address indexed owner, uint8 side, uint64 lots, uint32 limitTick, uint256 escrow)",
    "error BadOrder()", "error BatchFull()", "error NotClosed()", "error AlreadyFinal()", "error TooLate()", "error TooEarly()", "error NothingToSettle()", "error WrongLength()", "error WrongPrice(uint32 expected)", "error WrongVolume(uint64 expected)", "error WrongFill(uint256 index, uint64 expected)", "error NotFinal()", "error AlreadyClaimed()"];
  var TOKEN = ["function balanceOf(address) view returns (uint256)", "function allowance(address, address) view returns (uint256)", "function approve(address, uint256) returns (bool)", "function faucet()", "function decimals() view returns (uint8)"];
  var INK = "#e4edf7", GREEN = "#55d6ab", GOLD = "#d4b570", DIM = "#9fb2c8", RISK = "#cf6666", LINE = "#22364f";
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var fmt = function (x) { return Number(x).toLocaleString("en-US", { maximumFractionDigits: 2 }); };
  var price = function (tick) { return (Number(tick) / 100).toFixed(2); };
  var short = function (a) { return a.slice(0, 6) + "…" + a.slice(-4); };
  var link = function (kind, v, text) { return CFG.explorer ? '<a href="' + CFG.explorer + "/" + kind + "/" + v + '" target="_blank" rel="noopener">' + esc(text) + "</a>" : esc(text); };

  var read = new E.JsonRpcProvider(CFG.rpc, CFG.chainId, { staticNetwork: true });
  var market = new E.Contract(CFG.market, ABI, read), coin = new E.Contract(CFG.coin, TOKEN, read), usd = new E.Contract(CFG.usd, TOKEN, read);
  var me = null, signer = null, wallet = null, consts = null, open = null, known = {}, outs = {}, busy = false, started = false, skew = 0;

  function say(html, kind) { var el = $("tnLog"); el.innerHTML = html; el.style.color = kind === "bad" ? "#e9b3b3" : kind === "good" ? GREEN : "#c5d2e2"; }
  function why(e) {
    if (e && e.revert && e.revert.name) return e.revert.name + (e.revert.args && e.revert.args.length ? "(" + [].map.call(e.revert.args, String).join(", ") + ")" : "");
    if (e && e.code === "ACTION_REJECTED") return "You declined it in your wallet.";
    return (e && (e.shortMessage || e.message) || "unknown error").slice(0, 160);
  }
  var REASON = { WrongPrice: "the price is not the one the rules give", WrongVolume: "the lots traded are not what the rules give", WrongFill: "an order was given a different number of lots than the rules give", WrongLength: "the settlement does not cover exactly the accepted orders",
    NotClosed: "the batch is still open", AlreadyFinal: "the batch is already final", TooLate: "the time to settle this batch has passed", NothingToSettle: "the batch has no orders", BatchFull: "this side of the batch is full, and an order gets in only if it locks more than the smallest one there", BadOrder: "the order is outside the allowed sizes or prices" };

  // ---------- reading the chain ----------
  async function loadConsts() {
    if (consts) return consts;
    var r = await Promise.all([market.window(), market.settleGrace(), market.sideCap(), market.feeBps(), market.referenceTick(), market.RULE_HASH(), read.getBlock("latest")]);
    skew = Number(r[6].timestamp) - Math.floor(Date.now() / 1000);
    consts = { window: Number(r[0]), grace: Number(r[1]), side: Number(r[2]), max: 2 * Number(r[2]), fee: Number(r[3]), ref: Number(r[4]), ruleHash: r[5] };
    $("tnFacts").innerHTML = "<div><dt>Market contract</dt><dd>" + link("address", CFG.market, short(CFG.market)) + "</dd></div><div><dt>Test coin, tCOIN</dt><dd>" + link("address", CFG.coin, short(CFG.coin)) + "</dd></div><div><dt>Test dollar, tUSD</dt><dd>" + link("address", CFG.usd, short(CFG.usd)) +
      "</dd></div><div><dt>Batch length</dt><dd>" + Math.round(consts.window / 60) + " minutes, up to " + consts.side + " buy and " + consts.side + " sell orders</dd></div><div><dt>Fee</dt><dd>" + (consts.fee / 100).toFixed(2) + "% a side</dd></div><div><dt>Rule set</dt><dd class=\"sim-mono\" title=\"" + consts.ruleHash + "\">" + consts.ruleHash.slice(0, 18) + "…</dd></div>";
    return consts;
  }
  var view = function (o, i) { return { index: i, owner: o.owner, side: Number(o.side), limit: Number(o.limitTick), lots: Number(o.lots), filled: Number(o.filled), claimed: o.claimed, replaced: !!o.replaced }; };

  async function loadOpen() {
    await loadConsts();
    var epoch = await market.currentEpoch(), r = await Promise.all([market.closesAt(epoch), market.ordersOf(epoch)]);
    open = { epoch: Number(epoch), closes: Number(r[0]), orders: r[1].map(view) };
    if (open.orders.length) known[open.epoch] = 1;
    drawOpen();
  }
  function ds(orders) {
    if (!orders.length) return '<p class="sim-dim" style="margin:18px 0">No orders in this batch yet. Be the first.</p>';
    var lim = orders.map(function (o) { return o.limit; }), lo = Math.max(1, Math.min.apply(null, lim) - 2), hi = Math.max.apply(null, lim) + 2, step = Math.max(1, Math.ceil((hi - lo + 1) / 60)), c = [], max = 1;
    for (var t = lo; t <= hi; t += step) { var d = 0, s = 0; orders.forEach(function (o) { if (o.side === 0 && o.limit >= t) d += o.lots; if (o.side === 1 && o.limit <= t) s += o.lots; }); c.push({ t: t, d: d, s: s }); max = Math.max(max, d, s); }
    var W = Math.max(300, Math.min(620, $("tnChart").clientWidth || 620)), H = Math.round(W < 480 ? W * 0.62 : 240), L = 48, R = 14, T = 16, B = 40, pw = W - L - R, ph = H - T - B, bw = pw / c.length;
    var x = function (i) { return L + i * bw; }, y = function (v) { return T + ph - v / max * ph; }, path = function (k) { var p = ""; c.forEach(function (q, i) { p += (i ? "L" : "M") + x(i).toFixed(1) + " " + y(q[k]).toFixed(1) + "H" + x(i + 1).toFixed(1); }); return p; };
    var g = "", every = Math.ceil(c.length / (W < 480 ? 5 : 8));
    [0, 0.5, 1].forEach(function (f) { var v = Math.round(max * f); g += '<path d="M' + L + " " + y(v).toFixed(1) + "H" + (W - R) + '" stroke="' + LINE + '"/><text x="' + (L - 8) + '" y="' + (y(v) + 4).toFixed(1) + '" text-anchor="end">' + fmt(v) + "</text>"; });
    c.forEach(function (q, i) { if (i % every === 0) g += '<text x="' + (x(i) + bw / 2).toFixed(1) + '" y="' + (H - 22) + '" text-anchor="middle">' + price(q.t) + "</text>"; });
    return '<svg role="img" aria-label="Demand and supply of the open batch by price." viewBox="0 0 ' + W + " " + H + '" style="width:100%;height:auto;display:block"><g fill="' + DIM + '" font-size="12" font-family="Inter, sans-serif">' + g + '<text x="' + (L + pw / 2) + '" y="' + (H - 4) + '" text-anchor="middle">Price per coin, tUSD</text></g><path d="' + path("d") + '" fill="none" stroke="' + INK + '" stroke-width="2.5"/><path d="' + path("s") + '" fill="none" stroke="' + GREEN + '" stroke-width="2.5"/></svg>';
  }
  function rowsOf(orders, withFill) {
    return orders.map(function (o) { var mine = me && o.owner.toLowerCase() === me.toLowerCase();
      return "<tr" + (mine ? ' class="sim-diff"' : "") + "><td>" + (mine ? "<b>You</b>" : link("address", o.owner, short(o.owner))) + "</td><td>" + (o.side === 0 ? "Buy" : "Sell") + (o.replaced ? ' <span class="sim-dim">replaced, out of the batch</span>' : "") + '</td><td class="num">' + fmt(o.lots) + '</td><td class="num">' + price(o.limit) + "</td>" + (withFill ? '<td class="num">' + fmt(o.filled) + "</td>" : "") + "</tr>"; }).join("");
  }
  function drawOpen() {
    if (!open) return;
    $("tnEpoch").textContent = "Batch " + open.epoch;
    var liveO = open.orders.filter(function (o) { return !o.replaced; }), nb = liveO.filter(function (o) { return o.side === 0; }).length;
    $("tnCount").textContent = nb + " of " + consts.side + " buy orders, " + (liveO.length - nb) + " of " + consts.side + " sell orders";
    // an order of mine that was replaced can take its escrow back now
    var gone = me ? open.orders.filter(function (o) { return o.replaced && !o.claimed && o.owner.toLowerCase() === me.toLowerCase(); }) : [], box = $("tnReplaced");
    if (box) { box.hidden = !gone.length; if (gone.length) box.innerHTML = "<b>" + gone.length + (gone.length === 1 ? " of your orders was" : " of your orders were") + ' replaced by a larger one</b> and left this batch. The whole escrow is yours to take back now. <button type="button" class="sim-b" id="tnTakeBack">Take the escrow back</button>'; }
    $("tnChart").innerHTML = ds(open.orders.filter(function (o) { return !o.replaced; }));
    $("tnOpenRows").innerHTML = rowsOf(open.orders) || '<tr><td colspan="4" class="sim-dim">No orders yet.</td></tr>';
    $("tnPlace").textContent = "Place the order in batch " + open.epoch;
    tick();
  }
  function tick() {
    if (!open) return;
    var left = open.closes - (Math.floor(Date.now() / 1000) + skew);
    if (left <= 0) { $("tnClock").textContent = "closing…"; if (!busy && left % 3 === 0) refresh(); return; }
    $("tnClock").textContent = Math.floor(left / 60) + ":" + String(left % 60).padStart(2, "0");
  }

  // batches that have orders: found once from the contract's events, then kept up to date as orders arrive
  async function findEpochs() {
    try {
      var latest = await read.getBlockNumber(), from = Math.max(CFG.deployBlock, latest - 45000), logs = await market.queryFilter(market.filters.OrderPlaced(), from, latest);
      logs.forEach(function (l) { known[Number(l.args.epoch)] = 1; });
    } catch (e) { /* a node that limits log searches: fall back to the last hour of batches */
      if (open) for (var k = 1; k <= 12; k++) if (open.epoch - k >= 0) known[open.epoch - k] = known[open.epoch - k] || 0; }
  }
  async function loadClosed() {
    var list = Object.keys(known).map(Number).filter(function (e) { return !open || e < open.epoch; }).sort(function (a, b) { return b - a; }).slice(0, 12), out = [];
    for (var i = 0; i < list.length; i++) {
      var e = list[i], r = await Promise.all([market.ordersOf(e), market.batches(e), market.stateOf(e), market.closesAt(e)]);
      if (!r[0].length) continue;
      out.push({ epoch: e, orders: r[0].map(view), settled: r[1].settled, expired: r[1].expired, tick: Number(r[1].tick), volume: Number(r[1].volume), state: Number(r[2]), closes: Number(r[3]) });
    }
    drawClosed(out);
  }
  function drawClosed(list) {
    if (!list.length) { $("tnClosed").innerHTML = '<p class="sim-dim">No closed batch has orders yet. Place orders, wait for the batch to close, and it will appear here.</p>'; return; }
    $("tnClosed").innerHTML = list.map(function (b) {
      var mine = me ? b.orders.filter(function (o) { return o.owner.toLowerCase() === me.toLowerCase() && !o.claimed; }) : [], final = b.settled || b.expired;
      var status = b.settled ? (b.volume ? '<b style="color:' + GOLD + '">Settled at ' + price(b.tick) + "</b>, " + fmt(b.volume) + " coins traded" : "<b>Settled: no trade</b>, every escrow returned") : b.expired ? "<b>Expired</b>, every escrow returned" : '<b style="color:' + INK + '">Closed, waiting for someone to settle it</b>';
      var acts = "";
      if (!final) acts += '<button type="button" class="sim-b fill" data-act="settle" data-e="' + b.epoch + '">Settle this batch</button>';
      acts += '<button type="button" class="sim-b quiet" data-act="cheat-fill" data-e="' + b.epoch + '">Try to move one coin to another order</button><button type="button" class="sim-b quiet" data-act="cheat-price" data-e="' + b.epoch + '">Try to raise the price</button>';
      if (window.PoEFFair) acts += '<button type="button" class="sim-b" data-act="cert" data-e="' + b.epoch + '">Open the batch record</button>';
      if (final && mine.length) acts += '<button type="button" class="sim-b" data-act="claim" data-e="' + b.epoch + '">Claim my ' + mine.length + (mine.length === 1 ? " order" : " orders") + "</button>";
      return '<div class="tn-batch"><div class="tn-batch-h"><span class="tn-num">Batch ' + b.epoch + "</span><span>" + status + '</span></div><div class="sim-scroll"><table class="sim-t"><thead><tr><th>Owner</th><th>Side</th><th class="num">Coins</th><th class="num">Limit</th><th class="num">Filled</th></tr></thead><tbody>' + rowsOf(b.orders, true) + '</tbody></table></div><div class="sim-row">' + acts + '</div><p class="tn-out" id="tnOut' + b.epoch + '" aria-live="polite"' + (outs[b.epoch] ? ' style="color:' + (outs[b.epoch][1] ? "#e9b3b3" : "#c5d2e2") + '"' : "") + ">" + (outs[b.epoch] ? outs[b.epoch][0] : "") + "</p></div>";
    }).join("");
  }

  var loading = false;
  async function refresh() {
    if (loading) return; loading = true;
    try { await loadOpen(); if (!Object.keys(known).length || !refresh.done) { await findEpochs(); refresh.done = true; } await loadClosed(); await loadWallet(); $("tnErr").hidden = true; }
    catch (e) { $("tnErr").hidden = false; $("tnErr").textContent = "The Sepolia node did not answer. The page will try again shortly."; }
    loading = false;
  }

  // ---------- wallet ----------
  async function loadWallet() {
    $("tnWallet").hidden = !me; $("tnConnect").hidden = !!me; $("tnNoWallet").hidden = !!window.ethereum || !!me;
    if (!me) return;
    var r = await Promise.all([read.getBalance(me), coin.balanceOf(me), usd.balanceOf(me), coin.allowance(me, CFG.market), usd.allowance(me, CFG.market)]);
    wallet = { eth: r[0], coin: r[1], usd: r[2], okCoin: r[3] > 0n, okUsd: r[4] > 0n };
    $("tnMe").innerHTML = link("address", me, short(me));
    $("tnBal").innerHTML = "<div><dt>Sepolia ETH, for gas</dt><dd>" + Number(E.formatEther(r[0])).toFixed(4) + "</dd></div><div><dt>tCOIN</dt><dd>" + fmt(E.formatUnits(r[1], 18)) + "</dd></div><div><dt>tUSD</dt><dd>" + fmt(E.formatUnits(r[2], 6)) + "</dd></div>";
    $("tnGas").hidden = r[0] > 0n; $("tnApprove").hidden = wallet.okCoin && wallet.okUsd;
    quote();
  }
  async function connect() {
    if (!window.ethereum) { say("No wallet was found in this browser. Install one such as MetaMask, then reload.", "bad"); return; }
    try {
      var bp = new E.BrowserProvider(window.ethereum), accounts = await bp.send("eth_requestAccounts", []);
      var net = await bp.getNetwork();
      if (Number(net.chainId) !== CFG.chainId) { await bp.send("wallet_switchEthereumChain", [{ chainId: "0x" + CFG.chainId.toString(16) }]); bp = new E.BrowserProvider(window.ethereum); }
      signer = await bp.getSigner(); me = accounts[0]; say("Wallet connected on " + CFG.name + "."); await refresh();
    } catch (e) { say("Could not connect: " + esc(why(e)), "bad"); }
  }
  async function send(label, make) {
    if (busy) return; if (!signer) { say("Connect a wallet first.", "bad"); return; }
    busy = true; root.setAttribute("aria-busy", "true"); say(esc(label) + ": confirm it in your wallet…");
    try { var tx = await make(); say(esc(label) + ": sent, waiting for the network. " + link("tx", tx.hash, "View the transaction")); await tx.wait();
      // the node this page reads from can be a block behind the wallet's node: wait until it has the transaction too
      try { await read.waitForTransaction(tx.hash, 1, 30000); } catch (_) {}
      say(esc(label) + ": done. " + link("tx", tx.hash, "View the transaction"), "good"); }
    catch (e) { var name = e && e.revert && e.revert.name; say(esc(label) + " did not go through: " + esc(name && REASON[name] ? REASON[name] + " (" + why(e) + ")" : why(e)), "bad"); }
    busy = false; root.removeAttribute("aria-busy"); await refresh();
  }
  function order() { var lots = Math.round(Number($("tnLots").value)), p = Math.round(Number($("tnPrice").value) * 100); return { side: $("tnSide").value === "sell" ? 1 : 0, lots: lots, tick: p, ok: Number.isInteger(lots) && lots >= 1 && lots <= 1000000 && Number.isInteger(p) && p >= 1 && p <= 100000 }; }
  function quote() {
    var o = order(), el = $("tnEscrow"); if (!o.ok) { el.textContent = "Coins: a whole number from 1 to 1,000,000. Price: 0.01 to 1,000.00 tUSD."; return; }
    if (o.side === 1) { el.textContent = "This order locks " + fmt(o.lots) + " tCOIN until the batch is final." + (wallet && wallet.coin < E.parseUnits(String(o.lots), 18) ? " You do not hold that many: use the tCOIN faucet." : ""); return; }
    var q = o.lots * o.tick / 100, need = q + q * (consts ? consts.fee : 30) / 10000;
    el.textContent = "This order locks " + fmt(need) + " tUSD (the most it could cost, with the fee) until the batch is final. What is not used comes back." + (wallet && wallet.usd < E.parseUnits(need.toFixed(6), 6) ? " You do not hold that much: use the tUSD faucet." : "");
  }

  // ---------- settlement and cheating ----------
  async function act(kind, epoch) {
    var put = function (html, bad) { outs[epoch] = [html, bad]; var out = $("tnOut" + epoch); if (out) { out.innerHTML = html; out.style.color = bad ? "#e9b3b3" : "#c5d2e2"; } };
    if (kind === "cert") { var box = $("tnCertBox"); box.hidden = false; window.PoEFFair.certificate($("tnCert"), (CFG.certPrefix || "sepolia-poef-1-") + epoch); box.scrollIntoView({ block: "start" }); return; }
    try {
      if (kind === "claim" || kind === "takeback") { var b = (await market.ordersOf(epoch)).map(view).filter(function (o) { return me && o.owner.toLowerCase() === me.toLowerCase() && !o.claimed && (kind === "claim" || o.replaced); });
        for (var i = 0; i < b.length; i++) await send("Claim order " + (i + 1) + " of " + b.length, (function (ix) { return function () { return market.connect(signer).claim(epoch, ix); }; })(b[i].index)); return; }
      var p = await market.preview(epoch), fills = p.fills.map(function (x) { return x; });
      if (kind === "settle") return send("Settle batch " + epoch, function () { return market.connect(signer).settle(epoch, p.tick, p.volume, fills); });
      var tickV = p.tick, what;
      if (kind === "cheat-price") { tickV = p.tick + 1n; what = "the price raised from " + price(p.tick) + " to " + price(tickV); }
      else { var from = fills.findIndex(function (x) { return x > 0n; }), to = fills.findIndex(function (x, k) { return k !== from; }); if (from < 0 || to < 0) { put("This batch has nothing to move: nothing traded, or it has a single order."); return; } fills[from] -= 1n; fills[to] += 1n; what = "one coin moved from one order to another"; }
      var c = await market.check(epoch, tickV, p.volume, fills), codes = ["valid", "the settlement does not cover exactly the accepted orders", "the price is not the one the rules give", "the lots traded are not what the rules give", "an order was given a different number of lots than the rules give"];
      var line = "A settlement with " + what + " was shown to the contract. Its own check answers: <b style=\"color:" + (c.ok ? GREEN : RISK) + "\">" + (c.ok ? "valid" : "refused") + "</b>" + (c.ok ? "." : ", " + codes[Number(c.code)] + ".");
      try { await market.settle.staticCall(epoch, tickV, p.volume, fills); line += " Sending it would have been accepted."; }
      catch (e) { var n = e && e.revert && e.revert.name; line += n === "AlreadyFinal" ? " The batch is already final, so nothing can replace its settlement." : " Sent as a real transaction, the network would reject it with <b>" + esc(why(e)) + "</b>."; }
      put(line, !c.ok);
    } catch (e) { put("That did not work: " + esc(why(e)), true); }
  }

  // ---------- controls ----------
  // the Solana devnet deployment: a static record written by the deployment job, shown as it is
  (function () { var box = $("tnSolana"); if (!box) return;
    fetch("poef-solana.json", { cache: "no-cache" }).then(function (r) { if (!r.ok) throw 0; return r.json(); }).then(function (d) {
      var ex = function (kind, v, t) { return '<a href="https://explorer.solana.com/' + kind + "/" + v + '?cluster=devnet" target="_blank" rel="noopener">' + esc(t) + "</a>"; }, L = d.liveRun, sh = function (a) { return a.slice(0, 4) + "…" + a.slice(-4); };
      box.innerHTML = '<dl class="sim-kv" style="grid-template-columns: auto 1fr"><div><dt>Program</dt><dd>' + ex("address", d.program, sh(d.program)) + ", deployed as final: nobody can change it</dd></div><div><dt>Market account</dt><dd>" + ex("address", d.market, sh(d.market)) + "</dd></div><div><dt>Rules</dt><dd>the same as on Sepolia, with " + d.params.sideCap + " buy and " + d.params.sideCap + ' sell orders a batch</dd></div><div><dt>Rule set</dt><dd class="sim-mono" title="' + esc(d.ruleHash) + '">' + esc(d.ruleHash.slice(0, 16)) + "…</dd></div></dl>" +
        "<p>Live run on devnet, " + esc(String(d.deployedAt || "").slice(0, 10)) + ": batch " + L.batch + " settled at " + (L.priceTick / 100).toFixed(2) + " for " + L.volume + " coins (" + ex("tx", L.settle, "transaction") + ", " + Number(L.settleComputeUnits).toLocaleString("en-US") + " compute units). Three changed settlements were refused by the program: one coin moved to another order, a higher price, more volume. Every balance came out exact. In a second batch, " + L.fullSide.dustOrders + " one-coin sell orders filled the side: one more of the same size was refused, a larger one took the place of the latest, and the replaced order took its coin back at once (" + ex("tx", L.fullSide.settle, "settlement") + ").</p>" +
        '<div id="tnSolHist" style="margin-top:10px"><p class="sim-dim">Asking the PoEF service for the settled batches…</p></div>' +
        '<p class="sim-dim" style="font-size:13.5px">Test network, test tokens with no value, not audited. This page does not connect a Solana wallet yet: orders go to the program directly. The PoEF service reads the market and replays each settled batch.</p>';
      fetch("https://landingpad.fun/poef-api/v1/markets/solana-poef-1/history").then(function (r) { return r.json(); }).then(function (h) {
        var rows = h.settled_batches || [], el = $("tnSolHist"); if (!el) return;
        if (!rows.length) { el.innerHTML = '<p class="sim-dim">No settled batch was found.</p>'; return; }
        return Promise.all(rows.slice(0, 6).map(function (x) { return fetch("https://landingpad.fun/poef-api/v1/certificates/" + encodeURIComponent(x.certificate)).then(function (r) { return r.json(); }).catch(function () { return null; }); })).then(function (cs) {
          el.innerHTML = '<table class="sim-t"><thead><tr><th>Batch</th><th class="num">Price</th><th class="num">Coins</th><th>Independent replay</th></tr></thead><tbody>' + rows.slice(0, 6).map(function (x, i) { var c = cs[i];
            return "<tr><td>" + ex("address", x.account, "batch " + x.batch) + '</td><td class="num">' + (x.price_tick === null ? "–" : (x.price_tick / 100).toFixed(2)) + '</td><td class="num">' + x.volume + "</td><td>" + (c ? '<a href="https://landingpad.fun/poef-api/v1/certificates/' + encodeURIComponent(c.id) + '" target="_blank" rel="noopener">' + esc(c.state) + "</a>" + (c.replay ? " · price and volume " + (c.replay.matches ? "match" : "differ") : "") : "UNKNOWN") + "</td></tr>"; }).join("") + "</tbody></table>";
        });
      }).catch(function () { var el = $("tnSolHist"); if (el) el.innerHTML = '<p class="sim-dim">The PoEF service did not answer.</p>'; });
    }).catch(function () { box.innerHTML = '<p class="sim-dim">The Solana program is written and tested; its devnet deployment record is not published yet.</p>'; });
  })();
  $("tnConnect").addEventListener("click", connect);
  root.addEventListener("click", function (ev) { if (ev.target && ev.target.id === "tnTakeBack" && open) act("takeback", open.epoch); });
  $("tnFaucetCoin").addEventListener("click", function () { send("Get 10,000 tCOIN", function () { return coin.connect(signer).faucet(); }); });
  $("tnFaucetUsd").addEventListener("click", function () { send("Get 10,000 tUSD", function () { return usd.connect(signer).faucet(); }); });
  $("tnApprove").addEventListener("click", async function () {
    if (!wallet.okUsd) await send("Allow the market to take tUSD escrow", function () { return usd.connect(signer).approve(CFG.market, E.MaxUint256); });
    if (!wallet.okCoin) await send("Allow the market to take tCOIN escrow", function () { return coin.connect(signer).approve(CFG.market, E.MaxUint256); });
  });
  $("tnPlace").addEventListener("click", function () {
    var o = order(); if (!o.ok) { say("Check the order: coins 1 to 1,000,000, price 0.01 to 1,000.00.", "bad"); return; }
    if (wallet && !(o.side === 0 ? wallet.okUsd : wallet.okCoin)) { say("First allow the market to take the escrow: use the button in your wallet card.", "bad"); return; }
    // a full side takes only an order that locks more than its smallest one: ask the contract before sending
    market.admission(o.side, o.lots, o.tick).then(function (a) {
      if (!a.admitted) { say("This side of the batch is full (" + consts.side + " orders). An order gets in only if it locks more than the smallest one there: raise the coins" + (o.side === 0 ? " or the price" : "") + ", or wait for the next batch.", "bad"); return; }
      var note = a.replaces !== E.MaxUint256 ? " (it will take the place of the smallest order on that side, which gets its escrow back)" : "";
      send((o.side === 0 ? "Buy " : "Sell ") + fmt(o.lots) + " at " + price(o.tick) + note, function () { return market.connect(signer).placeOrder(o.side, o.lots, o.tick); });
    }).catch(function () { send((o.side === 0 ? "Buy " : "Sell ") + fmt(o.lots) + " at " + price(o.tick), function () { return market.connect(signer).placeOrder(o.side, o.lots, o.tick); }); });
  });
  ["tnSide", "tnLots", "tnPrice"].forEach(function (id) { $(id).addEventListener("input", quote); });
  $("tnClosed").addEventListener("click", function (ev) { var b = ev.target.closest && ev.target.closest("[data-act]"); if (b) act(b.getAttribute("data-act"), Number(b.getAttribute("data-e"))); });
  $("tnRefresh").addEventListener("click", refresh);
  if (window.ethereum && window.ethereum.on) {
    window.ethereum.on("accountsChanged", async function (a) { me = a && a[0] ? a[0] : null; signer = null; if (me) { try { signer = await new E.BrowserProvider(window.ethereum).getSigner(); } catch (e) { me = null; } } refresh(); });
    window.ethereum.on("chainChanged", function () { signer = null; me = null; refresh(); });
  }

  // start when the page is shown; read the chain every 20 seconds while it is on screen
  function start() { if (started || root.hidden) return; started = true; quote(); refresh(); setInterval(tick, 1000); setInterval(function () { if (!root.hidden && !busy && document.visibilityState === "visible") refresh(); }, 20000); }
  window.addEventListener("hashchange", function () { setTimeout(start, 0); });
  setTimeout(start, 0);
})();
