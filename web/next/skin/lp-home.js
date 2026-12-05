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
