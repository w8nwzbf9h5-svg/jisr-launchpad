/* Landing Pad on Solana, option 1 (the classic curve): the page. Reads the program through
   web/solana/casino.js and asks the visitor's Phantom wallet to sign. The wallet's key never leaves the wallet.
   Coins trade against SOL on pump.fun's curve; there is no floor. */
(function () {
  "use strict";
  const web3 = window.solanaWeb3, K = window.LandingCasino, C = window.JISR_SOLANA;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const short = (k) => { const s = String(k); return s.slice(0, 4) + "…" + s.slice(-4); };
  const SLIP_BPS = 100n; // 1%
  const TEST = C.test !== false;
  let asked = ""; try { asked = new URLSearchParams(location.search).get("net") || ""; } catch (_) { asked = ""; }
  const netQuery = asked ? "?net=" + encodeURIComponent(C.key) : "";

  const S = {
    conn: null, programId: null, cfg: null, provider: null, wallet: null, sol: 0n,
    view: "board", coins: [], cur: null, m: null, held: 0n, tab: "buy", buyAmt: "", sellAmt: "", busy: false, loaded: false, loadError: ""
  };

  /* ---------- formatting ---------- */
  function fNum(n, digits) {
    if (n >= 1e9) return (n / 1e9).toFixed(2) + "B";
    if (n >= 1e6) return (n / 1e6).toFixed(2) + "M";
    if (n >= 1e4) return (n / 1e3).toFixed(1) + "K";
    return n.toLocaleString("en-US", { maximumFractionDigits: digits == null ? 2 : digits });
  }
  const fSol = (v) => { const n = Number(v) / 1e9; return (n !== 0 && Math.abs(n) < 0.001 ? n.toPrecision(2).replace(/\.?0+$/, "") : fNum(n, 4)) + " SOL"; };
  const fTok = (v) => fNum(Number(v) / 10 ** K.DECIMALS, 2);
  function parseAmount(text, decimals) {
    const t = String(text || "").replace(/,/g, "").trim();
    if (!/^\d*\.?\d*$/.test(t) || t === "" || t === ".") return null;
    const [a, b = ""] = t.split(".");
    try { return BigInt(a || "0") * 10n ** BigInt(decimals) + BigInt((b + "0".repeat(decimals)).slice(0, decimals) || "0"); } catch (_) { return null; }
  }
  let toastTimer;
  function toast(msg, ms) { const el = $("#toast"); el.textContent = msg; el.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, ms || 5000); }

  /* ---------- errors ---------- */
  const PROGRAM_ERRORS = {
    6000: "Enter an amount greater than zero.", 6001: "The curve does not have that many coins left.", 6002: "The pool does not hold that much.",
    6003: "The amount is too large.", 6004: "The price moved past the limit. Check the new quote and try again.",
    6005: "The name needs 2 to 32 characters, the ticker 2 to 10, and the link at most 200.",
    6006: "Only the wallet that deployed the program can start it.", 6007: "Only the wallet the admin named can accept the role."
  };
  function explain(e) {
    const t = String((e && (e.message || e)) || "");
    if ((e && e.code === 4001) || /user rejected|rejected the request|cancell?ed/i.test(t)) return "You cancelled the request in your wallet.";
    const custom = /"Custom":\s*(\d+)/.exec(t) || /custom program error: 0x([0-9a-f]+)/i.exec(t);
    if (custom) { const code = /0x/i.test(custom[0]) ? parseInt(custom[1], 16) : Number(custom[1]); if (PROGRAM_ERRORS[code]) return PROGRAM_ERRORS[code]; if (code === 1) return "Not enough SOL for this trade."; }
    if (/may not be used to pay transaction fees|InvalidAccountForFee|no record of a prior credit|insufficient lamports|insufficient funds|InsufficientFundsForFee|AccountNotFound/i.test(t))
      return "Your wallet does not have enough SOL on " + C.name + " for this." + (TEST ? (helperKey() ? " Press “Get test SOL” in the bar at the top, then try again." : " Get some at faucet.solana.com (choose devnet), then try again.") : "");
    if (/blockhash not found|block height exceeded|expired/i.test(t)) return "The request took too long and expired. Try again.";
    if (/failed to fetch|networkerror|429|too many requests/i.test(t)) return "The Solana network did not answer. Try again in a moment.";
    return t.length > 180 ? t.slice(0, 180) + "…" : t || "Something went wrong.";
  }

  /* ---------- wallet ---------- */
  const findProvider = () => (window.phantom && window.phantom.solana && window.phantom.solana.isPhantom ? window.phantom.solana : window.solana && window.solana.isPhantom ? window.solana : window.solana || null);
  const onPhone = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent || "");
  async function connect() {
    const p = findProvider();
    if (!p) {
      if (onPhone()) { toast("Opening this page in the Phantom app…"); location.href = "https://phantom.app/ul/browse/" + encodeURIComponent(location.href) + "?ref=" + encodeURIComponent(location.origin); return; }
      toast("No Solana wallet found. Install Phantom, or open this page in Phantom's browser."); return;
    }
    try {
      const r = await p.connect();
      S.provider = p; S.wallet = new web3.PublicKey(String((r && r.publicKey) || p.publicKey));
      if (p.on) p.on("accountChanged", () => location.reload());
      await refresh();
    } catch (e) { toast(explain(e)); }
  }
  /* Ask the wallet to sign, then send through this page's own connection, so the wallet's network setting does not matter. */
  async function send(ixs) {
    const t = new web3.Transaction().add(...ixs);
    t.feePayer = S.wallet;
    const bh = await S.conn.getLatestBlockhash();
    t.recentBlockhash = bh.blockhash;
    const signed = await S.provider.signTransaction(t);
    const sig = await S.conn.sendRawTransaction(signed.serialize());
    const res = await S.conn.confirmTransaction({ signature: sig, blockhash: bh.blockhash, lastValidBlockHeight: bh.lastValidBlockHeight }, "confirmed");
    if (res.value.err) throw new Error(JSON.stringify(res.value.err));
    return sig;
  }
  async function run(label, fn) {
    if (S.busy) return;
    if (!S.wallet) { await connect(); if (!S.wallet) return; }
    S.busy = true; document.body.classList.add("busy");
    try { toast(label, 60000); await fn(); }
    catch (e) { toast(explain(e), 8000); }
    // the page counts as busy until it shows the new state, so nothing can be pressed against old numbers
    finally { try { await refresh(); } catch (_) { /* shown on next load */ } S.busy = false; document.body.classList.remove("busy"); }
  }

  /* ---------- reading ---------- */
  const mk = () => new web3.PublicKey(S.cur);
  async function refresh() {
    S.loadError = "";
    try {
      S.cfg = await K.getConfig(S.conn, S.programId);
      if (S.cfg) {
        S.coins = await K.getCoins(S.conn, S.programId, S.cfg.coinCount, 60);
        S.m = S.cur ? S.coins.find((c) => c.mint.toBase58() === S.cur) || await K.getCoin(S.conn, S.programId, mk()) : null;
      }
      if (S.wallet) { const b = await K.getBalances(S.conn, S.wallet, S.m ? S.m.mint : null); S.sol = b.sol; S.held = b.coin; }
    } catch (e) { S.loadError = explain(e); }
    S.loaded = true;
    render();
  }

  /* ---------- pages ---------- */
  const ava = (m, cls) => '<span class="ava ' + (cls || "") + '" aria-hidden="true">' + esc((m.symbol || "?").slice(0, 2)) + "</span>";
  const pills = (m) => m.complete ? '<span class="pill floor">Open pool</span>' : '<span class="pill buy">On the curve</span>';
  const shown = () => (!S.programId || !S.loaded || S.loadError || !S.cfg ? "setup" : S.view);
  function render() {
    const w = $("#walletBtn");
    w.classList.toggle("on", !!S.wallet);
    $("#walletTxt").textContent = S.wallet ? short(S.wallet.toBase58()) + " · " + fSol(S.sol) : "Connect Phantom";
    $("#stripTxt").innerHTML = "<b>" + esc(C.name) + ".</b> " + (TEST ? "Test network. Coins and SOL here have no value." : "Trades here use real SOL.") +
      (TEST && S.wallet && S.sol < LOW_SOL ? (helperKey() ? ' <button class="linkbtn" data-act="solFaucet">Get test SOL</button>' : ' <a class="linkbtn" href="https://faucet.solana.com" target="_blank" rel="noopener">Get devnet SOL</a>') : "");
    for (const v of ["board", "coin", "launch", "setup"]) $("#v-" + v).hidden = v !== shown();
    document.querySelectorAll("nav [data-act=nav]").forEach((b) => b.setAttribute("aria-current", b.dataset.v === S.view ? "page" : "false"));
    document.querySelectorAll("a[data-pad]").forEach((a) => { a.href = "solana.html" + netQuery; });
    document.querySelectorAll("a[data-classic]").forEach((a) => { a.href = "solana-classic.html" + netQuery; });
    if (shown() === "setup") renderSetup();
    else if (S.view === "board") renderBoard();
    else if (S.view === "coin") renderCoin();
    $("#foot").innerHTML = "Network: " + esc(C.name) + ". Classic-curve program " + (S.programId ? '<span class="num">' + esc(S.programId.toBase58()) + "</span>" : "not deployed") +
      '. Not audited. Use at your own risk. <a class="linkbtn" href="whitepaper.html">White paper</a> <a class="linkbtn" href="https://x.com/landingpadfun" rel="noopener">X</a> <a class="linkbtn" href="https://t.me/landingpadfun" rel="noopener">Telegram</a> <a class="linkbtn" href="https://github.com/w8nwzbf9h5-svg/jisr-launchpad" rel="noopener">GitHub</a> <a class="linkbtn" href="./#contact">Contact us</a>';
  }
  function renderSetup() {
    const el = $("#v-setup");
    if (!S.programId) { el.innerHTML = '<div class="card"><h2>The classic curve is not on ' + esc(C.name) + ' yet</h2><p class="note">Option 2, Landing Pad with the floor, is on the <a data-pad href="solana.html">Solana page</a>. The classic curve on the Ethereum-family test network is on the <a href="app.html">launch page</a>.</p></div>'; return; }
    if (!S.loaded) { el.innerHTML = '<div class="empty">Reading ' + esc(C.name) + "…</div>"; return; }
    if (S.loadError) { el.innerHTML = '<div class="card"><h2>Could not read the network</h2><p class="note">' + esc(S.loadError) + '</p><button class="btn" data-act="refresh">Try again</button></div>'; return; }
    el.innerHTML = '<div class="card"><h2>Start the classic curve on ' + esc(C.name) + "</h2>" +
      '<p class="note">The program is deployed and has not been started. Only the wallet that deployed it can start it, in one transaction. That wallet becomes the admin, whose only powers are to name the wallet that receives the 0.50% platform part of the fee and to hand the admin role on.</p>' +
      (TEST ? '<button class="btn primary" data-act="init">Start with the deployer wallet</button>' : '<p class="note">On the real network this is done at deployment.</p>') + "</div>";
  }
  function renderBoard() {
    const el = $("#rows");
    renderAdmin();
    if (!S.coins.length) { el.innerHTML = '<div class="empty">No coins yet on the classic curve. <button class="linkbtn" data-act="nav" data-v="launch">Launch the first one.</button></div>'; return; }
    el.innerHTML = S.coins.map((m) =>
      '<button class="row" data-act="open" data-v="' + esc(m.mint.toBase58()) + '">' + ava(m) +
      '<span><span class="name">' + esc(m.name) + '</span><br><span class="tick">$' + esc(m.symbol) + " · " + short(m.mint.toBase58()) + "</span></span>" +
      '<span class="mc">' + fSol(K.marketCap(m)) + "<small>MARKET CAP</small></span>" +
      '<span class="prog"><span class="runway' + (m.complete ? " done" : "") + '" role="img" aria-label="' + Math.floor(K.curvePct(m)) + ' percent of the curve sold"><i style="width:' + K.curvePct(m) + '%"></i></span></span>' +
      '<span class="st">' + pills(m) + "</span></button>").join("");
  }
  function renderCoin() {
    const m = S.m, el = $("#v-coin");
    if (!m) { el.innerHTML = '<button class="back" data-act="nav" data-v="board">← All coins</button><div class="empty">Coin not found.</div>'; return; }
    const mine = S.wallet && m.feeWallet.equals(S.wallet), moved = !m.feeWallet.equals(m.creator);
    const sold = m.complete ? K.TOTAL_SUPPLY - m.realTokens : K.CURVE_SUPPLY - m.realTokens;
    el.innerHTML =
      '<button class="back" data-act="nav" data-v="board">← All coins</button>' +
      '<div class="chead">' + ava(m, "big") + "<div><h1>" + esc(m.name) + '</h1><p><span class="num">$' + esc(m.symbol) + '</span> · created by <span class="num">' + short(m.creator.toBase58()) + "</span>" + (S.wallet && m.creator.equals(S.wallet) ? " (you)" : "") + " · " + esc(C.name) + " · classic curve</p></div></div>" +
      '<div class="cgrid"><div class="col">' +
        '<div class="card stats o1"><div><strong>' + fSol(K.marketCap(m)) + "</strong><small>Market cap</small></div><div><strong>" + fSol(K.price(m) / 1000n) + "</strong><small>Price of 1M coins</small></div><div><strong>" + fTok(S.held) + "</strong><small>You hold</small></div></div>" +
        '<div class="card o2"><div class="gradline"><span class="label">' + (m.complete ? "Curve complete" : "Curve progress") + '</span><span class="pills">' + pills(m) + "</span></div>" +
          '<div class="runway' + (m.complete ? " done" : "") + '"><i style="width:' + K.curvePct(m) + '%"></i></div><p class="note">' +
          (m.complete ? "The curve sold out. The coin now trades in an open pool in the same program, with no cap." : fTok(K.CURVE_SUPPLY - m.realTokens) + " of 793.10M curve coins are sold. When they sell out, at about 85 SOL paid in, the coin goes on as an open pool.") + "</p></div>" +
        '<div class="card"><span class="label">What backs this coin</span><div class="wallbox">' +
          '<div class="kv"><span>SOL in the pool</span><b class="num">' + fSol(m.realSol) + "</b></div>" +
          '<div class="kv"><span>Coins held by buyers</span><b class="num">' + fTok(sold) + "</b></div>" +
          '<div class="kv"><span>Floor</span><b class="num">None</b></div>' +
          '<p class="hint">There is no floor on the classic curve. The price is set only by buying and selling, and it can fall to nearly zero. Early buyers pay less than later ones. Option 2, Landing Pad, has a covered floor: <a data-pad href="solana.html' + netQuery + '">see it on Solana</a>.</p></div></div>' +
        '<div class="card"><span class="label">Creator\'s part of the fee</span><div class="wallbox">' +
          '<div class="kv"><span>Waiting to be collected</span><b class="num">' + fSol(m.creatorFees) + (m.creatorFees > 0n ? ' <button class="chip sm" data-act="collect">Pay it out</button>' : "") + "</b></div>" +
          '<div class="kv"><span>Collected so far</span><b class="num">' + fSol(m.creatorFeesPaid) + "</b></div>" +
          '<div class="kv"><span>Goes to</span><b class="num">' + short(m.feeWallet.toBase58()) + (moved ? " (handed on by the creator)" : " (the creator)") + "</b></div>" +
          (mine ? '<div class="kv"><span>You hold the right to it</span><b><button class="chip sm" data-act="moveFee">Hand it to another wallet</button></b></div>' : "") +
          '<p class="hint">0.30% of every trade. Anyone can press “Pay it out”; the SOL goes only to the wallet shown here.</p></div></div>' +
        '<div class="card"><span class="label">Launchpad\'s part of the fee</span><div class="wallbox">' +
          '<div class="kv"><span>Waiting to be collected</span><b class="num">' + fSol(m.platformFees) + (m.platformFees > 0n ? ' <button class="chip sm" data-act="collectPlatform">Pay it out</button>' : "") + "</b></div>" +
          '<div class="kv"><span>Collected so far</span><b class="num">' + fSol(m.platformFeesPaid) + "</b></div>" +
          '<div class="kv"><span>Goes to</span><b class="num">' + short(S.cfg.platformWallet.toBase58()) + " (the platform wallet)</b></div>" +
          '<p class="hint">0.50% of every trade. It waits on the coin, so a trade pays no outside wallet and no wallet can stop one.</p></div></div>' +
      '</div><div class="side"><div class="card" id="trade"></div></div></div>';
    renderTrade();
  }
  function renderTrade() {
    const m = S.m, el = $("#trade"); if (!m || !el) return;
    const buy = S.tab === "buy";
    el.innerHTML =
      '<div class="tabs" role="tablist"><button role="tab" data-act="tab" data-v="buy" aria-selected="' + buy + '">Buy</button><button role="tab" data-act="tab" data-v="sell" aria-selected="' + !buy + '">Sell</button></div>' +
      (buy
        ? '<div class="field"><label for="buyAmt">You pay</label><div class="amt-in"><input id="buyAmt" inputmode="decimal" autocomplete="off" placeholder="0" value="' + esc(S.buyAmt) + '"><span>SOL</span></div><div class="hint">Your balance: ' + fSol(S.sol) + "</div></div>"
        : '<div class="field"><label for="sellAmt">You sell</label><div class="amt-in"><input id="sellAmt" inputmode="decimal" autocomplete="off" placeholder="0" value="' + esc(S.sellAmt) + '"><span>$' + esc(m.symbol) + '</span></div><div class="hint">You hold ' + fTok(S.held) + ' <button class="linkbtn" data-act="sellMax">Sell all</button></div></div>') +
      '<div id="quote" class="quote"></div><button class="btn ' + (buy ? "primary" : "sell") + ' wide" id="goBtn" data-act="' + (buy ? "buy" : "sell") + '">' + (buy ? "Buy" : "Sell") + " $" + esc(m.symbol) + "</button>";
    renderQuote();
  }
  /* The plan for the amount typed: what will be sent, and the lines to show. */
  function plan() {
    const m = S.m, fee = (Number(K.FEE_BPS) / 100).toFixed(2);
    if (S.tab === "buy") {
      const pay = parseAmount(S.buyAmt, 9);
      if (pay === null || pay <= 0n) return { html: '<div class="sub">Enter how much SOL to pay. The 1.25% fee is included.</div>' };
      const coins = K.tokensForBudget(m, pay);
      if (coins <= 0n) return { html: '<div class="warn">' + (m.realTokens === 0n ? "The pool has no coins left to sell right now." : "That amount is too small to buy a coin.") + "</div>" };
      const q = K.quoteBuy(m, coins), capped = !m.complete && coins === m.realTokens && q.total < pay - pay / 100n;
      return { ok: true, kind: "buy", coins, q, html:
        '<div class="kv"><span>Coins you receive</span><b>' + fTok(coins) + " $" + esc(m.symbol) + "</b></div>" +
        '<div class="kv"><span>You pay, fee included</span><b>' + fSol(q.total) + "</b></div>" +
        '<div class="kv"><span>Fee (' + fee + '%)</span><b>' + fSol(q.fee) + "</b></div>" +
        '<div class="kv"><span>Share of the supply</span><b>' + (Number(coins * 100000n / K.TOTAL_SUPPLY) / 1000).toFixed(3) + "%</b></div>" +
        (capped ? '<div class="sub">This buys every coin left on the curve, so it costs less than you entered.</div>' : "") +
        (S.wallet && q.total > S.sol ? '<div class="warn">Your wallet holds ' + fSol(S.sol) + ", less than this buy costs.</div>" : "") +
        '<div class="flag">No floor: if others sell before you, you can lose most of what you pay.</div>' };
    }
    const coins = parseAmount(S.sellAmt, K.DECIMALS);
    if (coins === null || coins <= 0n) return { html: '<div class="sub">Enter how many coins to sell.</div>' };
    if (S.wallet && coins > S.held) return { html: '<div class="warn">You hold ' + fTok(S.held) + " $" + esc(m.symbol) + ".</div>" };
    let q; try { q = K.quoteSell(m, coins); } catch (_) { return { html: '<div class="warn">The pool does not hold enough SOL for a sale of that size.</div>' }; }
    return { ok: true, kind: "sell", coins, q, html:
      '<div class="kv"><span>You receive, after the fee</span><b>' + fSol(q.net) + "</b></div>" +
      '<div class="kv"><span>Fee (' + fee + '%)</span><b>' + fSol(q.fee) + "</b></div>" };
  }
  function renderQuote() {
    const el = $("#quote"); if (!el || !S.m) return;
    const p = plan();
    el.innerHTML = p.html;
    const b = $("#goBtn"); if (b) b.disabled = !p.ok || S.busy;
  }
  async function doBuy() {
    await run("Confirm the purchase in your wallet…", async () => {
      await refresh(); const p = plan(); if (!p.ok || p.kind !== "buy") return;
      await send(K.buyIxs(S.programId, S.wallet, S.m.mint, p.coins, p.q.total + p.q.total * SLIP_BPS / 10000n));
      S.buyAmt = ""; toast("Bought " + fTok(p.coins) + " $" + S.m.symbol + ".");
    });
  }
  async function doSell() {
    await run("Confirm the sale in your wallet…", async () => {
      await refresh(); const p = plan(); if (!p.ok || p.kind !== "sell") return;
      await send(K.sellIxs(S.programId, S.wallet, S.m.mint, p.coins, p.q.net - p.q.net * SLIP_BPS / 10000n));
      S.sellAmt = ""; toast("Sold " + fTok(p.coins) + " $" + S.m.symbol + " for about " + fSol(p.q.net) + ".");
    });
  }
  async function doLaunch() {
    const name = $("#lName").value.trim(), symbol = $("#lTicker").value.trim().toUpperCase(), link = $("#lLink").value.trim(), err = $("#lErr");
    const bad = (msg) => { err.textContent = msg; err.hidden = false; };
    const size = (s) => new TextEncoder().encode(s).length;
    err.hidden = true;
    if (size(name) < 2 || size(name) > 32) return bad("The name needs 2 to 32 characters.");
    if (!/^[A-Z0-9]{2,10}$/.test(symbol)) return bad("The ticker needs 2 to 10 letters or digits.");
    if (link && (!/^https:\/\/\S+$/.test(link) || size(link) > K.MAX_URI)) return bad("The link must start with https:// and be at most 200 characters.");
    await run("Confirm the launch in your wallet…", async () => {
      const cfg = await K.getConfig(S.conn, S.programId);
      await send(K.createIxs(S.programId, S.wallet, cfg.coinCount, name, symbol, link));
      S.cur = K.mintAddress(S.programId, cfg.coinCount).toBase58(); S.view = "coin"; location.hash = "coin/" + S.cur;
      $("#lName").value = ""; $("#lTicker").value = ""; $("#lLink").value = "";
      toast("$" + symbol + " is live on the classic curve.");
    });
  }
  async function doMoveFee() {
    const to = window.prompt("The wallet that will receive the creator's part of the fee from now on, with anything not yet collected:");
    if (!to) return;
    let key; try { key = new web3.PublicKey(to.trim()); } catch (_) { toast("That is not a Solana address."); return; }
    if (!web3.PublicKey.isOnCurve(key.toBytes())) { toast("Enter a wallet address, not a token account or a program."); return; }
    await run("Confirm in your wallet…", async () => { await send(K.moveFeeRightIxs(S.programId, S.m.mint, S.wallet, key)); toast("The right to the creator's part now belongs to " + short(key.toBase58()) + "."); });
  }
  /* The admin's card: shown only to the admin and to the wallet the admin named. */
  function renderAdmin() {
    const el = $("#adminCard"); if (!el) return;
    const c = S.cfg, me = S.wallet;
    const isAdmin = me && c && c.admin.equals(me), isNext = me && c && c.pendingAdmin && c.pendingAdmin.equals(me);
    if (!isAdmin && !isNext) { el.hidden = true; el.innerHTML = ""; return; }
    const waiting = S.coins.reduce((n, x) => n + x.platformFees, 0n);
    el.hidden = false;
    el.innerHTML = '<span class="label">Launchpad admin</span>' +
      (isNext ? '<p class="note">The admin named this wallet to take over the admin role.</p><button class="btn primary" data-act="acceptAdmin">Accept the admin role</button>' : "") +
      (isAdmin ? '<div class="kv"><span>Platform wallet</span><b class="num">' + short(c.platformWallet.toBase58()) + "</b></div>" +
        '<div class="kv"><span>Launchpad\'s part waiting on the listed coins</span><b class="num">' + fSol(waiting) + "</b></div>" +
        (c.pendingAdmin ? '<div class="kv"><span>Named to take over</span><b class="num">' + short(c.pendingAdmin.toBase58()) + "</b></div>" : "") +
        '<div class="chips" style="margin-top:8px">' + (waiting > 0n ? '<button class="chip sm" data-act="collectAll">Pay it all to the platform wallet</button>' : "") +
        '<button class="chip sm" data-act="setPlatform">Change the platform wallet</button><button class="chip sm" data-act="proposeAdmin">Hand the admin role on</button></div>' +
        '<p class="hint">The admin can change the platform wallet and hand this role on. Nothing else: no coin can be paused, and no SOL can be taken.</p>' : "");
  }
  async function doCollectAll() {
    await run("Confirm in your wallet…", async () => {
      const due = S.coins.filter((x) => x.platformFees > 0n).slice(0, 12); // what fits in one transaction
      if (!due.length) return;
      await send(due.flatMap((x) => K.collectPlatformIxs(S.programId, x.mint, S.cfg.platformWallet)));
      toast("The launchpad's part of " + due.length + " coin" + (due.length > 1 ? "s" : "") + " was paid to the platform wallet.");
    });
  }
  async function doAdmin(what) {
    const to = window.prompt(what === "platform" ? "The wallet that will receive the launchpad's 0.50% from now on:" : "The wallet that will take over the admin role. It must accept on this page:");
    if (!to) return;
    let key; try { key = new web3.PublicKey(to.trim()); } catch (_) { toast("That is not a Solana address."); return; }
    if (!web3.PublicKey.isOnCurve(key.toBytes())) { toast("Enter a wallet address, not a token account or a program."); return; }
    await run("Confirm in your wallet…", async () => {
      await send([what === "platform" ? K.setPlatformWalletIx(S.programId, S.wallet, key) : K.proposeAdminIx(S.programId, S.wallet, key)]);
      toast(what === "platform" ? "The platform wallet is now " + short(key.toBase58()) + "." : short(key.toBase58()) + " can now accept the admin role on this page.");
    });
  }
  /* Devnet only: the public deployer key left over from the deployment hands a little SOL to a wallet that has none. */
  const LOW_SOL = 50000000n, HELP_LAMPORTS = 200000000;
  function helperKey() {
    const h = C.feeHelperSeed;
    if (!TEST || !/^[0-9a-f]{64}$/.test(h || "")) return null;
    try { return web3.Keypair.fromSeed(Uint8Array.from(h.match(/../g).map((b) => parseInt(b, 16)))); } catch (_) { return null; }
  }
  async function doSolFaucet() {
    const kp = helperKey();
    if (!kp || S.busy) return;
    if (!S.wallet) { await connect(); if (!S.wallet) return; }
    S.busy = true; document.body.classList.add("busy");
    try {
      toast("Sending test SOL to your wallet…", 60000);
      if (BigInt(await S.conn.getBalance(S.wallet)) >= LOW_SOL) { toast("Your wallet already has test SOL."); return; }
      if ((await S.conn.getBalance(kp.publicKey)) < HELP_LAMPORTS + 10000000) { toast("The shared devnet SOL is used up. Get some for your wallet at faucet.solana.com (choose devnet).", 9000); return; }
      const t = new web3.Transaction().add(web3.SystemProgram.transfer({ fromPubkey: kp.publicKey, toPubkey: S.wallet, lamports: HELP_LAMPORTS }));
      t.feePayer = kp.publicKey;
      const bh = await S.conn.getLatestBlockhash();
      t.recentBlockhash = bh.blockhash;
      t.sign(kp);
      const sig = await S.conn.sendRawTransaction(t.serialize());
      const res = await S.conn.confirmTransaction({ signature: sig, blockhash: bh.blockhash, lastValidBlockHeight: bh.lastValidBlockHeight }, "confirmed");
      if (res.value.err) throw new Error(JSON.stringify(res.value.err));
      toast("0.2 test SOL added to your wallet.");
    } catch (e) { toast(explain(e), 8000); }
    finally { try { await refresh(); } catch (_) { /* shown on next load */ } S.busy = false; document.body.classList.remove("busy"); }
  }

  /* ---------- wiring ---------- */
  function go(view, cur) {
    S.view = view; S.cur = cur || null; if (view !== "coin") { S.m = null; S.held = 0n; }
    const h = view === "coin" ? "coin/" + cur : view === "launch" ? "launch" : "";
    if (location.hash.slice(1) !== h) location.hash = h; else { render(); if (S.programId) refresh(); }
    window.scrollTo(0, 0);
  }
  function route() {
    const h = location.hash.slice(1);
    if (h.startsWith("coin/")) { S.view = "coin"; S.cur = h.slice(5); }
    else if (h === "launch") { S.view = "launch"; S.cur = null; }
    else { S.view = "board"; S.cur = null; }
  }
  document.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-act]"); if (!b) return;
    const a = b.dataset.act, v = b.dataset.v;
    if (a === "connect") connect();
    else if (a === "nav") go(v);
    else if (a === "open") go("coin", v);
    else if (a === "refresh") refresh();
    else if (a === "tab") { S.tab = v; renderTrade(); }
    else if (a === "sellMax") { S.sellAmt = (Number(S.held) / 10 ** K.DECIMALS).toString(); renderTrade(); }
    else if (a === "buy") doBuy();
    else if (a === "sell") doSell();
    else if (a === "launch") doLaunch();
    else if (a === "collect") run("Confirm in your wallet…", async () => { await send(K.collectIxs(S.programId, S.m.mint, S.m.feeWallet)); toast("The creator's part was paid to " + short(S.m.feeWallet.toBase58()) + "."); });
    else if (a === "collectPlatform") run("Confirm in your wallet…", async () => { await send(K.collectPlatformIxs(S.programId, S.m.mint, S.cfg.platformWallet)); toast("The launchpad's part was paid to the platform wallet."); });
    else if (a === "collectAll") doCollectAll();
    else if (a === "acceptAdmin") run("Confirm in your wallet…", async () => { await send([K.acceptAdminIx(S.programId, S.wallet)]); toast("You are the admin now."); });
    else if (a === "setPlatform") doAdmin("platform");
    else if (a === "proposeAdmin") doAdmin("admin");
    else if (a === "moveFee") doMoveFee();
    else if (a === "solFaucet") doSolFaucet();
    else if (a === "init") run("Confirm in your wallet to start the program…", async () => { await send([K.initializeIx(S.programId, S.wallet, S.wallet)]); toast("The classic curve is started."); });
  });
  document.addEventListener("input", (ev) => {
    if (ev.target.id === "buyAmt") { S.buyAmt = ev.target.value; renderQuote(); }
    else if (ev.target.id === "sellAmt") { S.sellAmt = ev.target.value; renderQuote(); }
  });
  window.addEventListener("hashchange", () => { const was = S.cur; route(); if (S.cur !== was) { S.m = null; S.held = 0n; } render(); if (S.programId) refresh(); });

  route();
  if (C.casinoProgramId) { try { S.programId = new web3.PublicKey(C.casinoProgramId); S.conn = new web3.Connection(C.rpcUrl, "confirmed"); } catch (_) { S.programId = null; } }
  render();
  if (S.programId) {
    refresh();
    setInterval(() => { if (S.view === "coin" && !S.busy && document.visibilityState === "visible" && !["buyAmt", "sellAmt"].includes((document.activeElement || {}).id)) refresh(); }, 20000);
  }
  window.LANDING_CASINO_APP = { state: S, refresh };
})();
