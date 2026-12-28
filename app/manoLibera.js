// manoLibera.js — Mosaica Workspace Pro
// =====================================================================
//  LE TESSERE DISEGNATE A MANO (cantiere «Mano Libera», Fetta 2)
//  + GLI AIUTI DALLA SCENA (Fetta 3): quadratino di scorcio, timbro «Una» e
//    «Fila», raddrizza sulla superficie — vedi «GLI AIUTI DALLA SCENA».
//
//  Si disegna il CONTORNO di una tessera con la penna o col mouse, e
//  quando il contorno si chiude diventa una tessera vera: un poligono
//  (lati dritti) o un tracciato (con lati curvi), `__shapeType: "custom"`,
//  che la Tavola delle Tessere, gli SVG per il laser, il salvataggio,
//  Ctrl+Z, le copie e la famiglia fantasma trattano come le altre.
//
//  IL GESTO (Mirko, 18/11: «come il perimetro ⬡»)
//   • TAP          = uno spigolo (il punto va dove si è PREMUTO, trappola 247)
//   • Shift + TAP  = un punto morbido (il contorno ci passa curvando)
//   • TRASCINA     = un tratto a mano libera; i tremolii si tolgono, gli
//                    spigoli si tengono (vedi LA PULIZIA)
//   • un tratto che torna al punto di partenza = tessera SUBITO
//   • TAP sul 1° punto / INVIO / DOPPIO-CLIC = chiude il contorno
//   • BACKSPACE (o Ctrl+Z col contorno a metà) = toglie l'ultimo pezzo
//   • ESC = butta il contorno; con nessun contorno, esce
//   • ALT + CLIC su una tessera = la prende come MODELLA
//   • ALT + TRASCINA = sposta il foglio (il pan di sempre)
//
//  LA MODELLA (B3, Mirko 16/11 e 18/11: «selezionata, poi a catena»)
//   La tessera nuova nasce come COPIA della modella — colore, texture,
//   famiglia fantasma, come ⎘ — con la forma disegnata. La modella è la
//   tessera selezionata quando si accende lo strumento; poi ogni tessera
//   nuova fa da modella alla prossima. Alt + clic ne prende un'altra.
//   Senza nessuna: il blu del doppio-clic. La copia passa dalla STESSA
//   porta di ⎘ (toObject con la lista di ⎘ → fromObject): così
//   textureGhost.js la riconosce come copia (`__tgCopy`) e la mette nella
//   famiglia, senza nessuna riga nuova là dentro.
//   La modella si tiene per riferimento e, quando Ctrl+Z ricrea gli oggetti,
//   si ritrova dalla sua firma (customId non va: è sempre "obj_0", trappola
//   345); se è sparita si torna a quella di prima nella catena.
//
//  LA PULIZIA (Mirko 18/11: «anche curvi»)
//   Un tratto si ricampiona a passo fisso, si cercano gli SPIGOLI (dove la
//   mano gira tanto e in poco spazio: l'angolo su un braccio corto è grande
//   e su un braccio doppio non cresce — un arco invece cresce col braccio),
//   e fra uno spigolo e l'altro: se il tratto non si stacca dalla corda più
//   della tolleranza è un LATO DRITTO, altrimenti una CURVA (curve di Bézier
//   cubiche, l'algoritmo di Schneider, con la stessa tolleranza). Due lati
//   dritti si incontrano nel punto dove si incrociano le loro rette (lo
//   spigolo vivo che la mano arrotonda). La tolleranza («Pulizia») è in
//   pixel dello SCHERMO: la mano trema in pixel, non in millimetri; più si
//   ingrandisce il foglio, più il disegno è fine. «Solo lati dritti» fa
//   delle curve una spezzata.
//
//  PATTO: zero righe nei file protetti. Porte usate (con la guardia typeof):
//  canvas, pushState, generateUID, applyHandlePreset, updateHandlesSpacing,
//  hideRadial, px2mm / mm2px, flashToast, view, applyProjectData
//  (rivestita), window.setInspectorSection, window.refreshInspectorContext
//  (rivestita), window.scenaModelli, window.__suspendHistoryPush.
//  Finché lo strumento è spento il modulo non ascolta niente sul foglio.
// =====================================================================
(function () {
  "use strict";

  if (window.__manoLiberaInstallata) return;
  window.__manoLiberaInstallata = true;

  const VERSIONE = "1";

  // ── le misure (px dello SCHERMO) ─────────────────────────────────────
  const TAP_PX = 5; // sotto questo spostamento è un tap
  const CHIUDI_PX = 10; // vicino al 1° punto: chiude
  const AGGANCIA_PX = 10; // un tratto che parte vicino all'ultimo punto ci si attacca
  const DOPPIO_MS = 450; // doppio-clic: due tap entro questo tempo…
  const DOPPIO_PX = 6; // …e questa distanza
  const BRACCIO_PX = 9; // il braccio con cui si misura l'angolo di uno spigolo
  const ANGOLO_SPIGOLO = 30; // gradi: sopra (e con un salto della tangente) è uno spigolo
  const SALTO_SPIGOLO = 30; // gradi: il salto della tangente che fa uno spigolo vero
  const ANGOLO_CURVE = 70; // gradi: fra due lati curvi uno spigolo deve girare almeno così
  const ANGOLO_CURVA_DRITTO = 55; // gradi: idem fra una curva e un lato dritto corto
  const ANGOLO_RACCORDO = 20; // gradi: due curve che si incontrano così si raccordano (niente spigolo)
  const ANGOLO_UNISCI = 12; // gradi: due lati dritti quasi in fila diventano uno
  const PULIZIA_PX = [1, 1.5, 2, 2.5, 3, 4, 5, 6.5, 8, 10]; // livello 1..10
  const PULIZIA_BASE = 5;
  const AREA_MIN_MM2 = 0.3;
  const MAX_CAMPIONI = 6000;
  const BLU_DOPPIO_CLIC = "rgba(0, 5, 255, 0.79)";
  // la lista di ⎘ (radialDuplicateAction in renderer.js): la tessera nuova
  // nasce dalla stessa porta delle copie
  const LISTA_COPIA = ["__shape", "__shapeType", "customId", "__isFreehand", "__isBackground"];
  // quello che di una modella NON passa alla tessera nuova (la forma)
  const GEOMETRIA = [
    "type", "version", "originX", "originY", "left", "top", "width", "height", "scaleX", "scaleY",
    "angle", "flipX", "flipY", "skewX", "skewY", "points", "path", "rx", "ry", "radius", "startAngle",
    "endAngle", "cropX", "cropY", "src", "pathOffset", "clipPath", "__shape", "__shapeType", "customId",
    "__isFreehand", "__isBackground", "__isWatercolor", "objects"
  ];
  const CHIAVE_IMPOSTAZIONI = "mosaica_manoLibera";

  // ── testi ────────────────────────────────────────────────────────────
  function tr(key, params, fallback) {
    if (typeof __t === "function") return __t(key, params, fallback);
    let s = String(fallback != null ? fallback : key);
    if (params) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m));
    return s;
  }
  function avviso(msg) {
    try {
      if (typeof flashToast === "function") flashToast(msg);
      else console.log("[manoLibera]", msg);
    } catch (_) {}
  }
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const r4 = (v) => Math.round(v * 10000) / 10000;
  const pxDaMm = (mm) => (typeof mm2px === "function" ? mm2px(mm) : mm * 3.7795275591);
  const mmDaPx = (px) => (typeof px2mm === "function" ? px2mm(px) : px / 3.7795275591);

  // =====================================================================
  //  LA GEOMETRIA (pura: punti in px LOGICI del foglio)
  // =====================================================================
  const P = (x, y) => ({ x, y });
  const sub = (a, b) => P(a.x - b.x, a.y - b.y);
  const add = (a, b) => P(a.x + b.x, a.y + b.y);
  const mul = (a, k) => P(a.x * k, a.y * k);
  const dot = (a, b) => a.x * b.x + a.y * b.y;
  const crs = (a, b) => a.x * b.y - a.y * b.x;
  const lun = (a) => Math.hypot(a.x, a.y);
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const unit = (a) => {
    const l = lun(a);
    return l > 1e-12 ? P(a.x / l, a.y / l) : P(0, 0);
  };

  function senzaDoppi(pts, eps) {
    const out = [];
    for (const p of pts) if (!out.length || dist(out[out.length - 1], p) > eps) out.push(P(p.x, p.y));
    return out;
  }

  // Ricampiona a passo h lungo la spezzata (ciclico: anche il tratto di
  // chiusura). L'ultimo punto resta l'ultimo punto vero (aperto).
  function ricampiona(pts, h, ciclico) {
    const src = ciclico ? pts.concat([pts[0]]) : pts;
    let L = 0;
    for (let i = 1; i < src.length; i++) L += dist(src[i - 1], src[i]);
    if (L <= 0) return [P(src[0].x, src[0].y)];
    let passo = h;
    if (L / passo > MAX_CAMPIONI) passo = L / MAX_CAMPIONI;
    const n = Math.max(1, Math.round(L / passo));
    passo = L / n;
    const out = [P(src[0].x, src[0].y)];
    let seg = 1, fatto = 0, dSeg = dist(src[0], src[1] || src[0]);
    for (let k = 1; k < n; k++) {
      const obiettivo = k * passo;
      while (seg < src.length - 1 && fatto + dSeg < obiettivo) {
        fatto += dSeg;
        seg++;
        dSeg = dist(src[seg - 1], src[seg]);
      }
      const t = dSeg > 0 ? (obiettivo - fatto) / dSeg : 0;
      const a = src[seg - 1], b = src[seg];
      out.push(P(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t));
    }
    if (!ciclico) out.push(P(src[src.length - 1].x, src[src.length - 1].y));
    return out;
  }

  // Media [1 2 1]/4, `volte` passate; aperto: i capi restano fermi.
  function liscia(pts, volte, ciclico) {
    let a = pts.map((p) => P(p.x, p.y));
    const n = a.length;
    if (n < 3) return a;
    for (let v = 0; v < volte; v++) {
      const b = a.map((p) => P(p.x, p.y));
      for (let i = 0; i < n; i++) {
        if (!ciclico && (i === 0 || i === n - 1)) continue;
        const p0 = a[(i - 1 + n) % n], p2 = a[(i + 1) % n];
        b[i] = P((p0.x + 2 * a[i].x + p2.x) / 4, (p0.y + 2 * a[i].y + p2.y) / 4);
      }
      a = b;
    }
    return a;
  }

  // L'angolo di svolta (gradi, 0..180) in i, coi bracci di k campioni.
  function svolta(pts, i, k, ciclico) {
    const n = pts.length;
    let ia = i - k, ib = i + k;
    if (ciclico) { ia = ((ia % n) + n) % n; ib = ib % n; }
    else { ia = Math.max(0, ia); ib = Math.min(n - 1, ib); }
    const u = sub(pts[i], pts[ia]), w = sub(pts[ib], pts[i]);
    const lu = lun(u), lw = lun(w);
    if (lu < 1e-9 || lw < 1e-9) return 0;
    const c = Math.max(-1, Math.min(1, dot(u, w) / (lu * lw)));
    return (Math.acos(c) * 180) / Math.PI;
  }

  // La tangente in i su UN lato (verso: +1 avanti, −1 indietro): la parabola
  // ai minimi quadrati sui campioni j0..m di quel lato, derivata in 0. Si
  // salta il pezzetto vicino a i (j < j0), dove la mano arrotonda lo
  // spigolo: è la direzione con cui il lato ARRIVA a i. Su una curva liscia
  // la parabola continua la curva e la tangente torna quella vera.
  const _pesi = {};
  function pesiDerivata(m, j0) {
    const chiave = m + "/" + j0;
    if (_pesi[chiave]) return _pesi[chiave];
    // x(t) = a0 + a1 t + a2 t², t = j0..m: a1 = Σ w_t x_t
    let S = [0, 0, 0, 0, 0];
    for (let t = j0; t <= m; t++) for (let e = 0; e < 5; e++) S[e] += Math.pow(t, e);
    const M = [[S[0], S[1], S[2]], [S[1], S[2], S[3]], [S[2], S[3], S[4]]];
    const det = (A) => A[0][0] * (A[1][1] * A[2][2] - A[1][2] * A[2][1]) - A[0][1] * (A[1][0] * A[2][2] - A[1][2] * A[2][0]) + A[0][2] * (A[1][0] * A[2][1] - A[1][1] * A[2][0]);
    const D = det(M);
    const w = [];
    for (let t = 0; t <= m; t++) {
      if (t < j0) { w.push(0); continue; }
      const b = [1, t, t * t];
      const M1 = [[M[0][0], b[0], M[0][2]], [M[1][0], b[1], M[1][2]], [M[2][0], b[2], M[2][2]]];
      w.push(det(M1) / D);
    }
    return (_pesi[chiave] = w);
  }
  function tangenteLato(pts, i, m, verso, ciclico) {
    const n = pts.length;
    const j0 = Math.max(0, Math.min(Math.floor(m / 4), m - 3));
    const w = pesiDerivata(m, j0);
    let x = 0, y = 0;
    for (let t = 0; t <= m; t++) {
      let j = i + verso * t;
      if (ciclico) j = ((j % n) + n) % n;
      else j = Math.max(0, Math.min(n - 1, j));
      x += w[t] * pts[j].x;
      y += w[t] * pts[j].y;
    }
    return unit(P(x * verso, y * verso));
  }
  // Il salto della tangente in i (gradi): 0 su una curva liscia, anche
  // stretta; l'angolo di svolta su uno spigolo, anche arrotondato.
  function salto(pts, i, m, ciclico) {
    const a = tangenteLato(pts, i, m, -1, ciclico), b = tangenteLato(pts, i, m, 1, ciclico);
    const c = Math.max(-1, Math.min(1, dot(a, b)));
    return (Math.acos(c) * 180) / Math.PI;
  }

  // Gli spigoli di un tratto ricampionato: angolo grande sul braccio k E un
  // salto vero della tangente (sul braccio doppio), il più forte nei dintorni.
  function trovaSpigoli(pts, k, ciclico) {
    const n = pts.length;
    const A = new Array(n).fill(0);
    const ok = new Array(n).fill(false);
    for (let i = 0; i < n; i++) {
      if (!ciclico && (i < k || i > n - 1 - k)) continue;
      const a1 = svolta(pts, i, k, ciclico);
      if (a1 < ANGOLO_SPIGOLO) continue;
      const m = ciclico ? 2 * k : Math.min(2 * k, i, n - 1 - i);
      if (m < 3) continue;
      A[i] = a1;
      ok[i] = salto(pts, i, m, ciclico) >= SALTO_SPIGOLO;
    }
    const out = [];
    for (let i = 0; i < n; i++) {
      if (!ok[i]) continue;
      // il più forte nei dintorni (a pari forza, il primo)
      let max = true;
      for (let d = 1; d <= k && max; d++) {
        const l = ciclico ? (i - d + n) % n : i - d, r = ciclico ? (i + d) % n : i + d;
        if (l >= 0 && ok[l] && (A[l] > A[i] || A[l] === A[i])) max = false;
        if (r < n && ok[r] && A[r] > A[i]) max = false;
      }
      if (max) {
        if (out.length && i - out[out.length - 1] <= k) continue;
        out.push(i);
      }
    }
    if (ciclico && out.length > 1 && out[0] + n - out[out.length - 1] <= k) out.pop();
    return out;
  }

  // La deviazione massima dei punti dalla corda primo → ultimo.
  function staccoDallaCorda(pts) {
    const a = pts[0], b = pts[pts.length - 1];
    const ab = sub(b, a), L = lun(ab);
    let m = 0;
    for (const p of pts) {
      const d = L > 1e-9 ? Math.abs(crs(ab, sub(p, a))) / L : dist(p, a);
      if (d > m) m = d;
    }
    return m;
  }

  // Ramer–Douglas–Peucker: gli indici dei punti tenuti.
  function rdp(pts, tol) {
    const keep = new Array(pts.length).fill(false);
    keep[0] = keep[pts.length - 1] = true;
    const pila = [[0, pts.length - 1]];
    while (pila.length) {
      const [i0, i1] = pila.pop();
      const a = pts[i0], b = pts[i1], ab = sub(b, a), L = lun(ab);
      let m = -1, im = -1;
      for (let i = i0 + 1; i < i1; i++) {
        const d = L > 1e-9 ? Math.abs(crs(ab, sub(pts[i], a))) / L : dist(pts[i], a);
        if (d > m) { m = d; im = i; }
      }
      if (m > tol && im > 0) {
        keep[im] = true;
        pila.push([i0, im], [im, i1]);
      }
    }
    const out = [];
    keep.forEach((k, i) => k && out.push(i));
    return out;
  }

  // La retta ai minimi quadrati: { c: baricentro, d: direzione }.
  function rettaLS(pts) {
    let cx = 0, cy = 0;
    for (const p of pts) { cx += p.x; cy += p.y; }
    cx /= pts.length; cy /= pts.length;
    let sxx = 0, sxy = 0, syy = 0;
    for (const p of pts) {
      const dx = p.x - cx, dy = p.y - cy;
      sxx += dx * dx; sxy += dx * dy; syy += dy * dy;
    }
    const th = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    return { c: P(cx, cy), d: P(Math.cos(th), Math.sin(th)) };
  }
  function incrocio(r1, r2) {
    const den = crs(r1.d, r2.d);
    if (Math.abs(den) < 1e-9) return null;
    const t = crs(sub(r2.c, r1.c), r2.d) / den;
    return add(r1.c, mul(r1.d, t));
  }

  // ── Schneider (Graphics Gems, 1990): curve di Bézier cubiche ─────────
  function bez(b, t) {
    const s = 1 - t;
    return P(
      s * s * s * b[0].x + 3 * s * s * t * b[1].x + 3 * s * t * t * b[2].x + t * t * t * b[3].x,
      s * s * s * b[0].y + 3 * s * s * t * b[1].y + 3 * s * t * t * b[2].y + t * t * t * b[3].y
    );
  }
  function bezD1(b, t) {
    const s = 1 - t;
    return P(
      3 * (s * s * (b[1].x - b[0].x) + 2 * s * t * (b[2].x - b[1].x) + t * t * (b[3].x - b[2].x)),
      3 * (s * s * (b[1].y - b[0].y) + 2 * s * t * (b[2].y - b[1].y) + t * t * (b[3].y - b[2].y))
    );
  }
  function bezD2(b, t) {
    return P(
      6 * ((1 - t) * (b[2].x - 2 * b[1].x + b[0].x) + t * (b[3].x - 2 * b[2].x + b[1].x)),
      6 * ((1 - t) * (b[2].y - 2 * b[1].y + b[0].y) + t * (b[3].y - 2 * b[2].y + b[1].y))
    );
  }
  function parametriCorda(d, a, z) {
    const u = [0];
    for (let i = a + 1; i <= z; i++) u.push(u[u.length - 1] + dist(d[i], d[i - 1]));
    const L = u[u.length - 1] || 1;
    return u.map((v) => v / L);
  }
  function generaBezier(d, a, z, u, t1, t2) {
    const p0 = d[a], p3 = d[z];
    let c00 = 0, c01 = 0, c11 = 0, x0 = 0, x1 = 0;
    for (let i = 0; i < u.length; i++) {
      const t = u[i], s = 1 - t;
      const b0 = s * s * s, b1 = 3 * s * s * t, b2 = 3 * s * t * t, b3 = t * t * t;
      const A0 = mul(t1, b1), A1 = mul(t2, b2);
      c00 += dot(A0, A0); c01 += dot(A0, A1); c11 += dot(A1, A1);
      const tmp = sub(d[a + i], add(mul(p0, b0 + b1), mul(p3, b2 + b3)));
      x0 += dot(A0, tmp); x1 += dot(A1, tmp);
    }
    const det = c00 * c11 - c01 * c01;
    let al = det !== 0 ? (x0 * c11 - x1 * c01) / det : 0;
    let ar = det !== 0 ? (c00 * x1 - c01 * x0) / det : 0;
    const L = dist(p0, p3), eps = 1e-6 * L;
    if (!(al > eps) || !(ar > eps) || al > 3 * L || ar > 3 * L) { al = ar = L / 3; }
    return [p0, add(p0, mul(t1, al)), add(p3, mul(t2, ar)), p3];
  }
  function erroreMassimo(d, a, z, b, u) {
    let m = 0, im = Math.floor((z - a + 1) / 2) + a;
    for (let i = a + 1; i < z; i++) {
      const e = dist(bez(b, u[i - a]), d[i]);
      if (e > m) { m = e; im = i; }
    }
    return { m, im };
  }
  function riparametrizza(d, a, z, u, b) {
    return u.map((t, i) => {
      const q = bez(b, t), q1 = bezD1(b, t), q2 = bezD2(b, t);
      const diff = sub(q, d[a + i]);
      const num = dot(diff, q1), den = dot(q1, q1) + dot(diff, q2);
      const nt = den !== 0 ? t - num / den : t;
      return Math.max(0, Math.min(1, nt));
    });
  }
  function adattaCubica(d, a, z, t1, t2, tol, out, prof) {
    if (z - a < 2) {
      const L = dist(d[a], d[z]) / 3;
      out.push([d[a], add(d[a], mul(t1, L)), add(d[z], mul(t2, L)), d[z]]);
      return;
    }
    let u = parametriCorda(d, a, z);
    let b = generaBezier(d, a, z, u, t1, t2);
    let e = erroreMassimo(d, a, z, b, u);
    if (e.m <= tol) { out.push(b); return; }
    if (e.m <= tol * 4) {
      for (let k = 0; k < 12; k++) {
        const up = riparametrizza(d, a, z, u, b);
        b = generaBezier(d, a, z, up, t1, t2);
        e = erroreMassimo(d, a, z, b, up);
        if (e.m <= tol) { out.push(b); return; }
        u = up;
      }
    }
    if ((prof || 0) > 14) { out.push(b); return; }
    const im = Math.max(a + 1, Math.min(z - 1, e.im));
    const tc = unit(sub(d[im - 1], d[im + 1]));
    adattaCubica(d, a, im, t1, tc, tol, out, (prof || 0) + 1);
    adattaCubica(d, im, z, mul(tc, -1), t2, tol, out, (prof || 0) + 1);
  }
  // La tangente a un capo del tratto (verso l'interno), presa a ~braccio.
  function tangenteCapo(pts, daFine, braccio) {
    const n = pts.length;
    const p0 = daFine ? pts[n - 1] : pts[0];
    for (let j = 1; j < n; j++) {
      const q = daFine ? pts[n - 1 - j] : pts[j];
      if (dist(q, p0) >= braccio || j === n - 1) return unit(sub(q, p0));
    }
    return P(0, 0);
  }

  // ── un TRATTO → nodi e lati ─────────────────────────────────────────
  // Ritorna { nodi: [{p, spigolo}], lati: [{t:"L"} | {t:"C", b:[cubiche]}] }
  // con lati[i] da nodi[i] a nodi[i+1]. Ciclico: il primo nodo è anche
  // l'ultimo (non ripetuto); lati.length === nodi.length.
  function lavoraTratto(raw, o, ciclico) {
    const tol = o.tol, h = o.h, k = Math.max(2, Math.round(o.braccio / h));
    let pts = senzaDoppi(raw, h * 0.05);
    if (ciclico && pts.length > 2 && dist(pts[0], pts[pts.length - 1]) < h * 0.5) pts.pop();
    if (pts.length < 2 || (ciclico && pts.length < 3)) return null;
    let R = ricampiona(pts, h, ciclico);
    if (!ciclico && R.length < 3) return { nodi: [{ p: R[0], spigolo: true }, { p: R[R.length - 1], spigolo: true }], lati: [{ t: "L" }] };
    if (ciclico && R.length < 6) return null;
    const S = liscia(R, 2, ciclico);
    let sp = trovaSpigoli(S, k, ciclico);
    const volte = Math.max(1, Math.min(40, Math.round(2 * Math.pow((0.8 * tol) / h, 2))));

    function daSpigoli(sp) {
      // ciclico senza spigoli: una curva chiusa, un nodo morbido
      if (ciclico && !sp.length) {
        const L = liscia(R, volte, true);
        const d = L.concat([L[0]]);
        const t = unit(sub(L[1], L[L.length - 1]));
        if (o.soloDritti) {
          const idx = rdp(d, tol);
          idx.pop();
          if (idx.length < 3) return null;
          return { nodi: idx.map((i) => ({ p: d[i], spigolo: true })), lati: idx.map(() => ({ t: "L" })) };
        }
        const cub = [];
        adattaCubica(d, 0, d.length - 1, t, mul(t, -1), tol, cub, 0);
        return { nodi: [{ p: d[0], spigolo: false }], lati: [{ t: "C", b: cub }] };
      }
      // ciclico con spigoli: si riparte dal primo spigolo (il tratto torna lì)
      let Rr = R, Sr = S, s0 = 0;
      const nR = R.length;
      if (ciclico) {
        s0 = sp[0];
        const n = R.length;
        Rr = R.slice(s0).concat(R.slice(0, s0)).concat([R[s0]]);
        Sr = S.slice(s0).concat(S.slice(0, s0)).concat([S[s0]]);
        sp = sp.map((i) => (i - s0 + n) % n).concat([n]);
        sp.shift(); // lo 0 è il capo
        sp.pop(); // l'n è il capo finale
      }
      const n = Rr.length;
      const confini = [0].concat(sp, [n - 1]);
      const originale = (i) => (ciclico ? (i + s0) % nR : i);
      // i pezzi fra uno spigolo e l'altro
      const pezzi = [];
      for (let j = 0; j < confini.length - 1; j++) {
        const a = confini[j], z = confini[j + 1];
        if (z - a < 1) continue;
        const run = Rr.slice(a, z + 1);
        // i capi: lo spigolo (lisciato appena) o il capo vero del tratto
        const capoA = a === 0 && !ciclico ? Rr[0] : Sr[a];
        const capoZ = z === n - 1 && !ciclico ? Rr[n - 1] : Sr[z];
        run[0] = capoA;
        run[run.length - 1] = capoZ;
        const L = liscia(run, volte, false);
        // dritto? Si guarda il lato SENZA i pezzetti attaccati agli spigoli
        // (lì la mano arrotonda, e lo spigolo trovato cade un filo dentro il
        // lato vicino): deve stare dentro la tolleranza dalla SUA retta.
        const spA = !(a === 0 && !ciclico), spZ = !(z === n - 1 && !ciclico);
        const m = Math.min(k, Math.floor(L.length / 4));
        const dentro = L.slice(spA ? m : 0, L.length - (spZ ? m : 0));
        const base = dentro.length >= 3 ? dentro : L;
        const r = rettaLS(base);
        let dev = 0;
        for (const q of base) dev = Math.max(dev, Math.abs(crs(r.d, sub(q, r.c))));
        pezzi.push({ a, z, pts: L, retta: r, dritto: dev <= tol && staccoDallaCorda(L) <= 3 * tol });
      }
      if (!pezzi.length) return null;
      // seconda passata: uno «spigolo» fra due lati curvi che gira meno di
      // ANGOLO_CURVE è la punta stretta di una curva: si toglie e si rifà
      const togli = [];
      for (let j = 0; j < pezzi.length; j++) {
        const prima = j > 0 ? pezzi[j - 1] : ciclico ? pezzi[pezzi.length - 1] : null;
        if (!prima) continue; // (ciclico con un pezzo solo: lui stesso)
        const io = originale(pezzi[j].a);
        // un lato dritto CORTO accanto a una curva, con uno spigolo debole, è
        // un pezzo di curva stretta preso per dritto (un tondo piccolo)
        const corto = (pz) => pz.dritto && dist(pz.pts[0], pz.pts[pz.pts.length - 1]) < 3 * o.braccio;
        const curve = !prima.dritto && !pezzi[j].dritto;
        const misto = (!prima.dritto && corto(pezzi[j])) || (!pezzi[j].dritto && corto(prima));
        if (!curve && !misto) continue;
        if (svolta(S, io, k, ciclico) < (curve ? ANGOLO_CURVE : ANGOLO_CURVA_DRITTO)) togli.push(io);
      }
      if (togli.length) return { togli };
      // i nodi agli spigoli: due lati dritti si incontrano dove si incrociano
      // le loro rette (lo spigolo vivo che la mano ha arrotondato)
      const braccioL = o.braccio;
      const retta = (pz) => pz.retta;
      const nodi = [];
      const nP = pezzi.length;
      for (let j = 0; j <= nP; j++) {
        let p;
        if (j === 0) p = pezzi[0].pts[0];
        else if (j === nP) p = pezzi[nP - 1].pts[pezzi[nP - 1].pts.length - 1];
        else p = pezzi[j].pts[0];
        const prima = j > 0 ? pezzi[j - 1] : ciclico ? pezzi[nP - 1] : null;
        const dopo = j < nP ? pezzi[j] : ciclico ? pezzi[0] : null;
        if (prima && dopo && prima !== dopo && prima.dritto && dopo.dritto) {
          const r1 = retta(prima), r2 = retta(dopo);
          const ang = (Math.acos(Math.min(1, Math.abs(dot(r1.d, r2.d)))) * 180) / Math.PI;
          const x = ang >= 20 ? incrocio(r1, r2) : null;
          if (x && dist(x, p) <= 3 * braccioL) p = x;
        }
        nodi.push({ p, spigolo: true });
      }
      if (ciclico) nodi[nP] = nodi[0];
      // i lati
      const outNodi = [nodi[0]], outLati = [];
      pezzi.forEach((pz, j) => {
        const A = nodi[j].p, Z = nodi[j + 1].p;
        if (pz.dritto) {
          outLati.push({ t: "L" });
          outNodi.push(nodi[j + 1]);
          return;
        }
        const d = pz.pts.slice();
        d[0] = A;
        d[d.length - 1] = Z;
        if (o.soloDritti) {
          const idx = rdp(d, tol);
          for (let q = 1; q < idx.length; q++) {
            outLati.push({ t: "L" });
            outNodi.push(q === idx.length - 1 ? nodi[j + 1] : { p: d[idx[q]], spigolo: true });
          }
          return;
        }
        // le tangenti ai capi: a uno spigolo quella con cui il lato ci arriva
        // (la parabola che salta l'arrotondamento), a un capo libero la corda
        const mm = Math.min(2 * k, pz.z - pz.a);
        const capoLiberoA = pz.a === 0 && !ciclico, capoLiberoZ = pz.z === n - 1 && !ciclico;
        const t1 = !capoLiberoA && mm >= 3 ? tangenteLato(Sr, pz.a, mm, 1, false) : tangenteCapo(d, false, braccioL);
        const t2 = !capoLiberoZ && mm >= 3 ? mul(tangenteLato(Sr, pz.z, mm, -1, false), -1) : tangenteCapo(d, true, braccioL);
        const cub = [];
        adattaCubica(d, 0, d.length - 1, lun(t1) > 0 ? t1 : tangenteCapo(d, false, braccioL), lun(t2) > 0 ? t2 : tangenteCapo(d, true, braccioL), tol, cub, 0);
        outLati.push({ t: "C", b: cub });
        outNodi.push(nodi[j + 1]);
      });
      if (ciclico) outNodi.pop();
      // un nodo fra due curve che si raccordano (la punta stretta di un'ovale,
      // presa per spigolo) non è uno spigolo: non conta come lato
      const nn = outNodi.length;
      for (let i = 0; i < nn; i++) {
        const lp = ciclico ? outLati[(i - 1 + nn) % nn] : outLati[i - 1], ln = outLati[i];
        if (!lp || !ln || lp.t !== "C" || ln.t !== "C") continue;
        const bp = lp.b[lp.b.length - 1], bn = ln.b[0];
        const u = unit(sub(bp[3], bp[2])), w = unit(sub(bn[1], bn[0]));
        if (lun(u) > 0 && lun(w) > 0 && (Math.acos(Math.max(-1, Math.min(1, dot(u, w)))) * 180) / Math.PI < ANGOLO_RACCORDO) outNodi[i] = Object.assign({}, outNodi[i], { spigolo: false });
      }
  return { nodi: outNodi, lati: outLati };
    }
    let ris = null;
    for (let giro = 0; giro < 12; giro++) {
      ris = daSpigoli(sp.slice());
      if (!ris || !ris.togli) break;
      sp = sp.filter((i) => ris.togli.indexOf(i) < 0);
      ris = null;
    }
    return ris;
  }

  // ── tutti i pezzi del contorno → un contorno chiuso (o aperto) ──────
  // pezzi: [{t:"tap", p, morbido} | {t:"tratto", punti, chiude?}]
  // o: { tol, h, braccio, aggancia, soloDritti }   (px logici)
  function componi(pezzi, o, aperto) {
    const nodi = [], lati = [];
    if (!pezzi.length) return { nodi, lati, chiuso: false };
    // un tratto solo che torna al punto di partenza: si lavora ciclico
    if (!aperto && pezzi.length === 1 && pezzi[0].t === "tratto" && pezzi[0].chiude) {
      const r = lavoraTratto(pezzi[0].punti, o, true);
      if (!r) return { nodi, lati, chiuso: false };
      return unisciQuasiDritti({ nodi: r.nodi, lati: r.lati, chiuso: true });
    }
    const push = (nodo, lato) => {
      if (nodi.length) lati.push(lato || { t: "L" });
      nodi.push(nodo);
    };
    for (const pz of pezzi) {
      if (pz.t === "tap") {
        push({ p: P(pz.p.x, pz.p.y), spigolo: !pz.morbido, morbido: !!pz.morbido, fisso: true });
        continue;
      }
      const punti = pz.punti.slice();
      // si attacca all'ultimo punto se ci parte vicino
      if (nodi.length && dist(punti[0], nodi[nodi.length - 1].p) <= o.aggancia) punti[0] = nodi[nodi.length - 1].p;
      if (pz.chiude && nodi.length) punti[punti.length - 1] = nodi[0].p;
      const r = lavoraTratto(punti, o, false);
      if (!r) continue;
      r.nodi.forEach((nd, i) => {
        if (i === 0) {
          if (nodi.length && dist(nd.p, nodi[nodi.length - 1].p) < 1e-9) return; // è l'ultimo nodo
          push(nd);
          return;
        }
        lati.push(r.lati[i - 1]);
        nodi.push(nd);
      });
    }
    if (aperto) return { nodi, lati, chiuso: false };
    if (nodi.length < 2) return { nodi, lati, chiuso: false };
    // la chiusura: se l'ultimo nodo È il primo, si toglie; altrimenti un lato dritto
    if (dist(nodi[nodi.length - 1].p, nodi[0].p) < 1e-9) {
      const ultimo = nodi.pop();
      if (ultimo.fisso) nodi[0].fisso = true;
    } else lati.push({ t: "L" });
    return unisciQuasiDritti(morbidi({ nodi, lati, chiuso: true }));
  }

  // I punti morbidi (Shift + tap): i lati dritti che li toccano diventano
  // curve che ci passano senza spigolo (tangente come Catmull-Rom).
  function morbidi(C) {
    const n = C.nodi.length;
    if (!C.nodi.some((nd) => nd.morbido)) return C;
    const tang = C.nodi.map((nd, i) => {
      if (!nd.morbido) return null;
      const a = C.nodi[(i - 1 + n) % n].p, b = C.nodi[(i + 1) % n].p;
      return mul(sub(b, a), 0.5);
    });
    C.lati = C.lati.map((l, i) => {
      if (l.t !== "L") return l;
      const j = (i + 1) % n;
      const A = C.nodi[i].p, Z = C.nodi[j].p;
      if (!C.nodi[i].morbido && !C.nodi[j].morbido) return l;
      const t = sub(Z, A);
      const c1 = C.nodi[i].morbido ? add(A, mul(tang[i], 1 / 3)) : add(A, mul(t, 1 / 3));
      const c2 = C.nodi[j].morbido ? sub(Z, mul(tang[j], 1 / 3)) : sub(Z, mul(t, 1 / 3));
      return { t: "C", b: [[A, c1, c2, Z]] };
    });
    return C;
  }

  // Due lati dritti quasi in fila (un nodo che non è uno spigolo vero, e non
  // un tap) diventano un lato solo.
  function unisciQuasiDritti(C) {
    let cambiato = true;
    while (cambiato && C.nodi.length > 3) {
      cambiato = false;
      const n = C.nodi.length;
      for (let i = 0; i < n; i++) {
        const nd = C.nodi[i];
        if (nd.fisso || nd.morbido) continue;
        const lp = C.lati[(i - 1 + n) % n], ln = C.lati[i];
        if (lp.t !== "L" || ln.t !== "L") continue;
        const a = C.nodi[(i - 1 + n) % n].p, b = C.nodi[(i + 1) % n].p;
        const u = sub(nd.p, a), w = sub(b, nd.p);
        if (lun(u) < 1e-9 || lun(w) < 1e-9) { togliNodo(C, i); cambiato = true; break; }
        const ang = (Math.acos(Math.max(-1, Math.min(1, dot(u, w) / (lun(u) * lun(w))))) * 180) / Math.PI;
        if (ang < ANGOLO_UNISCI) { togliNodo(C, i); cambiato = true; break; }
      }
    }
    return C;
  }
  function togliNodo(C, i) {
    const n = C.nodi.length;
    C.nodi.splice(i, 1);
    C.lati.splice((i - 1 + n) % n, 1); // resta il lato i (dritto), che parte dal nodo prima
    // tolto il nodo 0, il lato rimasto (il vecchio 0) è quello dall'ultimo
    // nodo al nuovo primo: va in fondo
    if (i === 0) C.lati.push(C.lati.shift());
  }

  // Il contorno come segmenti assoluti: p0 e [{t:"L", p} | {t:"C", c1, c2, p}]
  function segmenti(C) {
    const out = [];
    const n = C.nodi.length;
    const nl = C.chiuso ? n : n - 1;
    for (let i = 0; i < nl; i++) {
      const l = C.lati[i], Z = C.nodi[(i + 1) % n].p;
      if (!l) break;
      if (l.t === "L") out.push({ t: "L", p: Z });
      else l.b.forEach((b, q) => out.push({ t: "C", c1: b[1], c2: b[2], p: q === l.b.length - 1 ? Z : b[3] }));
    }
    return { p0: n ? C.nodi[0].p : null, segs: out };
  }
  function appiattisci(sg, passi) {
    const out = [sg.p0];
    let cur = sg.p0;
    for (const s of sg.segs) {
      if (s.t === "L") out.push(s.p);
      else {
        const b = [cur, s.c1, s.c2, s.p];
        for (let k = 1; k <= passi; k++) out.push(bez(b, k / passi));
      }
      cur = s.p;
    }
    return out;
  }
  function areaPoligono(pts) {
    let a = 0;
    for (let i = 0, n = pts.length; i < n; i++) a += crs(pts[i], pts[(i + 1) % n]);
    return a / 2;
  }
  function segInterseca(a, b, c, d) {
    const d1 = crs(sub(b, a), sub(c, a)), d2 = crs(sub(b, a), sub(d, a));
    const d3 = crs(sub(d, c), sub(a, c)), d4 = crs(sub(d, c), sub(b, c));
    return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
  }
  function siIncrocia(poly) {
    const pts = poly.slice();
    if (pts.length > 2 && dist(pts[0], pts[pts.length - 1]) < 1e-9) pts.pop();
    const n = pts.length;
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      for (let j = i + 2; j < n; j++) {
        if (i === 0 && j === n - 1) continue;
        if (segInterseca(a, b, pts[j], pts[(j + 1) % n])) return true;
      }
    }
    return false;
  }
  function stringaPath(sg) {
    const f = (v) => String(r4(v));
    let d = "M " + f(sg.p0.x) + " " + f(sg.p0.y);
    for (const s of sg.segs) {
      if (s.t === "L") d += " L " + f(s.p.x) + " " + f(s.p.y);
      else d += " C " + f(s.c1.x) + " " + f(s.c1.y) + " " + f(s.c2.x) + " " + f(s.c2.y) + " " + f(s.p.x) + " " + f(s.p.y);
    }
    return d + " Z";
  }

  // La forma pronta (o il perché no). opzioni in px logici.
  function forma(pezzi, o) {
    const C = componi(pezzi, o, false);
    if (!C.chiuso || !C.nodi.length) return { ok: false, motivo: "pochi" };
    const sg = segmenti(C);
    const curvi = C.lati.filter((l) => l.t === "C").length;
    const spigoli = C.nodi.filter((nd) => nd.spigolo).length;
    if (!curvi && C.nodi.length < 3) return { ok: false, motivo: "pochi" };
    const piatto = appiattisci(sg, 24);
    if (siIncrocia(curvi ? piatto : C.nodi.map((nd) => nd.p))) return { ok: false, motivo: "incrocio" };
    const area = Math.abs(areaPoligono(piatto));
    const mm = mmDaPx(1);
    if (area * mm * mm < AREA_MIN_MM2) return { ok: false, motivo: "piccola" };
    return {
      ok: true,
      C, sg,
      poligono: curvi ? null : C.nodi.map((nd) => P(r4(nd.p.x), r4(nd.p.y))),
      path: curvi ? stringaPath(sg) : null,
      lati: spigoli || (curvi ? 0 : C.nodi.length),
      curvi,
      area_mm2: area * mm * mm
    };
  }

  // =====================================================================
  //  LO STATO
  // =====================================================================
  const V = {
    attiva: false,
    pezzi: [], // il contorno in corso
    premuto: null, // il gesto del momento
    catena: [], // le modelle { o, f: firma }, l'ultima in fondo
    ultima: null, // l'ultima tessera disegnata { o, f }
    fatte: 0,
    creando: false,
    ultimoTap: null,
    cursore: null,
    velo: null,
    svg: null,
    aiuti: null // Fetta 3: lo stato degli aiuti dalla scena (o null)
  };
  const IMP = {
    pulizia: PULIZIA_BASE, soloDritti: false,
    // Fetta 3: gli aiuti dalla scena
    quadratino: true, timbro: "spento", lungo: 8, traverso: 8, fuga: 1, raddrizzaSola: false
  };
  const misura = (v, d, min, max) => (Number.isFinite(Number(v)) ? Math.max(min, Math.min(max, Number(v))) : d);
  try {
    const s = JSON.parse(localStorage.getItem(CHIAVE_IMPOSTAZIONI) || "null");
    if (s && typeof s === "object") {
      if (Number.isFinite(Number(s.pulizia))) IMP.pulizia = Math.max(1, Math.min(10, Math.round(Number(s.pulizia))));
      IMP.soloDritti = !!s.soloDritti;
      if (s.quadratino != null) IMP.quadratino = !!s.quadratino;
      if (["spento", "una", "fila"].includes(s.timbro)) IMP.timbro = s.timbro;
      IMP.lungo = misura(s.lungo, 8, 0.5, 200);
      IMP.traverso = misura(s.traverso, 8, 0.5, 200);
      IMP.fuga = misura(s.fuga, 1, 0, 50);
      IMP.raddrizzaSola = !!s.raddrizzaSola;
    }
  } catch (_) {}
  function salvaImpostazioni() {
    try { localStorage.setItem(CHIAVE_IMPOSTAZIONI, JSON.stringify(IMP)); } catch (_) {}
  }

  // ── lo schermo ───────────────────────────────────────────────────────
  // px schermo per px logico del foglio (lo zoom è CSS sul #paper)
  function scalaSchermo() {
    try {
      const r = canvas.upperCanvasEl.getBoundingClientRect();
      const w = canvas.getWidth();
      return r.width > 0 && w > 0 ? r.width / w : 1;
    } catch (_) {
      return 1;
    }
  }
  // Il punto LOGICO sotto il puntatore: col rettangolo VERO della tela
  // (getPointer di Fabric usa un _offset che il pan può lasciare vecchio).
  function punto(e) {
    const r = canvas.upperCanvasEl.getBoundingClientRect();
    return P(((e.clientX - r.left) * canvas.getWidth()) / r.width, ((e.clientY - r.top) * canvas.getHeight()) / r.height);
  }
  function opzioni() {
    const s = scalaSchermo();
    const tolS = PULIZIA_PX[Math.max(1, Math.min(10, IMP.pulizia)) - 1];
    const tol = tolS / s;
    const braccio = BRACCIO_PX / s;
    return { tol, h: Math.min(tol / 2, braccio / 6), braccio, aggancia: AGGANCIA_PX / s, soloDritti: !!IMP.soloDritti, s };
  }
  function puliziaMm() {
    return mmDaPx(opzioni().tol);
  }

  // ── la modella ───────────────────────────────────────────────────────
  function puoEssereModella(o) {
    if (!o || !o.canvas) return false;
    if (o.type === "activeSelection" || o.type === "group" || o.type === "image") return false;
    if (o.__isFreehand || o.__isWatercolor || o.__isBackground || o.excludeFromExport) return false;
    if (typeof backgroundImageObject !== "undefined" && o === backgroundImageObject) return false;
    if (typeof paperTextureObject !== "undefined" && o === paperTextureObject) return false;
    return ["rect", "circle", "ellipse", "polygon", "path", "triangle", "polyline"].includes(o.type);
  }
  // ⚠ customId NON distingue le tessere: generateUID() di renderer.js dà
  // sempre "obj_0" (trappola 345). La modella si tiene per RIFERIMENTO; Ctrl+Z
  // e l'apertura ricreano gli oggetti, e allora la si ritrova dalla sua FIRMA
  // (tipo, posizione, misure, colore, forma), presa l'ultima volta che c'era.
  function firma(o) {
    try {
      const f = o.fill;
      const fs = typeof f === "string" ? f : f && f.__texId ? "tex:" + f.__texId : o.__textureId ? "tex:" + o.__textureId : "";
      const g = o.type === "polygon" || o.type === "polyline" ? o.points.map((q) => r4(q.x) + "," + r4(q.y)).join(";")
        : o.type === "path" ? JSON.stringify(o.path) : o.type === "circle" ? String(r4(o.radius)) : "";
      return [o.type, r4(o.left), r4(o.top), r4(o.width), r4(o.height), r4(o.scaleX), r4(o.scaleY), r4(o.angle || 0),
        !!o.flipX, !!o.flipY, fs, o.__shapeType || "", g].join("|");
    } catch (_) {
      return null;
    }
  }
  function sulFoglio(o) {
    return !!o && typeof canvas !== "undefined" && canvas && o.canvas === canvas && canvas.getObjects().indexOf(o) >= 0;
  }
  // Il riferimento vivo di una voce { o, f } (o la ritrova dalla firma)
  function vivo(v) {
    if (!v) return null;
    if (sulFoglio(v.o) && puoEssereModella(v.o)) {
      v.f = firma(v.o) || v.f;
      return v.o;
    }
    if (!v.f || typeof canvas === "undefined" || !canvas) return null;
    const objs = canvas.getObjects();
    for (let i = objs.length - 1; i >= 0; i--) {
      if (puoEssereModella(objs[i]) && firma(objs[i]) === v.f) {
        v.o = objs[i];
        return v.o;
      }
    }
    return null;
  }
  function modella() {
    for (let i = V.catena.length - 1; i >= 0; i--) {
      const o = vivo(V.catena[i]);
      if (o) return o;
    }
    return null;
  }
  function impostaModella(o) {
    if (!o || !puoEssereModella(o)) return false;
    V.catena = V.catena.filter((v) => v.o !== o);
    V.catena.push({ o, f: firma(o) });
    if (V.catena.length > 50) V.catena.shift();
    aggiornaPannello();
    disegna();
    return true;
  }
  // La tessera sotto un punto (la più in alto), per Alt + clic
  function tesseraSotto(p) {
    const objs = canvas.getObjects();
    for (let i = objs.length - 1; i >= 0; i--) {
      const o = objs[i];
      if (!puoEssereModella(o) || o.visible === false) continue;
      try {
        if (!o.containsPoint(new fabric.Point(p.x, p.y), null, true)) continue;
      } catch (_) {
        continue;
      }
      if (o.type === "polygon" || o.type === "polyline") {
        const W = verticiSulFoglio(o);
        if (W && !dentro(p, W)) continue;
      }
      return o;
    }
    return null;
  }
  function verticiSulFoglio(o) {
    try {
      const M = o.calcTransformMatrix();
      return o.points.map((q) => {
        const t = fabric.util.transformPoint(new fabric.Point(q.x - o.pathOffset.x, q.y - o.pathOffset.y), M);
        return P(t.x, t.y);
      });
    } catch (_) {
      return null;
    }
  }
  function dentro(p, poly) {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i], b = poly[j];
      if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
    }
    return c;
  }

  // =====================================================================
  //  LA TESSERA
  // =====================================================================
  // L'oggetto scritto della modella, come lo scrive ⎘: textureGhost.js
  // (porta di toObject) ci mette il segno della famiglia e il segnale di
  // copia. Della modella si tiene l'aspetto, la forma è quella nuova.
  function oggettoDallaModella(m) {
    let o = null;
    if (m) {
      try { o = m.toObject(LISTA_COPIA); } catch (e) { console.warn("[manoLibera] toObject", e); o = null; }
    }
    if (!o) o = { fill: BLU_DOPPIO_CLIC };
    GEOMETRIA.forEach((k) => delete o[k]);
    o.originX = "center";
    o.originY = "center";
    return o;
  }

  function creaTessera(F, opz) {
    opz = opz || {};
    return new Promise((res) => {
      const m = modella();
      const o = oggettoDallaModella(m);
      const rec = {
        type: "custom",
        manoLibera: {
          v: 1,
          lati: F.lati,
          curvi: F.curvi,
          pulizia_mm: Math.round(puliziaMm() * 1000) / 1000,
          soloDritti: !!IMP.soloDritti
        }
      };
      if (F.extra) Object.assign(rec.manoLibera, F.extra);
      const fatto = (t) => {
        if (!t) { res(null); return; }
        t.set({ selectable: true, evented: true, hasControls: true, hasBorders: true, objectCaching: false });
        t.__shapeType = "custom";
        t.__shape = rec;
        t.customId = typeof generateUID === "function" ? generateUID() : "ml_" + Date.now() + "_" + Math.floor(Math.random() * 1e6);
        try { t.setControlsVisibility({ tl: true, tr: true, bl: true, br: true, ml: true, mr: true, mt: true, mb: true, mtr: true }); } catch (_) {}
        try { if (typeof applyHandlePreset === "function") applyHandlePreset(t); } catch (_) {}
        try { if (typeof updateHandlesSpacing === "function") updateHandlesSpacing(t); } catch (_) {}
        t.setCoords();
        // una voce sola di Ctrl+Z per tessera (l'aggiunta non la fa da sé)
        const sospesa = !!window.__suspendHistoryPush;
        window.__suspendHistoryPush = true;
        try { canvas.add(t); } finally { window.__suspendHistoryPush = sospesa; }
        if (opz.storia !== false) {
          try { if (typeof pushState === "function") pushState(); } catch (e) { console.warn("[manoLibera] pushState", e); }
        }
        canvas.requestRenderAll();
        res(t);
      };
      try {
        if (F.poligono) {
          o.type = "polygon";
          o.points = F.poligono.map((q) => ({ x: q.x, y: q.y }));
          fabric.Polygon.fromObject(o, fatto);
        } else {
          o.type = "path";
          o.path = F.path;
          fabric.Path.fromObject(o, fatto);
        }
      } catch (e) {
        console.warn("[manoLibera] fromObject", e);
        res(null);
      }
    });
  }

  async function chiudi() {
    if (!V.attiva || V.creando || !V.pezzi.length) return null;
    const F = forma(V.pezzi, opzioni());
    if (!F.ok) {
      if (F.motivo === "incrocio") avviso(tr("manoLibera.toast.incrocio", null, "✍️ Il contorno si incrocia: togli l'ultimo pezzo (Backspace) o ridisegnalo"));
      else if (F.motivo === "piccola") avviso(tr("manoLibera.toast.piccola", null, "✍️ La tessera è troppo piccola"));
      else avviso(tr("manoLibera.toast.pochi", null, "✍️ Servono almeno tre spigoli (o un tratto che si chiude)"));
      disegna();
      return null;
    }
    // Fetta 3: «raddrizza da sola» una tessera a 4 lati sopra un modello
    if (IMP.raddrizzaSola && F.poligono && F.poligono.length === 4 && aiutiPronti()) {
      const r = raddrizzaPunti(F.poligono);
      if (r.ok) {
        F.poligono = r.punti;
        F.extra = { scorcio: { modo: "raddrizzata", uid: r.uid } };
      }
    }
    V.creando = true;
    let t = null;
    try {
      t = await creaTessera(F);
    } finally {
      V.creando = false;
    }
    if (!t) {
      avviso(tr("manoLibera.toast.errore", null, "⚠️ Non sono riuscito a creare la tessera"));
      return null;
    }
    V.pezzi = [];
    V.ultimoTap = null;
    V.ultima = { o: t, f: firma(t) };
    V.fatte++;
    impostaModella(t);
    disegna();
    return t;
  }
  function togliUltimo() {
    if (!V.pezzi.length) return false;
    V.pezzi.pop();
    V.ultimoTap = null;
    disegna();
    aggiornaPannello();
    return true;
  }
  function butta() {
    const c = V.pezzi.length > 0;
    V.pezzi = [];
    V.premuto = null;
    V.ultimoTap = null;
    disegna();
    aggiornaPannello();
    return c;
  }

  // =====================================================================
  //  GLI AIUTI DALLA SCENA (Fetta 3)
  //
  //  Con uno sfondo fissato dalla 🧊 Scena, scenaModelli.aiuti risponde
  //  ESATTO (un raggio dall'occhio contro i modelli nella posa del Fissa):
  //  sotto questo punto del foglio c'è il punto P della superficie, con la
  //  normale N verso chi guarda. Da lì:
  //   • il QUADRATINO DI SCORCIO: una tessera L × L' mm appoggiata sul piano
  //     che tocca la superficie in P, coi lati lungo la verticale del modello
  //     e la sua orizzontale, proiettata con l'occhio della scena: è come
  //     l'occhio la vede. Si vede sotto la penna (guida);
  //   • il TIMBRO «Una»: un tap la mette (dritta); premi e trascina = la
  //     tessera gira come il trascinamento (la direzione del foglio si porta
  //     sul piano della superficie con lo jacobiano della proiezione);
  //   • il TIMBRO «Fila»: un tratto sulla superficie = una fila di tessere,
  //     una ogni L + fuga mm MISURATI SULLA SUPERFICIE (sul tratto riportato
  //     in 3D), ognuna girata lungo il tratto;
  //   • RADDRIZZA: i 4 angoli di una tessera disegnata a mano si riportano
  //     sulla superficie, sul piano che la tocca al centro, e lì diventano un
  //     rettangolo vero (90°), che si riproietta. Pulsante e «da sola».
  //  Le misure sono mm della SCENA: sul piano del foglio (z = 0) sono mm del
  //  mosaico; dietro il foglio la tessera si vede più piccola, davanti più
  //  grande (è lo scorcio). Su una curva di raggio R gli spigoli della tessera
  //  piatta si staccano di ~L²/(8R) dalla superficie (come una tessera vera).
  //  Dove la superficie si vede di taglio la tessera diventa una striscia:
  //  sotto VISTA_MIN o sotto LATO_MIN_MM sul foglio non si mette.
  // =====================================================================
  const VISTA_MIN = 0.12; // coseno fra la normale e lo sguardo (≈ 83°)
  const LATO_MIN_MM = 0.5; // il lato più corto della tessera vista, sul foglio
  const PASSO_FILA_MM = 0.4; // il tratto della fila si legge ogni tanto sul foglio
  const AI = () => (window.scenaModelli && window.scenaModelli.aiuti) || null;
  function aiutiFissati() {
    const a = AI();
    try { return !!(a && a.fissata()); } catch (_) { return false; }
  }
  function aiutiPronti() {
    const a = AI();
    try { return !!(a && a.fissata() && a.pronti() && sfondoGiusto()); } catch (_) { return false; }
  }
  // Lo sfondo di adesso è la foto della scena fissata? (un'altra immagine
  // caricata dopo il Fissa: gli aiuti si spengono). Senza sfondo: sì.
  function sfondoGiusto() {
    const a = AI();
    const f = a && a.foto ? a.foto() : null;
    const bg = typeof backgroundImageObject !== "undefined" ? backgroundImageObject : null;
    if (!f || !bg) return true;
    const el = bg.getElement ? bg.getElement() : null;
    const w = (el && (el.naturalWidth || el.width)) || bg.width, h = (el && (el.naturalHeight || el.height)) || bg.height;
    return Math.abs(w - f.w) <= 1 && Math.abs(h - f.h) <= 1;
  }
  async function preparaAiuti() {
    const a = AI();
    if (!a || !a.fissata()) { V.aiuti = null; aggiornaPannello(); return null; }
    V.aiuti = { preparando: true };
    aggiornaPannello();
    let st = null;
    try { st = await a.prepara(); } catch (e) { console.warn("[manoLibera] aiuti", e); st = { ok: false, motivo: "errore", mancano: [] }; }
    V.aiuti = st;
    aggiornaPannello();
    disegna();
    return st;
  }

  // ── i vettori dello spazio (array [x, y, z], mm, y in su) ───────────
  const a3 = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const s3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const k3 = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const d3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const x3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const l3 = (a) => Math.hypot(a[0], a[1], a[2]);
  const n3 = (a) => { const l = l3(a); return l > 1e-12 ? k3(a, 1 / l) : [0, 0, 0]; };
  const sulPiano = (v, n) => s3(v, k3(n, d3(v, n))); // la parte di v che sta sul piano di normale n

  // il foglio (px logici) ↔ i mm del foglio (y in giù) ↔ lo spazio.
  // Si passa per l'IMMAGINE DI SFONDO com'è sulla tela: di solito è in scala
  // mm2px esatta, ma i pulsanti ↶ ↷ la girano (rotation 90/180/270), e allora
  // gli aiuti devono girare con lei per combaciare con quello che si vede
  // (trappola 349). Senza lo sfondo: mm2px.
  function mappaSfondo() {
    try {
      const bg = typeof backgroundImageObject !== "undefined" ? backgroundImageObject : null;
      const a = AI();
      const oc = a && a.occhio ? a.occhio() : null;
      if (!bg || !oc || !bg.width || !bg.height) return null;
      const M = bg.calcTransformMatrix();
      return { M, inv: fabric.util.invertTransform(M), w: bg.width, h: bg.height, W: oc.W, H: oc.H };
    } catch (_) {
      return null;
    }
  }
  let _mappa = null, _mappaQuando = 0;
  function mappa() {
    const t = performance.now();
    if (!_mappa || t - _mappaQuando > 250) { _mappa = mappaSfondo(); _mappaQuando = t; }
    return _mappa;
  }
  function mmDaFoglioPx(p) {
    const m = mappa();
    if (!m) return [mmDaPx(p.x), mmDaPx(p.y)];
    const q = fabric.util.transformPoint(new fabric.Point(p.x, p.y), m.inv);
    return [((q.x + m.w / 2) / m.w) * m.W, ((q.y + m.h / 2) / m.h) * m.H];
  }
  function foglioPxDaMm(x, y) {
    const m = mappa();
    if (!m) return P(pxDaMm(x), pxDaMm(y));
    const q = fabric.util.transformPoint(new fabric.Point((x / m.W) * m.w - m.w / 2, (y / m.H) * m.h - m.h / 2), m.M);
    return P(q.x, q.y);
  }
  function toccaPx(p) {
    const a = AI();
    if (!a || !p) return null;
    try { const mm = mmDaFoglioPx(p); return a.tocca(mm[0], mm[1]); } catch (_) { return null; }
  }
  function proiettaPx(q) {
    const r = AI().proietta(q);
    return r ? foglioPxDaMm(r[0], r[1]) : null;
  }
  // La verticale del modello sul piano che tocca la superficie (se la
  // superficie è quasi orizzontale: la direzione che si allontana dall'occhio)
  function verticale(n) {
    let u = sulPiano([0, 1, 0], n);
    if (l3(u) < 0.25) u = sulPiano([0, 0, -1], n);
    return n3(u);
  }
  // La direzione sul piano della superficie che, vista, va come dir (px del
  // foglio): lo jacobiano della proiezione in P, invertito.
  function tangenteDaFoglio(hit, dir) {
    const e1 = verticale(hit.n), e2 = n3(x3(e1, hit.n));
    const h = 0.5;
    const s0 = proiettaPx(hit.p), s1 = proiettaPx(a3(hit.p, k3(e1, h))), s2 = proiettaPx(a3(hit.p, k3(e2, h)));
    if (!s0 || !s1 || !s2) return null;
    const j11 = (s1.x - s0.x) / h, j21 = (s1.y - s0.y) / h, j12 = (s2.x - s0.x) / h, j22 = (s2.y - s0.y) / h;
    const det = j11 * j22 - j12 * j21;
    if (Math.abs(det) < 1e-9) return null;
    const al = (j22 * dir.x - j12 * dir.y) / det, be = (-j21 * dir.x + j11 * dir.y) / det;
    const t = n3(a3(k3(e1, al), k3(e2, be)));
    return l3(t) > 0 ? t : null;
  }
  // I 4 angoli (spazio) di una tessera lungo × traverso sul piano in P:
  // «lungo» va con t; senza t: lungo l'orizzontale del modello.
  function angoliTessera(hit, t) {
    const n = hit.n;
    let tt = t ? n3(sulPiano(t, n)) : n3(x3(verticale(n), n));
    if (l3(tt) === 0) tt = n3(x3(verticale(n), n));
    const w = n3(x3(n, tt));
    const A = IMP.lungo / 2, B = IMP.traverso / 2;
    return [[-A, -B], [A, -B], [A, B], [-A, B]].map(([a, b]) => a3(a3(hit.p, k3(tt, a)), k3(w, b)));
  }
  // La tessera di scorcio vista: i 4 angoli sul foglio (px) o il perché no
  function tesseraScorcio(hit, t) {
    if (!hit) return { ok: false, motivo: "fuori" };
    if (hit.vista < VISTA_MIN) return { ok: false, motivo: "taglio" };
    const pts = angoliTessera(hit, t).map(proiettaPx);
    if (pts.some((q) => !q)) return { ok: false, motivo: "fuori" };
    let minimo = Infinity;
    for (let i = 0; i < 4; i++) minimo = Math.min(minimo, dist(pts[i], pts[(i + 1) % 4]));
    if (mmDaPx(minimo) < LATO_MIN_MM) return { ok: false, motivo: "taglio" };
    return { ok: true, punti: pts, uid: hit.uid };
  }
  // La fila lungo un tratto (px del foglio): le tessere (angoli px) e quante
  // se ne sono saltate (di taglio). Il passo si misura SULLA SUPERFICIE.
  function filaDaTratto(tratto) {
    const passo = pxDaMm(PASSO_FILA_MM);
    // il tratto si pulisce come i contorni (i tremolii e i gradini dei pixel
    // allungherebbero la strada e stringerebbero il passo), poi si legge ogni
    // PASSO_FILA_MM sul foglio
    const o = opzioni();
    let T = senzaDoppi(tratto, o.h * 0.05);
    if (T.length > 2) {
      const volte = Math.max(1, Math.min(40, Math.round(2 * Math.pow((0.8 * o.tol) / o.h, 2))));
      T = liscia(ricampiona(T, o.h, false), volte, false);
    }
    const R = ricampiona(T, passo, false);
    // i pezzi del tratto che stanno sopra un modello (dove esce, la fila si
    // spezza); dove la superficie scappa (vista di sbieco, vicino al bordo)
    // un passo del foglio è tanto sulla superficie: lì si fittisce
    const SALTO_MM = 0.6;
    const pezzi = [];
    let cur = null, prima = null;
    const aggiungi = (q, h) => {
      if (h) { if (!cur) { cur = []; pezzi.push(cur); } cur.push(h); }
      else cur = null;
    };
    const fittisci = (qa, ha, qb, hb, prof) => {
      if (prof > 7 || !ha || !hb || l3(s3(hb.p, ha.p)) <= SALTO_MM) return;
      const qm = P((qa.x + qb.x) / 2, (qa.y + qb.y) / 2), hm = toccaPx(qm);
      if (!hm) return;
      fittisci(qa, ha, qm, hm, prof + 1);
      aggiungi(qm, hm);
      fittisci(qm, hm, qb, hb, prof + 1);
    };
    for (const q of R) {
      const h = toccaPx(q);
      if (prima && prima.h && h) fittisci(prima.q, prima.h, q, h, 0);
      aggiungi(q, h);
      prima = { q, h };
    }
    const out = [];
    let saltate = 0;
    const L = IMP.lungo, F = IMP.fuga;
    for (const pzH of pezzi) {
      if (pzH.length < 2) continue;
      const pz = pzH.map((h) => h.p);
      const S = [0];
      for (let i = 1; i < pz.length; i++) S.push(S[i - 1] + l3(s3(pz[i], pz[i - 1])));
      const tot = S[S.length - 1];
      const dove = (s) => { // il campione e la frazione alla lunghezza s
        s = Math.max(0, Math.min(tot, s));
        let i = 1;
        while (i < S.length - 1 && S[i] < s) i++;
        return { i, t: S[i] > S[i - 1] ? (s - S[i - 1]) / (S[i] - S[i - 1]) : 0 };
      };
      const a = (s) => { const d = dove(s); return a3(pz[d.i - 1], k3(s3(pz[d.i], pz[d.i - 1]), d.t)); };
      for (let c = L / 2; c <= tot - L / 2 + 1e-9; c += L + F) {
        // il centro SUL tratto riportato in 3D (fitto: sta sulla superficie),
        // con la normale interpolata. Riproiettarlo lungo il raggio dell'occhio
        // lo farebbe scivolare dove la superficie si vede di sbieco
        const d = dove(c);
        const h0 = pzH[d.i - 1], h1 = pzH[d.i];
        const h = { p: a(c), n: n3(a3(k3(h0.n, 1 - d.t), k3(h1.n, d.t))), vista: h0.vista * (1 - d.t) + h1.vista * d.t, uid: d.t < 0.5 ? h0.uid : h1.uid };
        const t = n3(s3(a(c + L / 2), a(c - L / 2)));
        const T = tesseraScorcio(h, t);
        if (!T.ok) { saltate++; continue; }
        out.push(T);
      }
    }
    return { tessere: out, saltate, pezzi: pezzi.length };
  }
  // RADDRIZZA: 4 angoli (px) → il rettangolo vero sulla superficie (px)
  function raddrizzaPunti(pts) {
    if (!pts || pts.length !== 4) return { ok: false, motivo: "lati" };
    const H = pts.map(toccaPx);
    if (H.some((h) => !h)) return { ok: false, motivo: "fuori" };
    const cx = (pts[0].x + pts[1].x + pts[2].x + pts[3].x) / 4, cy = (pts[0].y + pts[1].y + pts[2].y + pts[3].y) / 4;
    let hc = toccaPx(P(cx, cy));
    if (!hc) return { ok: false, motivo: "fuori" };
    if (hc.vista < VISTA_MIN) return { ok: false, motivo: "taglio" };
    // Il piano deve toccare la superficie proprio al centro della tessera
    // raddrizzata: si parte dal punto sotto il baricentro del disegno, si
    // porta sul piano, si prende il centro dei 4 angoli e si ritocca lì,
    // finché centro e punto toccato coincidono (sul piatto: un giro solo;
    // sulla palla bastano 2-3 giri; trappola 350)
    let n = hc.n, Q = null;
    for (let giro = 0; giro < 6; giro++) {
      n = hc.n;
      Q = H.map((h) => s3(h.p, k3(n, d3(s3(h.p, hc.p), n)))); // sul piano che tocca al centro
      const Cg = k3(a3(a3(Q[0], Q[1]), a3(Q[2], Q[3])), 0.25);
      const qc = proiettaPx(Cg);
      const h2 = qc ? toccaPx(qc) : null;
      if (!h2 || h2.vista < VISTA_MIN || h2.uid !== hc.uid) break;
      const spost = l3(s3(h2.p, hc.p));
      hc = h2;
      if (spost < 1e-5) break;
    }
    n = hc.n;
    Q = H.map((h) => s3(h.p, k3(n, d3(s3(h.p, hc.p), n))));
    let u = n3(sulPiano(a3(s3(Q[1], Q[0]), s3(Q[2], Q[3])), n));
    if (l3(u) === 0) return { ok: false, motivo: "lati" };
    let v = n3(x3(n, u));
    if (d3(s3(Q[3], Q[0]), v) < 0) v = k3(v, -1);
    const w = (Math.abs(d3(s3(Q[1], Q[0]), u)) + Math.abs(d3(s3(Q[2], Q[3]), u))) / 2;
    const h = (Math.abs(d3(s3(Q[3], Q[0]), v)) + Math.abs(d3(s3(Q[2], Q[1]), v))) / 2;
    if (w < 0.05 || h < 0.05) return { ok: false, motivo: "lati" };
    const C = hc.p; // il centro sta SULLA superficie, dove il piano la tocca
    const ang = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(([a, b]) => a3(a3(C, k3(u, a)), k3(v, b)));
    const out = ang.map(proiettaPx);
    if (out.some((q) => !q)) return { ok: false, motivo: "fuori" };
    return { ok: true, punti: out.map((q) => P(r4(q.x), r4(q.y))), uid: hc.uid, lati3D: [w, h] };
  }
  // I vertici di un poligono sul foglio e ritorno (rotazione, scala e
  // texture della tessera restano: si cambiano i punti nel SUO sistema,
  // come fa la ✂️ Spunta, trappola 312)
  function verticiFoglio(o) {
    return verticiSulFoglio(o);
  }
  function cambiaVerticiFoglio(o, W) {
    const M = o.calcTransformMatrix();
    const inv = fabric.util.invertTransform(M);
    const po = { x: o.pathOffset ? o.pathOffset.x : 0, y: o.pathOffset ? o.pathOffset.y : 0 };
    const locali = W.map((q) => {
      const t = fabric.util.transformPoint(new fabric.Point(q.x, q.y), inv);
      return { x: t.x + po.x, y: t.y + po.y };
    });
    o.points = locali;
    const d = o._calcDimensions();
    o.width = d.width;
    o.height = d.height;
    o.pathOffset = new fabric.Point(d.left + d.width / 2, d.top + d.height / 2);
    const c = fabric.util.transformPoint(new fabric.Point(o.pathOffset.x - po.x, o.pathOffset.y - po.y), M);
    o.setPositionByOrigin(c, "center", "center");
    o.dirty = true;
    o.setCoords();
  }
  function raddrizzabile(o) {
    return !!o && o.type === "polygon" && Array.isArray(o.points) && o.points.length === 4 && !o.__isBackground && !o.__isFreehand;
  }
  // Raddrizza le tessere date (in posto): una voce sola di Ctrl+Z
  async function raddrizza(lista) {
    const st = await preparaAiuti();
    if (!st || !st.ok) { avviso(tr("manoLibera.toast.noScena", null, "🧊 Non c'è una scena fissata da usare (o i suoi modelli mancano nella Libreria)")); return { fatte: 0, no: lista.length }; }
    let fatte = 0, no = 0;
    const att = canvas.getActiveObject();
    const riseleziona = att && att.type === "activeSelection";
    if (riseleziona) canvas.discardActiveObject();
    for (const o of lista) {
      if (!raddrizzabile(o)) { no++; continue; }
      const r = raddrizzaPunti(verticiFoglio(o));
      if (!r.ok) { no++; continue; }
      cambiaVerticiFoglio(o, r.punti);
      const sh = o.__shape && typeof o.__shape === "object" ? o.__shape : { type: "custom" };
      if (sh.manoLibera) sh.manoLibera.scorcio = Object.assign({}, sh.manoLibera.scorcio || {}, { modo: "raddrizzata", uid: r.uid });
      o.__shape = sh;
      fatte++;
    }
    if (fatte) {
      try { if (typeof pushState === "function") pushState(); } catch (e) { console.warn("[manoLibera] pushState", e); }
    }
    if (riseleziona) {
      try {
        const sel = new fabric.ActiveSelection(lista.filter((o) => o.canvas), { canvas });
        canvas.setActiveObject(sel);
      } catch (_) {}
    }
    canvas.requestRenderAll();
    if (fatte && !no) avviso(tr("manoLibera.toast.raddrizzate", { n: fatte }, "⟂ Raddrizzate sulla superficie: {n}"));
    else if (fatte) avviso(tr("manoLibera.toast.raddrizzateAlcune", { n: fatte, no }, "⟂ Raddrizzate: {n} · non raddrizzate: {no} (non a 4 lati, o un angolo fuori dal modello)"));
    else avviso(tr("manoLibera.toast.nonRaddrizzate", null, "⟂ Niente da raddrizzare: servono tessere a 4 lati con gli angoli sopra un modello"));
    return { fatte, no };
  }
  // Le tessere del timbro (una o la fila): copie della modella, UNA voce di
  // Ctrl+Z per tutto il gesto
  async function creaScorcio(lista, modo) {
    if (!lista.length) return [];
    V.creando = true;
    const fatte = [];
    try {
      for (const T of lista) {
        const t = await creaTessera({ poligono: T.punti.map((q) => P(r4(q.x), r4(q.y))), lati: 4, curvi: 0,
          extra: { scorcio: { modo, uid: T.uid, lungo: IMP.lungo, traverso: IMP.traverso, fuga: modo === "fila" ? IMP.fuga : undefined } } }, { storia: false });
        if (t) fatte.push(t);
      }
      if (fatte.length) {
        try { if (typeof pushState === "function") pushState(); } catch (e) { console.warn("[manoLibera] pushState", e); }
      }
    } finally {
      V.creando = false;
    }
    if (fatte.length) {
      const u = fatte[fatte.length - 1];
      V.ultima = { o: u, f: firma(u) };
      V.fatte += fatte.length;
      impostaModella(u);
    }
    disegna();
    aggiornaPannello();
    return fatte;
  }
  function timbroAttivo() {
    return IMP.timbro !== "spento" && aiutiPronti();
  }
  async function timbro(g) {
    if (IMP.timbro === "fila" && g.tratto) {
      const r = filaDaTratto(g.punti);
      const fatte = await creaScorcio(r.tessere, "fila");
      if (!fatte.length) avviso(tr("manoLibera.toast.filaVuota", null, "🧊 La fila non sta sopra un modello (o è tutta di taglio)"));
      else if (r.saltate) avviso(tr("manoLibera.toast.filaSaltate", { n: fatte.length, no: r.saltate }, "🧊 Fila: {n} tessere · {no} saltate (la superficie lì si vede di taglio)"));
      return fatte;
    }
    const h = toccaPx(g.p);
    let t = null;
    if (g.tratto) {
      const fine = g.punti[g.punti.length - 1];
      const dir = sub(fine, g.p);
      if (lun(dir) > 0) t = h ? tangenteDaFoglio(h, dir) : null;
    }
    const T = tesseraScorcio(h, t);
    if (!T.ok) {
      avviso(T.motivo === "taglio" ? tr("manoLibera.toast.taglio", null, "🧊 Qui la superficie si vede di taglio: la tessera sarebbe una striscia")
        : tr("manoLibera.toast.fuori", null, "🧊 Qui sotto non c'è un modello della scena fissata"));
      return [];
    }
    return creaScorcio([T], "una");
  }
  // La guida: la tessera di scorcio sotto il cursore (o quella del gesto)
  function guida() {
    if (!aiutiPronti() || !V.cursore) return null;
    const g = V.premuto && !V.premuto.alt ? V.premuto : null;
    if (g && g.timbro === "una") {
      const h = toccaPx(g.p);
      const dir = g.tratto ? sub(g.punti[g.punti.length - 1], g.p) : null;
      const t = h && dir && lun(dir) > 0 ? tangenteDaFoglio(h, dir) : null;
      return tesseraScorcio(h, t);
    }
    if (!IMP.quadratino && !(IMP.timbro !== "spento")) return null;
    if (g && g.timbro === "fila" && g.punti.length > 1) {
      const a = g.punti[Math.max(0, g.punti.length - 6)], b = g.punti[g.punti.length - 1];
      const h = toccaPx(b);
      const t = h && dist(a, b) > 0 ? tangenteDaFoglio(h, sub(b, a)) : null;
      return tesseraScorcio(h, t);
    }
    return tesseraScorcio(toccaPx(V.cursore), null);
  }

  // =====================================================================
  //  IL PUNTATORE (il velo)
  // =====================================================================
  function primoPunto() {
    const p0 = V.pezzi[0];
    if (!p0) return null;
    return p0.t === "tap" ? p0.p : p0.punti[0];
  }
  function ultimoPunto() {
    const u = V.pezzi[V.pezzi.length - 1];
    if (!u) return null;
    return u.t === "tap" ? u.p : u.punti[u.punti.length - 1];
  }
  // Il contorno a quel punto si può chiudere (abbastanza pezzi)?
  function chiudibile() {
    const taps = V.pezzi.filter((p) => p.t === "tap").length;
    const tratti = V.pezzi.filter((p) => p.t === "tratto").length;
    return tratti > 0 ? V.pezzi.length >= 1 : taps >= 3;
  }
  function vicinoAlPrimo(p, s) {
    const p0 = primoPunto();
    return !!p0 && dist(p, p0) * s <= CHIUDI_PX;
  }

  function giu(e) {
    if (!V.attiva) return;
    if (e.button !== 0) return;
    if (e.altKey) {
      // Alt: il pan di Mosaica (dal mousedown, che qui non si ferma); se il
      // puntatore non si muove, al rilascio è la scelta della modella
      V.premuto = { alt: true, x: e.clientX, y: e.clientY, p: punto(e) };
      return;
    }
    e.stopPropagation();
    e.preventDefault();
    if (V.creando) return;
    try { V.velo.setPointerCapture(e.pointerId); } catch (_) {}
    const p = punto(e);
    V.premuto = { x: e.clientX, y: e.clientY, p, punti: [p], tratto: false, shift: !!e.shiftKey, tipo: e.pointerType || "mouse", t: performance.now(),
      timbro: timbroAttivo() ? IMP.timbro : null }; // Fetta 3: col timbro acceso il gesto mette tessere di scorcio
    disegna();
  }
  function muovi(e) {
    if (!V.attiva) return;
    if (V.premuto && V.premuto.alt) return;
    if (!V.premuto) {
      V.cursore = punto(e);
      disegna(true);
      return;
    }
    e.stopPropagation();
    const ev = typeof e.getCoalescedEvents === "function" ? e.getCoalescedEvents() : null;
    const lista = ev && ev.length ? ev : [e];
    for (const q of lista) V.premuto.punti.push(punto(q));
    if (!V.premuto.tratto && Math.hypot(e.clientX - V.premuto.x, e.clientY - V.premuto.y) > TAP_PX) V.premuto.tratto = true;
    V.cursore = V.premuto.punti[V.premuto.punti.length - 1];
    disegna(true);
  }
  function su(e) {
    if (!V.attiva || !V.premuto) return;
    const g = V.premuto;
    V.premuto = null;
    if (g.alt) {
      if (Math.hypot(e.clientX - g.x, e.clientY - g.y) <= TAP_PX) {
        const t = tesseraSotto(g.p);
        if (t) {
          impostaModella(t);
          avviso(tr("manoLibera.toast.modella", null, "✍️ Modella presa: le prossime tessere nascono da questa"));
        }
      }
      return;
    }
    e.stopPropagation();
    // il rilascio dove si lascia il puntatore (trappola 335)
    if (e.clientX != null) {
      const ult = g.punti[g.punti.length - 1];
      const p = punto(e);
      if (!ult || dist(ult, p) > 1e-6) g.punti.push(p);
      if (!g.tratto && Math.hypot(e.clientX - g.x, e.clientY - g.y) > TAP_PX) g.tratto = true;
    }
    // Fetta 3: il timbro di scorcio (una / fila) al posto del contorno
    if (g.timbro) {
      V.ultimoTap = null;
      timbro(g).then(() => disegna());
      return;
    }
    const s = scalaSchermo();
    if (g.tratto) {
      const fine = g.punti[g.punti.length - 1];
      const pz = { t: "tratto", punti: g.punti };
      // torna al 1° punto (il suo o quello del contorno): si chiude
      const primo = V.pezzi.length ? primoPunto() : g.punti[0];
      let lungo = 0;
      for (let i = 1; i < g.punti.length; i++) lungo += dist(g.punti[i - 1], g.punti[i]);
      if (dist(fine, primo) * s <= CHIUDI_PX && (V.pezzi.length > 0 || lungo * s > 4 * CHIUDI_PX)) {
        pz.chiude = true;
        V.pezzi.push(pz);
        V.ultimoTap = null;
        chiudi();
        return;
      }
      V.pezzi.push(pz);
      V.ultimoTap = null;
      disegna();
      aggiornaPannello();
      return;
    }
    // un tap: il punto dove si è PREMUTO
    const p = g.p;
    const adesso = performance.now();
    if (V.ultimoTap && adesso - V.ultimoTap.t <= DOPPIO_MS && dist(p, V.ultimoTap.p) * s <= DOPPIO_PX) {
      // doppio-clic: il secondo tap non è un punto, chiude
      V.ultimoTap = null;
      if (chiudibile()) chiudi();
      return;
    }
    if (V.pezzi.length && vicinoAlPrimo(p, s) && chiudibile()) {
      V.ultimoTap = null;
      chiudi();
      return;
    }
    const u = ultimoPunto();
    if (u && dist(u, p) * s < 1) { V.ultimoTap = { p, t: adesso }; return; } // lo stesso punto
    V.pezzi.push({ t: "tap", p, morbido: !!g.shift });
    V.ultimoTap = { p, t: adesso };
    disegna();
    aggiornaPannello();
  }
  function annullaGesto() {
    if (V.premuto && !V.premuto.alt) { V.premuto = null; disegna(); }
  }

  function creaVelo() {
    const v = document.createElement("div");
    v.id = "manoLiberaVelo";
    v.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%;z-index:997;touch-action:none;cursor:crosshair;";
    v.addEventListener("pointerdown", giu);
    v.addEventListener("pointermove", muovi);
    v.addEventListener("pointerup", su);
    v.addEventListener("pointercancel", annullaGesto);
    v.addEventListener("pointerleave", () => { if (!V.premuto) { V.cursore = null; disegna(true); } });
    // ⚠ il pan di Mosaica parte dal «mousedown» su tutto ciò che non è una
    // tela (trappola 337): col sinistro si ferma qui; Alt lascia andare.
    v.addEventListener("mousedown", (e) => { if (e.button === 0 && !e.altKey) e.stopPropagation(); });
    v.addEventListener("dblclick", (e) => { e.stopPropagation(); e.preventDefault(); });
    const NS = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("id", "manoLiberaSvg");
    svg.style.cssText = "position:absolute;left:0;top:0;width:100%;height:100%;overflow:visible;pointer-events:none;";
    svg.setAttribute("preserveAspectRatio", "none");
    const el = (tag, attrs) => {
      const x = document.createElementNS(NS, tag);
      for (const k in attrs) x.setAttribute(k, attrs[k]);
      x.setAttribute("vector-effect", "non-scaling-stroke");
      svg.appendChild(x);
      return x;
    };
    V.gr = {
      modella: el("path", { fill: "none", stroke: "#ffc107", "stroke-width": "1.5", "stroke-dasharray": "5 4", opacity: "0.95" }),
      sottoContorno: el("path", { fill: "none", stroke: "rgba(0,0,0,0.55)", "stroke-width": "4", "stroke-linejoin": "round", "stroke-linecap": "round" }),
      contorno: el("path", { fill: "rgba(0,200,255,0.12)", stroke: "#00c8ff", "stroke-width": "2", "stroke-linejoin": "round", "stroke-linecap": "round" }),
      tratto: el("polyline", { fill: "none", stroke: "#ff4fa3", "stroke-width": "1.5", "stroke-linejoin": "round", "stroke-linecap": "round" }),
      guida: el("path", { fill: "rgba(255,140,0,0.14)", stroke: "#ff8c00", "stroke-width": "1.5", "stroke-dasharray": "4 3", "stroke-linejoin": "round" }),
      elastico: el("path", { fill: "none", stroke: "#00c8ff", "stroke-width": "1.2", "stroke-dasharray": "4 4", opacity: "0.9" }),
      nodi: (() => { const g = document.createElementNS(NS, "g"); svg.appendChild(g); return g; })()
    };
    v.appendChild(svg);
    V.velo = v;
    V.svg = svg;
  }

  // ── il disegno del contorno in corso ─────────────────────────────────
  function dPath(sg, chiudi) {
    if (!sg || !sg.p0) return "";
    const f = (x) => r4(x);
    let d = "M" + f(sg.p0.x) + " " + f(sg.p0.y);
    for (const s of sg.segs) {
      if (s.t === "L") d += "L" + f(s.p.x) + " " + f(s.p.y);
      else d += "C" + f(s.c1.x) + " " + f(s.c1.y) + " " + f(s.c2.x) + " " + f(s.c2.y) + " " + f(s.p.x) + " " + f(s.p.y);
    }
    return chiudi ? d + "Z" : d;
  }
  let _ultimoComposto = null;
  function disegna(soloCursore) {
    if (!V.attiva || !V.svg) return;
    const W = canvas.getWidth(), H = canvas.getHeight();
    V.svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    const s = scalaSchermo();
    const o = opzioni();
    // la modella: un riquadro tratteggiato
    const m = modella();
    if (m) {
      let pts = null;
      if (m.type === "polygon" || m.type === "polyline") pts = verticiSulFoglio(m);
      if (!pts) {
        try { pts = m.getCoords(true, true).map((q) => P(q.x, q.y)); } catch (_) { pts = null; }
      }
      V.gr.modella.setAttribute("d", pts ? "M" + pts.map((q) => r4(q.x) + " " + r4(q.y)).join("L") + "Z" : "");
    } else V.gr.modella.setAttribute("d", "");
    // il contorno fatto (pulito), aperto
    if (!soloCursore || !_ultimoComposto) {
      const C = componi(V.pezzi, o, true);
      _ultimoComposto = { C, sg: segmenti(C) };
    }
    const { C, sg } = _ultimoComposto;
    const d = dPath(sg, false);
    V.gr.contorno.setAttribute("d", d);
    V.gr.sottoContorno.setAttribute("d", d);
    // il tratto in corso, crudo
    const g = V.premuto && !V.premuto.alt && V.premuto.tratto ? V.premuto.punti : null;
    V.gr.tratto.setAttribute("points", g ? g.map((q) => r4(q.x) + "," + r4(q.y)).join(" ") : "");
    // l'elastico: dall'ultimo punto al cursore, e la chiusura tratteggiata
    let el = "";
    const u = C.nodi.length ? C.nodi[C.nodi.length - 1].p : null;
    const p0 = C.nodi.length ? C.nodi[0].p : null;
    if (u && V.cursore && !(V.premuto && V.premuto.tratto)) el += "M" + r4(u.x) + " " + r4(u.y) + "L" + r4(V.cursore.x) + " " + r4(V.cursore.y);
    if (u && p0 && C.nodi.length > 1) el += "M" + r4(u.x) + " " + r4(u.y) + "L" + r4(p0.x) + " " + r4(p0.y);
    V.gr.elastico.setAttribute("d", el);
    // Fetta 3: la tessera di scorcio sotto la penna
    let gd = null;
    try { gd = guida(); } catch (e) { gd = null; }
    V.gr.guida.setAttribute("d", gd && gd.ok ? "M" + gd.punti.map((q) => r4(q.x) + " " + r4(q.y)).join("L") + "Z" : "");
    // i nodi: spigolo = quadratino, morbido = tondo; il 1° si accende vicino
    const NS = "http://www.w3.org/2000/svg";
    while (V.gr.nodi.firstChild) V.gr.nodi.removeChild(V.gr.nodi.firstChild);
    const r = 3.5 / s;
    const vicino = V.cursore && p0 && dist(V.cursore, p0) * s <= CHIUDI_PX && chiudibile();
    C.nodi.forEach((nd, i) => {
      const x = document.createElementNS(NS, nd.morbido ? "circle" : "rect");
      if (nd.morbido) { x.setAttribute("cx", r4(nd.p.x)); x.setAttribute("cy", r4(nd.p.y)); x.setAttribute("r", r4(r)); }
      else { x.setAttribute("x", r4(nd.p.x - r)); x.setAttribute("y", r4(nd.p.y - r)); x.setAttribute("width", r4(2 * r)); x.setAttribute("height", r4(2 * r)); }
      const primo = i === 0;
      x.setAttribute("fill", primo && vicino ? "#ffc107" : primo ? "#00c8ff" : "#ffffff");
      x.setAttribute("stroke", "#003a4a");
      x.setAttribute("stroke-width", "1");
      x.setAttribute("vector-effect", "non-scaling-stroke");
      V.gr.nodi.appendChild(x);
    });
  }

  // =====================================================================
  //  ENTRARE E USCIRE
  // =====================================================================
  function entra() {
    if (V.attiva) return true;
    if (typeof canvas === "undefined" || !canvas || !canvas.wrapperEl) return false;
    // la Scena 3D e la mano libera non stanno accese insieme
    try { if (window.scenaModelli && window.scenaModelli.attiva && window.scenaModelli.attiva()) window.scenaModelli.esci({ silenziosa: true }); } catch (_) {}
    try {
      const sel = document.getElementById("selectToolBtn");
      if (sel && !sel.classList.contains("active")) sel.click();
    } catch (_) {}
    // la modella: la tessera selezionata (B3)
    let a = null;
    try { a = canvas.getActiveObject(); } catch (_) {}
    if (a && puoEssereModella(a)) impostaModella(a);
    try {
      if (canvas.getActiveObject()) canvas.discardActiveObject();
      if (typeof hideRadial === "function") hideRadial();
      canvas.requestRenderAll();
    } catch (_) {}
    V.attiva = true;
    V.pezzi = [];
    V.premuto = null;
    V.ultimoTap = null;
    V.ultima = null;
    V.fatte = 0;
    if (!V.velo) creaVelo();
    canvas.wrapperEl.appendChild(V.velo);
    const btn = document.getElementById("manoLiberaBtn");
    if (btn) { btn.classList.add("active"); btn.setAttribute("aria-pressed", "true"); }
    const sel = document.getElementById("selectToolBtn");
    if (sel) sel.classList.remove("active");
    document.body.classList.add("manolibera-attiva");
    try { aggiornaBloccoRaddrizza(); } catch (_) {}
    costruisciPannello();
    aggiornaPannello();
    if (typeof window.setInspectorSection === "function") window.setInspectorSection("manoLibera", tr("manoLibera.inspector.subtitle", null, "Strumento: tessera a mano"));
    disegna();
    if (aiutiFissati()) preparaAiuti(); // Fetta 3: la superficie della scena fissata
    avviso(tr("manoLibera.toast.enter", null, "✍️ Disegna il contorno: tap = spigolo, trascina = mano libera, torna al 1° punto per chiudere"));
    return true;
  }

  function esci(opz) {
    opz = opz || {};
    if (!V.attiva) return false;
    V.attiva = false;
    V.pezzi = [];
    V.premuto = null;
    V.cursore = null;
    _ultimoComposto = null;
    if (V.velo && V.velo.parentNode) V.velo.parentNode.removeChild(V.velo);
    const btn = document.getElementById("manoLiberaBtn");
    if (btn) { btn.classList.remove("active"); btn.setAttribute("aria-pressed", "false"); }
    document.body.classList.remove("manolibera-attiva");
    // uscendo da sé (Esc, il pulsante), l'ultima tessera disegnata resta
    // selezionata: la si aggiusta subito
    if (!opz.silenziosa && V.ultima) {
      const t = vivo(V.ultima);
      if (t) {
        try {
          canvas.setActiveObject(t);
          canvas.requestRenderAll();
          if (typeof positionRadial === "function") positionRadial();
        } catch (_) {}
      }
    }
    const sel = document.getElementById("selectToolBtn");
    if (sel && !opz.silenziosa) sel.classList.add("active");
    try { if (typeof window.refreshInspectorContext === "function") window.refreshInspectorContext(); } catch (_) {}
    return true;
  }

  // =====================================================================
  //  I TASTI (in cattura, al caricamento: prima di tutti, trappola 321)
  // =====================================================================
  function tasti(e) {
    if (!V.attiva) return;
    const t = e.target;
    const inCampo = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
    const ctrl = e.ctrlKey || e.metaKey;
    const k = (e.key || "").toLowerCase();
    // passano: salva, apri, zoom, schermo intero, console, frecce, Alt
    if (ctrl && ["s", "o", "+", "=", "-", "0"].includes(k)) return;
    if (["f11", "f12", "alt", "shift", "control", "meta"].includes(k) || (ctrl && e.shiftKey && k === "i")) return;
    if (inCampo) {
      if (e.key === "Escape") { t.blur(); e.preventDefault(); e.stopImmediatePropagation(); }
      return;
    }
    let preso = true;
    if (e.key === "Escape") { if (!butta()) esci(); }
    else if (e.key === "Enter") { if (V.pezzi.length) chiudi(); }
    else if (e.key === "Backspace" || e.key === "Delete") { if (!togliUltimo()) preso = e.key === "Backspace"; }
    else if (ctrl && k === "z" && !e.shiftKey) {
      // col contorno a metà toglie l'ultimo pezzo; se no è il Ctrl+Z di Mosaica
      if (!togliUltimo()) preso = false;
    }
    else if (ctrl && (k === "y" || (k === "z" && e.shiftKey))) preso = false;
    else if (e.key.startsWith("Arrow")) preso = false;
    // tutto il resto si ferma qui: gli strumenti di Mosaica sotto non
    // devono partire mentre si disegna una tessera
    if (preso) { e.preventDefault(); e.stopImmediatePropagation(); }
    if (!preso && ctrl && k === "z") setTimeout(() => { aggiornaPannello(); disegna(); }, 600);
  }

  // =====================================================================
  //  L'INTERFACCIA (la sezione dell'ispettore)
  // =====================================================================
  function sezione() {
    let s = document.querySelector('#historyPanel .inspector-section[data-section="manoLibera"]');
    if (!s) {
      const body = document.querySelector("#historyPanel .inspector-body");
      if (!body) return null;
      s = document.createElement("div");
      s.className = "inspector-section";
      s.dataset.section = "manoLibera";
      s.id = "inspectorManoLiberaSection";
      body.appendChild(s);
    }
    return s;
  }
  function costruisciPannello() {
    const s = sezione();
    if (!s) return;
    s.innerHTML = `
      <p class="inspector-section-title">✍️ ${esc(tr("manoLibera.inspector.title", null, "Tessera a mano"))}</p>
      <div class="inspector-row ml-modella"><span class="lbl">${esc(tr("manoLibera.model", null, "Nasce da"))}</span>
        <span class="ml-campione" id="mlCampione"></span><span class="ml-nome" id="mlModellaNome"></span></div>
      <div class="ml-nota">${esc(tr("manoLibera.model.hint", null, "Alt + clic su una tessera = prendi quella come modella (colore, texture, famiglia fantasma). Ogni tessera nuova fa da modella alla prossima."))}</div>
      <div class="inspector-divider"></div>
      <p class="inspector-section-title">${esc(tr("manoLibera.sides", null, "Lati"))}</p>
      <div class="ml-seg" id="mlLati">
        <button data-v="curvi" title="${esc(tr("manoLibera.sides.curved.tooltip", null, "Dove la mano curva, il lato resta curvo; dove va dritta, il lato è dritto"))}">◠ ${esc(tr("manoLibera.sides.curved", null, "Anche curvi"))}</button>
        <button data-v="dritti" title="${esc(tr("manoLibera.sides.straight.tooltip", null, "Solo lati dritti: le curve diventano una spezzata (si può spuntare con ✂️)"))}">⟋ ${esc(tr("manoLibera.sides.straight", null, "Solo dritti"))}</button>
      </div>
      <div class="inspector-row"><span class="lbl">${esc(tr("manoLibera.clean", null, "Pulizia"))}</span>
        <input type="range" id="mlPulizia" min="1" max="10" step="1" title="${esc(tr("manoLibera.clean.tooltip", null, "Quanto si tolgono i tremolii della mano: più alta = lati più puliti, meno dettagli. È in pixel dello schermo: ingrandendo il foglio si disegna più fine."))}" />
        <span class="val" id="mlPuliziaVal"></span></div>
      <div id="mlAiuti" style="display:none">
        <div class="inspector-divider"></div>
        <p class="inspector-section-title">🧊 ${esc(tr("manoLibera.aiuti.title", null, "Aiuti dalla scena"))}</p>
        <div class="ml-nota" id="mlAiutiStato"></div>
        <label class="ml-spunta" title="${esc(tr("manoLibera.aiuti.guide.tooltip", null, "Sotto la penna si vede una tessera appoggiata sulla superficie del modello, accorciata come la vede l'occhio della scena"))}"><input type="checkbox" id="mlQuadratino" /> ${esc(tr("manoLibera.aiuti.guide", null, "Quadratino di scorcio sotto la penna"))}</label>
        <div class="ml-etichetta">${esc(tr("manoLibera.aiuti.stamp", null, "Timbro"))}</div>
        <div class="ml-seg" id="mlTimbro">
          <button data-v="spento" title="${esc(tr("manoLibera.aiuti.stamp.off.tooltip", null, "Timbro spento: si disegna il contorno"))}">${esc(tr("manoLibera.aiuti.stamp.off", null, "Spento"))}</button>
          <button data-v="una" title="${esc(tr("manoLibera.aiuti.stamp.one.tooltip", null, "Tap = una tessera di scorcio, dritta; premi e trascina = la tessera gira come il trascinamento"))}">▣ ${esc(tr("manoLibera.aiuti.stamp.one", null, "Una"))}</button>
          <button data-v="fila" title="${esc(tr("manoLibera.aiuti.stamp.row.tooltip", null, "Un tratto sulla superficie = una fila di tessere di scorcio, con la fuga"))}">▤ ${esc(tr("manoLibera.aiuti.stamp.row", null, "Fila"))}</button>
        </div>
        <div class="inspector-row"><span class="lbl">${esc(tr("manoLibera.aiuti.size", null, "Tessera"))}</span>
          <input type="number" class="ml-num" id="mlLungo" step="0.5" min="0.5" max="200" title="${esc(tr("manoLibera.aiuti.along.tooltip", null, "Il lato lungo la fila (mm della scena: sul piano del foglio sono mm del mosaico)"))}" />
          <span class="val ml-unita">×</span>
          <input type="number" class="ml-num" id="mlTraverso" step="0.5" min="0.5" max="200" title="${esc(tr("manoLibera.aiuti.across.tooltip", null, "Il lato di traverso alla fila (mm)"))}" />
          <span class="val ml-unita">mm</span></div>
        <div class="inspector-row"><span class="lbl">${esc(tr("manoLibera.aiuti.gap", null, "Fuga"))}</span>
          <input type="number" class="ml-num" id="mlFuga" step="0.1" min="0" max="50" title="${esc(tr("manoLibera.aiuti.gap.tooltip", null, "Lo spazio fra una tessera e l'altra della fila, misurato sulla superficie (mm)"))}" />
          <span class="val ml-unita">mm</span></div>
        <label class="ml-spunta" title="${esc(tr("manoLibera.aiuti.auto.tooltip", null, "Una tessera a 4 lati dritti disegnata sopra un modello diventa da sola un rettangolo vero sull'oggetto, appena la chiudi"))}"><input type="checkbox" id="mlRaddrizzaSola" /> ${esc(tr("manoLibera.aiuti.auto", null, "Raddrizza da sola (4 lati)"))}</label>
        <div class="ml-due"><button class="inspector-btn tg-secondary" id="mlRaddrizzaUltima" title="${esc(tr("manoLibera.aiuti.last.tooltip", null, "L'ultima tessera disegnata (a 4 lati) diventa un rettangolo vero sulla superficie: angoli di 90° sull'oggetto"))}">⟂ ${esc(tr("manoLibera.aiuti.last", null, "Raddrizza l'ultima"))}</button></div>
      </div>
      <div class="inspector-divider"></div>
      <div class="ml-due">
        <button class="inspector-btn" id="mlChiudi" title="${esc(tr("manoLibera.close.tooltip", null, "Chiude il contorno e fa la tessera (Invio, doppio-clic o tap sul 1° punto)"))}">✔ ${esc(tr("manoLibera.close", null, "Chiudi"))}</button>
        <button class="inspector-btn tg-secondary" id="mlTogli" title="${esc(tr("manoLibera.undoPiece.tooltip", null, "Toglie l'ultimo pezzo del contorno (Backspace)"))}">↶ ${esc(tr("manoLibera.undoPiece", null, "Togli l'ultimo"))}</button>
      </div>
      <div class="ml-due">
        <button class="inspector-btn tg-secondary" id="mlButta" title="${esc(tr("manoLibera.discard.tooltip", null, "Butta il contorno in corso (Esc)"))}">✕ ${esc(tr("manoLibera.discard", null, "Butta"))}</button>
        <button class="inspector-btn tg-secondary" id="mlEsci" title="${esc(tr("manoLibera.exit.tooltip", null, "Esce dallo strumento (Esc col contorno vuoto); l'ultima tessera resta selezionata"))}">⏏ ${esc(tr("manoLibera.exit", null, "Esci"))}</button>
      </div>
      <div class="ml-nota" id="mlStato"></div>
      <div class="ml-nota">${esc(tr("manoLibera.hint", null, "Tap = spigolo · Shift + tap = punto morbido · trascina = mano libera · un tratto che torna al punto di partenza = tessera · Invio / doppio-clic / tap sul 1° punto = chiudi · Backspace = togli l'ultimo · Esc = butta (di nuovo Esc = esci) · Alt + trascina = sposta il foglio"))}</div>`;
    const $ = (id) => document.getElementById(id);
    $("mlLati").addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b) return;
      IMP.soloDritti = b.dataset.v === "dritti";
      salvaImpostazioni();
      aggiornaPannello();
      disegna();
    });
    const pul = $("mlPulizia");
    pul.addEventListener("input", () => {
      IMP.pulizia = Math.max(1, Math.min(10, Math.round(Number(pul.value) || PULIZIA_BASE)));
      aggiornaPannello();
      disegna();
    });
    pul.addEventListener("change", salvaImpostazioni);
    $("mlChiudi").addEventListener("click", () => chiudi());
    $("mlTogli").addEventListener("click", () => togliUltimo());
    $("mlButta").addEventListener("click", () => butta());
    $("mlEsci").addEventListener("click", () => esci());
    // Fetta 3: gli aiuti
    $("mlQuadratino").addEventListener("change", (e) => { IMP.quadratino = !!e.target.checked; salvaImpostazioni(); disegna(); });
    $("mlTimbro").addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (!b || b.disabled) return;
      IMP.timbro = b.dataset.v;
      salvaImpostazioni();
      if (IMP.timbro !== "spento") butta();
      aggiornaPannello();
      disegna();
    });
    const numero = (id, chiave, d, min, max) => {
      const el = $(id);
      el.addEventListener("change", () => { IMP[chiave] = misura(el.value, d, min, max); el.value = String(IMP[chiave]); salvaImpostazioni(); disegna(); });
      el.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); el.blur(); } }); // trappola 336
    };
    numero("mlLungo", "lungo", 8, 0.5, 200);
    numero("mlTraverso", "traverso", 8, 0.5, 200);
    numero("mlFuga", "fuga", 1, 0, 50);
    $("mlRaddrizzaSola").addEventListener("change", (e) => { IMP.raddrizzaSola = !!e.target.checked; salvaImpostazioni(); });
    $("mlRaddrizzaUltima").addEventListener("click", () => {
      const t = vivo(V.ultima);
      if (t) raddrizza([t]).then(() => disegna());
      else avviso(tr("manoLibera.toast.nonRaddrizzate", null, "⟂ Niente da raddrizzare: servono tessere a 4 lati con gli angoli sopra un modello"));
    });
  }
  function nomeColore(o) {
    if (!o) return "";
    const f = o.fill;
    if (typeof f === "string") return f;
    if (f && typeof f === "object") return tr("manoLibera.model.texture", null, "texture");
    return "";
  }
  function aggiornaPannello() {
    if (!V.attiva) return;
    const $ = (id) => document.getElementById(id);
    if (!$("mlLati")) return;
    const m = modella();
    const camp = $("mlCampione");
    if (camp) {
      const f = m ? m.fill : BLU_DOPPIO_CLIC;
      camp.style.background = typeof f === "string" ? f : "repeating-linear-gradient(45deg,#777 0 3px,#bbb 3px 6px)";
    }
    const nome = $("mlModellaNome");
    if (nome) {
      let tx;
      if (!m) tx = tr("manoLibera.model.none", null, "nessuna: il blu del doppio-clic");
      else {
        tx = nomeColore(m);
        if (m.__ghost && m.__ghost.f) tx += " · 👻";
      }
      nome.textContent = tx;
    }
    $("mlLati").querySelectorAll("button").forEach((b) => b.classList.toggle("active", (b.dataset.v === "dritti") === !!IMP.soloDritti));
    const pul = $("mlPulizia");
    if (pul && document.activeElement !== pul) pul.value = String(IMP.pulizia);
    const v = $("mlPuliziaVal");
    if (v) v.textContent = "≈ " + puliziaMm().toFixed(2).replace(".", ",") + " mm";
    const st = $("mlStato");
    if (st) st.textContent = tr("manoLibera.status", { pezzi: V.pezzi.length, fatte: V.fatte }, "Contorno: {pezzi} pezzi · tessere disegnate: {fatte}");
    const ch = $("mlChiudi");
    if (ch) ch.disabled = !V.pezzi.length;
    const tg = $("mlTogli");
    if (tg) tg.disabled = !V.pezzi.length;
    const bt = $("mlButta");
    if (bt) bt.disabled = !V.pezzi.length;
    // Fetta 3: gli aiuti dalla scena
    const box = $("mlAiuti");
    if (box) {
      const fis = aiutiFissati();
      box.style.display = fis ? "" : "none";
      if (fis) {
        const A = V.aiuti;
        const pronti = aiutiPronti();
        let tx;
        if (!A || A.preparando) tx = tr("manoLibera.aiuti.preparing", null, "🧊 Preparo la scena fissata…");
        else if (!sfondoGiusto()) tx = tr("manoLibera.aiuti.otherBg", null, "⚠️ Lo sfondo non è più la foto della scena fissata: rifissalo dalla 🧊 Scena per usare gli aiuti");
        else if (!A.ok) tx = tr("manoLibera.aiuti.missing", { nomi: (A.mancano || []).join(", ") || "—" }, "⚠️ I modelli della scena fissata mancano nella 📚 Libreria: {nomi}");
        else {
          tx = tr("manoLibera.aiuti.ready", { n: A.modelli }, "Sfondo fissato: {n} modelli pronti");
          if (A.mancano && A.mancano.length) tx += " · " + tr("manoLibera.aiuti.someMissing", { nomi: A.mancano.join(", ") }, "mancano: {nomi}");
          if (A.vecchia) tx += " · " + tr("manoLibera.aiuti.old", null, "sfondo fissato prima di questa versione: si usa la scena di adesso (rifissalo per sicurezza)");
        }
        $("mlAiutiStato").textContent = tx;
        $("mlQuadratino").checked = !!IMP.quadratino;
        $("mlTimbro").querySelectorAll("button").forEach((b) => {
          b.classList.toggle("active", b.dataset.v === IMP.timbro);
          b.disabled = b.dataset.v !== "spento" && !pronti;
        });
        ["mlLungo", "mlTraverso", "mlFuga"].forEach((id, i) => {
          const el = $(id);
          if (el && document.activeElement !== el) el.value = String([IMP.lungo, IMP.traverso, IMP.fuga][i]);
        });
        $("mlRaddrizzaSola").checked = !!IMP.raddrizzaSola;
        $("mlRaddrizzaUltima").disabled = !pronti || !vivo(V.ultima);
      }
    }
  }

  // Fuori dallo strumento: il blocco «⟂ Raddrizza sulla superficie» sopra le
  // sezioni dell'ispettore, se fra le tessere selezionate ce n'è una a 4 lati
  // e c'è una scena fissata (lo fa la rivestita di refreshInspectorContext:
  // nessun ascoltatore in più)
  function selezionate() {
    let a = null;
    try { a = canvas.getActiveObject(); } catch (_) {}
    if (!a) return [];
    return a.type === "activeSelection" ? a.getObjects().slice() : [a];
  }
  function aggiornaBloccoRaddrizza() {
    const b = document.getElementById("inspectorRaddrizzaBlock");
    if (!b) return;
    const si = !V.attiva && aiutiFissati() && selezionate().some(raddrizzabile);
    b.style.display = si ? "block" : "none";
  }

  // =====================================================================
  //  GLI AGGANCI (al caricamento)
  // =====================================================================
  window.addEventListener("keydown", tasti, true);

  function aggancia() {
    const btn = document.getElementById("manoLiberaBtn");
    if (btn && !btn.__manoLibera) {
      btn.__manoLibera = true;
      btn.addEventListener("click", () => (V.attiva ? esci() : entra()));
    }
    // Fetta 3: «⟂ Raddrizza sulla superficie» sulle tessere selezionate
    const rad = document.getElementById("mlRaddrizzaSel");
    if (rad && !rad.__manoLibera) {
      rad.__manoLibera = true;
      rad.addEventListener("click", () => {
        const lista = selezionate().filter(raddrizzabile);
        raddrizza(lista).then(() => { try { if (typeof window.refreshInspectorContext === "function") window.refreshInspectorContext(); } catch (_) {} });
      });
    }
    // un altro strumento della barra a sinistra: prima si esce
    const barra = document.getElementById("leftToolbar");
    if (barra && !barra.__manoLibera) {
      barra.__manoLibera = true;
      barra.addEventListener("click", (e) => {
        const b = e.target && e.target.closest ? e.target.closest("button") : null;
        if (V.attiva && b && b.id !== "manoLiberaBtn") esci({ silenziosa: true });
      }, true);
    }
    // nuovo progetto: il contorno e la catena si buttano
    const okNuovo = document.getElementById("newProjectConfirmOkBtn");
    if (okNuovo && !okNuovo.__manoLibera) {
      okNuovo.__manoLibera = true;
      okNuovo.addEventListener("click", () => { if (V.attiva) esci({ silenziosa: true }); V.catena = []; }, true);
    }
    // aprendo un progetto si esce (le tessere di prima non ci sono più)
    if (typeof applyProjectData === "function" && !applyProjectData.__manoLibera) {
      const orig = applyProjectData;
      const vestita = function () {
        if (V.attiva) esci({ silenziosa: true });
        V.catena = [];
        return orig.apply(this, arguments);
      };
      for (const k of Object.keys(orig)) if (/^__\w+$/.test(k)) vestita[k] = orig[k]; // trappola 320
      vestita.__manoLibera = true;
      window.applyProjectData = vestita;
    }
    // l'ispettore: con lo strumento acceso resta sulla sua sezione
    if (typeof window.refreshInspectorContext === "function" && !window.refreshInspectorContext.__manoLibera) {
      const orig = window.refreshInspectorContext;
      const vestita = function () {
        if (V.attiva && typeof window.setInspectorSection === "function") {
          window.setInspectorSection("manoLibera", tr("manoLibera.inspector.subtitle", null, "Strumento: tessera a mano"));
          return;
        }
        const r = orig.apply(this, arguments);
        try { aggiornaBloccoRaddrizza(); } catch (_) {}
        return r;
      };
      for (const k of Object.keys(orig)) if (/^__\w+$/.test(k)) vestita[k] = orig[k];
      vestita.__manoLibera = true;
      window.refreshInspectorContext = vestita;
    }
    // lo zoom cambia la misura in mm della pulizia e i quadratini
    const ws = document.getElementById("workspace");
    if (ws && !ws.__manoLibera) {
      ws.__manoLibera = true;
      ws.addEventListener("wheel", () => { if (V.attiva) requestAnimationFrame(() => { aggiornaPannello(); disegna(); }); }, { passive: true });
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => setTimeout(aggancia, 0));
  else setTimeout(aggancia, 0);

  // =====================================================================
  //  L'API (per l'interfaccia e per il banco)
  // =====================================================================
  window.manoLibera = {
    version: VERSIONE,
    entra, esci, chiudi, togliUltimo, butta,
    attiva: () => V.attiva,
    pezzi: () => JSON.parse(JSON.stringify(V.pezzi)),
    modella: () => modella(),
    impostaModella,
    impostazioni: (x) => {
      if (x && typeof x === "object") {
        if (x.pulizia != null) IMP.pulizia = Math.max(1, Math.min(10, Math.round(Number(x.pulizia) || PULIZIA_BASE)));
        if (x.soloDritti != null) IMP.soloDritti = !!x.soloDritti;
        if (x.quadratino != null) IMP.quadratino = !!x.quadratino;
        if (["spento", "una", "fila"].includes(x.timbro)) IMP.timbro = x.timbro;
        if (x.lungo != null) IMP.lungo = misura(x.lungo, 8, 0.5, 200);
        if (x.traverso != null) IMP.traverso = misura(x.traverso, 8, 0.5, 200);
        if (x.fuga != null) IMP.fuga = misura(x.fuga, 1, 0, 50);
        if (x.raddrizzaSola != null) IMP.raddrizzaSola = !!x.raddrizzaSola;
        salvaImpostazioni();
        aggiornaPannello();
        disegna();
      }
      return Object.assign({}, IMP, { pulizia_mm: puliziaMm() });
    },
    // la geometria, pura (px logici), per le prove
    geo: { componi, forma, segmenti, lavoraTratto, trovaSpigoli, ricampiona, appiattisci, areaPoligono, siIncrocia, rdp },
    // Fetta 3: gli aiuti dalla scena
    aiuti: { prepara: preparaAiuti, pronti: aiutiPronti, toccaPx, proiettaPx, mmDaFoglioPx, foglioPxDaMm, tesseraScorcio, tangenteDaFoglio, filaDaTratto, raddrizzaPunti, raddrizza, verticiFoglio },
    opzioni,
    _V: V
  };
})();
