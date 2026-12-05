/* Landing Pad on Solana: the page. Reads the program through web/solana/jisr-solana.js and asks the
   visitor's Phantom wallet to sign. The wallet's key never leaves the wallet. */
(function () {
  "use strict";
  const web3 = window.solanaWeb3, J = window.JisrSolana, C = window.JISR_SOLANA;
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const tr = (window.JISR_I18N && window.JISR_I18N.t) || ((text, vars) => (vars ? text.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m)) : text));
  const short = (k) => { const s = String(k); return s.slice(0, 4) + "…" + s.slice(-4); };
  const SLIP_BPS = 100n; // 1%
  /* A buy that moves the price a lot is worth sandwiching: a bot buys just before it and sells right after. The bot's
     gain grows with the price change the buyer allows, so such a buy allows only 0.2% (see poef experiments, R-20). */
  const BIG_MOVE = 0.08, TIGHT_SLIP_BPS = 20n;
  /* On a test network the page offers test dollars, free SOL for fees and the one-time setup. On the real
     network (test: false in config.js) none of that exists: the reserve currency is real and setup is done at deployment. */
  const TEST = C.test !== false, CUR = TEST ? "test $" : C.stableName || "USDC";

  const S = {
    conn: null, programId: null, cfg: null, dec: 6, stableReady: false,
    provider: null, wallet: null, sol: 0n, stable: 0n,
    view: "board", markets: [], cur: null, m: null, held: 0n,
    tab: "buy", protect: 0, kept: 0n, reinjected: 0n, reinjPct: 50, buyAmt: "", sellAmt: "", busy: false, loaded: false, loadError: "",
    mode: "instant", laneTol: 200, lane: [], laneOwed: null
  };

  /* ---------- formatting ---------- */
  const unit = () => 10n ** BigInt(S.dec);
  function fNum(v, decimals, digits) {
    const n = Number(v) / 10 ** decimals;
    if (n >= 1e9) return (n / 1e9).toFixed(2) + "B";
    if (n >= 1e6) return (n / 1e6).toFixed(2) + "M";
    if (n >= 1e4) return (n / 1e3).toFixed(1) + "K";
    return n.toLocaleString("en-US", { maximumFractionDigits: digits == null ? 2 : digits, minimumFractionDigits: digits === 2 ? 2 : 0 });
  }
  const fUsd = (v) => "$" + fNum(v, S.dec, 2);
  const fTok = (v) => fNum(v, J.COIN_DECIMALS, 2);
  /* price is stablecoin base units per coin base unit, scaled by 1e18 */
  function fPrice(p) {
    const perCoin = Number(p) * 10 ** J.COIN_DECIMALS / 1e18 / 10 ** S.dec;
    return "$" + (perCoin >= 1 ? perCoin.toFixed(2) : perCoin >= 0.01 ? perCoin.toFixed(4) : perCoin.toPrecision(3).replace(/0+$/, "").replace(/\.$/, ""));
  }
  const mcap = (m) => J.marketCap(J.currentPrice(m));
  const soldPct = (m) => Math.min(100, Number(m.floorOut * 10000n / J.SALE_SUPPLY) / 100);
  function parseAmount(text, decimals) {
    const t = String(text || "").replace(/,/g, "").trim();
    if (!/^\d*\.?\d*$/.test(t) || t === "" || t === ".") return null;
    const [a, b = ""] = t.split(".");
    try { return BigInt(a || "0") * 10n ** BigInt(decimals) + BigInt((b + "0".repeat(decimals)).slice(0, decimals) || "0"); } catch (_) { return null; }
  }
  let toastTimer;
  function toast(msg, ms) { const el = $("#toast"); el.textContent = msg; el.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { el.hidden = true; }, ms || 5000); }
  const tx = (sig) => C.explorer + "/tx/" + sig + (C.clusterParam || "");

  /* ---------- errors ---------- */
  const PROGRAM_ERRORS = {
    6000: "Enter an amount greater than zero.", 6001: "The price moved past the limit. Check the new quote and try again.",
    6002: "The coins above the floor are sold out.", 6003: "More coins offered than are held by buyers.",
    6004: "One wallet can hold 2.5% of the supply at most.", 6005: "The name must be 2 to 32 letters, the ticker 2 to 10, and the details short.",
    6006: "Only the admin can do this.", 6007: "This stablecoin is not supported.", 6008: "The amount is too large.",
    6011: "The creator's wallet can hold 5% of the supply at most.",
    6012: "The creator's coins are locked: nothing can be sold for 30 days after launch, then 3% of what was bought unlocks each day.",
    6013: "You bought this coin a moment ago. A wallet can sell or send a coin about 4 seconds after buying it; wait a moment and try again.",
    6014: "The total fee can never pass 2%.",
    6015: "A promotion can run 90 days at most."
  };
  function explain(e) {
    const t = String((e && (e.message || e)) || "");
    if ((e && e.code === 4001) || /user rejected|rejected the request|cancell?ed/i.test(t)) return "You cancelled the request in your wallet.";
    // the transfer check is a second program whose error numbers overlap this one's: read its name first
    if (/CreatorLocked|cannot move coins to another wallet until day/i.test(t)) return "The creator's coins are locked: they cannot be sent to another wallet until day 64 after launch.";
    if (/CreatorCap/.test(t)) return PROGRAM_ERRORS[6011];
    if (/SameSlot|same slot it bought|seconds \(10 slots\) after buying/i.test(t)) return PROGRAM_ERRORS[6013];
    const custom = /"Custom":\s*(\d+)/.exec(t) || /custom program error: 0x([0-9a-f]+)/i.exec(t);
    if (custom) { const code = /0x/i.test(custom[0]) ? parseInt(custom[1], 16) : Number(custom[1]); if (PROGRAM_ERRORS[code]) return PROGRAM_ERRORS[code]; if (code === 1) return "Not enough balance for this trade."; }
    if (/may not be used to pay transaction fees|InvalidAccountForFee|no record of a prior credit|insufficient lamports|insufficient funds for (fee|rent)|InsufficientFundsForFee|AccountNotFound/i.test(t))
      return "Your wallet has no SOL on " + C.name + " to pay the network fee." + (!TEST ? " Add a little SOL to it, then try again." : helperKey() ? " Press “Get SOL for fees” in the bar at the top, then try again." : " Get some from faucet.solana.com, then try again.");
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
  async function send(ixs, extraSigners) {
    const t = new web3.Transaction().add(...ixs);
    t.feePayer = S.wallet;
    const bh = await S.conn.getLatestBlockhash();
    t.recentBlockhash = bh.blockhash;
    const signed = await S.provider.signTransaction(t); // the wallet signs first; the test dollar's public keys sign after
    if (extraSigners && extraSigners.length) signed.partialSign(...extraSigners);
    const sig = await S.conn.sendRawTransaction(signed.serialize());
    const res = await S.conn.confirmTransaction({ signature: sig, blockhash: bh.blockhash, lastValidBlockHeight: bh.lastValidBlockHeight }, "confirmed");
    if (res.value.err) throw new Error(JSON.stringify(res.value.err));
    await nextSlot(S.conn, res.context.slot);
    return sig;
  }
  /* A wallet cannot sell or send a coin in the slot it bought it (R-20): wait until the network is past the slot
     of the last transaction, about half a second, so the next one is not refused for that. */
  async function nextSlot(conn, slot) {
    for (let i = 0; i < 15; i++) { try { if ((await conn.getSlot("confirmed")) > slot) return; } catch (_) { return; } await new Promise((r) => setTimeout(r, 200)); }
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
  async function refresh() {
    S.loadError = "";
    try {
      S.cfg = await J.getConfig(S.conn, S.programId);
      const fNow = J.feesFromConfig && J.feesFromConfig(S.cfg); if (fNow) J.setFeeParts(fNow.creator, fNow.platform, fNow.reserve);
      const testMint = J.TEST_DOLLAR.mintKey().publicKey;
      if (S.cfg) {
        const mi = J.decodeMint(await S.conn.getAccountInfo(S.cfg.stableMint));
        S.dec = mi ? mi.decimals : 6;
        S.isTestDollar = S.cfg.stableMint.equals(testMint);
        S.markets = await J.getMarkets(S.conn, S.programId, S.cfg.coinCount, 60);
        S.markets.forEach((m) => { m.meta = J.unpackMeta(m.uri); });
        S.m = S.cur ? S.markets.find((m) => m.coinMint.toBase58() === S.cur) || null : null;
        if (S.cur && !S.m) { const one = await J.getMarket(S.conn, S.programId, new web3.PublicKey(S.cur)); if (one) { one.meta = J.unpackMeta(one.uri); S.m = one; } }
        // a coin link from before the newest build: the coin lives in an earlier program on this network, so open it there
        if (S.cur && !S.m && !S.lookedElsewhere && C.programs) {
          S.lookedElsewhere = true;
          try {
            const mint = new web3.PublicKey(S.cur), others = C.programs.filter((pr) => pr.programId !== C.programId);
            const infos = await S.conn.getMultipleAccountsInfo(others.map((pr) => J.marketAddress(new web3.PublicKey(pr.programId), mint)));
            const at = infos.findIndex((info, i) => info && info.owner.toBase58() === others[i].programId);
            if (at >= 0) { location.replace("solana.html?net=" + encodeURIComponent(others[at].key) + "#coin/" + S.cur); return; }
          } catch (_) { /* not an address, or the network did not answer: the page says the coin was not found */ }
        }
      } else {
        S.stableReady = !!J.decodeMint(await S.conn.getAccountInfo(testMint));
      }
      if (S.wallet) {
        S.sol = BigInt(await S.conn.getBalance(S.wallet));
        if (S.cfg) { const b = await J.getBalances(S.conn, S.wallet, S.cfg.stableMint, S.m ? S.m.coinMint : null); S.stable = b.stable; S.held = b.coin;
          const pr = C.protection && S.m ? await J.getProtectionAccount(S.conn, S.programId, S.m.coinMint, S.wallet).catch(() => null) : null;
          S.kept = pr ? pr.amount : 0n; S.reinjected = pr ? pr.reinjected : 0n; }
      }
    } catch (e) { S.loadError = explain(e); }
    S.loaded = true;
    render();
  }

  /* ---------- drawing ---------- */
  const ava = (m, cls) => m.meta && m.meta.image
    ? '<span class="ava ' + (cls || "") + '"><img src="' + esc(m.meta.image) + '" alt="" loading="lazy" referrerpolicy="no-referrer"></span>'
    : '<span class="ava ' + (cls || "") + '" aria-hidden="true">' + esc(m.symbol.slice(0, 2)) + "</span>";
  const pills = (m) => m.graduated ? '<span class="pill floor">Graduated</span>' : '<span class="pill buy">On sale</span>';
  function render() {
    const w = $("#walletBtn");
    w.classList.toggle("on", !!S.wallet);
    $("#walletTxt").textContent = S.wallet ? short(S.wallet.toBase58()) + (S.cfg ? " · " + fUsd(S.stable) : "") : "Connect Phantom";
    const faucet = TEST && S.cfg && S.isTestDollar ? ' <button class="linkbtn" data-act="faucet">Get 10,000 test dollars</button>' : "";
    $("#stripTxt").innerHTML = "<b>" + esc(C.name) + ".</b> " + (TEST ? "Test network. Coins and money here have no value." : "Trades here use real " + esc(CUR) + ".") + faucet +
      (S.wallet && S.sol < LOW_SOL ? " Your wallet has almost no SOL for network fees" + (!TEST ? "." : ": ") + (!TEST ? "" : helperKey()
        ? '<button class="linkbtn" data-act="solFaucet">Get SOL for fees</button>.'
        : '<a class="linkbtn" href="https://faucet.solana.com" target="_blank" rel="noopener">get devnet SOL</a>.') : "") +
      (C.peer ? ' <a class="linkbtn" href="solana.html?net=' + esc(C.peer.key) + '">' + esc(C.peer.label) + "</a>" : "") +
      "";
    $("#specPay").textContent = TEST ? "Test dollars" : CUR;
    // the option switch keeps the chosen network
    const netQuery = new URLSearchParams(location.search).get("net") ? "?net=" + encodeURIComponent(C.key) : "";
    document.querySelectorAll("a[data-classic]").forEach((a) => { a.href = "solana-classic.html" + netQuery; });
    for (const v of ["board", "coin", "launch", "setup"]) $("#v-" + v).hidden = v !== shown();
    document.querySelectorAll("nav [data-act=nav]").forEach((b) => b.setAttribute("aria-current", b.dataset.v === S.view ? "page" : "false"));
    if (shown() === "setup") renderSetup();
    else if (S.view === "board") renderBoard();
    else if (S.view === "coin") renderCoin();
    else renderLaunch();
    $("#foot").innerHTML = "Network: " + esc(C.name) + ". Program " + (S.programId ? '<span class="num">' + esc(S.programId.toBase58()) + "</span>" : "not deployed") +
      '. Not audited. Use at your own risk. <a class="linkbtn" href="whitepaper.html">White paper</a> <a class="linkbtn" href="https://x.com/landingpadfun" rel="noopener">X</a> <a class="linkbtn" href="https://t.me/landingpadfun" rel="noopener">Telegram</a> <a class="linkbtn" href="https://github.com/w8nwzbf9h5-svg/jisr-launchpad" rel="noopener">GitHub</a> <a class="linkbtn" href="./#contact">Contact us</a>' +
      (C.other ? ' · <a class="linkbtn" href="solana.html?net=' + esc(C.other.key) + '">Switch to ' + esc(C.other.name) + "</a>" : "");
  }
  /* The setup card replaces every view until the program is deployed and initialized. */
  const shown = () => (!S.programId || !S.loaded || S.loadError || !S.cfg ? "setup" : S.view);
  function renderSetup() {
    const el = $("#v-setup");
    if (!S.programId) { el.innerHTML = '<div class="card"><h2>Solana is not live yet</h2><p class="note">The Landing Pad program has not been deployed to ' + esc(C.name) + ". The Ethereum-family networks are on the <a href=\"./\">main page</a>.</p></div>"; return; }
    if (!S.loaded) { el.innerHTML = '<div class="empty">Reading the program on ' + esc(C.name) + "…</div>"; return; }
    if (S.loadError) { el.innerHTML = '<div class="card"><h2>Could not read the network</h2><p class="note">' + esc(S.loadError) + '</p><button class="btn" data-act="refresh">Try again</button></div>'; return; }
    if (!TEST) { el.innerHTML = '<div class="card"><h2>Not started yet</h2><p class="note">The program is deployed on ' + esc(C.name) + " but the launchpad has not been started. That step is part of the deployment and is not done from this page.</p></div>"; return; }
    el.innerHTML = '<div class="card"><h2>One-time setup</h2>' +
      '<p class="note">The program is deployed but not started. Starting it records the reserve currency and makes the wallet that sends this the admin and the platform wallet. The admin can change the platform wallet and nothing else.</p>' +
      '<div class="kv"><span>1. The test dollar</span><b>' + (S.stableReady ? "Ready" : '<button class="btn" data-act="mkStable">Create it</button>') + "</b></div>" +
      '<div class="kv"><span>2. Start the launchpad with your wallet</span><b><button class="btn primary" data-act="init"' + (S.stableReady ? "" : " disabled") + ">Start</button></b></div>" +
      (S.wallet && S.sol < LOW_SOL && helperKey() ? '<div class="kv"><span>Your wallet has no SOL for the network fee</span><b><button class="btn" data-act="solFaucet">Get 0.2 SOL for fees</button></b></div>' : "") +
      '<p class="hint">Each step is one transaction from your wallet and needs a little SOL on ' + esc(C.name) + ".</p></div>";
  }
  function renderBoard() {
    $("#specNet").textContent = "On " + C.name;
    renderAdmin();
    const el = $("#rows");
    if (!S.markets.length) { el.innerHTML = '<div class="empty">No coins yet on ' + esc(C.name) + '. <button class="linkbtn" data-act="nav" data-v="launch">Launch the first one.</button></div>'; return; }
    el.innerHTML = S.markets.map((m) =>
      '<button class="row" data-act="open" data-v="' + esc(m.coinMint.toBase58()) + '">' + ava(m) +
      '<span><span class="name">' + esc(m.name) + '</span><br><span class="tick">$' + esc(m.symbol) + " · " + short(m.coinMint.toBase58()) + "</span></span>" +
      '<span class="mc">' + fUsd(mcap(m)) + "<small>MARKET CAP</small></span>" +
      '<span class="prog"><span class="runway' + (m.graduated ? " done" : "") + '" role="img" aria-label="' + Math.floor(soldPct(m)) + ' percent of the sale sold"><i style="width:' + soldPct(m) + '%"></i></span></span>' +
      '<span class="st">' + pills(m) + "</span></button>").join("");
  }
  /* Shown only to the admin wallet and to a wallet named as the next admin. The admin can change the wallet
     that receives the launchpad's 0.50% fee, hand the admin role on, and set the trading fee (never above 2%) and promotions. It cannot pause or freeze anything, touch a coin or a reserve, or stop a sale. */
  function renderAdmin() {
    const el = $("#adminBox"), c = S.cfg, w = S.wallet;
    const isAdmin = w && c && c.admin.equals(w), isNext = w && c && c.pendingAdmin.equals(w);
    if (!isAdmin && !isNext) { el.innerHTML = ""; return; }
    const waiting = !c.pendingAdmin.equals(web3.PublicKey.default);
    el.innerHTML = '<div class="card"><span class="label">Launchpad admin</span>' +
      (isNext ? '<p class="note">This wallet has been named the next admin of the launchpad. Accepting takes the role over from <span class="num">' + short(c.admin.toBase58()) + '</span>.</p><button class="btn primary" data-act="admAccept">Accept the admin role</button>' : "") +
      (isAdmin ? '<p class="note">Your wallet is the admin. The admin can change the wallet that receives the launchpad&#39;s 0.50% fee, hand the admin role on, and set the trading fee (never above 2%) and promotions. It cannot pause or freeze anything, touch any coin or reserve, or stop anyone selling.</p>' +
        '<div class="kv"><span>Platform wallet now</span><b class="num">' + short(c.platformWallet.toBase58()) + "</b></div>" +
        '<div class="field"><label for="admWallet">New platform wallet</label><input type="text" id="admWallet" autocomplete="off" placeholder="Solana wallet address"></div>' +
        '<button class="btn" data-act="admWallet">Change the platform wallet</button>' +
        '<div class="field"><label for="admNext">Hand the admin role to</label><input type="text" id="admNext" autocomplete="off" placeholder="Solana wallet address"></div>' +
        '<button class="btn" data-act="admNext">Name the next admin</button>' +
        '<span class="label" style="margin-top:14px">Trading fee</span>' +
        (c.fees ? '<p class="note">Now: creator ' + (c.fees.creator / 100) + '%, launchpad ' + (c.fees.platform / 100) + '%, floor reserve ' + (c.fees.reserve / 100) + '%' + (c.promo && Date.now() / 1000 < c.promo.ends ? '; promotion until ' + new Date(c.promo.ends * 1000).toISOString().slice(0, 10) : '') + '. The total can never pass 2%.</p>' +
        '<div class="field"><label for="admFeeC">Creator %</label><input type="text" id="admFeeC" inputmode="decimal" value="' + (c.fees.creator / 100) + '"></div>' +
        '<div class="field"><label for="admFeeP">Launchpad %</label><input type="text" id="admFeeP" inputmode="decimal" value="' + (c.fees.platform / 100) + '"></div>' +
        '<div class="field"><label for="admFeeR">Floor reserve %</label><input type="text" id="admFeeR" inputmode="decimal" value="' + (c.fees.reserve / 100) + '"></div>' +
        '<button class="btn" data-act="admFees">Set the fee</button>' +
        '<div class="field"><label for="admPromoDays">Promotion length in days (0 ends it)</label><input type="text" id="admPromoDays" inputmode="numeric" value="7"></div>' +
        '<button class="btn" data-act="admPromo">Run these rates as a promotion</button>' : '<p class="note">This program build has a fixed fee.</p>') +
        '<p class="hint">' + (waiting ? 'Waiting for <span class="num">' + short(c.pendingAdmin.toBase58()) + "</span> to accept. Until then you stay the admin." : "The wallet you name becomes the admin only after it accepts here. Until then you stay the admin.") + "</p>" : "") +
      '<div class="err" id="admErr" role="alert" hidden></div></div>';
  }
  function renderCoin() {
    const m = S.m, el = $("#v-coin");
    if (!m) { el.innerHTML = '<button class="back" data-act="nav" data-v="board">← All coins</button><div class="empty">Coin not found.</div>'; return; }
    const out = m.floorOut + m.curveOut, liability = (out * m.floorPrice + J.PRICE_SCALE - 1n) / J.PRICE_SCALE;
    const cover = out === 0n ? null : Number(m.floorReserve * 10000n / (liability || 1n)) / 100;
    const rise = Number((m.floorPrice - m.salePrice) * 1000000n / m.salePrice) / 10000;
    const links = [["X", m.meta.x], ["Telegram", m.meta.telegram], ["Website", m.meta.website]].filter((l) => l[1]);
    const mine = S.wallet && m.creator.equals(S.wallet);
    el.innerHTML =
      '<button class="back" data-act="nav" data-v="board">← All coins</button>' +
      '<div class="chead">' + ava(m, "big") + "<div><h1>" + esc(m.name) + '</h1><p><span class="num">$' + esc(m.symbol) + '</span> · created by <span class="num">' + short(m.creator.toBase58()) + "</span>" + (mine ? " (you)" : "") + " · " + esc(C.name) + "</p></div></div>" +
      (m.meta.description || links.length ? '<div class="about">' + (m.meta.description ? "<p>" + esc(m.meta.description) + "</p>" : "") +
        (links.length ? '<div class="chips">' + links.map((l) => '<a class="chip sm" href="' + esc(l[1]) + '" target="_blank" rel="noopener noreferrer nofollow">' + esc(l[0]) + " ↗</a>").join("") + "</div>" : "") +
        '<p class="hint">Written by the coin\'s creator. The launchpad does not check it.</p></div>' : "") +
      '<div class="cgrid"><div class="col">' +
        '<div class="card stats o1"><div><strong>' + fUsd(mcap(m)) + "</strong><small>Market cap</small></div><div><strong>" + fPrice(J.currentPrice(m)) + "</strong><small>" + (m.graduated ? "Price" : "Fixed sale price") + "</small></div><div><strong>" + fTok(S.held) + "</strong><small>You hold</small></div></div>" +
        '<div class="card o2"><div class="gradline"><span class="label">' + (m.graduated ? "Graduated" : "Sale progress") + '</span><span class="pills">' + pills(m) + "</span></div>" +
          '<div class="runway' + (m.graduated ? " done" : "") + '"><i style="width:' + soldPct(m) + '%"></i></div><p class="note">' + fTok(out) + " of 1.00B coins are held by buyers.</p></div>" +
        '<div class="card"><span class="label">Floor cover</span><div class="wallbox">' +
          '<div class="kv"><span>In the floor reserve</span><b class="num">' + fUsd(m.floorReserve) + "</b></div>" +
          '<div class="kv"><span>Needed to buy back every coin</span><b class="num">' + fUsd(liability) + "</b></div>" +
          '<div class="kv"><span>Cover</span><b class="num">' + (cover === null ? "No coins sold yet" : Math.floor(cover * 10) / 10 + "%") + "</b></div>" +
          '<div class="kv"><span>Floor price</span><b class="num">' + fPrice(m.floorPrice) + (rise > 0.005 ? " · up " + rise.toFixed(2) + "%" : "") + "</b></div></div></div>" +
        creatorRules(m) +
        '<div class="card" id="launchRep"><span class="label">First 100 buyers</span><p class="note">Reading the launch report…</p></div>' +
        '<div class="card" id="fairCard"></div>' +
        '<div class="card"><span class="label">Fees waiting</span><div class="wallbox">' +
          '<div class="kv"><span>For the creator</span><b class="num">' + fUsd(m.creatorFees) + (m.creatorFees > 0n ? ' <button class="chip sm" data-act="payCreator">Pay the creator</button>' : "") + "</b></div>" +
          '<div class="kv"><span>For the launchpad</span><b class="num">' + fUsd(m.platformFees) + (m.platformFees > 0n ? ' <button class="chip sm" data-act="payPlatform">Pay the launchpad</button>' : "") + "</b></div>" +
          '<p class="hint">Fees are paid out automatically with every trade made on this page. A fee waits here only when its wallet could not receive it at that moment; then anyone can press Pay, and the money goes only to the creator and to the launchpad\'s wallet.</p></div></div>' +
      '</div><div class="side"><div class="card" id="trade"></div>' + (C.reinject ? '<div class="card" id="reinjCard" hidden></div>' : "") + (C.lane ? '<div class="card" id="laneCard"></div>' : "") + "</div></div>";
    renderTrade();
    renderLane().catch(() => {});
    renderFair(m, null);
    loadLaunchReport(m.coinMint.toBase58());
  }
  /* The launch report: who the first 100 buyers were and how they were funded (scripts/first-wallets.js, made from
     the chain when the site is published and four times a day). Facts and links, never a verdict on a person. */
  async function loadLaunchReport(mint) {
    const el = $("#launchRep"); if (!el) return;
    if (S.lrMint === mint && S.lrHtml) { el.innerHTML = S.lrHtml; renderFair(S.m, S.lrRisk || null); return; }
    const addr = (a) => '<a href="' + esc(C.explorer + "/address/" + a + (C.clusterParam || "")) + '" target="_blank" rel="noopener" translate="no">' + esc(a.slice(0, 4) + "…" + a.slice(-4)) + "</a>";
    let r = null;
    try { const res = await fetch("launch/" + mint + ".json", { cache: "no-cache" }); if (res.ok) r = await res.json(); } catch (_) { r = null; }
    if (!$("#launchRep") || !S.m || S.m.coinMint.toBase58() !== mint) return;
    if (!r) { el.innerHTML = '<span class="label">First 100 buyers</span><p class="note">The report for this coin is not ready yet. Reports are made from the chain four times a day.</p>'; S.lrMint = mint; S.lrHtml = el.innerHTML; return; }
    if (!r.first_wallets) { el.innerHTML = '<span class="label">First 100 buyers</span><p class="note">Nobody has bought this coin yet.</p>'; S.lrMint = mint; S.lrHtml = el.innerHTML; return; }
    const sm = r.summary, top = (r.clusters || []).slice(0, 3);
    const rk = window.LaunchRisk ? window.LaunchRisk.score(r) : null, rcls = rk ? { low: "lv-low", medium: "lv-mid", high: "lv-high" }[rk.band] : "";
    el.innerHTML = '<span class="label">First 100 buyers</span>' +
      (rk && rk.score === null ? '<div class="kv"><span>Launch risk score</span><b>' + rk.bandLabel + " (" + rk.buyers + " so far, " + window.LaunchRisk.MIN_BUYERS + " needed)</b></div>" : "") +
      (rk && rk.score !== null ? '<div class="kv"><span>Launch risk score</span><b class="lv ' + rcls + '">' + rk.score + " of 100 · " + rk.bandLabel + "</b></div>" +
        '<details class="risk-parts"><summary>How the score is made</summary>' +
        rk.parts.map((p) => '<div class="kv"><span>' + esc(p.label) + ' <small>(' + p.value + esc(p.unit) + ", full at " + p.full + esc(p.unit) + ")</small></span><b class=\"num\">" + p.points + " / " + p.max + "</b></div>").join("") +
        '<p class="hint">Low below 25, medium from 25, high from 50. Each part fills in a straight line up to its full value. The score is arithmetic on what the chain shows about the first buyers; it is not a prediction and not a verdict on anyone.</p></details>' : "") +
      '<div class="kv"><span>First buyers read</span><b class="num">' + r.first_wallets + "</b></div>" +
      '<div class="kv"><span>Wallets in linked groups</span><b class="num">' + sm.wallets_in_linked_groups + "</b></div>" +
      '<div class="kv"><span>Largest group bought</span><b class="num">' + sm.largest_group_share_pct + "% (" + sm.largest_group + " wallets)</b></div>" +
      '<div class="kv"><span>Linked to the creator</span><b class="num">' + sm.creator_linked_share_pct + "%</b></div>" +
      '<div class="kv"><span>Bought in the same block as another</span><b class="num">' + sm.wallets_bought_in_same_slot + "</b></div>" +
      '<div class="kv"><span>Coins moved between first buyers</span><b class="num">' + sm.coin_moves_between_first_wallets + "</b></div>" +
      top.map((c) => '<p class="sub">' + c.size + " wallets" + (c.creator_linked ? ", linked to the creator" : "") + ", funded by " + c.funders.slice(0, 2).map(addr).join(", ") +
        ": bought " + c.share_of_coins_bought_pct + "%, still hold " + c.still_holds_pct + "%." + (c.still_holds_pct < 50 && c.share_of_coins_bought_pct >= 5 ? ' <b class="lv lv-high">This group has sold most of what it bought.</b>' : "") + "</p>").join("") +
      (sm.funded_by_shared_sources || []).map((x) => '<p class="sub">' + x.wallets + " wallets were funded by " + esc(x.source) + ", which links nobody.</p>").join("") +
      '<p class="hint">Wallets are linked by a shared funder, by funding each other, or by moving coins between them. A shared funder can be an exchange; nothing here proves intent. Updated ' + esc(new Date(r.generated).toLocaleString()) + ".</p>";
    S.lrMint = mint; S.lrHtml = el.innerHTML; S.lrRisk = rk;
    renderFair(S.m, rk);
  }
  /* Economic fairness score of this coin (fairness.js): four categories read from the chain and the launch report. */
  function renderFair(m, rk) {
    const el = $("#fairCard"); if (!el || !m || !window.CoinFairness) return;
    const out = m.floorOut + m.curveOut, liability = (out * m.floorPrice + J.PRICE_SCALE - 1n) / J.PRICE_SCALE;
    const f = window.CoinFairness.score({
      cover: out === 0n ? null : Number(m.floorReserve * 10000n / (liability || 1n)) / 100,
      floorOut: Number(m.floorOut / J.COIN), curveOut: Number(m.curveOut / J.COIN),
      creatorBoughtBps: typeof m.creatorBought === "bigint" ? Number(m.creatorBought * 10000n / J.TOTAL_SUPPLY) : null,
      risk: rk
    });
    const note = '<p class="hint">Arithmetic on what the chain shows about this coin, not a rating of its creator and not a prediction. Public test on Solana devnet, not audited. <a href="poef.html#fairness">About PoEF</a></p>';
    if (!f) { el.innerHTML = '<span class="label">Economic fairness score</span><p class="note">Nobody has bought this coin yet, so there is nothing to score.</p>' + note; return; }
    const band = f.score >= 75 ? "lv-low" : f.score >= 50 ? "lv-mid" : "lv-high";
    el.innerHTML = '<span class="label">Economic fairness score</span>' +
      '<div class="kv"><span>This coin</span><b class="lv ' + band + '">' + f.score + " of 100</b></div>" +
      f.categories.map((c) => '<div class="kv"><span>' + esc(c.label) + " <small>(weight " + c.weight + ")</small></span><b class=\"num\">" + (c.value === null ? "no data yet" : c.value + " / 100") + "</b></div>").join("") +
      '<details class="risk-parts"><summary>How each category is scored</summary>' + f.categories.map((c) => '<p class="sub"><b>' + esc(c.label) + ".</b> " + esc(c.explain) + "</p>").join("") +
      (f.missing.length ? '<p class="sub">Left out until there is data: ' + esc(f.missing.join(", ")) + ". The other categories are re-weighted.</p>" : "") + "</details>" + note;
  }
  function renderTrade() {
    const m = S.m, el = $("#trade"); if (!m || !el) return;
    const buy = S.tab === "buy";
    el.innerHTML =
      '<div class="tabs" role="tablist"><button role="tab" data-act="tab" data-v="buy" aria-selected="' + buy + '">Buy</button><button role="tab" data-act="tab" data-v="sell" aria-selected="' + !buy + '">Sell</button></div>' +
      (C.lane ? '<div class="field"><div class="chips" role="group" aria-label="How to trade">' +
        [["instant", "Instant"], ["batch", "Fair batch"]].map(([v, l]) => '<button class="chip" data-act="mode" data-v="' + v + '" aria-pressed="' + (S.mode === v) + '">' + l + "</button>").join("") +
        '</div><div class="hint">' + (S.mode === "batch"
          ? "Orders are collected for 2 minutes. Buys and sells in the batch are matched first, and everyone in it gets one price. Nobody can trade between two orders of the same batch."
          : "Your trade goes through now, at the price of this moment.") + "</div>" +
        (S.mode === "batch" ? '<div class="chips" role="group" aria-label="Price tolerance">' + [[100, "1%"], [200, "2%"], [500, "5%"], [1000, "10%"]].map(([v, l]) => '<button class="chip sm" data-act="laneTol" data-v="' + v + '" aria-pressed="' + (S.laneTol === v) + '">' + l + "</button>").join("") +
          '</div><div class="hint">How far the batch price may be from this quote. If it lands further away, your order is left out and you get everything back.' + (S.laneTol > 500 ? " <b>Above 5%, a bot that trades just before the batch could take part of the difference.</b>" : "") + "</div>" : "") + "</div>" : "") +
      (buy
        ? '<div class="field"><label for="buyAmt">You pay</label><div class="amt-in"><input id="buyAmt" inputmode="decimal" autocomplete="off" placeholder="0" value="' + esc(S.buyAmt) + '"><span>' + esc(CUR) + "</span></div>" + '<div class="hint">Your balance: ' + fUsd(S.stable) + "</div></div>" +
          (C.protection && S.mode !== "batch" ? '<div class="field"><label>Protect part of this buy</label><div class="chips" role="group" aria-label="Protect part of this buy">' +
            [[0, "None"], [3000, "30%"], [5000, "50%"], [7000, "70%"]].map(([v, l]) => '<button class="chip" data-act="protect" data-v="' + v + '" aria-pressed="' + (S.protect === v) + '">' + l + "</button>").join("") +
            '</div><div class="hint">The protected part buys no coins and does not move the price. It is kept in your name and comes back, with no fee, when you sell. A protected buy has no 2.5% wallet limit.</div></div>' : "")
        : (S.kept > 0n && S.held === 0n ? '<div class="flag">' + fUsd(S.kept) + ' is still kept in your name on this coin. <button class="linkbtn" data-act="reclaim">Take it back</button></div>' : "") +
          '<div class="field"><label for="sellAmt">You sell</label><div class="amt-in"><input id="sellAmt" inputmode="decimal" autocomplete="off" placeholder="0" value="' + esc(S.sellAmt) + '"><span>$' + esc(m.symbol) + '</span></div><div class="hint">You hold ' + fTok(S.held) + ' <button class="linkbtn" data-act="sellMax">Sell all</button></div></div>') +
      '<div id="quote" class="quote"></div><button class="btn ' + (buy ? "primary" : "sell") + ' wide" id="goBtn" data-act="' + (buy ? "buy" : "sell") + '">' + (buy ? "Buy" : "Sell") + " $" + esc(m.symbol) + "</button>";
    renderQuote(); renderReinject();
  }
  /* Re-inject (builds that have it): buy with the money set aside in your name. A normal buy at the current
     price with the normal fee; the coins it buys are not protected. */
  function reinjectPlan() {
    const m = S.m, budget = S.kept * BigInt(S.reinjPct) / 100n, room = J.MAX_WALLET - S.reinjected;
    const coins = room > 0n ? J.reinjectCoins(m, budget, S.reinjected) : 0n;
    if (coins <= 0n) return { coins: 0n, room };
    const q = J.quoteBuy(m, coins); return { coins, q, room, left: S.kept - q.total };
  }
  function renderReinject() {
    const el = $("#reinjCard"), m = S.m; if (!el) return;
    if (!m || !S.wallet || !(S.kept > 0n)) { el.hidden = true; el.innerHTML = ""; return; }
    const r = reinjectPlan();
    el.hidden = false;
    el.innerHTML = '<span class="label">Re-inject</span>' +
      '<div class="kv"><span>Set aside in your name</span><b class="num">' + fUsd(S.kept) + "</b></div>" +
      '<p class="sub">Put part of it back into this coin as a normal buy at the current price.</p>' +
      '<div class="chips" role="group" aria-label="How much to re-inject">' + [25, 50, 100].map((v) => '<button class="chip" data-act="reinjPct" data-v="' + v + '" aria-pressed="' + (S.reinjPct === v) + '">' + v + "%</button>").join("") + "</div>" +
      (r.coins > 0n
        ? '<div class="kv"><span>Coins you receive</span><b class="num">' + fTok(r.coins) + " $" + esc(m.symbol) + "</b></div>" +
          '<div class="kv"><span>Paid from your set-aside money, fee included</span><b class="num">' + fUsd(r.q.total) + "</b></div>" +
          '<div class="kv"><span>Fee (' + (J.feeBps() / 100).toFixed(2) + '%)</span><b class="num">' + fUsd(r.q.creatorFee + r.q.platformFee + r.q.communityFee) + "</b></div>" +
          '<div class="kv"><span>Still set aside after this</span><b class="num">' + fUsd(r.left) + "</b></div>" +
          '<div class="flag">These coins are not protected. If others sell before you, you can lose what they cost above the floor. Re-inject buys at most 2.5% of the supply for one wallet on a coin.</div>' +
          '<button class="btn primary wide" data-act="reinject"' + (S.busy ? " disabled" : "") + ">Re-inject " + fUsd(r.q.total) + "</button>"
        : '<div class="warn">' + (r.room <= 0n ? "This wallet has already re-injected 2.5% of the supply on this coin, the most allowed." : "That amount is too small to buy a coin.") + "</div>");
  }
  async function doReinject() {
    await run("Confirm the re-inject in your wallet…", async () => {
      await refresh(); const r = reinjectPlan(); if (!(r.coins > 0n)) return;
      let most = r.q.total + r.q.total * SLIP_BPS / 10000n; if (most > S.kept) most = S.kept;
      await send(J.reinjectIxs(S.programId, S.wallet, mk(), r.coins, most).concat(await payouts(r.q)));
      toast("Re-injected: " + fTok(r.coins) + " $" + S.m.symbol + " bought with your set-aside money.");
    });
  }
  /* The plan for the amount typed: what will be sent, and the lines to show. */
  function plan() {
    const m = S.m;
    try {
      if (S.tab === "buy") {
        const budget = parseAmount(S.buyAmt, S.dec);
        if (!budget) return { html: "" };
        if (S.held >= J.MAX_WALLET && !(C.protection && S.protect)) return { html: '<div class="warn">Your wallet already holds the most one wallet may hold without protection: 2.5% of the supply. A protected buy has no wallet limit.</div>' };
        const batch = C.lane && S.mode === "batch", bps = C.protection && !batch ? S.protect : 0;
        const coins = J.coinsForBudget(m, budget, S.held, bps);
        if (coins === 0n) return { html: '<div class="warn">That amount is too small to buy a coin, or the coin is sold out.</div>' };
        const q = bps ? J.quoteBuyProtected(m, coins, bps) : J.quoteBuy(m, coins), capped = coins === J.MAX_WALLET - S.held && q.total < budget - unit() / 100n;
        const move = J.buyImpact(m, coins), big = move > BIG_MOVE, parts = big ? J.safeParts(m, coins, BIG_MOVE) : 1;
        if (batch) {
          const most = q.total + q.total * BigInt(S.laneTol) / 10000n;
          return { ok: true, kind: "buy", coins, q, bps: 0, batch: true, most, html:
            '<div class="kv"><span>Coins you receive</span><b>' + fTok(coins) + " $" + esc(m.symbol) + "</b></div>" +
            '<div class="kv"><span>Price now, fee included</span><b>' + fUsd(q.total) + "</b></div>" +
            '<div class="kv big"><span>You deposit, at most</span><b>' + fUsd(most) + "</b></div>" +
            '<div class="sub">The batch closes in ' + laneLeft() + ". You pay the batch price, the same for every buyer in it, and the rest of your deposit comes back when you collect.</div>" +
            (S.wallet && most > S.stable ? '<div class="warn">You have ' + fUsd(S.stable) + ".</div>" : "") };
        }
        return { ok: true, kind: "buy", coins, q, bps, slip: big ? TIGHT_SLIP_BPS : SLIP_BPS, html:
          '<div class="kv"><span>Coins you receive</span><b>' + fTok(coins) + " $" + esc(m.symbol) + "</b></div>" +
          (q.kept > 0n ? '<div class="kv"><span>Kept in your name, back when you sell</span><b>' + fUsd(q.kept) + "</b></div>" : "") +
          (bps && !q.kept ? '<div class="sub">This buy is still inside the sale, at the floor price, so there is nothing above the floor to protect.</div>' : "") +
          '<div class="kv"><span>' + esc(tr("Fee ({p}%)", { p: String(J.feeBps() / 100) })) + '</span><b>' + fUsd(q.fee) + "</b></div>" +
          '<div class="kv big"><span>You pay</span><b>' + fUsd(q.total) + "</b></div>" +
          (capped ? '<div class="sub">Limited to the 2.5% a wallet may hold.</div>' : "") +
          (big ? '<div class="warn">This buy moves the price by ' + Math.round(move * 100) + '%. A trading bot could buy just before you and sell right after, taking part of that move. To limit that, this buy goes through only if the price is within 0.2% of this quote. Smaller buys are safer: about ' + parts + ' buys of ' + fUsd(q.total / BigInt(parts)) + ' each would each move the price by less than 8%.</div>' : "") +
          (S.wallet && q.total > S.stable ? '<div class="warn">You have ' + fUsd(S.stable) + (TEST ? ". Get test dollars from the bar at the top." : " in " + esc(CUR) + ".") + "</div>" : "") };
      }
      const coins = parseAmount(S.sellAmt, J.COIN_DECIMALS);
      if (!coins) return { html: "" };
      if (S.wallet && coins > S.held) return { html: '<div class="warn">You hold ' + fTok(S.held) + " $" + esc(m.symbol) + ".</div>" };
      const q = J.quoteSell(m, coins), back = J.protectionReturn(S.kept, coins, S.held);
      if (C.lane && S.mode === "batch") {
        if (S.kept > 0n) return { html: '<div class="warn">Coins bought with protection are sold instantly, so their kept money comes back with the sale.</div>' };
        const least = q.net - q.net * BigInt(S.laneTol) / 10000n;
        return { ok: true, kind: "sell", coins, q, back: 0n, batch: true, least, html:
          '<div class="kv"><span>Price now, after the fee</span><b>' + fUsd(q.net) + "</b></div>" +
          '<div class="kv big"><span>You receive, at least</span><b>' + fUsd(least) + "</b></div>" +
          '<div class="sub">The batch closes in ' + laneLeft() + ". Every seller in it gets the same price. Your coins are held for the batch, and come back if your order is left out.</div>" };
      }
      return { ok: true, kind: "sell", coins, q, back, html:
        '<div class="kv"><span>Sale value</span><b>' + fUsd(q.gross) + "</b></div>" +
        '<div class="kv"><span>' + esc(tr("Fee ({p}%)", { p: String(J.feeBps() / 100) })) + '</span><b>' + fUsd(q.fee) + "</b></div>" +
        (back > 0n ? '<div class="kv"><span>Your protected money, with no fee</span><b>' + fUsd(back) + "</b></div>" : "") +
        '<div class="kv big"><span>You receive</span><b>' + fUsd(q.net + back) + "</b></div>" };
    } catch (e) { return { html: '<div class="warn">' + esc(explain(/SoldOut/.test(String(e.message)) ? { message: '"Custom":6002' } : /NotOutstanding/.test(String(e.message)) ? { message: '"Custom":6003' } : e)) + "</div>" }; }
  }
  function renderQuote() { const p = plan(), q = $("#quote"), b = $("#goBtn"); if (q) q.innerHTML = p.html; if (b) b.disabled = !p.ok; }
  function renderLaunch() {
    const lo = J.feeBps() === 125;
    [["#tFee", lo ? "1.25" : "5"], ["#tFeeCreator", lo ? "0.30" : "1"], ["#tFeeReserve", lo ? "0.45" : "2"], ["#tFeePlatform", lo ? "0.50" : "2"]].forEach(([id, v]) => { const e = $(id); if (e) e.textContent = id === "#tFeeCreator" ? tr("{p}% of every trade", { p: v }) : v + "%"; });
    const l = $("#lTerms"); if (l) l.textContent = S.cfg ? "Every coin sells its first 800M coins at " + fPrice(S.cfg.salePrice) + " each, a " + fUsd(J.marketCap(S.cfg.salePrice)) + " market cap." : "";
  }

  /* ---------- actions ---------- */
  const mk = () => S.m.coinMint;
  /* Launch rules for the creator's own wallet (programs from deployment 11 on): 5% at most, nothing sold
     for 30 days, then 3% of what it bought unlocks each day, all of it on day 64; no transfers to other wallets until then. */
  function creatorRules(m) {
    if (m.launchedAt === null || m.launchedAt === undefined) return "";
    const day = 86400, at = Number(m.launchedAt), now = Date.now() / 1000, el = now - at;
    const date = (t) => new Date(t * 1000).toISOString().slice(0, 10);
    const left = m.creatorBought - m.creatorSold;
    let open;
    if (el < 30 * day) open = "nothing until " + date(at + 31 * day);
    else if (el < 64 * day) open = Math.min(99, Math.floor((el - 30 * day) / day) * 3) + "% of what it bought";
    else open = "everything";
    return '<div class="card"><span class="label">Creator\'s wallet</span><div class="wallbox">' +
      '<div class="kv"><span>Bought here</span><b class="num">' + fTok(m.creatorBought) + "</b></div>" +
      '<div class="kv"><span>Not yet sold</span><b class="num">' + fTok(left > 0n ? left : 0n) + "</b></div>" +
      '<div class="kv"><span>May sell now</span><b class="num">' + open + "</b></div>" +
      '<div class="kv"><span>May send to other wallets</span><b class="num">' + (el < 64 * day ? "from " + date(at + 64 * day) : "yes") + "</b></div>" +
      '<p class="hint">Launch rules the program enforces on the creator\'s own wallet: 5% of supply at most, nothing sold for 30 days, then 3% of what it bought unlocks each day, all of it on day 64. They bind one wallet; the report below shows wallets linked to the creator.</p></div></div>';
  }

  /* Every trade made here also pays out the fees: the creator's and the launchpad's go to their wallets in
     the same transaction, so nobody has to press Pay. A payout is added only when it is certain to go
     through (see readyPayoutIxs); otherwise the trade goes alone and the fee waits in the coin's market. */
  async function payouts(q) {
    try { return await J.readyPayoutIxs(S.conn, S.programId, S.cfg.stableMint, mk(), S.m.creator, S.cfg.platformWallet, q.creatorFee > 0n, q.platformFee > 0n); }
    catch (_) { return []; }
  }
  /* ---------- the fair lane ---------- */
  const laneKey = () => "jisr.lane:" + C.programId + ":" + (S.wallet ? S.wallet.toBase58() : "") + ":" + (S.m ? S.m.coinMint.toBase58() : "");
  const laneIds = () => { try { return JSON.parse(localStorage.getItem(laneKey()) || "[]"); } catch (_) { return []; } };
  const laneRemember = (id) => { try { const l = laneIds().filter((x) => x !== id).concat([id]).slice(-30); localStorage.setItem(laneKey(), JSON.stringify(l)); } catch (_) {} };
  const laneForget = (id) => { try { localStorage.setItem(laneKey(), JSON.stringify(laneIds().filter((x) => x !== id))); } catch (_) {} };
  const laneNow = () => Math.floor(Date.now() / 1000);
  function laneLeft() { const s = J.LANE_WINDOW - (laneNow() % J.LANE_WINDOW); return s + " seconds"; }
  async function laneOrder(p, buy) {
    const id = J.laneBatchNow(laneNow()), mkt = J.marketAddress(S.programId, mk());
    const info = await S.conn.getAccountInfo(J.laneBatchAddress(S.programId, mkt, id));
    const batch = info ? J.decodeLaneBatch(info.data) : null, displaced = J.laneDisplaced(batch, buy, S.wallet);
    await send(buy ? J.laneOrderBuyIxs(S.programId, S.wallet, S.cfg.stableMint, mk(), id, p.coins, p.most, displaced)
      : J.laneOrderSellIxs(S.programId, S.wallet, mk(), id, p.coins, p.least, displaced));
    laneRemember(id);
  }
  /* The wallet's batch orders on this coin: open, waiting to be settled, or ready to collect. */
  async function renderLane() {
    const el = $("#laneCard"); if (!el || !C.lane || !S.m) return;
    if (!S.wallet) { el.innerHTML = '<span class="label">Your batch orders</span><p class="note">Connect a wallet to see them.</p>'; return; }
    const mkt = J.marketAddress(S.programId, mk()), rows = [];
    for (const id of laneIds()) {
      const info = await S.conn.getAccountInfo(J.laneBatchAddress(S.programId, mkt, id)).catch(() => null);
      if (!info) continue;
      const b = J.decodeLaneBatch(info.data), me = S.wallet.toBase58();
      const mine = [];
      b.buys.forEach((o, i) => { if (o.owner.toBase58() === me) mine.push({ buy: true, i, o, claimed: (b.claimedBuys >> i) & 1, filled: (b.filledBuys >> i) & 1 }); });
      b.sells.forEach((o, i) => { if (o.owner.toBase58() === me) mine.push({ buy: false, i, o, claimed: (b.claimedSells >> i) & 1, filled: (b.filledSells >> i) & 1 }); });
      const open = mine.filter((x) => !x.claimed);
      if (!open.length) { laneForget(id); continue; }
      const closed = laneNow() >= (id + 1) * J.LANE_WINDOW;
      for (const x of open) {
        const what = (x.buy ? "Buy " : "Sell ") + fTok(x.o.coins) + " $" + esc(S.m.symbol);
        const state = !b.settled ? (closed ? '<button class="chip sm" data-act="laneSettle" data-v="' + id + '">Settle the batch</button>' : "Collecting orders, " + ((id + 1) * J.LANE_WINDOW - laneNow()) + " s left")
          : '<button class="chip sm" data-act="laneClaim" data-v="' + id + ":" + (x.buy ? 1 : 0) + ":" + x.i + '">' + (x.filled ? "Collect" : "Left out: take it back") + "</button>";
        rows.push('<div class="kv"><span>' + what + "</span><b>" + state + "</b></div>");
      }
    }
    const acct = await S.conn.getAccountInfo(J.laneAccountAddress(S.programId, mkt, S.wallet)).catch(() => null);
    const owed = acct ? J.decodeLaneAccount(acct.data) : null;
    if (owed && (owed.stableOwed > 0n || owed.coinsOwed > 0n)) rows.push('<div class="kv"><span>Orders pushed out by larger ones: ' + (owed.stableOwed > 0n ? fUsd(owed.stableOwed) : "") + (owed.coinsOwed > 0n ? " " + fTok(owed.coinsOwed) + " $" + esc(S.m.symbol) : "") + '</span><b><button class="chip sm" data-act="laneWithdraw">Take it back</button></b></div>');
    el.innerHTML = '<span class="label">Your batch orders</span>' + (rows.length ? '<div class="wallbox">' + rows.join("") + "</div>" : '<p class="note">None open on this coin.</p>') +
      '<p class="hint">Anyone may settle a closed batch; each order is then collected by its owner.</p>';
  }
  async function doLaneSettle(id) {
    await run("Confirm in your wallet…", async () => { await send(J.laneSettleIxs(S.programId, S.cfg.stableMint, mk(), Number(id))); toast("The batch is settled. Collect your order."); });
  }
  async function doLaneClaim(v) {
    const [id, buy, i] = v.split(":").map(Number);
    await run("Confirm in your wallet…", async () => { await send(J.laneClaimIxs(S.programId, S.wallet, S.cfg.stableMint, mk(), id, buy === 1, i)); toast("Collected."); });
  }
  async function doLaneWithdraw() {
    await run("Confirm in your wallet…", async () => { await send(J.laneWithdrawIxs(S.programId, S.wallet, S.cfg.stableMint, mk())); toast("Back in your wallet."); });
  }

  async function doBuy() {
    await run("Confirm the purchase in your wallet…", async () => {
      await refresh(); const p = plan(); if (!p.ok || p.kind !== "buy") return;
      if (p.batch) { await laneOrder(p, true); S.buyAmt = ""; toast("Your order is in the batch. Collect your coins after it closes."); return; }
      const maxIn = p.q.total + p.q.total * (p.slip || SLIP_BPS) / 10000n;
      await send((p.bps ? J.buyProtectedIxs(S.programId, S.wallet, S.cfg.stableMint, mk(), p.coins, p.bps, maxIn) : J.buyIxs(S.programId, S.wallet, S.cfg.stableMint, mk(), p.coins, maxIn)).concat(await payouts(p.q)));
      S.buyAmt = ""; toast("Bought " + fTok(p.coins) + " $" + S.m.symbol + ".");
    });
  }
  async function doSell() {
    await run("Confirm the sale in your wallet…", async () => {
      await refresh(); const p = plan(); if (!p.ok || p.kind !== "sell") return;
      if (p.batch) { await laneOrder(p, false); S.sellAmt = ""; toast("Your order is in the batch. Collect your money after it closes."); return; }
      const minOut = p.q.net - p.q.net * SLIP_BPS / 10000n + p.back;
      const ixs = (p.back > 0n ? J.sellProtectedIxs(S.programId, S.wallet, S.cfg.stableMint, mk(), p.coins, minOut) : J.sellIxs(S.programId, S.wallet, S.cfg.stableMint, mk(), p.coins, minOut)).concat(await payouts(p.q));
      // a sale within about 4 seconds of a buy is refused (R-20): wait out the rest of the hold once and send again
      try { await send(ixs); } catch (e) { if (!/SameSlot|0x177d|"Custom":\s*6013/i.test(String(e && (e.message || e)))) throw e; toast("You bought a moment ago. Waiting a few seconds before the sale…", 8000); await new Promise((r) => setTimeout(r, 4500)); await send(ixs); }
      S.sellAmt = ""; toast("Sold " + fTok(p.coins) + " $" + S.m.symbol + " for about " + fUsd(p.q.net + p.back) + ".");
    });
  }
  /* A picture chosen from the device. Solana keeps a coin's details in 400 bytes, so the picture is shrunk to a
     tiny WebP square that fits in the room the description and links leave. */
  async function loadPhoto(file) {
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) throw new Error("Choose a PNG, JPEG, WebP or GIF picture.");
    const url = URL.createObjectURL(file);
    try {
      return await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error("That file could not be read as a picture.")); i.src = url; });
    } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
  /* Browsers add a colour profile (about 470 bytes) to every WebP they make. Keep only the picture itself:
     a plain RIFF/WEBP file with its one "VP8 " or "VP8L" chunk, which every browser and wallet reads. */
  function bareWebp(b64) {
    const bin = atob(b64);
    for (let k = 12; k + 8 <= bin.length;) {
      const type = bin.slice(k, k + 4), n = (bin.charCodeAt(k + 4) | bin.charCodeAt(k + 5) << 8 | bin.charCodeAt(k + 6) << 16 | bin.charCodeAt(k + 7) << 24) >>> 0;
      if (type === "VP8 " || type === "VP8L") {
        const chunk = bin.slice(k, k + 8 + n + (n & 1)), size = 4 + chunk.length;
        return btoa("RIFF" + String.fromCharCode(size & 255, size >> 8 & 255, size >> 16 & 255, size >>> 24) + "WEBP" + chunk);
      }
      k += 8 + n + (n & 1);
    }
    return b64;
  }
  // the largest, sharpest version whose base64 fits in `room` characters; null if none fits
  function encodePhoto(img, room) {
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    if (!side) throw new Error("That picture is empty.");
    for (const px of [64, 56, 48, 40, 32, 24]) {
      for (const q of [0.6, 0.45, 0.3, 0.2]) {
        const c = document.createElement("canvas"); c.width = px; c.height = px;
        const g = c.getContext("2d");
        g.fillStyle = "#ffffff"; g.fillRect(0, 0, px, px);
        g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, px, px);
        const data = c.toDataURL("image/webp", q);
        if (!data.startsWith("data:image/webp;base64,")) throw new Error("This browser cannot make WebP pictures. Use Chrome, Edge or Firefox, or paste a picture link instead.");
        const b64 = bareWebp(data.slice(23));
        if (b64.length <= room) return b64;
      }
    }
    return null;
  }
  function showPhoto() {
    const prev = $("#lImgPrev"), hint = $("#lImgHint"), clear = $("#lImgClear");
    if (!S.photoImg) { prev.innerHTML = "?"; clear.hidden = true; hint.textContent = "Choose a picture from your device. It is shrunk to a small square and stored with the coin."; return; }
    let b64 = null, msg = "";
    try { b64 = encodePhoto(S.photoImg, 300); } catch (e) { msg = e.message; }
    prev.innerHTML = b64 ? '<img src="data:image/webp;base64,' + b64 + '" alt="">' : "!";
    clear.hidden = false;
    hint.textContent = msg || "Ready. Stored with the coin as a small square; a long description leaves it less room.";
  }
  async function doLaunch() {
    const name = $("#lName").value.trim(), symbol = $("#lTicker").value.trim().toUpperCase(), err = $("#lErr");
    const link = (id) => { const v = $(id).value.trim(); return v && !/^https:\/\//i.test(v) ? "https://" + v.replace(/^https?:\/\//i, "") : v; };
    const fields = { description: $("#lDesc").value.trim(), image: link("#lImg"), x: link("#l-x"), telegram: link("#l-telegram"), website: link("#l-website") };
    let details = J.packMeta(fields), photoErr = "";
    if (S.photoImg && !fields.image) {
      // room left for "p":"…" inside the details, after the description and links
      const room = J.MAX_URI_BYTES - J.byteLength(details) - (details ? 7 : 8);
      try {
        const photo = room >= 120 ? encodePhoto(S.photoImg, room) : null;
        if (photo) details = J.packMeta({ ...fields, photo });
        else photoErr = "There is not enough room left for the picture. Shorten the description or remove a link.";
      } catch (e) { photoErr = e.message; }
    }
    const bad = photoErr ? photoErr : J.byteLength(name) < 2 || J.byteLength(name) > 32 ? "The name must be 2 to 32 letters."
      : !/^[A-Z0-9]{2,10}$/.test(symbol) ? "The ticker must be 2 to 10 letters or digits."
      : J.byteLength(details) > J.MAX_URI_BYTES ? "The description and links are too long together: " + J.byteLength(details) + " of " + J.MAX_URI_BYTES + " bytes. Shorten the description."
      : "";
    err.textContent = bad; err.hidden = !bad;
    if (bad) return;
    await run("Confirm the launch in your wallet…", async () => {
      const cfg = await J.getConfig(S.conn, S.programId);
      // what wallets will show for this coin. Settings: metadata "off" launches with no wallet metadata;
      // metadata false is the first devnet build, which has no such step
      const market = J.marketAddress(S.programId, J.coinMintAddress(S.programId, cfg.coinCount));
      const link = C.metadata === false ? undefined : C.metadata === "off" ? null : J.metadataUri(C.metadataBase, market);
      if (link && J.byteLength(link) > J.MAX_METADATA_URI) throw new Error("The metadata service address in the settings is too long.");
      const made = J.createCoinIxs(S.programId, S.wallet, cfg.stableMint, cfg.coinCount, name, symbol, details, link);
      await send(made.ixs);
      for (const id of ["#lName", "#lTicker", "#lDesc", "#lImg", "#l-x", "#l-telegram", "#l-website", "#lImgFile"]) $(id).value = "";
      S.photoImg = null; showPhoto();
      S.cur = made.coinMint.toBase58(); S.view = "coin"; location.hash = "coin/" + S.cur;
      toast("$" + symbol + " is live.");
    });
  }
  const doFaucet = () => run("Confirm in your wallet to receive test dollars…", async () => {
    await send(J.testDollarFaucetIxs(S.wallet, S.wallet, 10000n * unit()), [J.TEST_DOLLAR.faucetKey()]);
    toast("10,000 test dollars added to your wallet.");
  });
  const doMkStable = () => run("Confirm in your wallet to create the test dollar…", async () => {
    const rent = await S.conn.getMinimumBalanceForRentExemption(82);
    await send(J.createTestDollarIxs(S.wallet, rent), [J.TEST_DOLLAR.mintKey()]);
    toast("The test dollar exists now.");
  });
  const doInit = () => run("Confirm in your wallet to start the launchpad…", async () => {
    await send([J.initializeIx(S.programId, S.wallet, J.TEST_DOLLAR.mintKey().publicKey, S.wallet)]);
    toast("The launchpad is started. Your wallet is the admin and the platform wallet.");
  });
  const doPay = (creator) => run("Confirm in your wallet…", async () => {
    await send(creator ? J.claimCreatorFeesIxs(S.programId, S.wallet, S.cfg.stableMint, mk(), S.m.creator) : J.sweepPlatformFeesIxs(S.programId, S.wallet, S.cfg.stableMint, mk(), S.cfg.platformWallet));
    toast(creator ? "The creator was paid." : "The launchpad was paid.");
  });

  /* Admin actions. An address is checked before the wallet is asked to sign. */
  function addressFrom(id) {
    const v = ($(id) || {}).value || "", err = $("#admErr");
    let key = null;
    try { key = new web3.PublicKey(v.trim()); } catch (_) { key = null; }
    const bad = !key ? "That is not a Solana address." : !web3.PublicKey.isOnCurve(key.toBytes()) ? "That address is not a wallet. Use a wallet address, not a token account or a program." : "";
    if (err) { err.textContent = bad; err.hidden = !bad; }
    return bad ? null : key;
  }
  function doAdmWallet() {
    const key = addressFrom("#admWallet"); if (!key) return;
    run("Confirm in your wallet to change the platform wallet…", async () => {
      await send([J.setPlatformWalletIx(S.programId, S.wallet, key)]);
      toast("The platform wallet is now " + short(key.toBase58()) + ".");
    });
  }
  const pctBps = (id) => { const v = ($(id).value || "0").trim(); return /^\d+(\.\d{1,2})?$/.test(v) ? Math.round(Number(v) * 100) : null; };
  function feeInputs() {
    const f = ["#admFeeC", "#admFeeP", "#admFeeR"].map(pctBps), err = $("#admErr");
    if (f.some((x) => x === null) || f[0] + f[1] + f[2] > 200) { if (err) { err.textContent = "Enter percentages; the total can be 2% at most."; err.hidden = false; } return null; }
    return f;
  }
  function doAdmFees() {
    const f = feeInputs(); if (!f) return;
    run("Confirm in your wallet to set the fee…", async () => { await send([J.setFeesIx(S.programId, S.wallet, f[0], f[1], f[2])]); toast("The fee is set."); });
  }
  function doAdmPromo() {
    const f = feeInputs(), d = Number(($("#admPromoDays").value || "0").trim()); if (!f) return;
    if (!(d >= 0 && d <= 90)) { $("#admErr").textContent = "A promotion runs 90 days at most."; $("#admErr").hidden = false; return; }
    const ends = d === 0 ? 0 : Math.floor(Date.now() / 1000) + Math.round(d * 86400);
    run("Confirm in your wallet to run the promotion…", async () => { await send([J.setPromotionIx(S.programId, S.wallet, f[0], f[1], f[2], ends)]); toast(d === 0 ? "The promotion has ended." : "The promotion is running."); });
  }
  function doAdmNext() {
    const key = addressFrom("#admNext"); if (!key) return;
    run("Confirm in your wallet to name the next admin…", async () => {
      await send([J.proposeAdminIx(S.programId, S.wallet, key)]);
      toast(short(key.toBase58()) + " can now accept the admin role.");
    });
  }
  const doAdmAccept = () => run("Confirm in your wallet to accept the admin role…", async () => {
    await send([J.acceptAdminIx(S.programId, S.wallet)]);
    toast("Your wallet is now the admin.");
  });

  /* A little SOL for network fees, from what is left at the public devnet deployer address. The transfer is
     signed and paid by that public key, so a wallet with nothing at all can receive it. Test networks only. */
  const LOW_SOL = 10000000n, HELP_LAMPORTS = 200000000; // below 0.01 SOL is "almost none"; the gift is 0.2 SOL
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
      toast("Sending a little SOL to your wallet…", 60000);
      if (BigInt(await S.conn.getBalance(S.wallet)) >= LOW_SOL) { toast("Your wallet already has SOL for fees."); return; }
      if ((await S.conn.getBalance(kp.publicKey)) < HELP_LAMPORTS + 10000000) { toast("The shared devnet SOL is used up. Get some for your wallet at faucet.solana.com (choose devnet).", 9000); return; }
      const t = new web3.Transaction().add(web3.SystemProgram.transfer({ fromPubkey: kp.publicKey, toPubkey: S.wallet, lamports: HELP_LAMPORTS }));
      t.feePayer = kp.publicKey;
      const bh = await S.conn.getLatestBlockhash();
      t.recentBlockhash = bh.blockhash;
      t.sign(kp);
      const sig = await S.conn.sendRawTransaction(t.serialize());
      const res = await S.conn.confirmTransaction({ signature: sig, blockhash: bh.blockhash, lastValidBlockHeight: bh.lastValidBlockHeight }, "confirmed");
      if (res.value.err) throw new Error(JSON.stringify(res.value.err));
      toast("0.2 SOL added to your wallet for network fees.");
    } catch (e) { toast(explain(e), 8000); }
    // the page counts as busy until it shows the new state, so nothing can be pressed against old numbers
    finally { try { await refresh(); } catch (_) { /* shown on next load */ } S.busy = false; document.body.classList.remove("busy"); }
  }

  /* ---------- wiring ---------- */
  function go(view, cur) {
    S.view = view; S.cur = cur || null; S.m = cur ? S.markets.find((m) => m.coinMint.toBase58() === cur) || null : null; S.held = 0n;
    const h = view === "coin" ? "coin/" + cur : view;
    if (location.hash.slice(1) !== h) location.hash = h;
    render(); window.scrollTo(0, 0);
    if (view === "coin" && S.programId) refresh();
  }
  function route() {
    const h = location.hash.slice(1);
    if (/^coin\/[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(h)) { S.view = "coin"; S.cur = h.slice(5); }
    else S.view = h === "launch" ? "launch" : "board";
  }
  document.addEventListener("click", (ev) => {
    const b = ev.target.closest("[data-act]"); if (!b) return;
    const a = b.dataset.act, v = b.dataset.v;
    if (a === "connect") connect();
    else if (a === "nav") go(v);
    else if (a === "open") go("coin", v);
    else if (a === "refresh") refresh();
    else if (a === "tab") { S.tab = v; renderTrade(); }
    else if (a === "sellMax") { S.sellAmt = (Number(S.held) / 10 ** J.COIN_DECIMALS).toString(); renderTrade(); }
    else if (a === "buy") doBuy();
    else if (a === "sell") doSell();
    else if (a === "protect") { S.protect = Number(v); renderTrade(); }
    else if (a === "reinjPct") { S.reinjPct = Number(v); renderReinject(); }
    else if (a === "reinject") doReinject();
    else if (a === "mode") { S.mode = v; renderTrade(); }
    else if (a === "laneTol") { S.laneTol = Number(v); renderTrade(); }
    else if (a === "laneSettle") doLaneSettle(v);
    else if (a === "laneClaim") doLaneClaim(v);
    else if (a === "laneWithdraw") doLaneWithdraw();
    else if (a === "reclaim") run("Confirm in your wallet…", async () => { await send(J.reclaimProtectionIxs(S.programId, S.wallet, S.cfg.stableMint, mk())); toast("Your protected money is back in your wallet."); });
    else if (a === "launch") doLaunch();
    else if (a === "clearPhoto") { $("#lImgFile").value = ""; S.photoImg = null; showPhoto(); }
    else if (a === "faucet") doFaucet();
    else if (a === "solFaucet") doSolFaucet();
    else if (a === "mkStable") doMkStable();
    else if (a === "init") doInit();
    else if (a === "payCreator") doPay(true);
    else if (a === "payPlatform") doPay(false);
    else if (a === "admWallet") doAdmWallet();
    else if (a === "admFees") doAdmFees();
    else if (a === "admPromo") doAdmPromo();
    else if (a === "admNext") doAdmNext();
    else if (a === "admAccept") doAdmAccept();
  });
  $("#lImgFile").addEventListener("change", async (ev) => {
    const f = ev.target.files && ev.target.files[0];
    if (!f) { S.photoImg = null; showPhoto(); return; }
    try { S.photoImg = await loadPhoto(f); showPhoto(); }
    catch (e) { S.photoImg = null; ev.target.value = ""; showPhoto(); $("#lImgHint").textContent = e.message; }
  });
  document.addEventListener("input", (ev) => {
    if (ev.target.id === "buyAmt") { S.buyAmt = ev.target.value; renderQuote(); }
    else if (ev.target.id === "sellAmt") { S.sellAmt = ev.target.value; renderQuote(); }
  });
  window.addEventListener("hashchange", () => { const was = S.cur; route(); if (S.cur !== was) { S.m = null; S.held = 0n; S.lookedElsewhere = false; } render(); if (S.programId) refresh(); });

  route();
  if (C.programId) {
    J.setCurveVersion(C.curveVersion);
    if (J.setFees) J.setFees(C.feeBps || 500);
    J.setHookProgram(C.hookProgramId || null);
    if (J.setStamps) J.setStamps(!!C.stamps);
    try { S.programId = new web3.PublicKey(C.programId); S.conn = new web3.Connection(C.rpcUrl, "confirmed"); } catch (_) { S.programId = null; }
  }
  render();
  if (S.programId) {
    refresh();
    // keep prices fresh while a coin is open, unless the visitor is typing or a request is running
    setInterval(() => { if (S.view === "coin" && !S.busy && document.visibilityState === "visible" && !["buyAmt", "sellAmt"].includes((document.activeElement || {}).id)) refresh(); }, 20000);
  }
  window.JISR_SOLANA_APP = { state: S, refresh };
})();
