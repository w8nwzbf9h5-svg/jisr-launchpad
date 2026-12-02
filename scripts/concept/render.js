// Draws the 44 PoEF / Landing Pad concept designs as clean English cards (web/img/concept/pNN.webp).
// The content comes from concepts.js; this file only lays it out. Run: node scripts/concept/render.js
const fs = require("fs"), path = require("path");
const puppeteer = require("puppeteer-core");
const CARDS = require("./concepts.js");
const OUT = path.join(__dirname, "../../web/img/concept");
const W = 900, H = 1200;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const hs = (x) => (Array.isArray(x) ? x : [x, ""]);

const MARK = `<svg viewBox="0 0 120 132" class="mark"><path d="M60 4 112 22v40c0 34-22 56-52 66C30 118 8 96 8 62V22Z" fill="#14243a" stroke="#d4b570" stroke-width="4"/><g stroke="#d4b570" stroke-width="4" fill="none" stroke-linecap="round"><path d="M60 30v58M38 40h44M30 44l-10 26h20zM90 44l-10 26h20zM44 88h32"/></g><path d="M48 100l8 8 18-18" stroke="#5fb88f" stroke-width="5" fill="none" stroke-linecap="round"/></svg>`;

function block(b) {
  switch (b.t) {
    case "mark": return MARK;
    case "big": return `<div class="big ${b.cls || ""}">${b.lines.map((l) => `<div>${esc(l)}</div>`).join("")}</div>`;
    case "p": return `<p class="p ${b.cls || ""}">${esc(b.text)}</p>`;
    case "rule": return `<div class="rule"></div>`;
    case "math": return `<div class="math">${b.text}</div>`;
    case "gauge": {
      const v = b.value / (b.max || 100), a = Math.PI * (1 - v), x = 150 + 120 * Math.cos(a), y = 150 - 120 * Math.sin(a);
      return `<div class="gauge"><svg viewBox="0 0 300 170"><path d="M30 150A120 120 0 0 1 270 150" stroke="#26384f" stroke-width="22" fill="none" stroke-linecap="round"/><path d="M30 150A120 120 0 0 1 ${x.toFixed(1)} ${y.toFixed(1)}" stroke="${b.color || "#5fb88f"}" stroke-width="22" fill="none" stroke-linecap="round"/></svg><div class="gv"><b>${esc(b.text || b.value)}</b><span>${esc(b.label)}</span></div></div>`;
    }
    case "bars": return `<div class="bars">${b.rows.map(([l, p, v]) => `<div class="bar"><span>${esc(l)}</span><em>${esc(v || p + "%")}</em><i><u style="width:${p}%"></u></i></div>`).join("")}</div>`;
    case "checks": return `<div class="checks">${b.rows.map((r) => { const [l, v] = hs(r); return `<div class="ck"><span class="ok">✓</span><span>${esc(l)}</span>${v ? `<em>${esc(v)}</em>` : ""}</div>`; }).join("")}</div>`;
    case "kv": return `<div class="kv" style="grid-template-columns:repeat(${b.cols || 2},1fr)">${b.rows.map(([l, v, s, c]) => `<div><span>${esc(l)}</span><b class="${c || ""}">${esc(v)}</b>${s ? `<small>${esc(s)}</small>` : ""}</div>`).join("")}</div>`;
    case "table": return `<table class="tb"><tr><th>${esc(b.head[0])}</th><th>${esc(b.head[1])}</th></tr>${b.rows.map(([a, c]) => `<tr><td>${esc(a)}</td><td>${esc(c)}</td></tr>`).join("")}</table>`;
    case "flow": return `<div class="flow">${b.steps.map((s, i) => { const [h, sub, c] = s; return (i ? `<div class="arr">↓</div>` : "") + `<div class="node ${c || ""}"><b>${esc(h)}</b>${sub ? `<span>${esc(sub)}</span>` : ""}</div>`; }).join("")}${b.loop ? `<div class="loop">${esc(b.loop)}</div>` : ""}</div>`;
    case "branch": return `<div class="branch"><div class="q">${esc(b.q)}</div><div class="two"><div><small>YES</small><div class="node ok2"><b>${esc(b.yes[0])}</b><span>${esc(b.yes[1])}</span></div></div><div><small>NO</small><div class="node bad"><b>${esc(b.no[0])}</b><span>${esc(b.no[1])}</span></div></div></div></div>`;
    case "tree": return `<div class="tree">${b.levels.map((lv, i) => (i ? `<div class="arr">↓</div>` : "") + `<div class="lv">${lv.map((n) => { const [h, s, c] = hs(n); return `<div class="node ${c || ""}"><b>${esc(h)}</b>${s ? `<span>${esc(s)}</span>` : ""}</div>`; }).join("")}</div>`).join("")}</div>`;
    case "hub": {
      const n = b.nodes.length, R = 300, cx = 410, cy = 330;
      const nodes = b.nodes.map((nd, i) => { const [h, s] = hs(nd); const a = -Math.PI / 2 + (2 * Math.PI * i) / n; const x = cx + R * Math.cos(a), y = cy + R * 0.92 * Math.sin(a);
        return `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="#d4b570" stroke-dasharray="5 7" opacity=".55"/>` + `<foreignObject x="${x - 105}" y="${y - 40}" width="210" height="80"><div xmlns="http://www.w3.org/1999/xhtml" class="hn"><b>${esc(h)}</b>${s ? `<span>${esc(s)}</span>` : ""}</div></foreignObject>`; }).join("");
      return `<svg class="hub" viewBox="0 0 820 660">${nodes}<circle cx="${cx}" cy="${cy}" r="92" fill="#14243a" stroke="#d4b570" stroke-width="4"/><text x="${cx}" y="${cy + 6}" text-anchor="middle" class="hc">${esc(b.center[0])}</text><text x="${cx}" y="${cy + 38}" text-anchor="middle" class="hs">${esc(b.center[1])}</text></svg>`;
    }
    case "dots": return `<div class="dots">${b.groups.map(([l, p]) => `<div class="dg"><div class="dh"><b>${esc(l)}</b><em>${p}%</em></div><div class="dd">${Array.from({ length: 100 }, (_, i) => `<i class="${i < p ? "w" : "l"}"></i>`).join("")}</div></div>`).join("")}<div class="legend"><span><i class="w"></i>Winners</span><span><i class="l"></i>Losers</span></div></div>`;
    case "batch": return `<div class="batch"><div class="bh">Traditional trading: first come, first served</div><div class="row3">${b.trad.map(([w, p]) => `<div class="node ${w === "Bot" ? "warn" : ""}"><b>${w}</b><span>${p}</span></div>`).join("")}</div><div class="bh">Fair batch trading</div><div class="row3">${b.trad.map(([w]) => `<div class="node"><b>${w}</b></div>`).join("")}</div><div class="arr">↓</div><div class="node ok2 wide"><b>Same clearing price: ${esc(b.price)}</b></div></div>`;
    case "graph": {
      const pts = [[300, 60, 1], [430, 70, 1], [560, 80, 1], [640, 200, 1], [560, 320, 1], [400, 360, 0], [250, 320, 0], [170, 190, 0]];
      const c = [400, 210];
      return `<svg class="graph" viewBox="0 0 800 420">${pts.map(([x, y, s], i) => `<line x1="${c[0]}" y1="${c[1]}" x2="${x}" y2="${y}" stroke="${s ? "#d46a6a" : "#7f97b3"}" stroke-width="${s ? 4 : 2}" ${s ? "" : 'stroke-dasharray="6 8"'}/>`).join("")}<circle cx="${c[0]}" cy="${c[1]}" r="62" fill="#a33b3b"/><text x="400" y="204" text-anchor="middle" class="gt">DEVELOPER</text><text x="400" y="232" text-anchor="middle" class="gs">wallet</text>${pts.map(([x, y, s], i) => `<circle cx="${x}" cy="${y}" r="30" fill="${s ? "#3a2230" : "#1c2d44"}" stroke="${s ? "#d46a6a" : "#7f97b3"}" stroke-width="3"/><text x="${x}" y="${y + 7}" text-anchor="middle" class="gw">W${i + 1}</text>`).join("")}</svg><div class="legend"><span><i style="background:#d46a6a"></i>Likely linked wallets</span><span><i style="background:#7f97b3"></i>Unconfirmed link</span></div>`;
    }
    case "chart": return `<div class="chart">${b.label ? `<div class="ch"><b>${esc(b.label)}</b>${b.tag ? `<em>${esc(b.tag)}</em>` : ""}</div>` : ""}<svg viewBox="0 0 700 220"><polyline points="${b.two ? "0,190 60,175 120,182 180,160 240,170 300,150 360,165 420,140 480,150 540,135 600,150 700,130" : ""}" fill="none" stroke="#d46a6a" stroke-width="3"/><polyline points="0,200 60,180 120,186 180,150 240,158 300,120 360,128 420,96 480,104 540,70 600,78 700,30" fill="none" stroke="${b.two ? "#5fb88f" : "#d4b570"}" stroke-width="4"/>${b.floor ? `<line x1="0" y1="205" x2="700" y2="205" stroke="#d4b570" stroke-dasharray="8 8"/>` : ""}</svg>${b.legend ? `<div class="legend">${b.legend.map(([l, c]) => `<span><i style="background:${c}"></i>${esc(l)}</span>`).join("")}</div>` : ""}</div>`;
    case "tiles": return `<div class="tiles" style="grid-template-columns:repeat(${b.cols || 2},1fr)">${b.items.map((it) => { const [h, s] = hs(it); return `<div class="tile"><b>${esc(h)}</b>${s ? `<span>${esc(s)}</span>` : ""}</div>`; }).join("")}</div>`;
    case "nav": return `<div class="nav">${b.items.map((x) => `<span>${esc(x)}</span>`).join("")}</div>`;
    case "buttons": return `<div class="btns">${b.items.map(([l, c]) => `<span class="btn ${c}">${esc(l)}</span>`).join("")}</div>`;
    case "chips": return `<div class="chips">${b.items.map((x) => `<span>${esc(x)}</span>`).join("")}</div>`;
    case "kicker": return `<div class="kick">${esc(b.text)}</div>`;
    default: throw new Error("unknown block " + b.t);
  }
}

