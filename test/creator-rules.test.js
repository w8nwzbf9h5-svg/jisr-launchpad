const { expect } = require("chai");
const { ethers } = require("hardhat");

// Launch rules for the creator's own wallet: 5% of supply at most (protected buys included), nothing sold
// or moved for 30 days, then 3% of what it bought unlocks each day, all of it on day 64; moving coins to
// another wallet stays blocked until day 64.
const E18 = 10n ** 18n, M = 1_000_000n * E18, FAR = 2n ** 64n, MAXU = ethers.MaxUint256, DAY = 86400;

async function setup() {
  const [owner, platform, creator, ...users] = await ethers.getSigners();
  const cap = 100000n * 10n ** 6n, unit = cap / 100000n;
  const stable = await (await ethers.getContractFactory("MockStable")).deploy("Mock USD", "mUSD", 6);
  const factory = await (await ethers.getContractFactory("LaunchpadFactory")).deploy(stable.target, ethers.ZeroAddress, platform.address, owner.address, cap);
  const rc = await (await factory.connect(creator).createCoin("Rule Coin", "RULE", "ipfs://meta")).wait();
  const ev = rc.logs.map((l) => { try { return factory.interface.parseLog(l); } catch { return null; } }).find((x) => x && x.name === "CoinCreated");
  const coin = await ethers.getContractAt("Coin", ev.args.coin);
  const market = await ethers.getContractAt("CoinMarket", ev.args.market);
  for (const u of [creator, ...users]) {
    await stable.mint(u.address, 1_000_000_000n * unit);
    await stable.connect(u).approve(market.target, MAXU);
    await coin.connect(u).approve(market.target, MAXU);
  }
  return { creator, users, stable, coin, market };
}
const warp = async (secs) => { await ethers.provider.send("evm_increaseTime", [secs]); await ethers.provider.send("evm_mine", []); };
async function reverts(p, name) { try { await p; } catch (e) { expect(String(e.message)).to.include(name); return; } throw new Error("expected revert: " + name); }

describe("Launch rules for the creator's wallet", function () {
  it("caps the creator at 5%, locks 30 days, unlocks 3% a day, free on day 64, blocks transfers until then", async function () {
    const { creator, users, coin, market } = await setup();
    expect(await coin.creator()).to.equal(creator.address);
    expect(await coin.creatorFreeAt()).to.equal((await market.launchedAt()) + 64n * BigInt(DAY));

    await market.connect(creator).buy(25n * M, MAXU, FAR);
    for (let i = 0; i < 31; i++) await market.connect(users[i]).buy(25n * M, MAXU, FAR); // the sale sells out
    // above the sale a protected buy may pass 2.5%, but the creator stops at 5%
    await reverts(market.connect(creator).buyProtected(25n * M + E18, 3000, MAXU, FAR), "CreatorCap");
    await market.connect(creator).buyProtected(25n * M, 3000, MAXU, FAR);
    expect(await coin.balanceOf(creator.address)).to.equal(50n * M);
    expect(await market.creatorBought()).to.equal(50n * M);

    // nothing sold or moved in the first 30 days; everyone else trades and moves as before
    const other = users[40];
    await market.connect(other).buy(M, MAXU, FAR);
    await coin.connect(other).transfer(users[41].address, E18);
    await reverts(market.connect(creator).sell(E18, 0, creator.address, FAR), "CreatorLocked");
    await reverts(coin.connect(creator).transfer(other.address, E18), "CreatorLocked");
    // nor through an allowance
    await coin.connect(creator).approve(other.address, MAXU);
    await reverts(coin.connect(other).transferFrom(creator.address, other.address, E18), "CreatorLocked");

    // day 40, ten full days after the lock: exactly 30% of what was bought, not one unit more
    await warp(40 * DAY + 60);
    expect(await market.creatorUnlocked()).to.equal(15n * M);
    await market.connect(creator).sell(15n * M, 0, creator.address, FAR);
    await reverts(market.connect(creator).sell(1n, 0, creator.address, FAR), "CreatorLocked");
    // day 63: 99%
    await warp(23 * DAY);
    expect(await market.creatorUnlocked()).to.equal((50n * M * 99n) / 100n);
    await reverts(coin.connect(creator).transfer(other.address, E18), "CreatorLocked");

    // day 64: free
    await warp(DAY);
    await coin.connect(creator).transfer(other.address, E18);
    await market.connect(creator).sell(await coin.balanceOf(creator.address), 0, creator.address, FAR);
    expect(await coin.balanceOf(creator.address)).to.equal(0n);
  });

  it("does not let coins sent to the creator take the wallet past 5%", async function () {
    const { creator, users, coin, market } = await setup();
    await market.connect(creator).buy(25n * M, MAXU, FAR);
    for (let i = 0; i < 31; i++) await market.connect(users[i]).buy(25n * M, MAXU, FAR);
    await market.connect(creator).buyProtected(25n * M, 3000, MAXU, FAR);
    expect(await coin.balanceOf(creator.address)).to.equal(50n * M);
    await reverts(coin.connect(users[0]).transfer(creator.address, E18), "CreatorCap");
  });
});
