// mixEngine.js — i CONTI della miscela dei colori (cantiere «Caccia ai bug», Fetta 5, 26 dicembre 2026).
//
// Detto con le mani: qui non c'è niente da vedere, ci sono solo i conti. Due modi di mescolare:
//
//  • «pigmenti» — come sulla tavolozza: giallo + blu fa verde, rosso + verde fa bruno. Un colore dello schermo
//    (tre numeri) si trasforma in una curva di riflessione (31 numeri, da 400 a 700 nm: quanta luce rimanda ogni
//    lunghezza d'onda), si mescolano assorbimento e diffusione con la formula di Kubelka e Munk (1931), e si torna
//    allo schermo. È un MODELLO: segue il comportamento delle tempere, non una marca precisa.
//  • «lontano» — come un mosaico visto da lontano: le tessere non si mescolano, è l'occhio che fa la media della
//    LUCE. Rosso + verde fa un ocra, bianco + nero fa un grigio più chiaro di quello della tavolozza.
//
// Le curve di base (ciano, magenta, giallo, rosso, verde, blu; il bianco è 1 dappertutto) le abbiamo calcolate noi
// dalle tabelle pubbliche della CIE (osservatore 1931 a 2°, luce D65): sono le più lisce fra quelle che danno
// esattamente quel colore a video. Niente librerie di terzi.
//
// Funziona nel renderer (window.mixEngine) e in Node (le prove).
(function (root) {
  "use strict";
  if (root && root.mixEngine) return;

  const N = 31; // 400…700 nm, passo 10
  const EPS = 0.002; // nessuna vernice è nera o bianca del tutto: serve anche a non dividere per zero
  // Quanto «tira» un colore scuro. Con la formula pura una punta di nero annerirebbe tutto; pesando ogni colore con la
  // sua luminosità alla 0,75 metà bianco e metà nero danno un grigio medio (L* 46), e la scala scende regolare.
  const FORZA = 0.75;

  // da curva di riflessione a R,G,B lineari (CIE 1931 × D65 × matrice sRGB, righe a somma 1)
  const T = [
    [0.000937, 0.003103, 0.009527, 0.017387, 0.022119, 0.016387, 0.002007, -0.016211, -0.033999, -0.046254, -0.063948, -0.084083, -0.092021, -0.082751, -0.053059, -0.012753, 0.037490, 0.091890, 0.148268, 0.181915, 0.211116, 0.210488, 0.181684, 0.132335, 0.093916, 0.057276, 0.033538, 0.018273, 0.009318, 0.004032, 0.002073],
    [-0.000807, -0.002706, -0.008474, -0.016052, -0.021996, -0.020019, -0.011133, 0.003783, 0.022130, 0.038950, 0.063336, 0.095943, 0.126230, 0.148516, 0.148985, 0.142342, 0.122036, 0.095409, 0.067395, 0.035677, 0.013128, -0.002384, -0.009406, -0.009885, -0.008376, -0.005604, -0.003443, -0.001920, -0.000995, -0.000435, -0.000224],
    [0.005686, 0.019212, 0.061065, 0.121521, 0.185139, 0.209102, 0.197599, 0.147444, 0.091950, 0.046552, 0.023015, 0.006660, -0.005824, -0.012468, -0.015546, -0.016737, -0.015723, -0.013667, -0.011334, -0.008089, -0.005872, -0.003949, -0.002494, -0.001443, -0.000854, -0.000460, -0.000249, -0.000130, -0.000064, -0.000027, -0.000014]
  ];
  const BASI = {
    c: [0.96808, 0.96823, 0.96887, 0.97092, 0.97503, 0.98058, 0.98591, 0.99003, 0.99286, 0.99469, 0.99583, 0.99646, 0.99664, 0.99633, 0.99527, 0.99276, 0.98648, 0.96739, 0.8886, 0.53582, 0.15767, 0.05901, 0.03213, 0.02247, 0.01823, 0.01625, 0.01528, 0.01483, 0.01462, 0.01454, 0.01452],
    m: [0.99111, 0.99108, 0.99091, 0.9903, 0.98864, 0.98443, 0.97353, 0.93985, 0.81112, 0.42681, 0.13827, 0.05379, 0.02901, 0.02097, 0.01979, 0.02392, 0.03736, 0.07695, 0.2071, 0.53954, 0.81299, 0.91126, 0.94555, 0.9595, 0.966, 0.96913, 0.97068, 0.97142, 0.97175, 0.97188, 0.97193],
    y: [0.02053, 0.0206, 0.02093, 0.02211, 0.0253, 0.03309, 0.05181, 0.10137, 0.24103, 0.53652, 0.79807, 0.91153, 0.95403, 0.97158, 0.97968, 0.98375, 0.98577, 0.98666, 0.98683, 0.98655, 0.98603, 0.98545, 0.98491, 0.98451, 0.98423, 0.98406, 0.98397, 0.98392, 0.9839, 0.98389, 0.98389],
    r: [0.03192, 0.03177, 0.03113, 0.02908, 0.02497, 0.01942, 0.01409, 0.00997, 0.00714, 0.00531, 0.00417, 0.00354, 0.00336, 0.00367, 0.00473, 0.00724, 0.01352, 0.03261, 0.1114, 0.46418, 0.84233, 0.94099, 0.96787, 0.97753, 0.98177, 0.98375, 0.98472, 0.98517, 0.98538, 0.98546, 0.98548],
    g: [0.00889, 0.00892, 0.00909, 0.0097, 0.01136, 0.01557, 0.02647, 0.06015, 0.18888, 0.57319, 0.86173, 0.94621, 0.97099, 0.97903, 0.98021, 0.97608, 0.96264, 0.92305, 0.7929, 0.46046, 0.18701, 0.08874, 0.05445, 0.0405, 0.034, 0.03087, 0.02932, 0.02858, 0.02825, 0.02812, 0.02807],
    b: [0.97947, 0.9794, 0.97907, 0.97789, 0.9747, 0.96691, 0.94819, 0.89863, 0.75897, 0.46348, 0.20193, 0.08847, 0.04597, 0.02842, 0.02032, 0.01625, 0.01423, 0.01334, 0.01317, 0.01345, 0.01397, 0.01455, 0.01509, 0.01549, 0.01577, 0.01594, 0.01603, 0.01608, 0.0161, 0.01611, 0.01611]
  };

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const toLin = (v) => {
    v /= 255;
    return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const LIN = Array.from({ length: 256 }, (_, i) => toLin(i));
  const lin8 = (v) => LIN[clamp(Math.round(v), 0, 255)];
  const enc = (l) => {
    l = clamp(l, 0, 1);
    return 255 * (l <= 0.0031308 ? 12.92 * l : 1.055 * Math.pow(l, 1 / 2.4) - 0.055);
  };
  const toRgb8 = (l) => [Math.round(enc(l[0])), Math.round(enc(l[1])), Math.round(enc(l[2]))];

  // ── un colore pronto per essere mescolato ──
  function prepare(rgb) {
    const l = [lin8(rgb[0]), lin8(rgb[1]), lin8(rgb[2])];
    const w = Math.min(l[0], l[1], l[2]);
    const r = l[0] - w, g = l[1] - w, b = l[2] - w;
    // il resto si divide in una secondaria (ciano, magenta o giallo) e una primaria: la somma torna esatta
    const c = Math.min(g, b), m = Math.min(r, b), y = Math.min(r, g);
    const pr = Math.max(0, Math.min(r - g, r - b)), pg = Math.max(0, Math.min(g - r, g - b)), pb = Math.max(0, Math.min(b - r, b - g));
    const lum = 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2];
    const ks = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      const R = w + c * BASI.c[i] + m * BASI.m[i] + y * BASI.y[i] + pr * BASI.r[i] + pg * BASI.g[i] + pb * BASI.b[i];
      const q = clamp(EPS + (1 - 2 * EPS) * R, 1e-4, 1);
      ks[i] = ((1 - q) * (1 - q)) / (2 * q);
    }
    return { rgb: [rgb[0], rgb[1], rgb[2]], lin: l, ks, forza: Math.pow(EPS + (1 - 2 * EPS) * lum, FORZA) };
  }

  const _k = new Float64Array(N);
  // items: [{ p: prepare(rgb), parts }] → R,G,B lineari (possono uscire di un niente da 0…1)
  function mixLin(items, mode) {
    let W = 0;
    if (mode === "lontano") {
      const o = [0, 0, 0];
      for (const it of items) {
        W += it.parts;
        for (let a = 0; a < 3; a++) o[a] += it.parts * it.p.lin[a];
      }
      return W > 0 ? [o[0] / W, o[1] / W, o[2] / W] : null;
    }
    _k.fill(0);
    for (const it of items) {
      const w = it.parts * it.p.forza, ks = it.p.ks;
      if (!(w > 0)) continue;
      W += w;
      for (let i = 0; i < N; i++) _k[i] += w * ks[i];
    }
    if (!(W > 0)) return null;
    let r = 0, g = 0, b = 0;
    for (let i = 0; i < N; i++) {
      const k = _k[i] / W;
      const R = (1 + k - Math.sqrt(k * k + 2 * k) - EPS) / (1 - 2 * EPS);
      r += T[0][i] * R;
      g += T[1][i] * R;
      b += T[2][i] * R;
    }
    return [r, g, b];
  }
  // list: [{ rgb, parts }] → [r,g,b] 0–255, o null se non c'è niente da mescolare
  function mix(list, mode) {
    const items = (list || []).filter((x) => x && x.rgb && x.parts > 0).map((x) => ({ p: prepare(x.rgb), parts: +x.parts }));
    if (!items.length) return null;
    if (items.length === 1) return items[0].p.rgb.map((v) => clamp(Math.round(v), 0, 255));
    return toRgb8(mixLin(items, mode));
  }

  // ── distanza fra due colori (CIEDE2000, D65) ──
  function linToLab(l) {
    const r = clamp(l[0], 0, 1), g = clamp(l[1], 0, 1), b = clamp(l[2], 0, 1);
    const f = (t) => (t > 0.008856451679 ? Math.cbrt(t) : 7.787037037 * t + 16 / 116);
    const x = f((0.4124564 * r + 0.3575761 * g + 0.1804375 * b) / 0.95047), y = f(0.2126729 * r + 0.7151522 * g + 0.072175 * b), z = f((0.0193339 * r + 0.119192 * g + 0.9503041 * b) / 1.08883);
    return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
  }
  const RAD = Math.PI / 180;
  function dE00(p, q) {
    const L1 = p[0], a1 = p[1], b1 = p[2], L2 = q[0], a2 = q[1], b2 = q[2];
    const C1 = Math.hypot(a1, b1), C2 = Math.hypot(a2, b2), Cm7 = Math.pow((C1 + C2) / 2, 7);
    const G = 0.5 * (1 - Math.sqrt(Cm7 / (Cm7 + 6103515625)));
    const A1 = a1 * (1 + G), A2 = a2 * (1 + G), c1 = Math.hypot(A1, b1), c2 = Math.hypot(A2, b2);
    const h = (a, b) => {
      if (!a && !b) return 0;
      const t = Math.atan2(b, a) / RAD;
      return t < 0 ? t + 360 : t;
    };
    const h1 = h(A1, b1), h2 = h(A2, b2), dL = L2 - L1, dC = c2 - c1;
    let dh = 0;
    if (c1 * c2) {
      dh = h2 - h1;
      if (dh > 180) dh -= 360;
      else if (dh < -180) dh += 360;
    }
    const dH = 2 * Math.sqrt(c1 * c2) * Math.sin((dh / 2) * RAD);
    const Lm = (L1 + L2) / 2, Cm = (c1 + c2) / 2;
    let hm = h1 + h2;
    if (c1 * c2) {
      if (Math.abs(h1 - h2) <= 180) hm /= 2;
      else hm = hm < 360 ? (hm + 360) / 2 : (hm - 360) / 2;
    }
    const t = 1 - 0.17 * Math.cos((hm - 30) * RAD) + 0.24 * Math.cos(2 * hm * RAD) + 0.32 * Math.cos((3 * hm + 6) * RAD) - 0.2 * Math.cos((4 * hm - 63) * RAD);
    const Sl = 1 + (0.015 * (Lm - 50) * (Lm - 50)) / Math.sqrt(20 + (Lm - 50) * (Lm - 50)), Sc = 1 + 0.045 * Cm, Sh = 1 + 0.015 * Cm * t;
    const C7 = Math.pow(Cm, 7), Rt = -2 * Math.sqrt(C7 / (C7 + 6103515625)) * Math.sin(60 * Math.exp(-Math.pow((hm - 275) / 25, 2)) * RAD);
    return Math.sqrt(Math.pow(dL / Sl, 2) + Math.pow(dC / Sc, 2) + Math.pow(dH / Sh, 2) + Rt * (dC / Sc) * (dH / Sh));
  }
  const labOf = (rgb) => linToLab([lin8(rgb[0]), lin8(rgb[1]), lin8(rgb[2])]);
  const deltaE = (a, b) => dE00(labOf(a), labOf(b));

  // ── trova la ricetta ──
  // pans: [[r,g,b], …] i colori che si hanno; target: il colore voluto → { items: [{ i, parts }], rgb, dE }
  // con al massimo `max` colori (4) e parti intere che fanno 100. Un colore in più entra solo se avvicina davvero.
  function recipe(pans, target, mode, max) {
    const P = (pans || []).slice(0, 40).map(prepare), tl = labOf(target);
    if (!P.length) return null;
    max = Math.min(max || 4, P.length);
    const cost = (idx, w) => {
      const l = mixLin(idx.map((i, k) => ({ p: P[i], parts: w[k] })), mode);
      return l ? dE00(tl, linToLab(l)) : 1e9;
    };
    // si aggiustano le parti: passi grandi, poi sempre più piccoli
    const tune = (idx, w0, passes) => {
      let w = w0.slice(), best = cost(idx, w);
      for (let step = 0.3, p = 0; p < passes; p++) {
        let moved = false;
        for (let k = 0; k < w.length; k++) {
          for (const s of [step, -step]) {
            const v = w.slice();
            v[k] = clamp(v[k] + s, 0, 1);
            const c = cost(idx, v);
            if (c < best - 1e-6) {
              best = c;
              w = v;
              moved = true;
              break;
            }
          }
        }
        if (!moved) step /= 2;
      }
      return { idx, w, c: best };
    };
    let level = P.map((_, i) => ({ idx: [i], w: [1], c: cost([i], [1]) })).sort((a, b) => a.c - b.c);
    let win = level[0];
    for (let n = 2; n <= max; n++) {
      const seen = new Set(), next = [];
      for (const base of level.slice(0, n === 2 ? 40 : 14)) {
        for (let i = 0; i < P.length; i++) {
          if (base.idx.includes(i)) continue;
          const key = base.idx.concat(i).sort((a, b) => a - b).join(",");
          if (seen.has(key)) continue;
          seen.add(key);
          next.push(tune(base.idx.concat(i), base.w.concat(0.25), 14));
        }
      }
      next.sort((a, b) => a.c - b.c);
      level = next.slice(0, 14).map((x) => tune(x.idx, x.w, 40)).sort((a, b) => a.c - b.c);
      if (level[0] && level[0].c < win.c - 0.4) win = level[0];
    }
    // in parti intere su 100
    const parts = hundred(win.w);
    const items = win.idx.map((i, k) => ({ i, parts: parts[k] })).filter((x) => x.parts > 0).sort((a, b) => b.parts - a.parts);
    const rgb = mix(items.map((x) => ({ rgb: pans[x.i], parts: x.parts })), mode);
    return { items, rgb, dE: deltaE(target, rgb) };
  }
  // pesi qualsiasi → numeri interi che fanno 100 (chi ha il resto più grande arrotonda in su)
  function hundred(w) {
    const tot = w.reduce((a, b) => a + (b > 0 ? b : 0), 0);
    if (!(tot > 0)) return w.map(() => 0);
    const x = w.map((v) => (Math.max(0, v) * 100) / tot), n = x.map(Math.floor);
    let left = 100 - n.reduce((a, b) => a + b, 0);
    x.map((v, i) => [v - n[i], i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => {
      if (left > 0) {
        n[i]++;
        left--;
      }
    });
    return n;
  }

  const api = { mix, recipe, hundred, deltaE, toLin, linToRgb: toRgb8 };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.mixEngine = api;
})(typeof window !== "undefined" ? window : null);
