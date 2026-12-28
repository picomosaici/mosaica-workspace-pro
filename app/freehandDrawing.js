// freehandDrawing.js — Disegno a mano libera PRO
// gomma BIANCA + ACQUERELLO SEMPLIFICATO SU PENNA BASE + BLOCCO automatico

let isFreehandMode = false;
let isEraserMode = false;
let isWatercolorMode = false;
let currentStrokeColor = "#1a1a1a";
let currentWatercolorThickness = 0.2; // ex roughness, ma come variazione di spessore
let currentJitterAmount = 0.45; // opzionale
let currentLineWidth = 4; // penna normale
// === VALORI OTTIMIZZATI PER EFFETTO ACQUERELLO NATURALE ===
let currentWatercolorWidth = 24; // ← aggiornato
let currentWatercolorFlow = 0.82; // ← aggiornato
let jitterToneControl = 0.48; // ← aggiornato
let currentPositionJitter = 11; // ← aggiornato
let currentRotationJitter = 9.5; // ← aggiornato
let currentBleed = 3.2; // ← aggiornato
let currentWatercolorLayers = 22; // ← aggiornato
// === NUOVO: DISTANZA TRA I TIMBRI ===
let currentStampSpacing = 0.48; // 0.25 = molto denso, 2.0 = molto sparso
let currentTipInitialRotationDeg = 0; // ← NUOVA
// === LA PUNTA DELLA PENNA (cantiere «Le Punte», Fette 3 e 4) ===
// "" = la penna tonda di sempre. Altrimenti il nome di una PNG delle punte
// della penna (penTips.js, cartella textures/penna/). Si sceglie
// dall'inspector «Penna · Gomma» (Fetta 4), e si salva con le altre
// impostazioni (penTip, penTipSpacing, penTipRotationDeg, penTipFollow).
let currentPenTip = "";
let currentPenTipSpacing = 0.25; // distanza fra i timbri, in frazioni della Larghezza
let currentPenTipRotationDeg = 0; // oraria col +
let currentPenTipFollow = false; // «Segue il tratto»
const _FD_PEN_DISTANZA_MIN = 0.05; // Distanza: da 5 % della Larghezza…
const _FD_PEN_DISTANZA_MAX = 2; // …a 200 %
let _fdPenModaleGiro = 0; // modale della penna: cambia a ogni apertura, le miniature vecchie si fermano

// Testi tradotti (cantiere «Le Punte», Fetta 1, A11): passano da __t di
// renderer.js, che ricade sul testo italiano se la chiave manca.
function _fdT(key, params, fallback) {
  if (typeof __t === "function") return __t(key, params, fallback);
  let s = String(fallback != null ? fallback : key);
  if (params) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m));
  return s;
}
// ==================== PAPER TEXTURE PERMANENTE ====================
let paperTextureDataURL = null;
let paperTextureObject = null;
let paperTextureLoading = null;

// ── FASE 3: stato carta (salvato per progetto dentro il blocco "sheet") ──
// paperTextureEnabled: la carta è accesa? (default true = comportamento storico).
//   Quando è false la carta non viene mostrata, ma lo stato resta ricordato.
// paperCustomDataURL: se valorizzato, è la carta PERSONALIZZATA caricata
//   dall'utente (già ridimensionata lato renderer). Se null si usa la carta
//   predefinita carta.png letta da userData via paperTextureAPI.
let paperTextureEnabled = true;
let paperCustomDataURL = null;

// ====================== ensurePaperTexture (con supporto rotazione) ======================
async function ensurePaperTexture(rotationDeg = 0) {
  // ── Guard: se c'è un'immagine di sfondo utente, NON aggiungere la carta ──
  // L'immagine utente sostituisce la texture carta come sfondo.
  // Se la carta era ancora in canvas (caso limite), la rimuoviamo per evitare
  // lo "schiarimento" combinato con l'immagine di sfondo.
  const hasUserBg = typeof window.hasUserBackgroundImage === "function" ? window.hasUserBackgroundImage() : false;
  if (hasUserBg) {
    if (paperTextureObject && canvas?.getObjects?.().includes(paperTextureObject)) {
      canvas.remove(paperTextureObject);
      canvas.requestRenderAll();
    }
    return null;
  }

  // ── FASE 3 — Guard "carta spenta" ──
  // Se l'utente ha spento la carta dal pannello sfondo, non deve comparire.
  // Manteniamo comunque il riferimento (paperTextureObject) per poterla
  // riaccendere senza ricaricarla da disco.
  if (!paperTextureEnabled) {
    if (paperTextureObject && canvas?.getObjects?.().includes(paperTextureObject)) {
      canvas.remove(paperTextureObject);
      canvas.requestRenderAll();
    }
    return null;
  }

  // Se esiste già e non è stata rimossa → ritorna subito (caso normale)
  if (paperTextureObject && canvas?.getObjects?.().includes(paperTextureObject)) {
    return paperTextureObject;
  }

  // Se l'oggetto esiste ma era stato nascosto (rimosso dal canvas) → ri-aggiungilo
  // senza ricaricare da disco (es. dopo clearBackground o applySnapshot)
  if (paperTextureObject && !canvas?.getObjects?.().includes(paperTextureObject)) {
    canvas.add(paperTextureObject);
    canvas.sendToBack(paperTextureObject);
    canvas.requestRenderAll();
    return paperTextureObject;
  }

  if (paperTextureLoading) return paperTextureLoading;

  paperTextureLoading = new Promise(async (resolve, reject) => {
    try {
      // FASE 3 — sorgente: carta personalizzata (se caricata) oppure la carta
      // predefinita carta.png letta da userData. La custom arriva già ridimensionata.
      const dataURL = paperCustomDataURL || (await window.paperTextureAPI?.getDataURL());
      paperTextureDataURL = dataURL;

      if (!dataURL) {
        console.error("[PaperTexture] ❌ carta.png non trovata");
        flashToast(_fdT("toast.paper.missing", null, "⚠️ Texture carta non trovata — controlla texture-carta"));
        reject(new Error("carta.png missing"));
        return;
      }

      console.log("[PaperTexture] ✅ Caricamento da dataURL (userData)");

      const normalizedRot = ((rotationDeg % 360) + 360) % 360;

      // Helper interno per applicare sempre le stesse proprietà
      const _setPaperTextureProps = (fabricImg) => {
        fabricImg.set({
          left: 0,
          top: 0,
          selectable: false,
          evented: false,
          hasControls: false,
          hasBorders: false,
          lockMovementX: true,
          lockMovementY: true,
          lockScalingX: true,
          lockScalingY: true,
          lockRotation: true,
          hoverCursor: "default",
          excludeFromExport: true,
          opacity: 0.22,
          __isBackground: true
        });
        // La carta deve riempire ESATTAMENTE il foglio. Prima si chiamavano in
        // sequenza scaleToWidth() e poi scaleToHeight(): la seconda annullava la
        // prima (scaling uniforme), quindi in orizzontale la carta veniva scalata
        // solo sull'altezza e lasciava scoperti i lati. Ora impostiamo scaleX e
        // scaleY in modo indipendente: copertura piena in entrambi gli orientamenti.
        const _imgW = fabricImg.width || canvas.getWidth();
        const _imgH = fabricImg.height || canvas.getHeight();
        fabricImg.set({
          scaleX: canvas.getWidth() / _imgW,
          scaleY: canvas.getHeight() / _imgH
        });
        paperTextureObject = fabricImg;
        canvas.add(fabricImg);
        canvas.sendToBack(fabricImg);
        canvas.requestRenderAll();
      };

      if (normalizedRot === 0) {
        // === CASO NORMALE (nessuna rotazione) ===
        fabric.Image.fromURL(
          dataURL,
          (img) => {
            try {
              _setPaperTextureProps(img);
              console.log("[PaperTexture] ✅ Carta caricata e posizionata dietro tutto");
              resolve(img);
            } catch (err) {
              reject(err);
            }
          },
          { crossOrigin: "anonymous" }
        );
      } else {
        // === ROTAZIONE AD-HOC (90° / 270°) ===
        const imgEl = new Image();
        imgEl.crossOrigin = "anonymous";
        imgEl.onload = () => {
          const srcW = imgEl.width;
          const srcH = imgEl.height;

          let tempW = srcW;
          let tempH = srcH;
          if (normalizedRot === 90 || normalizedRot === 270) {
            tempW = srcH;
            tempH = srcW;
          }

          const tempCanvas = document.createElement("canvas");
          tempCanvas.width = tempW;
          tempCanvas.height = tempH;
          const tctx = tempCanvas.getContext("2d");

          tctx.save();
          tctx.translate(tempW / 2, tempH / 2);
          tctx.rotate((normalizedRot * Math.PI) / 180);
          tctx.drawImage(imgEl, -srcW / 2, -srcH / 2, srcW, srcH);
          tctx.restore();

          const rotatedDataURL = tempCanvas.toDataURL("image/png");

          fabric.Image.fromURL(
            rotatedDataURL,
            (fabricImg) => {
              try {
                _setPaperTextureProps(fabricImg);
                console.log(`[PaperTexture] ✅ Carta caricata e RUOTATA di ${normalizedRot}°`);
                resolve(fabricImg);
              } catch (err) {
                reject(err);
              }
            },
            { crossOrigin: "anonymous" }
          );
        };
        imgEl.onerror = (e) => reject(new Error("Errore caricamento carta per rotazione"));
        imgEl.src = dataURL;
      }
    } catch (err) {
      console.error("[PaperTexture] Errore generale:", err);
      flashToast(_fdT("toast.paper.error", null, "⚠️ Errore caricamento texture carta"));
      reject(err);
    }
  });

  return paperTextureLoading;
}

function keepPaperTextureBehindEverything() {
  if (!paperTextureObject || !canvas) return;

  // ── Guard: se la texture NON è già nel canvas, NON la rimettiamo per errore ──
  // Fabric.sendToBack ha l'effetto collaterale di reinserire l'oggetto nei
  // _objects (via unshift) anche quando non era stato realmente aggiunto via
  // canvas.add(). Senza questo guard, la carta riappare al toggle della penna
  // anche quando c'è un'immagine di sfondo utente che dovrebbe coprirla.
  if (!canvas.getObjects().includes(paperTextureObject)) return;

  canvas.sendToBack(paperTextureObject);
  paperTextureObject.set({
    selectable: false,
    evented: false,
    hasControls: false,
    hasBorders: false,
    lockMovementX: true,
    lockMovementY: true,
    lockScalingX: true,
    lockScalingY: true,
    lockRotation: true
  });
  paperTextureObject.setCoords();
  canvas.requestRenderAll();
}

