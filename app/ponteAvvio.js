// ponteAvvio.js — il ponte fra il foglio e la schermata di avvio (cantiere «Avvio Mosaica», 27/12/2026).
//
// Detto con le mani: quando un progetto si apre o si salva, il main chiede una fotografia piccola del foglio e quante
// tessere ci sono. Servono all'elenco dei progetti nella schermata di avvio. Qui si scatta, quando Mosaica è ferma.
//
// ⚠ La fotografia usa canvas.toCanvasElement come printColor.js (renderer.js lo avvolge: si disegna tutto, anche
//   quello fuori vista) e rimette il fondo com'era. Non tocca la storia, la selezione né gli oggetti.
(function () {
  "use strict";
  const A = window.lavoriAPI;
  if (!A) return;
  const LATO = 320; // il lato lungo della miniatura, in pixel
  const RIPOSO = 5 * 60 * 1000; // per gli autosalvataggi, al più una fotografia ogni cinque minuti
  let ultima = 0, attesa = 0, richiesta = null, aveva = null, tocco = 0;

  const percorso = () => (typeof currentProjectPath !== "undefined" ? currentProjectPath : null);
  const ripristino = () => typeof isRestoringProject !== "undefined" && isRestoringProject;

  function conta(c) {
    let bg = null, carta = null, tessere = 0, altro = 0;
    if (typeof backgroundImageObject !== "undefined") bg = backgroundImageObject;
    if (typeof paperTextureObject !== "undefined") carta = paperTextureObject;
    for (const o of c.getObjects()) {
      if (!o || o === carta || o.excludeFromExport) continue;
      if (o === bg || o.__isBackground || o.__isFreehand || o.__isWatercolor) altro++;
      else tessere++;
    }
    return { n: tessere, vuoto: altro === 0 && tessere <= 1 };
  }

  function scatta(c) {
    const W = c.getWidth(), H = c.getHeight(), k = LATO / Math.max(W, H), prima = c.backgroundColor;
    let el;
    try {
      c.backgroundColor = "";
      el = c.toCanvasElement(k, { left: 0, top: 0, width: W, height: H });
    } finally {
      c.backgroundColor = prima;
      c.requestRenderAll();
    }
    const q = document.createElement("canvas");
    q.width = Math.max(1, Math.round(W * k));
    q.height = Math.max(1, Math.round(H * k));
    const g = q.getContext("2d");
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, q.width, q.height);
    g.drawImage(el, 0, 0, q.width, q.height);
    el.width = el.height = 0;
    return q.toDataURL("image/jpeg", 0.82);
  }

  function esegui() {
    attesa = 0;
    const r = richiesta, c = window.canvas;
    if (!r || !c) return;
    // si aspetta che il progetto sia finito di aprire e che la mano sia ferma
    if (ripristino() || (r.come !== "chiudi" && performance.now() - tocco < 1500)) return aspetta(700);
    richiesta = null;
    if ((percorso() || null) !== r.p) return; // intanto si è passati a un altro progetto
    const q = conta(c), foglio = { w: typeof A4_MM_W !== "undefined" ? A4_MM_W : 210, h: typeof A4_MM_H !== "undefined" ? A4_MM_H : 297 };
    let img = null;
    if (r.come !== "auto" || !ultima || Date.now() - ultima > RIPOSO) {
      try {
        img = scatta(c);
        ultima = Date.now();
      } catch (e) {
        console.warn("[avvio] miniatura non fatta:", e);
      }
    }
    A.foto({ id: r.id, w: foglio.w, h: foglio.h, n: q.n, vuoto: q.vuoto, img });
  }
  function aspetta(ms) {
    clearTimeout(attesa);
    attesa = setTimeout(esegui, ms);
  }
  A.quandoFoto((r) => {
    if (richiesta && richiesta.come !== "auto" && r.come === "auto") r.come = richiesta.come; // la foto promessa resta promessa
    richiesta = r;
    if (r.p) aveva = r.p;
    aspetta(r.come === "chiudi" ? 60 : 900);
  });
  for (const t of ["pointerdown", "pointermove", "wheel", "keydown"]) window.addEventListener(t, (e) => { if (t !== "pointermove" || e.buttons) tocco = performance.now(); }, { capture: true, passive: true });

  // «Nuovo progetto» dentro Mosaica: da qui in poi le esportazioni non sono più del progetto di prima.
  function guarda() {
    const p = percorso() || null;
    if (aveva && !p) A.nuovo();
    aveva = p;
  }
  // ⚠ non basta l'evento «mosaica:storia»: executeNewProject azzera la storia e quell'evento non parte
  window.addEventListener("click", (e) => {
    const b = e.target && e.target.closest && e.target.closest("#newProjectBtn, #newProjectConfirmOkBtn");
    if (b) setTimeout(guarda, 60);
  }, true);

  const b = document.getElementById("tornaAvvioBtn");
  if (b) b.addEventListener("click", () => A.tornaAvvio());

  // «Aggiorna» premuto nella schermata di avvio: appena il caricamento è finito si apre la finestra degli aggiornamenti
  A.pronta().then((r) => {
    if (!r || !r.verifica) return;
    let giri = 0;
    const t = setInterval(() => {
      const l = document.getElementById("appLoader");
      if (++giri < 150 && l && l.getAttribute("aria-hidden") !== "true") return;
      clearInterval(t);
      const v = document.getElementById("checkUpdatesBtn");
      if (v) v.click();
    }, 200);
  });
})();
