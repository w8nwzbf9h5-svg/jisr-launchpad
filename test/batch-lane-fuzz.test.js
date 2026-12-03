// Stateful fuzzing of the fair lane together with instant trading: random orders, limits, fee changes,
// settlements and withdrawals. After every step the lane holds exactly what it owes, the market keeps its
// money rules, and no money is created or lost. Seeded: FUZZ_SEED, FUZZ_RUNS, FUZZ_STEPS.
const { expect } = require("chai");
const { ethers } = require("hardhat");

const E18 = 10n ** 18n, M = 1_000_000n * E18, FAR = 2n ** 64n, MAXU = ethers.MaxUint256, U = 10n ** 6n;
const RUNS = Number(process.env.FUZZ_RUNS || 4), STEPS = Number(process.env.FUZZ_STEPS || 50);
const BASE_SEED = Number(process.env.FUZZ_SEED || 7031);
function rng(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; }

describe("Fuzzing the fair lane with instant trading", function () {
  this.timeout(0);
  for (let run = 0; run < RUNS; run++) {
    const seed = BASE_SEED + run;
    it(`run ${run + 1} (seed ${seed}): the lane owes exactly what it holds, and every money rule holds`, async function () {
      const r = rng(seed);
      const [owner, platform, creator, ...users] = await ethers.getSigners();
      const traders = users.slice(0, 8);
      const stable = await (await ethers.getContractFactory("MockStable")).deploy("Mock USD", "mUSD", 6);
      const factory = await (await ethers.getContractFactory("LaunchpadFactory")).deploy(stable.target, ethers.ZeroAddress, platform.address, owner.address, 100000n * U);
      const rc = await (await factory.connect(creator).createCoin("Fuzz Lane", "FZL", "")).wait();
      const ev = rc.logs.map((l) => { try { return factory.interface.parseLog(l); } catch { return null; } }).find((x) => x && x.name === "CoinCreated");
      const coin = await ethers.getContractAt("Coin", ev.args.coin), market = await ethers.getContractAt("CoinMarket", ev.args.market);
      const lane = await ethers.getContractAt("BatchLane", await factory.batchLane());
      for (const u of traders) { await stable.mint(u.address, 20_000_000n * U); for (const t of [market.target, lane.target]) { await stable.connect(u).approve(t, MAXU); await coin.connect(u).approve(t, MAXU); } }
      const minted = 160_000_000n * U;
      const spare = users.slice(8, 16); // second wallets for coins past the 2.5% wallet limit
      const people = [platform.address, creator.address, owner.address, ...traders.map((t) => t.address), ...spare.map((t) => t.address)];
      const open = new Set(); // batch ids with orders not yet settled
      let lastFloor = await market.floorPrice(), settles = 0;

      // the batch an order actually went into (the block's time decides it)
      async function placed(tx) {
        const rc = await (await tx).wait();
        return rc.logs.map((l) => { try { return lane.interface.parseLog(l); } catch { return null; } }).find((x) => x && x.name === "Ordered").args.id;
      }
      async function check() {
        // what the lane holds = what it owes + what sits in batches not yet settled
        let pendingStable = 0n, pendingCoins = 0n;
        for (const id of open) { const [buys, sells] = await lane.ordersOf(market.target, id); for (const o of buys) pendingStable += o.limit; for (const o of sells) pendingCoins += o.coins; }
        let owedStable = await lane.platformOwed(), owedCoins = 0n;
        for (const p of people) { owedStable += await lane.stableOwed(p); owedCoins += await lane.coinsOwed(coin.target, p); }
        expect(await stable.balanceOf(lane.target)).to.equal(owedStable + pendingStable);
        expect(await coin.balanceOf(lane.target)).to.equal(owedCoins + pendingCoins);
        // market rules
        const accounted = (await market.floorReserve()) + (await market.premiumReserve()) + (await market.creatorFees()) + (await market.platformFees()) + (await market.protectedTotal());
        expect((await stable.balanceOf(market.target)) >= accounted).to.equal(true);
        expect((await market.floorReserve()) >= (await market.floorLiability())).to.equal(true);
        const fp = await market.floorPrice(); expect(fp >= lastFloor).to.equal(true); lastFloor = fp;
        // conservation
        let total = (await stable.balanceOf(market.target)) + (await stable.balanceOf(lane.target));
        for (const p of people) total += await stable.balanceOf(p);
        expect(total).to.equal(minted);
        let coins = await coin.balanceOf(lane.target);
        for (const p of people) coins += await coin.balanceOf(p);
        expect(coins).to.equal(await market.outstanding());
      }

      for (let i = 0; i < STEPS; i++) {
        const t = traders[Math.floor(r() * traders.length)], x = r();
        try {
          if (x < 0.15) {
            await market.connect(t).buy(BigInt(1 + Math.floor(r() * 30)) * M, MAXU, FAR);
          } else if (x < 0.22) {
            const bal = await coin.balanceOf(t.address); if (bal > 0n) await market.connect(t).sell(bal / 2n + 1n, 0, t.address, FAR);
          } else if (x < 0.47) {
            const coinsN = BigInt(1 + Math.floor(r() * 20)) * M;
            const limit = r() < 0.8 ? 3_000_000n * U : BigInt(1 + Math.floor(r() * 5000)) * U; // sometimes too low
            open.add(await placed(lane.connect(t).orderBuy(market.target, coinsN, limit)));
          } else if (x < 0.65) {
            const bal = await coin.balanceOf(t.address);
            if (bal >= 2000n * E18) open.add(await placed(lane.connect(t).orderSell(market.target, bal / 2n, r() < 0.8 ? 0n : BigInt(Math.floor(r() * 500_000)) * U)));
          } else if (x < 0.78) {
            const now = BigInt((await ethers.provider.getBlock("latest")).timestamp), w = await lane.WINDOW();
            for (const id of [...open]) if ((id + 1n) * w <= now) { await lane.settle(market.target, id); open.delete(id); settles++; }
          } else if (x < 0.88) {
            if ((await lane.coinsOwed(coin.target, t.address)) > 0n) await lane.connect(t).withdrawCoins(coin.target, t.address, 0);
            if ((await lane.stableOwed(t.address)) > 0n) await lane.connect(t).withdrawStable(t.address);
          } else if (x < 0.92) {
            const c = Math.floor(r() * 80), p = Math.floor(r() * 80); await factory.setFees(c, p, Math.floor(r() * (201 - c - p)));
          } else if (x < 0.95) {
            if ((await lane.platformOwed()) > 0n) await lane.sweepPlatform();
          } else {
            await ethers.provider.send("evm_increaseTime", [Math.floor(r() * 300)]); await ethers.provider.send("evm_mine", []);
          }
        } catch (e) {
          if (!/revert/i.test(String(e.message))) throw e;
        }
        await check();
      }
      // settle everything, everyone takes what is owed, then sells everything back
      await ethers.provider.send("evm_increaseTime", [300]); await ethers.provider.send("evm_mine", []);
      for (const id of [...open]) { await lane.settle(market.target, id); open.delete(id); settles++; }
      await ethers.provider.send("evm_mine", []);
      let k = 0;
      for (const t of traders) {
        // first sell what the wallet holds, then take the lane's coins in parts under the wallet limit
        let bal = await coin.balanceOf(t.address); if (bal > 0n) await market.connect(t).sell(bal, 0, t.address, FAR);
        let owed = await lane.coinsOwed(coin.target, t.address);
        while (owed > 0n) {
          const part = owed > 20n * M ? 20n * M : owed;
          await lane.connect(t).withdrawCoins(coin.target, t.address, part); await ethers.provider.send("evm_mine", []);
          await market.connect(t).sell(part, 0, t.address, FAR);
          owed -= part;
        }
        if ((await lane.stableOwed(t.address)) > 0n) await lane.connect(t).withdrawStable(t.address);
        k++;
      }
      await check();
      expect(settles).to.be.greaterThan(0);
    });
  }
});
