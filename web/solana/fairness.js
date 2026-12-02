/* Economic fairness score of one coin, 0 to 100, from what the chain shows. Four published categories, each
   scored 0 to 100 and weighted. A category with no data yet (no buyer, no launch report) is left out and the
   others are re-weighted, and the page says so. Arithmetic on chain facts, not a rating of the creator and not
   a prediction. Used by the coin page (browser) and by the tests (node). */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.CoinFairness = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const CREATOR_MAX_BPS = 500; // the creator's wallet may hold 5% of the supply at most
  const CATEGORIES = [
    { key: "cover", label: "Floor cover", weight: 30,
      explain: "The reserve against what it takes to buy back every coin sold at the floor price. 100% or more scores 100." },
    { key: "price", label: "Same price for everyone", weight: 20,
      explain: "Share of the coins held by buyers that were bought at the one fixed sale price, the same for every buyer." },
    { key: "launch", label: "Fair launch", weight: 30,
      explain: "100 minus the launch risk score of the first 100 buyers. Needs 10 buyers or more." },
    { key: "creator", label: "Creator restraint", weight: 20,
      explain: "How far the creator stays below the 5% the rules allow: buying nothing scores 100, buying the full 5% scores 0." }
  ];
  const clamp = (x) => Math.max(0, Math.min(100, x));

  /* in: { cover: % or null, floorOut, curveOut (numbers, coins), creatorBoughtBps: number or null, risk: LaunchRisk.score result or null } */
  function score(f) {
    const out = (f.floorOut || 0) + (f.curveOut || 0);
    if (!out) return null; // nothing bought yet: nothing to score
    const val = {
      cover: f.cover === null || f.cover === undefined || !out ? null : clamp(f.cover),
      price: out ? clamp((100 * (f.floorOut || 0)) / out) : null,
      launch: f.risk && typeof f.risk.score === "number" ? clamp(100 - f.risk.score) : null,
      creator: typeof f.creatorBoughtBps === "number" ? clamp(100 * (1 - f.creatorBoughtBps / CREATOR_MAX_BPS)) : null
    };
    const used = CATEGORIES.filter((c) => val[c.key] !== null);
    if (!used.length) return null;
    const w = used.reduce((a, c) => a + c.weight, 0);
    const total = Math.round(used.reduce((a, c) => a + val[c.key] * c.weight, 0) / w);
    return {
      score: total,
      categories: CATEGORIES.map((c) => ({ key: c.key, label: c.label, weight: c.weight, explain: c.explain,
        value: val[c.key] === null ? null : Math.round(val[c.key]) })),
      missing: CATEGORIES.filter((c) => val[c.key] === null).map((c) => c.label)
    };
  }
  return { score, CATEGORIES, CREATOR_MAX_BPS };
});
