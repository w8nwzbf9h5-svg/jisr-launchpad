// End-to-end test of the two launch options on the trading page: a local chain, the real contracts, the real page.
// The menus offer exactly two options; a coin is launched on the classic curve from the page, bought and sold.
//
//   CHROME_PATH=/path/to/chrome node e2e/classic.js
const { spawn, execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const puppeteer = require("puppeteer-core");
const { ethers } = require("ethers");

const ROOT = path.join(__dirname, "..");
const RPC = "http://127.0.0.1:8545", WEB = "http://127.0.0.1:4173", APP = WEB + "/app.html";
const E18 = 10n ** 18n, UNIT = 10n ** 6n;
const DEPLOYMENTS = path.join(ROOT, "web", "deployments.js");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function waitFor(child, text, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("timed out waiting for: " + text)), ms);
    const on = (d) => { if (String(d).includes(text)) { clearTimeout(timer); resolve(); } };
    child.stdout.on("data", on); child.stderr.on("data", on);
  });
}

(async () => {
  const kids = [], original = fs.readFileSync(DEPLOYMENTS, "utf8");
  let browser, failed = false;
  const step = (name) => console.log("  ✔ " + name);
  try {
    const cli = require.resolve("hardhat/internal/cli/cli");
    const node = spawn(process.execPath, [cli, "node", "--port", "8545"], { cwd: ROOT }); kids.push(node);
    await waitFor(node, "Started HTTP", 60000);
    const dep = JSON.parse(execFileSync(process.execPath, [cli, "run", "scripts/local-demo.js", "--network", "localhost"], { cwd: ROOT }).toString().trim().split("\n").pop());
    const provider = new ethers.JsonRpcProvider(RPC);
    const accounts = await provider.send("eth_accounts", []);
    const user = ethers.getAddress(accounts[9]), deployer = await provider.getSigner(accounts[0]), userS = await provider.getSigner(accounts[9]);
    const art = (n) => require(path.join(ROOT, "artifacts", "contracts", n + ".sol", n + ".json"));
    const stable = new ethers.Contract(dep.stable, require(path.join(ROOT, "artifacts/contracts/mocks/MockStable.sol/MockStable.json")).abi, provider);
    const padFactory = new ethers.Contract(dep.factory, art("LaunchpadFactory").abi, provider);
    // the classic factory, deployed the way the deploy page does it: same reserve token and platform wallet
    const CF = new ethers.ContractFactory(art("ClassicFactory").abi, art("ClassicFactory").bytecode, deployer);
    const classic = await CF.deploy(dep.stable, await padFactory.platformWallet(), 4500n * UNIT, accounts[0]); await classic.waitForDeployment();
    // a test stock token, listed as a second pair asset on both factories
    const MS = require(path.join(ROOT, "artifacts/contracts/mocks/MockStable.sol/MockStable.json"));
    const stock = await new ethers.ContractFactory(MS.abi, MS.bytecode, deployer).deploy("Mock Tesla Stock", "mTSLA", 18); await stock.waitForDeployment();
    await (await padFactory.connect(deployer).addPair(stock.target, 400n * E18)).wait();
    await (await classic.connect(deployer).addPair(stock.target, 18n * E18)).wait();
    const d = JSON.parse(fs.readFileSync(DEPLOYMENTS, "utf8").split("window.JISR_DEPLOYMENTS = ")[1].replace(/;\s*$/, ""));
    d["31337"].classic = classic.target;
    d["31337"].pairs = [dep.stable, stock.target]; d["31337"].classicPairs = [dep.stable, stock.target];
    // two earlier factories stand in for old test versions: they must not show in the menus
    d["31337"].extraFactories = [dep.factory];
    fs.writeFileSync(DEPLOYMENTS, "window.JISR_DEPLOYMENTS = " + JSON.stringify(d, null, 2) + ";\n");
    const web = spawn(process.execPath, ["scripts/serve.js"], { cwd: ROOT }); kids.push(web);
    await waitFor(web, "Web app on", 15000);
    await (await stable.connect(userS).mint(user, 100_000n * UNIT)).wait();
    await (await stock.connect(userS).mint(user, 1_000n * E18)).wait();

    browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox", "--disable-gpu"] });
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 900, deviceScaleFactor: 1 });
    const pageErrors = []; page.on("pageerror", (e) => pageErrors.push(e.message));
    await page.evaluateOnNewDocument((rpc, acct) => {
      let id = 1;
      window.ethereum = {
        request: async ({ method, params }) => {
          if (method === "eth_requestAccounts" || method === "eth_accounts") return [acct];
          if (method === "wallet_switchEthereumChain") return null;
          const r = await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: id++, method, params: params || [] }) });
          const j = await r.json();
          if (j.error) { const e = new Error(j.error.message); e.code = j.error.code; e.data = j.error.data; throw e; }
          return j.result;
        },
        on() {}, removeListener() {},
      };
    }, RPC, user);
    const text = (sel) => page.$eval(sel, (el) => el.innerText.replace(/\s+/g, " ").trim());
    const click = async (sel) => { await page.waitForSelector(sel, { timeout: 20000 }); await page.$eval(sel, (el) => el.click()); };
    const toast = (re) => page.waitForFunction((r) => { const el = document.querySelector("#toast"); return el && !el.hidden && new RegExp(r).test(el.textContent); }, { timeout: 40000 }, re);
    const idle = () => page.waitForFunction(() => !document.body.classList.contains("busy") && !document.body.dataset.loading, { timeout: 40000 });
    const type = async (sel, v) => { await page.waitForSelector(sel); await page.$eval(sel, (el) => { el.value = ""; }); await page.type(sel, v); };
    const quote = (re) => page.waitForFunction((r) => { const b = document.querySelector("#goBtn"), q = document.querySelector("#quote"); return b && !b.disabled && q && new RegExp(r).test(q.textContent); }, { timeout: 20000 }, re);

    // 1. Exactly two options in the menus
    await page.goto(APP + "#launch", { waitUntil: "networkidle0" });
    await sleep(1500);
    const opts = await page.$$eval("#lNet option", (o) => o.map((x) => x.textContent));
    assert.equal(opts.length, 4, "the launch menu should offer two options, each with two pair assets: " + JSON.stringify(opts));
    assert(opts.some((t) => /Landing Pad/.test(t)) && opts.some((t) => /Classic curve/.test(t)), JSON.stringify(opts));
    assert.equal((await page.$$eval("#netSel option", (o) => o.length)), 4);
    step("the menus offer the two options only, with their pair assets: " + opts.join(" | "));

    // 2. Landing Pad is chosen by default, with its terms
    assert(/Landing Pad coin/i.test(await text("#lTerms")) && /800,000,000/.test(await text("#lTerms")));
    assert.equal(await page.$eval('[data-act=lopt][data-v="pad"]', (b) => b.getAttribute("aria-pressed")), "true");
    step("Landing Pad is the default option, with its terms");

    // 3. Choose the classic curve: its terms show
    await click("#walletBtn"); await idle();
    await click('[data-act=lopt][data-v="classic"]');
    await page.waitForFunction(() => /classic-curve coin/i.test(document.querySelector("#lTerms").innerText), { timeout: 20000 });
    const terms = await text("#lTerms");
    assert(/\$4\.2K/.test(terms) && /\$61\.6K/.test(terms) && /None/i.test(terms), terms);
    await page.waitForFunction(() => { const s = document.querySelector("#lNet"); return s.options[s.selectedIndex].textContent.includes("Classic curve"); }, { timeout: 20000 });
    step("choosing Option 1 shows the classic terms: " + terms.slice(0, 150));

    // 4. Launch a classic coin from the page
    await idle();
    await type("#lName", "Classic Cat"); await type("#lTicker", "CCAT"); await type("#lDesc", "A cat on a curve");
    await click("#launchBtn");
    await toast("is live on");
    await idle();
    assert.equal(await classic.coinCount(), 1n);
    const coinAddr = await classic.coins(0), marketAddr = await classic.marketOf(coinAddr);
    const coin = new ethers.Contract(coinAddr, art("ClassicMarket").abi.length ? ["function balanceOf(address) view returns (uint256)"] : [], provider);
    const market = new ethers.Contract(marketAddr, art("ClassicMarket").abi, provider);
    await page.waitForFunction(() => /classic curve/i.test((document.querySelector("#v-coin") || {}).innerText || ""), { timeout: 20000 });
    const head = await text("#v-coin");
    assert(/Classic Cat/.test(head) && /No floor/i.test(head) && /A cat on a curve/.test(head), head.slice(0, 300));
    step("a coin launched on the classic curve opens its page: " + head.slice(0, 120));

    // 5. Buy
    await type("#buyAmt", "1000");
    await quote("You receive");
    const q1 = await text("#quote");
    assert(/Trading fee, 1\.25%/.test(q1) && /\$12\.50/.test(q1), q1);
    await click("#goBtn");
    await toast("Bought ");
    await idle();
    const held = await coin.balanceOf(user);
    assert(held > 150_000_000n * E18 && held < 200_000_000n * E18, "1,000 dollars should buy between 150M and 200M coins: " + held);
    assert.equal(await stable.balanceOf(marketAddr), await market.realStable());
    step("buy 1,000 mUSD from the page: " + Number(held / E18).toLocaleString("en-US") + " coins; quote: " + q1.slice(0, 110));

    // 6. Sell half
    await click('[data-act=tab][data-v="sell"]');
    await click('[data-act=pct][data-v="50"]');
    await quote("You receive");
    const before = await stable.balanceOf(user);
    await click("#goBtn");
    await toast("Sold ");
    await idle();
    const after = await stable.balanceOf(user), held2 = await coin.balanceOf(user);
    assert(after > before && held2 < held, "selling should return money and take coins");
    assert.equal(await stable.balanceOf(marketAddr), await market.realStable());
    step("sell half from the page: " + Number((after - before) / UNIT).toLocaleString("en-US") + " mUSD back");

    // 7. The board lists it, and the other option still loads
    await click('[data-act=nav][data-v="board"]'); await idle();
    await page.waitForSelector("#rows .row");
    assert(/Classic Cat/.test(await text("#rows")) && /of the curve/i.test(await text("#rows")));
    assert.equal(await page.$eval('[data-hero="classic"]', (h) => h.hidden), false);
    await page.select("#netSel", (await page.$$eval("#netSel option", (o) => o.map((x) => [x.value, x.textContent]))).find((x) => /Landing Pad/.test(x[1]))[0]);
    await page.waitForFunction(() => /Camel Cash/.test(document.querySelector("#rows").innerText), { timeout: 20000 });
    assert.equal(await page.$eval('[data-hero="pad"]', (h) => h.hidden), false);
    step("the board lists the classic coin; switching to Landing Pad lists its coins");

    // 8. A classic coin paired with the test stock, with a fee plan: half to holders, a fifth to a charity
    const charity = ethers.getAddress(accounts[11]);
    await click('[data-act=nav][data-v="launch"]'); await idle();
    const stockKey = (await page.$$eval("#lNet option", (o) => o.map((x) => [x.value, x.textContent]))).find((x) => /Classic curve/.test(x[1]) && /mTSLA/.test(x[1]));
    assert(stockKey, "the launch menu should name the stock pair: " + JSON.stringify(await page.$$eval("#lNet option", (o) => o.map((x) => x.textContent))));
    await page.select("#lNet", stockKey[0]);
    await page.waitForFunction(() => /priced in mTSLA/.test(document.querySelector("#lNetHint").textContent), { timeout: 20000 });
    await idle();
    assert.equal(await page.$eval("#fpBox", (b) => b.hidden), false);
    await type("#lName", "Stock Cat"); await type("#lTicker", "SCAT");
    await type("#fpHolders", "50"); await type("#fpW1", charity); await type("#fpS1", "20");
    assert(/You keep 30%/.test(await text("#fpMine")), await text("#fpMine"));
    await click("#launchBtn");
    await toast("is live on");
    await idle();
    const sCoin = await classic.coinsOfPair(stock.target, 0), sMarket = new ethers.Contract(await classic.marketOf(sCoin), art("ClassicMarket").abi, provider);
    assert.equal(await sMarket.stable(), stock.target);
    assert.equal(await sMarket.holdersShare(), 5000n);
    const slots = [await sMarket.feeSlots(0), await sMarket.feeSlots(1)];
    assert.deepEqual(slots.map((x) => [x.wallet, Number(x.share)]), [[user, 3000], [charity, 2000]]);
    await page.waitForSelector("#feeBook", { timeout: 20000 });
    step("a classic coin paired with the stock token launches with its fee plan: " + (await text("#feeBook")).slice(0, 170));

    // 9. Two buys in the stock token: the second pays the first holder a reward, claimed from the page
    for (const amt of ["1", "1"]) {
      await type("#buyAmt", amt); await quote("You receive");
      await click("#goBtn"); await toast("Bought "); await idle();
    }
    const owed = await sMarket.rewardsOf(user);
    assert(owed > 0n, "the holder should have a reward to claim");
    assert((await stock.balanceOf(charity)) > 0n, "the charity wallet is paid in the stock token");
    const sb = await stock.balanceOf(user);
    await page.waitForFunction(() => { const b = document.querySelector('[data-act="feeClaim"]'); return b && !b.disabled; }, { timeout: 20000 });
    await click('[data-act="feeClaim"]');
    await toast("holder rewards are in your wallet");
    await idle();
    assert.equal((await stock.balanceOf(user)) - sb, owed);
    assert.equal(await sMarket.rewardPaid(user), owed);
    step("holder rewards are claimed from the page in the stock token: " + ethers.formatEther(owed) + " mTSLA; card: " + (await text("#feeBook")).slice(0, 200));

    // the charts page lists the coins of both options and of both pair assets, and opens a classic coin
    await page.goto(APP.replace("app.html", "markets.html"), { waitUntil: "networkidle0" });
    await page.waitForFunction(() => document.querySelectorAll("#rows .mk-row").length >= 2, { timeout: 30000 });
    const listed = await page.$$eval("#rows .mk-row", (rows) => rows.map((r) => r.textContent.replace(/\s+/g, " ").trim().slice(0, 70)));
    assert(listed.some((t) => /classic/i.test(t)), "a classic coin is listed: " + listed.join(" | "));
    assert(listed.some((t) => /classic · mTSLA/i.test(t)), "a classic coin paired with the stock token is listed: " + listed.join(" | "));
    await page.evaluate(() => { const r = Array.from(document.querySelectorAll("#rows .mk-row")).find((x) => /classic/i.test(x.textContent) && !/mTSLA/.test(x.textContent)); r.click(); });
    await page.waitForFunction(() => /Floor\s*None/.test(document.querySelector("#dStats").textContent) && /Trades\s*[1-9]/.test(document.querySelector("#dStats").textContent), { timeout: 30000 });
    const stats = (await text("#dStats")).replace(/\s+/g, " ");
    assert(/In the pool/.test(stats) && /793\.1M curve|curve complete/.test(stats), "classic stats: " + stats);
    await page.evaluate(() => document.querySelector('.mk-tabs button[data-tab="checks"]').click());
    await page.waitForFunction(() => /No floor/.test(document.querySelector("#pane").textContent), { timeout: 15000 });
    step("charts page: both options and both pair assets are listed; a classic coin shows its trades, no floor: " + stats.slice(0, 150));

    assert.deepEqual(pageErrors, [], "no script errors on the page");
    step("no script errors");
    await page.screenshot({ path: "/tmp/charts_classic.png", fullPage: true });
    await page.goto(APP + "#launch", { waitUntil: "networkidle0" }); await sleep(1200);
    await page.screenshot({ path: "/tmp/launch_two_options.png", fullPage: true });
  } catch (e) {
    failed = true; console.error("FAILED: " + (e && e.stack || e));
    try { if (browser) { const p = (await browser.pages()).pop(); await p.screenshot({ path: "/tmp/classic_fail.png" }); console.error("toast: " + await p.$eval("#toast", (el) => el.textContent).catch(() => "")); } } catch (_) {}
  } finally {
    if (browser) await browser.close().catch(() => {});
    for (const k of kids) k.kill();
    fs.writeFileSync(DEPLOYMENTS, original);
    process.exit(failed ? 1 : 0);
  }
})();
