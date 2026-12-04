# PoEF report: visual deviation register

Reference: `POEF_Visual_Identity_Expanded.pdf` (47 pages, V2.0). Implementation: `web/report.html`, `web/report-page.js`, `web/report-atlas.js`, `web/report-atlas.css`, `web/report-intel.js`.
Comparison: `docs/visual-regression-report.html` puts each PDF page next to the component in Visual reference mode and in production. The comparison is side by side, not a pixel diff.

## Intentional differences

| # | PDF page | Difference | Reason |
|---|---|---|---|
| 1 | all | The pages are sections of one scrolling report, not 16:9 slides. The PDF export prints one section per landscape page. | The report is a web page first. |
| 2 | 4, 20 | The production chart shows the price over the last 30 days, not an MCIS line. | MCIS history needs reports stored over time. Reference mode draws the PDF's line. |
| 3 | 11, 33, 34 | Production shows every social indicator as "not measured". | No licensed social data source is connected. Article 39: nothing is fabricated. |
| 4 | 12, 25 | The expected-value table takes probabilities as inputs: either the token's own past 7-day moves or the PDF example. | No validated probability model exists yet. |
| 5 | 13, 26–28, 45 | Paths and outcome shares come from a seeded simulator using the assumptions the user sets. They are labelled synthetic. | Constitution: unvalidated forecasts are not published as predictions. |
| 6 | 14, 29 | The survival curves are Kaplan–Meier estimates over the creator's past tokens, split by graduation instead of by risk class. | This is the only labelled outcome history available per token. |
| 7 | 15, 30 | The positive-profit share per cohort is "not measured". | It needs the trades of every holder. Ownership by cohort is measured. |
| 8 | 22 | Upgrade authority reads "not applicable". | SPL and Token-2022 mints run on Solana-owned programs that the token creator cannot upgrade. |
| 9 | 31 | The comparison rows come from the reports opened in this browser and from same-ticker tokens. | There is no server-side token index yet. |
| 10 | 32 | The weighted score is computed live. The PDF example reproduces 76.00 exactly. | The calculation matches the PDF. |
| 11 | 7, 23 | The wallet graph is drawn as SVG with pointer dragging, not with Cytoscape. | It avoids a new dependency. The graph supports filtering, dragging and selection. |
| 12 | 21 | Zooming uses a slider. There is no drag-to-pan. | Simpler on touch screens. |

## Arithmetic checks of the PDF fixtures

- Page 25, expected value: Σ p × r = −22.5 − 15 + 0 + 20 + 32 + 18 = **+32.5%** ✓. Loss probability 25% + 30% = **55%** ✓. Median return **−50%** ✓.
- Page 32, MCIS: (20×92 + 15×78 + 15×65 + 10×85 + 10×80 + 10×51 + 5×82 + 5×75 + 5×60 + 5×74) ÷ 100 = **76.00** ✓.
- Page 39, position sizing: 20,000 × 1% ÷ 100% = **$200** ✓.
- Page 24, exit simulator: a $340K pool with a $10K position and a 0.3% fee loses **5.82%** in the PDF. The implementation computes the same constant-product formula live; reference mode starts from the PDF's inputs.
- Page 36, organic volume: 2,000,000 × (1 − 0.65) = **$700,000** ✓.
- Page 45: every row sums to 100% ✓.
