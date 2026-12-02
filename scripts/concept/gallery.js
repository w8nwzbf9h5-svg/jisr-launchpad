// Writes the concept gallery on the home page (web/index.html) from concepts.js, grouped and in order.
// Run after render.js: node scripts/concept/gallery.js
const fs = require("fs"), path = require("path");
const CARDS = require("./concepts.js");
const FILE = path.join(__dirname, "../../web/index.html");
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const LABEL = { built: "Built", partly: "Partly built", concept: "Concept only" };
const count = (k) => CARDS.filter((c) => c.status === k).length;
let html = `    <h3 class="ts-h" id="concepts">How PoEF was imagined</h3>
    <p class="say">44 concept designs made while planning PoEF and Landing Pad, redrawn in English and put in order. Each one is marked against what exists today: ${count("built")} built (on test networks), ${count("partly")} partly built, ${count("concept")} concept only. The scores, badges and figures inside the designs are illustrations, not results.</p>
`;
let sec = null, n = 0;
for (const c of CARDS) {
  n++;
  if (c.sec !== sec) {
    if (sec) html += `    </div>\n`;
    sec = c.sec;
    html += `    <h4 class="ts-sec">${esc(sec)}</h4>\n    <div class="ts-gal">\n`;
  }
  const f = "img/concept/p" + String(n).padStart(2, "0") + ".webp";
  html += `        <figure><a href="${f}" target="_blank" rel="noopener"><img src="${f}" alt="${esc(c.cap)}" loading="lazy" decoding="async"></a><figcaption><span class="st st-${c.status}">${LABEL[c.status]}</span> ${esc(c.cap)}<small>${esc(c.note)}</small></figcaption></figure>\n`;
}
html += `    </div>\n`;
let s = fs.readFileSync(FILE, "utf8");
const a = s.indexOf('    <h3 class="ts-h" id="concepts">How PoEF was imagined</h3>'), b = s.indexOf("  </section>", a);
if (a < 0 || b < 0) throw new Error("gallery markers not found");
s = s.slice(0, a) + html + s.slice(b);
fs.writeFileSync(FILE, s);
console.log("gallery: " + n + " designs in " + new Set(CARDS.map((c) => c.sec)).size + " groups");
