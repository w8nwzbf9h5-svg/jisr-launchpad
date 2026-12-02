/* Launch risk score, 0 to 100, from a first-100-buyers report (scripts/first-wallets.js).
   Six published parts, each with a fixed maximum. A higher score means the first buyers look more like one
   party buying through many wallets. The score is arithmetic on chain facts, never a verdict on a person:
   a shared funder can be an exchange, and wallets funded through several hops are not linked at all.
   Used by the coin page (browser) and by the tests (node). */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.LaunchRisk = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  // name, maximum points, the value at which the part is full, and how the value is read from the report
  const PARTS = [
    { key: "group", label: "Largest linked group's share of the first buys", max: 30, full: 40, unit: "%",
      value: (r) => r.summary.largest_group_share_pct || 0 },
    { key: "creator", label: "Share bought by wallets linked to the creator", max: 25, full: 20, unit: "%",
      value: (r) => r.summary.creator_linked_share_pct || 0 },
    { key: "funder", label: "Most first buyers funded by one wallet", max: 15, full: 10, unit: " wallets",
      value: (r) => maxSameFunder(r) },
    { key: "slot", label: "First buyers who bought in the same block as another", max: 10, full: 30, unit: "%",
      value: (r) => (r.first_wallets ? (100 * (r.summary.wallets_bought_in_same_slot || 0)) / r.first_wallets : 0) },
    { key: "moves", label: "Coin transfers between first buyers", max: 10, full: 10, unit: "",
      value: (r) => r.summary.coin_moves_between_first_wallets || 0 },
    { key: "sold", label: "Share bought by linked groups that have sold most of it", max: 10, full: 20, unit: "%",
      value: (r) => (r.clusters || []).filter((c) => c.share_of_coins_bought_pct >= 5 && c.still_holds_pct < 50)
        .reduce((a, c) => a + c.share_of_coins_bought_pct, 0) }
  ];
  const MIN_BUYERS = 10; // below this, shares of "the first buys" say little: one buyer is always 100% of them
  const BANDS = [[50, "high", "High"], [25, "medium", "Medium"], [0, "low", "Low"]];

  function maxSameFunder(r) {
    if (typeof r.summary.max_same_funder === "number") return r.summary.max_same_funder;
    // older reports: count first buyers by the wallet that first sent them SOL, leaving out known shared sources
    const shared = new Set((r.summary.funded_by_shared_sources || []).map((s) => s.address));
    const n = {};
    for (const w of r.wallets || []) {
      const f = w.sol_funded_by && w.sol_funded_by.from;
      if (f && !shared.has(f)) n[f] = (n[f] || 0) + 1;
    }
    return Math.max(0, ...Object.values(n));
  }

  function score(r) {
    if (!r || !r.first_wallets || !r.summary) return null;
    if (r.first_wallets < MIN_BUYERS) return { score: null, band: "few", bandLabel: "Too few buyers to score", parts: [], buyers: r.first_wallets };
    const parts = PARTS.map((p) => {
      const v = Math.max(0, p.value(r));
      const pts = Math.round((p.max * Math.min(v, p.full)) / p.full * 10) / 10;
      return { key: p.key, label: p.label, value: Math.round(v * 10) / 10, unit: p.unit, points: pts, max: p.max, full: p.full };
    });
    const total = Math.round(parts.reduce((a, p) => a + p.points, 0));
    const band = BANDS.find(([min]) => total >= min);
    return { score: total, band: band[1], bandLabel: band[2], parts };
  }

  return { score, PARTS, BANDS, MIN_BUYERS, maxSameFunder };
});