// ── Nasconde la texture carta dal canvas (es. quando l'utente carica un'immagine di sfondo) ──
// Mantiene il riferimento all'oggetto per poterlo ripristinare senza ricaricare da disco.
function hidePaperTexture() {
  if (!paperTextureObject || !canvas) return;
  if (!canvas.getObjects().includes(paperTextureObject)) return; // già nascosta
  canvas.remove(paperTextureObject);
  canvas.requestRenderAll();
}

// ── Ripristina la texture carta (es. dopo la rimozione dello sfondo utente) ──
function restorePaperTexture() {
  if (!canvas) return;

  // ── Guard: se c'è un'immagine di sfondo utente, la carta NON deve riapparire ──
  // (lo sfondo utente sostituisce visivamente la texture carta)
  const hasUserBg = typeof window.hasUserBackgroundImage === "function" ? window.hasUserBackgroundImage() : false;
  if (hasUserBg) return;

  if (!paperTextureObject) {
    // Non ancora caricata: carica normalmente
    ensurePaperTexture()
      .then(keepPaperTextureBehindEverything)
      .catch(() => {});
    return;
  }
  if (canvas.getObjects().includes(paperTextureObject)) return; // già presente
  canvas.add(paperTextureObject);
  canvas.sendToBack(paperTextureObject);
  paperTextureObject.set({ selectable: false, evented: false });
  paperTextureObject.setCoords();
  canvas.requestRenderAll();
}

// ════════════════════════════════════════════════════════════════════
//  FASE 3 — Controlli carta (on/off, personalizzata, predefinita)
//  Lo stato vive qui (paperTextureEnabled / paperCustomDataURL) e viene
//  salvato per progetto dentro il blocco "sheet" da renderer.js/autoSave.js.
// ════════════════════════════════════════════════════════════════════

// Forza il prossimo ensurePaperTexture a RICARICARE la sorgente da capo
// (necessario quando si cambia la carta: predefinita ⇄ personalizzata).
// Rimuove anche l'oggetto corrente dal canvas, se presente.
function _forcePaperReload() {
  if (paperTextureObject && canvas && canvas.getObjects().includes(paperTextureObject)) {
    canvas.remove(paperTextureObject);
  }
  paperTextureObject = null;
  paperTextureLoading = null;
}

// Accende/spegne la carta. Da false → la nasconde; da true → la (ri)mostra,
// rispettando comunque la priorità dello sfondo immagine utente.
function setPaperTextureEnabled(on) {
  paperTextureEnabled = !!on;
  if (!canvas) return;
  if (paperTextureEnabled) {
    ensurePaperTexture(paperTextureRotationDeg)
      .then(() => keepPaperTextureBehindEverything())
      .catch(() => {});
  } else {
    hidePaperTexture();
  }
}

// Imposta una carta PERSONALIZZATA (dataURL già ridimensionato dal renderer).
// Accendere implicitamente la carta è il comportamento atteso: l'utente che
// carica un'immagine vuole vederla.
function setCustomPaperTexture(dataURL) {
  if (!dataURL) return;
  paperCustomDataURL = dataURL;
  paperTextureEnabled = true;
  _forcePaperReload();
  ensurePaperTexture(paperTextureRotationDeg)
    .then(() => keepPaperTextureBehindEverything())
    .catch((err) => console.warn("[PaperTexture] custom set error", err));
}

// Torna alla carta PREDEFINITA (carta.png). Non tocca l'on/off: se era accesa
// resta accesa con la carta di default, se era spenta resta spenta.
function resetPaperTextureToDefault() {
  paperCustomDataURL = null;
  _forcePaperReload();
  if (paperTextureEnabled) {
    ensurePaperTexture(paperTextureRotationDeg)
      .then(() => keepPaperTextureBehindEverything())
      .catch((err) => console.warn("[PaperTexture] reset error", err));
  }
}

// Stato carta per il salvataggio (renderer.js saveProjectBtn + autoSave.js).
function getPaperTextureState() {
  return {
    enabled: paperTextureEnabled,
    customDataURL: paperCustomDataURL || null
  };
}

// Applica lo stato carta al CARICAMENTO progetto. Imposta solo le variabili,
// SENZA render: la carta verrà (ri)creata da applyProjectData al punto giusto.
// Retrocompatibile: progetti vecchi senza questi campi → accesa, predefinita.
function applyPaperTextureState(state) {
  const s = state || {};
  paperTextureEnabled = s.enabled === undefined || s.enabled === null ? true : !!s.enabled;
  paperCustomDataURL = s.customDataURL || null;
  // L'oggetto vecchio è già stato azzerato da applyProjectData prima del load;
  // forziamo comunque un reload pulito per sicurezza (idempotente).
  paperTextureObject = null;
  paperTextureLoading = null;
}

// ==================== RIORDINO LIVELLI CANVAS ====================
// Mantiene l'ordine corretto degli oggetti sul canvas:
//   1) Sfondo (texture carta o immagine utente, marcati __isBackground)
//   2) Tratti del Pennello Timbro (marcati data.mwpStamp)
//   3) Tratti freehand (penna, gomma, stamp acquerello, marcati __isFreehand)
//   4) Forme (triangoli, trapezi, settori, ecc.)
// In questo modo, anche con immagine di sfondo, i tratti restano sempre
// SOPRA l'immagine ma SOTTO le forme — anche in progetti già esistenti
// e dopo pushState/applySnapshot/undo/redo.
//
// ⚠ LA QUARTA FASCIA — PENNELLO TIMBRO. I tratti del timbro copiano lo
// sfondo, e devono stare SOPRA lo sfondo ma SOTTO penna e acquerello, così
// non si mescolano con loro. Nascono anche loro con __isFreehand (serve a
// isWatercolorOrFreehand, all'export e al ritaglio del perimetro), quindi il
// controllo su data.mwpStamp deve venire PRIMA di quello su __isFreehand:
// invertire i due rami rimetterebbe il timbro nella fascia della penna.
// L'identità sta nel campo `data` perché è l'unico già presente in tutte le
// liste di serializzazione: nessuna lista è stata fatta crescere, e il
// timbro sopravvive a CTRL+Z e al salvataggio.
let _reorderRAF = 0;

// ====================== IL PNG DI UN TRATTO, UNA VOLTA SOLA ======================
// Cantiere del Pennello Timbro, Fetta 4A-1 (trappola 166).
// Fabric 5.1.0 / 5.2.4 / 5.3.0: fabric.Image.getSrc() restituisce
// element.toDataURL() quando l'elemento e' una tela, e toObject/toJSON lo
// chiamano. Ogni fotografia dell'annulla e ogni salvataggio automatico
// ricodificavano in PNG TUTTI i tratti d'acquerello e di timbro nati nella
// sessione: il costo cresceva col numero dei tratti e pesava su qualunque
// gesto (anche spostare una tessera).
// Qui la tela di un tratto tiene il suo PNG: quello gia' fatto dal worker se
// c'e', altrimenti quello fatto la prima volta che serve. Poi mai piu'.
// Il tratto e' immutabile: nessuno ridisegna i pixel di una tela che sta gia'
// sul foglio (la rotazione del foglio crea tele nuove, senza PNG in memoria).
// ⚠ Solo toDataURL() senza argomenti, o PNG senza qualita': le altre
//   richieste passano al metodo vero.
function cacheCanvasPngDataURL(el, url) {
  if (!el || el.__mwpPngCached) return el;
  // Il metodo vero si cerca sul prototipo AL MOMENTO della chiamata, non si
  // fotografa adesso: chi lo avvolge dopo (un banco, un'estensione) resta
  // in gioco.
  const proto = Object.getPrototypeOf(el);
  const captured = el.toDataURL;
  const native = function () {
    const f = proto && typeof proto.toDataURL === "function" ? proto.toDataURL : captured;
    return f.apply(this, arguments);
  };
  if (typeof captured !== "function") return el;
  let cached = typeof url === "string" && url.indexOf("data:image/png") === 0 ? url : null;
  el.toDataURL = function (type, quality) {
    const plain =
      arguments.length === 0 ||
      ((type === undefined || type === null || type === "image/png") && quality === undefined);
    if (!plain) return native.apply(this, arguments);
    if (cached === null) cached = native.call(this);
    return cached;
  };
  el.__mwpPngCached = true;
  return el;
}

function isCloneStampObject(o) {
  return !!(o && o.data && o.data.mwpStamp);
}
function reorderCanvasLayers() {
  if (!canvas) return;
  const all = canvas.getObjects();
  if (!all.length) return;

  const bgItems = [];
  const stampItems = [];
  const freehandItems = [];
  const otherItems = [];

  for (const o of all) {
    if (o.__isBackground) bgItems.push(o);
    else if (isCloneStampObject(o)) stampItems.push(o);
    else if (o.__isFreehand) freehandItems.push(o);
    else otherItems.push(o);
  }

  const desired = bgItems.concat(stampItems, freehandItems, otherItems);

  // Verifica se l'ordine è già corretto: in tal caso evita lavoro inutile
  let already = true;
  for (let i = 0; i < desired.length; i++) {
    if (all[i] !== desired[i]) {
      already = false;
      break;
    }
  }
  if (already) return;

  // Riposiziona gli oggetti uno per uno (Fabric: moveTo non emette eventi
  // di add/remove, quindi non innesca ricorsione del listener qui sotto)
  desired.forEach((o, i) => canvas.moveTo(o, i));
  canvas.requestRenderAll();
}

// ⚠ IL RIORDINO RIMANDATO, NON SALTATO (cantiere del Pennello Timbro,
//   Fetta 4A-1, trappola 167). Durante un caricamento o un annulla il
//   riordino si saltava del tutto, fidandosi che il file avesse gia'
//   l'ordine giusto. Non sempre l'aveva: i tratti (penna, acquerello,
//   timbro) venivano fotografati per l'annulla SUBITO dopo l'aggiunta,
//   mentre il riordino arrivava un fotogramma dopo. Nella storia — e in
//   un progetto salvato subito dopo un annulla — il tratto stava in cima,
//   SOPRA le tessere, e alla riapertura restava li' finche' un'aggiunta
//   qualsiasi non rifaceva l'ordine. Ora, se il riordino arriva durante un
//   caricamento, si prenota e parte UNA volta a caricamento finito. Il
//   lavoro in piu' e' un confronto O(n) per caricamento, e zero spostamenti
//   quando l'ordine e' gia' giusto.
let _reorderPending = false;
let _reorderPendingRAF = 0;

function _restoreBusy() {
  if (typeof isApplyingSnapshot !== "undefined" && isApplyingSnapshot) return true;
  if (typeof isRestoringProject !== "undefined" && isRestoringProject) return true;
  return false;
}

