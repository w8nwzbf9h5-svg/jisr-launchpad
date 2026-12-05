// End-to-end test of Re-inject on the trading page: a local chain, the real contracts, the real page, a headless browser.
// A buyer buys past the floor with 50% protection, opens the coin page, and re-injects 25% of the set-aside money.
//
//   CHROME_PATH=/path/to/chrome node e2e/reinject.js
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
    const web = spawn(process.execPath, ["scripts/serve.js"], { cwd: ROOT }); kids.push(web);
    await waitFor(web, "Web app on", 15000);

    const provider = new ethers.JsonRpcProvider(RPC);
    const accounts = await provider.send("eth_accounts", []);
    const buyerAddr = ethers.getAddress(accounts[7]), creator = await provider.getSigner(accounts[8]), buyer = await provider.getSigner(accounts[7]);
    const art = (n) => require(path.join(ROOT, "artifacts", "contracts", n + ".sol", n + ".json")).abi;
    const stable = new ethers.Contract(dep.stable, require(path.join(ROOT, "artifacts/contracts/mocks/MockStable.sol/MockStable.json")).abi, provider);
    const factory = new ethers.Contract(dep.factory, art("LaunchpadFactory"), provider);

    // a fresh coin, launched by one wallet and bought past the floor, with 50% protection, by another
    const rc = await (await factory.connect(creator).createCoin("Reinject Test", "RJT", "")).wait();
    const ev = rc.logs.map((l) => { try { return factory.interface.parseLog(l); } catch { return null; } }).find((x) => x && x.name === "CoinCreated");
    const coin = new ethers.Contract(ev.args.coin, art("Coin"), provider), market = new ethers.Contract(ev.args.market, art("CoinMarket"), provider);
    await (await stable.connect(buyer).mint(buyerAddr, 1_000_000n * UNIT)).wait();
    await (await stable.connect(buyer).approve(market.target, ethers.MaxUint256)).wait();
    await (await market.connect(buyer).buyProtected(880_000_000n * E18, 5000, 1_000_000n * UNIT, 2n ** 60n)).wait();
    const kept0 = await market.protectedOf(buyerAddr), held0 = await coin.balanceOf(buyerAddr);
    assert(kept0 > 0n, "the protected buy should set money aside");
    assert.equal((await provider.getCode(market.target)).length, 2 + 45 * 2, "a market is a 45-byte minimal proxy");
    step("a buy past the floor with 50% protection sets " + Number(kept0 / UNIT).toLocaleString("en-US") + " mUSD aside");

    browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox", "--disable-gpu"] });
    const page = await browser.newPage();
    await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 1 });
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
    }, RPC, buyerAddr);
    const text = (sel) => page.$eval(sel, (el) => el.innerText.replace(/\s+/g, " ").trim());
    const click = async (sel) => { await page.waitForSelector(sel, { timeout: 20000 }); await page.$eval(sel, (el) => el.click()); };

    await page.goto(APP + "#coin-" + coin.target, { waitUntil: "networkidle0" });
    await click("#walletBtn");
    await page.waitForSelector("#reinj", { timeout: 30000 });
    const card = await text("#reinj");
    assert(/Set aside in your name/.test(card) && /Re-inject/.test(card), "the card should offer Re-inject: " + card);
    step("the Re-inject card shows on the coin page: " + card.slice(0, 140));

    await click('#reinj [data-reinj-pct="25"]');
    await page.waitForFunction(() => { const b = document.querySelector("#reinj [data-reinj-go]"); return b && !b.disabled; }, { timeout: 20000 });
    const before = await text("#reinj");
    await click("#reinj [data-reinj-go]");
    await page.waitForFunction(() => { const el = document.querySelector("#toast"); return el && !el.hidden && /Re-injected:/.test(el.textContent); }, { timeout: 40000 });
    const kept1 = await market.protectedOf(buyerAddr), held1 = await coin.balanceOf(buyerAddr);
    assert(kept1 < kept0, "set-aside money should go down");
    assert(held1 > held0, "the buyer should hold more coins");
    const spent = kept0 - kept1, quarter = kept0 / 4n;
    assert(spent <= quarter && spent > quarter * 9n / 10n, "about 25% of the set-aside money should be spent: " + spent + " of " + kept0);
    step("Re-inject 25%: " + Number(spent / UNIT).toLocaleString("en-US") + " mUSD of set-aside money bought " + Number((held1 - held0) / E18).toLocaleString("en-US") + " coins");
    console.log("    card before the click: " + before.slice(0, 400));
    await sleep(1500);
    console.log("    card after: " + (await text("#reinj")).slice(0, 200));
    assert.deepEqual(pageErrors, [], "no script errors on the page");
    step("no script errors");
    await page.$eval("#reinj", (e) => e.scrollIntoView({ block: "center" })); await sleep(300);
    await page.screenshot({ path: "/tmp/reinject_card.png", fullPage: false });
  } catch (e) {
    failed = true; console.error("FAILED: " + (e && e.stack || e));
    try { if (browser) { const p = (await browser.pages()).pop(); await p.screenshot({ path: "/tmp/reinject_fail.png" }); console.error("toast: " + await p.$eval("#toast", (el) => el.textContent).catch(() => "")); } } catch (_) {}
  } finally {
    if (browser) await browser.close().catch(() => {});
    for (const k of kids) k.kill();
    fs.writeFileSync(DEPLOYMENTS, original);
    process.exit(failed ? 1 : 0);
  }
})();
