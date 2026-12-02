const { expect } = require("chai");
const { ethers } = require("hardhat");

// R-20: a wallet that bought in a block cannot sell or send that coin in the same block (the back leg of a
// sandwich, from the same wallet or after moving the coins to a second wallet). One block later both work.
const E18 = 10n ** 18n, M = 1_000_000n * E18, FAR = 2n ** 64n, MAXU = ethers.MaxUint256;

async function setup() {
  const [owner, platform, creator, a, b] = await ethers.getSigners();
  const cap = 100000n * 10n ** 6n, unit = cap / 100000n;
  const stable = await (await ethers.getContractFactory("MockStable")).deploy("Mock USD", "mUSD", 6);
  const factory = await (await ethers.getContractFactory("LaunchpadFactory")).deploy(stable.target, ethers.ZeroAddress, platform.address, owner.address, cap);
  const rc = await (await factory.connect(creator).createCoin("Slot Coin", "SLOT", "ipfs://meta")).wait();
  const ev = rc.logs.map((l) => { try { return factory.interface.parseLog(l); } catch { return null; } }).find((x) => x && x.name === "CoinCreated");
  const coin = await ethers.getContractAt("Coin", ev.args.coin);
  const market = await ethers.getContractAt("CoinMarket", ev.args.market);
  for (const u of [a, b]) {
    await stable.mint(u.address, 1_000_000_000n * unit);
    await stable.connect(u).approve(market.target, MAXU);
    await coin.connect(u).approve(market.target, MAXU);
  }
  return { a, b, coin, market };
}

// send several transactions into one block and return their receipts' status (1 = ok, 0 = reverted)
async function oneBlock(sends) {
  await ethers.provider.send("evm_setAutomine", [false]);
  const txs = [];
  for (const s of sends) txs.push(await s({ gasLimit: 1_500_000 }));
  await ethers.provider.send("evm_mine", []);
  await ethers.provider.send("evm_setAutomine", [true]);
  const out = [];
  for (const t of txs) { try { out.push((await t.wait()).status); } catch (e) { out.push(e.receipt ? e.receipt.status : 0); } }
  return out;
}

describe("No sell or send in the block of a buy (R-20)", function () {
  it("refuses a same-block sell and transfer, allows them one block later", async function () {
    const { a, b, coin, market } = await setup();
    await market.connect(a).buy(10n * M, MAXU, FAR);
    await market.connect(b).buy(M, MAXU, FAR);

    expect(await oneBlock([(o) => market.connect(a).buy(M, MAXU, FAR, o), (o) => market.connect(a).sell(M, 0, a.address, FAR, o)])).to.deep.equal([1, 0]);
    expect(await oneBlock([(o) => market.connect(a).buy(M, MAXU, FAR, o), (o) => coin.connect(a).transfer(b.address, M, o)])).to.deep.equal([1, 0]);
    // a wallet that did not buy in the block still sells
    expect(await oneBlock([(o) => market.connect(a).buy(M, MAXU, FAR, o), (o) => market.connect(b).sell(M / 2n, 0, b.address, FAR, o)])).to.deep.equal([1, 1]);

    await market.connect(a).sell(M, 0, a.address, FAR);
    await coin.connect(a).transfer(b.address, M);
    expect((await coin.boughtInBlock(a.address)) > 0n).to.equal(true);
  });
});
