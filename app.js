/* Sticker Maker — rounded-rectangle product stickers packed on A4.
   No dependencies. All geometry is in millimetres. */
(() => {
  'use strict';

  const FONT = "'Segoe UI', 'Helvetica Neue', Arial, sans-serif";
  const CAP = 0.7;            // cap height as a fraction of font size (for optical vertical centring)
  const A4 = { w: 210, h: 297 };
  const STORE_KEY = 'sticker-maker-v1';
  const MAX_PAGES = 50;
  const LOGO_KEYS = ['shop', 'brand'];
  const DETAIL_FIELDS = [['code', 'Code'], ['size', 'Size'], ['surface', 'Surface'], ['color', 'Color']];

  const DEFAULTS = {
    fields: {
      shop:      { on: true,  value: null, aspect: 1, palette: [] },
      name:      { on: true,  value: 'Statuario Marble' },
      brand:     { on: true,  value: null, aspect: 1, palette: [] },
      mrp:       { on: true,  value: '1250' },
      breakdown: { on: true,  values: ['1000', '250'] },
      code:      { on: true,  value: 'SM-6012' },
      size:      { on: true,  value: '600 x 1200 mm' },
      surface:   { on: true,  value: 'High Gloss' },
      color:     { on: false, value: 'White' },
    },
    currency: '₹',
    mrpUnit: '',
    taxNote: true,
    sticker: { w: 70, h: 40, r: 3, gap: 2, margin: 5 },
    qtyMode: 'fill',
    copies: 24,
    border: true,
    cutLines: false,
    allowRotate: true,
    theme: { bg: '#ffffff', text: '#1d1d1f', accent: '#4f46e5' },
    paletteSource: 'shop',
  };

  // ---------------------------------------------------------------- utils
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const num = (v, d) => { const n = parseFloat(v); return Number.isFinite(n) ? n : d; };
  const r2 = (n) => Math.round(n * 1000) / 1000;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clone = (o) => JSON.parse(JSON.stringify(o));

  function load() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE_KEY));
      if (!saved) return clone(DEFAULTS);
      // v1 → v2: the single uploaded logo was the shop's logo
      if (saved.fields && !saved.fields.shop) {
        const old = saved.fields.brand || {};
        saved.fields.shop = { on: true, value: old.value || null, aspect: old.aspect || 1, palette: saved.palette || [] };
        saved.fields.brand = clone(DEFAULTS.fields.brand);
        delete saved.palette;
      }
      const s = Object.assign(clone(DEFAULTS), saved);
      s.fields = clone(DEFAULTS.fields);
      for (const k of Object.keys(s.fields)) Object.assign(s.fields[k], (saved.fields || {})[k] || {});
      s.sticker = Object.assign(clone(DEFAULTS.sticker), saved.sticker || {});
      s.theme = Object.assign(clone(DEFAULTS.theme), saved.theme || {});
      return s;
    } catch { return clone(DEFAULTS); }
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }
    catch { // logos too big for storage: keep everything else
      try { const s = clone(state); LOGO_KEYS.forEach((k) => { s.fields[k].value = null; }); localStorage.setItem(STORE_KEY, JSON.stringify(s)); } catch {}
    }
  }

  let state = load();

  // ---------------------------------------------------------------- colour helpers
  const hexToRgb = (h) => { h = h.replace('#', ''); if (h.length === 3) h = h.split('').map((c) => c + c).join(''); const n = parseInt(h, 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const rgbToHex = ([r, g, b]) => '#' + [r, g, b].map((v) => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
  const mix = (a, b, t) => { const A = hexToRgb(a), B = hexToRgb(b); return rgbToHex(A.map((v, i) => v + (B[i] - v) * t)); };
  const lum = (hex) => { const c = hexToRgb(hex).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
  const contrast = (a, b) => { const L1 = lum(a), L2 = lum(b); return (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05); };
  const bestText = (bg) => (contrast(bg, '#ffffff') >= contrast(bg, '#141414') ? '#ffffff' : '#141414');
  const isNeutral = (hex) => { const [r, g, b] = hexToRgb(hex); return Math.max(r, g, b) - Math.min(r, g, b) < 28; };
  /** Push `c` toward black or white until it reaches `target` contrast against `bg`. */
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
    for (const c of cl) {
      const twin = out.find((o) => d2(o.rgb, c.rgb) < 32 ** 2);
      if (twin) twin.n += c.n; else out.push(c);
    }
    return out.map((c) => ({ hex: c.hex, share: c.n / px.length }));
  }

  /** Build sticker themes (bg / text / accent) from logo colours. */
  function buildThemes(palette) {
    const hexes = palette.map((p) => p.hex);
    const ordered = hexes.filter((h) => !isNeutral(h));
    const main = ordered[0] || hexes[0] || '#4f46e5';
    const second = ordered.find((h) => h !== main && contrast(h, main) > 1.6) || null;
    const themes = [];
    const add = (id, name, bg, text, accent) => {
      if (themes.some((t) => t.bg === bg && t.text === text && t.accent === accent)) return;
      themes.push({ id, name, bg, text, accent });
    };
    add('clean', 'Clean', '#ffffff', '#1d1d1f', towardContrast(main, '#ffffff', 3));
    const soft = mix(main, '#ffffff', 0.88);
    add('soft', 'Soft', soft, towardContrast(main, soft, 7), towardContrast(main, soft, 3));
    {
      const bg = main, text = bestText(bg);
      const accent = second && contrast(second, bg) >= 2.2 ? second : towardContrast(text === '#ffffff' ? mix(bg, '#000', 0.45) : mix(bg, '#fff', 0.6), bg, 2.2);
      add('bold', 'Bold', bg, text, accent);
    }
    { const bg = mix(main, '#0b0b10', 0.78); add('dark', 'Dark', bg, '#ffffff', towardContrast(main, bg, 3)); }
    if (second) {
      add('duo', 'Duo', '#ffffff', towardContrast(main, '#ffffff', 7), towardContrast(second, '#ffffff', 3));
      const bg2 = mix(second, '#ffffff', 0.86);
      add('soft2', 'Soft 2', bg2, towardContrast(main, bg2, 7), towardContrast(second, bg2, 3));
    }
    const third = ordered.find((h) => h !== main && h !== second);
    if (third) add('bold2', 'Bold 2', third, bestText(third), towardContrast(main, third, 2.2));
    add('mono', 'Mono', '#ffffff', '#111111', '#111111');
    return themes.slice(0, 8);
  }

  // ---------------------------------------------------------------- text helpers
  const mctx = document.createElement('canvas').getContext('2d');
  function textW(str, size, weight = 400) { mctx.font = `${weight} 100px ${FONT}`; return (mctx.measureText(str).width * size) / 100; }
  /** Largest font size (≤ maxFs) at which `str` fits on one line in `maxW`. */
  const fitFs = (str, maxW, maxFs, weight) => Math.min(maxFs, maxW / Math.max(textW(str, 1, weight), 1e-6));

  function formatNum(v) {
    const n = num(v, NaN);
    if (!Number.isFinite(n)) return String(v).trim();
    const loc = state.currency === '₹' ? 'en-IN' : 'en-US';
    const whole = Math.abs(n % 1) < 1e-9;
    return n.toLocaleString(loc, { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 });
  }
  const breakdownValues = () => (state.fields.breakdown.on
    ? state.fields.breakdown.values.map((v) => num(v, NaN)).filter(Number.isFinite) : []);

  // ---------------------------------------------------------------- sticker drawing (local coords 0..w, 0..h)
  function isOn(k) {
    const f = state.fields[k];
    if (!f.on) return false;
    if (LOGO_KEYS.includes(k)) return !!f.value;
    if (k === 'breakdown') return breakdownValues().length > 0;
    return String(f.value ?? '').trim() !== '';
  }

  /*
   * Layout model: the sticker is a vertical stack of one-line "blocks", each given a
   * height in abstract units U. Unit weights set the visual hierarchy:
   *   logos 1.7  >  name 1.3 = MRP 1.3  >  detail rows 0.9  >  breakdown 0.75
   * U is solved so the stack exactly fills the sticker; every line then shrinks its
   * font further only if needed to stay on a single line.
   */
  const UNITS = { logos: 1.7, name: 1.3, detail: 0.9, mrp: 1.3, bd: 0.75 };
  const GAP = 0.2;       // gap between blocks, in units
  const BAND_PAD = 0.4;  // padding inside the MRP band, in units
  const DIVIDER_GAP = 0.35; // extra space around the header divider, in units

  function stickerSVG(uid) {
    const { w, h } = state.sticker;
    const r = clamp(state.sticker.r, 0, Math.min(w, h) / 2);
    const t = state.theme, F = state.fields;
    const pad = Math.max(Math.min(w, h) * 0.075, r * 0.45);
    const innerW = w - 2 * pad;
    const hasShop = isOn('shop'), hasBrand = isOn('brand'), hasName = isOn('name'), hasMrp = isOn('mrp');
    const bd = breakdownValues();
    const details = DETAIL_FIELDS.filter(([k]) => isOn(k)).map(([k, label]) => [label, String(F[k].value).trim()]);
    const hasLogos = hasShop || hasBrand;
    const bandLines = [];
    if (hasMrp) bandLines.push('mrp');
    if (bd.length) bandLines.push('bd');
    const hasBand = bandLines.length > 0;

    const o = [];
    const txt = (x, y, fs, content, attrs = '') =>
      `<text x="${r2(x)}" y="${r2(y)}" font-size="${r2(fs)}" font-family="${esc(FONT)}" ${attrs}>${content}</text>`;
    const baseline = (top, boxH, fs) => top + boxH / 2 + (fs * CAP) / 2;

    o.push(`<clipPath id="clip-${uid}"><rect width="${w}" height="${h}" rx="${r}" ry="${r}"/></clipPath>`);
    o.push(`<rect width="${w}" height="${h}" rx="${r}" ry="${r}" fill="${t.bg}"/>`);

    if (!hasLogos && !hasName && !details.length && !hasBand) {
      o.push(txt(w / 2, h / 2, Math.min(h * 0.12, w * 0.06), 'Tick a field to add it', `fill="${t.text}" fill-opacity="0.4" text-anchor="middle"`));
      return o.join('') + borderSVG(w, h, r, t);
    }

    // Band text sizes depend only on U, so compute the plan for 1 or 2 detail columns and keep the better one.
    const bandU = bandLines.reduce((a, k) => a + UNITS[k], 0) + GAP * Math.max(0, bandLines.length - 1);
    function plan(cols) {
      const blocks = [];
      if (hasLogos) blocks.push({ kind: 'logos' });
      if (hasName) blocks.push({ kind: 'name' });
      const rows = Math.ceil(details.length / cols);
      for (let i = 0; i < rows; i++) blocks.push({ kind: 'detail', row: i });
      blocks.forEach((b) => { b.u = UNITS[b.kind]; b.after = GAP; });
      // extra air around the divider between the header (logos / name) and the details
      const hdr = blocks.filter((b) => b.kind !== 'detail');
      if (hdr.length && details.length) hdr[hdr.length - 1].after = GAP + DIVIDER_GAP;
      const topU = blocks.reduce((a, b, i) => a + b.u + (i < blocks.length - 1 ? b.after : 0), 0);
      const bandTotalU = hasBand ? bandU + 2 * BAND_PAD : 0;
      const fixed = blocks.length ? pad + (hasBand ? pad * 0.6 : pad) : 0;
      const U = (h - fixed) / Math.max(topU + bandTotalU, 1e-6);
      // detail font: one size for all rows, single line each
      const colGap = pad * 1.2;
      const colW = (innerW - (cols - 1) * colGap) / cols;
      let dFs = UNITS.detail * U * 0.78;
      details.forEach(([l, v]) => { dFs = Math.min(dFs, colW / (textW(`${l}: `, 1, 400) + textW(v, 1, 600))); });
      return { blocks, U, cols, colW, colGap, dFs, bandTotalU, topU };
    }
    let P = plan(1);
    if (details.length >= 2) { const P2 = plan(2); if (P2.dFs > P.dFs * 1.2) P = P2; }
    const U = P.U;

    // name font (single line) — sets the ceiling for the detail rows so the hierarchy holds
    const name = hasName ? String(F.name.value).trim() : '';
    const nameFs = hasName ? fitFs(name, innerW, UNITS.name * U * 0.8, 700) : Infinity;
    const dFs = Math.min(P.dFs, nameFs * 0.85);

    // ---- top stack
    let y = P.blocks.length ? pad : 0;
    let dividerY = null;
    for (const b of P.blocks) {
      const boxH = b.u * U;
      if (b.kind === 'logos') {
        const both = hasShop && hasBrand;
        const maxW = both ? innerW * 0.46 : innerW * 0.6;
        const place = (key, alignRight) => {
          const aspect = F[key].aspect || 1;
          let lw = Math.min(boxH * aspect, maxW), lh = lw / aspect;
          if (lh > boxH) { lh = boxH; lw = lh * aspect; }
          const lx = alignRight ? w - pad - lw : pad;
          const ly = y + (boxH - lh) / 2;
          o.push(`<image href="${F[key].value}" xlink:href="${F[key].value}" x="${r2(lx)}" y="${r2(ly)}" width="${r2(lw)}" height="${r2(lh)}" preserveAspectRatio="xMidYMid meet"/>`);
        };
        if (hasShop) place('shop', false);
        if (hasBrand) place('brand', true);
      } else if (b.kind === 'name') {
        o.push(txt(pad, baseline(y, boxH, nameFs), nameFs, esc(name), `fill="${t.text}" font-weight="700"`));
      } else if (b.kind === 'detail') {
        for (let c = 0; c < P.cols; c++) {
          const d = details[b.row * P.cols + c];
          if (!d) continue;
          const x = pad + c * (P.colW + P.colGap);
          o.push(txt(x, baseline(y, boxH, dFs), dFs,
            `<tspan fill-opacity="0.65">${esc(d[0])}: </tspan><tspan font-weight="600">${esc(d[1])}</tspan>`,
            `fill="${t.text}"`));
        }
      }
      if (b.after > GAP) dividerY = y + boxH + (b.after * U) / 2;
      y += boxH + b.after * U;
    }

    // divider under the header (logos / name) when details follow
    if (dividerY !== null) {
      const ly = dividerY;
      o.push(`<line x1="${r2(pad)}" x2="${r2(w - pad)}" y1="${r2(ly)}" y2="${r2(ly)}" stroke="${t.accent}" stroke-opacity="0.55" stroke-width="${r2(clamp(Math.min(w, h) * 0.006, 0.15, 0.5))}" stroke-linecap="round"/>`);
    }

    // ---- MRP band, flush with the bottom edge
    if (hasBand) {
      const onlyBand = !P.blocks.length;
      const bandH = onlyBand ? h : P.bandTotalU * U;
      const bandTop = h - bandH;
      const ink = bestText(t.accent);
      o.push(`<g clip-path="url(#clip-${uid})"><rect x="0" y="${r2(bandTop)}" width="${w}" height="${r2(bandH)}" fill="${t.accent}"/></g>`);
      const linesH = bandU * U;
      let by = bandTop + (bandH - linesH) / 2;
      let mrpFs = Infinity;
      for (const k of bandLines) {
        const boxH = UNITS[k] * U;
        if (k === 'mrp') {
          const main = `MRP ${state.currency}${state.currency ? ' ' : ''}${formatNum(F.mrp.value)}${state.mrpUnit ? ' ' + state.mrpUnit : ''}`;
          const note = state.taxNote ? 'Incl. of all taxes' : '';
          const k2 = 0.5; // note size relative to MRP
          const unitW = textW(main, 1, 800) + (note ? textW(note, k2, 400) + 1.2 : 0); // ~1.2em gap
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

    return o.join('') + borderSVG(w, h, r, t);
  }

  function borderSVG(w, h, r, t) {
    if (!state.border) return '';
    const sw = clamp(Math.min(w, h) * 0.012, 0.25, 0.8);
    return `<rect x="${sw / 2}" y="${sw / 2}" width="${r2(w - sw)}" height="${r2(h - sw)}" rx="${r2(Math.max(0, r - sw / 2))}" fill="none" stroke="${t.accent}" stroke-width="${r2(sw)}"/>`;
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
      if (!best || n > best.n || (n === best.n && (mixed < best.mixed || (mixed === best.mixed && rot < best.rot))))
        best = { list, n, rot, mixed };
    };

    for (const [a, b, rA] of orients) {
      const other = orients.find((o) => o[2] !== rA);
      const full = fit(W, H, a, b);
      consider(grid(0, 0, W, H, a, b, rA));
      if (!other) continue;
      const [c, d, rB] = other;
      for (let k = 1; k < full.r; k++) {
        const used = k * (b + g);
        consider([...grid(0, 0, W, H, a, b, rA, k), ...grid(0, used, W, H - used, c, d, rB)]);
      }
      for (let k = 1; k < full.c; k++) {
        const used = k * (a + g);
        consider([...grid(0, 0, W, H, a, b, rA, Infinity, k), ...grid(used, 0, W - used, H, c, d, rB)]);
      }
    }

    const list = best ? best.list : [];
    if (list.length) {
      const maxX = Math.max(...list.map((p) => p.x + p.fw)), maxY = Math.max(...list.map((p) => p.y + p.fh));
      const dx = m + (W - maxX) / 2, dy = m + (H - maxY) / 2;
      list.forEach((p) => { p.x += dx; p.y += dy; });
    }
    return { list, n: list.length, rot: best ? best.rot : 0, W, H };
  }

  // ---------------------------------------------------------------- page / single SVG
  function pageSVG(places, idx, forScreen) {
    const { w, h, margin: m } = state.sticker;
    const uid = 'p' + idx;
    const r = clamp(state.sticker.r, 0, Math.min(w, h) / 2);
    const uses = places.map((p) => {
      const tr = p.rot ? `translate(${r2(p.x + h)} ${r2(p.y)}) rotate(90)` : `translate(${r2(p.x)} ${r2(p.y)})`;
      return `<use xlink:href="#stk-${uid}" href="#stk-${uid}" transform="${tr}"/>`;
    }).join('');
    const cuts = state.cutLines ? places.map((p) => {
      const ow = p.rot ? h : w, oh = p.rot ? w : h;
      return `<rect x="${r2(p.x)}" y="${r2(p.y)}" width="${ow}" height="${oh}" rx="${r}" fill="none" stroke="#9aa0a6" stroke-width="0.15" stroke-dasharray="1 0.8"/>`;
    }).join('') : '';
    const guide = forScreen
      ? `<rect class="screen-only" x="${m}" y="${m}" width="${A4.w - 2 * m}" height="${A4.h - 2 * m}" fill="none" stroke="#c7cbe8" stroke-width="0.3" stroke-dasharray="2 1.5"/>`
      : '';
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="210mm" height="297mm" viewBox="0 0 210 297">` +
      `<rect width="210" height="297" fill="#ffffff"/>${guide}` +
      `<defs><g id="stk-${uid}">${stickerSVG(uid)}</g></defs>${uses}${cuts}</svg>`;
  }

  function singleSVG(pxW, pxH, uid = 'single') {
    const { w, h } = state.sticker;
    if (!pxW) {
      const px = 4; // screen px per mm
      const scale = Math.min(1, 520 / (w * px), 260 / (h * px));
      pxW = w * px * scale; pxH = h * px * scale;
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${pxW}" height="${pxH}" viewBox="0 0 ${w} ${h}">${stickerSVG(uid)}</svg>`;
  }

  // ---------------------------------------------------------------- render
  let lastPages = [];
  function render() {
    const { w, h } = state.sticker;
    const lay = computeLayout();
    const perPage = lay.n;

    $('#single').innerHTML = singleSVG();

    let total = 0;
    const pages = [];
    if (perPage > 0) {
      if (state.qtyMode === 'fill') { total = perPage; pages.push(lay.list); }
      else {
        total = Math.max(1, Math.floor(state.copies));
        const nPages = Math.min(MAX_PAGES, Math.ceil(total / perPage));
        for (let i = 0; i < nPages; i++) pages.push(lay.list.slice(0, Math.min(perPage, total - i * perPage)));
      }
    }
    lastPages = pages;

    const pagesEl = $('#pages');
    if (!perPage) {
      pagesEl.innerHTML = `<div class="empty">The sticker (${w} × ${h} mm) doesn't fit inside the printable area (${r2(lay.W)} × ${r2(lay.H)} mm). Make it smaller or reduce the page margin.</div>`;
    } else {
      pagesEl.innerHTML = pages.map((pl, i) =>
        `<div class="sheet"><div class="cap"><span>A4 · page ${i + 1} of ${pages.length}</span><span>${pl.length} sticker${pl.length === 1 ? '' : 's'}</span></div>${pageSVG(pl, i, true)}</div>`).join('');
    }

    const used = perPage * w * h;
    const util = (used / (A4.w * A4.h)) * 100;
    const upright = perPage - lay.rot;
    const neededPages = state.qtyMode === 'count' && perPage ? Math.ceil(Math.max(1, state.copies) / perPage) : 1;
    const capped = neededPages > MAX_PAGES;
    $('#stats').innerHTML = [
      stat('Stickers / page', perPage, lay.rot ? `${upright} upright + ${lay.rot} rotated` : 'all upright'),
      `<div class="stat"><div class="k">Sheet used</div><div class="v">${util.toFixed(1)}%</div><div class="meter"><i style="width:${clamp(util, 0, 100)}%"></i></div></div>`,
      stat('Wastage', `${(100 - util).toFixed(1)}%`, `${((A4.w * A4.h - used) / 100).toFixed(0)} cm² unused`),
      stat('Pages', perPage ? (state.qtyMode === 'fill' ? 1 : Math.min(neededPages, MAX_PAGES)) : 0,
        state.qtyMode === 'fill' ? 'one full sheet' : (capped ? `capped at ${MAX_PAGES}` : `${total} stickers total`), capped),
    ].join('');

    renderContrast();
    renderBreakdownSum();
    save();
  }
  const stat = (k, v, s, warn) => `<div class="stat${warn ? ' warn' : ''}"><div class="k">${k}</div><div class="v">${v}</div><div class="s">${s}</div></div>`;

  function renderContrast() {
    const t = state.theme;
    const badge = (label, ratio, min) => {
      const cls = ratio >= 7 ? 'good' : ratio >= min ? 'ok' : 'bad';
      return `<span>${label} <span class="badge ${cls}">${ratio.toFixed(1)}:1</span></span>`;
    };
    $('#contrast').innerHTML = badge('Text on background', contrast(t.text, t.bg), 4.5) +
      badge('MRP band text', contrast(bestText(t.accent), t.accent), 4.5);
  }

  let raf = 0;
  const schedule = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(render); };

  // ---------------------------------------------------------------- price breakdown UI
  function renderBreakdownList() {
    const vals = state.fields.breakdown.values;
    $('#bd-list').innerHTML = vals.map((v, i) => `
      <div class="bd-item">
        <span class="plus">${i ? '+' : ''}</span>
        <input type="number" step="any" inputmode="decimal" data-i="${i}" value="${esc(v)}" placeholder="Value ${i + 1}" aria-label="Breakdown value ${i + 1}" />
        <button type="button" class="rm" data-i="${i}" title="Remove this value" aria-label="Remove value ${i + 1}">×</button>
      </div>`).join('');
  }
  function renderBreakdownSum() {
    const el = $('#bd-sum');
    const vals = state.fields.breakdown.values.map((v) => num(v, NaN)).filter(Number.isFinite);
    if (!vals.length) { el.textContent = ''; el.className = 'bd-sum'; return; }
    const sum = Math.round(vals.reduce((a, b) => a + b, 0) * 100) / 100;
    const mrp = num(state.fields.mrp.value, NaN);
    if (Number.isFinite(mrp) && Math.abs(sum - mrp) < 0.005) {
      el.className = 'bd-sum ok'; el.textContent = `Adds up to ${formatNum(sum)} ✓ matches MRP`;
    } else {
      el.className = 'bd-sum off';
      el.innerHTML = `Adds up to ${formatNum(sum)}${Number.isFinite(mrp) ? ` (MRP is ${formatNum(mrp)})` : ''} <button type="button" class="link" id="bd-use">Set MRP to ${formatNum(sum)}</button>`;
      $('#bd-use').disabled = !state.fields.breakdown.on || !state.fields.mrp.on;
    }
  }

  // ---------------------------------------------------------------- colours UI
  let applyTarget = 'bg';
  const activePalette = () => {
    const F = state.fields;
    const src = state.paletteSource;
    if (F[src] && F[src].value && F[src].palette.length) return F[src].palette;
    const other = LOGO_KEYS.find((k) => F[k].value && F[k].palette.length);
    return other ? F[other].palette : [];
  };
  function renderPaletteUI() {
    const F = state.fields;
    const avail = LOGO_KEYS.filter((k) => F[k].value && F[k].palette.length);
    if (avail.length && !avail.includes(state.paletteSource)) state.paletteSource = avail[0];
    $('#palette-source-wrap').classList.toggle('hidden', avail.length < 2);
    $$('#palette-source button').forEach((b) => b.classList.toggle('on', b.dataset.src === state.paletteSource));

    const pal = activePalette();
    $('#logo-colors-wrap').classList.toggle('hidden', !pal.length);
    $('#palette-hint').textContent = pal.length
      ? 'Themes below are generated from your logo colours. Pick one, or fine-tune with the custom pickers.'
      : 'Upload a shop or brand logo to get colour suggestions taken from it.';
    $('#logo-colors').innerHTML = pal.map((p) =>
      `<button type="button" class="swatch" style="background:${p.hex}" data-hex="${p.hex}" title="${p.hex} · ${(p.share * 100).toFixed(0)}% of logo"><small>${p.hex}</small></button>`).join('');

    $('#themes').innerHTML = buildThemes(pal).map((t) => `
      <button type="button" class="theme" data-theme='${JSON.stringify(t)}' title="${t.name}: background ${t.bg}, text ${t.text}, accent ${t.accent}">
        <div class="chip" style="background:${t.bg}">
          <div class="top" style="color:${t.text}">Aa</div>
          <div class="band" style="background:${t.accent};color:${bestText(t.accent)}">MRP</div>
        </div>
        <div class="name"><span>${t.name}</span></div>
      </button>`).join('');
    syncPickers();
  }

  function syncPickers() {
    $('#c-bg').value = state.theme.bg;
    $('#c-text').value = state.theme.text;
    $('#c-accent').value = state.theme.accent;
    $$('#themes .theme').forEach((el) => {
      const t = JSON.parse(el.dataset.theme);
      el.classList.toggle('active', t.bg === state.theme.bg && t.text === state.theme.text && t.accent === state.theme.accent);
    });
  }

  // ---------------------------------------------------------------- logo upload
  function handleLogo(file, key) {
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 800;
        const nw = img.naturalWidth || maxSide, nh = img.naturalHeight || maxSide;
        const sc = Math.min(1, maxSide / Math.max(nw, nh));
        const cw = Math.max(1, Math.round(nw * sc)), ch = Math.max(1, Math.round(nh * sc));
        const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
        cv.getContext('2d').drawImage(img, 0, 0, cw, ch);
        const trimmed = trimTransparent(cv);
        const f = state.fields[key];
        f.value = trimmed.toDataURL('image/png');
        f.aspect = trimmed.width / trimmed.height;
        f.on = true;
        const pImg = new Image();
        pImg.onload = () => {
          f.palette = extractPalette(pImg);
          state.paletteSource = key;
          renderPaletteUI(); syncForm(); schedule();
        };
        pImg.src = f.value;
      };
      img.onerror = () => alert('Could not read that image. Try a PNG, JPG or SVG file.');
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  /** Crop fully transparent borders so the logo uses its box well. */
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

  // ---------------------------------------------------------------- form wiring
  const TEXT_KEYS = ['name', 'mrp', 'code', 'size', 'surface', 'color'];
  function syncForm() {
    const F = state.fields;
    renderBreakdownList();
    for (const k of Object.keys(F)) {
      const row = $(`.field[data-field="${k}"]`);
      const on = !!F[k].on;
      $(`#en-${k}`).checked = on;
      row.classList.toggle('locked', !on);
      $$('input:not(.enable), select, button', row).forEach((el) => { el.disabled = !on; });
      if (TEXT_KEYS.includes(k)) $(`#f-${k}`).value = F[k].value ?? '';
    }
    for (const k of LOGO_KEYS) {
      $(`#${k}-thumb`).innerHTML = F[k].value ? `<img src="${F[k].value}" alt="${k} logo"/>` : '<span>No logo</span>';
      $(`#${k}-remove`).classList.toggle('hidden', !F[k].value);
    }

    $('#f-currency').value = state.currency;
    $('#f-mrp-unit').value = state.mrpUnit;
    $('#f-tax').checked = state.taxNote;
    const s = state.sticker;
    $('#s-w').value = s.w; $('#s-h').value = s.h; $('#s-r').value = s.r; $('#s-gap').value = s.gap; $('#s-margin').value = s.margin;
    $('#s-qtymode').value = state.qtyMode;
    $('#s-copies').value = state.copies;
    $('#s-copies').disabled = state.qtyMode === 'fill';
    $('#s-border').checked = state.border;
    $('#s-cut').checked = state.cutLines;
    $('#s-rotate').checked = state.allowRotate;
    renderBreakdownSum();
  }

  function bind() {
    for (const k of Object.keys(state.fields)) {
      $(`#en-${k}`).addEventListener('change', (e) => { state.fields[k].on = e.target.checked; syncForm(); schedule(); });
      if (TEXT_KEYS.includes(k)) $(`#f-${k}`).addEventListener('input', (e) => { state.fields[k].value = e.target.value; schedule(); });
    }

    // logos
    for (const k of LOGO_KEYS) {
      $(`#f-${k}`).addEventListener('change', (e) => { handleLogo(e.target.files[0], k); e.target.value = ''; });
      $(`#${k}-remove`).addEventListener('click', () => {
        Object.assign(state.fields[k], { value: null, palette: [], aspect: 1 });
        renderPaletteUI(); syncForm(); schedule();
      });
      const row = $(`.field[data-field="${k}"]`);
      row.addEventListener('dragover', (e) => { if (state.fields[k].on) e.preventDefault(); });
      row.addEventListener('drop', (e) => { e.preventDefault(); if (state.fields[k].on) handleLogo(e.dataTransfer.files[0], k); });
    }

    // price breakdown
    const bdVals = () => state.fields.breakdown.values;
    $('#bd-add').addEventListener('click', () => {
      bdVals().push(''); renderBreakdownList(); schedule();
      const inputs = $$('#bd-list input'); inputs[inputs.length - 1].focus();
    });
    $('#bd-list').addEventListener('input', (e) => {
      if (e.target.matches('input')) { bdVals()[+e.target.dataset.i] = e.target.value; schedule(); }
    });
    $('#bd-list').addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.matches('input')) { e.preventDefault(); $('#bd-add').click(); }
    });
    $('#bd-list').addEventListener('click', (e) => {
      const b = e.target.closest('.rm'); if (!b) return;
      bdVals().splice(+b.dataset.i, 1); renderBreakdownList(); schedule();
    });
    $('#bd-sum').addEventListener('click', (e) => {
      if (e.target.id !== 'bd-use') return;
      const sum = breakdownValues().reduce((a, b) => a + b, 0);
      state.fields.mrp.value = String(Math.round(sum * 100) / 100); syncForm(); schedule();
    });

    $('#f-currency').addEventListener('change', (e) => { state.currency = e.target.value; schedule(); });
    $('#f-mrp-unit').addEventListener('change', (e) => { state.mrpUnit = e.target.value; schedule(); });
    $('#f-tax').addEventListener('change', (e) => { state.taxNote = e.target.checked; schedule(); });

    // sheet setup
    const dims = { 's-w': ['w', 10, 200], 's-h': ['h', 10, 287], 's-r': ['r', 0, 50], 's-gap': ['gap', 0, 20], 's-margin': ['margin', 0, 30] };
    for (const [id, [key, lo, hi]] of Object.entries(dims)) {
      const el = $('#' + id);
      el.addEventListener('input', () => { const v = num(el.value, NaN); if (Number.isFinite(v)) { state.sticker[key] = clamp(v, lo, hi); schedule(); } });
      el.addEventListener('change', () => { el.value = state.sticker[key]; });
    }
    $('#s-qtymode').addEventListener('change', (e) => { state.qtyMode = e.target.value; syncForm(); schedule(); });
    $('#s-copies').addEventListener('input', (e) => { const v = num(e.target.value, NaN); if (v >= 1) { state.copies = Math.min(2000, Math.floor(v)); schedule(); } });
    $('#s-border').addEventListener('change', (e) => { state.border = e.target.checked; schedule(); });
    $('#s-cut').addEventListener('change', (e) => { state.cutLines = e.target.checked; schedule(); });
    $('#s-rotate').addEventListener('change', (e) => { state.allowRotate = e.target.checked; schedule(); });
    $$('.presets button').forEach((b) => b.addEventListener('click', () => {
      const [w, h] = b.dataset.preset.split('x').map(Number);
      state.sticker.w = w; state.sticker.h = h; syncForm(); schedule();
    }));

    // colours
    $$('#palette-source button').forEach((b) => b.addEventListener('click', () => { state.paletteSource = b.dataset.src; renderPaletteUI(); save(); }));
    $$('#apply-target button').forEach((b) => b.addEventListener('click', () => {
      applyTarget = b.dataset.target;
      $$('#apply-target button').forEach((x) => x.classList.toggle('on', x === b));
    }));
    $('#logo-colors').addEventListener('click', (e) => {
      const sw = e.target.closest('.swatch'); if (!sw) return;
      state.theme[applyTarget] = sw.dataset.hex; syncPickers(); schedule();
    });
    $('#themes').addEventListener('click', (e) => {
      const el = e.target.closest('.theme'); if (!el) return;
      const t = JSON.parse(el.dataset.theme);
      state.theme = { bg: t.bg, text: t.text, accent: t.accent }; syncPickers(); schedule();
    });
    [['#c-bg', 'bg'], ['#c-text', 'text'], ['#c-accent', 'accent']].forEach(([id, key]) =>
      $(id).addEventListener('input', (e) => { state.theme[key] = e.target.value; syncPickers(); schedule(); }));

    // actions
    $('#btn-print').addEventListener('click', () => { render(); window.print(); });
    $('#btn-svg').addEventListener('click', downloadSVG);
    $('#btn-png').addEventListener('click', downloadPNG);
    $('#btn-single-pdf').addEventListener('click', downloadSinglePDF);
    $('#btn-reset').addEventListener('click', () => {
      if (!confirm('Reset all fields, colours and settings to defaults?')) return;
      state = clone(DEFAULTS); syncForm(); renderPaletteUI(); render();
    });
  }

  // ---------------------------------------------------------------- export
  function fileBase() {
    const n = (state.fields.name.on && state.fields.name.value) || 'stickers';
    return n.trim().replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'stickers';
  }
  function triggerDownload(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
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
  function downloadSVG() {
    if (!lastPages.length) return;
    lastPages.forEach((pl, i) => {
      const svg = '<?xml version="1.0" encoding="UTF-8"?>\n' + pageSVG(pl, i, false);
      const suffix = lastPages.length > 1 ? `-page${i + 1}` : '';
      triggerDownload(new Blob([svg], { type: 'image/svg+xml' }), `${fileBase()}-A4${suffix}.svg`);
    });
  }
  async function downloadPNG() {
    if (!lastPages.length) return;
    const DPI = 300, pxW = Math.round((A4.w / 25.4) * DPI), pxH = Math.round((A4.h / 25.4) * DPI);
    for (let i = 0; i < lastPages.length; i++) {
      try {
        const cv = await svgToCanvas(pageSVG(lastPages[i], i, false), pxW, pxH);
        const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
        const suffix = lastPages.length > 1 ? `-page${i + 1}` : '';
        triggerDownload(blob, `${fileBase()}-A4${suffix}.png`);
      } catch { alert('PNG export failed in this browser. Use Download SVG or Print / Save PDF instead.'); break; }
    }
  }

  /** One-page PDF exactly the size of one sticker, holding a 600 dpi image of it. */
  async function downloadSinglePDF() {
    const { w, h } = state.sticker;
    const dpi = Math.min(600, 6000 / (Math.max(w, h) / 25.4));
    const pxW = Math.round((w / 25.4) * dpi), pxH = Math.round((h / 25.4) * dpi);
    try {
      const cv = await svgToCanvas(singleSVG(pxW, pxH, 'pdf'), pxW, pxH);
      const jpg = await new Promise((res) => cv.toBlob(res, 'image/jpeg', 0.95));
      const bytes = new Uint8Array(await jpg.arrayBuffer());
      const pt = (mm) => (mm * 72) / 25.4;
      triggerDownload(buildImagePDF(bytes, pxW, pxH, pt(w), pt(h)), `${fileBase()}-sticker.pdf`);
    } catch { alert('PDF export failed in this browser.'); }
  }

  /** Minimal PDF 1.4 writer: one page, one full-bleed JPEG. */
  function buildImagePDF(jpeg, iw, ih, pw, ph) {
    const enc = new TextEncoder();
    const parts = []; const offs = []; let len = 0;
    const push = (x) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); len += b.length; };
    const obj = (n, write) => { offs[n] = len; push(`${n} 0 obj\n`); write(); push('\nendobj\n'); };
    const f = (n) => n.toFixed(3);
    push('%PDF-1.4\n');
    push(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
    obj(1, () => push('<< /Type /Catalog /Pages 2 0 R >>'));
    obj(2, () => push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'));
    obj(3, () => push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${f(pw)} ${f(ph)}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`));
    obj(4, () => {
      push(`<< /Type /XObject /Subtype /Image /Width ${iw} /Height ${ih} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`);
      push(jpeg); push('\nendstream');
    });
    const content = `q ${f(pw)} 0 0 ${f(ph)} 0 0 cm /Im0 Do Q`;
    obj(5, () => push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`));
    const xref = len;
    push(`xref\n0 6\n0000000000 65535 f \n${[1, 2, 3, 4, 5].map((n) => `${String(offs[n]).padStart(10, '0')} 00000 n \n`).join('')}`);
    push(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(parts, { type: 'application/pdf' });
  }

  // ---------------------------------------------------------------- boot
  bind();
  syncForm();
  renderPaletteUI();
  render();
})();
