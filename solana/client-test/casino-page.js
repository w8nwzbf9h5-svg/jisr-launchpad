// Opens the classic-curve Solana page in a browser against a local Solana node, with a stand-in for the
// Phantom wallet, and walks through starting the program, a launch, a buy, a sale and the creator's part.
// Run by .github/workflows/solana.yml after the program is built. Needs CASINO_PROGRAM_ID and a local node
// that loaded the program with the stand-in wallet as its upgrade authority (the same key as in casino.js).
const assert = require("assert");
const fs = require("fs");
const http = require("http");
const path = require("path");
const puppeteer = require("puppeteer-core");
const web3 = require("@solana/web3.js");
const C = require("../../web/solana/casino.js");

const WEB = path.join(__dirname, "..", "..", "web");
const RPC = process.env.RPC_URL || "http://127.0.0.1:8899";
const programId = new web3.PublicKey(process.env.CASINO_PROGRAM_ID);
const conn = new web3.Connection(RPC, "confirmed");
const seed = Uint8Array.from({ length: 32 }, (_, i) => (i * 11 + 5) & 255); // the stand-in wallet's key
const wallet = web3.Keypair.fromSeed(seed);
let steps = 0;
const step = (name) => { steps++; console.log("  ok  " + name); };
const types = { ".html": "text/html", ".css": "text/css", ".js": "application/javascript" };

