/* Home page orbit: turns the eight tools, shows the chosen one's links. The texts are in index.html. */
(function () {
  var orbit = document.getElementById("lpoOrbit"); if (!orbit) return;
  var core = orbit.querySelector(".lpo-core"), spot = orbit.querySelector(".lpo-spot"), rings = orbit.querySelectorAll("ellipse");
  var els = [].slice.call(orbit.querySelectorAll(".lpo-it")), N = els.length;
  var tabs = document.querySelector(".lpo-tabs"), tb = [].slice.call(tabs.querySelectorAll("button")), panes = [].slice.call(document.querySelectorAll(".lpo-pane"));
  var reduce = window.matchMedia && matchMedia("(prefers-reduced-motion:reduce)").matches;
  var pos = reduce ? 0 : -2.5, target = 0, sel = -1, raf = 0, touched = false, swiped = false, W = 0, S = 0, rx = 0, ry = 0, cx = 0, cy = 0;
  function idx() { return ((Math.round(target) % N) + N) % N; }
  function near(i) { return ((i - idx() + N + N / 2) % N) - N / 2; }
  function layout() {
    W = orbit.clientWidth; if (!W) return; var mob = W < 520, wide = innerWidth > 1180, byH = wide ? (innerHeight - 560) / 2.01 : 999;
    S = mob ? Math.max(96, Math.min(112, W * 0.29)) : Math.max(118, Math.min(180, W * 0.235, byH));
    rx = Math.min(W * 0.43, W / 2 - S * 0.38); ry = Math.min(125, S * 0.63); cx = W / 2; cy = S * 0.25 + ry + 6;
    orbit.style.height = Math.round(cy + ry + S / 2 + 40) + "px"; orbit.style.setProperty("--s", S + "px");
    var set = function (e, a, b) { e.setAttribute("cx", cx); e.setAttribute("cy", cy); e.setAttribute("rx", a); e.setAttribute("ry", b); };
    set(rings[0], rx * 1.25, ry * 1.5); set(rings[1], rx * 1.12, ry * 1.2); set(rings[2], rx, ry);
    var c = S * 0.5; core.style.width = core.style.height = c + "px"; core.style.transform = "translate(" + (cx - c / 2) + "px," + (cy - S * 0.18 - c / 2) + "px)";
    var sw = S * 1.5, sh = S * 0.34; spot.style.width = sw + "px"; spot.style.height = sh + "px"; spot.style.transform = "translate(" + (cx - sw / 2) + "px," + (cy + ry + S * 0.4 - sh / 2) + "px)";
    draw();
  }
  function draw() {
    for (var i = 0; i < N; i++) {
      var th = (i - pos) * 2 * Math.PI / N, d = (Math.cos(th) + 1) / 2, e = els[i];
      e.style.transform = "translate3d(" + (cx + rx * Math.sin(th) - S / 2).toFixed(1) + "px," + (cy + ry * Math.cos(th) - S / 2).toFixed(1) + "px,0) scale(" + (0.5 + 0.5 * d).toFixed(3) + ")";
      e.style.opacity = (0.42 + 0.58 * d).toFixed(2); e.style.zIndex = Math.round(d * 100); e.classList.toggle("far", d < 0.8);
    }
    var s = idx(); if (s !== sel) { sel = s; show(); }
  }
  function show() {
    els.forEach(function (e, i) { e.classList.toggle("on", i === sel); e.setAttribute("aria-pressed", i === sel ? "true" : "false"); });
    tb.forEach(function (b, i) { b.setAttribute("aria-selected", i === sel ? "true" : "false"); });
    panes.forEach(function (p, i) { p.hidden = i !== sel; });
    if (tabs.scrollWidth > tabs.clientWidth) { var b = tb[sel], left = b.offsetLeft - tabs.offsetLeft - (tabs.clientWidth - b.offsetWidth) / 2; tabs.scrollTo({ left: left, behavior: reduce ? "auto" : "smooth" }); }
  }
  function pulse() { var b = panes[sel] && panes[sel].querySelector(".btn"); if (!b) return; b.classList.remove("pulse"); void b.offsetWidth; b.classList.add("pulse"); b.focus(); }
  function step() { var d = target - pos; if (Math.abs(d) < 0.002) { pos = target; raf = 0; draw(); return; } pos += d * 0.14; draw(); raf = requestAnimationFrame(step); }
  function go(t) { target = t; if (reduce) { pos = target; draw(); return; } if (!raf) raf = requestAnimationFrame(step); }
  /* after a choice the panel with that tool's links is brought into view and lit, so the choice visibly opens something */
  var panel = document.querySelector(".lpo-panel");
  function reveal() { var r = panel.getBoundingClientRect(); if (r.bottom > innerHeight - 8 || r.top < 0) panel.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" }); panel.classList.remove("lpo-flash"); void panel.offsetWidth; panel.classList.add("lpo-flash"); }
  /* the object in front opens its first page; any other object comes to the front and shows its links */
  els.forEach(function (e, i) { e.addEventListener("click", function () { if (swiped) return; touched = true; var d = near(i); if (d === 0) { var a = panes[sel] && panes[sel].querySelector("a.btn"); if (a) a.click(); } else { go(Math.round(target) + d); reveal(); } }); });
  tb.forEach(function (b, i) { b.addEventListener("click", function () { touched = true; go(Math.round(target) + near(i)); reveal(); }); });
  document.getElementById("lpoPrev").addEventListener("click", function () { touched = true; go(Math.round(target) - 1); });
  document.getElementById("lpoNext").addEventListener("click", function () { touched = true; go(Math.round(target) + 1); });
  orbit.addEventListener("keydown", function (e) { var k = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0; if (k) { touched = true; go(Math.round(target) + k); e.preventDefault(); } });
  var x0 = 0, y0 = 0, p0 = 0, drag = false;
  orbit.addEventListener("touchstart", function (e) { var t = e.touches[0]; x0 = t.clientX; y0 = t.clientY; p0 = pos; drag = false; }, { passive: true });
  orbit.addEventListener("touchmove", function (e) { var t = e.touches[0], dx = t.clientX - x0, dy = t.clientY - y0;
    if (!drag && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) { drag = true; touched = true; if (raf) { cancelAnimationFrame(raf); raf = 0; } }
    if (drag) { pos = target = p0 - dx / (rx * 0.72); draw(); } }, { passive: true });
  orbit.addEventListener("touchend", function () { if (drag) { swiped = true; setTimeout(function () { swiped = false; }, 350); go(Math.round(pos)); } drag = false; });
  if (!reduce) setInterval(function () { if (!touched && !document.hidden && orbit.offsetWidth) go(Math.round(target) + 1); }, 4200);
  orbit.addEventListener("pointerenter", function (e) { if (e.pointerType === "mouse") touched = true; });
  var rt = 0; window.addEventListener("resize", function () { clearTimeout(rt); rt = setTimeout(layout, 120); });
  layout(); go(0); window.addEventListener("load", layout);
  if (window.ResizeObserver) new ResizeObserver(function () { if (orbit.clientWidth !== W) layout(); }).observe(orbit);
})();
/* One chart for both launch options: money paid in (across) against market value (up), both on log scales. */
(function () {
  var boxes = document.querySelectorAll(".lpt-chart"); if (!boxes.length) return;
  var W = 520, H = 300, L = 54, R = 14, T = 16, B = 34, X0 = 3, X1 = 9, Y0 = 3, Y1 = 12; // powers of ten: $1K..$1B across, $1K..$1T up
  var px = function (v) { return L + (Math.log10(Math.max(v, 1e3)) - X0) / (X1 - X0) * (W - L - R); }, py = function (v) { return H - B - (Math.log10(Math.max(v, 1e3)) - Y0) / (Y1 - Y0) * (H - T - B); };
  var lab = function (p) { return "$" + (p >= 9 ? Math.pow(10, p - 9) + "B" : p >= 6 ? Math.pow(10, p - 6) + "M" : Math.pow(10, p - 3) + "K").replace("1000B", "1T"); };
  function classic() { var v = 4500, tk = 1073e6, sold = 793.1e6, k = v * tk, pts = []; for (var i = 0; i <= 60; i++) { var q = sold * i / 60, paid = k / (tk - q) - v; pts.push([paid, (v + paid) / (tk - q) * 1e9]); } return pts; }
  function ours() { var a = 0.0001, V = 103.25e6, P1 = 100e6, G = V - P1, P2 = 100e6, pts = [[1e3, 1e5], [8e4, 1e5]];
    var prem = function (s) { if (s <= P1) return a * s * s / (V - s); var t = s - P1; return a * P1 * P1 / G + a * (t * P2 / (P2 - t)) * Math.pow(V / G, 2) - a * t; };
    var price = function (s) { return s <= P1 ? a * Math.pow(V / (V - s), 2) : a * Math.pow(V / G, 2) * Math.pow(P2 / (P2 - (s - P1)), 2); };
    for (var i = 1; i <= 140; i++) { var s = i <= 70 ? P1 * i / 70 : P1 + 96.8e6 * (1 - Math.pow(1 - (i - 70) / 70, 2.2)); pts.push([8e4 + a * s + prem(s), price(s) * 1e9]); } return pts; }
  boxes.forEach(function (box) {
    var two = box.getAttribute("data-opt") === "2", pts = two ? ours() : classic(), g = "";
    for (var p = X0; p <= X1; p += 3) g += '<line x1="' + px(Math.pow(10, p)) + '" y1="' + T + '" x2="' + px(Math.pow(10, p)) + '" y2="' + (H - B) + '" stroke="#16294D"/><text x="' + px(Math.pow(10, p)) + '" y="' + (H - 12) + '" fill="#93A3BD" font-size="12" text-anchor="middle">' + lab(p) + "</text>";
    for (var q = Y0; q <= Y1; q += 3) g += '<line x1="' + L + '" y1="' + py(Math.pow(10, q)) + '" x2="' + (W - R) + '" y2="' + py(Math.pow(10, q)) + '" stroke="#16294D"/><text x="' + (L - 8) + '" y="' + (py(Math.pow(10, q)) + 4) + '" fill="#93A3BD" font-size="12" text-anchor="end">' + lab(q) + "</text>";
    if (two) g += '<rect x="' + px(8e4) + '" y="' + py(1e5) + '" width="' + (W - R - px(8e4)) + '" height="' + (H - B - py(1e5)) + '" fill="rgba(57,217,160,.10)"/><line x1="' + px(8e4) + '" y1="' + py(1e5) + '" x2="' + (W - R) + '" y2="' + py(1e5) + '" stroke="#39D9A0" stroke-width="1.6" stroke-dasharray="5 5"/><text x="' + (W - R - 6) + '" y="' + (py(1e5) + 16) + '" fill="#39D9A0" font-size="12" text-anchor="end">$100K floor</text>';
    var d = pts.map(function (p, i) { return (i ? "L" : "M") + px(p[0]).toFixed(1) + " " + py(p[1]).toFixed(1); }).join(" "), last = pts[pts.length - 1];
    g += '<path d="' + d + '" fill="none" stroke="' + (two ? "#F5B93B" : "#7FB2FF") + '" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"/><circle cx="' + px(last[0]) + '" cy="' + py(last[1]) + '" r="4.5" fill="' + (two ? "#FFD98A" : "#7FB2FF") + '"/>';
    if (!two) g += '<line x1="' + px(last[0]) + '" y1="' + py(last[1]) + '" x2="' + (px(last[0]) + 70) + '" y2="' + (py(last[1]) - 22) + '" stroke="#7FB2FF" stroke-width="1.6" stroke-dasharray="4 5"/><text x="' + (px(last[0]) + 76) + '" y="' + (py(last[1]) - 24) + '" fill="#7FB2FF" font-size="12">open pool</text><text x="' + (px(last[0]) + 8) + '" y="' + (py(last[1]) + 18) + '" fill="#C9D4E5" font-size="12">about $60K</text>';
    else g += '<text x="' + (px(last[0]) - 8) + '" y="' + (py(last[1]) + 4) + '" fill="#FFD98A" font-size="12" text-anchor="end">about $100B</text><text x="' + (px(3e3)) + '" y="' + (py(1e5) - 8) + '" fill="#C9D4E5" font-size="12">one price to $100K</text>';
    box.innerHTML = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + (two ? "Landing Pad: market value against money paid in" : "Classic curve: market value against money paid in") + '">' + g + "</svg>";
  });
})();
