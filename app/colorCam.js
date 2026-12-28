// colorCam.js — il colore dalla WEBCAM, per la miscela (cantiere «Caccia ai bug», Fetta 5, 26 dicembre 2026).
//
// Detto con le mani: si inquadra una tessera (o un sasso, un vetro, una stoffa), un cerchietto dice DOVE si legge, e
// Mosaica prende il colore medio di quel cerchietto. Va bene qualsiasi webcam che Windows conosce: quella del portatile,
// una USB, o il telefono collegato come fotocamera.
//
// Una webcam NON è uno strumento di misura: regola da sola luce e bianco. Perciò:
//  • «⬜ Bianco»: si inquadra un foglio bianco e Mosaica impara che luce c'è; da lì in poi ogni colore è letto rispetto a
//    quel bianco (che diventa il bianco del foglio di Mosaica). Prima si prova a bloccare esposizione e bianco della webcam;
//  • si fa la media di più fotogrammi, buttando via i pixel più chiari e più scuri (riflessi, polvere);
//  • si dice quando il colore è fermo, quando c'è troppa luce e quando ce n'è poca.
//
// La webcam si accende solo quando si apre questo pannello e si spegne appena si chiude (o si chiude il popup, o si riduce
// Mosaica a icona). Niente audio, niente file, niente rete: le immagini non escono da questa pagina. Il permesso lo dà
// security.js, solo per l'immagine e solo a Mosaica.
(function () {
  "use strict";
  if (window.colorCam) return;

  const KEY = "mosaica_colorCam_device";
  const TICK_MS = 80; // una lettura ogni 80 ms
  const FRAMES = 16; // media sugli ultimi 16 fotogrammi (poco più di un secondo)
  const ENOUGH = 8; // da qui in poi il colore è «fermo», se non balla
  const JUMP = 9; // cambio (su 255) che vuol dire «hai mosso»: si ricomincia la media
  const PATCH = 28; // il cerchietto si legge su 28 × 28 punti
  const R_MIN = 6, R_MAX = 60; // raggio del cerchietto, px dello schermo

  const $ = (id) => document.getElementById(id);
  const T = (k, p, fb) => {
    try {
      if (window.i18n && typeof window.i18n.t === "function") {
        const s = window.i18n.t(k, p);
        if (s && s !== k) return s;
      }
    } catch (_) {}
    return p ? String(fb).replace(/\{(\w+)\}/g, (m, x) => (x in p ? String(p[x]) : m)) : fb;
  };
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  const C = {
    on: false, turn: 0, stream: null, track: null, timer: 0,
    x: 0.5, y: 0.5, r: 16, // dove si legge (0…1 dentro l'immagine) e quanto è largo il cerchietto
    buf: [], raw: null, hot: 0, stable: false,
    white: null, whiteBusy: false, locked: false,
    msg: null, ctx: null, onTake: null
  };

  // ───────────────────────── accendere e spegnere ─────────────────────────
  function stopStream() {
    clearInterval(C.timer);
    C.timer = 0;
    if (C.track && C.locked) lock(false).catch(() => {}); // si lascia la webcam come la si è trovata
    if (C.stream) C.stream.getTracks().forEach((t) => t.stop());
    C.stream = C.track = null;
    C.locked = false;
    const v = $("cmCamVideo");
    if (v) v.srcObject = null;
    C.buf.length = 0;
    C.raw = null;
    C.stable = false;
    C.white = null; // un'altra webcam (o un'altra volta) è un'altra luce
    C.whiteBusy = false;
  }

  async function devices() {
    try {
      return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
    } catch (_) {
      return [];
    }
  }
  async function fillSelect() {
    const sel = $("cmCamSel"), list = await devices();
    if (!sel) return list;
    const cur = C.track && C.track.getSettings ? C.track.getSettings().deviceId : "";
    sel.textContent = "";
    list.forEach((d, i) => {
      const o = document.createElement("option");
      o.value = d.deviceId;
      o.textContent = d.label || T("colorCam.device", { n: i + 1 }, "Webcam {n}");
      sel.appendChild(o);
    });
    if (cur) sel.value = cur;
    sel.disabled = list.length < 2;
    return list;
  }

  function errorText(e) {
    const n = e && e.name;
    if (n === "NotFoundError" || n === "OverconstrainedError") return T("colorCam.err.none", null, "Nessuna webcam trovata. Collegane una (o il telefono, vedi 📱) e premi ↻.");
    if (n === "NotAllowedError" || n === "SecurityError") return T("colorCam.err.denied", null, "Windows non lascia usare la webcam. Apri Impostazioni → Privacy e sicurezza → Fotocamera e consenti l'accesso alle app desktop, poi premi ↻.");
    if (n === "NotReadableError" || n === "AbortError") return T("colorCam.err.busy", null, "La webcam c'è ma non risponde: forse la sta usando un altro programma. Chiudilo e premi ↻.");
    return T("colorCam.err.other", { msg: (e && e.message) || n || "?" }, "La webcam non parte: {msg}");
  }

  async function start(deviceId) {
    const turn = ++C.turn;
    stopStream();
    say(T("colorCam.starting", null, "Accendo la webcam…"));
    sync();
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      say(errorText({ name: "NotFoundError" }), true);
      return;
    }
    let want = deviceId;
    if (!want) {
      try {
        want = localStorage.getItem(KEY) || "";
      } catch (_) {}
      if (want && !(await devices()).some((d) => d.deviceId === want)) want = "";
      if (turn !== C.turn) return;
    }
    const video = { width: { ideal: 1280 }, height: { ideal: 720 } };
    if (want) video.deviceId = { exact: want };
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: false, video });
    } catch (e) {
      if (turn !== C.turn) return;
      console.warn("[colorCam]", e && e.name, e && e.message);
      await fillSelect();
      if (turn === C.turn) say(errorText(e), true);
      return;
    }
    // chiuso (o cambiata webcam) mentre la si aspettava: non deve restare accesa
    if (turn !== C.turn || !C.on) {
      stream.getTracks().forEach((t) => t.stop());
      return;
    }
    C.stream = stream;
    C.track = stream.getVideoTracks()[0] || null;
    if (C.track) {
      C.track.addEventListener("ended", () => {
        if (turn !== C.turn || !C.on) return;
        stopStream();
        fillSelect();
        say(T("colorCam.err.gone", null, "La webcam si è scollegata. Ricollegala e premi ↻."), true);
        sync();
      });
      try {
        const id = C.track.getSettings().deviceId;
        if (id) localStorage.setItem(KEY, id);
      } catch (_) {}
    }
    const v = $("cmCamVideo");
    v.srcObject = stream;
    try {
      await v.play();
    } catch (_) {}
    if (turn !== C.turn) return;
    say(null);
    await fillSelect(); // adesso i nomi si possono leggere
    if (turn !== C.turn) return;
    placeRing();
    C.timer = setInterval(tick, TICK_MS);
    sync();
  }

  // ───────────────────────── leggere il colore ─────────────────────────
  // Il riquadro dell'immagine dentro il <video> (object-fit: contain: può avere due bande nere).
  function imageRect() {
    const v = $("cmCamVideo");
    if (!v || !v.videoWidth) return null;
    const w = v.clientWidth, h = v.clientHeight, k = Math.min(w / v.videoWidth, h / v.videoHeight);
    const iw = v.videoWidth * k, ih = v.videoHeight * k;
    return { left: (w - iw) / 2, top: (h - ih) / 2, w: iw, h: ih, k };
  }
  function placeRing() {
    const g = $("cmCamRing"), R = imageRect();
    if (!g) return;
    g.hidden = !R || !C.stream;
    if (!R) return;
    g.style.left = R.left + C.x * R.w - C.r + "px";
    g.style.top = R.top + C.y * R.h - C.r + "px";
    g.style.width = g.style.height = C.r * 2 + "px";
  }

  function readFrame() {
    const v = $("cmCamVideo"), R = imageRect();
    if (!v || !R || v.readyState < 2) return null;
    if (!C.ctx) {
      const cv = document.createElement("canvas");
      cv.width = cv.height = PATCH;
      C.ctx = cv.getContext("2d", { willReadFrequently: true });
      C.ctx.imageSmoothingQuality = "high";
    }
    const rr = C.r / R.k, cx = C.x * v.videoWidth, cy = C.y * v.videoHeight;
    C.ctx.clearRect(0, 0, PATCH, PATCH);
    C.ctx.drawImage(v, cx - rr, cy - rr, rr * 2, rr * 2, 0, 0, PATCH, PATCH);
    const d = C.ctx.getImageData(0, 0, PATCH, PATCH).data, lin = window.mixEngine.toLin, px = [];
    let hot = 0;
    const c = (PATCH - 1) / 2;
    for (let y = 0; y < PATCH; y++) {
      for (let x = 0; x < PATCH; x++) {
        const i = (y * PATCH + x) * 4;
        if ((x - c) * (x - c) + (y - c) * (y - c) > c * c || d[i + 3] < 255) continue; // fuori dal cerchio o dall'immagine
        if (Math.max(d[i], d[i + 1], d[i + 2]) >= 252) hot++;
        px.push([d[i] * 0.2126 + d[i + 1] * 0.7152 + d[i + 2] * 0.0722, lin(d[i]), lin(d[i + 1]), lin(d[i + 2])]);
      }
    }
    if (!px.length) return null;
    hot /= px.length;
    // via il 15% più scuro e il 15% più chiaro
    px.sort((a, b) => a[0] - b[0]);
    const cut = Math.floor(px.length * 0.15), keep = px.slice(cut, px.length - cut), s = [0, 0, 0];
    for (const p of keep) for (let k = 0; k < 3; k++) s[k] += p[k + 1];
    return { lin: s.map((q) => q / keep.length), hot };
  }

  function tick() {
    const f = readFrame();
    if (!f) return;
    const E = window.mixEngine.linToRgb, now = E(f.lin);
    if (C.raw) {
      const m = E(C.raw);
      if (Math.max(...now.map((v, k) => Math.abs(v - m[k]))) > JUMP) C.buf.length = 0;
    }
    C.buf.push(f);
    if (C.buf.length > FRAMES) C.buf.shift();
    const n = C.buf.length;
    C.raw = [0, 1, 2].map((k) => C.buf.reduce((a, b) => a + b.lin[k], 0) / n);
    C.hot = C.buf.reduce((a, b) => a + b.hot, 0) / n;
    const m = E(C.raw);
    const spread = Math.max(...C.buf.map((b) => Math.max(...E(b.lin).map((v, k) => Math.abs(v - m[k])))));
    C.stable = n >= ENOUGH && spread <= 5;
    placeRing();
    sync();
  }

  // Il colore letto, già riferito al bianco se il bianco c'è. [r,g,b] 0–255 o null.
  function color() {
    if (!C.raw) return null;
    return window.mixEngine.linToRgb(C.white ? C.raw.map((v, k) => v / C.white[k]) : C.raw);
  }

  // ───────────────────────── il bianco ─────────────────────────
  // Bloccare (o liberare) esposizione e bilanciamento del bianco, se la webcam lo sa fare.
  async function lock(on) {
    const t = C.track;
    if (!t || typeof t.getCapabilities !== "function") return false;
    const cap = t.getCapabilities(), mode = on ? "manual" : "continuous", adv = [];
    for (const k of ["exposureMode", "whiteBalanceMode"]) if (Array.isArray(cap[k]) && cap[k].includes(mode)) adv.push({ [k]: mode });
    if (!adv.length) return false;
    await t.applyConstraints({ advanced: adv });
    return true;
  }
  async function takeWhite() {
    if (!C.stream || C.whiteBusy) return;
    const turn = C.turn, gone = () => turn !== C.turn || !C.on || !C.stream;
    C.whiteBusy = true;
    C.white = null;
    say(T("colorCam.white.busy", null, "Tieni fermo il foglio bianco…"));
    sync();
    try {
      if (C.locked) {
        await lock(false).catch(() => {}); // la luce può essere cambiata: prima si lascia riadattare
        await wait(1200);
        if (gone()) return;
      }
      C.locked = await lock(true).catch(() => false);
      if (gone()) return;
      C.buf.length = 0;
      C.raw = null;
      const t0 = performance.now();
      while (C.buf.length < ENOUGH + 4 && performance.now() - t0 < 4000) {
        await wait(TICK_MS);
        if (gone()) return;
      }
      if (!C.raw) return say(T("colorCam.err.busy", null, "La webcam c'è ma non risponde: forse la sta usando un altro programma. Chiudilo e premi ↻."), true);
      const m = window.mixEngine.linToRgb(C.raw);
      if (C.hot > 0.1) return say(T("colorCam.white.hot", null, "Troppa luce: il bianco è bruciato. Allontana la lampada o inclina il foglio, e riprova."), true);
      if (Math.min(...m) < 70) return say(T("colorCam.white.dark", null, "Troppo buio (o non è un foglio bianco): fai più luce e riprova."), true);
      C.white = C.raw.slice();
      say(C.locked
        ? T("colorCam.white.ok", null, "✓ Bianco preso, webcam bloccata su questa luce. Ora inquadra il colore nello stesso punto.")
        : T("colorCam.white.okAuto", null, "✓ Bianco preso. Questa webcam si regola da sola: non cambiare luce, e rifai il bianco ogni tanto."));
    } finally {
      if (turn === C.turn) {
        C.whiteBusy = false;
        sync();
      }
    }
  }

  // ───────────────────────── a video ─────────────────────────
  function say(text, bad) {
    C.msg = text ? { text, bad: !!bad } : null;
    const el = $("cmCamMsg");
    if (!el) return;
    el.textContent = C.msg ? C.msg.text : T("colorCam.hint", null, "Prima «⬜ Bianco» su un foglio bianco, poi il colore: nello stesso punto e con la stessa luce.");
    el.classList.toggle("bad", !!bad);
  }
  function sync() {
    const rgb = color(), sw = $("cmCamSwatch"), hx = $("cmCamHex"), st = $("cmCamState"), live = !!C.stream;
    const hex = rgb ? "#" + rgb.map((v) => ("0" + v.toString(16)).slice(-2)).join("") : "";
    if (sw) sw.style.background = hex || "transparent";
    if (hx) hx.textContent = hex || "—";
    if (st) {
      let t = "", c = "";
      if (live && rgb) {
        if (C.hot > 0.1) [t, c] = [T("colorCam.state.hot", null, "⚠ troppa luce"), "warn"];
        else if (Math.max(...window.mixEngine.linToRgb(C.raw)) < 14) [t, c] = [T("colorCam.state.dark", null, "⚠ troppo buio"), "warn"];
        else if (!C.stable) [t, c] = [T("colorCam.state.moving", null, "… aspetta"), "dim"];
        else [t, c] = C.white ? [T("colorCam.state.ok", null, "✓ fermo"), "ok"] : [T("colorCam.state.noWhite", null, "✓ fermo, senza bianco"), "dim"];
      }
      if (st.textContent !== t) st.textContent = t;
      st.className = "cm-cam-state " + c;
    }
    const wb = $("cmCamWhite");
    if (wb) {
      wb.disabled = !live || C.whiteBusy;
      wb.classList.toggle("on", !!C.white);
    }
    ["cmCamAdd", "cmCamWheel", "cmCamKeep"].forEach((id) => {
      const b = $(id);
      if (b) b.disabled = !live || !rgb || C.whiteBusy;
    });
  }

  function take(what) {
    const rgb = color();
    if (rgb && !C.whiteBusy && C.onTake) C.onTake(rgb, what);
  }

  function open(onTake) {
    if (C.on) return;
    C.on = true;
    C.onTake = onTake;
    const sz = $("cmCamSize");
    if (sz) sz.value = String(C.r);
    const h = $("cmCamHelp");
    if (h) h.hidden = true;
    start();
  }
  function close() {
    if (!C.on) return;
    C.on = false;
    C.turn++; // chi stava aspettando la webcam la spegne appena arriva
    stopStream();
    placeRing();
    sync();
  }

  function bind() {
    const box = $("cmCamBox");
    if (!box) return;
    let drag = false;
    const aim = (e) => {
      const R = imageRect(), b = box.getBoundingClientRect();
      if (!R) return;
      C.x = Math.min(1, Math.max(0, (e.clientX - b.left - R.left) / R.w));
      C.y = Math.min(1, Math.max(0, (e.clientY - b.top - R.top) / R.h));
      C.buf.length = 0;
      placeRing();
    };
    box.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      drag = true;
      try {
        box.setPointerCapture(e.pointerId);
      } catch (_) {}
      aim(e);
    });
    box.addEventListener("pointermove", (e) => {
      if (drag) aim(e);
    });
    ["pointerup", "pointercancel", "lostpointercapture"].forEach((t) => box.addEventListener(t, () => {
      drag = false;
    }));
    const on = (id, ev, fn) => {
      const el = $(id);
      if (el) el.addEventListener(ev, fn);
    };
    on("cmCamSize", "input", (e) => {
      C.r = Math.min(R_MAX, Math.max(R_MIN, +e.target.value || 16));
      C.buf.length = 0;
      placeRing();
    });
    on("cmCamSel", "change", (e) => start(e.target.value));
    on("cmCamRetry", "click", () => start());
    on("cmCamWhite", "click", takeWhite);
    on("cmCamAdd", "click", () => take("mix"));
    on("cmCamWheel", "click", () => take("wheel"));
    on("cmCamKeep", "click", () => take("keep"));
    on("cmCamPhone", "click", () => {
      const h = $("cmCamHelp");
      if (h) h.hidden = !h.hidden;
    });
    // una webcam collegata o staccata mentre il pannello è aperto
    if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
      navigator.mediaDevices.addEventListener("devicechange", () => {
        if (C.on) fillSelect().then((l) => {
          if (C.on && !C.stream && C.msg && C.msg.bad && l.length) start();
        });
      });
    }
  }

  window.colorCam = {
    open, close,
    isOn: () => C.on,
    state: () => ({ on: C.on, live: !!C.stream, color: color(), raw: C.raw && window.mixEngine.linToRgb(C.raw), white: !!C.white, stable: C.stable, hot: C.hot, locked: C.locked, x: C.x, y: C.y, r: C.r, msg: C.msg, tracks: C.stream ? C.stream.getTracks().map((t) => t.kind + ":" + t.readyState) : [] }),
    _aim: (x, y) => {
      C.x = x;
      C.y = y;
      C.buf.length = 0;
    }
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind);
  else bind();
})();
