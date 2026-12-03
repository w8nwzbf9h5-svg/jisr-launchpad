// Attack on the fair lane: a bot sees a batch's net buy, buys instantly just before the settlement, and
// sells a block later. Buyers protect themselves with a limit (the price shown when they ordered, plus a
// tolerance). The bot picks the size that earns it most while staying under the limits; if it pushes past
// them, the buyers are left out and the bot is stuck with coins bought at a pumped price.
// Compared with the same bot against one instant buyer of the same size and the same tolerance.
//   npx hardhat run scripts/model-lane-frontrun.js
const { ethers } = require("hardhat");
const E18 = 10n ** 18n, M = 1_000_000n * E18, U = 10n ** 6n, FAR = 2n ** 64n, MAXU = ethers.MaxUint256;
const usd = (x) => Number(x) / 1e6;

async function wallet(stable, targets, coin) {
  const w = ethers.Wallet.createRandom().connect(ethers.provider);
  await ethers.provider.send("hardhat_setBalance", [w.address, "0x56BC75E2D63100000"]);
  await stable.mint(w.address, 50_000_000n * U);
  for (const t of targets) { await stable.connect(w).approve(t, MAXU); await coin.connect(w).approve(t, MAXU); }
  return w;
}

async function main() {
  const s = await ethers.getSigners();
  const stable = await (await ethers.getContractFactory("MockStable")).deploy("USD", "USD", 6);
  const factory = await (await ethers.getContractFactory("LaunchpadFactory")).deploy(stable.target, ethers.ZeroAddress, s[1].address, s[0].address, 100000n * U);
  const rc = await (await factory.connect(s[2]).createCoin("Model Coin", "MODEL", "")).wait();
  const ev = rc.logs.map((l) => { try { return factory.interface.parseLog(l); } catch { return null; } }).find((x) => x && x.name === "CoinCreated");
  const market = await ethers.getContractAt("CoinMarket", ev.args.market), coin = await ethers.getContractAt("Coin", ev.args.coin);
  const lane = await ethers.getContractAt("BatchLane", await factory.batchLane());
  const T = [market.target, lane.target];
  for (let left = 860n * M; left > 0n; left -= 20n * M) await market.connect(await wallet(stable, T, coin)).buy(20n * M, MAXU, FAR);
  await ethers.provider.send("evm_mine", []);
  const bots = []; for (let i = 0; i < 4; i++) bots.push(await wallet(stable, T, coin)); // one bot, several wallets (limit 25M each)
  const buyers = []; for (let i = 0; i < 4; i++) buyers.push(await wallet(stable, T, coin));

  console.log("Net batch buy | tolerance | best bot size | bot profit (lane) | bot profit (one instant buyer, same size) | lane buyers' extra cost");
  for (const N of [10n * M, 40n * M]) {
    for (const tol of [100n, 500n, 1000n, 3000n]) {
      const fair = (await market.quoteBuy(N)).total; // what the batch would cost with no bot
      const limit = (fair * (10_000n + tol)) / 10_000n; // buyers' limit, in total for N coins
      let best = { x: 0n, lane: 0, instant: 0, extra: 0 }; let stuck = null;
      for (const X of [0n, 1n, 2n, 4n, 6n, 8n, 12n, 16n, 24n, 32n, 48n, 64n, 80n].map((k) => k * M)) {
        // --- the lane
        let snap = await ethers.provider.send("evm_snapshot", []);
        const w = BigInt(await ethers.provider.getBlock("latest").then((b) => b.timestamp));
        await ethers.provider.send("evm_setNextBlockTimestamp", [Number((w / 120n + 1n) * 120n)]); await ethers.provider.send("evm_mine", []);
        const id = await lane.currentBatch();
        // N spread over buyers, each with the same per-coin limit
        for (let i = 0; i < 4; i++) await lane.connect(buyers[i]).orderBuy(market.target, N / 4n, limit / 4n + 1n);
        await ethers.provider.send("evm_setNextBlockTimestamp", [Number((id + 1n) * 120n)]);
        const start = await Promise.all(bots.map((b) => stable.balanceOf(b.address)));
        let left = X, k = 0; while (left > 0n) { const n = left > 20n * M ? 20n * M : left; await market.connect(bots[k++]).buy(n, MAXU, FAR); left -= n; }
        await lane.settle(market.target, id);
        await ethers.provider.send("evm_mine", []);
        for (const b of bots) { const bal = await coin.balanceOf(b.address); if (bal > 0n) await market.connect(b).sell(bal, 0, b.address, FAR); }
        const end = await Promise.all(bots.map((b) => stable.balanceOf(b.address)));
        const profitLane = usd(end.reduce((a, v) => a + v, 0n) - start.reduce((a, v) => a + v, 0n));
        let paid = 0n; for (const b of buyers) paid += (limit / 4n + 1n) - (await lane.stableOwed(b.address));
        const filled = (await lane.coinsOwed(coin.target, buyers[0].address)) > 0n;
        const extra = filled ? usd(paid - fair) : 0;
        await ethers.provider.send("evm_revert", [snap]);
        // --- one instant buyer with the same tolerance
        snap = await ethers.provider.send("evm_snapshot", []);
        const st = await Promise.all(bots.map((b) => stable.balanceOf(b.address)));
        left = X; k = 0; while (left > 0n) { const n = left > 20n * M ? 20n * M : left; await market.connect(bots[k++]).buy(n, MAXU, FAR); left -= n; }
        let left2 = N; k = 0; let ok = true;
        try { while (left2 > 0n) { const n = left2 > 20n * M ? 20n * M : left2; await market.connect(buyers[k]).buy(n, (limit * n) / N, FAR); left2 -= n; k++; } } catch { ok = false; }
        await ethers.provider.send("evm_mine", []);
        for (const b of bots) { const bal = await coin.balanceOf(b.address); if (bal > 0n) await market.connect(b).sell(bal, 0, b.address, FAR); }
        const en = await Promise.all(bots.map((b) => stable.balanceOf(b.address)));
        const profitInstant = usd(en.reduce((a, v) => a + v, 0n) - st.reduce((a, v) => a + v, 0n));
        await ethers.provider.send("evm_revert", [snap]);
        if (profitLane > best.lane) best = { x: X, lane: profitLane, instant: profitInstant, extra };
        if (X === 0n) best.base = { lane: profitLane, instant: profitInstant };
        if (!filled && X > 0n && !stuck) stuck = { x: X, loss: profitLane };
      }
      console.log(`${Number(N / M)}M | ${Number(tol) / 100}% | ${Number(best.x / M)}M | ${best.lane.toFixed(0)} | ${best.instant.toFixed(0)} | ${best.extra.toFixed(0)} (of ${usd(fair).toFixed(0)}) | first bot size that pushes buyers out: ${stuck ? Number(stuck.x / M) + 'M, bot result ' + stuck.loss.toFixed(0) : 'none'}`);
    }
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
