/* The same top menu as the home page, for pages that live in their own file
   (videos, charts, governance, white paper, learn, press). Styles are scoped to .lp-top
   so they never touch the page's own design. */
(function () {
  if (document.querySelector(".lp-top")) return;
  const me = document.currentScript;
  const base = new URL(".", me ? me.src : location.href).href; // folder that holds index.html
  const here = location.href.split("#")[0];
  // the same five entries as the home page: Home, then four groups
  const groups = [
    ["Home", ""],
    ["Check a token free", "check.html"],
    ["Certificate", "check.html#certificate"],
    ["Launch and trade", [["solana.html", "Open on Solana"], ["app.html", "Open on Base"], ["solana.html?net=devnet8", "Try free on Solana devnet"], ["sandbox.html", "No-wallet test"], ["#try", "Try it"], ["markets.html", "Charts"]]],
    ["How it works", [["#stress", "Stress test"], ["#proof", "Live checks"], ["#tested", "How it was tested"], ["videos.html", "Videos"], ["learn/", "Learn"]]],
    ["PoEF", [["poef.html", "Overview"], ["poef.html#manifesto", "Manifesto"], ["poef.html#engines", "Engines"], ["poef.html#sim", "Simulation"], ["poef.html#testnet", "Testnet"], ["poef.html#fairness", "Fairness"], ["poef.html#lab", "Quant Lab"], ["poef.html#build", "Developers"], ["check.html", "Token check"]]],
    ["LPAD coin", [["#promo", "LPAD coin"], ["#machine", "The model"], ["#plans", "Two options"], ["#road", "The road"], ["#lifecycle", "How a coin lives"], ["#today", "What exists today"], ["#airdrop", "Airdrop"]]],
    ["Vote", "#vote"],
    ["ECRE", "ecre.html"],
    ["More", [["governance.html", "Governance"], ["#econ", "Calendar"], ["whitepaper.html", "White paper"], ["press.html", "Press"], ["ecre.html", "ECRE by POEF Technology"], ["#contact", "Contact"]]]
  ];
  const url = (h) => (h.startsWith("#") ? base + h : new URL(h, base).href);
  const current = (h) => h && !h.startsWith("#") && !h.includes("#") && here.startsWith(url(h)) && (h !== "learn/" || here.includes("/learn/"));

  const css = `
.lp-top{position:sticky;top:0;z-index:50;background:rgba(10,13,20,.9);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);border-bottom:1px solid #1E2A3D;font:500 14px/1.4 Inter,system-ui,-apple-system,"Segoe UI",sans-serif;color:#E4E8ED}
.lp-top *{box-sizing:border-box}
.lp-row{width:min(1240px,calc(100% - 2 * clamp(20px,5vw,80px)));margin:0 auto;display:flex;align-items:center;gap:10px;min-height:60px}
.lp-burger{display:inline-flex;flex-direction:column;justify-content:center;gap:5px;width:42px;height:42px;padding:0 10px;background:transparent;border:1px solid #1E2A3D;border-radius:10px;cursor:pointer;flex:none}
.lp-burger i{display:block;height:2px;background:#E4E8ED;border-radius:2px;transition:transform .2s,opacity .2s}
.lp-burger:hover{border-color:#D4AF37}.lp-burger:focus-visible{outline:2px solid #F1D67A;outline-offset:2px}
.lp-burger.x i:nth-child(1){transform:translateY(7px) rotate(45deg)}.lp-burger.x i:nth-child(2){opacity:0}.lp-burger.x i:nth-child(3){transform:translateY(-7px) rotate(-45deg)}
.lp-brand{display:flex;align-items:center;gap:7px;text-decoration:none;color:#E4E8ED;font-family:"Space Grotesk",Inter,system-ui,sans-serif;direction:ltr}
.lp-brand::before{content:"";width:34px;height:22px;background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='7 21 50 31'%3E%3Cpath d='M14.5 43 A17.5 17.5 0 0 1 49.5 43' fill='none' stroke='%234C7DFF' stroke-width='7'/%3E%3Crect x='9' y='43' width='46' height='7' rx='2' fill='%23F5A524'/%3E%3C/svg%3E") center/contain no-repeat}
.lp-brand b{font-weight:800;font-size:20px;letter-spacing:.06em}.lp-brand i{width:8px;height:8px;background:#00E1B3;border-radius:2px}
.lp-brand span{font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:#8E98A8;font-weight:600}
.lp-poef{display:inline-flex;align-items:center;gap:8px;padding:5px 10px;border:1px solid #D4B570;border-radius:8px;color:#D4B570;text-decoration:none;font-weight:600;font-size:12.5px;white-space:nowrap;flex:none}
.lp-poef:hover{background:rgba(212,181,112,.12);color:#ECD7A4}.lp-poef:focus-visible{outline:2px solid #F1D67A;outline-offset:2px}.lp-poef svg{flex:none}
@media (max-width:1180px){.lp-poef span{display:none}.lp-poef{padding:5px 7px}}
.lp-right{margin-inline-start:auto;display:flex;gap:8px;align-items:center}
.lp-soc{display:flex;gap:6px;align-items:center}.lp-soc a{display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;border:1px solid #1E2A3D;border-radius:10px;color:#C9D1DC;text-decoration:none}.lp-soc a:hover{color:#F1D67A;border-color:#D4AF37}.lp-soc a:focus-visible{outline:2px solid #F1D67A;outline-offset:2px}
.lp-btn{display:inline-flex;align-items:center;padding:9px 14px;border-radius:10px;border:1px solid #1E2A3D;background:#152238;color:#E4E8ED;text-decoration:none;font-weight:600;font-size:14px}
.lp-btn.gold{background:#D4AF37;border-color:#D4AF37;color:#1A1405}
.lp-nav{width:min(1240px,calc(100% - 2 * clamp(20px,5vw,80px)));margin:0 auto;display:flex;flex-wrap:wrap;gap:0 14px;padding:0 0 6px;position:relative}
.lp-nav>a,.lp-gb{color:#B6BEC9;text-decoration:none;white-space:nowrap;padding:8px 6px;background:none;border:0;font:inherit;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;gap:7px;border-radius:6px}
.lp-nav>a:first-child,.lp-g:first-child .lp-gb{margin-inline-start:-6px}
.lp-nav>a:hover,.lp-gb:hover,.lp-g.lp-open>.lp-gb{color:#E4E8ED}.lp-nav>a.on,.lp-gb.on{color:#F1D67A}
.lp-nav>a[href$="ecre.html"]{color:#FF9AA2;border:1px solid rgba(255,45,61,.55);border-radius:999px;padding:4px 12px;margin:4px 0}.lp-nav>a[href$="ecre.html"]:hover{background:rgba(255,45,61,.12)}
.lp-nav>a:focus-visible,.lp-gb:focus-visible,.lp-gm a:focus-visible{outline:2px solid #F1D67A;outline-offset:-2px}
.lp-gb::after{content:"";width:6px;height:6px;border-inline-end:1.6px solid currentColor;border-bottom:1.6px solid currentColor;transform:rotate(45deg) translateY(-2px);opacity:.7}
.lp-g{position:relative;display:flex}
.lp-gm{display:none;position:absolute;top:100%;inset-inline-start:0;z-index:60;min-width:240px;flex-direction:column;background:#0F1826;border:1px solid #1E2A3D;border-radius:12px;padding:6px;box-shadow:0 14px 34px rgba(0,0,0,.45)}
.lp-g.lp-open>.lp-gm{display:flex}
@media (hover:hover) and (min-width:820px){.lp-g:hover>.lp-gm{display:flex}}
.lp-g.lp-shut>.lp-gm{display:none!important}
.lp-gm a{display:block;padding:10px 12px;border-radius:8px;color:#E4E8ED;text-decoration:none;font-weight:500;white-space:nowrap}
.lp-gm a:hover{background:#152238}.lp-gm a.on{color:#F1D67A}
@media (max-width:819px){.lp-g{position:static}.lp-gm{inset-inline:0;min-width:0}.lp-gm a{white-space:normal;padding:12px}}
@media (max-width:640px){.lp-nav{gap:0 2px}.lp-nav>a:first-child{display:none}.lp-gb{font-size:13px;padding:8px 6px;gap:0}.lp-gb::after{display:none}.lp-g:nth-child(2) .lp-gb{margin-inline-start:-6px}}
.lp-drawer-h{padding:16px 14px 4px;font-size:12.5px;font-weight:700;color:#8E98A8}
@media (max-width:640px){.lp-row{min-height:56px}.lp-brand b{font-size:17px}.lp-brand::before{width:28px;height:18px}.lp-btn{padding:8px 10px;font-size:13px}}
@media (max-width:420px){.lp-btn:not(.gold){display:none}.lp-soc{gap:4px}.lp-soc a{width:32px;height:32px}}
@media (max-width:480px){.lp-row{flex-wrap:wrap;padding-bottom:6px}.lp-right{margin-inline-start:auto}}
.lp-soc svg{width:18px;height:18px;flex:none}
.lp-shade{position:fixed;inset:0;z-index:48;background:rgba(4,6,10,.55)}
.lp-drawer{position:fixed;bottom:0;inset-inline-start:0;z-index:49;width:min(300px,84vw);background:#0F1826;border-inline-end:1px solid #1E2A3D;padding:14px;overflow-y:auto;box-shadow:0 0 40px rgba(0,0,0,.5);font:500 16px/1.4 Inter,system-ui,sans-serif}
.lp-drawer a{display:block;padding:12px 14px;border-radius:10px;color:#E4E8ED;text-decoration:none}
.lp-drawer a:hover,.lp-drawer a:focus-visible{background:#152238}.lp-drawer a.on{color:#F1D67A;background:#152238}
body.lp-drawer-open{overflow:hidden}
@media (prefers-reduced-motion:reduce){.lp-burger i{transition:none}}`;
  const style = document.createElement("style"); style.textContent = css; document.head.appendChild(style);

  const link = ([h, t]) => `<a href="${url(h)}"${current(h) ? ' class="on" aria-current="page"' : ""}>${t}</a>`;
  const links = groups.map(([t, g]) => typeof g === "string" ? link([g, t])
    : `<div class="lp-g"${t === "PoEF" ? ' translate="no"' : ""}><button type="button" class="lp-gb${g.some(([h]) => current(h)) ? " on" : ""}" aria-expanded="false" aria-haspopup="true">${t}</button><div class="lp-gm">${g.map(link).join("")}</div></div>`).join("");
  const header = document.createElement("header");
  header.className = "lp-top";
  header.innerHTML =
    `<div class="lp-row"><button type="button" class="lp-burger" aria-label="Menu" aria-expanded="false"><i></i><i></i><i></i></button>` +
    `<a class="lp-brand" href="${base}" aria-label="Landing Pad, home"><b>LANDING</b><i></i><span>pad</span></a>` +
    `<a class="lp-poef" href="https://poef.io/" target="_blank" rel="noopener" translate="no" aria-label="PoEF™ integration in development. About PoEF™" title="PoEF™ integration in development"><svg aria-hidden="true" width="17" height="22" viewBox="0 0 150 200" fill="none" stroke="currentColor"><path stroke-width="10" d="M75 5 145 33V110C145 150 105 180 75 195 45 180 5 150 5 110V33Z"/><path stroke-width="8" d="M75 40V145M35 65H115M50 145H100M35 65 20 105H50ZM115 65 100 105H130Z"/></svg><span>PoEF™ integration in development</span></a>` +
    `<div class="lp-right"><div class="hsoc lp-soc" translate="no"><a class="hs-tg" href="https://t.me/landingpadfun" target="_blank" rel="noopener" aria-label="Landing Pad on Telegram"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z"/></svg></a><a class="hs-x" href="https://x.com/landingpadfun" target="_blank" rel="noopener" aria-label="Landing Pad on X"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M14.234 10.162 22.977 0h-2.072l-7.591 8.824L7.251 0H.258l9.168 13.343L.258 24H2.33l8.016-9.318L16.749 24h6.993zm-2.837 3.299-.929-1.329L3.076 1.56h3.182l5.965 8.532.929 1.329 7.754 11.09h-3.182z"/></svg></a><a class="hs-yt" href="https://www.youtube.com/@landingpadfun" target="_blank" rel="noopener" aria-label="Landing Pad on YouTube"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/></svg></a><a class="hs-tt" href="https://www.tiktok.com/@landingpadfun" target="_blank" rel="noopener" aria-label="Landing Pad on TikTok"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z"/></svg></a><a class="hs-gh" href="https://github.com/w8nwzbf9h5-svg/jisr-launchpad" target="_blank" rel="noopener" aria-label="Landing Pad on GitHub"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"/></svg></a></div><a class="lp-btn" href="${url("solana.html")}">Solana</a><a class="lp-btn gold" href="${url("app.html")}">Base</a></div></div>` +
    `<nav class="lp-nav" aria-label="Main">${links}</nav>`;
  document.body.insertBefore(header, document.body.firstChild);

  const shade = document.createElement("div"); shade.className = "lp-shade"; shade.hidden = true;
  const drawer = document.createElement("nav"); drawer.className = "lp-drawer"; drawer.hidden = true; drawer.setAttribute("aria-label", "All pages");
  drawer.innerHTML = groups.map(([t, g]) => typeof g === "string" ? link([g, t]) : `<div class="lp-drawer-h">${t}</div>` + g.map(link).join("")).join("");
  document.body.append(shade, drawer);
  const btn = header.querySelector(".lp-burger");
  function set(open) {
    if (open) drawer.style.top = shade.style.top = Math.max(0, Math.round(header.getBoundingClientRect().bottom)) + "px";
    drawer.hidden = shade.hidden = !open; btn.setAttribute("aria-expanded", String(open));
    btn.classList.toggle("x", open); document.body.classList.toggle("lp-drawer-open", open);
    if (open) (drawer.querySelector("a.on") || drawer.querySelector("a")).focus({ preventScroll: true });
  }
  // the groups: open on a click or a key press (and on hover where there is a mouse), close on a click elsewhere, on Escape, and when a link is followed
  const gs = [...header.querySelectorAll(".lp-g")];
  const shut = (except) => gs.forEach((g) => { if (g !== except) { g.classList.remove("lp-open"); g.querySelector(".lp-gb").setAttribute("aria-expanded", "false"); } });
  gs.forEach((g) => {
    const b = g.querySelector(".lp-gb");
    b.addEventListener("click", (e) => { e.stopPropagation(); const open = !g.classList.contains("lp-open"); shut(g); g.classList.remove("lp-shut"); g.classList.toggle("lp-open", open); b.setAttribute("aria-expanded", String(open)); });
    g.addEventListener("click", (e) => { if (e.target.closest(".lp-gm a")) { shut(null); g.classList.add("lp-shut"); } });
    g.addEventListener("mouseleave", () => g.classList.remove("lp-shut"));
    g.addEventListener("keydown", (e) => { if (e.key === "Escape") { shut(null); b.focus(); } });
  });
  document.addEventListener("click", () => shut(null));
  btn.addEventListener("click", () => set(drawer.hidden));
  if (window.matchMedia && matchMedia("(hover:hover)").matches) btn.addEventListener("mouseenter", () => { if (drawer.hidden) set(true); });
  shade.addEventListener("click", () => set(false));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !drawer.hidden) { set(false); btn.focus(); } });
})();

(function () { // the free token check stands out in the menu
  const st = document.createElement("style");
  st.textContent = '.lp-nav a[href$="check.html"]{color:#F1D77A;border:1px solid rgba(212,175,55,.55);border-radius:999px;padding:4px 12px;white-space:nowrap}';
  document.head.appendChild(st);
})();
