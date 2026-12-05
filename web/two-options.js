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
