const { expect } = require("chai");
const { ethers } = require("hardhat");

// The classic curve option (the pump.fun way): one curve from the first coin, no floor, then an open pool.
const E18 = 10n ** 18n, M = 1_000_000n * E18, U = 10n ** 6n, FAR = 2n ** 64n;
function gt(a, b) { if (!(a > b)) throw new Error(`expected ${a} > ${b}`); }
function near(a, b, bps) { const d = a > b ? a - b : b - a; if (d * 10000n > b * BigInt(bps)) throw new Error(`expected ${a} within ${bps} bps of ${b}`); }
async function reverts(p, name) { try { await p; } catch (e) { expect(String(e.message)).to.include(name); return; } throw new Error("expected revert: " + name); }

async function setup() {
  const [deployer, platform, creator, ...users] = await ethers.getSigners();
  const stable = await (await ethers.getContractFactory("MockStable")).deploy("Mock USD", "mUSD", 6);
  const market = await (await ethers.getContractFactory("ClassicMarket")).deploy(stable.target, "Classic Cat", "CCAT", creator.address, platform.address, [4500n * U, 125, 30, 50], [[creator.address], [10000], 0]);
  const coin = await ethers.getContractAt("ClassicCoin", await market.coin());
  for (const u of users.slice(0, 8)) { await stable.mint(u.address, 10_000_000n * U); await stable.connect(u).approve(market.target, ethers.MaxUint256); await coin.connect(u).approve(market.target, ethers.MaxUint256); }
  const books = async () => { expect(await stable.balanceOf(market.target)).to.equal((await market.realStable()) + (await market.feesHeld())); };
  return { stable, market, coin, users, creator, platform, books };
}
const cap = async (market) => (await market.price()) * 1_000_000_000n / E18; // market value in stablecoin units (6 decimals)

describe("Classic curve option (no floor)", function () {
  it("starts near $4.2K, rises with buys, and a quote is what a buy gives", async function () {
    const { market, coin, users, books } = await setup(), [a] = users;
    near(await cap(market), 4194n * U, 10);                       // 4,500 / 1,073M per coin
    expect(await coin.balanceOf(market.target)).to.equal(1000n * M);
    const [out, used, reaches] = await market.quoteBuy(100n * U);
    expect(used).to.equal(100n * U); expect(reaches).to.equal(false);
    await market.connect(a).buy(100n * U, out, FAR);
    expect(await coin.balanceOf(a.address)).to.equal(out);
    gt(await cap(market), 4194n * U);
    await books();
  });

  it("pays 0.30% to the creator and 0.50% to the platform on buys and sells; the rest of the fee stays in the reserve", async function () {
    const { market, stable, coin, users, creator, platform, books } = await setup(), [a] = users;
    await market.connect(a).buy(1000n * U, 0, FAR);
    expect(await stable.balanceOf(creator.address)).to.equal(3n * U);
    expect(await stable.balanceOf(platform.address)).to.equal(5n * U);
    expect(await market.realStable()).to.equal(992n * U);         // 1,000 less the two payouts
    const coins = await coin.balanceOf(a.address), before = await stable.balanceOf(a.address), q = await market.quoteSell(coins);
    await market.connect(a).sell(coins, q, FAR);
    const got = (await stable.balanceOf(a.address)) - before;
    expect(got).to.equal(q);
    near(got, 975n * U, 20);                                      // a round trip costs about 2.5%
    gt(1000n * U, got);
    await books();
    gt(await market.realStable(), 0n);                            // the pool's share of the fees stays behind
  });

  it("graduates at the graduation price: the buy stops there, the price does not jump, and the open pool goes on with no cap", async function () {
    const { market, stable, coin, users, books } = await setup(), [a, b] = users;
    const [out, used, reaches] = await market.quoteBuy(50_000n * U);
    expect(reaches).to.equal(true);
    near(used, 12914n * U, 30);                                   // about $12.75K into the curve plus the fee
    const bal0 = await stable.balanceOf(a.address);
    await market.connect(a).buy(50_000n * U, 0, FAR);
    expect(bal0 - (await stable.balanceOf(a.address))).to.equal(used); // only what was used is taken
    expect(await market.graduated()).to.equal(true);
    near(await coin.balanceOf(a.address), 7931n * M / 10n, 30);   // about 793.1M coins sold on the curve
    near(await cap(market), 61644n * U, 60);                      // 4,500 / 73M per coin: the same price after graduation
    expect(await market.coinSide()).to.equal(await coin.balanceOf(market.target)); // only real coins from here on
    await books();
    // the open pool: no cap, the price keeps rising with buys and falls with sells
    const c0 = await cap(market);
    await market.connect(b).buy(100_000n * U, 0, FAR);
    gt(await cap(market), c0 * 5n);
    await market.connect(b).sell(await coin.balanceOf(b.address), 0, FAR);
    await books();
    // and with no floor: when everyone sells, the price goes back down
    await market.connect(a).sell(await coin.balanceOf(a.address), 0, FAR);
    gt(c0, await cap(market));
    await books();
  });

  it("stays solvent when many wallets trade and then all leave, before and after graduation", async function () {
    for (const sizes of [[200n, 900n, 50n, 3000n], [5000n, 9000n, 40000n, 700n]]) {
      const { market, coin, users, books } = await setup(), w = users.slice(0, 4);
      for (let round = 0; round < 3; round++) for (let i = 0; i < 4; i++) {
        await market.connect(w[i]).buy(sizes[(i + round) % 4] * U, 0, FAR);
        if ((i + round) % 3 === 0) await market.connect(w[i]).sell((await coin.balanceOf(w[i].address)) / 3n, 0, FAR);
        await books();
      }
      for (const u of w) { const c = await coin.balanceOf(u.address); if (c > 0n) await market.connect(u).sell(c, 0, FAR); await books(); }
      expect(await coin.balanceOf(market.target)).to.equal(1000n * M);   // every coin is back
      gt((await market.realStable()) + 1n, 0n);
    }
  });

  it("refuses a late or badly priced trade, an empty one, and fee settings above 2%", async function () {
    const { market, stable, users, creator, platform } = await setup(), [a] = users;
    await reverts(market.connect(a).buy(100n * U, 0, 1n), "Expired");
    await reverts(market.connect(a).buy(0, 0, FAR), "ZeroAmount");
    const [out] = await market.quoteBuy(100n * U);
    await reverts(market.connect(a).buy(100n * U, out + 1n, FAR), "Slippage");
    await market.connect(a).buy(100n * U, out, FAR);
    await reverts(market.connect(a).sell(out, 100n * U, FAR), "Slippage");
    const F = await ethers.getContractFactory("ClassicMarket");
    await reverts(F.deploy(stable.target, "X", "X", creator.address, platform.address, [4500n * U, 201, 30, 50], [[creator.address], [10000], 0]), "BadFees");
    await reverts(F.deploy(stable.target, "X", "X", creator.address, platform.address, [4500n * U, 125, 100, 50], [[creator.address], [10000], 0]), "BadFees");
  });
});