const CSS = `
*{box-sizing:border-box}html,body{margin:0}body{width:${W}px;height:${H}px;background:#0c1726;font-family:"DM Sans","Fira Sans",sans-serif;color:#e8edf3}
.card{position:absolute;inset:28px;border:1.5px solid #2c4058;border-radius:30px;background:linear-gradient(180deg,#13233a,#0f1b2b);padding:44px 52px 40px;overflow:hidden}
.in{display:flex;flex-direction:column;gap:22px;height:100%}
.in.c{align-items:center;text-align:center;justify-content:center}
.top{display:flex;justify-content:space-between;align-items:center;font-size:17px;letter-spacing:.12em;color:#9fb2c8}.top b{color:#d4b570;font-weight:600;letter-spacing:.08em}
h1{margin:0;font-size:44px;line-height:1.12;font-weight:700;color:#f3f6fa}h2{margin:-8px 0 0;font-size:24px;font-weight:500;color:#d4b570}
.intro{margin:0;font-size:22px;line-height:1.45;color:#c5d2e2}
.mark{width:150px;height:165px;margin:4px auto}
.big{font-size:40px;line-height:1.22;font-weight:600}.big.gold{color:#d4b570}.big.sm{font-size:30px}.big.xl{font-size:64px;color:#d4b570;font-weight:700}.big.md{font-size:34px}
.p{margin:0;font-size:23px;line-height:1.5;color:#c5d2e2}.p.gold{color:#d4b570;font-size:30px;font-weight:600;line-height:1.3}.p.muted{color:#9fb2c8;font-size:19px;letter-spacing:.08em}.p.white{color:#f3f6fa;font-size:30px;font-weight:600}
.rule{height:1.5px;background:#2c4058;width:100%}
.math{font-family:"DejaVu Serif",serif;font-size:42px;text-align:center;color:#f3f6fa;padding:8px 0}
.gauge{position:relative;width:400px;margin:0 auto}.gauge svg{width:100%}.gv{position:absolute;left:0;right:0;bottom:6px;text-align:center}.gv b{display:block;font-size:78px;line-height:1}.gv span{font-size:17px;letter-spacing:.12em;color:#9fb2c8}
.bars{display:flex;flex-direction:column;gap:20px}.bar{display:grid;grid-template-columns:1fr auto;gap:8px 12px;font-size:23px}.bar em{font-style:normal;font-weight:600}.bar i{grid-column:1/3;height:12px;border-radius:6px;background:#26384f;position:relative}.bar u{position:absolute;left:0;top:0;bottom:0;border-radius:6px;background:#5fb88f}
.checks{display:flex;flex-direction:column;gap:15px}.ck{display:grid;grid-template-columns:34px 1fr auto;align-items:center;font-size:23px;gap:10px}.ok{width:28px;height:28px;border-radius:50%;border:2px solid #5fb88f;color:#5fb88f;font-size:16px;display:grid;place-items:center}.ck em{font-style:normal;color:#5fb88f;font-weight:700;letter-spacing:.05em}
.kv{display:grid;gap:16px}.kv div{background:#18293f;border:1px solid #26384f;border-radius:16px;padding:18px 20px;display:flex;flex-direction:column;gap:6px}.kv span{color:#9fb2c8;font-size:18px}.kv b{font-size:34px;font-weight:600}.kv b.g{color:#5fb88f}.kv b.gold{color:#d4b570}.kv small{color:#9fb2c8;font-size:16px}
.tb{width:100%;border-collapse:collapse;font-size:23px}.tb th{text-align:left;color:#d4b570;font-weight:600;padding:12px 8px;border-bottom:2px solid #2c4058}.tb td{padding:14px 8px;border-bottom:1px solid #22344a}.tb td+td,.tb th+th{text-align:right;font-weight:600}
.node{background:#18293f;border:1.5px solid #8f7a46;border-radius:14px;padding:14px 16px;display:flex;flex-direction:column;align-items:center;text-align:center;gap:4px}.node b{font-size:22px;font-weight:600;color:#f0d9a2}.node span{font-size:17px;color:#a9bad0}
.node.ok2{border-color:#5fb88f}.node.ok2 b{color:#8fd9b3}.node.bad{border-color:#d46a6a}.node.bad b{color:#f0a0a0}.node.warn{border-color:#d4b570;background:#2a2617}.node.plain{border-color:#3a5674}.node.plain b{color:#e8edf3}.node.wide{align-self:stretch}
.flow,.tree{display:flex;flex-direction:column;align-items:stretch;gap:6px}.arr{text-align:center;color:#d4b570;font-size:24px;line-height:1}.lv{display:flex;gap:14px;justify-content:center}.lv .node{flex:1}
.loop{margin-top:8px;text-align:center;color:#d4b570;font-size:18px}
.branch .q{margin:6px auto 12px;width:240px;padding:16px;border:2px solid #d4b570;transform:rotate(0);border-radius:12px;text-align:center;font-weight:600;font-size:22px;color:#f0d9a2}.two{display:grid;grid-template-columns:1fr 1fr;gap:20px}.two small{display:block;text-align:center;color:#9fb2c8;margin-bottom:6px;font-size:16px;letter-spacing:.1em}
.hub{width:100%}.hn{background:#18293f;border:1.5px solid #8f7a46;border-radius:14px;height:80px;display:flex;flex-direction:column;justify-content:center;align-items:center;text-align:center;font-family:"DM Sans",sans-serif}.hn b{font-size:21px;color:#f0d9a2}.hn span{font-size:15px;color:#a9bad0}.hc{font:700 46px "DM Sans";fill:#d4b570}.hs{font:500 13px "DM Sans";fill:#9fb2c8;letter-spacing:.1em}
.dots{display:flex;flex-direction:column;gap:22px}.dh{display:flex;justify-content:space-between;font-size:23px;margin-bottom:8px}.dh em{font-style:normal;color:#5fb88f;font-weight:600}.dd{display:grid;grid-template-columns:repeat(20,1fr);gap:5px}.dd i,.legend i{display:inline-block;width:100%;aspect-ratio:1;border-radius:50%}.w{background:#5fb88f}.l{background:#c96a6a}
.legend{display:flex;gap:28px;justify-content:center;font-size:18px;color:#a9bad0}.legend span{display:flex;align-items:center;gap:8px}.legend i{width:16px;height:16px;border-radius:50%}
.batch{display:flex;flex-direction:column;gap:12px}.bh{font-size:20px;color:#9fb2c8;letter-spacing:.04em}.row3{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}
.graph{width:100%}.gt{font:700 20px "DM Sans";fill:#fff}.gs{font:400 17px "DM Sans";fill:#f3d0d0}.gw{font:600 19px "DM Sans";fill:#e8edf3}
.chart{background:#18293f;border:1px solid #26384f;border-radius:16px;padding:18px 20px}.chart svg{width:100%;height:auto}.ch{display:flex;justify-content:space-between;font-size:20px;margin-bottom:8px}.ch em{font-style:normal;color:#9fb2c8;font-size:15px;letter-spacing:.1em}
.tiles{display:grid;gap:14px}.tile{background:#18293f;border:1px solid #2c4058;border-radius:16px;padding:22px 18px;display:flex;flex-direction:column;gap:6px;text-align:center}.tile b{font-size:21px;letter-spacing:.06em;color:#f3f6fa}.tile span{font-size:16px;color:#9fb2c8}
.nav{display:flex;justify-content:space-between;font-size:19px;color:#c5d2e2;border-bottom:1px solid #2c4058;padding-bottom:14px;width:100%}
.btns{display:flex;gap:14px;width:100%}.btn{flex:1;text-align:center;padding:16px;border-radius:12px;font-weight:600;font-size:20px;letter-spacing:.05em}.btn.sell{background:#8a3a3a}.btn.buy{background:#2f7d5b}.btn.gold{background:#d4b570;color:#13233a}.btn.line{border:1.5px solid #d4b570;color:#d4b570}
.chips{display:flex;flex-wrap:wrap;gap:10px;justify-content:center}.chips span{border:1.5px solid #3a5674;border-radius:10px;padding:8px 14px;font-size:18px;background:#18293f}
.kick{font-size:17px;letter-spacing:.14em;color:#d4b570}
.foot{margin-top:auto;font-size:16px;color:#8ea2ba;line-height:1.45;border-top:1px solid #22344a;padding-top:14px}
`;

