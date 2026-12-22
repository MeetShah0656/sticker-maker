/* Spreadsheet reader with no dependencies.
   Reads .xlsx / .xlsm / .xltx (Office Open XML), .ods (OpenDocument), .csv / .tsv / .txt,
   and tab-separated text pasted from Excel or Google Sheets.
   Every format comes back as: [{ name: 'Sheet1', rows: [[cell, cell, ...], ...] }]
   where a cell is a string or a number. */
window.Sheets = (() => {
  'use strict';

  // ------------------------------------------------------------------ zip
  const u16 = (b, o) => b[o] | (b[o + 1] << 8);
  const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

  async function inflateRaw(data) {
    if (typeof DecompressionStream === 'undefined') throw new Error('This browser cannot open Excel files. Save the sheet as CSV, or update your browser.');
    const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  function unzip(buffer) {
    const b = new Uint8Array(buffer);
    let eocd = -1;
    for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) {
      if (u32(b, i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('not-zip');
    const count = u16(b, eocd + 10);
    let p = u32(b, eocd + 16);
    const files = new Map();
    const dec = new TextDecoder();
    for (let k = 0; k < count && u32(b, p) === 0x02014b50; k++) {
      const method = u16(b, p + 10), csize = u32(b, p + 20);
      const nl = u16(b, p + 28), xl = u16(b, p + 30), cl = u16(b, p + 32), lo = u32(b, p + 42);
      files.set(dec.decode(b.subarray(p + 46, p + 46 + nl)), { method, csize, lo });
      p += 46 + nl + xl + cl;
    }
    return {
      has: (name) => files.has(name),
      async read(name) {
        const f = files.get(name);
        if (!f) return null;
        const start = f.lo + 30 + u16(b, f.lo + 26) + u16(b, f.lo + 28);
        const raw = b.subarray(start, start + f.csize);
        let out;
        if (f.method === 0) out = raw;
        else if (f.method === 8) out = await inflateRaw(raw);
        else throw new Error('This file uses an unsupported compression method.');
        return new TextDecoder().decode(out);
      },
    };
  }

  // ------------------------------------------------------------------ xml helpers
  const parseXML = (s) => new DOMParser().parseFromString(s, 'application/xml');
  const tags = (node, name) => [...node.getElementsByTagNameNS('*', name)];
  const cleanNum = (v) => { const n = +v; return Number.isFinite(n) ? +n.toPrecision(12) : v; };

  function densify(rows) {
    const out = [];
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] || [];
      const row = [];
      for (let j = 0; j < r.length; j++) row.push(r[j] === undefined || r[j] === null ? '' : r[j]);
      while (row.length && String(row[row.length - 1]).trim() === '') row.pop();
      out.push(row);
    }
    while (out.length && !out[out.length - 1].length) out.pop();
    return out;
  }

  // ------------------------------------------------------------------ xlsx
  function colIndex(ref) {
    let n = 0;
    for (const ch of ref) {
      const c = ch.charCodeAt(0);
      if (c < 65 || c > 90) break;
      n = n * 26 + (c - 64);
    }
    return n - 1;
  }

  async function parseXLSX(zip) {
    const wbText = await zip.read('xl/workbook.xml');
    if (!wbText) throw new Error('This does not look like an Excel workbook.');
    const wb = parseXML(wbText);
    const rels = {};
    const relsText = await zip.read('xl/_rels/workbook.xml.rels');
    if (relsText) tags(parseXML(relsText), 'Relationship').forEach((r) => { rels[r.getAttribute('Id')] = r.getAttribute('Target'); });

    const ssText = await zip.read('xl/sharedStrings.xml');
    const shared = ssText
      ? tags(parseXML(ssText), 'si').map((si) => tags(si, 't').filter((t) => t.parentNode.localName !== 'rPh').map((t) => t.textContent).join(''))
      : [];

    const sheets = [];
    for (const s of tags(wb, 'sheet')) {
      const rid = s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') || s.getAttribute('r:id');
      let target = rels[rid];
      if (!target) continue;
      target = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
      const text = await zip.read(target);
      if (!text) continue;
      sheets.push({ name: s.getAttribute('name') || `Sheet ${sheets.length + 1}`, rows: xlsxRows(parseXML(text), shared) });
    }
    return sheets;
  }

  function xlsxRows(doc, shared) {
    const rows = [];
    tags(doc, 'row').forEach((row, idx) => {
      const r = (+row.getAttribute('r') || idx + 1) - 1;
      const arr = (rows[r] = rows[r] || []);
      let ci = 0;
      for (const c of tags(row, 'c')) {
        const ref = c.getAttribute('r');
        if (ref) ci = colIndex(ref);
        const t = c.getAttribute('t');
        const v = tags(c, 'v')[0];
        let val = '';
        if (t === 's') val = v ? shared[+v.textContent] ?? '' : '';
        else if (t === 'inlineStr') val = tags(c, 't').map((x) => x.textContent).join('');
        else if (t === 'b') val = v ? (v.textContent === '1' ? 'TRUE' : 'FALSE') : '';
        else if (v) {
          val = v.textContent;
          if (t !== 'str' && t !== 'e' && val !== '') val = cleanNum(val);
        }
        arr[ci] = val;
        ci++;
      }
    });
    return densify(rows);
  }

  // ------------------------------------------------------------------ ods
  async function parseODS(zip) {
    const text = await zip.read('content.xml');
    if (!text) throw new Error('This does not look like an OpenDocument spreadsheet.');
    const doc = parseXML(text);
    const sheets = [];
    for (const tb of tags(doc, 'table')) {
      const rows = [];
      for (const tr of tags(tb, 'table-row')) {
        const row = [];
        for (const cell of [...tr.children].filter((n) => n.localName === 'table-cell' || n.localName === 'covered-table-cell')) {
          const rep = Math.min(+cell.getAttribute('table:number-columns-repeated') || 1, 200);
          const type = cell.getAttribute('office:value-type');
          let val;
          if (type === 'float' || type === 'currency' || type === 'percentage') val = cleanNum(cell.getAttribute('office:value'));
          else val = tags(cell, 'p').map((p) => p.textContent).join('\n');
          for (let i = 0; i < rep && row.length < 200; i++) row.push(val ?? '');
        }
        const empty = !row.some((v) => String(v).trim() !== '');
        const rep = +tr.getAttribute('table:number-rows-repeated') || 1;
        for (let i = 0; i < (empty ? Math.min(rep, 1) : Math.min(rep, 5000)); i++) rows.push(row.slice());
      }
      sheets.push({ name: tb.getAttribute('table:name') || `Sheet ${sheets.length + 1}`, rows: densify(rows) });
    }
    return sheets;
  }

  // ------------------------------------------------------------------ csv / tsv / pasted text
  function parseDelimited(text, name = 'Sheet 1') {
    text = text.replace(/^\uFEFF/, '');
    const first = text.split(/\r?\n/).find((l) => l.trim()) || '';
    const delim = ['\t', ',', ';', '|']
      .map((c) => [c, first.split(c).length])
      .sort((a, b) => b[1] - a[1])[0][0];
    const rows = [];
    let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"') {
          if (text[i + 1] === '"') { cell += '"'; i++; } else q = false;
        } else cell += ch;
      } else if (ch === '"' && cell === '') q = true;
      else if (ch === delim) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cell); rows.push(row); row = []; cell = '';
      } else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return [{ name, rows: densify(rows.map((r) => r.map((c) => c.trim()))) }];
  }

  // ------------------------------------------------------------------ entry point
  async function parseFile(file) {
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (ext === 'xls') {
      throw new Error('Old .xls files can’t be read. Open the file in Excel or Google Sheets and save it as .xlsx or .csv, then import that.');
    }
    if (['csv', 'tsv', 'txt'].includes(ext)) return parseDelimited(await file.text(), file.name.replace(/\.[^.]+$/, ''));
    const buf = await file.arrayBuffer();
    let zip;
    try { zip = unzip(buf); } catch {
      // not a zip: maybe a CSV with an unusual extension
      return parseDelimited(new TextDecoder().decode(buf), file.name.replace(/\.[^.]+$/, ''));
    }
    if (zip.has('xl/workbook.xml')) return parseXLSX(zip);
    if (zip.has('content.xml')) return parseODS(zip);
    throw new Error('This file type isn’t supported. Use .xlsx, .csv or .ods.');
  }

  return { parseFile, parseText: (t) => parseDelimited(t, 'Pasted cells') };
})();
