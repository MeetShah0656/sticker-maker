/* Yash Marble Sticker Maker — rounded-rectangle product stickers packed on A4.
   No dependencies. All geometry is in millimetres. */
(() => {
  'use strict';

  const FONT = "'Segoe UI', 'Helvetica Neue', Arial, sans-serif";
  const CAP = 0.7;              // cap height as a fraction of font size (optical vertical centring)
  const A4 = { w: 210, h: 297 };
  const DB_NAME = 'yash-sticker-maker', DB_STORE = 'kv';
  const LEGACY_KEY = 'yash-sticker-maker-v1';
  const SCREEN_PAGES = 12;      // pages drawn on screen; print / PDF use all of them
  const MAX_PAGES = 500;
  const DETAIL_FIELDS = [['code', 'Code'], ['size', 'Size'], ['surface', 'Surface'], ['color', 'Color']];
  const TEXT_KEYS = ['name', 'mrp', 'code', 'size', 'surface', 'color'];
  // Yash Marble & Sanitary logo: fixed, top-left on every sticker (from logo.js)
  const COMPANY = window.COMPANY_LOGO || null;

  const uid = () => Math.random().toString(36).slice(2, 10);
  const newProduct = (o = {}) => ({
    id: uid(), name: '', mrp: '', breakdown: [], code: '', size: '', surface: '', color: '',
    brandName: '', logoId: null, logoManual: false, copies: null, ...o,
  });

  function defaults() {
    const p = newProduct({ name: 'Statuario Marble', mrp: '1250', breakdown: ['1000', '250'], code: 'SM-6012', size: '600 x 1200 mm', surface: 'High Gloss', color: 'White' });
    return {
      fields: {
        name: { on: true }, brand: { on: true }, mrp: { on: true }, breakdown: { on: true },
        code: { on: true }, size: { on: true }, surface: { on: true }, color: { on: false },
      },
      products: [p],
      current: p.id,
      logos: [],
      currency: '₹',
      mrpUnit: '',
      taxNote: true,
      sticker: { w: 70, h: 40, r: 3, gap: 2, margin: 5 },
      defaultCopies: 1,
      version: 2,
      border: true,
      cutLines: false,
      allowRotate: true,
    };
  }

  // ---------------------------------------------------------------- utils
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const num = (v, d) => { const n = parseFloat(v); return Number.isFinite(n) ? n : d; };
  const r2 = (n) => Math.round(n * 1000) / 1000;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const announce = (msg) => { const el = $('#sr-status'); el.textContent = ''; setTimeout(() => { el.textContent = msg; }, 30); };
  /** Number from a messy cell: "₹ 1,250.50" → 1250.5 */
  const parseNum = (v) => {
    if (typeof v === 'number') return v;
    const s = String(v ?? '').replace(/[^\d.\-]/g, '');
    const n = parseFloat(s);
    return Number.isFinite(n) ? n : NaN;
  };
  const numStr = (v) => { const n = parseNum(v); return Number.isFinite(n) ? String(+n.toFixed(2)) : ''; };

  // ---------------------------------------------------------------- storage (IndexedDB, falls back to localStorage)
  const idb = {
    db: null,
    open() {
      if (this.db) return Promise.resolve(this.db);
      return new Promise((res, rej) => {
        if (!window.indexedDB) return rej(new Error('no idb'));
        const rq = indexedDB.open(DB_NAME, 1);
        rq.onupgradeneeded = () => rq.result.createObjectStore(DB_STORE);
        rq.onsuccess = () => { this.db = rq.result; res(this.db); };
        rq.onerror = () => rej(rq.error);
      });
    },
    async get(key) {
      const db = await this.open();
      return new Promise((res, rej) => { const rq = db.transaction(DB_STORE).objectStore(DB_STORE).get(key); rq.onsuccess = () => res(rq.result); rq.onerror = () => rej(rq.error); });
    },
    async set(key, val) {
      const db = await this.open();
      return new Promise((res, rej) => { const tx = db.transaction(DB_STORE, 'readwrite'); tx.objectStore(DB_STORE).put(val, key); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    },
  };

  function normalize(saved) {
    const d = defaults();
    if (!saved) return d;
    const s = Object.assign(d, saved);
    s.fields = Object.assign(defaults().fields, saved.fields || {});
    for (const k of Object.keys(s.fields)) s.fields[k] = { on: !!(s.fields[k] && s.fields[k].on) };
    s.sticker = Object.assign(defaults().sticker, saved.sticker || {});
    s.products = (saved.products && saved.products.length ? saved.products : d.products).map((p) => newProduct(p));
    s.logos = (saved.logos || []).filter((l) => l && l.src);
    if (!s.products.some((p) => p.id === s.current)) s.current = s.products[0].id;
    // v1 printed a full page per product by default; now every product has its own quantity (default 1)
    if (saved.version !== 2) { if (saved.qtyMode !== 'count') s.defaultCopies = 1; s.version = 2; }
    s.qtyMode = undefined;
    return s;
  }

  /** Earlier versions kept one sticker in localStorage: turn it into one product. */
  function fromLegacy() {
    try {
      const old = JSON.parse(localStorage.getItem(LEGACY_KEY));
      if (!old || !old.fields) return null;
      const F = old.fields, s = defaults();
      for (const k of Object.keys(s.fields)) if (F[k]) s.fields[k].on = !!F[k].on;
      const p = s.products[0];
      for (const k of TEXT_KEYS) if (F[k] && F[k].value != null) p[k] = String(F[k].value);
      if (F.breakdown && Array.isArray(F.breakdown.values)) p.breakdown = F.breakdown.values.map(String);
      if (F.brand && F.brand.value) {
        const logo = { id: uid(), name: 'Brand', src: F.brand.value, aspect: F.brand.aspect || 1, palette: F.brand.palette || [] };
        s.logos.push(logo); p.logoId = logo.id; p.logoManual = true;
      }
      ['currency', 'mrpUnit', 'taxNote', 'border', 'cutLines', 'allowRotate'].forEach((k) => { if (k in old) s[k] = old[k]; });
      if (old.sticker) Object.assign(s.sticker, old.sticker);
      if (old.qtyMode === 'count' && old.copies) s.defaultCopies = old.copies;
      return s;
    } catch { return null; }
  }

  let state = defaults();
  let saveTimer = 0;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      try { await idb.set('state', state); }
      catch { try { localStorage.setItem(LEGACY_KEY + '-fallback', JSON.stringify(state)); } catch {} }
    }, 300);
  }
  async function loadState() {
    try {
      const saved = await idb.get('state');
      if (saved) return normalize(saved);
    } catch {
      try { const fb = JSON.parse(localStorage.getItem(LEGACY_KEY + '-fallback')); if (fb) return normalize(fb); } catch {}
    }
    return normalize(fromLegacy());
  }

  const cur = () => state.products.find((p) => p.id === state.current) || state.products[0];
  // built-in brand logos (brands.js) are always available; uploaded ones live in state.logos
  const BUILTIN = (window.BUILTIN_LOGOS || []).map((l) => ({ ...l, palette: [] }));
  const allLogos = () => BUILTIN.concat(state.logos);
  const logoById = (id) => allLogos().find((l) => l.id === id) || null;
  /** Stickers to print for a product. 0 skips it. Empty means the default quantity (1 unless changed). */
  const copiesOf = (p) => {
    const n = Math.floor(num(p.copies, state.defaultCopies));
    return Number.isFinite(n) ? clamp(n, 0, 2000) : 1;
  };
  /** Change one product's quantity without rebuilding the list (keeps keyboard focus where it is). */
  function setCopies(p, v, fromEl) {
    p.copies = clamp(v, 0, 2000);
    $$(`#product-list .qty-in[data-id="${p.id}"]`).forEach((el) => { if (el !== fromEl) el.value = p.copies; });
    if (p.id === state.current && document.activeElement !== $('#p-copies')) $('#p-copies').value = p.copies;
    const total = state.products.reduce((a, x) => a + copiesOf(x), 0);
    $('#product-count').textContent = `(${state.products.length} · ${total} sticker${total === 1 ? '' : 's'})`;
    schedule();
  }
  const importDefaultQty = () => { const v = Math.floor(num($('#imp-default-qty').value, 1)); return clamp(Number.isFinite(v) ? v : 1, 0, 2000); };

  // ---------------------------------------------------------------- colour helpers
  const hexToRgb = (h) => { h = h.replace('#', ''); if (h.length === 3) h = h.split('').map((c) => c + c).join(''); const n = parseInt(h, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const rgbToHex = ([r, g, b]) => '#' + [r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
  const mix = (a, b, t) => { const A = hexToRgb(a), B = hexToRgb(b); return rgbToHex(A.map((v, i) => v + (B[i] - v) * t)); };
  const lum = (hex) => { const c = hexToRgb(hex).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const contrast = (a, b) => { const L1 = lum(a), L2 = lum(b); return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05); };
  const bestText = (bg) => (contrast(bg, '#ffffff') >= contrast(bg, '#141414') ? '#ffffff' : '#141414');
  const isNeutral = (hex) => { const [r, g, b] = hexToRgb(hex); return Math.max(r, g, b) - Math.min(r, g, b) < 28; };
  function towardContrast(c, bg, target) {
    const dir = lum(bg) > 0.4 ? '#000000' : '#ffffff';
    for (let t = 0; t <= 1.0001; t += 0.05) { const m = mix(c, dir, t); if (contrast(m, bg) >= target) return m; }
    return dir;
  }

  // ---------------------------------------------------------------- palette extraction (k-means on logo pixels)
  function extractPalette(img) {
    const max = 96;
    const sc = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * sc)), h = Math.max(1, Math.round(img.naturalHeight * sc));
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h).data;
    const px = [];
    for (let i = 0; i < data.length; i += 4) if (data[i + 3] >= 128) px.push([data[i], data[i + 1], data[i + 2]]);
    if (!px.length) return [];
    let seed = 12345; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const d2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
    const K = Math.min(8, px.length);
    const cents = [px[Math.floor(rnd() * px.length)].slice()];
    while (cents.length < K) {
      const dist = px.map((p) => Math.min(...cents.map((c) => d2(p, c))));
      const sum = dist.reduce((a, b) => a + b, 0);
      if (sum === 0) break;
      let r = rnd() * sum, i = 0;
      while ((r -= dist[i]) > 0 && i < px.length - 1) i++;
      cents.push(px[i].slice());
    }
    const assign = new Array(px.length).fill(0);
    for (let it = 0; it < 12; it++) {
      const acc = cents.map(() => [0, 0, 0, 0]);
      px.forEach((p, i) => {
        let bi = 0, bd = Infinity;
        cents.forEach((c, j) => { const d = d2(p, c); if (d < bd) { bd = d; bi = j; } });
        assign[i] = bi; const a = acc[bi]; a[0] += p[0]; a[1] += p[1]; a[2] += p[2]; a[3]++;
      });
      acc.forEach((a, j) => { if (a[3]) cents[j] = [a[0] / a[3], a[1] / a[3], a[2] / a[3]]; });
    }
    const counts = cents.map(() => 0); assign.forEach((j) => counts[j]++);
    const cl = cents.map((c, j) => ({ hex: rgbToHex(c), rgb: c, n: counts[j] })).filter((c) => c.n / px.length >= 0.01);
    cl.sort((a, b) => b.n - a.n);
    const out = [];
    for (const c of cl) { const twin = out.find((o) => d2(o.rgb, c.rgb) < 32 ** 2); if (twin) twin.n += c.n; else out.push(c); }
    return out.map((c) => ({ hex: c.hex, share: c.n / px.length }));
  }


  // ---------------------------------------------------------------- brand ↔ logo matching
  const norm = (s) => String(s ?? '').toLowerCase().replace(/\blogo\b/g, '').replace(/[^a-z0-9]/g, '');
  function similarity(a, b) {
    if (!a || !b) return 0;
    const m = a.length, n = b.length;
    let prev = Array.from({ length: n + 1 }, (_, j) => j);
    for (let i = 1; i <= m; i++) {
      const row = [i];
      for (let j = 1; j <= n; j++) row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = row;
    }
    return 1 - prev[n] / Math.max(m, n);
  }
  /** Best logo for a brand name, or null. Exact > one contains the other > close spelling. */
  function matchLogo(brandName, logos = allLogos()) {
    const b = norm(brandName);
    if (!b) return null;
    let best = null, bestScore = 0;
    for (const l of logos) {
      for (const n of [l.name, ...(l.aliases || [])].map(norm)) {
        if (!n) continue;
        let s = 0;
        if (n === b) s = 1;
        else if (Math.min(n.length, b.length) >= 3 && (n.includes(b) || b.includes(n))) s = 0.9;
        else s = similarity(n, b);
        if (s > bestScore) { bestScore = s; best = l; }
      }
    }
    return bestScore >= 0.75 ? best : null;
  }
  /** Re-match every product whose logo wasn't picked by hand. Returns how many have a logo. */
  function autoMatchAll() {
    let matched = 0;
    for (const p of state.products) {
      if (p.logoManual) { if (p.logoId) matched++; continue; }
      const l = matchLogo(p.brandName);
      p.logoId = l ? l.id : null;
      if (l) matched++;
    }
    return matched;
  }
  const logoUses = (id) => state.products.filter((p) => p.logoId === id).length;

  // ---------------------------------------------------------------- text helpers
  const mctx = document.createElement('canvas').getContext('2d');
  const widthCache = new Map();
  function textW(str, size, weight = 400) {
    const key = weight + '|' + str;
    let w = widthCache.get(key);
    if (w === undefined) {
      mctx.font = `${weight} 100px ${FONT}`;
      w = mctx.measureText(str).width / 100;
      if (widthCache.size > 20000) widthCache.clear();
      widthCache.set(key, w);
    }
    return w * size;
  }
  const fitFs = (str, maxW, maxFs, weight) => Math.min(maxFs, maxW / Math.max(textW(str, 1, weight), 1e-6));

  function formatNum(v) {
    const n = parseNum(v);
    if (!Number.isFinite(n)) return String(v ?? '').trim();
    const loc = state.currency === '₹' ? 'en-IN' : 'en-US';
    const whole = Math.abs(n % 1) < 1e-9;
    return n.toLocaleString(loc, { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 });
  }
  const bdValues = (p) => (state.fields.breakdown.on ? (p.breakdown || []).map(parseNum).filter(Number.isFinite) : []);

  // ---------------------------------------------------------------- SVG building blocks
  const XMLNS = 'xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"';
  /** Logos are SVG <symbol>s so each image is stored once and reused by every sticker. */
  const symbol = (id, src, aspect) =>
    `<symbol id="${id}" viewBox="0 0 ${r2(aspect * 100)} 100" preserveAspectRatio="xMidYMid meet"><image href="${src}" xlink:href="${src}" width="${r2(aspect * 100)}" height="100"/></symbol>`;
  function logoSymbols(logoIds) {
    let s = '';
    if (COMPANY) {
      s += symbol('logo-company', COMPANY.src, COMPANY.aspect);
      if (COMPANY.srcLight) s += symbol('logo-company-light', COMPANY.srcLight, COMPANY.aspect);
    }
    for (const id of logoIds) { const l = logoById(id); if (l) s += symbol('logo-' + l.id, l.src, l.aspect); }
    return s;
  }

  /*
   * Sticker layout: a vertical stack of one-line "blocks", each given a height in units U.
   * The unit weights set the hierarchy:
   *   logos 1.7  >  name 1.3 = MRP 1.3  >  detail rows 0.9  >  breakdown 0.75
   * U is solved so the stack fills the sticker; each line then shrinks only to fit; a long name may wrap onto a second line, never a third.
   */
  const UNITS = { logos: 1.7, name: 1.3, detail: 0.9, mrp: 1.3, bd: 0.75 };
  const GAP = 0.2, BAND_PAD = 0.4, DIVIDER_GAP = 0.35;

  const NAME2_U = 2.2; // height of a two-line name block, in units
  /** Best place to break a name into two lines: the split that lets both lines print biggest. */
  function splitTwoLines(str, maxW, maxFs) {
    const words = str.split(' ');
    let best = { fs: 0, lines: [str], diff: Infinity };
    for (let i = 1; i < words.length; i++) {
      const a = words.slice(0, i).join(' '), b = words.slice(i).join(' ');
      const fs = Math.min(fitFs(a, maxW, maxFs, 700), fitFs(b, maxW, maxFs, 700));
      const diff = Math.abs(textW(a, 1, 700) - textW(b, 1, 700));
      if (fs > best.fs + 1e-6 || (Math.abs(fs - best.fs) <= 1e-6 && diff < best.diff)) best = { fs, lines: [a, b], diff };
    }
    return best;
  }
  function hasText(p, k) { return state.fields[k].on && String(p[k] ?? '').trim() !== ''; }

  /** Inner markup of one sticker for product p, in local coords 0..w × 0..h. */
  function stickerSVG(p, uidStr) {
    const { w, h } = state.sticker;
    const r = clamp(state.sticker.r, 0, Math.min(w, h) / 2);
    const t = themeFor(p);
    const pad = Math.max(Math.min(w, h) * 0.075, r * 0.45);
    const innerW = w - 2 * pad;
    const brandLogo = state.fields.brand.on ? logoById(p.logoId) : null;
    const hasShop = !!COMPANY, hasBrand = !!brandLogo;
    const hasName = hasText(p, 'name'), hasMrp = hasText(p, 'mrp');
    const bd = bdValues(p);
    const details = DETAIL_FIELDS.filter(([k]) => hasText(p, k)).map(([k, label]) => [label, String(p[k]).trim()]);
    const hasLogos = hasShop || hasBrand;
    const bandLines = [];
    if (hasMrp) bandLines.push('mrp');
    if (bd.length) bandLines.push('bd');
    const hasBand = bandLines.length > 0;

    const o = [];
    const txt = (x, y, fs, content, attrs = '') =>
      `<text x="${r2(x)}" y="${r2(y)}" font-size="${r2(fs)}" font-family="${esc(FONT)}" ${attrs}>${content}</text>`;
    const baseline = (top, boxH, fs) => top + boxH / 2 + (fs * CAP) / 2;

    o.push(`<clipPath id="clip-${uidStr}"><rect width="${w}" height="${h}" rx="${r}" ry="${r}"/></clipPath>`);
    o.push(`<rect width="${w}" height="${h}" rx="${r}" ry="${r}" fill="${t.bg}"/>`);

    const bandU = bandLines.reduce((a, k) => a + UNITS[k], 0) + GAP * Math.max(0, bandLines.length - 1);
    function plan(cols, nameLines = 1) {
      const blocks = [];
      if (hasLogos) blocks.push({ kind: 'logos' });
      if (hasName) blocks.push({ kind: 'name' });
      const rows = Math.ceil(details.length / cols);
      for (let i = 0; i < rows; i++) blocks.push({ kind: 'detail', row: i });
      blocks.forEach((b) => { b.u = b.kind === 'name' && nameLines === 2 ? NAME2_U : UNITS[b.kind]; b.after = GAP; });
      const hdr = blocks.filter((b) => b.kind !== 'detail');
      if (hdr.length && details.length) hdr[hdr.length - 1].after = GAP + DIVIDER_GAP;
      const topU = blocks.reduce((a, b, i) => a + b.u + (i < blocks.length - 1 ? b.after : 0), 0);
      const bandTotalU = hasBand ? bandU + 2 * BAND_PAD : 0;
      const fixed = blocks.length ? pad + (hasBand ? pad * 0.6 : pad) : 0;
      const U = (h - fixed) / Math.max(topU + bandTotalU, 1e-6);
      const colGap = pad * 1.2;
      const colW = (innerW - (cols - 1) * colGap) / cols;
      let dFs = UNITS.detail * U * 0.78;
      details.forEach(([l, v]) => { dFs = Math.min(dFs, colW / (textW(`${l}: `, 1, 400) + textW(v, 1, 600))); });
      return { blocks, U, cols, colW, colGap, dFs, bandTotalU };
    }
    const pickPlan = (nameLines) => {
      let P = plan(1, nameLines);
      if (details.length >= 2) { const P2 = plan(2, nameLines); if (P2.dFs > P.dFs * 1.2) P = P2; }
      return P;
    };

    // A long name may wrap onto a second line (never a third) when that lets it print clearly bigger.
    const name = hasName ? String(p.name).trim().replace(/\s+/g, ' ') : '';
    let P = pickPlan(1);
    let nameLines = [name];
    let nameFs = hasName ? fitFs(name, innerW, UNITS.name * P.U * 0.8, 700) : Infinity;
    if (hasName && name.includes(' ')) {
      const P2 = pickPlan(2);
      const maxFs2 = NAME2_U * P2.U * 0.4;
      const split = splitTwoLines(name, innerW, maxFs2);
      if (split.fs > nameFs * 1.15) { P = P2; nameLines = split.lines; nameFs = split.fs; }
    }
    const U = P.U;
    const dFs = Math.min(P.dFs, nameFs * 0.85);

    let y = P.blocks.length ? pad : 0;
    let dividerY = null;
    for (const b of P.blocks) {
      const boxH = b.u * U;
      if (b.kind === 'logos') {
        const both = hasShop && hasBrand;
        const maxW = both ? innerW * 0.46 : innerW * 0.6;
        const place = (ref, aspect, alignRight) => {
          let lw = Math.min(boxH * aspect, maxW), lh = lw / aspect;
          if (lh > boxH) { lh = boxH; lw = lh * aspect; }
          const lx = alignRight ? w - pad - lw : pad;
          o.push(`<use href="#${ref}" xlink:href="#${ref}" x="${r2(lx)}" y="${r2(y + (boxH - lh) / 2)}" width="${r2(lw)}" height="${r2(lh)}"/>`);
        };
        // the Yash logo's black lettering vanishes on dark backgrounds: use the white-lettered version
        const darkBg = contrast(t.bg, '#000000') < 4.5;
        if (hasShop) place(darkBg && COMPANY.srcLight ? 'logo-company-light' : 'logo-company', COMPANY.aspect, false);
        if (hasBrand) place('logo-' + brandLogo.id, brandLogo.aspect || 1, true);
      } else if (b.kind === 'name') {
        if (nameLines.length === 1) {
          o.push(txt(pad, baseline(y, boxH, nameFs), nameFs, esc(name), `fill="${t.text}" font-weight="700"`));
        } else {
          const lead = nameFs * 1.18;
          const y1 = baseline(y, boxH, nameFs) - lead / 2;
          nameLines.forEach((line, i) => o.push(txt(pad, y1 + i * lead, nameFs, esc(line), `fill="${t.text}" font-weight="700"`)));
        }
      } else {
        for (let c = 0; c < P.cols; c++) {
          const d = details[b.row * P.cols + c];
          if (!d) continue;
          const x = pad + c * (P.colW + P.colGap);
          o.push(txt(x, baseline(y, boxH, dFs), dFs,
            `<tspan fill-opacity="0.65">${esc(d[0])}: </tspan><tspan font-weight="600">${esc(d[1])}</tspan>`, `fill="${t.text}"`));
        }
      }
      if (b.after > GAP) dividerY = y + boxH + (b.after * U) / 2;
      y += boxH + b.after * U;
    }
    if (dividerY !== null) {
      o.push(`<line x1="${r2(pad)}" x2="${r2(w - pad)}" y1="${r2(dividerY)}" y2="${r2(dividerY)}" stroke="${t.accent}" stroke-opacity="0.55" stroke-width="${r2(clamp(Math.min(w, h) * 0.006, 0.15, 0.5))}" stroke-linecap="round"/>`);
    }

    if (hasBand) {
      const bandH = P.blocks.length ? P.bandTotalU * U : h;
      const bandTop = h - bandH;
      const ink = bestText(t.accent);
      o.push(`<g clip-path="url(#clip-${uidStr})"><rect x="0" y="${r2(bandTop)}" width="${w}" height="${r2(bandH)}" fill="${t.accent}"/></g>`);
      let by = bandTop + (bandH - bandU * U) / 2;
      let mrpFs = Infinity;
      for (const k of bandLines) {
        const boxH = UNITS[k] * U;
        if (k === 'mrp') {
          const main = `MRP ${state.currency}${state.currency ? ' ' : ''}${formatNum(p.mrp)}${state.mrpUnit ? ' ' + state.mrpUnit : ''}`;
          const note = state.taxNote ? 'Incl. of all taxes' : '';
          const k2 = 0.5;
          const unitW = textW(main, 1, 800) + (note ? textW(note, k2, 400) + 1.2 : 0);
          mrpFs = Math.min(boxH * 0.8, innerW / unitW);
          const yb = baseline(by, boxH, mrpFs);
          o.push(txt(pad, yb, mrpFs, esc(main), `fill="${ink}" font-weight="800"`));
          if (note) o.push(txt(w - pad, yb, mrpFs * k2, esc(note), `fill="${ink}" fill-opacity="0.8" text-anchor="end"`));
        } else {
          const str = bd.map(formatNum).join(' + ');
          const fs = Math.min(fitFs(str, innerW, boxH * 0.8, 400), mrpFs * 0.62);
          o.push(txt(pad, baseline(by, boxH, fs), fs, esc(str), `fill="${ink}" fill-opacity="0.55"`));
        }
        by += boxH + GAP * U;
      }
    }

    if (state.border) {
      const sw = clamp(Math.min(w, h) * 0.012, 0.25, 0.8);
      o.push(`<rect x="${sw / 2}" y="${sw / 2}" width="${r2(w - sw)}" height="${r2(h - sw)}" rx="${r2(Math.max(0, r - sw / 2))}" fill="none" stroke="${t.accent}" stroke-width="${r2(sw)}"/>`);
    }
    return o.join('');
  }

  // cache sticker markup: re-measuring hundreds of products on every keystroke is wasteful
  const stickerCache = new Map();
  function globalsKey() {
    return JSON.stringify([state.fields, state.sticker, state.currency, state.mrpUnit, state.taxNote, state.border,
      allLogos().map((l) => [l.id, l.aspect, accentFromLogo(l)])]);
  }
  function productDef(p, gk) {
    const key = gk + JSON.stringify(p);
    let m = stickerCache.get(key);
    if (!m) {
      m = `<g id="stk-${p.id}">${stickerSVG(p, p.id)}</g>`;
      if (stickerCache.size > 3000) stickerCache.clear();
      stickerCache.set(key, m);
    }
    return m;
  }

  // ---------------------------------------------------------------- A4 packing (grid + mixed-orientation guillotine splits)
  function computeLayout() {
    const { w, h, gap: g, margin: m } = state.sticker;
    const W = A4.w - 2 * m, H = A4.h - 2 * m;
    const EPS = 1e-6;
    const fit = (AW, AH, a, b) => (a > AW + EPS || b > AH + EPS || AW <= 0 || AH <= 0)
      ? { c: 0, r: 0 }
      : { c: Math.floor((AW + g + EPS) / (a + g)), r: Math.floor((AH + g + EPS) / (b + g)) };
    const grid = (x0, y0, AW, AH, a, b, rot, maxRows = Infinity, maxCols = Infinity) => {
      const f = fit(AW, AH, a, b), out = [];
      const R = Math.min(f.r, maxRows), C = Math.min(f.c, maxCols);
      for (let j = 0; j < R; j++) for (let i = 0; i < C; i++) out.push({ x: x0 + i * (a + g), y: y0 + j * (b + g), fw: a, fh: b, rot });
      return out;
    };
    const orients = [[w, h, false]];
    if (state.allowRotate && Math.abs(w - h) > EPS) orients.push([h, w, true]);
    let best = null;
    const consider = (list) => {
      const n = list.length, rot = list.filter((p) => p.rot).length;
      const mixed = rot > 0 && rot < n;
      if (!best || n > best.n || (n === best.n && (mixed < best.mixed || (mixed === best.mixed && rot < best.rot)))) best = { list, n, rot, mixed };
    };
    for (const [a, b, rA] of orients) {
      const other = orients.find((o) => o[2] !== rA);
      const full = fit(W, H, a, b);
      consider(grid(0, 0, W, H, a, b, rA));
      if (!other) continue;
      const [c, d, rB] = other;
      for (let k = 1; k < full.r; k++) { const used = k * (b + g); consider([...grid(0, 0, W, H, a, b, rA, k), ...grid(0, used, W, H - used, c, d, rB)]); }
      for (let k = 1; k < full.c; k++) { const used = k * (a + g); consider([...grid(0, 0, W, H, a, b, rA, Infinity, k), ...grid(used, 0, W - used, H, c, d, rB)]); }
    }
    const list = best ? best.list : [];
    if (list.length) {
      const maxX = Math.max(...list.map((p) => p.x + p.fw)), maxY = Math.max(...list.map((p) => p.y + p.fh));
      const dx = m + (W - maxX) / 2, dy = m + (H - maxY) / 2;
      list.forEach((p) => { p.x += dx; p.y += dy; });
    }
    return { list, n: list.length, rot: best ? best.rot : 0, W, H };
  }

  /** Which product goes in which slot on which page. */
  function buildPages(lay) {
    const per = lay.n;
    if (!per) return [];
    const pages = [];
    // every product's stickers, one after another, packed onto shared pages
    const seq = [];
    for (const p of state.products) for (let i = 0; i < copiesOf(p); i++) seq.push(p.id);
    for (let i = 0; i < seq.length && pages.length < MAX_PAGES; i += per) {
      pages.push(seq.slice(i, i + per).map((pid, j) => ({ ...lay.list[j], pid })));
    }
    return pages.slice(0, MAX_PAGES);
  }

  function pageBody(items, forScreen) {
    const { w, h, margin: m } = state.sticker;
    const r = clamp(state.sticker.r, 0, Math.min(w, h) / 2);
    const uses = items.map((it) => {
      const tr = it.rot ? `translate(${r2(it.x + h)} ${r2(it.y)}) rotate(90)` : `translate(${r2(it.x)} ${r2(it.y)})`;
      return `<use href="#stk-${it.pid}" xlink:href="#stk-${it.pid}" data-pid="${it.pid}" transform="${tr}"/>`;
    }).join('');
    const cuts = state.cutLines ? items.map((it) => {
      const ow = it.rot ? h : w, oh = it.rot ? w : h;
      return `<rect x="${r2(it.x)}" y="${r2(it.y)}" width="${ow}" height="${oh}" rx="${r}" fill="none" stroke="#9aa0a6" stroke-width="0.15" stroke-dasharray="1 0.8" pointer-events="none"/>`;
    }).join('') : '';
    const guide = forScreen
      ? `<rect class="screen-only" x="${m}" y="${m}" width="${A4.w - 2 * m}" height="${A4.h - 2 * m}" fill="none" stroke="#e6c3c5" stroke-width="0.3" stroke-dasharray="2 1.5"/>`
      : '';
    return `<rect width="210" height="297" fill="#ffffff"/>${guide}${uses}${cuts}`;
  }

  /** Self-contained SVG of one A4 page (for downloads). */
  function standalonePage(items) {
    const gk = globalsKey();
    const pids = [...new Set(items.map((i) => i.pid))];
    const prods = pids.map((id) => state.products.find((p) => p.id === id)).filter(Boolean);
    const defs = logoSymbols([...new Set(prods.map((p) => p.logoId).filter(Boolean))]) + prods.map((p) => productDef(p, gk)).join('');
    return `<svg ${XMLNS} width="210mm" height="297mm" viewBox="0 0 210 297"><defs>${defs}</defs>${pageBody(items, false)}</svg>`;
  }
  /** Self-contained SVG of one sticker at a given pixel size (for the single-sticker PDF). */
  function standaloneSticker(p, pxW, pxH) {
    const { w, h } = state.sticker;
    const defs = logoSymbols(p.logoId ? [p.logoId] : []) + productDef(p, globalsKey());
    return `<svg ${XMLNS} width="${pxW}" height="${pxH}" viewBox="0 0 ${w} ${h}"><defs>${defs}</defs><use href="#stk-${p.id}" xlink:href="#stk-${p.id}"/></svg>`;
  }

  // ---------------------------------------------------------------- render
  let lastPages = [];
  let showAllPages = false;
  function render() {
    const { w, h } = state.sticker;
    const gk = globalsKey();

    // shared defs: logos once, one sticker per product
    $('#defs').innerHTML = logoSymbols(allLogos().map((l) => l.id)) + state.products.map((p) => productDef(p, gk)).join('');

    const p = cur();
    const px = 4, scale = Math.min(1, 520 / (w * px), 260 / (h * px));
    $('#single').innerHTML = `<svg ${XMLNS} width="${r2(w * px * scale)}" height="${r2(h * px * scale)}" viewBox="0 0 ${w} ${h}"><use href="#stk-${p.id}" xlink:href="#stk-${p.id}"/></svg>`;
    $('#single').setAttribute('aria-label', `Preview of the sticker for ${p.name || 'this product'}`);

    const lay = computeLayout();
    const pages = buildPages(lay);
    lastPages = pages;
    renderPages();

    const per = lay.n;
    const used = per * w * h;
    const util = (used / (A4.w * A4.h)) * 100;
    const total = pages.reduce((a, pg) => a + pg.length, 0);
    $('#stats').innerHTML = [
      stat('Stickers / page', per, lay.rot ? `${per - lay.rot} upright + ${lay.rot} rotated` : 'all upright'),
      `<div class="stat"><div class="k">Sheet used</div><div class="v">${util.toFixed(1)}%</div><div class="meter"><i style="width:${clamp(util, 0, 100)}%"></i></div></div>`,
      stat('Wastage', `${(100 - util).toFixed(1)}%`, `${((A4.w * A4.h - used) / 100).toFixed(0)} cm² unused`),
      stat('Pages', pages.length, `${total} sticker${total === 1 ? '' : 's'} · ${state.products.length} product${state.products.length === 1 ? '' : 's'}`, pages.length >= MAX_PAGES),
    ].join('');

    renderBreakdownSum();
    save();
  }
  const stat = (k, v, s, warn) => `<div class="stat${warn ? ' warn' : ''}"><div class="k">${k}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;

  function renderPages() {
    const { w, h } = state.sticker;
    const pagesEl = $('#pages');
    const pages = lastPages;
    if (!pages.length) {
      const lay = computeLayout();
      pagesEl.innerHTML = lay.n
        ? `<div class="empty">Every product's quantity is 0. Set a quantity in the product list to print stickers.</div>`
        : `<div class="empty">The sticker (${w} × ${h} mm) doesn't fit inside the printable area (${r2(lay.W)} × ${r2(lay.H)} mm). Make it smaller or reduce the page margin.</div>`;
      $('#pages-note').textContent = '';
      return;
    }
    const shown = showAllPages ? pages : pages.slice(0, SCREEN_PAGES);
    pagesEl.innerHTML = shown.map((pl, i) => {
      const names = [...new Set(pl.map((it) => (state.products.find((p) => p.id === it.pid) || {}).name || 'Untitled'))];
      return `<div class="sheet"><div class="cap"><span>A4 · page ${i + 1} of ${pages.length}</span><span>${pl.length} sticker${pl.length === 1 ? '' : 's'}</span></div>` +
        `<svg ${XMLNS} width="210mm" height="297mm" viewBox="0 0 210 297" role="img" aria-label="Page ${i + 1}: ${esc(names.slice(0, 5).join(', '))}${names.length > 5 ? ' and more' : ''}">${pageBody(pl, true)}</svg></div>`;
    }).join('');
    $('#pages-note').textContent = shown.length < pages.length
      ? `Showing the first ${shown.length} of ${pages.length} pages. Print and A4 PDF include all pages.` : '';
  }

  let raf = 0;
  const schedule = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(render); };

  // ---------------------------------------------------------------- products list
  let searchTerm = '';
  function renderProductList() {
    const list = $('#product-list');
    const n = state.products.length;
    const total = state.products.reduce((a, p) => a + copiesOf(p), 0);
    $('#product-count').textContent = `(${n} · ${total} sticker${total === 1 ? '' : 's'})`;
    $('#product-search-wrap').classList.toggle('hidden', n < 6);
    const term = norm(searchTerm);
    const items = state.products.filter((p) => !term || norm([p.name, p.code, p.brandName].join(' ')).includes(term));
    if (!items.length) { list.innerHTML = `<li class="empty-li">No products match “${esc(searchTerm)}”.</li>`; return; }
    list.innerHTML = items.map((p) => {
      const l = logoById(p.logoId);
      const sub = [p.code, p.mrp ? `${state.currency}${formatNum(p.mrp)}` : '', p.brandName].filter(Boolean).join(' · ');
      const isCur = p.id === state.current;
      return `<li data-id="${p.id}"${isCur ? ' aria-current="true"' : ''}>
        <button type="button" class="sel" aria-pressed="${isCur}">
          <span class="thumb${l ? '' : ' none'}">${l ? `<img src="${l.src}" alt="">` : 'no logo'}</span>
          <span class="meta"><b>${esc(p.name || 'Untitled product')}</b><small>${esc(sub) || '&nbsp;'}</small></span>
        </button>
        <label class="qty-cell" title="Number of stickers for this product">
          <span class="sr-only">Quantity of ${esc(p.name || 'this product')}</span>
          <input type="number" class="qty-in" min="0" max="2000" step="1" inputmode="numeric" value="${copiesOf(p)}" data-id="${p.id}" />
          <span class="qty-x" aria-hidden="true">pcs</span>
        </label>
        <span class="acts">
          <button type="button" class="icon-btn dup" aria-label="Duplicate ${esc(p.name || 'product')}" title="Duplicate">⧉</button>
          <button type="button" class="icon-btn del" aria-label="Delete ${esc(p.name || 'product')}" title="Delete">×</button>
        </span>
      </li>`;
    }).join('');
  }

  function selectProduct(id, focusForm = false) {
    if (!state.products.some((p) => p.id === id)) return;
    state.current = id;
    syncProductForm(); renderProductList(); schedule();
    const li = $(`#product-list li[data-id="${id}"]`);
    if (li) li.scrollIntoView({ block: 'nearest' });
    if (focusForm) $('#f-name').focus();
  }

  // ---------------------------------------------------------------- logo library + per-product picker
  function renderLogoLib() {
    const lib = $('#logo-lib');
    const logos = allLogos();
    $('#logo-count').textContent = logos.length ? `(${logos.length})` : '';
    lib.innerHTML = logos.map((l) => `
      <li data-id="${l.id}"${l.builtin ? ' class="builtin"' : ''}>
        <span class="thumb"><img src="${l.src}" alt=""></span>
        <label class="sr-only" for="ln-${l.id}">Brand name for this logo</label>
        <input id="ln-${l.id}" type="text" value="${esc(l.name)}" data-id="${l.id}" maxlength="60"${l.builtin ? ' readonly title="Built-in logo"' : ''} />
        <span class="uses">${logoUses(l.id)} used</span>
        ${l.builtin
          ? '<span class="builtin-tag" title="Always available, no upload needed">Built in</span>'
          : `<button type="button" class="icon-btn" data-del="${l.id}" aria-label="Remove ${esc(l.name)} logo" title="Remove">×</button>`}
      </li>`).join('');
    $('#automatch-row').classList.toggle('hidden', !logos.length);
  }

  function renderLogoPicker() {
    const p = cur();
    const pick = $('#logo-pick');
    const on = state.fields.brand.on;
    if (!allLogos().length) {
      pick.innerHTML = `<p class="empty">No brand logos yet. <button type="button" class="link" id="goto-logos"${on ? '' : ' disabled'}>Upload logos</button></p>`;
    } else {
      const opt = (id, label, img) => `
        <label><input type="radio" name="logo-choice" value="${id}" ${p.logoId === (id || null) ? 'checked' : ''} ${on ? '' : 'disabled'} />
          <span class="lp"><span class="im">${img ? `<img src="${img}" alt="">` : '—'}</span><span class="nm">${esc(label)}</span></span></label>`;
      pick.innerHTML = opt('', 'No logo', null) + allLogos().map((l) => opt(l.id, l.name, l.src)).join('');
    }
    const note = $('#brand-match-note');
    const l = logoById(p.logoId);
    if (!p.brandName.trim() || !allLogos().length) { note.textContent = ''; note.className = 'match-note'; }
    else if (p.logoManual) { note.textContent = l ? `Logo chosen by hand: ${l.name}` : 'No logo chosen'; note.className = 'match-note'; }
    else if (l) { note.textContent = `✓ Logo matched automatically: ${l.name}`; note.className = 'match-note ok'; }
    else { note.textContent = `No logo named like “${p.brandName.trim()}”. Rename a logo below or pick one.`; note.className = 'match-note warn'; }
  }

  async function addLogoFiles(files) {
    const imgs = [...files].filter((f) => f.type.startsWith('image/'));
    if (!imgs.length) return;
    let added = 0;
    for (const f of imgs) {
      try {
        const logo = await loadLogo(f);
        state.logos.push(logo);
        added++;
      } catch { /* skip unreadable */ }
    }
    const matched = autoMatchAll();
    renderLogoLib(); renderLogoPicker(); renderProductList(); schedule();
    const msg = `Added ${added} logo${added === 1 ? '' : 's'}. ${matched} of ${state.products.length} products have a logo.`;
    $('#automatch-status').textContent = msg;
    announce(msg);
  }

  function logoNameFromFile(filename) {
    let n = filename.replace(/\.[^.]+$/, '').replace(/[_\-.]+/g, ' ').replace(/\b(logo|brand|final|png|copy)\b/gi, '').replace(/\s+/g, ' ').trim();
    if (!n) n = 'Logo';
    return n.replace(/\b\w/g, (c) => c.toUpperCase());
  }

  function loadLogo(file) {
    return new Promise((res, rej) => {
      const reader = new FileReader();
      reader.onerror = rej;
      reader.onload = () => {
        const img = new Image();
        img.onerror = rej;
        img.onload = () => {
          const maxSide = 600;
          const nw = img.naturalWidth || maxSide, nh = img.naturalHeight || maxSide;
          const sc = Math.min(1, maxSide / Math.max(nw, nh));
          const cv = document.createElement('canvas');
          cv.width = Math.max(1, Math.round(nw * sc)); cv.height = Math.max(1, Math.round(nh * sc));
          cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
          const trimmed = trimTransparent(cv);
          const src = trimmed.toDataURL('image/png');
          const pImg = new Image();
          pImg.onload = () => res({ id: uid(), name: logoNameFromFile(file.name), src, aspect: trimmed.width / trimmed.height, palette: extractPalette(pImg) });
          pImg.onerror = rej;
          pImg.src = src;
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function trimTransparent(cv) {
    const ctx = cv.getContext('2d', { willReadFrequently: true });
    const { width: w, height: h } = cv;
    const d = ctx.getImageData(0, 0, w, h).data;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (d[(y * w + x) * 4 + 3] > 8) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 < 0 || (x0 === 0 && y0 === 0 && x1 === w - 1 && y1 === h - 1)) return cv;
    const out = document.createElement('canvas');
    out.width = x1 - x0 + 1; out.height = y1 - y0 + 1;
    out.getContext('2d').drawImage(cv, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
    return out;
  }

  // ---------------------------------------------------------------- price breakdown UI
  function renderBreakdownList() {
    const vals = cur().breakdown;
    const on = state.fields.breakdown.on;
    $('#bd-list').innerHTML = vals.map((v, i) => `
      <div class="bd-item">
        <span class="plus" aria-hidden="true">${i ? '+' : ''}</span>
        <input type="number" step="any" inputmode="decimal" data-i="${i}" value="${esc(v)}" placeholder="Value ${i + 1}" aria-label="Breakdown value ${i + 1}" ${on ? '' : 'disabled'} />
        <button type="button" class="rm" data-i="${i}" aria-label="Remove value ${i + 1}" title="Remove this value" ${on ? '' : 'disabled'}>×</button>
      </div>`).join('');
  }
  function renderBreakdownSum() {
    const el = $('#bd-sum');
    const p = cur();
    const vals = (p.breakdown || []).map(parseNum).filter(Number.isFinite);
    if (!vals.length) { el.textContent = ''; el.className = 'bd-sum'; return; }
    const sum = Math.round(vals.reduce((a, b) => a + b, 0) * 100) / 100;
    const mrp = parseNum(p.mrp);
    if (Number.isFinite(mrp) && Math.abs(sum - mrp) < 0.005) {
      el.className = 'bd-sum ok'; el.textContent = `Adds up to ${formatNum(sum)} ✓ matches MRP`;
    } else {
      el.className = 'bd-sum off';
      el.innerHTML = `Adds up to ${formatNum(sum)}${Number.isFinite(mrp) ? ` (MRP is ${formatNum(mrp)})` : ''} <button type="button" class="link" id="bd-use">Set MRP to ${formatNum(sum)}</button>`;
      $('#bd-use').disabled = !state.fields.breakdown.on || !state.fields.mrp.on;
    }
  }

  // ---------------------------------------------------------------- sticker colours
  // Fixed: white background, black text. The accent (MRP band, divider, border) comes from the
  // sticker's own brand logo; stickers without a brand logo use the Yash red.
  const STICKER_BG = '#ffffff', STICKER_TEXT = '#111111', DEFAULT_ACCENT = '#c2272d';
  /** The logo's most-used real colour (not white, grey or black), else its darkest colour,
      darkened only if needed to keep 3:1 contrast with the white sticker (WCAG level for large bold text). The MRP text on the band picks black or white, whichever reads better. */
  function accentFromLogo(logo) {
    const pal = (logo && logo.palette) || [];
    const pick = pal.find((c) => !isNeutral(c.hex)) || pal.find((c) => lum(c.hex) < 0.5);
    return pick ? towardContrast(pick.hex, STICKER_BG, 3) : DEFAULT_ACCENT;
  }
  function themeFor(p) {
    const logo = state.fields.brand.on ? logoById(p.logoId) : null;
    return { bg: STICKER_BG, text: STICKER_TEXT, accent: logo ? accentFromLogo(logo) : DEFAULT_ACCENT };
  }

  // ---------------------------------------------------------------- form sync
  function syncProductForm() {
    const p = cur();
    for (const k of TEXT_KEYS) { const el = $(`#f-${k}`); if (document.activeElement !== el) el.value = p[k] ?? ''; }
    const bn = $('#f-brandname'); if (document.activeElement !== bn) bn.value = p.brandName || '';
    $('#p-copies').value = copiesOf(p);
    const per = computeLayout().n;
    $('#fill-page').textContent = `Fill a page (${per})`;
    $('#fill-page').disabled = !per;
    const i = state.products.indexOf(p);
    $('#pager-label').textContent = `${i + 1} of ${state.products.length}`;
    $('#prev-product').disabled = i <= 0;
    $('#next-product').disabled = i >= state.products.length - 1;
    renderBreakdownList(); renderBreakdownSum(); renderLogoPicker();
  }

  function syncForm() {
    for (const k of Object.keys(state.fields)) {
      const row = $(`.field[data-field="${k}"]`);
      const on = !!state.fields[k].on;
      $(`#en-${k}`).checked = on;
      row.classList.toggle('locked', !on);
      $$('input:not(.enable), select, button', row).forEach((el) => { el.disabled = !on; });
    }
    $('#f-currency').value = state.currency;
    $('#f-mrp-unit').value = state.mrpUnit;
    $('#f-tax').checked = state.taxNote;
    const s = state.sticker;
    $('#s-w').value = s.w; $('#s-h').value = s.h; $('#s-r').value = s.r; $('#s-gap').value = s.gap; $('#s-margin').value = s.margin;
    $('#s-copies').value = state.defaultCopies;
    $('#s-border').checked = state.border;
    $('#s-cut').checked = state.cutLines;
    $('#s-rotate').checked = state.allowRotate;
    syncProductForm();
  }

  function refreshAll() { syncForm(); renderProductList(); renderLogoLib(); schedule(); }

  // ---------------------------------------------------------------- spreadsheet import
  const IMPORT_FIELDS = [
    ['name', 'Name', ['name', 'product', 'productname', 'item', 'itemname', 'description', 'design', 'designname', 'title', 'model', 'particulars']],
    ['brand', 'Brand', ['brand', 'brandname', 'company', 'make', 'manufacturer', 'mfg', 'mfr', 'brandlogo']],
    ['mrp', 'MRP', ['mrp', 'price', 'rate', 'amount', 'grandtotal', 'total', 'sellingprice', 'finalprice', 'mrprs', 'mrpinr', 'sp']],
    ['code', 'Code', ['code', 'sku', 'itemcode', 'productcode', 'designcode', 'article', 'articleno', 'catalogno', 'catno', 'id']],
    ['size', 'Size', ['size', 'dimension', 'dimensions', 'sizemm', 'sizeinmm']],
    ['surface', 'Surface', ['surface', 'finish', 'surfacefinish', 'texture']],
    ['color', 'Color', ['color', 'colour', 'shade', 'colorname']],
    ['qty', 'Copies (qty)', ['qty', 'quantity', 'copies', 'stickers', 'count', 'nos', 'noofstickers', 'labels', 'printqty']],
  ];
  const BD_HINT = /breakdown|subtotal|calculation|base|gst|cgst|sgst|igst|tax|cess|freight|transport|labou?r|charges?|part\d*|component/;

  // sheetIdx is a sheet number, or 'all' to import every product sheet at once
  const imp = { sheets: [], sheetIdx: 0, headerRow: 0, map: {}, bdCols: [], source: '' };
  const MIN_HEADER_SCORE = 3; // a sheet needs at least one clearly recognised heading to count as a product sheet

  function openImport() {
    $('#imp-step1').hidden = false; $('#imp-step2').hidden = true;
    $('#imp-error').textContent = ''; $('#imp-go').disabled = true; $('#imp-go').textContent = 'Import';
    $('#imp-default-qty').value = state.defaultCopies;
    $('#import-dlg').showModal();
  }
  function closeImport() { $('#import-dlg').close(); }

  async function importFile(file) {
    $('#imp-error').textContent = '';
    try {
      const sheets = await window.Sheets.parseFile(file);
      startMapping(sheets, file.name);
    } catch (e) {
      $('#imp-error').textContent = e && e.message && e.message !== 'not-zip' ? e.message : 'Could not read this file. Use .xlsx, .csv or .ods.';
    }
  }
  const productSheets = () => imp.sheets.map((sh, i) => ({ sh, i })).filter(({ sh }) => detectHeader(sh.rows).score >= MIN_HEADER_SCORE);
  function startMapping(sheets, source) {
    sheets = sheets.filter((s) => s.rows.some((r) => r.some((c) => String(c).trim() !== '')));
    if (!sheets.length) { $('#imp-error').textContent = 'The file has no data.'; return; }
    imp.sheets = sheets; imp.source = source;
    const prodSheets = productSheets();
    const allOption = prodSheets.length > 1;
    // pick the sheet with the most recognisable headings
    let bestI = 0, bestScore = -1;
    sheets.forEach((s, i) => { const h = detectHeader(s.rows); if (h.score > bestScore) { bestScore = h.score; bestI = i; } });
    $('#imp-sheet').innerHTML =
      (allOption ? `<option value="all">All ${prodSheets.length} sheets — brand from each sheet’s name</option>` : '') +
      sheets.map((s, i) => `<option value="${i}">${esc(s.name)} (${s.rows.length} rows)</option>`).join('');
    chooseSheet(allOption ? 'all' : bestI);
    $('#imp-step1').hidden = true; $('#imp-step2').hidden = false;
    $('#imp-source').textContent = `From: ${source}`;
    $('#imp-sheet-wrap').classList.toggle('hidden', sheets.length < 2);
    $('#imp-go').focus();
  }
  function headerScore(cells) {
    let s = 0;
    for (const c of cells) {
      const h = norm(c);
      if (!h) continue;
      if (IMPORT_FIELDS.some(([, , syn]) => syn.includes(h))) s += 3;
      else if (IMPORT_FIELDS.some(([, , syn]) => syn.some((x) => x.length >= 3 && h.includes(x)))) s += 1;
    }
    return s;
  }
  function detectHeader(rows) {
    let best = { row: 0, score: -1 };
    for (let i = 0; i < Math.min(rows.length, 15); i++) {
      const filled = rows[i].filter((c) => String(c).trim() !== '').length;
      if (filled < 1) continue;
      const sc = headerScore(rows[i]) + (filled >= 2 ? 0.5 : 0);
      if (sc > best.score) best = { row: i, score: sc };
    }
    return best;
  }
  function chooseSheet(i) {
    imp.sheetIdx = i;
    $('#imp-sheet').value = String(i);
    const all = i === 'all';
    $('#imp-header-wrap').classList.toggle('hidden', all);
    $('#imp-map-wrap').hidden = all;
    $('#imp-all-note').hidden = !all;
    if (!all) {
      imp.headerRow = detectHeader(imp.sheets[i].rows).row;
      Object.assign(imp, autoMapFor(imp.sheets[i].rows, imp.headerRow));
      renderMapping();
    } else renderImportPreview();
  }
  function headersOf(rows, hr) {
    const hdr = rows[hr] || [];
    const width = Math.max(...rows.map((r) => r.length), 0);
    return Array.from({ length: width }, (_, i) => String(hdr[i] ?? '').trim() || `Column ${String.fromCharCode(65 + (i % 26))}${i >= 26 ? Math.floor(i / 26) : ''}`);
  }
  const headers = () => headersOf(imp.sheets[imp.sheetIdx].rows, imp.headerRow);
  /** Best column for each field, plus likely price-breakdown columns. */
  function autoMapFor(rows, hr) {
    const hs = headersOf(rows, hr).map(norm);
    const cands = [];
    IMPORT_FIELDS.forEach(([key, , syn]) => hs.forEach((h, ci) => {
      if (!h) return;
      let s = 0;
      if (syn.includes(h)) s = 3;
      else if (syn.some((x) => x.length >= 3 && h.includes(x))) s = 2 - (h.length - 3) * 0.01;
      if (s > 0) cands.push({ key, ci, s });
    }));
    cands.sort((a, b) => b.s - a.s);
    const map = {};
    const usedCols = new Set();
    for (const c of cands) if (!(c.key in map) && !usedCols.has(c.ci)) { map[c.key] = c.ci; usedCols.add(c.ci); }
    const bdCols = hs.map((h, i) => i).filter((i) => !usedCols.has(i) && BD_HINT.test(hs[i]));
    return { map, bdCols };
  }
  function renderMapping() {
    const hs = headers();
    $('#imp-header').innerHTML = imp.sheets[imp.sheetIdx].rows.slice(0, 15).map((r, i) =>
      `<option value="${i}">Row ${i + 1}: ${esc(r.filter((c) => String(c).trim() !== '').slice(0, 4).join(' | ').slice(0, 60))}</option>`).join('');
    $('#imp-header').value = String(imp.headerRow);
    const opts = (sel) => `<option value="">— not in sheet —</option>` + hs.map((h, i) => `<option value="${i}"${sel === i ? ' selected' : ''}>${esc(h)}</option>`).join('');
    $('#imp-map').innerHTML = IMPORT_FIELDS.map(([key, label]) => `
      <label>${label}<select data-key="${key}" class="${key in imp.map ? 'set' : ''}">${opts(imp.map[key])}</select></label>`).join('');
    const mapped = new Set(Object.values(imp.map));
    const bdOptions = hs.map((h, i) => ({ h, i })).filter(({ i }) => !mapped.has(i));
    $('#imp-bd-cols').innerHTML = bdOptions.length
      ? bdOptions.map(({ h, i }) => `<label><input type="checkbox" value="${i}" ${imp.bdCols.includes(i) ? 'checked' : ''}/> ${esc(h)}</label>`).join('')
      : '<span class="none">No other columns.</span>';
    renderImportPreview();
  }
  /** A logo that a sheet's tab name or the file name points to (e.g. a tab called "Grohe"). */
  function brandFromNames(sheetName) {
    const fromSheet = matchLogo(sheetName);
    if (fromSheet) return fromSheet;
    return matchLogo(imp.source.replace(/\.[^.]+$/, ''));
  }
  function productsFrom(sheet, hr, map, bdCols) {
    const get = (row, key) => (map[key] === undefined ? '' : row[map[key]] ?? '');
    const str = (v) => String(v ?? '').trim();
    const nameLogo = brandFromNames(sheet.name);
    return sheet.rows.slice(hr + 1).filter((r) => r.some((c) => String(c).trim() !== '')).map((row) => {
      const bd = [];
      for (const ci of bdCols) {
        const cell = row[ci];
        if (cell === undefined || String(cell).trim() === '') continue;
        if (typeof cell === 'string' && cell.includes('+')) cell.split('+').map(parseNum).filter(Number.isFinite).forEach((n) => bd.push(String(n)));
        else { const n = parseNum(cell); if (Number.isFinite(n)) bd.push(String(n)); }
      }
      const qty = Math.floor(parseNum(get(row, 'qty')));
      const p = newProduct({
        name: str(get(row, 'name')),
        mrp: numStr(get(row, 'mrp')),
        code: str(get(row, 'code')), size: str(get(row, 'size')), surface: str(get(row, 'surface')), color: str(get(row, 'color')),
        brandName: str(get(row, 'brand')),
        breakdown: bd,
        copies: Number.isFinite(qty) && qty >= 0 ? Math.min(qty, 2000) : importDefaultQty(),
      });
      // a Brand cell wins; otherwise the sheet's tab name (or the file name) can name the brand
      if (!p.brandName && nameLogo) { p.brandName = nameLogo.name; p.brandFrom = 'sheet'; }
      const l = matchLogo(p.brandName);
      if (l) p.logoId = l.id;
      p.sheet = sheet.name;
      return p;
    }).filter((p) => p.name || p.code || p.mrp);
  }
  function rowsToProducts() {
    if (imp.sheetIdx === 'all') {
      return productSheets().flatMap(({ sh }) => {
        const hr = detectHeader(sh.rows).row;
        const { map, bdCols } = autoMapFor(sh.rows, hr);
        return productsFrom(sh, hr, map, bdCols);
      });
    }
    return productsFrom(imp.sheets[imp.sheetIdx], imp.headerRow, imp.map, imp.bdCols);
  }
  const stripImportOnly = (p) => { const q = { ...p }; delete q.sheet; delete q.brandFrom; return q; };
  function renderImportPreview() {
    const prods = rowsToProducts();
    const all = imp.sheetIdx === 'all';
    $('#imp-preview-count').textContent = `— ${prods.length} product${prods.length === 1 ? '' : 's'} found`;
    const showBrand = prods.some((p) => p.brandName);
    const head = [...(all ? ['Sheet'] : []), 'Name', ...(showBrand ? ['Brand → logo'] : []), 'MRP', 'Breakdown', 'Code', 'Size', 'Surface', 'Color', 'Qty'];
    const rows = prods.slice(0, 80).map((p) => {
      const l = logoById(p.logoId);
      const from = p.brandFrom === 'sheet' ? ' <span class="from-sheet">(from sheet name)</span>' : '';
      const brandCell = showBrand
        ? `<td>${esc(p.brandName)}${from}${p.brandName ? (l ? ` → <img src="${l.src}" alt="">${esc(l.name)}` : ' <span class="nomatch">(no logo)</span>') : ''}</td>` : '';
      return `<tr>${all ? `<td>${esc(p.sheet)}</td>` : ''}<td>${esc(p.name)}</td>${brandCell}<td>${esc(p.mrp)}</td><td>${esc(p.breakdown.join(' + '))}</td><td>${esc(p.code)}</td><td>${esc(p.size)}</td><td>${esc(p.surface)}</td><td>${esc(p.color)}</td><td>${p.copies ?? ''}</td></tr>`;
    }).join('');
    $('#imp-preview').innerHTML = `<thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>${rows || `<tr><td colspan="${head.length}">No rows with a name, code or MRP. Check the heading row and column choices.</td></tr>`}</tbody>`;
    const total = prods.reduce((a, p) => a + copiesOf(p), 0);
    $('#imp-qty-hint').textContent = all
      ? `Sheets with a quantity column use it; other rows get this many. ${total} stickers in total.`
      : 'qty' in imp.map
        ? `Using the “${headers()[imp.map.qty]}” column. ${total} stickers in total.`
        : `No quantity column chosen, so every product gets this many. ${total} stickers in total.`;
    const go = $('#imp-go');
    go.disabled = !prods.length;
    go.textContent = prods.length ? `Import ${prods.length} product${prods.length === 1 ? '' : 's'}` : 'Import';
  }
  function doImport() {
    const prods = rowsToProducts().map(stripImportOnly);
    if (!prods.length) return;
    const mode = $('input[name="imp-mode"]:checked').value;
    state.products = mode === 'append' ? state.products.concat(prods) : prods;
    // print the fields the sheet actually filled in
    for (const k of TEXT_KEYS) if (prods.some((p) => String(p[k] ?? '').trim())) state.fields[k].on = true;
    if (prods.some((p) => p.logoId)) state.fields.brand.on = true;
    if (prods.some((p) => p.breakdown.length)) state.fields.breakdown.on = true;
    state.current = prods[0].id;
    closeImport();
    refreshAll();
    const withLogo = prods.filter((p) => p.logoId).length;
    const msg = `Imported ${prods.length} product${prods.length === 1 ? '' : 's'}. ${withLogo} matched to a logo.`;
    $('#automatch-status').textContent = msg;
    announce(msg);
  }

  function downloadTemplate() {
    const rows = [
      ['Name', 'Brand', 'MRP', 'Breakdown', 'Code', 'Size', 'Surface', 'Color', 'Qty'],
      ['Statuario Marble', 'Kajaria', '1250', '1000+250', 'SM-6012', '600 x 1200 mm', 'High Gloss', 'White', '12'],
      ['Onyx Blue', 'Somany', '980', '830+150', 'OB-221', '600 x 600 mm', 'Matt', 'Blue', '6'],
    ];
    const csv = rows.map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\r\n');
    triggerDownload(new Blob(['\uFEFF' + csv], { type: 'text/csv' }), 'sticker-products-template.csv');
  }

  // ---------------------------------------------------------------- bind events
  function bind() {
    // field print toggles (global)
    for (const k of Object.keys(state.fields)) {
      $(`#en-${k}`).addEventListener('change', (e) => { state.fields[k].on = e.target.checked; syncForm(); schedule(); });
    }
    // product values
    for (const k of TEXT_KEYS) {
      $(`#f-${k}`).addEventListener('input', (e) => { cur()[k] = e.target.value; schedule(); renderProductListSoon(); });
    }
    $('#f-brandname').addEventListener('input', (e) => {
      const p = cur();
      p.brandName = e.target.value;
      if (!p.logoManual) { const l = matchLogo(p.brandName); p.logoId = l ? l.id : null; }
      renderLogoPicker(); schedule(); renderProductListSoon();
    });
    $('#logo-pick').addEventListener('change', (e) => {
      if (e.target.name !== 'logo-choice') return;
      const p = cur();
      p.logoId = e.target.value || null;
      p.logoManual = true;
      renderLogoPicker(); renderLogoLib(); renderProductList(); schedule();
    });
    $('#logo-pick').addEventListener('click', (e) => {
      if (e.target.id === 'goto-logos') { $('#logos-card').scrollIntoView({ behavior: 'smooth', block: 'start' }); $('#logo-files').focus(); }
    });
    $('#p-copies').addEventListener('input', (e) => { const v = Math.floor(num(e.target.value, NaN)); if (v >= 0) setCopies(cur(), v); });
    $('#fill-page').addEventListener('click', () => {
      const per = computeLayout().n; if (!per) return;
      setCopies(cur(), per); $('#p-copies').value = per; announce(`${cur().name || 'Product'}: ${per} stickers, one full page`);
    });
    $('#product-list').addEventListener('input', (e) => {
      if (!e.target.matches('.qty-in')) return;
      const v = Math.floor(num(e.target.value, NaN));
      const p = state.products.find((x) => x.id === e.target.dataset.id);
      if (p && v >= 0) setCopies(p, v, e.target);
    });

    // products list
    $('#product-list').addEventListener('click', (e) => {
      const li = e.target.closest('li[data-id]'); if (!li) return;
      if (e.target.closest('.qty-cell')) return;
      const id = li.dataset.id;
      if (e.target.closest('.dup')) {
        const src = state.products.find((p) => p.id === id);
        const copy = newProduct({ ...clone(src), id: uid(), name: src.name ? `${src.name} (copy)` : '' });
        state.products.splice(state.products.indexOf(src) + 1, 0, copy);
        selectProduct(copy.id, true); announce('Product duplicated');
      } else if (e.target.closest('.del')) {
        const p = state.products.find((x) => x.id === id);
        if (!confirm(`Delete “${p.name || 'Untitled product'}”?`)) return;
        const i = state.products.indexOf(p);
        state.products.splice(i, 1);
        if (!state.products.length) state.products.push(newProduct());
        if (state.current === id) state.current = state.products[Math.min(i, state.products.length - 1)].id;
        selectProduct(state.current); announce('Product deleted');
      } else selectProduct(id);
    });
    $('#product-search').addEventListener('input', (e) => { searchTerm = e.target.value; renderProductList(); });
    $('#btn-add-product').addEventListener('click', () => {
      const p = newProduct({ copies: state.defaultCopies });
      state.products.push(p);
      selectProduct(p.id, true); announce('New product added');
    });
    $('#prev-product').addEventListener('click', () => { const i = state.products.indexOf(cur()); if (i > 0) selectProduct(state.products[i - 1].id); });
    $('#next-product').addEventListener('click', () => { const i = state.products.indexOf(cur()); if (i < state.products.length - 1) selectProduct(state.products[i + 1].id); });
    // click a sticker on the sheet to edit that product
    $('#pages').addEventListener('click', (e) => { const u = e.target.closest('use[data-pid]'); if (u) selectProduct(u.dataset.pid); });

    // logo library
    $('#logo-files').addEventListener('change', (e) => { addLogoFiles(e.target.files); e.target.value = ''; });
    const dz = $('#logo-drop');
    ['dragenter', 'dragover'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('drag'); }));
    ['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, () => dz.classList.remove('drag')));
    dz.addEventListener('drop', (e) => { e.preventDefault(); addLogoFiles(e.dataTransfer.files); });
    $('#logo-lib').addEventListener('input', (e) => {
      const l = logoById(e.target.dataset.id); if (!l || l.builtin) return;
      l.name = e.target.value;
      autoMatchAll(); renderLogoPicker(); renderProductList(); schedule();
      renderLogoUsesSoon();
    });
    $('#logo-lib').addEventListener('click', (e) => {
      const id = e.target.dataset.del; if (!id) return;
      const l = logoById(id);
      const uses = logoUses(id);
      if (!confirm(`Remove the “${l.name}” logo?${uses ? ` It is used by ${uses} product${uses === 1 ? '' : 's'}.` : ''}`)) return;
      state.logos = state.logos.filter((x) => x.id !== id);
      state.products.forEach((p) => { if (p.logoId === id) { p.logoId = null; p.logoManual = false; } });
      autoMatchAll();
      renderLogoLib(); renderLogoPicker(); renderProductList(); schedule();
      announce('Logo removed');
    });
    $('#btn-automatch').addEventListener('click', () => {
      state.products.forEach((p) => { p.logoManual = false; });
      const matched = autoMatchAll();
      renderLogoLib(); renderLogoPicker(); renderProductList(); schedule();
      const withBrand = state.products.filter((p) => p.brandName.trim()).length;
      const msg = `${matched} of ${state.products.length} products matched to a logo` + (withBrand < state.products.length ? ` (${state.products.length - withBrand} have no brand name).` : '.');
      $('#automatch-status').textContent = msg; announce(msg);
    });

    // breakdown
    const bdVals = () => cur().breakdown;
    $('#bd-add').addEventListener('click', () => {
      bdVals().push(''); renderBreakdownList(); schedule();
      const inputs = $$('#bd-list input'); inputs[inputs.length - 1].focus();
    });
    $('#bd-list').addEventListener('input', (e) => { if (e.target.matches('input')) { bdVals()[+e.target.dataset.i] = e.target.value; schedule(); } });
    $('#bd-list').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); $('#bd-add').click(); } });
    $('#bd-list').addEventListener('click', (e) => {
      const b = e.target.closest('.rm'); if (!b) return;
      bdVals().splice(+b.dataset.i, 1); renderBreakdownList(); schedule();
      const inputs = $$('#bd-list input'); (inputs[Math.min(+b.dataset.i, inputs.length - 1)] || $('#bd-add')).focus();
    });
    $('#bd-sum').addEventListener('click', (e) => {
      if (e.target.id !== 'bd-use') return;
      const sum = bdValues(cur()).reduce((a, b) => a + b, 0);
      cur().mrp = String(Math.round(sum * 100) / 100); syncProductForm(); schedule();
    });

    $('#f-currency').addEventListener('change', (e) => { state.currency = e.target.value; schedule(); renderProductList(); });
    $('#f-mrp-unit').addEventListener('change', (e) => { state.mrpUnit = e.target.value; schedule(); });
    $('#f-tax').addEventListener('change', (e) => { state.taxNote = e.target.checked; schedule(); });

    // sheet setup
    const dims = { 's-w': ['w', 10, 200], 's-h': ['h', 10, 287], 's-r': ['r', 0, 50], 's-gap': ['gap', 0, 20], 's-margin': ['margin', 0, 30] };
    for (const [id, [key, lo, hi]] of Object.entries(dims)) {
      const el = $('#' + id);
      el.addEventListener('input', () => { const v = num(el.value, NaN); if (Number.isFinite(v)) { state.sticker[key] = clamp(v, lo, hi); schedule(); } });
      el.addEventListener('change', () => { el.value = state.sticker[key]; });
    }
    $('#s-copies').addEventListener('input', (e) => { const v = Math.floor(num(e.target.value, NaN)); if (v >= 1) { state.defaultCopies = Math.min(2000, v); save(); } });
    $('#copies-all').addEventListener('click', () => {
      if (!confirm(`Set every product to ${state.defaultCopies} sticker${state.defaultCopies === 1 ? '' : 's'}?`)) return;
      state.products.forEach((p) => { p.copies = state.defaultCopies; });
      syncProductForm(); renderProductList(); schedule(); announce(`All products set to ${state.defaultCopies}`);
    });
    $('#s-border').addEventListener('change', (e) => { state.border = e.target.checked; schedule(); });
    $('#s-cut').addEventListener('change', (e) => { state.cutLines = e.target.checked; schedule(); });
    $('#s-rotate').addEventListener('change', (e) => { state.allowRotate = e.target.checked; schedule(); });
    $$('.presets button').forEach((b) => b.addEventListener('click', () => {
      const [w, h] = b.dataset.preset.split('x').map(Number);
      state.sticker.w = w; state.sticker.h = h; syncForm(); schedule();
    }));

    // import dialog
    $('#btn-import').addEventListener('click', openImport);
    $('#btn-template').addEventListener('click', downloadTemplate);
    $('#imp-close').addEventListener('click', closeImport);
    $('#imp-cancel').addEventListener('click', closeImport);
    $('#imp-back').addEventListener('click', () => { $('#imp-step1').hidden = false; $('#imp-step2').hidden = true; $('#imp-go').disabled = true; $('#imp-file').focus(); });
    $('#imp-file').addEventListener('change', (e) => { if (e.target.files[0]) importFile(e.target.files[0]); e.target.value = ''; });
    const idz = $('#imp-drop');
    ['dragenter', 'dragover'].forEach((ev) => idz.addEventListener(ev, (e) => { e.preventDefault(); idz.classList.add('drag'); }));
    ['dragleave', 'drop'].forEach((ev) => idz.addEventListener(ev, () => idz.classList.remove('drag')));
    idz.addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer.files[0]) importFile(e.dataTransfer.files[0]); });
    $('#imp-paste-go').addEventListener('click', () => {
      const t = $('#imp-paste').value;
      if (!t.trim()) { $('#imp-error').textContent = 'Paste some cells first.'; return; }
      startMapping(window.Sheets.parseText(t), 'pasted cells');
    });
    $('#imp-sheet').addEventListener('change', (e) => chooseSheet(e.target.value === 'all' ? 'all' : +e.target.value));
    $('#imp-header').addEventListener('change', (e) => { imp.headerRow = +e.target.value; Object.assign(imp, autoMapFor(imp.sheets[imp.sheetIdx].rows, imp.headerRow)); renderMapping(); });
    $('#imp-map').addEventListener('change', (e) => {
      const key = e.target.dataset.key; if (!key) return;
      const v = e.target.value;
      if (v === '') delete imp.map[key];
      else {
        const ci = +v;
        for (const k of Object.keys(imp.map)) if (imp.map[k] === ci && k !== key) delete imp.map[k]; // one column, one field
        imp.map[key] = ci;
        imp.bdCols = imp.bdCols.filter((c) => c !== ci);
      }
      renderMapping();
      const sel = $(`#imp-map select[data-key="${key}"]`); if (sel) sel.focus();
    });
    $('#imp-bd-cols').addEventListener('change', (e) => {
      const ci = +e.target.value;
      imp.bdCols = e.target.checked ? [...new Set([...imp.bdCols, ci])].sort((a, b) => a - b) : imp.bdCols.filter((c) => c !== ci);
      renderImportPreview();
    });
    $('#imp-go').addEventListener('click', doImport);
    $('#imp-default-qty').addEventListener('input', renderImportPreview);

    // actions
    $('#btn-print').addEventListener('click', () => window.print());
    window.addEventListener('beforeprint', () => { showAllPages = true; renderPages(); });
    window.addEventListener('afterprint', () => { showAllPages = false; renderPages(); });
    $('#btn-svg').addEventListener('click', downloadSVG);
    $('#btn-png').addEventListener('click', downloadPNG);
    $('#btn-a4pdf').addEventListener('click', downloadA4PDF);
    $('#btn-single-pdf').addEventListener('click', downloadSinglePDF);
    $('#btn-reset').addEventListener('click', () => {
      if (!confirm('Reset everything? This removes all products, logos, colours and settings.')) return;
      state = defaults(); refreshAll();
    });
  }
  let listTimer = 0;
  const renderProductListSoon = () => { clearTimeout(listTimer); listTimer = setTimeout(renderProductList, 250); };
  let usesTimer = 0;
  const renderLogoUsesSoon = () => {
    clearTimeout(usesTimer);
    usesTimer = setTimeout(() => $$('#logo-lib li').forEach((li) => { li.querySelector('.uses').textContent = `${logoUses(li.dataset.id)} used`; }), 200);
  };

  // ---------------------------------------------------------------- export
  function fileBase(p) {
    const n = (p && p.name) || 'stickers';
    return n.trim().replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'stickers';
  }
  function triggerDownload(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  async function svgToCanvas(svg, pxW, pxH) {
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    try {
      const img = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url; });
      const cv = document.createElement('canvas'); cv.width = pxW; cv.height = pxH;
      const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, pxW, pxH);
      ctx.drawImage(img, 0, 0, pxW, pxH);
      return cv;
    } finally { URL.revokeObjectURL(url); }
  }
  const sheetName = () => (state.products.length === 1 ? fileBase(cur()) : 'stickers');
  function confirmMany(n, what) { return n <= 3 || confirm(`This downloads ${n} separate ${what} files. For many pages, "Download A4 PDF" gives one file. Continue?`); }
  function downloadSVG() {
    if (!lastPages.length || !confirmMany(lastPages.length, 'SVG')) return;
    lastPages.forEach((pl, i) => {
      const suffix = lastPages.length > 1 ? `-page${i + 1}` : '';
      triggerDownload(new Blob(['<?xml version="1.0" encoding="UTF-8"?>\n' + standalonePage(pl)], { type: 'image/svg+xml' }), `${sheetName()}-A4${suffix}.svg`);
    });
  }
  async function downloadPNG() {
    if (!lastPages.length || !confirmMany(lastPages.length, 'PNG')) return;
    const DPI = 300, pxW = Math.round((A4.w / 25.4) * DPI), pxH = Math.round((A4.h / 25.4) * DPI);
    for (let i = 0; i < lastPages.length; i++) {
      try {
        const cv = await svgToCanvas(standalonePage(lastPages[i]), pxW, pxH);
        const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
        const suffix = lastPages.length > 1 ? `-page${i + 1}` : '';
        triggerDownload(blob, `${sheetName()}-A4${suffix}.png`);
      } catch { alert('PNG export failed in this browser. Use Download A4 PDF or Print instead.'); break; }
    }
  }
  async function busy(btn, fn) {
    const label = btn.textContent; btn.disabled = true;
    try { await fn((t) => { btn.textContent = t; }); } finally { btn.textContent = label; btn.disabled = false; }
  }
  /** All A4 pages in one PDF (250 dpi images). */
  function downloadA4PDF() {
    if (!lastPages.length) return;
    busy($('#btn-a4pdf'), async (progress) => {
      const DPI = 250, pxW = Math.round((A4.w / 25.4) * DPI), pxH = Math.round((A4.h / 25.4) * DPI);
      const pages = [];
      try {
        for (let i = 0; i < lastPages.length; i++) {
          progress(`Building PDF ${i + 1}/${lastPages.length}…`);
          const cv = await svgToCanvas(standalonePage(lastPages[i]), pxW, pxH);
          const jpg = await new Promise((res) => cv.toBlob(res, 'image/jpeg', 0.92));
          pages.push({ jpeg: new Uint8Array(await jpg.arrayBuffer()), iw: pxW, ih: pxH, pw: pt(A4.w), ph: pt(A4.h) });
        }
        triggerDownload(buildImagePDF(pages), `${sheetName()}-A4.pdf`);
        announce(`PDF with ${pages.length} page${pages.length === 1 ? '' : 's'} downloaded`);
      } catch { alert('PDF export failed in this browser. Use Print instead.'); }
    });
  }
  const pt = (mm) => (mm * 72) / 25.4;
  /** One-page PDF exactly the size of the selected sticker, holding a 600 dpi image of it. */
  async function downloadSinglePDF() {
    const p = cur();
    const { w, h } = state.sticker;
    const dpi = Math.min(600, 6000 / (Math.max(w, h) / 25.4));
    const pxW = Math.round((w / 25.4) * dpi), pxH = Math.round((h / 25.4) * dpi);
    try {
      const cv = await svgToCanvas(standaloneSticker(p, pxW, pxH), pxW, pxH);
      const jpg = await new Promise((res) => cv.toBlob(res, 'image/jpeg', 0.95));
      triggerDownload(buildImagePDF([{ jpeg: new Uint8Array(await jpg.arrayBuffer()), iw: pxW, ih: pxH, pw: pt(w), ph: pt(h) }]), `${fileBase(p)}-sticker.pdf`);
    } catch { alert('PDF export failed in this browser.'); }
  }

  /** Minimal PDF 1.4 writer: one full-bleed JPEG per page. */
  function buildImagePDF(pages) {
    const enc = new TextEncoder();
    const parts = []; const offs = []; let len = 0;
    const push = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
    const obj = (n, write) => { offs[n] = len; push(`${n} 0 obj\n`); write(); push('\nendobj\n'); };
    const f = (n) => n.toFixed(3);
    const N = pages.length;
    const pageObj = (i) => 3 + i * 3;
    push('%PDF-1.4\n');
    push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
    obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
    obj(2, () => push(`<< /Type /Pages /Kids [${pages.map((_, i) => `${pageObj(i)} 0 R`).join(' ')}] /Count ${N} >>`));
    pages.forEach((pg, i) => {
      const P = pageObj(i), I = P + 1, C = P + 2;
      obj(P, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(pg.pw)} ${f(pg.ph)}] /Resources << /XObject << /Im0 ${I} 0 R >> >> /Contents ${C} 0 R >>`));
      obj(I, () => {
        push(`<< /Type /XObject /Subtype /Image /Width ${pg.iw} /Height ${pg.ih} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${pg.jpeg.length} >>\nstream\n`);
        push(pg.jpeg); push('\nendstream');
      });
      const content = `q ${f(pg.pw)} 0 0 ${f(pg.ph)} 0 0 cm /Im0 Do Q`;
      obj(C, () => push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`));
    });
    const total = 3 + N * 3;
    const xref = len;
    let x = `xref\n0 ${total}\n0000000000 65535 f \n`;
    for (let n = 1; n < total; n++) x += `${String(offs[n]).padStart(10, '0')} 00000 n \n`;
    push(x);
    push(`trailer\n<< /Size ${total} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(parts, { type: 'application/pdf' });
  }

  // ---------------------------------------------------------------- boot
  (async () => {
    state = await loadState();
    await Promise.all(BUILTIN.map((l) => new Promise((res) => {
      const img = new Image();
      img.onload = () => { l.palette = extractPalette(img); res(); };
      img.onerror = res;
      img.src = l.src;
    })));
    bind();
    refreshAll();
  })();
})();
