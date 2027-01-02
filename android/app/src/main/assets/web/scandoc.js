/*
 * Obróbka zdjęcia dokumentu: znalezienie kartki, wyprostowanie perspektywy i poprawa czytelności.
 * Same obliczenia na pikselach (bez interfejsu); współrzędne rogów to ułamki szerokości i wysokości
 * zdjęcia w kolejności: lewy górny, prawy górny, prawy dolny, lewy dolny.
 */
'use strict';

const ScanDoc = {
  FULL: [[0, 0], [1, 0], [1, 1], [0, 1]],

  /**
   * Szuka czworokąta kartki na małym obrazie (dłuższy bok ok. 320 px). Zwraca rogi albo null.
   * careful – więcej możliwych krawędzi (wzorzysty obrus); wolniej, więc nie w podglądzie na żywo.
   */
  detect({ data, width: w, height: ht }, careful = false) {
    const n = w * ht;
    // rozmycie usuwa drobny druk, zostają długie krawędzie
    const ch = [0, 1, 2].map((c) => {
      const a = new Float32Array(n);
      for (let i = 0; i < n; i++) a[i] = data[i * 4 + c];
      return this.blur(this.blur(a, w, ht, 1), w, ht, 1);
    });
    const mag = new Float32Array(n), gx = new Float32Array(n), gy = new Float32Array(n);
    const lum = new Float32Array(n);
    for (let i = 0; i < n; i++) lum[i] = (ch[0][i] * 3 + ch[1][i] * 6 + ch[2][i]) / 10;
    for (let y = 1; y < ht - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        for (const a of ch) { // najsilniejszy kanał – biała kartka na jasnym blacie różni się barwą
          const dx = a[i + 1 - w] + 2 * a[i + 1] + a[i + 1 + w] - a[i - 1 - w] - 2 * a[i - 1] - a[i - 1 + w];
          const dy = a[i + w - 1] + 2 * a[i + w] + a[i + w + 1] - a[i - w - 1] - 2 * a[i - w] - a[i - w + 1];
          const m = Math.hypot(dx, dy);
          if (m > mag[i]) { mag[i] = m; gx[i] = dx; gy[i] = dy; }
        }
      }
    }
    // zostają tylko grzbiety krawędzi
    const edge = new Float32Array(n);
    let count = 0, sum = 0;
    for (let y = 2; y < ht - 2; y++) {
      for (let x = 2; x < w - 2; x++) {
        const i = y * w + x, m = mag[i];
        if (m < 12) continue;
        const sx = Math.round(gx[i] / m), sy = Math.round(gy[i] / m), j = sy * w + sx;
        if (m >= mag[i + j] && m >= mag[i - j]) { edge[i] = m; count++; sum += m; }
      }
    }
    if (count < 60) return null;
    const mean = sum / count;

    // proste (transformata Hougha): każdy punkt głosuje na kierunki bliskie swojemu gradientowi
    const T = 180, R = Math.ceil(Math.hypot(w, ht)), cos = [], sin = [];
    for (let t = 0; t < T; t++) { cos.push(Math.cos(t * Math.PI / T)); sin.push(Math.sin(t * Math.PI / T)); }
    const acc = new Float32Array(T * (2 * R + 1));
    for (let y = 0; y < ht; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (!edge[i]) continue;
        const t0 = Math.round(Math.atan2(gy[i], gx[i]) * T / Math.PI);
        const v = 0.4 + 0.6 * Math.min(1, edge[i] / (2 * mean));
        for (let k = -4; k <= 4; k++) {
          const t = ((t0 + k) % T + T) % T;
          acc[t * (2 * R + 1) + R + Math.round(x * cos[t] + y * sin[t])] += v;
        }
      }
    }
    const lines = { h: [], v: [] };
    for (const [key, ok] of [['h', (t) => t > 45 && t < 135], ['v', (t) => t <= 45 || t >= 135]]) {
      const a = [];
      for (let t = 0; t < T; t++) {
        if (!ok(t)) continue;
        for (let r = 0; r <= 2 * R; r++) {
          const v = acc[t * (2 * R + 1) + r];
          if (v > Math.min(w, ht) * (careful ? 0.08 : 0.12)) a.push([v, t, r - R]);
        }
      }
      a.sort((p, q) => q[0] - p[0]);
      for (const l of a) {
        if (lines[key].length >= (careful ? 26 : 14)) break;
        const same = lines[key].some((m) => {
          let dt = Math.abs(m[1] - l[1]), r = l[2];
          if (dt > T / 2) { dt = T - dt; r = -r; }
          return dt < 7 && Math.abs(m[2] - r) < 7;
        });
        if (!same) lines[key].push(l);
      }
    }
    // kartka wychodząca poza kadr: jej bokiem jest brzeg zdjęcia (czwarty element – „to nie jest krawędź”)
    lines.h.push([0, T / 2, 1, true], [0, T / 2, ht - 2, true]);
    lines.v.push([0, 0, 1, true], [0, 0, w - 2, true]);

    // jasność bez drobnego druku: najjaśniejszy punkt w pobliżu (w środku strony to papier, na wzorzystym obrusie bywa różnie)
    const top = this.brightest(lum, w, ht, 3);
    const median = (a) => a.sort((p, q) => p - q)[a.length >> 1];
    /** Jaka część wnętrza wygląda jak papier: jasna i gładka. Cień na kartce jest dozwolony, wzór obrusa nie. */
    const fill = (q) => {
      const v = [], G = 14;
      for (let i = 0; i < G; i++) {
        for (let j = 0; j < G; j++) {
          const a = 0.04 + 0.92 * i / (G - 1), b = 0.04 + 0.92 * j / (G - 1);
          const x = (q[0][0] * (1 - a) + q[1][0] * a) * (1 - b) + (q[3][0] * (1 - a) + q[2][0] * a) * b;
          const y = (q[0][1] * (1 - a) + q[1][1] * a) * (1 - b) + (q[3][1] * (1 - a) + q[2][1] * a) * b;
          const X = Math.min(w - 7, Math.max(6, x | 0)), Y = Math.min(ht - 7, Math.max(6, y | 0)), k = Y * w + X;
          const near = [top[k], top[k - 6], top[k + 6], top[k - 6 * w], top[k + 6 * w]];
          v.push([top[k], lum[k], Math.min(...near) / Math.max(...near)]);
        }
      }
      const m = median(v.map((p) => p[0]));
      return v.filter((p) => p[0] > m * 0.45 && p[1] > p[0] * 0.6 && p[2] > 0.8).length / v.length;
    };

    const cross = (a, b) => {
      const d = cos[a[1]] * sin[b[1]] - sin[a[1]] * cos[b[1]];
      if (Math.abs(d) < 0.3) return null;
      return [(a[2] * sin[b[1]] - b[2] * sin[a[1]]) / d, (b[2] * cos[a[1]] - a[2] * cos[b[1]]) / d];
    };
    const mx = w * 0.04, my = ht * 0.04;
    const inside = (p) => p && p[0] > -mx && p[1] > -my && p[0] < w + mx && p[1] < ht + my;
    /** Jaka część boku leży na krawędzi i czy po wewnętrznej stronie jest jaśniej (papier). */
    const side = (a, b, cx, cy, frame) => {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      let nx = (b[1] - a[1]) / len, ny = -(b[0] - a[0]) / len;
      if (nx * (cx - a[0]) + ny * (cy - a[1]) < 0) { nx = -nx; ny = -ny; }
      const S = Math.max(20, Math.min(80, Math.round(len / 3)));
      let hit = 0, bright = 0, apart = 0;
      const at = (arr, x, y) => (x >= 0 && y >= 0 && x < w && y < ht ? arr[Math.floor(y) * w + Math.floor(x)] : -1);
      for (let s = 0; s < S; s++) {
        const f = 0.03 + 0.94 * s / (S - 1);
        const x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f;
        for (let d = -2; d <= 2; d++) {
          const px = Math.floor(x + nx * d), py = Math.floor(y + ny * d);
          if (px < 0 || py < 0 || px >= w || py >= ht) continue;
          const i = py * w + px;
          if (edge[i] && Math.abs(gx[i] * nx + gy[i] * ny) > 0.88 * mag[i]) { hit++; break; }
        }
        const out = (at(lum, x - nx * 4, y - ny * 4) + at(lum, x - nx * 7, y - ny * 7)) / 2;
        const paper = at(top, x + nx * 5, y + ny * 5);
        if (paper > out + 3) bright++;
        if (paper > at(top, x - nx * 8, y - ny * 8) + 4) apart++; // za krawędzią nie ma dalszego ciągu kartki
      }
      return frame ? [0.55, 0.55, 1] : [hit / S, bright / S, apart / S];
    };

    let best = null, bestScore = 0;
    for (let i = 0; i < lines.h.length; i++) {
      for (let j = i + 1; j < lines.h.length; j++) {
        for (let k = 0; k < lines.v.length; k++) {
          for (let l = k + 1; l < lines.v.length; l++) {
            const set = [lines.h[i], lines.v[l], lines.h[j], lines.v[k]], frames = set.filter((z) => z[3]).length;
            if (frames > 2) continue;
            const c = [cross(lines.h[i], lines.v[k]), cross(lines.h[i], lines.v[l]), cross(lines.h[j], lines.v[k]), cross(lines.h[j], lines.v[l])];
            if (!c.every(inside)) continue;
            const q = this.order(c);
            if (!this.convex(q)) continue;
            const area = this.area(q) / n;
            if (area < 0.1 || 2 * (0.35 + 0.65 * Math.sqrt(area)) <= bestScore) continue;
            const cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4, cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4;
            const onFrame = (a, b) => frames > 0 && ((a[0] < 3 && b[0] < 3) || (a[1] < 3 && b[1] < 3) || (a[0] > w - 4 && b[0] > w - 4) || (a[1] > ht - 4 && b[1] > ht - 4));
            const sides = q.map((p, m) => side(p, q[(m + 1) % 4], cx, cy, onFrame(p, q[(m + 1) % 4])));
            const sup = sides.map((s) => s[0]);
            const min = Math.min(...sup), avg = sup.reduce((a, b) => a + b) / 4;
            if (min < 0.3 || avg < 0.5) continue;
            if (frames && sides.some((s) => s[2] < 0.5)) continue; // linia w druku, a nie brzeg uciętej kartki
            const paper = sides.reduce((a, s) => a + s[1], 0) / 4;
            let score = (avg + min) * (0.35 + 0.65 * Math.sqrt(area)) * (0.3 + 0.7 * paper) * (0.4 + 0.6 * Math.min(...sides.map((s) => s[2])));
            if (score <= bestScore) continue;
            score *= fill(q) ** 2;
            if (score > bestScore) { bestScore = score; best = q; }
          }
        }
      }
    }
    const lim = (v) => Math.min(1, Math.max(0, v));
    if (!best) return null;
    // odrobinę do środka, żeby na brzegach nie został pasek blatu
    const mid = [0, 1].map((k) => best.reduce((a, p) => a + p[k], 0) / 4);
    return best.map(([x, y]) => [lim((x + (mid[0] - x) * 0.008 + 0.5) / w), lim((y + (mid[1] - y) * 0.008 + 0.5) / ht)]);
  },

  /** Najjaśniejszy punkt w kwadracie o boku 2r + 1. */
  brightest(a, w, ht, r) {
    const b = new Float32Array(a.length), c = new Float32Array(a.length);
    for (let y = 0; y < ht; y++) {
      for (let x = 0; x < w; x++) {
        let m = 0;
        for (let d = Math.max(0, x - r); d <= Math.min(w - 1, x + r); d++) m = Math.max(m, a[y * w + d]);
        b[y * w + x] = m;
      }
    }
    for (let y = 0; y < ht; y++) {
      for (let x = 0; x < w; x++) {
        let m = 0;
        for (let d = Math.max(0, y - r); d <= Math.min(ht - 1, y + r); d++) m = Math.max(m, b[d * w + x]);
        c[y * w + x] = m;
      }
    }
    return c;
  },

  blur(a, w, ht, r) {
    const b = new Float32Array(a.length), c = new Float32Array(a.length), k = 2 * r + 1;
    for (let y = 0; y < ht; y++) {
      for (let x = 0; x < w; x++) {
        let s = 0;
        for (let d = -r; d <= r; d++) s += a[y * w + Math.min(w - 1, Math.max(0, x + d))];
        b[y * w + x] = s / k;
      }
    }
    for (let y = 0; y < ht; y++) {
      for (let x = 0; x < w; x++) {
        let s = 0;
        for (let d = -r; d <= r; d++) s += b[Math.min(ht - 1, Math.max(0, y + d)) * w + x];
        c[y * w + x] = s / k;
      }
    }
    return c;
  },

  /** Rogi w kolejności zgodnej z ruchem wskazówek zegara, od lewego górnego. */
  order(p) {
    const cx = p.reduce((s, q) => s + q[0], 0) / 4, cy = p.reduce((s, q) => s + q[1], 0) / 4;
    const s = [...p].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
    let i = 0;
    for (let k = 1; k < 4; k++) if (s[k][0] + s[k][1] < s[i][0] + s[i][1]) i = k;
    return [0, 1, 2, 3].map((k) => s[(i + k) % 4]);
  },
  convex(q) {
    for (let i = 0; i < 4; i++) {
      const a = q[i], b = q[(i + 1) % 4], c = q[(i + 2) % 4];
      const v = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      if (v <= 0.05 * Math.hypot(b[0] - a[0], b[1] - a[1]) * Math.hypot(c[0] - b[0], c[1] - b[1])) return false;
    }
    return true;
  },
  area(q) {
    let s = 0;
    for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4]; s += a[0] * b[1] - b[0] * a[1]; }
    return Math.abs(s) / 2;
  },

  /** Wymiary wyprostowanej strony; proporcje bliskie A4 są do niego dociągane. */
  outSize(quad, w, ht, maxSide) {
    const p = quad.map(([x, y]) => [x * w, y * ht]);
    const len = (a, b) => Math.hypot(p[a][0] - p[b][0], p[a][1] - p[b][1]);
    let ow = Math.max(len(0, 1), len(3, 2)), oh = Math.max(len(0, 3), len(1, 2));
    const A4 = Math.SQRT2, ratio = Math.max(ow, oh) / Math.min(ow, oh);
    const cropped = quad.some((c, i) => c[0] !== this.FULL[i][0] || c[1] !== this.FULL[i][1]);
    const a4 = cropped && Math.abs(ratio / A4 - 1) < 0.12;
    if (a4) { if (oh > ow) ow = oh / A4; else oh = ow / A4; }
    const k = Math.min(1, maxSide / Math.max(ow, oh));
    return { w: Math.max(1, Math.round(ow * k)), h: Math.max(1, Math.round(oh * k)), a4 };
  },

  /** Prostuje fragment obrazu wyznaczony rogami do prostokąta ow × oh. */
  async warp(src, quad, ow, oh) {
    const { data: s, width: w, height: ht } = src;
    const [p0, p1, p2, p3] = quad.map(([x, y]) => [x * (w - 1), y * (ht - 1)]);
    // przekształcenie rzutowe kwadratu jednostkowego na czworokąt
    const dx1 = p1[0] - p2[0], dx2 = p3[0] - p2[0], sx = p0[0] - p1[0] + p2[0] - p3[0];
    const dy1 = p1[1] - p2[1], dy2 = p3[1] - p2[1], sy = p0[1] - p1[1] + p2[1] - p3[1];
    const det = dx1 * dy2 - dx2 * dy1;
    const g = (sx * dy2 - dx2 * sy) / det, k = (dx1 * sy - sx * dy1) / det;
    const a = p1[0] - p0[0] + g * p1[0], b = p3[0] - p0[0] + k * p3[0], c = p0[0];
    const d = p1[1] - p0[1] + g * p1[1], e = p3[1] - p0[1] + k * p3[1], f = p0[1];
    const out = new ImageData(ow, oh), o = out.data;
    for (let y = 0; y < oh; y++) {
      const v = oh > 1 ? y / (oh - 1) : 0;
      for (let x = 0, q = y * ow * 4; x < ow; x++, q += 4) {
        const u = ow > 1 ? x / (ow - 1) : 0;
        const z = 1 / (g * u + k * v + 1);
        const X = Math.min(w - 1.001, Math.max(0, (a * u + b * v + c) * z));
        const Y = Math.min(ht - 1.001, Math.max(0, (d * u + e * v + f) * z));
        const xi = X | 0, yi = Y | 0, fx = X - xi, fy = Y - yi, i = (yi * w + xi) * 4, j = i + w * 4;
        const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
        o[q] = s[i] * w00 + s[i + 4] * w10 + s[j] * w01 + s[j + 4] * w11;
        o[q + 1] = s[i + 1] * w00 + s[i + 5] * w10 + s[j + 1] * w01 + s[j + 5] * w11;
        o[q + 2] = s[i + 2] * w00 + s[i + 6] * w10 + s[j + 2] * w01 + s[j + 6] * w11;
        o[q + 3] = 255;
      }
      if (y % 256 === 255) await new Promise((r) => setTimeout(r)); // interfejs nie zamiera
    }
    return out;
  },

  /**
   * Usuwa cienie i wybiela papier: jasność tła mierzona jest w kratkach i wyrównywana do bieli.
   * bw – dodatkowo odcienie szarości z mocnym kontrastem, dobre do druku i małych plików.
   */
  async enhance(img, bw = false) {
    const { data: o, width: w, height: ht } = img;
    const cell = Math.max(8, Math.round(Math.max(w, ht) / 60));
    const cw = Math.ceil(w / cell), chh = Math.ceil(ht / cell);
    const bg = [0, 1, 2].map(() => new Float32Array(cw * chh));
    const hist = [0, 1, 2].map(() => new Uint32Array(256));
    const step = Math.max(1, Math.floor(cell / 12));
    for (let cy = 0; cy < chh; cy++) {
      for (let cx = 0; cx < cw; cx++) {
        hist.forEach((q) => q.fill(0));
        let n = 0;
        for (let y = cy * cell; y < Math.min(ht, (cy + 1) * cell); y += step) {
          for (let x = cx * cell; x < Math.min(w, (cx + 1) * cell); x += step, n++) {
            const i = (y * w + x) * 4;
            hist[0][o[i]]++; hist[1][o[i + 1]]++; hist[2][o[i + 2]]++;
          }
        }
        for (let c = 0; c < 3; c++) { // 85. percentyl – papier, nie litery ani odblask
          let left = n * 0.15, v = 255;
          while (v > 0 && (left -= hist[c][v]) > 0) v--;
          bg[c][cy * cw + cx] = v;
        }
      }
    }
    // duże ciemne pola (zdjęcie, tabela z tłem) nie są papierem: tło nie spada dużo poniżej typowego
    const typical = bg.map((a) => [...a].sort((p, q) => p - q)[Math.floor(a.length * 0.7)]);
    const field = bg.map((a, c) => {
      const max = new Float32Array(a.length);
      for (let y = 0; y < chh; y++) {
        for (let x = 0; x < cw; x++) {
          let m = 0;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              if (y + dy >= 0 && y + dy < chh && x + dx >= 0 && x + dx < cw) m = Math.max(m, a[(y + dy) * cw + x + dx]);
            }
          }
          max[y * cw + x] = Math.max(m, typical[c] * 0.5, 40);
        }
      }
      return this.blur(this.blur(max, cw, chh, 1), cw, chh, 1);
    });
    // krzywa: papier do bieli, tekst ciemniejszy
    const lo = bw ? 0.42 : 0.08, hi = bw ? 0.86 : 0.95;
    const curve = new Uint8ClampedArray(1025);
    for (let i = 0; i <= 1024; i++) {
      const t = Math.min(1, Math.max(0, (i / 1024 * 1.25 - lo) / (hi - lo)));
      curve[i] = 255 * (bw ? t * t * (3 - 2 * t) : t);
    }
    const map = (r) => curve[Math.min(1024, r * (1024 / 1.25)) | 0];
    for (let y = 0; y < ht; y++) {
      const v = Math.min(chh - 1.001, Math.max(0, y / cell - 0.5)), yi = v | 0, fy = v - yi, yn = Math.min(chh - 1, yi + 1);
      for (let x = 0, i = y * w * 4; x < w; x++, i += 4) {
        const u = Math.min(cw - 1.001, Math.max(0, x / cell - 0.5)), xi = Math.max(0, u | 0), fx = Math.max(0, u - xi), xn = Math.min(cw - 1, xi + 1);
        const a = Math.max(0, yi) * cw + xi, b = Math.max(0, yi) * cw + xn, c = yn * cw + xi, d = yn * cw + xn;
        const at = (q) => (q[a] * (1 - fx) + q[b] * fx) * (1 - fy) + (q[c] * (1 - fx) + q[d] * fx) * fy;
        const r = o[i] / at(field[0]), g = o[i + 1] / at(field[1]), l = o[i + 2] / at(field[2]);
        if (bw) o[i] = o[i + 1] = o[i + 2] = map(0.3 * r + 0.59 * g + 0.11 * l);
        else { o[i] = map(r); o[i + 1] = map(g); o[i + 2] = map(l); }
      }
      if (y % 256 === 255) await new Promise((r) => setTimeout(r));
    }
    return img;
  },
};
