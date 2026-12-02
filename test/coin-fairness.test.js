// The economic fairness score of a coin (web/solana/fairness.js).
const { expect } = require("chai");
const F = require("../web/solana/fairness.js");

describe("coin fairness score", () => {
  it("weights add to 100", () => {
    expect(F.CATEGORIES.reduce((a, c) => a + c.weight, 0)).to.equal(100);
  });
  it("is null before anyone buys", () => {
    expect(F.score({ cover: null, floorOut: 0, curveOut: 0, creatorBoughtBps: null, risk: null })).to.equal(null);
    expect(F.score({ cover: null, floorOut: 0, curveOut: 0, creatorBoughtBps: 0, risk: null })).to.equal(null);
  });
  it("full cover, all at the sale price, clean launch, creator bought nothing: 100", () => {
    const s = F.score({ cover: 100, floorOut: 1000, curveOut: 0, creatorBoughtBps: 0, risk: { score: 0 } });
    expect(s.score).to.equal(100); expect(s.missing).to.deep.equal([]);
  });
  it("caps cover at 100 and reads the creator against the 5% limit", () => {
    const s = F.score({ cover: 140, floorOut: 1000, curveOut: 0, creatorBoughtBps: 250, risk: { score: 0 } });
    expect(s.categories.find((c) => c.key === "cover").value).to.equal(100);
    expect(s.categories.find((c) => c.key === "creator").value).to.equal(50);
    expect(s.score).to.equal(90); // (100*30 + 100*20 + 100*30 + 50*20) / 100
  });
  it("leaves out a category with no data and re-weights the rest", () => {
    const s = F.score({ cover: 100, floorOut: 800, curveOut: 200, creatorBoughtBps: 0, risk: null });
    expect(s.missing).to.deep.equal(["Fair launch"]);
    expect(s.categories.find((c) => c.key === "price").value).to.equal(80);
    expect(s.score).to.equal(Math.round((100 * 30 + 80 * 20 + 100 * 20) / 70));
  });
  it("a risky launch pulls the score down", () => {
    const clean = F.score({ cover: 100, floorOut: 1000, curveOut: 0, creatorBoughtBps: 0, risk: { score: 0 } }).score;
    const risky = F.score({ cover: 100, floorOut: 1000, curveOut: 0, creatorBoughtBps: 0, risk: { score: 60 } }).score;
    expect(clean - risky).to.equal(18); // 60 points x weight 30%
  });
  it("too few buyers for a risk score counts as no data", () => {
    const s = F.score({ cover: 100, floorOut: 10, curveOut: 0, creatorBoughtBps: 0, risk: { score: null, band: "few" } });
    expect(s.missing).to.include("Fair launch");
  });
});