function _waitRestoreThenReorder() {
  _reorderPending = true;
  if (_reorderPendingRAF) return;
  const tick = () => {
    _reorderPendingRAF = 0;
    if (!_reorderPending) return;
    if (_restoreBusy()) {
      _reorderPendingRAF = requestAnimationFrame(tick);
      return;
    }
    _reorderPending = false;
    try {
      reorderCanvasLayers();
    } catch (err) {
      console.warn("[reorderCanvasLayers]", err);
    }
  };
  _reorderPendingRAF = requestAnimationFrame(tick);
}

function _scheduleReorderCanvasLayers() {
  if (_reorderRAF) return;

  // ── Skip durante apply snapshot / restore progetto ──────────────────────
  // Questi due flussi gestiscono già esplicitamente l'ordine dei livelli:
  //  • applySnapshot fa sendToBack(backgroundImageObject) o restorePaperTexture
  //    DOPO loadFromJSON, mentre i tratti freehand sono ricaricati nell'ordine
  //    già corretto perché reorderCanvasLayers aveva lavorato al momento del
  //    salvataggio del JSON.
  //  • isRestoringProject copre il caricamento iniziale del progetto da disk.
  // Senza questo guard, ogni undo/redo su un progetto con centinaia di oggetti
  // generava un reorder ridondante (anche con il check "already" interno
  // è sempre 1 iterazione O(n) di confronto). Skip totale è zero-lavoro.
  //
  // Le variabili sono nel global script scope di renderer.js → accessibili
  // da freehandDrawing.js perché caricato dopo come <script> non-module.
  // (autoSave.js già usa lo stesso pattern a riga 124 per isRestoringProject.)
  //
  // (Fetta 4A-1: durante questi due flussi il riordino non si fa subito, ma
  // si PRENOTA per quando il flusso e' finito — vedi sopra.)
  if (_restoreBusy()) {
    _waitRestoreThenReorder();
    return;
  }

  _reorderRAF = requestAnimationFrame(() => {
    _reorderRAF = 0;
    // Re-check al frame: lo stato potrebbe essere appena cambiato durante
    // l'attesa del prossimo RAF (es. applySnapshot iniziato un istante dopo
    // lo schedule). Difesa in profondità.
    if (_restoreBusy()) {
      _waitRestoreThenReorder();
      return;
    }
    try {
      reorderCanvasLayers();
    } catch (err) {
      console.warn("[reorderCanvasLayers]", err);
    }
  });
}

// Listener globale: ogni volta che un oggetto viene aggiunto al canvas
// (forma, tratto, stamp acquerello, sfondo) schedula UN solo riordino al
// prossimo frame. Il debounce via RAF evita reorder ridondanti durante
// loadFromJSON / pushState / batch.
function _attachReorderHook() {
  if (!canvas || !canvas.on) return;
  if (canvas.__reorderHookAttached) return;
  canvas.__reorderHookAttached = true;
  canvas.on("object:added", _scheduleReorderCanvasLayers);
}

// ==================== HELPER COLORI ====================
function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function hslToHex(h, s, l) {
  s /= 100;
  l /= 100;

  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;

  let r = 0,
    g = 0,
    b = 0;

  if (h < 60) {
    r = c;
    g = x;
    b = 0;
  } else if (h < 120) {
    r = x;
    g = c;
    b = 0;
  } else if (h < 180) {
    r = 0;
    g = c;
    b = x;
  } else if (h < 240) {
    r = 0;
    g = x;
    b = c;
  } else if (h < 300) {
    r = x;
    g = 0;
    b = c;
  } else {
    r = c;
    g = 0;
    b = x;
  }

  r = Math.round((r + m) * 255);
  g = Math.round((g + m) * 255);
  b = Math.round((b + m) * 255);

  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
}

function hexToRgba(hex, alpha = 1) {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1)})`;
}

function tintWatercolor(baseHex, lightnessOffset, saturationFactor = 0.85) {
  let r = parseInt(baseHex.slice(1, 3), 16);
  let g = parseInt(baseHex.slice(3, 5), 16);
  let b = parseInt(baseHex.slice(5, 7), 16);

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);

  let h = 0,
    s = 0,
    l = (max + min) / 510;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (510 - max - min) : d / (max + min);

    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;

    h *= 60;
  }

  const newL = Math.max(20, Math.min(95, l * 100 + lightnessOffset));
  return hslToHex(h, s * 100 * saturationFactor, newL);
}

function watercolorToneColor(baseHex, toneControl = 0.5) {
  const delta = toneControl - 0.5;

  const lightnessOffset = delta * 28; // più chiaro/scuro
  const saturationFactor = 0.88 + delta * 0.18; // più saturo/spento

  return tintWatercolor(baseHex, lightnessOffset, saturationFactor);
}

// ==================== WATERCOLOR DEFORM ENGINE (basato sul tuo algoritmo) ====================
function randomGaussian(mean = 0, stdDev = 1) {
  let u = 0,
    v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return mean + stdDev * Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

function getPathPoints(fabricPath) {
  const points = [];
  if (!fabricPath || !fabricPath.path) return points;
  for (let cmd of fabricPath.path) {
    const type = cmd[0];
    if (type === "M" || type === "L") {
      points.push([cmd[1], cmd[2]]);
    } else if (type === "Q") {
      points.push([cmd[3], cmd[4]]); // end point
    } else if (type === "C") {
      points.push([cmd[5], cmd[6]]);
    }
  }
  return points;
}

function rebuildPathFromPoints(points) {
  if (points.length < 2) return "";
  let d = `M ${points[0][0].toFixed(2)} ${points[0][1].toFixed(2)}`;
  for (let i = 1; i < points.length; i++) {
    d += ` L ${points[i][0].toFixed(2)} ${points[i][1].toFixed(2)}`;
  }
  return d;
}

function deformPolyline(points, depth, variance) {
  if (depth <= 0 || points.length < 2) return points.map((p) => [...p]);
  let res = [points[0].slice()];
  for (let i = 0; i < points.length - 1; i++) {
    const curr = points[i];
    const next = points[i + 1];
    const len = Math.hypot(curr[0] - next[0], curr[1] - next[1]);
    const mid = [(curr[0] + next[0]) / 2, (curr[1] + next[1]) / 2];
    mid[0] = randomGaussian(mid[0], variance * len);
    mid[1] = randomGaussian(mid[1], variance * len);
    const inner = deformPolyline([curr, mid, next], depth - 1, variance);
    res.push(...inner.slice(1));
  }
  res.push(points[points.length - 1].slice());
  return res;
}

// ==================== getCurrentBrushColor (FIXED) ====================
function getCurrentBrushColor() {
  return isWatercolorMode ? watercolorToneColor(currentStrokeColor, jitterToneControl) : currentStrokeColor;
}

// ==================== CURSORI PERSONALIZZATI ====================
// Cursori SVG inline per le 3 modalità di disegno. L'hotspot (X Y dopo il
// data-URL) coincide con la PUNTA dello strumento (matita, pennello) o col
// centro della gomma — così il punto del cursore corrisponde esattamente al
// centro del tratto disegnato/cancellato. Fallback "crosshair" se l'SVG
// dovesse fallire per qualche motivo (non dovrebbe mai succedere su Electron).

const _PEN_CURSOR_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
  <polygon points="2,30 5,27 7,29" fill="#222" stroke="#000" stroke-width="0.6"/>
  <polygon points="5,27 7,29 11,25 9,23" fill="#f0c060" stroke="#000" stroke-width="0.6"/>
  <polygon points="9,23 11,25 23,13 21,11" fill="#ffd54a" stroke="#000" stroke-width="0.6"/>
  <polygon points="21,11 23,13 26,10 24,8" fill="#bbb" stroke="#000" stroke-width="0.6"/>
  <polygon points="24,8 26,10 29,7 27,5" fill="#ff7a8c" stroke="#000" stroke-width="0.6"/>
</svg>`;

const _WATERCOLOR_CURSOR_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
  <polygon points="2,30 4,28 6,30 5,26" fill="#3a2818" stroke="#000" stroke-width="0.6"/>
  <polygon points="3,29 5,30 6,28 4,27" fill="#5a3828" stroke="#000" stroke-width="0.6"/>
  <polygon points="5,26 7,28 11,24 9,22" fill="#bbb" stroke="#000" stroke-width="0.6"/>
  <polygon points="9,22 11,24 27,8 25,6" fill="#8b4513" stroke="#000" stroke-width="0.6"/>
</svg>`;

const _ERASER_CURSOR_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
  <rect x="3" y="20" width="20" height="9" rx="2" fill="#ffd1d8" stroke="#000" stroke-width="0.7"/>
  <rect x="3" y="20" width="20" height="3" rx="1" fill="#fff" stroke="#000" stroke-width="0.7"/>
</svg>`;

function _svgToCursor(svgString, hotX, hotY) {
  return `url("data:image/svg+xml;base64,${btoa(svgString)}") ${hotX} ${hotY}, crosshair`;
}

const PEN_CURSOR = _svgToCursor(_PEN_CURSOR_SVG, 2, 30); // hotspot = punta grafite
const WATERCOLOR_CURSOR = _svgToCursor(_WATERCOLOR_CURSOR_SVG, 2, 30); // hotspot = punta setole
const ERASER_CURSOR = _svgToCursor(_ERASER_CURSOR_SVG, 13, 24); // hotspot = centro gomma

// ==================== APPLY BRUSH ====================
function applyBrushSettings() {
  if (isEraserMode) {
    canvas.freeDrawingBrush = new fabric.PencilBrush(canvas);
    canvas.freeDrawingBrush.globalCompositeOperation = "source-over";
    canvas.freeDrawingBrush.color = "#ffffff";
    canvas.freeDrawingBrush.width = Math.max(12, currentLineWidth * 1.8);
    canvas.freeDrawingCursor = ERASER_CURSOR;
    return;
  }

  if (isWatercolorMode) {
    canvas.freeDrawingBrush = new window.WatercolorStampBrush(canvas);
    canvas.freeDrawingCursor = WATERCOLOR_CURSOR;
    console.log("[WatercolorStamp] Brush attivato — spacing", currentStampSpacing.toFixed(2));
  } else {
    // Se Wacom è caricato, usa il PressurePencilBrush per avere pressione
    // pixel-per-pixel sui path finalizzati. Senza Wacom (mouse) si comporta
    // come un PencilBrush ordinario (width uniforme).
    const BrushCtor = window.PressurePencilBrush || fabric.PencilBrush;
    const brush = new BrushCtor(canvas);
    brush.width = currentLineWidth;
    brush.color = currentStrokeColor;
    brush.globalCompositeOperation = "source-over";
    // La punta della penna (Fetta 3): solo il pennello della penna vera la
    // conosce; la gomma resta tonda. La punta si chiede subito, così al
    // primo tratto è già pronta.
    if (window.PressurePencilBrush && brush instanceof window.PressurePencilBrush) {
      brush.__tip = currentPenTip || null;
      brush.__tipSpacing = currentPenTipSpacing;
      brush.__tipRotationDeg = currentPenTipRotationDeg;
      brush.__tipFollow = currentPenTipFollow;
      if (currentPenTip && window.penTips) window.penTips.chiedi(currentPenTip);
    }
    canvas.freeDrawingBrush = brush;
    canvas.freeDrawingCursor = PEN_CURSOR;
  }
}

