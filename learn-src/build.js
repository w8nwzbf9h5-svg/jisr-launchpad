const fs = require("fs"), path = require("path");
const OUT = require("path").join(__dirname, "..", "web", "learn");
fs.mkdirSync(OUT, { recursive: true });
const esc = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const inline = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/landingpad\.fun(?![\w/])/g, '<a href="../">landingpad.fun</a>');
function md(body) {
  const out = []; let list = null;
  const close = () => { if (list) { out.push(`</${list}>`); list = null; } };
  for (const raw of body.split(/\n\s*\n/)) {
    const lines = raw.trim().split("\n");
    if (!lines[0]) continue;
    if (lines[0].startsWith("## ")) { close(); out.push(`<h2>${inline(lines[0].slice(3))}</h2>`); continue; }
    if (/^price = /.test(lines[0])) { close(); out.push(`<pre>${esc(lines[0])}</pre>`); continue; }
    if (lines.every((l) => /^(- |\d+\. )/.test(l))) {
      const t = /^\d/.test(lines[0]) ? "ol" : "ul"; if (list !== t) { close(); out.push(`<${t}>`); list = t; }
      lines.forEach((l) => out.push(`<li>${inline(l.replace(/^(- |\d+\. )/, ""))}</li>`)); close(); continue;
    }
    close(); out.push(`<p>${inline(lines.join(" "))}</p>`);
  }
  close(); return out.join("\n");
}
const CSS = `:root{color-scheme:dark;--bg:#0A0D14;--surface:#11151F;--line:#242B3B;--ink:#EAEEF6;--muted:#8C95A9;--now:#4C7DFF;--new:#F5A524}
*{box-sizing:border-box}html,body{margin:0}
body{background:var(--bg);color:var(--ink);font:400 17px/1.7 "Plus Jakarta Sans",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
main{max-width:720px;margin:0 auto;padding:22px 18px 64px}
.back{display:inline-block;margin:0 0 22px;color:var(--now);font-weight:600;text-decoration:none;font-size:15px}
a{color:var(--now)}a:hover,.back:hover{text-decoration:underline}
h1{font-size:clamp(28px,6vw,40px);line-height:1.2;margin:0 0 14px;font-weight:800;letter-spacing:-.02em}
h2{font-size:22px;line-height:1.35;margin:40px 0 10px;font-weight:700}
p,ul,ol{margin:0 0 16px}li{margin:0 0 6px}
.lede{color:#AAB2C4;font-size:19px}
pre{font:500 15px/1.6 "JetBrains Mono",monospace;background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:14px;overflow-x:auto}
.note{margin-top:40px;padding:14px 16px;border:1px solid var(--line);border-radius:12px;background:var(--surface);color:var(--muted);font-size:15px}
.more{margin-top:36px;border-top:1px solid var(--line);padding-top:20px}.more h3{font-size:16px;margin:0 0 10px}
.list a{display:block;padding:18px 0;border-bottom:1px solid var(--line);text-decoration:none;color:var(--ink)}
.list a b{display:block;font-size:20px;line-height:1.35}.list a span{color:var(--muted);font-size:15.5px}.list a:hover b{color:var(--now)}`;
const head = (title, desc, url) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="https://landingpad.fun/og.png"><meta property="og:url" content="${url}"><meta name="twitter:card" content="summary_large_image"><meta name="twitter:site" content="@landingpadfun">
<link rel="canonical" href="${url}"><link rel="icon" href="../favicon.svg" type="image/svg+xml">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;600;700;800&family=JetBrains+Mono:wght@500&display=swap" rel="stylesheet">
<style>${CSS}</style></head><body><script src="../site-header.js"></script><main>`;
const NOTE = `<p class="note">Landing Pad is a public test on Solana devnet and Ethereum Sepolia, with test money that has no value. The contracts are not audited yet. Nothing here is financial advice or a promise of profit.</p>`;
const foot = `</main><script src="../visits.js"></script><script src="../mc.js" defer></script></body></html>\n`;
const arts = ["a5", "a1", "a2", "a3", "a4"].map((f) => {
  const [meta, body] = fs.readFileSync(path.join(__dirname, f + ".md"), "utf8").split("\n---\n");
  const m = Object.fromEntries(meta.trim().split("\n").map((l) => [l.slice(0, l.indexOf(":")), l.slice(l.indexOf(":") + 1).trim()]));
  return { ...m, body };
});
for (const a of arts) {
  const url = `https://landingpad.fun/learn/${a.slug}.html`;
  const others = arts.filter((x) => x !== a).map((x) => `<a href="${x.slug}.html">${esc(x.title)}</a>`).join("<br>");
  fs.writeFileSync(`${OUT}/${a.slug}.html`, head(a.title + " | Landing Pad", a.desc, url) +
    `<a class="back" href="./"><img src="../favicon.svg" width="24" height="24" alt="" style="vertical-align:-6px;margin-right:8px">Learn</a>
<script type="application/ld+json">${JSON.stringify({ "@context": "https://schema.org", "@type": "Article", headline: a.title, description: a.desc, url, image: "https://landingpad.fun/og.png", inLanguage: "en", author: { "@type": "Organization", name: "Landing Pad", url: "https://landingpad.fun/" }, publisher: { "@type": "Organization", name: "Landing Pad", logo: { "@type": "ImageObject", url: "https://landingpad.fun/press/landing-pad-icon-512.png" } } })}</script>
<article><h1>${esc(a.title)}</h1><p class="lede">${esc(a.desc)}</p>
${md(a.body)}</article>${NOTE}<div class="more"><h3>More to read</h3>${others}</div>` + foot);
}
fs.writeFileSync(`${OUT}/index.html`, head("Learn | Landing Pad", "Plain-English guides to meme coin launches, rug pulls and how Landing Pad's paid-for floor works.", "https://landingpad.fun/learn/") +
  `<a class="back" href="../"><img src="../favicon.svg" width="24" height="24" alt="" style="vertical-align:-6px;margin-right:8px">Back to Landing Pad</a>
<h1>Learn</h1><p class="lede">Plain-English guides to how meme coins fail, and how a floor paid for in advance works. Also see the <a href="../videos.html">videos</a> and the <a href="../whitepaper.html">white paper</a>.</p>
<div class="list">${arts.map((a) => `<a href="${a.slug}.html"><b>${esc(a.title)}</b><span>${esc(a.desc)}</span></a>`).join("")}</div>${NOTE}` + foot);
console.log(arts.map((a) => a.slug).join("\n"));
