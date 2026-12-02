// The launch risk score (web/solana/risk.js): fixed parts, fixed maximums, a straight line up to each part's full value.
const { expect } = require("chai");
const R = require("../web/solana/risk.js");

const base = (over = {}) => ({
  first_wallets: 100,
  summary: { largest_group_share_pct: 0, creator_linked_share_pct: 0, wallets_bought_in_same_slot: 0,
    coin_moves_between_first_wallets: 0, max_same_funder: 0, funded_by_shared_sources: [], ...over.summary },
  clusters: over.clusters || [], wallets: over.wallets || []
});

describe("launch risk score", () => {
  it("is 0 for unlinked, independent first buyers", () => {
    const s = R.score(base());
    expect(s.score).to.equal(0); expect(s.band).to.equal("low");
  });
  it("the parts add up to 100 at most", () => {
    expect(R.PARTS.reduce((a, p) => a + p.max, 0)).to.equal(100);
    const s = R.score(base({ summary: { largest_group_share_pct: 90, creator_linked_share_pct: 90, wallets_bought_in_same_slot: 100,
      coin_moves_between_first_wallets: 50, max_same_funder: 60 }, clusters: [{ share_of_coins_bought_pct: 90, still_holds_pct: 0 }] }));
    expect(s.score).to.equal(100); expect(s.band).to.equal("high");
  });
  it("each part fills in a straight line", () => {
    const s = R.score(base({ summary: { largest_group_share_pct: 20 } }));
    expect(s.parts.find((p) => p.key === "group").points).to.equal(15); // half of 40% full -> half of 30
    expect(s.score).to.equal(15);
  });
  it("counts only groups that bought 5%+ and now hold under half as having sold", () => {
    const s = R.score(base({ clusters: [{ share_of_coins_bought_pct: 10, still_holds_pct: 40 }, { share_of_coins_bought_pct: 4, still_holds_pct: 0 }, { share_of_coins_bought_pct: 30, still_holds_pct: 80 }] }));
    expect(s.parts.find((p) => p.key === "sold").value).to.equal(10);
  });
  it("older reports: counts a shared funder from the wallet list, leaving out known shared sources", () => {
    const w = (f) => ({ sol_funded_by: { from: f } });
    const r = base({ wallets: [w("A"), w("A"), w("A"), w("F"), w("F"), w("F"), w("F")] });
    delete r.summary.max_same_funder;
    r.summary.funded_by_shared_sources = [{ address: "F", wallets: 4 }];
    expect(R.maxSameFunder(r)).to.equal(3);
  });
  it("does not score fewer than ten first buyers", () => {
    const r = base(); r.first_wallets = 1; r.summary.creator_linked_share_pct = 100;
    const s = R.score(r);
    expect(s.score).to.equal(null); expect(s.band).to.equal("few");
  });
  it("bands: low under 25, medium from 25, high from 50", () => {
    expect(R.score(base({ summary: { creator_linked_share_pct: 20 } })).band).to.equal("medium"); // 25 points
    expect(R.score(base({ summary: { creator_linked_share_pct: 20, largest_group_share_pct: 40 } })).band).to.equal("high"); // 55
  });
});