function restoreFreehandLocks() {
  if (!canvas) return 0;
  let count = 0;

  canvas.getObjects().forEach((obj) => {
    if (isWatercolorOrFreehand(obj)) {
      // ← usa lo stesso helper (lo puoi copiare qui o esporlo)
      obj.set({
        selectable: false,
        evented: false,
        hasControls: false,
        hasBorders: false,
        lockMovementX: true,
        lockMovementY: true,
        lockScalingX: true,
        lockScalingY: true,
        lockRotation: true,
        hoverCursor: "default"
      });
      obj.setCoords();
      count++;
    }
  });

  canvas.renderAll();
  return count;
}

function lockAllFreehandPaths() {
  let count = 0;
  canvas.getObjects().forEach((obj) => {
    if (isWatercolorOrFreehand(obj)) {
      obj.set({
        selectable: false,
        evented: false,
        hasControls: false,
        hasBorders: false,
        lockMovementX: true,
        lockMovementY: true,
        lockScalingX: true,
        lockScalingY: true,
        lockRotation: true
      });
      obj.setCoords();
      count++;
    }
  });
  canvas.renderAll();
  if (count > 0) flashToast(_fdT("toast.freehand.locked", { count }, `✅ ${count} linee (penna + acquerello) bloccate sullo sfondo`));
}

// ==================== TOGGLE MODALITÀ ====================
function toggleFreehandMode() {
  const btn = document.getElementById("freehandBtn");
  isFreehandMode = !isFreehandMode;
  canvas.isDrawingMode = isFreehandMode;

  if (isFreehandMode) {
    btn.classList.add("active");
    document.getElementById("eraserBtn")?.classList.remove("active");
    document.getElementById("watercolorBtn")?.classList.remove("active");
    isEraserMode = false;
    isWatercolorMode = false;

    // ── Deseleziona eventuale forma attiva: l'Inspector deve passare alla
    //    sezione "penna" (vedi refreshInspectorContext in index.html). ──
    if (canvas.getActiveObject && canvas.getActiveObject()) {
      canvas.discardActiveObject();
      canvas.requestRenderAll();
    }

    ensurePaperTexture()
      .then(() => {
        keepPaperTextureBehindEverything();
        applyBrushSettings();
        if (typeof window.reorderCanvasLayers === "function") window.reorderCanvasLayers();
        flashToast(_fdT("toast.freehand.drawingOn", null, "✏️ Modalità disegno attivo"));
      })
      .catch((err) => {
        console.error("[PaperTexture] Errore caricamento carta.png", err);
        applyBrushSettings();
        if (typeof window.reorderCanvasLayers === "function") window.reorderCanvasLayers();
        flashToast(_fdT("toast.freehand.drawingOn", null, "✏️ Modalità disegno attivo"));
      });
  } else {
    btn.classList.remove("active");
    // (24/12/2026) Con la penna si spengono anche gomma e acquerello: prima il
    // loro pulsante restava acceso a strumento spento, e bisognava accendere e
    // spegnere più volte per rimettere le cose a posto.
    isEraserMode = false;
    isWatercolorMode = false;
    document.getElementById("eraserBtn")?.classList.remove("active");
    document.getElementById("watercolorBtn")?.classList.remove("active");
    lockAllFreehandPaths();

    // la texture NON viene rimossa
    keepPaperTextureBehindEverything();

    // P5: uscendo dal disegno a mano libera (penna/acquerello/gomma) il cerchio
    // di riferimento dimensione tratto deve sparire dal canvas.
    if (typeof window.clearFreehandStrokeCircle === "function") {
      window.clearFreehandStrokeCircle();
    }

    flashToast(_fdT("toast.freehand.drawingOff", null, "Disegno terminato — linee fissate sullo sfondo"));
  }
}

function toggleEraser() {
  if (!isFreehandMode) toggleFreehandMode();
  isEraserMode = !isEraserMode;
  isWatercolorMode = false;
  document.getElementById("eraserBtn")?.classList.toggle("active", isEraserMode);
  document.getElementById("watercolorBtn")?.classList.remove("active");

  // Deseleziona eventuale forma attiva quando attivo la gomma
  if (isEraserMode && canvas.getActiveObject && canvas.getActiveObject()) {
    canvas.discardActiveObject();
    canvas.requestRenderAll();
  }

  applyBrushSettings();
  flashToast(
    isEraserMode
      ? _fdT("toast.freehand.eraserOn", null, "🧼 Gomma attivata")
      : _fdT("toast.freehand.penRestored", null, "✏️ Pennello ripristinato")
  );
}

function toggleWatercolor() {
  if (!isFreehandMode) toggleFreehandMode();

  isWatercolorMode = !isWatercolorMode;
  isEraserMode = false;

  const watercolorBtn = document.getElementById("watercolorBtn");
  const eraserBtn = document.getElementById("eraserBtn");

  watercolorBtn?.classList.toggle("active", isWatercolorMode);
  eraserBtn?.classList.remove("active");

  // Deseleziona eventuale forma attiva quando attivo l'acquerello
  if (isWatercolorMode && canvas.getActiveObject && canvas.getActiveObject()) {
    canvas.discardActiveObject();
    canvas.requestRenderAll();
  }

  canvas.isDrawingMode = true;
  applyBrushSettings();

  console.log("[WatercolorToggle]", {
    isFreehandMode,
    isWatercolorMode,
    brush: canvas.freeDrawingBrush?.constructor?.name
  });

  flashToast(
    isWatercolorMode
      ? _fdT("toast.freehand.watercolorOn", null, "💧 Acquerello attivato")
      : _fdT("toast.freehand.penRestored", null, "✏️ Pennello ripristinato")
  );

  // A2: accendendo l'acquerello la sua punta dev'essere quella scelta.
  if (isWatercolorMode) _fdAccertaPuntaAcquerello();
}

// ── Cantiere «Le Punte», Fetta 1 (A1, A2) ─────────────────────────────
// Carica la punta scelta per l'acquerello. Se la PNG non c'è, il pennello
// usa da solo la punta di base (watercolorStampBrush.js, con un avviso).
// Se non c'è nemmeno quella, l'acquerello si spegne e lo dice: con la
// punta mancante i tratti sarebbero invisibili.
function _fdAccertaPuntaAcquerello() {
  if (typeof window.loadWatercolorStamp !== "function") return Promise.resolve(null);
  return window.loadWatercolorStamp(currentBrushTip).catch((err) => {
    console.warn("[Watercolor] nessuna punta disponibile:", err);
    if (!isWatercolorMode) return null;
    isWatercolorMode = false;
    document.getElementById("watercolorBtn")?.classList.remove("active");
    if (canvas && canvas.isDrawingMode) applyBrushSettings();
    flashToast(
      _fdT(
        "toast.watercolor.noTip",
        null,
        "❌ Su questo computer non c'è nessuna punta per l'acquerello: l'acquerello resta spento"
      )
    );
    return null;
  });
}

