// ════════════════════════════════════════════════════════════════════
//  Il pavimento: una volta di lapislazzuli con le stelle d'oro, posata ad
//  anelli attorno a un medaglione. Il medaglione cambia figura con la voce
//  scelta (le tessere si girano), l'anello attorno segna il conto.
//  Ogni tessera si ridisegna solo quando cambia: a riposo non consuma niente.
// ════════════════════════════════════════════════════════════════════
"use strict";
window.Mosaico = (function () {
  const tela = document.getElementById("mosaico"), c = tela.getContext("2d", { alpha: false });
  const MALTA = "#0b1230", LASTRA = 480;
  const C = {
    lapis: [[27, 47, 110], [32, 54, 124], [22, 40, 98], [41, 66, 142], [18, 33, 84]],
    oro: [[227, 178, 60], [240, 198, 89], [205, 154, 44]],
    osso: [[239, 230, 208], [225, 214, 188], [246, 240, 224]],
    turchese: [[47, 143, 150], [38, 122, 134], [64, 160, 164]],
    fondo: [[24, 98, 112], [30, 110, 122], [20, 86, 102]],
    cinabro: [[179, 65, 47], [198, 82, 60], [156, 52, 38]]
  };
  let W, H, cx, cy, R, D, tt = [], anello = [], moto = [], raf = 0, foto = null, figura = "", frazione = -1, seme = 7;
  const caso = () => ((seme = (seme * 16807) % 2147483647) / 2147483647);
  // un nome della tavolozza, o il colore letto da una miniatura (un vettore)
  const tinta = (n) => { if (Array.isArray(n)) return n; const l = C[n]; return l[(caso() * l.length) | 0]; };
  const css = (q, k) => "rgb(" + q.map((v) => Math.max(0, Math.min(255, Math.round(v * k)))).join(",") + ")";

  // ── le figure: disegnate piccole e lette tessera per tessera ──────
  const LATO = 120, off = document.createElement("canvas"); off.width = off.height = LATO;
  const f = off.getContext("2d", { willReadFrequently: true });
  const ORO = "#f00", OSSO = "#0f0", CIN = "#00f";
  const poli = (col, ...p) => { f.fillStyle = col; f.beginPath(); p.forEach(([x, y], i) => (i ? f.lineTo(x, y) : f.moveTo(x, y))); f.closePath(); f.fill(); };
  const box = (col, x, y, w, h) => { f.fillStyle = col; f.fillRect(x, y, w, h); };
  const tratto = (col, l, ...p) => { f.strokeStyle = col; f.lineWidth = l; f.lineJoin = "miter"; f.lineCap = "butt"; f.beginPath(); p.forEach(([x, y], i) => (i ? f.lineTo(x, y) : f.moveTo(x, y))); f.stroke(); };
  const FIGURE = {
    continua() { box(ORO, 10, 16, 19, 90); box(ORO, 91, 16, 19, 90); tratto(OSSO, 15, [31, 14], [60, 62], [89, 14]); },
    nuovo() { poli(OSSO, [24, 8], [96, 8], [96, 112], [24, 112]); box("#000", 53, 34, 14, 52); box("#000", 34, 53, 52, 14); box(ORO, 54, 35, 12, 50); box(ORO, 35, 54, 50, 12); },
    apri() { poli(ORO, [10, 24], [48, 24], [58, 38], [110, 38], [110, 100], [10, 100]); box(OSSO, 20, 52, 80, 9); },
    progetti() { box(ORO, 12, 12, 44, 44); box(OSSO, 64, 12, 44, 44); box(OSSO, 12, 64, 44, 44); box(CIN, 64, 64, 44, 44); },
    recupera() { f.strokeStyle = OSSO; f.lineWidth = 16; f.beginPath(); f.arc(60, 62, 38, -2.2, 2.4); f.stroke(); poli(ORO, [14, 10], [58, 24], [22, 56]); box(CIN, 52, 54, 16, 16); },
    uscite() { box(OSSO, 14, 66, 14, 44); box(OSSO, 92, 66, 14, 44); box(OSSO, 14, 98, 92, 14); box(ORO, 52, 36, 16, 48); poli(ORO, [60, 4], [92, 42], [28, 42]); },
    prova() { FIGURE.mouse(); },
    mouse() { tratto(ORO, 7, [60, 22], [60, 10], [84, 10], [84, 0]); f.fillStyle = OSSO; f.beginPath(); f.roundRect(26, 20, 68, 94, 32); f.fill(); box("#000", 20, 54, 80, 7); box("#000", 56, 18, 8, 38); box(CIN, 51, 28, 18, 22); },
    penna() { poli(OSSO, [82, 6], [112, 34], [54, 92], [26, 64]); poli(ORO, [20, 70], [48, 98], [12, 108]); box(CIN, 66, 40, 13, 13); },
    computer() { box(OSSO, 8, 14, 104, 74); box("#000", 18, 24, 84, 54); poli(ORO, [36, 66], [54, 34], [66, 54], [74, 44], [88, 66]); box(OSSO, 52, 88, 16, 12); box(CIN, 34, 100, 52, 10); },
    guida() { poli(OSSO, [6, 22], [54, 32], [54, 104], [6, 94]); poli(OSSO, [114, 22], [66, 32], [66, 104], [114, 94]); box(ORO, 55, 28, 10, 82); poli(CIN, [82, 26], [98, 23], [98, 62], [90, 54], [82, 65]); },
    impostazioni() { for (const [y, x] of [[28, 78], [60, 38], [92, 68]]) { box(OSSO, 12, y - 5, 96, 10); box(ORO, x - 11, y - 13, 22, 26); } },
    male() { tratto(CIN, 24, [22, 22], [98, 98]); tratto(CIN, 24, [98, 22], [22, 98]); }
  };
  function leggi(nome) {
    f.clearRect(0, 0, LATO, LATO); (FIGURE[nome] || FIGURE.continua)();
    const d = f.getImageData(0, 0, LATO, LATO).data;
    return (x, y) => { // da -1..1 dentro il medaglione
      const i = ((((y * 0.5 + 0.5) * LATO) | 0) * LATO + (((x * 0.5 + 0.5) * LATO) | 0)) * 4;
      if (d[i + 3] < 128) return "fondo";
      return d[i] > 128 ? "oro" : d[i + 1] > 128 ? "osso" : d[i + 2] > 128 ? "cinabro" : "fondo";
    };
  }

  // Il mosaico vero nel medaglione: la miniatura del progetto, letta tessera per tessera.
  function leggiFoto(im) {
    f.clearRect(0, 0, LATO, LATO);
    const k = Math.min(LATO / im.width, LATO / im.height), w = im.width * k, h = im.height * k, x0 = (LATO - w) / 2, y0 = (LATO - h) / 2;
    f.drawImage(im, x0, y0, w, h);
    const d = f.getImageData(0, 0, LATO, LATO).data;
    return (x, y) => {
      const px = (x * 0.5 + 0.5) * LATO, py = (y * 0.5 + 0.5) * LATO;
      if (px < x0 + 1 || py < y0 + 1 || px > x0 + w - 2 || py > y0 + h - 2) return "fondo";
      let r = 0, g = 0, b = 0, n = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const q = (((py + j) | 0) * LATO + ((px + i) | 0)) * 4; if (q < 0 || q >= d.length) continue; r += d[q]; g += d[q + 1]; b += d[q + 2]; n++; }
      return [(r / n) * 0.96, (g / n) * 0.93, (b / n) * 0.87]; // il bianco della carta diventa osso
    };
  }

  // ── la posa: anelli di tessere, più fitti nel medaglione ──────────
  function posa() {
    D = Math.min(2, window.devicePixelRatio || 1);
    W = Math.max(200, innerWidth - LASTRA); H = innerHeight;
    tela.width = Math.round(W * D); tela.height = Math.round(H * D); tela.style.width = W + "px"; tela.style.height = H + "px";
    c.setTransform(D, 0, 0, D, 0, 0);
    cx = W / 2; cy = H / 2 + 8; R = Math.min(W, H) * 0.3; seme = 7; tt = []; anello = [];
    const limite = W + 12, lungo = Math.hypot(cx, cy) + 30, passo = R / 17;
    let r = 0, k = 0;
    const stelle = [];
    while (r < lungo) {
      const dentro = r < R - 0.01, h = dentro ? passo : Math.min(17, passo * 1.12 + (r - R) * 0.012);
      const rm = r + h / 2, n = k === 0 ? 4 : Math.max(6, Math.round((2 * Math.PI * rm) / (h * 1.04))), sf = (k % 2) * (Math.PI / n) - Math.PI / 2;
      const giro = dentro ? 0 : Math.round((r - R) / h) + 1; // 1 osso, 2 conto, 3 cinabro, poi la volta
      if (giro > 4 && giro % 5 === 2) { const m = Math.max(5, Math.round((2 * Math.PI * rm) / 118)); for (let i = 0; i < m; i++) { const a = (i + (giro % 2 ? 0.5 : 0) + 0.13 * giro) * ((2 * Math.PI) / m); stelle.push([cx + rm * Math.cos(a), cy + rm * Math.sin(a), h]); } }
      for (let i = 0; i < n; i++) {
        const a0 = sf + (i * 2 * Math.PI) / n, a1 = sf + ((i + 1) * 2 * Math.PI) / n, am = (a0 + a1) / 2;
        const x = cx + rm * Math.cos(am), y = cy + rm * Math.sin(am);
        if (x < -12 || x > limite || y < -12 || y > H + 12) continue;
        const g = Math.min(1.1, h * 0.085), j = () => (caso() - 0.5) * h * 0.13;
        const p = [[r + g, a0, 1], [r + h - g, a0, 1], [r + h - g, a1, -1], [r + g, a1, -1]].map(([q, a, s]) => { const e = a + (s * g) / Math.max(q, 3); return [cx + q * Math.cos(e) - x + j(), cy + q * Math.sin(e) - y + j()]; });
        const t = { x, y, h, p, d: Math.hypot(x - cx, y - cy), med: dentro, u: (x - cx) / (R * 0.86), v: (y - cy) / (R * 0.86), nome: "lapis", q: null };
        if (giro === 1) t.nome = "osso"; else if (giro === 2) { t.nome = "turchese"; t.ang = i / n; anello.push(t); } else if (giro === 3) t.nome = "cinabro";
        if (dentro) t.nome = "fondo";
        t.giro = giro; tt.push(t);
      }
      r += h; k++;
    }
    for (const t of tt) if (t.giro > 4) for (const [sx, sy, h] of stelle) {
      const dx = Math.abs(t.x - sx), dy = Math.abs(t.y - sy);
      if (dx + dy > h * 2.6) continue;
      if (Math.hypot(dx, dy) < h * 0.62) { t.nome = "osso"; break; }
      if (dx + dy < h * 1.7) t.nome = "oro";
    }
    cornice();
    const m = foto ? leggiFoto(foto) : leggi(figura || "continua");
    for (const t of tt) { if (t.med) t.nome = dove(m, t); t.q = tinta(t.nome); t.k = 0.9 + caso() * 0.2; }
    if (!figura) figura = "continua";
  }
  // il bordo di tessere fra il pavimento e la lastra
  function cornice() {
    const q = document.getElementById("cornice"), g = q.getContext("2d");
    q.width = 17 * D; q.height = Math.round(H * D); q.style.height = H + "px"; g.setTransform(D, 0, 0, D, 0, 0); g.fillStyle = MALTA; g.fillRect(0, 0, 17, H);
    for (let y = 1, i = 0; y < H + 14; y += 15, i++) {
      g.fillStyle = css(tinta(i % 4 ? "osso" : "cinabro"), 0.9 + caso() * 0.2); g.beginPath();
      g.moveTo(2 + caso(), y); g.lineTo(15, y + caso()); g.lineTo(15 - caso(), y + 13); g.lineTo(2, y + 13 - caso()); g.closePath(); g.fill();
    }
  }
  const dove = (m, t) => (Math.abs(t.u) < 1 && Math.abs(t.v) < 1 ? m(t.u, t.v) : "fondo");

  function tessera(t, s, q) { // s = quanto è girata (1 = di faccia)
    const P = t.p;
    c.fillStyle = MALTA; c.beginPath(); // prima la malta, solo nel suo posto
    for (let i = 0; i < 4; i++) c[i ? "lineTo" : "moveTo"](t.x + P[i][0] * 1.07, t.y + P[i][1] * 1.07);
    c.fill();
    if (s < 0.04) return;
    c.fillStyle = css(q, t.k * (0.72 + 0.28 * s)); c.beginPath();
    for (let i = 0; i < 4; i++) c[i ? "lineTo" : "moveTo"](t.x + P[i][0] * s, t.y + P[i][1]);
    c.closePath(); c.fill();
    if (s === 1) { // lo spigolo che prende la luce
      let a = 0; for (let i = 1; i < 4; i++) if (P[i][0] + P[i][1] < P[a][0] + P[a][1]) a = i;
      const n = P[(a + 1) % 4], z = P[(a + 3) % 4];
      c.strokeStyle = css(q, t.k * 1.28); c.lineWidth = 1; c.beginPath();
      c.moveTo(t.x + z[0] * 0.9, t.y + z[1] * 0.9); c.lineTo(t.x + P[a][0] * 0.9, t.y + P[a][1] * 0.9); c.lineTo(t.x + n[0] * 0.9, t.y + n[1] * 0.9); c.stroke();
    }
  }
  function tutto() { c.fillStyle = MALTA; c.fillRect(0, 0, W, H); for (const t of tt) tessera(t, 1, t.q); }

  // ── movimento ─────────────────────────────────────────────────────
  function giro(ora) {
    raf = 0; const resta = [];
    for (const m of moto) {
      const k = (ora - m.da) / m.dura;
      if (k <= 0) { resta.push(m); continue; }
      if (m.entra) { if (k >= 1) tessera(m.t, 1, m.t.q); else { tessera(m.t, 0.2 + 0.8 * k, m.t.q); resta.push(m); } continue; }
      if (k >= 1) { m.t.q = m.a; m.t.m = null; tessera(m.t, 1, m.a); }
      else { const s = Math.abs(Math.cos(Math.PI * k)); tessera(m.t, s, k < 0.5 ? m.t.q : m.a); resta.push(m); }
    }
    moto = resta;
    if (moto.length) raf = requestAnimationFrame(giro); else if (fineEntrata) { const g = fineEntrata; fineEntrata = null; g(); }
  }
  const muovi = () => { if (!raf) raf = requestAnimationFrame(giro); };
  let gettone = 0, quiete = false, fineEntrata = null;
  function cambia(t, nome, ritardo) {
    if (t.nome === nome || (Array.isArray(nome) && Array.isArray(t.nome) && Math.abs(nome[0] - t.nome[0]) + Math.abs(nome[1] - t.nome[1]) + Math.abs(nome[2] - t.nome[2]) < 6)) return;
    t.nome = nome; const a = tinta(nome);
    if (quiete) { t.q = a; tessera(t, 1, a); return; }
    if (t.m) { t.m.a = a; return; } // si sta già girando: arriva al colore nuovo
    t.m = { t, a, da: performance.now() + ritardo, dura: 260 }; moto.push(t.m);
  }

  function arrivano() {
    const ora = performance.now(), max = Math.max(...tt.map((t) => t.d));
    moto = tt.map((t) => ({ t, entra: true, da: ora + 1500 * Math.pow(t.d / max, 0.8) + caso() * 160, dura: 150 }));
  }

  return {
    // posa il pavimento; con l'animazione le tessere arrivano dal centro
    entra(animata) {
      quiete = !animata; posa();
      if (!animata) { tutto(); return Promise.resolve(); }
      c.fillStyle = MALTA; c.fillRect(0, 0, W, H);
      arrivano();
      return new Promise((r) => { fineEntrata = r; muovi(); });
    },
    salta() { if (!fineEntrata) return; moto = []; tutto(); const g = fineEntrata; fineEntrata = null; g(); },
    mostra(nome) {
      gettone++;
      if (nome === figura && !foto) return; figura = nome; foto = null; const m = leggi(nome);
      for (const t of tt) if (t.med) cambia(t, dove(m, t), t.d * 1.1);
      muovi();
    },
    // la miniatura di un progetto, posata nel medaglione; se non c'è, la figura
    foto(url, figuraSeManca) {
      if (!url) return this.mostra(figuraSeManca);
      const mio = ++gettone, im = new Image();
      im.onload = () => {
        if (mio !== gettone) return; // intanto si è scelto altro
        foto = im; const m = leggiFoto(im);
        for (const t of tt) if (t.med) cambia(t, dove(m, t), t.d * 1.1);
        muovi();
      };
      im.src = url;
    },
    // 0..1 = quanta parte dell'anello è d'oro
    conto(q) {
      frazione = q;
      for (const t of anello) cambia(t, t.ang < q ? "oro" : "turchese", 0);
      muovi();
    },
    quieto(v) { quiete = v; },
    rifai() {
      if (!tt.length) return;
      // la finestra che si allarga mentre arrivano le tessere: si riparte sulla misura nuova, senza saltare la posa
      if (fineEntrata && !quiete) { posa(); c.fillStyle = MALTA; c.fillRect(0, 0, W, H); arrivano(); muovi(); return; }
      moto = []; posa(); if (frazione > 0) for (const t of anello) if (t.ang < frazione) { t.nome = "oro"; t.q = tinta("oro"); } tutto(); if (fineEntrata) { const g = fineEntrata; fineEntrata = null; g(); } }
  };
})();
