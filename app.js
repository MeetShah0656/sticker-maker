/* Sticker Maker — rounded-rectangle product stickers packed on A4.
   No dependencies. All geometry is in millimetres. */
(() => {
  'use strict';

  const FONT = "'Segoe UI', 'Helvetica Neue', Arial, sans-serif";
  const A4 = { w: 210, h: 297 };
  const STORE_KEY = 'sticker-maker-v1';
  const MAX_PAGES = 50;
  const DETAIL_FIELDS = [['code', 'Code'], ['size', 'Size'], ['surface', 'Surface'], ['color', 'Color']];

  const DEFAULTS = {
    fields: {
      name:    { on: true,  value: 'Statuario Marble' },
      brand:   { on: true,  value: null, aspect: 1 },
      mrp:     { on: true,  value: '1250' },
      code:    { on: true,  value: 'SM-6012' },
      size:    { on: true,  value: '600 x 1200 mm' },
      surface: { on: true,  value: 'High Gloss' },
      color:   { on: false, value: 'White' },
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
    palette: [],
    themeId: null,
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
      const s = Object.assign(clone(DEFAULTS), saved);
      s.fields = Object.assign(clone(DEFAULTS.fields), saved.fields || {});
      s.sticker = Object.assign(clone(DEFAULTS.sticker), saved.sticker || {});
      s.theme = Object.assign(clone(DEFAULTS.theme), saved.theme || {});
      return s;
    } catch { return clone(DEFAULTS); }
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }
    catch { // logo too big for storage: keep everything else
      try { const s = clone(state); s.fields.brand.value = null; localStorage.setItem(STORE_KEY, JSON.stringify(s)); } catch {}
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
  const saturation = (hex) => { const [r, g, b] = hexToRgb(hex); const mx = Math.max(r, g, b), mn = Math.min(r, g, b); return mx === 0 ? 0 : (mx - mn) / mx; };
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

    // deterministic k-means++ seeding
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
    let assign = new Array(px.length).fill(0);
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
    let cl = cents.map((c, j) => ({ hex: rgbToHex(c), rgb: c, n: counts[j] })).filter((c) => c.n / px.length >= 0.01);
    cl.sort((a, b) => b.n - a.n);
    // merge near-duplicates
    const out = [];
    for (const c of cl) {
      const twin = out.find((o) => d2(o.rgb, c.rgb) < 32 ** 2);
      if (twin) twin.n += c.n; else out.push(c);
    }
    return out.map((c) => ({ hex: c.hex, share: c.n / px.length }));
  }

  /** Build sticker themes (bg / text / accent) from the logo colours. */
  function buildThemes(palette) {
    const hexes = palette.map((p) => p.hex);
    const chroma = hexes.filter((h) => !isNeutral(h)).sort((a, b) => saturation(b) - saturation(a) || 0);
    // keep logo's dominance order for chroma, but prefer saturated among top colours
    const ordered = hexes.filter((h) => !isNeutral(h));
    const main = ordered[0] || chroma[0] || hexes[0] || '#4f46e5';
    const second = ordered.find((h) => h !== main && contrast(h, main) > 1.6) || null;
    const themes = [];
    const add = (id, name, bg, text, accent) => {
      if (themes.some((t) => t.bg === bg && t.text === text && t.accent === accent)) return;
      themes.push({ id, name, bg, text, accent });
    };

    add('clean', 'Clean', '#ffffff', '#1d1d1f', towardContrast(main, '#ffffff', 3));
    add('soft', 'Soft', mix(main, '#ffffff', 0.88), towardContrast(main, mix(main, '#ffffff', 0.88), 7), towardContrast(main, mix(main, '#ffffff', 0.88), 3));
    {
      const bg = main, text = bestText(bg);
      let accent = second && contrast(second, bg) >= 2.2 ? second : towardContrast(text === '#ffffff' ? mix(bg, '#000', 0.45) : mix(bg, '#fff', 0.6), bg, 2.2);
      add('bold', 'Bold', bg, text, accent);
    }
    {
      const bg = mix(main, '#0b0b10', 0.78);
      add('dark', 'Dark', bg, '#ffffff', towardContrast(main, bg, 3));
    }
    if (second) {
      add('duo', 'Duo', '#ffffff', towardContrast(main, '#ffffff', 7), towardContrast(second, '#ffffff', 3));
      const bg2 = mix(second, '#ffffff', 0.86);
      add('soft2', 'Soft 2', bg2, towardContrast(main, bg2, 7), towardContrast(second, bg2, 3));
    }
    const third = ordered.find((h) => h !== main && h !== second);
    if (third) { const bg = third; add('bold2', 'Bold 2', bg, bestText(bg), towardContrast(main, bg, 2.2)); }
    add('mono', 'Mono', '#ffffff', '#111111', '#111111');
    return themes.slice(0, 8);
  }

  // ---------------------------------------------------------------- text measuring
  const mctx = document.createElement('canvas').getContext('2d');
  function textW(str, size, weight = 400) { mctx.font = `${weight} 100px ${FONT}`; return (mctx.measureText(str).width * size) / 100; }

  function formatMoney(v) {
    const n = num(v, NaN);
    if (!Number.isFinite(n)) return String(v).trim();
    const loc = state.currency === '₹' ? 'en-IN' : 'en-US';
    const whole = Math.abs(n % 1) < 1e-9;
    return n.toLocaleString(loc, { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: 2 });
  }

  // ---------------------------------------------------------------- sticker drawing (local coords 0..w, 0..h)
  function isOn(k) {
    const f = state.fields[k];
    if (!f.on) return false;
    return k === 'brand' ? !!f.value : String(f.value ?? '').trim() !== '';
  }

  function stickerSVG(uid) {
    const { w, h } = state.sticker;
    const r = clamp(state.sticker.r, 0, Math.min(w, h) / 2);
    const t = state.theme;
    const F = state.fields;
    const pad = Math.min(w, h) * 0.08;
    const innerW = w - 2 * pad;
    const hasLogo = isOn('brand'), hasName = isOn('name'), hasMrp = isOn('mrp');
    const details = DETAIL_FIELDS.filter(([k]) => isOn(k)).map(([k, label]) => [label, String(F[k].value).trim()]);
    const hasHeader = hasLogo || hasName;
    const other = hasHeader || details.length;
    const o = [];
    const txt = (x, y, size, content, attrs = '') =>
      `<text x="${r2(x)}" y="${r2(y)}" font-size="${r2(size)}" font-family="${esc(FONT)}" dominant-baseline="central" ${attrs}>${content}</text>`;

    o.push(`<clipPath id="clip-${uid}"><rect width="${w}" height="${h}" rx="${r}" ry="${r}"/></clipPath>`);
    o.push(`<rect width="${w}" height="${h}" rx="${r}" ry="${r}" fill="${t.bg}"/>`);

    // --- MRP band along the bottom edge
    let bandH = 0;
    if (hasMrp) {
      bandH = other ? clamp(h * 0.22, 4, h * 0.4) : h;
      const accentText = bestText(t.accent);
      o.push(`<g clip-path="url(#clip-${uid})"><rect x="0" y="${r2(h - bandH)}" width="${w}" height="${r2(bandH)}" fill="${t.accent}"/></g>`);
      const main = `MRP ${state.currency}${state.currency ? ' ' : ''}${formatMoney(F.mrp.value)}${state.mrpUnit ? ' ' + state.mrpUnit : ''}`;
      const note = state.taxNote ? 'Incl. of all taxes' : '';
      const bandPad = Math.max(pad, r * 0.6);
      const avail = w - 2 * bandPad;
      const k = 0.55; // note size relative to main
      const unitW = textW(main, 1, 800) + (note ? textW('  ' + note, k, 400) : 0);
      const fs = Math.min(bandH * (other ? 0.58 : 0.34), avail / unitW);
      const cy = h - bandH / 2;
      if (note) {
        o.push(txt(bandPad, cy, fs, `<tspan font-weight="800">${esc(main)}</tspan>`, `fill="${accentText}"`));
        o.push(txt(w - bandPad, cy, fs * k, esc(note), `fill="${accentText}" fill-opacity="0.85" text-anchor="end"`));
      } else {
        o.push(txt(bandPad, cy, fs, esc(main), `fill="${accentText}" font-weight="800"`));
      }
    }

    // --- content area above the band
    const top = pad;
    const bottom = hasMrp ? h - bandH - pad * 0.7 : h - pad;
    const areaH = bottom - top;
    if (areaH > 1 && other) {
      const gapY = hasHeader && details.length ? Math.max(areaH * 0.07, 0.8) : 0;
      const headerH = hasHeader ? (details.length ? areaH * (details.length > 2 ? 0.40 : 0.46) : areaH) : 0;
      const dTop = top + headerH + gapY;
      const dH = bottom - dTop;

      // header: logo + name
      if (hasHeader) {
        let nameX = pad, nameW = innerW;
        if (hasLogo) {
          const aspect = F.brand.aspect || 1;
          const maxLW = hasName ? innerW * 0.42 : innerW;
          let lw = Math.min(headerH * aspect, maxLW), lh = lw / aspect;
          if (lh > headerH) { lh = headerH; lw = lh * aspect; }
          const ly = top + (headerH - lh) / 2;
          o.push(`<image href="${F.brand.value}" xlink:href="${F.brand.value}" x="${r2(pad)}" y="${r2(ly)}" width="${r2(lw)}" height="${r2(lh)}" preserveAspectRatio="xMidYMid meet"/>`);
          nameX = pad + lw + pad * 0.9;
          nameW = innerW - lw - pad * 0.9;
        }
        if (hasName && nameW > 2) {
          const name = String(F.name.value).trim();
          let fs = Math.min(headerH * 0.6, nameW / textW(name, 1, 700));
          let lines = [name];
          const words = name.split(/\s+/);
          if (fs < headerH * 0.34 && words.length > 1) {
            // try the most balanced two-line split
            let best = null;
            for (let i = 1; i < words.length; i++) {
              const a = words.slice(0, i).join(' '), b = words.slice(i).join(' ');
              const m = Math.max(textW(a, 1, 700), textW(b, 1, 700));
              if (!best || m < best.m) best = { a, b, m };
            }
            const fs2 = Math.min(headerH * 0.4, nameW / best.m);
            if (fs2 > fs) { fs = fs2; lines = [best.a, best.b]; }
          }
          const lh = fs * 1.12;
          const startY = top + headerH / 2 - (lh * (lines.length - 1)) / 2;
          lines.forEach((ln, i) =>
            o.push(txt(nameX, startY + i * lh, fs, esc(ln), `fill="${t.text}" font-weight="700"`)));
        }
      }

      // divider
      if (hasHeader && details.length) {
        const y = top + headerH + gapY / 2;
        o.push(`<line x1="${r2(pad)}" x2="${r2(w - pad)}" y1="${r2(y)}" y2="${r2(y)}" stroke="${t.accent}" stroke-width="${r2(Math.max(0.2, Math.min(w, h) * 0.008))}" stroke-linecap="round"/>`);
      }

      // details rows
      if (details.length && dH > 0.5) {
        const cols = details.length >= 3 && w >= h * 1.25 ? 2 : 1;
        const rows = Math.ceil(details.length / cols);
        const colGap = pad;
        const colW = (innerW - (cols - 1) * colGap) / cols;
        const rowH = dH / rows;
        let fs = rowH * 0.62;
        details.forEach(([l, v]) => { fs = Math.min(fs, colW / (textW(l + ': ', 1, 400) + textW(v, 1, 700))); });
        details.forEach(([l, v], i) => {
          const col = cols === 2 ? i % 2 : 0;
          const row = cols === 2 ? Math.floor(i / 2) : i;
          const x = pad + col * (colW + colGap);
          const y = dTop + rowH * (row + 0.5);
          o.push(txt(x, y, fs,
            `<tspan fill-opacity="0.72">${esc(l)}: </tspan><tspan font-weight="700">${esc(v)}</tspan>`,
            `fill="${t.text}"`));
        });
      }
    }

    if (!other && !hasMrp) {
      o.push(txt(w / 2, h / 2, Math.min(h * 0.12, w * 0.06), 'Tick a field to add it', `fill="${t.text}" fill-opacity="0.4" text-anchor="middle"`));
    }

    if (state.border) {
      const sw = clamp(Math.min(w, h) * 0.012, 0.25, 0.8);
      o.push(`<rect x="${sw / 2}" y="${sw / 2}" width="${r2(w - sw)}" height="${r2(h - sw)}" rx="${r2(Math.max(0, r - sw / 2))}" fill="none" stroke="${t.accent}" stroke-width="${r2(sw)}"/>`);
    }
    return o.join('');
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
    const consider = (list, label) => {
      const n = list.length, rot = list.filter((p) => p.rot).length;
      const mixed = rot > 0 && rot < n;
      if (!best || n > best.n || (n === best.n && (mixed < best.mixed || (mixed === best.mixed && rot < best.rot))))
        best = { list, n, rot, mixed, label };
    };

    for (const [a, b, rA] of orients) {
      const other = orients.find((o) => o[2] !== rA);
      const full = fit(W, H, a, b);
      consider(grid(0, 0, W, H, a, b, rA), rA ? 'rotated' : 'upright');
      if (!other) continue;
      const [c, d, rB] = other;
      // rows of A on top, rest filled with B
      for (let k = 1; k < full.r; k++) {
        const used = k * (b + g);
        consider([...grid(0, 0, W, H, a, b, rA, k), ...grid(0, used, W, H - used, c, d, rB)], 'mixed');
      }
      // columns of A on the left, rest filled with B
      for (let k = 1; k < full.c; k++) {
        const used = k * (a + g);
        consider([...grid(0, 0, W, H, a, b, rA, Infinity, k), ...grid(used, 0, W - used, H, c, d, rB)], 'mixed');
      }
    }

    // centre the block on the printable area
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

  function singleSVG() {
    const { w, h } = state.sticker;
    const px = 4; // screen px per mm
    const scale = Math.min(1, 520 / (w * px), 260 / (h * px));
    return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${w * px * scale}" height="${h * px * scale}" viewBox="0 0 ${w} ${h}">${stickerSVG('single')}</svg>`;
  }

  // ---------------------------------------------------------------- render
  let lastPages = [];
  function render() {
    const { w, h } = state.sticker;
    const lay = computeLayout();
    const perPage = lay.n;

    $('#single').innerHTML = singleSVG();

    let total = 0, pages = [];
    if (perPage > 0) {
      if (state.qtyMode === 'fill') { total = perPage; pages = [lay.list]; }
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

    // stats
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

  // ---------------------------------------------------------------- colours UI
  let applyTarget = 'bg';
  function renderPaletteUI() {
    const pal = state.palette || [];
    const wrap = $('#logo-colors-wrap');
    wrap.classList.toggle('hidden', !pal.length);
    $('#palette-hint').textContent = pal.length
      ? 'Themes below are generated from your logo colours. Pick one, or fine-tune with the custom pickers.'
      : 'Upload a brand logo to get colour suggestions taken from it.';
    $('#logo-colors').innerHTML = pal.map((p) =>
      `<button type="button" class="swatch" style="background:${p.hex}" data-hex="${p.hex}" title="${p.hex} · ${(p.share * 100).toFixed(0)}% of logo"><small>${p.hex}</small></button>`).join('');

    const themes = buildThemes(pal);
    $('#themes').innerHTML = themes.map((t) => {
      const active = t.bg === state.theme.bg && t.text === state.theme.text && t.accent === state.theme.accent;
      return `<button type="button" class="theme${active ? ' active' : ''}" data-theme='${JSON.stringify(t)}' title="${t.name}: background ${t.bg}, text ${t.text}, accent ${t.accent}">
        <div class="chip" style="background:${t.bg}">
          <div class="top" style="color:${t.text}">Aa</div>
          <div class="band" style="background:${t.accent};color:${bestText(t.accent)}">MRP</div>
        </div>
        <div class="name"><span>${t.name}</span></div>
      </button>`;
    }).join('');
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
  function handleLogo(file) {
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        // normalise: downscale large logos to keep the page and saved state light
        const maxSide = 800;
        const sc = Math.min(1, maxSide / Math.max(img.naturalWidth || maxSide, img.naturalHeight || maxSide));
        const cw = Math.max(1, Math.round((img.naturalWidth || maxSide) * sc));
        const ch = Math.max(1, Math.round((img.naturalHeight || maxSide) * sc));
        const cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
        cv.getContext('2d').drawImage(img, 0, 0, cw, ch);
        const trimmed = trimTransparent(cv);
        state.fields.brand.value = trimmed.toDataURL('image/png');
        state.fields.brand.aspect = trimmed.width / trimmed.height;
        state.fields.brand.on = true;
        const pImg = new Image();
        pImg.onload = () => {
          state.palette = extractPalette(pImg);
          const themes = buildThemes(state.palette);
          // auto-apply the first logo-based theme that uses the logo colour
          const pick = themes.find((t) => t.id === 'clean') || themes[0];
          if (pick) state.theme = { bg: pick.bg, text: pick.text, accent: pick.accent };
          renderPaletteUI(); syncForm(); syncPickers(); schedule();
        };
        pImg.src = state.fields.brand.value;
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
  function syncForm() {
    const F = state.fields;
    for (const k of Object.keys(F)) {
      const row = $(`.field[data-field="${k}"]`);
      const on = !!F[k].on;
      $(`#en-${k}`).checked = on;
      row.classList.toggle('locked', !on);
      $$('input:not(.enable), select, button', row).forEach((el) => { el.disabled = !on; });
      if (k !== 'brand') $(`#f-${k}`).value = F[k].value ?? '';
    }
    const thumb = $('#logo-thumb');
    thumb.innerHTML = F.brand.value ? `<img src="${F.brand.value}" alt="Brand logo"/>` : '<span>No logo</span>';
    $('#logo-remove').classList.toggle('hidden', !F.brand.value);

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
  }

  function bind() {
    // enable / lock checkboxes
    for (const k of Object.keys(state.fields)) {
      $(`#en-${k}`).addEventListener('change', (e) => { state.fields[k].on = e.target.checked; syncForm(); schedule(); });
      if (k !== 'brand') $(`#f-${k}`).addEventListener('input', (e) => { state.fields[k].value = e.target.value; schedule(); });
    }
    $('#f-brand').addEventListener('change', (e) => { handleLogo(e.target.files[0]); e.target.value = ''; });
    $('#logo-remove').addEventListener('click', () => {
      state.fields.brand.value = null; state.palette = [];
      renderPaletteUI(); syncForm(); syncPickers(); schedule();
    });
    // drag & drop a logo onto the brand row
    const brandRow = $('.field[data-field="brand"]');
    brandRow.addEventListener('dragover', (e) => { if (state.fields.brand.on) e.preventDefault(); });
    brandRow.addEventListener('drop', (e) => { e.preventDefault(); if (state.fields.brand.on) handleLogo(e.dataTransfer.files[0]); });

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
    $('#btn-reset').addEventListener('click', () => {
      if (!confirm('Reset all fields, colours and settings to defaults?')) return;
      state = clone(DEFAULTS); renderPaletteUI(); syncForm(); syncPickers(); render();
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
      const svg = pageSVG(lastPages[i], i, false);
      const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
      try {
        const img = await new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = rej; im.src = url; });
        const cv = document.createElement('canvas'); cv.width = pxW; cv.height = pxH;
        const ctx = cv.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, pxW, pxH);
        ctx.drawImage(img, 0, 0, pxW, pxH);
        const blob = await new Promise((res) => cv.toBlob(res, 'image/png'));
        const suffix = lastPages.length > 1 ? `-page${i + 1}` : '';
        triggerDownload(blob, `${fileBase()}-A4${suffix}.png`);
      } catch { alert('PNG export failed in this browser. Use Download SVG or Print / Save PDF instead.'); break; }
      finally { URL.revokeObjectURL(url); }
    }
  }

  // ---------------------------------------------------------------- boot
  bind();
  syncForm();
  renderPaletteUI();
  syncPickers();
  render();
})();