// ==================== INIZIALIZZAZIONE ====================
function initFreehandDrawing() {
  // ⚠ UNA VOLTA SOLA (cantiere «La Bottega», 21 settembre 2026, trappola
  //   206). Questa funzione la chiama renderer.js con un timer e, se il
  //   timer l'ha mancata, l'avvio di riserva in fondo a questo file: le due
  //   strade non devono mai sommarsi, o ogni pulsante riceverebbe due
  //   ascoltatori e un click lo accenderebbe e spegnerebbe insieme.
  if (window.__mwpAvvioDisegno) return;
  window.__mwpAvvioDisegno = true;
  const freeBtn = document.getElementById("freehandBtn");
  const eraserBtn = document.getElementById("eraserBtn");
  const watercolorBtn = document.getElementById("watercolorBtn");
  const widthSlider = document.getElementById("lineWidthSlider");
  const widthValue = document.getElementById("lineWidthValue");
  const strokePicker = document.getElementById("strokeColorPicker");
  const flowSlider = document.getElementById("watercolorFlowSlider");
  const toneSlider = document.getElementById("toneSlider");
  const toneValue = document.getElementById("toneValue");

  // ←←← CARICA PERSISTENZA SUBITO
  if (typeof loadFreehandSettings === "function") {
    loadFreehandSettings();
  }

  if (freeBtn) freeBtn.addEventListener("click", toggleFreehandMode);
  if (eraserBtn) eraserBtn.addEventListener("click", toggleEraser);
  if (watercolorBtn) watercolorBtn.addEventListener("click", toggleWatercolor);

  const watercolorWidthSlider = document.getElementById("watercolorWidthSlider");

  // === SLIDER ROTAZIONE INIZIALE TEXTURE PUNTA ACQUERELLO ===
  const tipRotationSlider = document.getElementById("tipInitialRotationSlider");
  const tipRotationValue = document.getElementById("tipInitialRotationValue");

  if (tipRotationSlider) {
    tipRotationSlider.addEventListener("input", () => {
      currentTipInitialRotationDeg = parseFloat(tipRotationSlider.value);
      // A5: la rotazione vale per QUESTA punta, e si ritrova al riavvio.
      if (freehandPersistentSettings && freehandPersistentSettings.perTipInitialRotation && currentBrushTip) {
        freehandPersistentSettings.perTipInitialRotation[currentBrushTip] = currentTipInitialRotationDeg;
      }
      if (tipRotationValue) {
        tipRotationValue.textContent = currentTipInitialRotationDeg.toFixed(1) + "°";
      }
      // Aggiorna live se stiamo già disegnando in modalità acquerello
      if (canvas.isDrawingMode && isWatercolorMode) {
        applyBrushSettings();
      }
    });
  }

  const watercolorWidthValue = document.getElementById("watercolorWidthValue");

  if (widthSlider) {
    widthSlider.addEventListener("input", () => {
      currentLineWidth = parseFloat(widthSlider.value);
      if (widthValue) widthValue.textContent = currentLineWidth;
      if (canvas.isDrawingMode && !isWatercolorMode && !isEraserMode) applyBrushSettings();
    });
  }

  if (watercolorWidthSlider) {
    watercolorWidthSlider.addEventListener("input", () => {
      currentWatercolorWidth = parseFloat(watercolorWidthSlider.value);
      if (watercolorWidthValue) watercolorWidthValue.textContent = currentWatercolorWidth.toFixed(1);
      if (canvas.isDrawingMode && isWatercolorMode) applyBrushSettings();
    });
  }

  // === NUOVO SLIDER DISTANZA TIMBRI ===
  const spacingSlider = document.getElementById("stampSpacingSlider");
  const spacingValue = document.getElementById("stampSpacingValue");
  if (spacingSlider) {
    spacingSlider.addEventListener("input", () => {
      currentStampSpacing = parseFloat(spacingSlider.value) / 100;
      if (spacingValue) spacingValue.textContent = currentStampSpacing.toFixed(2) + "×";
      if (canvas.isDrawingMode && isWatercolorMode) applyBrushSettings();
    });
  }

  // === SLIDER OPACITÀ (curva migliorata) ===
  const flowValue = document.getElementById("watercolorFlowValue");
  if (flowSlider) {
    flowSlider.addEventListener("input", () => {
      currentWatercolorFlow = parseFloat(flowSlider.value) / 100;
      if (flowValue) flowValue.textContent = Math.round(currentWatercolorFlow * 100) + "%";
      if (canvas.isDrawingMode && isWatercolorMode) applyBrushSettings();
    });
  }

  if (toneSlider) {
    toneSlider.addEventListener("input", () => {
      jitterToneControl = parseFloat(toneSlider.value) / 100;
      if (toneValue) toneValue.textContent = Math.round(jitterToneControl * 100) + "%";
      if (canvas.isDrawingMode && isWatercolorMode) applyBrushSettings();
    });
  }

  // legacy jitter (opzionale)
  const jitterSlider = document.getElementById("jitterSlider");
  const jitterValue = document.getElementById("jitterValue");
  if (jitterSlider) {
    jitterSlider.addEventListener("input", () => {
      currentJitterAmount = parseFloat(jitterSlider.value) / 100;
      if (jitterValue) jitterValue.textContent = Math.round(currentJitterAmount * 100) + "%";
    });
  }

  if (strokePicker) {
    strokePicker.addEventListener("input", (e) => {
      currentStrokeColor = e.target.value;
      if (canvas.isDrawingMode && !isEraserMode) applyBrushSettings();
    });
  }

  if (typeof colorInput !== "undefined" && colorInput) {
    colorInput.addEventListener("input", (e) => {
      const active = canvas.getActiveObject();
      const newColor = e.target.value;

      if (active?.type === "path") {
        active.set("stroke", newColor);
      }

      currentStrokeColor = newColor;
      if (strokePicker) strokePicker.value = newColor;
      canvas.renderAll();
      if (typeof pushState === "function") pushState();
    });
  }

  // === SLIDER JITTER POSIZIONE + ROTAZIONE PENNELLO ===
  const positionJitterSlider = document.getElementById("positionJitterSlider");
  const positionJitterValue = document.getElementById("positionJitterValue");
  if (positionJitterSlider) {
    positionJitterSlider.addEventListener("input", () => {
      currentPositionJitter = parseFloat(positionJitterSlider.value);
      if (positionJitterValue) positionJitterValue.textContent = currentPositionJitter;
      if (canvas.isDrawingMode && isWatercolorMode) applyBrushSettings();
    });
  }

  const rotationJitterSlider = document.getElementById("rotationJitterSlider");
  const rotationJitterValue = document.getElementById("rotationJitterValue");
  if (rotationJitterSlider) {
    rotationJitterSlider.addEventListener("input", () => {
      currentRotationJitter = parseFloat(rotationJitterSlider.value);
      if (rotationJitterValue) rotationJitterValue.textContent = currentRotationJitter.toFixed(1) + "°";
      if (canvas.isDrawingMode && isWatercolorMode) applyBrushSettings();
    });
  }

  const bleedSlider = document.getElementById("bleedSlider");
  const bleedValue = document.getElementById("bleedValue");
  if (bleedSlider) {
    bleedSlider.addEventListener("input", () => {
      currentBleed = parseFloat(bleedSlider.value);
      if (bleedValue) bleedValue.textContent = currentBleed.toFixed(1);
    });
  }

  const layersSlider = document.getElementById("layersSlider");
  const layersValue = document.getElementById("layersValue");
  if (layersSlider) {
    layersSlider.addEventListener("input", () => {
      currentWatercolorLayers = parseInt(layersSlider.value, 10);
      if (layersValue) layersValue.textContent = currentWatercolorLayers;
    });
  }

  // A5: ogni cambio degli slider e del colore si salva, dopo 400 ms di
  // quiete (trascinando uno slider non si scrive a ogni scatto).
  [
    "lineWidthSlider",
    "watercolorWidthSlider",
    "tipInitialRotationSlider",
    "stampSpacingSlider",
    "watercolorFlowSlider",
    "toneSlider",
    "positionJitterSlider",
    "rotationJitterSlider",
    "bleedSlider",
    "layersSlider",
    "strokeColorPicker"
  ].forEach((id) => {
    document.getElementById(id)?.addEventListener("input", _fhSalvaPresto);
  });

  // ==================== PATH CREATED — PENNA NORMALE ====================
  // Quando un path della PencilBrush viene finalizzato, applichiamo:
  //  • marker __isFreehand (come prima)
  //  • timestamp __addedAt
  //  • opacità modulata dalla pressione MEDIA del tratto (Wacom)
  //    L'opacità viene presa dal fattore corrente al momento del rilascio
  //    — è l'unica cosa Wacom-modulabile per i path Fabric, perché la
  //    width è già fissata nell'oggetto Path al momento della creazione.
  canvas.on("path:created", (opt) => {
    if (!opt.path || window.isAltPanning) return;
    if (isWatercolorMode) return; // watercolor usa onMouseUp

    opt.path.__isFreehand = true;
    opt.path.__addedAt = Date.now();

    // Perimetro di contenimento: applica il clipPath al tratto appena creato
    // (penna/gomma). L'acquerello e' coperto da freehandTools via object:added.
    if (typeof window.applyFreehandClipToObject === "function") {
      window.applyFreehandClipToObject(opt.path);
    }

    // Applica opacità modulata da pressione (Wacom) — solo se penna era attiva
    if (typeof window.wacomGetOpacityFactor === "function" && window.wacomIsConnected) {
      const opFactor = window.wacomGetOpacityFactor();
      if (opFactor !== 1.0) {
        opt.path.set("opacity", Math.max(0.05, Math.min(1, opFactor)));
      }
    }

    // Il tratto al suo livello PRIMA della fotografia (Fetta 4A-1 del
    // cantiere del timbro, trappola 167): altrimenti nella storia resta in
    // cima, sopra le tessere.
    reorderCanvasLayers();

    if (typeof pushState === "function") pushState(); // solo main history
  });

  ensurePaperTexture()
    .then(() => {
      keepPaperTextureBehindEverything();
    })
    .catch((err) => console.warn("[PaperTexture]", err));

  _attachReorderHook();
  initFreehandManager();
}

// ====================== SELETTORE MIXING ACQUERELLO ======================
// "multiply" produce nero quasi puro quando due colori diversi si sovrappongono
// (es. rosso × blu = 0,0,0) per limite matematico intrinseco del blend mode.
// "overlay" preserva entrambi i colori: su zone scure si comporta come multiply,
// su zone chiare come screen → risultato visibile e naturale in entrambi i casi.
let currentWatercolorComposite = "overlay"; // default (era "multiply")

// ====================== SELETTORE PUNTA PENNELLO ======================
let currentBrushTip = "watercolor-stamp"; // default

// ====================== PERSISTENZA GLOBALE + PER-PROGETTO ======================
let freehandPersistentSettings = {
  general: {
    currentLineWidth: 4,
    currentWatercolorWidth: 24,
    currentStrokeColor: "#1a1a1a",
    currentStampSpacing: 0.48,
    currentWatercolorFlow: 0.82,
    jitterToneControl: 0.48,
    currentPositionJitter: 11,
    currentRotationJitter: 9.5,
    currentBleed: 3.2,
    currentWatercolorLayers: 22,
    lastBrushTip: "watercolor-stamp",
    // La punta della penna (Fetta 4): "" = tonda.
    penTip: "",
    penTipSpacing: 0.25,
    penTipRotationDeg: 0,
    penTipFollow: false
  },
  perTipInitialRotation: {} // es. { "watercolor-stamp": 0, "dry-brush": 15, ... }
};

// ── Cantiere «Le Punte», Fetta 1 (A5, trappola 224) ─────────────────────
// Le impostazioni della penna e dell'acquerello stanno in due posti: le
// GLOBALI nel localStorage (l'ultima scelta fatta su questo computer) e
// quelle del PROGETTO dentro il file .msp. Aprendo un progetto,
// renderer.js mette le sue in freehandPersistentSettings e poi chiama
// loadFreehandSettings(): fino alla 09.2026 questa rileggeva il
// localStorage SOPRA, e il progetto non vinceva mai. Ora il localStorage
// si legge una volta sola, all'avvio, e solo se nessun progetto ha già
// messo le sue impostazioni.
const _FH_GENERALI_DI_PARTENZA = Object.assign({}, freehandPersistentSettings.general);
const _fhOggettoDiPartenza = freehandPersistentSettings;
let _fhGlobaliLetti = false;
let _fhSalvaTimer = 0;

// Completa le impostazioni che mancano (progetto vecchio, dati rovinati)
// coi valori di partenza, senza cambiare quelle che ci sono.
function _fhCompletaImpostazioni(s) {
  if (!s || typeof s !== "object") return;
  const g = s.general && typeof s.general === "object" ? s.general : {};
  for (const k of Object.keys(_FH_GENERALI_DI_PARTENZA)) {
    const base = _FH_GENERALI_DI_PARTENZA[k];
    if (typeof base === "number") {
      const v = Number(g[k]);
      g[k] = g[k] != null && Number.isFinite(v) ? v : base;
    } else if (g[k] == null || g[k] === "") {
      g[k] = base;
    }
  }
  s.general = g;
  if (!s.perTipInitialRotation || typeof s.perTipInitialRotation !== "object") s.perTipInitialRotation = {};
}