describe("Classic factory", function () {
  async function fac() {
    const [deployer, platform, creator, buyer] = await ethers.getSigners();
    const stable = await (await ethers.getContractFactory("MockStable")).deploy("Mock USD", "mUSD", 6);
    const factory = await (await ethers.getContractFactory("ClassicFactory")).deploy(stable.target, platform.address, 4500n * U, deployer.address);
    return { stable, factory, platform, creator, buyer };
  }
  it("launches a coin with its own market, on fixed terms, and lists it", async function () {
    const { stable, factory, platform, creator, buyer } = await fac();
    const rc = await (await factory.connect(creator).createCoin("Classic Cat", "CCAT", "data:,hello")).wait();
    const ev = rc.logs.map((l) => { try { return factory.interface.parseLog(l); } catch { return null; } }).find((x) => x && x.name === "CoinCreated");
    expect(ev.args.creator).to.equal(creator.address);
    expect(await factory.coinCount()).to.equal(1n);
    expect(await factory.coins(0)).to.equal(ev.args.coin);
    expect(await factory.marketOf(ev.args.coin)).to.equal(ev.args.market);
    expect(await factory.metadataURI(ev.args.coin)).to.equal("data:,hello");
    expect(await factory.KIND()).to.equal("classic");
    const market = await ethers.getContractAt("ClassicMarket", ev.args.market), coin = await ethers.getContractAt("ClassicCoin", ev.args.coin);
    expect(await market.creator()).to.equal(creator.address);
    expect(await market.platform()).to.equal(platform.address);
    expect(await market.feeBps()).to.equal(125n);
    expect(await coin.balanceOf(market.target)).to.equal(1000n * M);
    expect(await coin.balanceOf(creator.address)).to.equal(0n);
    near(await cap(market), 4194n * U, 10);
    // a buy through the launched market pays the creator and the platform
    await stable.mint(buyer.address, 1000n * U); await stable.connect(buyer).approve(market.target, ethers.MaxUint256);
    await market.connect(buyer).buy(1000n * U, 0, FAR);
    expect(await stable.balanceOf(creator.address)).to.equal(3n * U);
    expect(await stable.balanceOf(platform.address)).to.equal(5n * U);
    gt(await coin.balanceOf(buyer.address), 0n);
  });
  it("refuses bad names and bad setups", async function () {
    const { stable, factory, platform } = await fac();
    await reverts(factory.createCoin("A", "OK", ""), "BadName");
    await reverts(factory.createCoin("Fine name", "TOOLONGTICKER", ""), "BadName");
    const F = await ethers.getContractFactory("ClassicFactory");
    await reverts(F.deploy(ethers.ZeroAddress, platform.address, 4500n * U, platform.address), "ZeroAddress");
    await reverts(F.deploy(stable.target, platform.address, 0, platform.address), "BadStart");
  });
  it("is small enough to deploy", async function () {
    const { factory } = await fac();
    const size = (await ethers.provider.getCode(factory.target)).length / 2 - 1;
    if (size > 24576) throw new Error("factory runtime is " + size + " bytes");
  });
});
