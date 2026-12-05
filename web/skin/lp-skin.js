/* Landing Pad skin: palette and the page artwork beside the title. Adds nothing else to a page. */
(function () {
  var MAP = { "check.html": "scanner", "solana.html": "solana-launch", "app.html": "ethereum-launch", "markets.html": "fair-markets", "governance.html": "governance-gavel", "whitepaper.html": "whitepaper", "videos.html": "videos", "poef.html": "protocol-core", "simulator.html": "simulation", "sandbox.html": "economic-model", "report.html": "research", "report-pages.html": "research", "press.html": "manifesto" };
  var cur = document.currentScript, base = cur ? cur.src.replace(/lp-skin\.js.*$/, "") : "skin/", file = location.pathname.split("/").pop();
  var name = /\/learn\//.test(location.pathname) ? "guides" : MAP[file];
  var img = null;
  function place() { if (!name) return; var h = document.querySelector("main h1") || document.querySelector("h1"); if (!h) return;
    if (!img) { img = new Image(); img.className = "lps-art"; img.alt = ""; img.onload = place; img.onerror = function () { img.style.display = "none"; }; img.src = base + "art/" + name + ".webp"; document.body.appendChild(img); }
    var r = h.getBoundingClientRect(); if (!r.width || !r.height) { img.style.display = "none"; return; }
    img.style.display = ""; img.style.maxWidth = "";
    var rg = document.createRange(); rg.selectNodeContents(h); var textRight = rg.getBoundingClientRect().right, c = (h.parentElement || h).getBoundingClientRect(), vw = window.innerWidth, w = img.offsetWidth || 300;
    var inside = Math.min(c.right, vw - 8) - w, room = vw - 8 - (c.right + 16), left;
    if (inside >= textRight + 16) left = inside;                                   /* beside the title, inside its column */
    else if (room >= 170) { img.style.maxWidth = Math.min(room, 380) + "px"; left = c.right + 16; } /* in the margin, right of the column */
    else { img.style.display = "none"; return; }                                    /* never over the title */
    img.style.top = Math.max(0, r.top + window.scrollY - 40) + "px"; img.style.left = Math.max(0, left) + "px"; }
  /* menus: each group opens with its own object beside the links */
  var MENU = ["solana-launch", "guides", "protocol-core", "lpad-coin", "manifesto"];
  function menus() { var ms = document.querySelectorAll(".top nav .mg-m, .lp-nav .lp-gm"); for (var i = 0; i < ms.length && i < MENU.length; i++) { ms[i].classList.add("lps-m"); ms[i].style.setProperty("--lps-art", 'url("' + base + "art/s/" + MENU[i] + '.webp")'); } }
  /* home page sections */
  var SEC = { plans: "economic-model", road: "calendar", vote: "ballot-box", stress: "simulation", proof: "scanner", lifecycle: "launch-platform", today: "research", "try": "solana-launch", airdrop: "lpad-coin", contact: "contact-plane", numbers: "fair-markets", tested: "governance-gavel", econ: "calendar", promo: "lpad-coin" };
  function sections() { if (!document.getElementById("lpoOrbit")) return; for (var id in SEC) { var s = document.getElementById(id), h = s && s.querySelector("h2"); if (!h || s.querySelector(".lps-sec")) continue; var im = new Image(); im.className = "lps-sec"; im.alt = ""; im.loading = "lazy"; im.src = base + "art/" + SEC[id] + ".webp"; h.parentNode.insertBefore(im, h); } }
  /* the copy under /next/ says so, and links back to the current site */
  function badge() { if (!/\/next\//.test(location.pathname)) return; var a = document.createElement("a"); a.className = "lps-next"; a.href = "/"; a.textContent = "New look preview \u00b7 back to the current site"; a.setAttribute("translate", "no"); document.body.appendChild(a); }
  /* inner pages: each named part opens with its own object too (certificate, checks, PoEF parts) */
  var SUB = { checks: "research", manifesto: "manifesto", engines: "protocol-core", sim: "simulation", testnet: "solana-launch", fairness: "fair-markets", lab: "economic-model", verify: "scanner", build: "guides" };
  function subs() { if (document.getElementById("lpoOrbit")) return; for (var id in SUB) { var el = document.getElementById(id); if (!el) continue; var h = /^H[1-3]$/.test(el.tagName) ? el : el.querySelector("h2,h3"); if (!h || (h.previousElementSibling && h.previousElementSibling.className === "lps-sec")) continue; var im = new Image(); im.className = "lps-sec"; im.alt = ""; im.loading = "lazy"; im.src = base + "art/" + SUB[id] + ".webp"; h.parentNode.insertBefore(im, h); } }
  /* Check page: the sample certificate is shown as the framed certificate, the same object as in the orbit */
  function certImg() { var w = document.querySelector(".cert-wrap"), h = document.getElementById("certificate"); if (!w || document.querySelector(".lps-cert")) return; var host = h && (/^H[1-3]$/.test(h.tagName) ? h : h.querySelector("h2,h3")); var im = new Image(); im.className = "lps-cert"; im.alt = w.getAttribute("aria-label") || ""; im.onload = function () { w.style.display = "none"; }; im.src = base + "art/certificate-large.webp"; if (host) host.parentNode.insertBefore(im, host.nextSibling); else w.parentNode.insertBefore(im, w); }
  function start() { place(); setTimeout(place, 700); menus(); setTimeout(menus, 600); sections(); subs(); certImg(); badge(); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
  window.addEventListener("load", place); window.addEventListener("resize", place);
})();
