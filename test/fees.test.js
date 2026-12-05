// The factory owner sets the trading fee and time-limited promotions; the total can never pass 2%.
// No pause, no freeze, no caps: buying and selling never depend on the owner.
const { expect } = require("chai");
const { ethers } = require("hardhat");

const E18 = 10n ** 18n, M = 1_000_000n * E18, FAR = 2n ** 64n, MAXU = ethers.MaxUint256, U = 10n ** 6n;
async function reverts(p, name) { try { await p; } catch (e) { expect(String(e.message)).to.include(name); return; } throw new Error("expected revert: " + name); }

async function setup() {
  const [owner, platform, creator, a, b] = await ethers.getSigners();
  const stable = await (await ethers.getContractFactory("MockStable")).deploy("Mock USD", "mUSD", 6);
  const factory = await (await ethers.getContractFactory("LaunchpadFactory")).deploy(stable.target, ethers.ZeroAddress, platform.address, owner.address, 100000n * U);
  const rc = await (await factory.connect(creator).createCoin("Camel Cash", "HUMP", "")).wait();
  const ev = rc.logs.map((l) => { try { return factory.interface.parseLog(l); } catch { return null; } }).find((x) => x && x.name === "CoinCreated");
  const coin = await ethers.getContractAt("Coin", ev.args.coin), market = await ethers.getContractAt("CoinMarket", ev.args.market);
  for (const u of [a, b]) { await stable.mint(u.address, 1_000_000n * U); await stable.connect(u).approve(market.target, MAXU); await coin.connect(u).approve(market.target, MAXU); }
  return { owner, platform, creator, a, b, stable, factory, coin, market };
}

describe("Trading fee set by the owner, never above 2%", function () {
  it("starts at 1.25% (0.30 / 0.50 / 0.45) and every market reads the fee in force", async function () {
    const { market, factory } = await setup();
    expect([await market.FEE_BPS(), await market.CREATOR_BPS(), await market.PLATFORM_BPS()]).to.deep.equal([125n, 30n, 50n]);
    expect(await factory.MAX_FEE_BPS()).to.equal(200n);
  });

  it("raises and lowers the fee within 2%, and only the owner can", async function () {
    const { market, factory, a, stable, platform } = await setup();
    await reverts(factory.connect(a).setFees(0, 0, 0), "OwnableUnauthorizedAccount");
    await reverts(factory.setFees(100, 50, 51), "FeeTooHigh");
    await factory.setFees(50, 100, 50); // 2%
    expect(await market.FEE_BPS()).to.equal(200n);
    const coins = 98n * M / 10n; // $980 at the sale price: $1,000 with a 2% fee
    await market.connect(a).buy(coins, 1000n * U, FAR);
    expect(await stable.balanceOf(platform.address)).to.equal(10n * U); // 1% of $1,000
    await factory.setFees(0, 0, 0); // and down to nothing
    const q = await market.quoteSell(coins);
    expect(q.net).to.equal(980n * U);
  });

  it("runs a promotion until its end, then the base fee returns", async function () {
    const { market, factory } = await setup();
    const now = BigInt((await ethers.provider.getBlock("latest")).timestamp);
    await reverts(factory.setPromotion(0, 0, 0, now + 91n * 86400n), "BadPromotion");
    await reverts(factory.setPromotion(100, 100, 1, now + 86400n), "FeeTooHigh");
    await factory.setPromotion(0, 25, 25, now + 7n * 86400n); // 0.50% for a week, nothing to the creator
    expect(await market.FEE_BPS()).to.equal(50n);
    await ethers.provider.send("evm_increaseTime", [7 * 86400 + 1]); await ethers.provider.send("evm_mine", []);
    expect(await market.FEE_BPS()).to.equal(125n);
  });

  it("gives the owner no pause, freeze or cap: only the platform wallet and the fee", async function () {
    const F = await ethers.getContractFactory("LaunchpadFactory");
    const names = F.interface.fragments.filter((f) => f.type === "function" && !["view", "pure"].includes(f.stateMutability)).map((f) => f.name).sort();
    expect(names).to.deep.equal(["acceptOwnership", "addPair", "createCoin", "createCoinWith", "renounceOwnership", "setFees", "setPairOpen", "setPlatformWallet", "setPromotion", "transferOwnership"]);
  });
});