function saveFreehandSettings() {
  clearTimeout(_fhSalvaTimer);
  _fhSalvaTimer = 0;
  _fhCompletaImpostazioni(freehandPersistentSettings);

  freehandPersistentSettings.general = {
    currentLineWidth,
    currentWatercolorWidth,
    currentStrokeColor,
    currentStampSpacing,
    currentWatercolorFlow,
    jitterToneControl,
    currentPositionJitter,
    currentRotationJitter,
    currentBleed,
    currentWatercolorLayers,
    lastBrushTip: currentBrushTip,
    penTip: currentPenTip,
    penTipSpacing: currentPenTipSpacing,
    penTipRotationDeg: currentPenTipRotationDeg,
    penTipFollow: currentPenTipFollow
  };

  // Le globali, per il prossimo avvio.
  try {
    localStorage.setItem("mosaica_freehand_settings", JSON.stringify(freehandPersistentSettings));
  } catch (e) {
    console.warn("[freehand] impostazioni non salvate nel localStorage:", e);
  }

  // Quelle del progetto le scrivono il salvataggio e il salvataggio
  // automatico, che leggono freehandPersistentSettings. Qui si segna solo
  // che il progetto è cambiato. (Fino alla 09.2026 qui c'era pushState():
  // la fotografia dell'annulla non contiene le impostazioni, quindi ogni
  // cambio di punta lasciava un Ctrl+Z che non annullava niente.)
  if (window.autoSave && typeof window.autoSave.markDirty === "function") window.autoSave.markDirty();
}

function _fhSalvaPresto() {
  clearTimeout(_fhSalvaTimer);
  _fhSalvaTimer = setTimeout(saveFreehandSettings, 400);
}

