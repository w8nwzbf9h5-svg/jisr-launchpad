// PoEF report exports: Excel (.xlsx) and Word (.docx) written in the browser from the report as it is shown,
// one sheet / one chapter per section, with every table, score bar and metric card. No library: a small
// stored-ZIP writer and the minimal Office Open XML parts. PDF uses the browser's print to PDF.
(function () {
  "use strict";
  const enc = new TextEncoder();
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function zip(files) { // files: [[name, string]] -> Blob (stored, no compression)
    const parts = [], central = []; let off = 0;
    const u16 = (v) => [v & 255, (v >>> 8) & 255], u32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
    for (const [name, text] of files) { const nb = enc.encode(name), data = enc.encode(text), c = crc32(data);
      const head = new Uint8Array([0x50, 0x4b, 3, 4, ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(c), ...u32(data.length), ...u32(data.length), ...u16(nb.length), ...u16(0)]);
      parts.push(head, nb, data);
      central.push(new Uint8Array([0x50, 0x4b, 1, 2, ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0x21), ...u32(c), ...u32(data.length), ...u32(data.length), ...u16(nb.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), nb);
      off += head.length + nb.length + data.length; }
    const csize = central.reduce((a, x) => a + x.length, 0);
    const end = new Uint8Array([0x50, 0x4b, 5, 6, ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(csize), ...u32(off), ...u16(0)]);
    return new Blob([...parts, ...central, end]);
  }
  const x = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
  const clean = (el) => (el ? el.innerText || el.textContent || "" : "").replace(/\s+\n/g, "\n").replace(/[ \t]+/g, " ").trim();

  // read the report as shown: per section, a title and a list of blocks (table rows, metric pairs, notes)
  function readReport() {
    const out = [];
    const cover = document.getElementById("pcover");
    if (cover) out.push({ title: "Cover", blocks: [{ type: "text", text: clean(cover.querySelector(".pc-left")) }] });
    const hero = document.getElementById("hero"); if (hero) out.push({ title: "Score", blocks: [{ type: "text", text: clean(hero) }] });
    document.querySelectorAll("section.part").forEach((s) => {
      if (s.hidden) return; const h = s.querySelector("header h2"), body = s.querySelector(".content"); if (!body) return;
      const title = h ? h.textContent.trim() : s.id, blocks = [], sub = s.querySelector("header .sub"); if (sub) blocks.push({ type: "text", text: sub.textContent.trim() });
      const kp = [...body.querySelectorAll(".kpi,.stat")].map((k) => [clean(k.querySelector("span")), clean(k.querySelector("b"))]).filter((r) => r[0] || r[1]); if (kp.length) blocks.push({ type: "table", head: ["Metric", "Value"], rows: kp });
      const tr = [...body.querySelectorAll(".trk-row")].map((r) => [clean(r.querySelector(".trk-top span")), clean(r.querySelector(".trk-top b"))]); if (tr.length) blocks.push({ type: "table", head: ["Indicator", "Score"], rows: tr });
      const pl = [...body.querySelectorAll(".plain>div")].map((d) => [clean(d.querySelector("b")), clean(d.querySelector("p"))]); if (pl.length) blocks.push({ type: "table", head: ["Question", "Answer"], rows: pl });
      body.querySelectorAll("table").forEach((t) => { const head = [...t.querySelectorAll("thead th")].map((c) => clean(c)); const rows = [...t.querySelectorAll("tbody tr")].map((r) => [...r.children].map((c) => { const i = c.querySelector("input"); return i ? i.value : clean(c); })); if (rows.length) blocks.push({ type: "table", head, rows }); });
      const ev = [...body.querySelectorAll(".timeline .ev")].map((e) => [clean(e.querySelector("b")), clean(e.querySelector("span"))]); if (ev.length) blocks.push({ type: "table", head: ["Event", "Detail"], rows: ev });
      body.querySelectorAll(".xbig,.vl,.verdict,.ind14,.tracker,.lifecycle,.a-panel>p.muted").forEach((el) => blocks.push({ type: "text", text: clean(el) }));
      body.querySelectorAll(".a-note,.a-cap").forEach((el) => blocks.push({ type: "note", text: clean(el) }));
      out.push({ title, blocks });
    });
    return out;
  }
  const props = (meta) => { const d = new Date().toISOString().replace(/\.\d+Z$/, "Z"); return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>' + x((meta && meta.title) || "PoEF report") + "</dc:title><dc:creator>PoEF · landingpad.fun</dc:creator><dcterms:created xsi:type=\"dcterms:W3CDTF\">" + d + "</dcterms:created><dcterms:modified xsi:type=\"dcterms:W3CDTF\">" + d + "</dcterms:modified></cp:coreProperties>"; };
  const num = (v) => { const t = String(v).trim(); return /^-?\d+(\.\d+)?$/.test(t) ? Number(t) : null; };

  function xlsx(name, meta) {
    const secs = readReport(), used = new Set(), sheets = [];
    secs.forEach((s) => {
      let n = s.title.replace(/^\d+\s*\/\s*/, "").replace(/:\s*/g, " - ").replace(/[\\/?*[\]]/g, " ").slice(0, 28).trim() || "Sheet"; let k = n, i = 2; while (used.has(k.toLowerCase())) k = n.slice(0, 25) + " " + i++; used.add(k.toLowerCase());
      const rows = [[{ v: s.title, b: true }]];
      s.blocks.forEach((b) => { rows.push([]); if (b.type === "table") { if (b.head && b.head.length) rows.push(b.head.map((h) => ({ v: h, b: true }))); b.rows.forEach((r) => rows.push(r.map((c) => ({ v: c })))); } else String(b.text).split("\n").forEach((l) => l.trim() && rows.push([{ v: l.trim(), i: b.type === "note" }])); });
      sheets.push({ name: k, rows });
    });
    const sst = [], sidx = new Map(), sid = (v) => { const k = String(v == null ? "" : v).slice(0, 32000); if (!sidx.has(k)) { sidx.set(k, sst.length); sst.push(k); } return sidx.get(k); };
    const sheetXml = (rows) => { const col = (i) => { let s = ""; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = (i - 1 - m) / 26; } return s; };
      return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cols><col min="1" max="1" width="44" customWidth="1"/><col min="2" max="8" width="24" customWidth="1"/></cols><sheetData>' +
        rows.map((r, ri) => '<row r="' + (ri + 1) + '">' + r.map((c, ci) => { const ref = col(ci) + (ri + 1), n = c.b || c.i ? null : num(c.v); const st = c.b ? ' s="1"' : c.i ? ' s="2"' : ""; return n != null ? '<c r="' + ref + '"' + st + "><v>" + n + "</v></c>" : '<c r="' + ref + '" t="s"' + st + "><v>" + sid(c.v) + "</v></c>"; }).join("") + "</row>").join("") + "</sheetData></worksheet>"; };
    const files = [
      ["[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + sheets.map((_, i) => '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join("") + "</Types>"],
      ["_rels/.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>'],
      ["docProps/core.xml", props(meta)], ["docProps/app.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Microsoft Excel</Application></Properties>'],
      ["xl/workbook.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + sheets.map((s, i) => '<sheet name="' + x(s.name) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>').join("") + "</sheets></workbook>"],
      ["xl/_rels/workbook.xml.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + sheets.map((_, i) => '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>').join("") + '<Relationship Id="rId' + (sheets.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId' + (sheets.length + 2) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>'],
      ["xl/styles.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="3"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FF8A6D2B"/><name val="Calibri"/></font><font><i/><sz val="10"/><color rgb="FF6B778A"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles><dxfs count="0"/><tableStyles count="0"/></styleSheet>']
    ];
    const ws = sheets.map((s0, i) => ["xl/worksheets/sheet" + (i + 1) + ".xml", sheetXml(s0.rows)]);
    files.push(["xl/sharedStrings.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="' + sst.length + '" uniqueCount="' + sst.length + '">' + sst.map((t) => '<si><t xml:space="preserve">' + x(t) + "</t></si>").join("") + "</sst>"]);
    return zip(files.concat(ws));
  }

  function docx(name, meta) {
    const secs = readReport();
    const p = (t, o) => { o = o || {}; return "<w:p>" + (o.style ? '<w:pPr><w:pStyle w:val="' + o.style + '"/></w:pPr>' : "") + String(t).split("\n").map((line, i) => (i ? "<w:r><w:br/></w:r>" : "") + "<w:r><w:rPr>" + (o.b ? "<w:b/>" : "") + (o.i ? "<w:i/>" : "") + (o.color ? '<w:color w:val="' + o.color + '"/>' : "") + (o.sz ? '<w:sz w:val="' + o.sz + '"/>' : "") + '</w:rPr><w:t xml:space="preserve">' + x(line) + "</w:t></w:r>").join("") + "</w:p>"; };
    const tbl = (head, rows) => { const n = Math.max(head.length, ...rows.map((r) => r.length)) || 1;
      const cell = (t, h) => '<w:tc><w:tcPr><w:tcW w:w="' + Math.floor(9000 / n) + '" w:type="dxa"/>' + (h ? '<w:shd w:val="clear" w:color="auto" w:fill="243047"/>' : "") + "</w:tcPr>" + p(t, h ? { b: true, color: "D4B46E", sz: 18 } : { sz: 18 }) + "</w:tc>";
      return '<w:tbl><w:tblPr><w:tblW w:w="9000" w:type="dxa"/><w:tblBorders><w:top w:val="single" w:sz="4" w:color="C9CFD8"/><w:bottom w:val="single" w:sz="4" w:color="C9CFD8"/><w:insideH w:val="single" w:sz="4" w:color="E1E5EB"/></w:tblBorders></w:tblPr>' + (head.length ? "<w:tr>" + head.map((h) => cell(h, true)).join("") + "</w:tr>" : "") + rows.map((r) => "<w:tr>" + Array.from({ length: n }, (_, i) => cell(r[i] == null ? "" : r[i])).join("") + "</w:tr>").join("") + "</w:tbl>" + p(""); };
    let body = p("POEF / INTELLIGENCE", { b: true, color: "8A6D2B" }) + p(meta.title, { style: "Title" }) + p(meta.subtitle, { color: "6B778A" }) + p("");
    secs.forEach((s) => { body += p(s.title, { style: "Heading1" }); s.blocks.forEach((b) => { body += b.type === "table" ? tbl(b.head || [], b.rows) : p(b.text, b.type === "note" ? { i: true, color: "6B778A", sz: 18 } : {}); }); });
    body += p("Read from the chain and public market data at the time shown. A reading of risk, not financial advice.", { i: true, color: "6B778A", sz: 18 });
    const files = [
      ["[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>'],
      ["_rels/.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>'],
      ["docProps/core.xml", props(meta)], ["docProps/app.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Microsoft Office Word</Application></Properties>'],
      ["word/_rels/document.xml.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
      ["word/styles.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="21"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="80"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:rPr><w:b/><w:sz w:val="48"/><w:color w:val="0B1220"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:pageBreakBefore/><w:spacing w:before="120" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/><w:color w:val="0B1220"/></w:rPr></w:style></w:styles>'],
      ["word/document.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + body + '<w:sectPr><w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/><w:pgMar w:top="1000" w:right="1000" w:bottom="1000" w:left="1000" w:header="500" w:footer="500" w:gutter="0"/></w:sectPr></w:body></w:document>']
    ];
    return zip(files);
  }
  function save(blob, name, type) { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([blob], { type })); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 800); }
  window.POEF_EXPORT = {
    excel: (base, meta) => save(xlsx(base, meta), base + ".xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
    word: (base, meta) => save(docx(base, meta), base + ".docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
    _xlsx: xlsx, _docx: docx, _read: readReport
  };
})();
