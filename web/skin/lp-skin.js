/* Landing Pad skin: palette, page artwork behind the title, and a link back to the hub. Adds nothing else to a page. */
(function () {
  var MAP = { "": "launch-platform", "index.html": "launch-platform", "check.html": "scanner", "solana.html": "solana-launch", "app.html": "ethereum-launch", "markets.html": "fair-markets", "governance.html": "governance-gavel", "whitepaper.html": "whitepaper", "videos.html": "videos", "poef.html": "protocol-core", "simulator.html": "simulation", "sandbox.html": "economic-model", "report.html": "research", "report-pages.html": "research", "press.html": "manifesto" };
  var cur = document.currentScript, base = cur ? cur.src.replace(/lp-skin\.js.*$/, "") : "skin/", file = location.pathname.split("/").pop();
  var name = /\/learn\//.test(location.pathname) ? "guides" : MAP[file];
  var hub = document.createElement("a"); hub.className = "lps-hub"; hub.href = base + "../v2.html"; hub.textContent = "Hub"; hub.setAttribute("aria-label", "Back to the Landing Pad hub");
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
  function start() { document.body.appendChild(hub); place(); setTimeout(place, 700); }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
  window.addEventListener("load", place); window.addEventListener("resize", place);
})();