// Mette negli slider i valori veri (fino alla 09.2026 metà degli slider,
// al riavvio, mostrava il valore scritto nell'HTML).
function _fhAllineaSlider() {
  const metti = (idSlider, valore, idTesto, testo) => {
    const sl = document.getElementById(idSlider);
    if (sl) sl.value = valore;
    const tx = idTesto ? document.getElementById(idTesto) : null;
    if (tx) tx.textContent = testo;
  };
  metti("lineWidthSlider", currentLineWidth, "lineWidthValue", String(currentLineWidth));
  metti("watercolorWidthSlider", currentWatercolorWidth, "watercolorWidthValue", currentWatercolorWidth.toFixed(1));
  metti("watercolorFlowSlider", currentWatercolorFlow * 100, "watercolorFlowValue", Math.round(currentWatercolorFlow * 100) + "%");
  metti("toneSlider", jitterToneControl * 100, "toneValue", Math.round(jitterToneControl * 100) + "%");
  metti("tipInitialRotationSlider", currentTipInitialRotationDeg, "tipInitialRotationValue", currentTipInitialRotationDeg.toFixed(1) + "°");
  metti("stampSpacingSlider", currentStampSpacing * 100, "stampSpacingValue", currentStampSpacing.toFixed(2) + "×");
  metti("positionJitterSlider", currentPositionJitter, "positionJitterValue", String(currentPositionJitter));
  metti("rotationJitterSlider", currentRotationJitter, "rotationJitterValue", currentRotationJitter.toFixed(1) + "°");
  metti("bleedSlider", currentBleed, "bleedValue", currentBleed.toFixed(1));
  metti("layersSlider", currentWatercolorLayers, "layersValue", String(currentWatercolorLayers));
  const picker = document.getElementById("strokeColorPicker");
  if (picker && /^#[0-9a-f]{6}$/i.test(currentStrokeColor)) picker.value = currentStrokeColor;
  const nome = document.getElementById("currentBrushTipName");
  if (nome) nome.textContent = String(currentBrushTip).replace(/-/g, " ");
  _fdPenTipAggiornaUI();
}

function loadFreehandSettings() {
  if (!freehandPersistentSettings || typeof freehandPersistentSettings !== "object") {
    freehandPersistentSettings = { general: {}, perTipInitialRotation: {} };
  }

  // Le globali: una volta sola, all'avvio, e solo se nessun progetto ha
  // già messo le sue (trappola 224).
  if (!_fhGlobaliLetti) {
    _fhGlobaliLetti = true;
    if (freehandPersistentSettings === _fhOggettoDiPartenza) {
      try {
        const saved = localStorage.getItem("mosaica_freehand_settings");
        if (saved) {
          const data = JSON.parse(saved);
          if (data && typeof data === "object") Object.assign(freehandPersistentSettings, data);
        }
      } catch (e) {
        console.warn("[freehand] impostazioni globali illeggibili, uso quelle di partenza:", e);
      }
    }
  }

  _fhCompletaImpostazioni(freehandPersistentSettings);
  const g = freehandPersistentSettings.general;

  currentLineWidth = g.currentLineWidth;
  currentWatercolorWidth = g.currentWatercolorWidth;
  currentStrokeColor = String(g.currentStrokeColor);
  currentStampSpacing = g.currentStampSpacing;
  currentWatercolorFlow = g.currentWatercolorFlow;
  jitterToneControl = g.jitterToneControl;
  currentPositionJitter = g.currentPositionJitter;
  currentRotationJitter = g.currentRotationJitter;
  currentBleed = g.currentBleed;
  currentWatercolorLayers = Math.round(g.currentWatercolorLayers);
  currentBrushTip = String(g.lastBrushTip);

  // La punta della penna (Fetta 4). Il progetto vince sulle globali come il
  // resto; un progetto vecchio non ne ha e torna alla penna tonda.
  currentPenTip = g.penTip ? String(g.penTip) : "";
  const penSp = Number(g.penTipSpacing);
  currentPenTipSpacing = Number.isFinite(penSp) && penSp > 0 ? clamp(penSp, _FD_PEN_DISTANZA_MIN, _FD_PEN_DISTANZA_MAX) : 0.25;
  const penRot = Number(g.penTipRotationDeg);
  currentPenTipRotationDeg = Number.isFinite(penRot) ? clamp(penRot, -180, 180) : 0;
  currentPenTipFollow = g.penTipFollow === true;
  // La punta si prepara subito: al primo tratto è pronta, e se manca
  // l'avviso arriva adesso (una volta per sessione, penTips.js).
  if (currentPenTip && window.penTips) window.penTips.chiedi(currentPenTip);

  // La «Rotaz. iniz.» è della punta: si rimette quella della punta scelta.
  const rot = Number(freehandPersistentSettings.perTipInitialRotation[currentBrushTip]);
  currentTipInitialRotationDeg = Number.isFinite(rot) ? rot : 0;

  _fhAllineaSlider();

  // La punta dell'acquerello si prepara subito (A2). Se manca, qui non si
  // dice niente: l'avviso arriva quando si accende l'acquerello.
  if (typeof window.loadWatercolorStamp === "function") {
    window.loadWatercolorStamp(currentBrushTip).catch(() => {});
  }
  // Se si sta già disegnando, il pennello prende i valori nuovi.
  if (typeof canvas !== "undefined" && canvas && canvas.isDrawingMode && typeof applyBrushSettings === "function") {
    applyBrushSettings();
  }
}

// ====================== MODALE PUNTA PENNELLO ======================
let brushListCache = [];

async function showBrushTipModal() {
  const modal = document.getElementById("brushTipModal");
  const container = document.getElementById("brushTipList");
  if (!modal || !container) return;
  _fdPenModaleGiro++; // ferma le miniature della penna, se arrivavano ancora
  _fdModalePunteTitolo(false);

  _fhCompletaImpostazioni(freehandPersistentSettings);
  container.innerHTML = `<div style="padding:40px;text-align:center;color:#777;">${_fdT("brushTip.modal.loading", null, "Caricamento punte...")}</div>`;

  try {
    const brushes = await window.brushAPI.listBrushes();
    brushListCache = brushes;

    container.innerHTML = "";

    brushes.forEach((brush) => {
      const item = document.createElement("div");
      item.style.cssText = `display:flex;flex-direction:column;align-items:center;gap:8px;background:#2b2b2b;padding:12px;border-radius:10px;cursor:pointer;border:2px solid ${currentBrushTip === brush.filename ? "#00c8ff" : "transparent"};`;

      // preview
      const preview = document.createElement("img");
      preview.src = brush.dataURL;
      preview.style.cssText =
        "width:90px;height:90px;object-fit:contain;background:#fff;border-radius:8px;box-shadow:0 4px 12px rgba(0,0,0,0.3);";
      preview.alt = brush.filename;

      // nome
      const name = document.createElement("div");
      name.textContent = brush.filename.replace(/-/g, " ");
      name.style.fontSize = "13px";
      name.style.fontWeight = "600";

      // rotazione iniziale per questa punta
      const rotContainer = document.createElement("div");
      rotContainer.style.cssText = "display:flex;align-items:center;gap:6px;width:100%;margin-top:6px;";
      rotContainer.innerHTML = `
        <span style="font-size:12px;white-space:nowrap;color:#aaa;">${_fdT("brushTip.modal.initialRotation", null, "Rotaz. iniziale")}</span>
        <input type="number" value="${freehandPersistentSettings.perTipInitialRotation[brush.filename] ?? 0}" 
               step="0.1" min="-180" max="180" 
               style="flex:1;background:#1b1b1b;color:#fff;border:1px solid #555;border-radius:6px;padding:4px 8px;text-align:center;font-family:monospace;">
        <span style="font-size:12px;color:#aaa;">°</span>
      `;

      const rotInput = rotContainer.querySelector("input");

      // ==================== FIX PRINCIPALE ====================
      rotInput.addEventListener("click", (e) => {
        e.stopImmediatePropagation(); // blocca il click sul div padre
      });

      rotInput.addEventListener("input", () => {
        const val = parseFloat(rotInput.value) || 0;
        freehandPersistentSettings.perTipInitialRotation[brush.filename] = val;

        // se è la punta attualmente selezionata → aggiorna anche lo slider globale
        if (currentBrushTip === brush.filename) {
          currentTipInitialRotationDeg = val;
          const globalSlider = document.getElementById("tipInitialRotationSlider");
          const globalValue = document.getElementById("tipInitialRotationValue");
          if (globalSlider) globalSlider.value = val;
          if (globalValue) globalValue.textContent = val.toFixed(1) + "°";
        }
        saveFreehandSettings();
      });

      item.append(preview, name, rotContainer);

      // Click sul div → seleziona solo se NON è sull'input
      item.addEventListener("click", async (e) => {
        // evita di selezionare se l'utente sta scrivendo nella rotazione
        if (e.target.tagName === "INPUT") return;

        currentBrushTip = brush.filename;
        currentTipInitialRotationDeg = freehandPersistentSettings.perTipInitialRotation[brush.filename] ?? 0;

        // aggiorna slider globale
        const globalSlider = document.getElementById("tipInitialRotationSlider");
        const globalValue = document.getElementById("tipInitialRotationValue");
        if (globalSlider) globalSlider.value = currentTipInitialRotationDeg;
        if (globalValue) globalValue.textContent = currentTipInitialRotationDeg.toFixed(1) + "°";

        document.getElementById("currentBrushTipName").textContent = brush.filename.replace(/-/g, " ");

        // A2: la punta scelta si carica SEMPRE, anche con l'acquerello
        // spento (prima solo se era acceso: poi si disegnava con la vecchia).
        await _fdAccertaPuntaAcquerello();
        if (isWatercolorMode) applyBrushSettings();

        saveFreehandSettings();
        modal.style.display = "none";
        flashToast(_fdT("toast.watercolor.tipChanged", { name: brush.filename.replace(/-/g, " ") }, `🖌️ Punta cambiata: ${brush.filename.replace(/-/g, " ")}`));
      });

      container.appendChild(item);
    });
  } catch (e) {
    container.innerHTML = `<div style="padding:40px;text-align:center;color:#f66;">${_fdT("brushTip.modal.loadError", null, "Errore caricamento punte")}</div>`;
  }

  modal.style.display = "flex";

  // ==================== FIX PULSANTI CHIUSURA ====================
  // (garantiamo che funzionino ogni volta che il modale viene aperto)
  const closeBtn = document.getElementById("brushTipModalCloseBtn");
  const cancelBtn = document.getElementById("brushTipModalCancelBtn");

  if (closeBtn) {
    closeBtn.onclick = () => {
      modal.style.display = "none";
    };
  }
  if (cancelBtn) {
    cancelBtn.onclick = () => {
      modal.style.display = "none";
    };
  }
}

// ====================== INIZIALIZZAZIONE (sostituisci la vecchia initBrushTipSelector) ======================
function initBrushTipSelector() {
  const btn = document.getElementById("brushTipModalBtn");
  if (!btn) return;

  btn.addEventListener("click", showBrushTipModal);

  // aggiornamento nome iniziale
  document.getElementById("currentBrushTipName").textContent = currentBrushTip.replace(/-/g, " ");
}

function initWatercolorCompositeSelector() {
  const select = document.getElementById("watercolorCompositeSelect");
  if (!select) return;

  // Carica valore salvato (se esiste).
  // MIGRAZIONE: se l'utente non aveva mai cambiato il mixing (era "multiply" di default),
  // lo azzeriamo così prende il nuovo default "overlay".
  // Se invece l'utente aveva esplicitamente scelto "multiply" non possiamo distinguerlo,
  // ma il comportamento è comunque rispettato se ha salvato la preferenza.
  const saved = localStorage.getItem("watercolorComposite");
  if (saved && saved !== "multiply") {
    // Preferenza esplicita non-multiply → la rispettiamo
    currentWatercolorComposite = saved;
    select.value = currentWatercolorComposite;
  } else if (saved === "multiply") {
    // Era il vecchio default oppure scelta esplicita: lasciamo multiply
    currentWatercolorComposite = "multiply";
    select.value = "multiply";
  } else {
    // Nessuna preferenza salvata → usa il nuovo default "overlay"
    select.value = currentWatercolorComposite; // "overlay"
  }

  select.addEventListener("change", () => {
    currentWatercolorComposite = select.value;
    localStorage.setItem("watercolorComposite", currentWatercolorComposite);
    flashToast(_fdT("toast.watercolor.mixingChanged", { mode: select.options[select.selectedIndex].text }, `🎨 Mixing cambiato in: ${select.options[select.selectedIndex].text}`));
  });

  console.log("[Watercolor] Selettore mixing inizializzato, composite attivo:", currentWatercolorComposite);
}

// ====================== AVVIO INIZIALIZZATORI ACQUERELLO ======================
// Questi due init dipendono dal DOM dell'inspector. Il file è caricato
// in fondo al body in index.html, quindi il DOM è già pronto. Per
// robustezza tienilo idempotente con un piccolo delay di sicurezza.
// ════════════════════════════════════════════════════════════════
//  LA PUNTA DELLA PENNA — l'interfaccia (cantiere «Le Punte», Fetta 4)
//  Nell'inspector «Penna · Gomma»: il pulsante Punta (apre lo STESSO
//  modale dell'acquerello, col titolo della penna), e — solo con una
//  punta PNG — Distanza, Rotaz. iniz. e «segue il tratto». Le punte
//  arrivano da textures/penna/ una per volta (window.penTipsAPI, A8).
//  La gomma resta tonda. Nessuna scorciatoia di tastiera.
// ════════════════════════════════════════════════════════════════
function _fdPenTipNomeVisibile(nome) {
  return String(nome).replace(/-/g, " ");
}

// Mette l'inspector della penna d'accordo coi valori veri.
function _fdPenTipAggiornaUI() {
  const conPunta = !!currentPenTip;
  const tonda = document.getElementById("penTipRoundName");
  const nome = document.getElementById("currentPenTipName");
  if (tonda) tonda.style.display = conPunta ? "none" : "";
  if (nome) {
    nome.style.display = conPunta ? "" : "none";
    nome.textContent = conPunta ? _fdPenTipNomeVisibile(currentPenTip) : "";
  }
  for (const id of ["penTipSpacingRow", "penTipRotationRow", "penTipFollowRow"]) {
    const riga = document.getElementById(id);
    if (riga) riga.style.display = conPunta ? "" : "none";
  }
  const perc = Math.round(currentPenTipSpacing * 100);
  const sp = document.getElementById("penTipSpacingSlider");
  if (sp) sp.value = perc;
  const spv = document.getElementById("penTipSpacingValue");
  if (spv) spv.textContent = perc + "%";
  const ro = document.getElementById("penTipRotationSlider");
  if (ro) ro.value = currentPenTipRotationDeg;
  const rov = document.getElementById("penTipRotationValue");
  if (rov) rov.textContent = Math.round(currentPenTipRotationDeg) + "°";
  const chk = document.getElementById("penTipFollowChk");
  if (chk) chk.checked = currentPenTipFollow === true;
}

// Il modale delle punte è uno solo: questo sceglie il titolo.
function _fdModalePunteTitolo(perPenna) {
  const acq = document.getElementById("brushTipModalTitle");
  const pen = document.getElementById("penTipModalTitle");
  if (acq) acq.style.display = perPenna ? "none" : "";
  if (pen) pen.style.display = perPenna ? "" : "none";
}

function _fdChiudiModalePunte() {
  const modal = document.getElementById("brushTipModal");
  if (modal) modal.style.display = "none";
  _fdPenModaleGiro++;
}

// Sceglie la punta della penna ("" = tonda), la salva e lo dice.
function _fdScegliPuntaPenna(nome) {
  nome = nome ? String(nome) : "";
  // Una punta che era «mancante» e ora c'è (messa nella cartella dopo):
  // si dimentica, così penTips la rilegge.
  if (nome && window.penTips && typeof window.penTips.stato === "function" && window.penTips.stato(nome) === "mancante") {
    window.penTips.dimentica(nome);
  }
  window.mwpPenTip.imposta({ tip: nome });
  if (nome && window.penTips) window.penTips.chiedi(nome);
  saveFreehandSettings();
  _fdChiudiModalePunte();
  const visibile = nome ? _fdPenTipNomeVisibile(nome) : _fdT("inspector.penna.tipRound", null, "Tonda (vettoriale)");
  if (typeof flashToast === "function") flashToast(_fdT("toast.pen.tipChanged", { name: visibile }, `✏️ Punta della penna: ${visibile}`));
}

async function showPenTipModal() {
  const modal = document.getElementById("brushTipModal");
  const container = document.getElementById("brushTipList");
  if (!modal || !container) return;
  const giro = ++_fdPenModaleGiro;
  _fdModalePunteTitolo(true);
  container.innerHTML = `<div style="padding:40px;text-align:center;color:#777;">${_fdT("brushTip.modal.loading", null, "Caricamento punte...")}</div>`;
  modal.style.display = "flex";

  const closeBtn = document.getElementById("brushTipModalCloseBtn");
  const cancelBtn = document.getElementById("brushTipModalCancelBtn");
  if (closeBtn) closeBtn.onclick = _fdChiudiModalePunte;
  if (cancelBtn) cancelBtn.onclick = _fdChiudiModalePunte;

  const api = window.penTipsAPI;
  let nomi = [];
  try {
    if (api && typeof api.list === "function") nomi = (await api.list()) || [];
  } catch (e) {
    console.warn("[PuntePenna] elenco non disponibile:", e);
    nomi = [];
  }
  if (giro !== _fdPenModaleGiro) return; // riaperto o chiuso nel frattempo

  container.innerHTML = "";
  const scheda = (valore, etichetta, anteprima) => {
    const item = document.createElement("div");
    const scelta = (currentPenTip || "") === valore;
    item.style.cssText = `display:flex;flex-direction:column;align-items:center;gap:8px;background:#2b2b2b;padding:12px;border-radius:10px;cursor:pointer;border:2px solid ${scelta ? "#00c8ff" : "transparent"};`;
    const cornice = document.createElement("div");
    cornice.style.cssText =
      "width:90px;height:90px;display:flex;align-items:center;justify-content:center;background:#fff;border-radius:8px;box-shadow:0 4px 12px rgba(0,0,0,0.3);overflow:hidden;";
    cornice.appendChild(anteprima);
    const nome = document.createElement("div");
    nome.textContent = etichetta;
    nome.style.cssText = "font-size:13px;font-weight:600;text-align:center;";
    item.append(cornice, nome);
    item.addEventListener("click", () => _fdScegliPuntaPenna(valore));
    container.appendChild(item);
    return item;
  };

  // In testa: la penna tonda di sempre.
  const cerchio = document.createElement("div");
  cerchio.style.cssText = "width:44px;height:44px;border-radius:50%;background:#1a1a1a;";
  const tonda = scheda("", _fdT("inspector.penna.tipRound", null, "Tonda (vettoriale)"), cerchio);
  const nota = document.createElement("div");
  nota.textContent = _fdT("penTip.modal.round.hint", null, "la penna di sempre");
  nota.style.cssText = "font-size:11px;color:#999;";
  tonda.appendChild(nota);

  // Le PNG della cartella: le schede subito, le miniature una per volta.
  const miniature = [];
  for (const n of nomi) {
    const img = document.createElement("img");
    img.alt = _fdPenTipNomeVisibile(n);
    img.style.cssText = "max-width:84px;max-height:84px;object-fit:contain;";
    scheda(n, _fdPenTipNomeVisibile(n), img);
    miniature.push([n, img]);
  }

  // In fondo: dove si mettono le proprie punte.
  const piede = document.createElement("div");
  piede.style.cssText = "grid-column:1/-1;display:flex;flex-direction:column;gap:8px;padding:10px 4px 2px;color:#aaa;font-size:12px;line-height:1.5;";
  if (!nomi.length) {
    const vuota = document.createElement("div");
    vuota.textContent = _fdT("penTip.modal.empty", null, "Nella cartella delle punte della penna non c'è ancora nessuna PNG.");
    vuota.style.color = "#ddd";
    piede.appendChild(vuota);
  }
  const spiega = document.createElement("div");
  spiega.textContent = _fdT(
    "penTip.modal.folderHint",
    null,
    "Metti qui le tue punte: PNG su fondo trasparente (conta solo la trasparenza, il colore lo dà la penna). Poi riapri questa finestra."
  );
  piede.appendChild(spiega);
  if (api && typeof api.openFolder === "function") {
    const apri = document.createElement("button");
    apri.id = "penTipOpenFolderBtn";
    apri.textContent = _fdT("penTip.modal.openFolder", null, "📁 Apri la cartella delle punte");
    apri.style.cssText = "align-self:flex-start;background:#3a3a3a;color:#eee;border:1px solid #555;border-radius:6px;padding:6px 12px;font-size:12px;cursor:pointer;";
    apri.addEventListener("click", async (e) => {
      e.stopPropagation();
      let ok = false;
      try {
        ok = await api.openFolder();
      } catch (_) {
        ok = false;
      }
      if (!ok && typeof flashToast === "function") flashToast(_fdT("toast.pen.folderError", null, "❌ Impossibile aprire la cartella delle punte"));
    });
    piede.appendChild(apri);
  }
  container.appendChild(piede);

  for (const [n, img] of miniature) {
    if (giro !== _fdPenModaleGiro) return;
    let url = null;
    try {
      url = api && typeof api.readTip === "function" ? await api.readTip(n) : null;
    } catch (_) {
      url = null;
    }
    if (giro !== _fdPenModaleGiro) return;
    if (url) img.src = url;
    else img.style.opacity = "0.3";
  }
}

// Il pulsante e gli slider della punta della penna. Una volta sola.
function initPenTipSelector() {
  if (window.__mwpPenTipUI) return;
  const btn = document.getElementById("penTipModalBtn");
  if (!btn) return;
  window.__mwpPenTipUI = true;
  btn.addEventListener("click", showPenTipModal);

  const sp = document.getElementById("penTipSpacingSlider");
  if (sp) {
    sp.addEventListener("input", () => {
      window.mwpPenTip.imposta({ spacing: parseFloat(sp.value) / 100 });
      _fhSalvaPresto();
    });
  }
  const ro = document.getElementById("penTipRotationSlider");
  if (ro) {
    ro.addEventListener("input", () => {
      window.mwpPenTip.imposta({ rotationDeg: parseFloat(ro.value) });
      _fhSalvaPresto();
    });
  }
  const chk = document.getElementById("penTipFollowChk");
  if (chk) {
    chk.addEventListener("change", () => {
      window.mwpPenTip.imposta({ follow: chk.checked });
      _fhSalvaPresto();
    });
  }
  _fdPenTipAggiornaUI();
}

function _bootWatercolorInspectorInits() {
  if (typeof initWatercolorCompositeSelector === "function") {
    initWatercolorCompositeSelector();
  }
  if (typeof initBrushTipSelector === "function") {
    initBrushTipSelector();
  }
  if (typeof initPenTipSelector === "function") {
    initPenTipSelector();
  }
}
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", _bootWatercolorInspectorInits, { once: true });
} else {
  _bootWatercolorInspectorInits();
}