(async () => {
  for (let i = 0; ; i++) { try { await conn.getVersion(); break; } catch (e) { if (i > 60) throw new Error("the local Solana node did not start"); await new Promise((r) => setTimeout(r, 1000)); } }
  const helperSeed = "064291e20f163c014a27b8e346d730d9d73d4d8c55365839b7b563c6f602c19f";
  const helper = web3.Keypair.fromSeed(Uint8Array.from(helperSeed.match(/../g).map((b) => parseInt(b, 16))));
  const fund = async (key, sol) => {
    const sig = await conn.requestAirdrop(key, sol * web3.LAMPORTS_PER_SOL);
    const bh = await conn.getLatestBlockhash();
    await conn.confirmTransaction({ signature: sig, blockhash: bh.blockhash, lastValidBlockHeight: bh.lastValidBlockHeight }, "confirmed");
  };
  await fund(helper.publicKey, 3);
  for (let i = 0; i < 90 && (await conn.getSlot("finalized")) < 1; i++) await new Promise((r) => setTimeout(r, 1000));

  const server = http.createServer((req, res) => {
    let f = path.join(WEB, decodeURIComponent(req.url.split("?")[0]));
    if (f.endsWith(path.sep)) f = path.join(f, "index.html");
    fs.readFile(f, (err, data) => { if (err) { res.writeHead(404); res.end(); } else { res.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream" }); res.end(data); } });
  }).listen(4197);
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox", "--disable-gpu"] });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.setViewport({ width: 393, height: 852, isMobile: true });
    const settings = { key: "local", name: "Local Solana node", rpcUrl: RPC, explorer: "https://explorer.solana.com", clusterParam: "?cluster=custom", programId: "", casinoProgramId: programId.toBase58(), feeHelperSeed: helperSeed, test: true };
    await page.setRequestInterception(true);
    page.on("request", (req) => {
      if (new URL(req.url()).pathname.endsWith("/solana/config.js")) return req.respond({ status: 200, contentType: "application/javascript", body: "window.JISR_SOLANA = " + JSON.stringify(settings) + ";" });
      req.continue();
    });
    await page.evaluateOnNewDocument((seedBytes) => {
      let kp = null;
      const key = () => kp || (kp = window.solanaWeb3.Keypair.fromSeed(Uint8Array.from(seedBytes)));
      window.phantom = { solana: { isPhantom: true, connect: async () => ({ publicKey: key().publicKey }), signTransaction: async (tx) => { tx.partialSign(key()); return tx; }, on() {} } };
    }, Array.from(seed));

    const text = (sel) => page.$eval(sel, (el) => el.textContent);
    const click = (sel) => page.$eval(sel, (el) => el.click());
    const has = async (sel, t, ms) => {
      try { await page.waitForFunction((s, x) => { const el = document.querySelector(s); return el && !el.hidden && el.textContent.includes(x); }, { timeout: ms || 60000 }, sel, t); }
      catch (e) {
        const seen = await page.evaluate((s) => { const el = document.querySelector(s), to = document.querySelector("#toast"); return { there: el ? el.textContent.slice(0, 300) : null, toast: to ? (to.hidden ? "(hidden) " : "") + to.textContent : null }; }, sel);
        throw new Error('waited for "' + t + '" in ' + sel + " but saw: " + JSON.stringify(seen) + " page errors: " + errors.join(" | "));
      }
    };
    const toast = (t) => has("#toast", t);
    const idle = () => page.waitForFunction(() => !document.body.classList.contains("busy"), { timeout: 60000 });
    const fill = async (sel, v) => { await page.focus(sel); await page.$eval(sel, (el) => { el.value = ""; }); await page.type(sel, v); };

    // 1. the program is deployed and not started: the page offers to start it; an empty wallet first gets test SOL
    await page.goto("http://localhost:4197/solana-classic.html", { waitUntil: "networkidle2" });
    await has("#v-setup", "Start the classic curve");
    await click("[data-act=connect]");
    await has("#walletTxt", "…");
    await has("#stripTxt", "Get test SOL");
    await click("[data-act=solFaucet]"); await toast("0.2 test SOL added"); await idle();
    assert.equal(await conn.getBalance(wallet.publicKey), 200000000);
    await click("[data-act=init]"); await toast("The classic curve is started"); await idle();
    await has("#rows", "No coins yet");
    const cfg = await C.getConfig(conn, programId);
    assert.deepEqual([cfg.admin.toBase58(), cfg.platformWallet.toBase58()], [wallet.publicKey.toBase58(), wallet.publicKey.toBase58()]);
    assert.equal(await page.$$eval("a.lopt", (as) => as.length >= 2 && as.some((a) => /solana\.html/.test(a.getAttribute("href")))), true, "the two options are offered, with a link to Landing Pad");
    step("setup from the page: an empty wallet gets test SOL and starts the program");

    // 2. launch
    await click("nav [data-v=launch]");
    await fill("#lName", "X"); await fill("#lTicker", "dune");
    await click("[data-act=launch]");
    await has("#lErr", "2 to 32");
    await fill("#lName", "Dune <b>Dog</b>");
    await click("[data-act=launch]"); await toast("$DUNE is live"); await idle();
    await has("#v-coin", "Dune <b>Dog</b>");
    assert((await page.$eval("#v-coin", (el) => el.innerHTML)).includes("Dune &lt;b&gt;Dog&lt;/b&gt;"), "the name is shown as text, never as markup");
    const mint = C.mintAddress(programId, 0);
    let c = await C.getCoin(conn, programId, mint);
    assert.deepEqual([c.name, c.symbol, c.creator.toBase58(), c.mintAuthority], ["Dune <b>Dog</b>", "DUNE", wallet.publicKey.toBase58(), false]);
    await has("#v-coin", "Curve progress");
    await has("#v-coin", "None");
    step("launch from the page: the coin is on the network with its name, and the page says plainly that it has no floor");

    // 3. buy 0.05 SOL
    await fill("#buyAmt", "0.05");
    await has("#quote", "Coins you receive");
    assert((await text("#quote")).includes("No floor"), "the quote carries the warning: " + (await text("#quote")));
    const want = C.tokensForBudget(c, 50000000n), q = C.quoteBuy(c, want);
    await click("#goBtn"); await toast("Bought"); await idle();
    let after = await C.getCoin(conn, programId, mint);
    assert.deepEqual([after.virtualSol, after.virtualTokens, after.realSol].map(String), [C.afterBuy(c, q).virtualSol, C.afterBuy(c, q).virtualTokens, C.afterBuy(c, q).realSol].map(String), "the chain moved as the page's quote said");
    assert.equal((await C.getBalances(conn, wallet.publicKey, mint)).coin, want);
    await has("#v-coin .stats", "1.7");
    step("buy from the page: 0.05 SOL buys what the quote showed");

    // 4. the creator's part waits on the coin and is paid out from the page
    await has("#v-coin", "Pay it out");
    const due = after.creatorFees;
    assert.equal(due, q.creatorFee);
    await click("[data-act=collect]"); await toast("The creator's part was paid"); await idle();
    after = await C.getCoin(conn, programId, mint);
    assert.deepEqual([after.creatorFees, after.creatorFeesPaid].map(String), ["0", String(due)]);
    await has("#v-coin", "Collected so far");
    assert.equal(await page.$("[data-act=collect]"), null, "nothing is left waiting, so there is nothing to press");
    assert.notEqual(await page.$("[data-act=moveFee]"), null, "the holder of the right can hand it on");
    step("creator's part from the page: paid out, and the amount collected is shown");

    // 4b. the launchpad's part waits on the coin too, and is paid out from the page; the admin sees the admin card
    assert.equal(after.platformFees, q.platformFee);
    const solBefore = await conn.getBalance(wallet.publicKey);
    await click("[data-act=collectPlatform]"); await toast("The launchpad's part was paid"); await idle();
    after = await C.getCoin(conn, programId, mint);
    assert.deepEqual([after.platformFees, after.platformFeesPaid].map(String), ["0", String(q.platformFee)]);
    assert.equal(BigInt(await conn.getBalance(wallet.publicKey)) - BigInt(solBefore), q.platformFee - 5000n, "paid to the platform wallet, here the same wallet, less the network fee");
    await click("nav [data-v=board]");
    await has("#adminCard", "Launchpad admin");
    await click('[data-act=open]');
    await has("#v-coin", "Curve progress");
    step("launchpad's part from the page: paid out to the platform wallet; the admin card shows for the admin");

    // 5. sell everything
    await click("[data-act=tab][data-v=sell]"); await click("[data-act=sellMax]");
    await has("#quote", "You receive, after the fee");
    await click("#goBtn"); await toast("Sold"); await idle();
    assert.equal((await C.getBalances(conn, wallet.publicKey, mint)).coin, 0n);
    await click("nav [data-v=board]");
    await has("#rows", "Dune");
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true, "the page fits a phone screen");
    assert.deepEqual(errors, [], "the page threw errors: " + errors.join(" | "));
    step("sale from the page; the board lists the coin; no page errors on a phone-sized screen");

    console.log("\n  " + steps + " page steps passed against the classic-curve program " + programId.toBase58());
  } finally { await browser.close(); server.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
