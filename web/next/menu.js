/* Grouped menus, shared by the home page and the PoEF page. A group is a button with a short list under it.
   It opens on a click or a key press (and on hover where there is a mouse), closes on a click elsewhere, on Escape,
   and when one of its links is followed. The button is marked when the page being shown is one of its links. */
(function () {
  "use strict";
  var groups = [].slice.call(document.querySelectorAll(".mg"));
  if (!groups.length) return;
  function close(except) { groups.forEach(function (g) { if (g !== except) { g.classList.remove("mg-open"); g.querySelector(".mg-b").setAttribute("aria-expanded", "false"); } }); }
  groups.forEach(function (g) {
    var b = g.querySelector(".mg-b");
    b.addEventListener("click", function (e) { e.stopPropagation(); var open = !g.classList.contains("mg-open"); close(g); g.classList.remove("mg-shut"); g.classList.toggle("mg-open", open); b.setAttribute("aria-expanded", String(open)); });
    g.addEventListener("click", function (e) { if (e.target.closest && e.target.closest(".mg-m a")) { close(null); g.classList.add("mg-shut"); if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); } });
    g.addEventListener("mouseleave", function () { g.classList.remove("mg-shut"); });
    g.addEventListener("keydown", function (e) { if (e.key === "Escape") { close(null); b.focus(); } });
  });
  document.addEventListener("click", function () { close(null); });
  function sync() { groups.forEach(function (g) { g.querySelector(".mg-b").classList.toggle("on", !!g.querySelector(".mg-m a.on")); }); }
  ["hashchange", "popstate", "load"].forEach(function (ev) { window.addEventListener(ev, function () { setTimeout(sync, 0); if (ev !== "load") close(null); }); });
  setTimeout(sync, 0);
})();