// ════════════════════════════════════════════════════════════════
//  LA GUARDIA DEL FOGLIO — cantiere «Le Punte», Fetta 1-bis (26/09/2026)
//  Decisione di Mirko: l'orientamento del foglio si sceglie all'inizio,
//  col soggetto del mosaico, e non si cambia a lavoro iniziato (girarlo
//  deformava gli acquerelli e spostava le tessere: A4). Da quando il
//  lavoro è cominciato, «Canvas Verticale» e «Canvas Orizzontale» non
//  girano il foglio: mostrano un avviso e lasciano tutto com'è.
//  Lavoro cominciato = sul foglio c'è almeno un tratto (penna, acquerello,
//  gomma o timbro) oppure almeno DUE tessere: il quadratino con cui nasce
//  un progetto nuovo non conta. Si guarda al momento del click, quindi
//  vale anche per un progetto riaperto e dopo un Ctrl+Z.
//  renderer.js non si tocca: rotateCanvasContent (che chiamano solo i due
//  pulsanti) si avvolge da qui, perché è una funzione di primo livello e
//  quindi una proprietà di window (Bottega §3.1).
// ════════════════════════════════════════════════════════════════
function _fdLavoroIniziato() {
  if (typeof canvas === "undefined" || !canvas || typeof canvas.getObjects !== "function") return false;
  let tessere = 0;
  const oggetti = canvas.getObjects();
  for (let i = 0; i < oggetti.length; i++) {
    const o = oggetti[i];
    // sfondo, carta e oggetti di servizio non contano (come nel conteggio
    // di renderer.js e di autoSave.js)
    if (!o || o.__isBackground || o.excludeFromExport) continue;
    if (o === paperTextureObject) continue;
    const eTratto =
      (typeof isWatercolorOrFreehand === "function" && isWatercolorOrFreehand(o)) || isCloneStampObject(o);
    if (eTratto) return true;
    // un gruppo di tessere conta per quante tessere ha dentro
    if (o.type === "group" && typeof o.getObjects === "function") tessere += Math.max(1, o.getObjects().length);
    else tessere++;
    if (tessere >= 2) return true;
  }
  return false;
}

(function _fdGuardiaFoglio() {
  const originale = window.rotateCanvasContent;
  if (typeof originale !== "function" || originale.__mwpGuardia) return;
  const guscio = function (degrees) {
    if (_fdLavoroIniziato()) {
      flashToast(
        _fdT(
          "toast.canvas.sheetLocked",
          null,
          "🔒 Il foglio non si gira a lavoro iniziato: l'orientamento si sceglie all'inizio, col soggetto del mosaico"
        )
      );
      return;
    }
    return originale.apply(this, arguments);
  };
  guscio.__mwpGuardia = true;
  guscio.__mwpOriginale = originale;
  window.rotateCanvasContent = guscio;
})();

// Esposizioni globali
window.lockAllFreehandPaths = lockAllFreehandPaths;
window.restoreFreehandLocks = restoreFreehandLocks;
window.initFreehandDrawing = initFreehandDrawing;
window.currentTipInitialRotationDeg = () => currentTipInitialRotationDeg;
window.currentStampSpacing = () => currentStampSpacing;
window.ensurePaperTexture = ensurePaperTexture;
window.keepPaperTextureBehindEverything = keepPaperTextureBehindEverything;
window.hidePaperTexture = hidePaperTexture;
window.restorePaperTexture = restorePaperTexture;
// FASE 3 — controlli carta
window.setPaperTextureEnabled = setPaperTextureEnabled;
window.setCustomPaperTexture = setCustomPaperTexture;
window.resetPaperTextureToDefault = resetPaperTextureToDefault;
window.getPaperTextureState = getPaperTextureState;
window.applyPaperTextureState = applyPaperTextureState;
window.loadFreehandSettings = loadFreehandSettings;
window.saveFreehandSettings = saveFreehandSettings;
window.reorderCanvasLayers = reorderCanvasLayers;
window.cacheCanvasPngDataURL = cacheCanvasPngDataURL;
window.isCloneStampObject = isCloneStampObject;
window.mwpLavoroIniziato = _fdLavoroIniziato;

// La punta della penna (Fette 3 e 4): leggi() e imposta({ tip, spacing,
// rotationDeg, follow }). tip "" o null = penna tonda. La usa
// l'interfaccia dell'inspector (Fetta 4); non salva da sé.
window.mwpPenTip = {
  leggi() {
    return {
      tip: currentPenTip,
      spacing: currentPenTipSpacing,
      rotationDeg: currentPenTipRotationDeg,
      follow: currentPenTipFollow
    };
  },
  imposta(o) {
    o = o || {};
    if ("tip" in o) currentPenTip = o.tip ? String(o.tip) : "";
    if (Number.isFinite(Number(o.spacing)) && Number(o.spacing) > 0) {
      currentPenTipSpacing = clamp(Number(o.spacing), _FD_PEN_DISTANZA_MIN, _FD_PEN_DISTANZA_MAX);
    }
    if (Number.isFinite(Number(o.rotationDeg))) currentPenTipRotationDeg = clamp(Number(o.rotationDeg), -180, 180);
    if ("follow" in o) currentPenTipFollow = o.follow === true;
    if (canvas && canvas.isDrawingMode && !isWatercolorMode && !isEraserMode) applyBrushSettings();
    _fdPenTipAggiornaUI();
    return this.leggi();
  }
};

// ════════════════════════════════════════════════════════════════
//  AVVIO DI RISERVA — cantiere «La Bottega», 21 settembre 2026
//  renderer.js accende questo modulo con un timer FISSO, contato da
//  quando renderer.js stesso ha finito di caricarsi. Se in quel momento
//  questo file non e' ancora arrivato (disco lento, antivirus, un file
//  grosso caricato prima di lui), il timer salta e non riprova piu':
//  il pulsante resta morto per tutta la sessione (trappola 206). Qui il
//  modulo si accende da se', SOLO se il timer lo ha mancato.
//  155 ms dopo DOMContentLoaded cade sempre DOPO il timer di renderer.js
//  (che parte prima, a pagina ancora in caricamento) e PRIMA della lente
//  e del timbro (200 ms): l'ordine degli ascoltatori resta quello di
//  sempre — penna, gomma e acquerello per primi, come col timer a 150 ms.
// ════════════════════════════════════════════════════════════════
(function () {
  let tentativi = 0;
  function riserva() {
    if (window.__mwpAvvioDisegno) return;
    if (typeof window.initFreehandDrawing !== "function") return;
    tentativi++;
    console.log("[freehandDrawing] avvio di riserva (il timer di renderer.js l'aveva mancato)");
    let ok = true;
    try {
      ok = window.initFreehandDrawing() !== false;
    } catch (e) {
      console.warn("[freehandDrawing] avvio di riserva fallito:", e);
    }
    if (!ok && !(window.__mwpAvvioDisegno) && tentativi < 10) setTimeout(riserva, 200);
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => setTimeout(riserva, 155));
  } else {
    setTimeout(riserva, 155);
  }
})();