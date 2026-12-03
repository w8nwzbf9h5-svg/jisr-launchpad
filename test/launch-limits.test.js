// Limited real-network launch: the factory owner can pause buying and launching, and cap each buy and each
// coin's reserve. Caps are free until the first coin, then only rise. Selling is never stopped.
const { expect } = require("chai");
const { ethers } = require("hardhat");

const E18 = 10n ** 18n;
const M = 1_000_000n * E18;
const FAR = 2n ** 64n;
const MAXU = ethers.MaxUint256;
const U = 10n ** 6n;

async function reverts(promise, name) {
  try { await promise; } catch (e) { expect(String(e.message)).to.include(name); return; }
  throw new Error("expected revert: " + name);
}

async function setup() {
  const [owner, platform, creator, ...users] = await ethers.getSigners();
  const stable = await (await ethers.getContractFactory("MockStable")).deploy("Mock USD", "mUSD", 6);
  const factory = await (await ethers.getContractFactory("LaunchpadFactory")).deploy(stable.target, ethers.ZeroAddress, platform.address, owner.address, 100000n * U);
  return { owner, platform, creator, users, stable, factory };
}
async function launch(ctx) {
  const rc = await (await ctx.factory.connect(ctx.creator).createCoin("Camel Cash", "HUMP", "")).wait();
  const ev = rc.logs.map((l) => { try { return ctx.factory.interface.parseLog(l); } catch { return null; } }).find((x) => x && x.name === "CoinCreated");
  const coin = await ethers.getContractAt("Coin", ev.args.coin), market = await ethers.getContractAt("CoinMarket", ev.args.market);
  for (const u of ctx.users.slice(0, 6)) {
    await ctx.stable.mint(u.address, 1_000_000n * U);
    await ctx.stable.connect(u).approve(market.target, MAXU);
    await coin.connect(u).approve(market.target, MAXU);
  }
  return { coin, market };
}

describe("Limited launch: pause and caps", function () {
  it("caps each buy, fees included, and each coin's reserve", async function () {
    const ctx = await setup();
    await ctx.factory.setLimits(500n * U, 2000n * U);
    const { market } = await launch(ctx);
    const [a, b, c, d, e] = ctx.users;
    // 4.9375M coins cost $500 with the 1.25% fee: exactly the cap
    await market.connect(a).buy(49375n * M / 10000n, MAXU, FAR);
    await reverts(market.connect(b).buy(49376n * M / 10000n, MAXU, FAR), "BuyTooLarge");
    // the reserve holds about $496 per $500 buy; the fifth buy would pass $2,000
    await market.connect(b).buy(49375n * M / 10000n, MAXU, FAR);
    await market.connect(c).buy(49375n * M / 10000n, MAXU, FAR);
    await market.connect(d).buy(49375n * M / 10000n, MAXU, FAR);
    await reverts(market.connect(e).buy(49375n * M / 10000n, MAXU, FAR), "ReserveFull");
    // selling is never limited, and once some coins are sold there is room to buy again
    await market.connect(a).sell(49375n * M / 10000n, 0n, a.address, FAR);
    await market.connect(e).buy(49375n * M / 10000n, MAXU, FAR);
  });

  it("pauses buying and launching, never selling", async function () {
    const ctx = await setup();
    const { coin, market } = await launch(ctx);
    const [a] = ctx.users;
    await market.connect(a).buy(5n * M, MAXU, FAR);
    await reverts(ctx.factory.connect(a).setBuysPaused(true), "OwnableUnauthorizedAccount");
    await ctx.factory.setBuysPaused(true);
    await reverts(market.connect(a).buy(M, MAXU, FAR), "BuyingPaused");
    await reverts(market.connect(a).buyProtected(M, 3000, MAXU, FAR), "BuyingPaused");
    await reverts(ctx.factory.connect(ctx.creator).createCoin("Second", "TWO", ""), "BuyingPaused");
    await market.connect(a).sell(5n * M, 0n, a.address, FAR); // the floor always pays
    expect(await coin.balanceOf(a.address)).to.equal(0n);
    await ctx.factory.setBuysPaused(false);
    await market.connect(a).buy(M, MAXU, FAR);
  });

  it("sets caps freely before the first coin, then only raises or removes them", async function () {
    const ctx = await setup();
    await ctx.factory.setLimits(1000n * U, 50000n * U);
    await ctx.factory.setLimits(500n * U, 50000n * U); // still allowed: no coin yet
    await launch(ctx);
    await reverts(ctx.factory.setLimits(400n * U, 50000n * U), "LimitsOnlyRise");
    await reverts(ctx.factory.setLimits(500n * U, 40000n * U), "LimitsOnlyRise");
    await ctx.factory.setLimits(2000n * U, 50000n * U);
    await ctx.factory.setLimits(2000n * U, 0n); // remove the reserve cap
    await reverts(ctx.factory.setLimits(2000n * U, 90000n * U), "LimitsOnlyRise"); // no cap back once removed
    await reverts(ctx.factory.connect(ctx.users[0]).setLimits(0n, 0n), "OwnableUnauthorizedAccount");
    await ctx.factory.setLimits(0n, 0n);
    expect([await ctx.factory.maxBuy(), await ctx.factory.maxReserve()]).to.deep.equal([0n, 0n]);
  });
});