function page(c) {
  const head = (c.top ? `<div class="top"><span>${esc(c.top[0] || "")}</span><b>${esc(c.top[1] || "")}</b></div>` : "") + (c.title ? `<h1>${esc(c.title)}</h1>` : "") + (c.sub ? `<h2>${esc(c.sub)}</h2>` : "") + (c.intro ? `<p class="intro">${esc(c.intro)}</p>` : "");
  return `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body><div class="card" id="card"><div class="in ${c.center ? "c" : ""}" id="in">${head}${(c.body || []).map(block).join("")}${c.foot ? `<div class="foot">${esc(c.foot)}</div>` : ""}</div></div></body></html>`;
}

(async () => {
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
  const p = await browser.newPage();
  await p.setViewport({ width: W, height: H, deviceScaleFactor: 1.5 });
  const only = process.argv[2];
  for (let i = 0; i < CARDS.length; i++) {
    const id = "p" + String(i + 1).padStart(2, "0");
    if (only && !only.split(",").includes(id)) continue;
    await p.setContent(page(CARDS[i]), { waitUntil: "load" });
    // shrink the content until it fits the card
    const scale = await p.evaluate(() => { const c = document.getElementById("card"), n = document.getElementById("in"); const cs = getComputedStyle(c); const avail = c.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom), aw = c.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); const fit = () => { n.style.zoom = z; n.style.height = avail / z + "px"; n.style.width = aw / z + "px"; }; let z = 1.45; fit(); while ((n.scrollHeight > n.clientHeight + 1 || n.scrollWidth > n.clientWidth + 1) && z > 0.55) { z -= 0.02; fit(); } return z; });
    if (scale < 0.8) console.log(id + " shrunk to " + scale.toFixed(2));
    await p.screenshot({ path: path.join(OUT, id + ".webp"), type: "webp", quality: 82 });
  }
  await browser.close();
  console.log("drew " + (only ? only : CARDS.length) + " cards");
})().catch((e) => { console.error(e); process.exit(1); });
