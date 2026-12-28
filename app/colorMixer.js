// colorMixer.js — la MISCELA dei colori, accanto alla ruota (cantiere «Caccia ai bug», Fetta 5, 26 dicembre 2026).
//
// Detto con le mani: è la tavolozza. Si mettono dentro fino a otto colori (dalle vaschette, dalla ruota, dal foglio col
// contagocce, dalla webcam), si dice QUANTE PARTI di ognuno, anche a decimi, e si vede subito che colore viene: a video e
// in stampa, col profilo della 🖨️ Prova di stampa. I conti li fa mixEngine.js, la webcam colorCam.js.
//
// ⚠ Zero righe in renderer.js:
//  • il pannello sta DENTRO #colorPopup: renderer.js, mouseObserver.js e inputMapping.js chiudono il popup (o muovono il
//    foglio) quando si clicca fuori da lì, e così non se ne accorgono;
//  • alle tessere (o alla penna) il colore ci va passando dalla ruota (colorWheel.preview / colorWheel.use): anteprima
//    mentre si trascina, UN passo di Ctrl+Z al rilascio, texture comprese;
//  • i tasti: #colorPopup ferma già i suoi (trappola 193). Un cursore o un pulsante che resta col fuoco si terrebbe Ctrl+Z:
//    usati col mouse, qui lo lasciano subito.
//  • il riquadro si chiama #colorMixerBox e NON #colorMixer: un id uguale al nome del modulo finisce in window, e il
//    «c'è già?» qui sotto troverebbe il riquadro al posto del modulo.
(function () {
  "use strict";
  if (window.colorMixer) return;

  const KEY = "mosaica_colorMixer_v1";
  const MAX = 8; // colori nella miscela
  const MAX_MINE = 40; // vaschette «Mie»
  const FIRST = 50, NEXT = 25, DIP = 5; // parti: del primo colore, dei seguenti, e di ogni altra intinta
  const COLORS = [
    ["white", "#ffffff"], ["lemon", "#fff04a"], ["yellow", "#ffc400"], ["orange", "#f47a1f"],
    ["vermilion", "#dc3223"], ["carmine", "#a3123a"], ["magenta", "#d0187a"], ["violet", "#5f3a91"],
    ["ultramarine", "#22389c"], ["cyan", "#0085c8"], ["turquoise", "#00969b"], ["green", "#00804a"],
    ["leaf", "#7aa52a"], ["ochre", "#c98f33"], ["sienna", "#8c4524"], ["black", "#1c1c1e"]
  ];
  const NAMES = {
    white: "Bianco", lemon: "Giallo limone", yellow: "Giallo caldo", orange: "Arancio", vermilion: "Vermiglio", carmine: "Carminio",
    magenta: "Magenta", violet: "Viola", ultramarine: "Blu oltremare", cyan: "Azzurro ciano", turquoise: "Turchese", green: "Verde",
    leaf: "Verde foglia", ochre: "Ocra", sienna: "Terra di Siena", black: "Nero",
    paper: "Bianco della carta", c: "Ciano", m: "Magenta", y: "Giallo", k: "Nero", my: "Rosso (M+Y)", cy: "Verde (C+Y)", cm: "Blu (C+M)"
  };
  const INKS = [["paper", [0, 0, 0, 0]], ["c", [100, 0, 0, 0]], ["m", [0, 100, 0, 0]], ["y", [0, 0, 100, 0]], ["k", [0, 0, 0, 100]], ["my", [0, 100, 100, 0]], ["cy", [100, 0, 100, 0]], ["cm", [100, 100, 0, 0]]];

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
  const toast = (m) => {
    try {
      if (typeof window.flashToast === "function") window.flashToast(m);
    } catch (_) {}
  };
  const E = () => window.mixEngine;
  const W = () => window.colorWheel;
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const hex = (c) => "#" + c.map((v) => ("0" + clamp(Math.round(v), 0, 255).toString(16)).slice(-2)).join("");
  const unhex = (s) => (/^#[0-9a-f]{6}$/i.test(String(s)) ? [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16)) : null);
  const same = (a, b) => !!a && !!b && a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
  const itLang = () => {
    try {
      return !window.i18n || !window.i18n.getLanguage || window.i18n.getLanguage() !== "en";
    } catch (_) {
      return true;
    }
  };
  const num = (v, d) => {
    const s = (Math.round(v * 10) / 10).toFixed(d);
    return itLang() ? s.replace(".", ",") : s;
  };
  const partsText = (v) => num(v, Number.isInteger(Math.round(v * 10) / 10) ? 0 : 1);

  // ───────────────────────── stato ─────────────────────────
  const M = {
    open: false, cam: false,
    items: [], // { rgb, parts }
    mode: "pigmenti", live: true, tab: "colori", full: false, // full: «in stampa» su tutto il pannello
    mine: [], // { rgb, mode?, items? } — con items: una miscela salvata
    inks: null, inksKey: "",
    out: null, // il risultato, [r,g,b]
    print: null, // { hex, proof, dE, out } dal motore colore
    want: null, inflight: false,
    dirty: false, raf: 0, note: null, arm: -1, armTimer: 0
  };
  function load() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) || "{}") || {};
      const items = (l) => (Array.isArray(l) ? l : []).map((x) => ({ rgb: unhex(x && x[0]), parts: clamp(+(x && x[1]) || 0, 0, 100) })).filter((x) => x.rgb).slice(0, MAX);
      M.items = items(s.items);
      M.mode = s.mode === "lontano" ? "lontano" : "pigmenti";
      M.live = s.live !== false;
      M.full = s.full === true;
      M.tab = ["colori", "inchiostri", "mie"].includes(s.tab) ? s.tab : "colori";
      M.mine = (Array.isArray(s.mine) ? s.mine : []).map((x) => {
        const o = { rgb: unhex(x && x.c) };
        const r = items(x && x.r);
        if (r.length > 1) {
          o.items = r;
          o.mode = x.m === "lontano" ? "lontano" : "pigmenti";
        }
        return o;
      }).filter((x) => x.rgb).slice(0, MAX_MINE);
    } catch (_) {}
  }
  function save() {
    const pack = (l) => l.map((x) => [hex(x.rgb), Math.round(x.parts * 10) / 10]);
    try {
      localStorage.setItem(KEY, JSON.stringify({
        items: pack(M.items), mode: M.mode, live: M.live, tab: M.tab, full: M.full,
        mine: M.mine.map((x) => (x.items ? { c: hex(x.rgb), m: x.mode, r: pack(x.items) } : { c: hex(x.rgb) }))
      }));
    } catch (_) {}
  }

  // ───────────────────────── la miscela ─────────────────────────
  const total = () => M.items.reduce((a, b) => a + b.parts, 0);

  // Tutto quello che cambia la miscela passa di qui. how: "drag" = si sta trascinando (anteprima), "done" = fatto (va alle
  // tessere, se «dal vivo»), "quiet" = si ricalcola e basta.
  function changed(how) {
    M.out = E().mix(M.items, M.mode);
    drawWell();
    syncRows();
    syncResult();
    askPrint();
    if (how !== "drag") save();
    if (!M.live || !M.out || how === "quiet") return;
    if (how === "drag") {
      M.dirty = true;
      if (!M.raf) M.raf = requestAnimationFrame(() => {
        M.raf = 0;
        if (M.dirty && M.out) W().preview(M.out);
      });
    } else send();
  }
  function send() {
    if (M.raf) {
      cancelAnimationFrame(M.raf);
      M.raf = 0;
    }
    const again = !M.dirty && hex(M.out) === W().get(); // la ruota (e quindi la tessera) ha già questo colore
    M.dirty = false;
    if (!again) W().use(M.out);
  }

  function add(rgb, silent) {
    rgb = rgb.map((v) => clamp(Math.round(v), 0, 255));
    M.note = null;
    const had = M.items.find((x) => same(x.rgb, rgb));
    if (had) had.parts = clamp(had.parts + DIP, 0, 100); // lo stesso colore: un'altra intinta
    else {
      if (M.items.length >= MAX) {
        toast(T("colorMixer.toast.full", { n: MAX }, "🧪 La miscela tiene {n} colori: togline uno prima."));
        return false;
      }
      M.items.push({ rgb, parts: M.items.length ? NEXT : FIRST });
      rows();
    }
    changed(silent ? "quiet" : "done");
    return true;
  }
  function remove(i) {
    M.items.splice(i, 1);
    M.note = null;
    rows();
    changed("done");
  }
  // si ricomincia: dentro resta solo il colore della ruota
  function restart() {
    M.note = null;
    M.items = [{ rgb: unhex(W().get()) || [120, 160, 255], parts: FIRST }];
    rows();
    changed("quiet");
  }

  // ───────────────────────── in stampa ─────────────────────────
  const api = () => (window.colorAPI && typeof window.colorAPI.analyze === "function" ? window.colorAPI : null);
  function askPrint() {
    if (!api() || !M.out) return;
    M.want = M.out.slice();
    pump();
  }
  async function pump() {
    if (M.inflight || !M.want) return;
    const rgb = M.want;
    M.want = null;
    M.inflight = true;
    try {
      const r = await api().analyze([rgb]), x = r && r.ok && r.results && r.results[0];
      M.print = x ? { hex: hex(rgb), proof: x.proof, dE: x.dE, out: !!x.out } : null;
    } catch (_) {
      M.print = null;
    } finally {
      M.inflight = false;
    }
    if (M.want) return pump();
    syncResult();
  }

  // ───────────────────────── disegno ─────────────────────────
  // La miscela in grande, accanto ai comandi. «Pigmenti»: una colata per colore, larga quanto le sue parti, che scendendo si
  // scioglie nel risultato (le sfumature sono miscele vere, non dissolvenze). «Da lontano»: cento tessere, nelle proporzioni giuste.
  function drawWell() {
    const cv = $("cmWell");
    if (!cv || !cv.clientWidth) return; // chiusa: si disegna quando si apre
    const S = cv.clientWidth, dpr = clamp(window.devicePixelRatio || 1, 1, 3), px = Math.round(S * dpr);
    if (cv.width !== px || cv.height !== px) cv.width = cv.height = px;
    const c = cv.getContext("2d");
    c.setTransform(px / S, 0, 0, px / S, 0, 0);
    c.clearRect(0, 0, S, S);
    const list = M.items.filter((x) => x.parts > 0), tot = total();
    if (!list.length) return;
    if (M.mode === "lontano") {
      const n = E().hundred(list.map((x) => x.parts)), s = S / 10, m = s * 0.045;
      seats().forEach((j, i) => {
        let k = 0;
        for (let q = n[0]; i >= q; q += n[++k]);
        c.fillStyle = hex(list[k].rgb);
        c.fillRect((j % 10) * s + m, Math.floor(j / 10) * s + m, s - 2 * m, s - 2 * m);
      });
      return;
    }
    let x0 = 0;
    for (const x of list) {
      const w = (x.parts / tot) * S, g = c.createLinearGradient(0, 0, 0, S);
      for (let i = 0; i <= 10; i++) {
        const t = clamp((i / 10 - 0.12) / 0.8, 0, 1), k = t * t * (3 - 2 * t);
        g.addColorStop(i / 10, hex(E().mix([{ rgb: x.rgb, parts: 1 - k }, { rgb: M.out, parts: k }], "pigmenti")));
      }
      c.fillStyle = g;
      c.fillRect(x0, 0, w + 0.6, S);
      x0 += w;
    }
  }
  // Le cento caselle in un ordine che sparge bene: prese le prime n, qualunque sia n, sono sparse su tutto il quadrato.
  let _seats = null;
  function seats() {
    if (!_seats) {
      const v = (j) => ((j % 10) * 0.7548776662 + Math.floor(j / 10) * 0.569840291) % 1;
      _seats = Array.from({ length: 100 }, (_, j) => j).sort((a, b) => v(a) - v(b));
    }
    return _seats;
  }

  function syncResult() {
    const o = M.out, r = $("cmResult"), p = $("cmPrint"), hx = $("cmHex"), st = $("cmStatus"), use = $("cmUse"), sv = $("cmSave");
    const A = o && M.print && M.print.hex === hex(o) ? M.print : null;
    if (r) r.style.background = o ? hex(o) : "transparent";
    // mentre il motore risponde resta il colore di prima: a tutto pannello, spegnersi a ogni passo del cursore sfarfalla
    if (p && A) p.style.background = hex(A.proof);
    else if (p && (!o || !M.print)) p.style.background = "";
    if (hx) hx.textContent = o ? hex(o) : "—";
    if (st) {
      st.textContent = !A ? "" : A.out
        ? T("colorMixer.out", { dE: num(A.dE, 1) }, "⚠ fuori stampa, ΔE {dE}")
        : T("colorMixer.in", null, "✓ la stampa ci arriva");
      st.className = "cm-status " + (A ? (A.out ? "warn" : "ok") : "");
    }
    if (use) use.disabled = !o;
    if (sv) sv.disabled = !o;
    const n = $("cmNote");
    if (n) {
      let t = M.note || "";
      if (!t && M.mode === "lontano" && M.items.filter((x) => x.parts > 0).length > 1) t = T("colorMixer.note.hundred", { list: E().hundred(M.items.map((x) => x.parts)).filter((v) => v > 0).join(" + ") }, "Su 100 tessere uguali: {list}");
      n.textContent = t;
      n.title = t;
    }
  }

  // ── le righe dei colori ──
  function rows() {
    const box = $("cmList");
    if (!box) return;
    box.textContent = "";
    if (!M.items.length) {
      const e = document.createElement("div");
      e.className = "cm-empty";
      e.textContent = T("colorMixer.empty", null, "Clicca una vaschetta qui sotto per mettere il primo colore.");
      box.appendChild(e);
      return;
    }
    M.items.forEach((x, i) => {
      const el = document.createElement("div");
      el.className = "cm-row";
      const mk = (tag, cls, txt, title) => {
        const n = document.createElement(tag);
        n.className = cls;
        if (txt) n.textContent = txt;
        if (title) {
          n.title = title;
          n.setAttribute("aria-label", title);
        }
        if (tag === "button") n.type = "button";
        el.appendChild(n);
        return n;
      };
      const h = hex(x.rgb);
      const sw = mk("button", "cm-sw", "", T("colorMixer.row.swatch", { hex: h }, "{hex} — clic: sostituiscilo col colore della ruota"));
      sw.style.background = h;
      const sl = mk("input", "cm-slider", "", T("colorMixer.row.parts", null, "Quante parti di questo colore"));
      sl.type = "range";
      sl.min = "0";
      sl.max = "100";
      sl.step = "0.5";
      const mi = mk("button", "cm-step", "−", T("colorMixer.row.less", null, "Una parte in meno (Shift: un decimo)"));
      const nu = mk("input", "cm-num", "", T("colorMixer.row.parts", null, "Quante parti di questo colore"));
      nu.type = "text";
      nu.inputMode = "decimal";
      nu.maxLength = 5;
      nu.autocomplete = "off";
      const pl = mk("button", "cm-step", "+", T("colorMixer.row.more", null, "Una parte in più (Shift: un decimo)"));
      mk("span", "cm-pct");
      const rm = mk("button", "cm-x", "✕", T("colorMixer.row.remove", null, "Togli questo colore"));

      const setParts = (v, how) => {
        x.parts = clamp(Math.round(v * 10) / 10, 0, 100);
        M.note = null;
        changed(how);
      };
      sl.addEventListener("input", () => setParts(+sl.value, "drag"));
      sl.addEventListener("change", () => setParts(+sl.value, "done"));
      const typed = () => {
        const v = Number(String(nu.value).trim().replace(",", "."));
        if (nu.value.trim() === "" || !isFinite(v) || v < 0 || v > 100) {
          nu.classList.add("bad");
          return;
        }
        nu.classList.remove("bad");
        if (Math.abs(v - x.parts) > 0.04) setParts(v, "done");
      };
      nu.addEventListener("change", typed);
      nu.addEventListener("blur", () => {
        nu.classList.remove("bad");
        syncRows();
      });
      nu.addEventListener("keydown", (e) => {
        if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          e.preventDefault();
          setParts(x.parts + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 0.1 : 1), "done");
          nu.value = partsText(x.parts);
        } else if (e.key === "Enter") {
          typed();
          if (!nu.classList.contains("bad")) nu.value = partsText(x.parts);
        }
      });
      mi.addEventListener("click", (e) => setParts(x.parts - (e.shiftKey ? 0.1 : 1), "done"));
      pl.addEventListener("click", (e) => setParts(x.parts + (e.shiftKey ? 0.1 : 1), "done"));
      rm.addEventListener("click", () => remove(M.items.indexOf(x)));
      sw.addEventListener("click", () => {
        const c = unhex(W().get());
        if (!c || same(c, x.rgb)) return;
        const had = M.items.find((q) => q !== x && same(q.rgb, c));
        if (had) return;
        x.rgb = c;
        M.note = null;
        rows();
        changed("quiet"); // la ruota resta dov'è: è da lì che è venuto il colore
      });
      box.appendChild(el);
    });
    syncRows();
  }
  function syncRows() {
    const box = $("cmList");
    if (!box) return;
    const tot = total();
    box.querySelectorAll(".cm-row").forEach((el, i) => {
      const x = M.items[i];
      if (!x) return;
      const sl = el.querySelector(".cm-slider"), nu = el.querySelector(".cm-num");
      if (+sl.value !== Math.round(x.parts * 2) / 2) sl.value = String(x.parts);
      if (document.activeElement !== nu) nu.value = partsText(x.parts);
      el.querySelector(".cm-pct").textContent = tot > 0 ? num((x.parts / tot) * 100, 1) + "%" : "—";
      el.classList.toggle("off", !(x.parts > 0));
    });
  }

  // ── le vaschette ──
  async function loadInks() {
    const a = api();
    if (!a) return;
    try {
      const s = await a.getSettings(), key = (s && s.ok && s.settings && s.settings.profileId) || "";
      if (M.inks && key === M.inksKey) return;
      const l = await Promise.all(INKS.map(([, cmyk]) => a.cmykToRgb(cmyk)));
      if (l.some((r) => !r || r.ok === false || !Array.isArray(r.rgb))) return;
      M.inks = l.map((r, i) => ({ name: INKS[i][0], rgb: r.rgb }));
      M.inksKey = key;
      if (M.open && M.tab === "inchiostri") pans();
    } catch (_) {}
  }
  function panList() {
    if (M.tab === "mie") return M.mine;
    if (M.tab === "inchiostri") return M.inks || [];
    return COLORS.map(([name, h]) => ({ name, rgb: unhex(h) }));
  }
  function pans() {
    const box = $("cmPans");
    if (!box) return;
    clearTimeout(M.armTimer);
    M.arm = -1;
    box.textContent = "";
    document.querySelectorAll("#colorMixerBox [data-cm-tab]").forEach((b) => {
      const on = b.dataset.cmTab === M.tab;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    const list = panList();
    if (!list.length) {
      const e = document.createElement("div");
      e.className = "cm-empty";
      e.textContent = M.tab === "mie"
        ? T("colorMixer.mine.empty", null, "Qui vanno i tuoi colori: ⭐ salva la miscela, o tieni quelli letti dalla webcam.")
        : T("colorMixer.inks.none", null, "Gli inchiostri li dà il motore colore, che non è attivo: riavvia Mosaica.");
      box.appendChild(e);
      return;
    }
    list.forEach((p, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "cm-pan" + (p.items ? " recipe" : "");
      b.style.background = hex(p.rgb);
      let t;
      if (p.name) t = T("colorMixer.pan." + p.name, null, NAMES[p.name]) + " " + hex(p.rgb);
      else if (p.items) t = T("colorMixer.mine.recipe", { hex: hex(p.rgb), list: p.items.map((x) => hex(x.rgb) + " " + partsText(x.parts)).join(", ") }, "{hex} — clic: mettilo nella miscela. Shift+clic: riapri la ricetta ({list}). Clic destro due volte: toglilo.");
      else t = T("colorMixer.mine.color", { hex: hex(p.rgb) }, "{hex} — clic: mettilo nella miscela. Clic destro due volte: toglilo.");
      b.title = t;
      b.setAttribute("aria-label", t);
      b.addEventListener("click", (e) => {
        if (e.shiftKey && p.items) {
          M.items = p.items.map((x) => ({ rgb: x.rgb.slice(), parts: x.parts }));
          M.mode = p.mode;
          M.note = null;
          syncMode();
          rows();
          changed("done");
        } else add(p.rgb);
      });
      if (M.tab === "mie") b.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (M.arm === i) {
          M.mine.splice(i, 1);
          save();
          pans();
          return;
        }
        box.querySelectorAll(".arm").forEach((n) => n.classList.remove("arm"));
        M.arm = i;
        b.classList.add("arm");
        clearTimeout(M.armTimer);
        M.armTimer = setTimeout(() => {
          M.arm = -1;
          b.classList.remove("arm");
        }, 2500);
      });
      box.appendChild(b);
    });
  }
  function keep(rgb, recipe) {
    if (M.mine.some((x) => same(x.rgb, rgb) && !!x.items === !!recipe)) {
      toast(T("colorMixer.toast.already", { hex: hex(rgb) }, "⭐ {hex} è già fra le tue vaschette"));
      return;
    }
    if (M.mine.length >= MAX_MINE) {
      toast(T("colorMixer.toast.mineFull", { n: MAX_MINE }, "⭐ Le vaschette «Mie» sono {n}: togline una (clic destro due volte)."));
      return;
    }
    const o = { rgb: rgb.slice() };
    if (recipe) {
      o.items = recipe.map((x) => ({ rgb: x.rgb.slice(), parts: x.parts }));
      o.mode = M.mode;
    }
    M.mine.push(o);
    save();
    if (M.tab === "mie") pans();
    toast(T("colorMixer.toast.kept", { hex: hex(rgb) }, "⭐ {hex} messo fra le tue vaschette"));
  }

  // ── trova la ricetta: con le vaschette della tavolozza aperta, il più vicino possibile al colore della ruota ──
  function findRecipe() {
    const target = unhex(W().get()), list = panList();
    if (!target) return;
    if (list.length < 2) {
      toast(T("colorMixer.recipe.noPans", null, "🔎 Servono almeno due vaschette per cercare una ricetta."));
      return;
    }
    const r = E().recipe(list.map((p) => p.rgb), target, M.mode, 4);
    if (!r) return;
    M.items = r.items.map((x) => ({ rgb: list[x.i].rgb.slice(), parts: x.parts }));
    const p = { hex: hex(target), dE: num(r.dE, 1) };
    M.note = r.dE < 1 ? T("colorMixer.recipe.exact", p, "Ricetta per {hex}: uguale a occhio (ΔE {dE})")
      : r.dE < 3 ? T("colorMixer.recipe.close", p, "Ricetta per {hex}: vicinissima (ΔE {dE})")
        : T("colorMixer.recipe.far", p, "Con queste vaschette a {hex} ci si avvicina e basta (ΔE {dE})");
    rows();
    changed("quiet"); // la ruota resta sul colore cercato: si confrontano i due
  }

  // ───────────────────────── il pannello ─────────────────────────
  function syncMode() {
    document.querySelectorAll("#colorMixerBox [data-cm-mode]").forEach((b) => {
      const on = b.dataset.cmMode === M.mode;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }
  function syncFull() {
    const p = $("cmPrint");
    document.querySelector("#colorMixerBox .cm-well").classList.toggle("cm-full", M.full);
    p.setAttribute("aria-expanded", M.full ? "true" : "false");
    p.title = M.full
      ? T("colorMixer.print.collapse", null, "Rimpicciolisci «in stampa» e torna a vedere la miscela")
      : T("colorMixer.print.expand", null, "Ingrandisci «in stampa» su tutto il pannello");
  }
  function setCam(on) {
    on = !!on && !!window.colorCam;
    if (on === M.cam) return;
    M.cam = on;
    $("colorMixerBox").classList.toggle("cm-cam", on);
    const b = $("cmFromCam");
    if (b) {
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    }
    if (on) window.colorCam.open((rgb, what) => {
      if (what === "keep") keep(rgb);
      else if (what === "wheel") W().use(rgb);
      else if (add(rgb)) toast(T("colorMixer.toast.fromCam", { hex: hex(rgb), n: M.items.length }, "📷 {hex} nella miscela (colori: {n})"));
    });
    else window.colorCam.close();
  }
  function setOpen(on) {
    const p = $("colorPopup"), b = $("cmOpenBtn");
    if (!p || on === M.open) return;
    // aperta dalla Tinta la ruota sta a sinistra dell'ispettore: ci si allarga verso sinistra, non sopra di lui
    const w0 = p.offsetWidth;
    M.open = on;
    p.classList.toggle("cm-open", on);
    if (b) {
      b.classList.toggle("on", on);
      b.setAttribute("aria-expanded", on ? "true" : "false");
    }
    if (W().target() === "stroke") p.style.left = (parseFloat(p.style.left) || 0) - (p.offsetWidth - w0) + "px";
    if (on) {
      syncFull();
      if (!M.items.length) restart();
      else {
        rows();
        changed("quiet");
      }
      pans();
      loadInks();
    } else setCam(false);
    W().keepOnScreen();
  }

  function bind() {
    const p = $("colorPopup"), box = $("colorMixerBox"), btn = $("cmOpenBtn");
    if (!p || !box || !btn || !E() || !W() || typeof W().use !== "function") return;
    load();
    p.classList.add("cm-ready"); // da qui il pulsante si vede (CSS)
    btn.addEventListener("click", () => setOpen(!M.open));
    const on = (id, fn, ev) => {
      const el = $(id);
      if (el) el.addEventListener(ev || "click", fn);
    };
    on("cmClose", () => setOpen(false));
    on("cmFromWheel", () => {
      const c = unhex(W().get());
      if (c) add(c, true); // la ruota resta sul suo colore finché non si tocca una parte
    });
    on("cmFromSheet", () => W().pick.start((rgb) => add(rgb)));
    on("cmFromCam", () => setCam(!M.cam));
    on("cmCamBack", () => setCam(false));
    on("cmPrint", () => {
      M.full = !M.full;
      save();
      syncFull();
    });
    on("cmRecipe", findRecipe);
    on("cmRestart", restart);
    on("cmSave", () => {
      if (M.out) keep(M.out, M.items.filter((x) => x.parts > 0).length > 1 ? M.items.filter((x) => x.parts > 0) : null);
    });
    on("cmUse", () => {
      if (M.out) W().use(M.out);
    });
    const lv = $("cmLive");
    if (lv) {
      lv.checked = M.live;
      lv.addEventListener("change", () => {
        M.live = !!lv.checked;
        save();
        syncResult();
      });
    }
    box.querySelectorAll("[data-cm-mode]").forEach((b) => b.addEventListener("click", () => {
      if (M.mode === b.dataset.cmMode) return;
      M.mode = b.dataset.cmMode;
      M.note = null;
      syncMode();
      changed("done");
    }));
    box.querySelectorAll("[data-cm-tab]").forEach((b) => b.addEventListener("click", () => {
      M.tab = b.dataset.cmTab;
      save();
      pans();
    }));
    // in grande copre il foglio: si sposta prendendola dal titolo
    const bar = box.querySelector(".cm-bar");
    let grab = null;
    bar.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || e.target.closest("button")) return;
      grab = { x: e.clientX - (parseFloat(p.style.left) || 0), y: e.clientY - (parseFloat(p.style.top) || 0) };
      try {
        bar.setPointerCapture(e.pointerId);
      } catch (_) {}
    });
    bar.addEventListener("pointermove", (e) => {
      if (!grab) return;
      p.style.left = e.clientX - grab.x + "px";
      p.style.top = e.clientY - grab.y + "px";
      W().keepOnScreen();
    });
    ["pointerup", "pointercancel", "lostpointercapture"].forEach((t) => bar.addEventListener(t, () => {
      grab = null;
    }));
    // usati col mouse, cursori e pulsanti lasciano il fuoco: se no Ctrl+Z si ferma qui (vedi in testa)
    box.addEventListener("pointerup", () => setTimeout(() => {
      const ae = document.activeElement;
      if (ae && box.contains(ae) && !ae.classList.contains("cm-num") && ae.tagName !== "SELECT") ae.blur();
    }, 0));
    syncMode();
    // col popup si spegne la webcam; la miscela resta aperta per la prossima volta, ma riparte ferma
    let shown = p.style.display === "block";
    new MutationObserver(() => {
      const now = p.style.display === "block";
      if (now === shown) return;
      shown = now;
      if (!now) {
        setCam(false);
        if (M.raf) cancelAnimationFrame(M.raf);
        M.raf = 0;
        M.dirty = false;
      } else if (M.open) {
        changed("quiet");
        loadInks(); // il profilo di stampa può essere cambiato
        W().keepOnScreen();
      }
    }).observe(p, { attributes: true, attributeFilter: ["style"] });
    // Mosaica ridotta a icona: la webcam si spegne
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) setCam(false);
    });
    window.addEventListener("pagehide", () => setCam(false));
  }

  window.colorMixer = {
    open: () => setOpen(true),
    close: () => setOpen(false),
    add: (rgb) => add(rgb),
    state: () => ({ open: M.open, cam: M.cam, items: M.items.map((x) => ({ hex: hex(x.rgb), parts: x.parts })), mode: M.mode, live: M.live, tab: M.tab, full: M.full, out: M.out && hex(M.out), print: M.print, mine: M.mine.map((x) => ({ hex: hex(x.rgb), recipe: !!x.items })), note: M.note })
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bind);
  else bind();
})();
