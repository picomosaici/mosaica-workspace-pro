// Le schermate dell'avvio. Tutto quello che tocca il computer passa da avvio.chiedi(), con l'elenco chiuso in avvioMain.js.
"use strict";
(function () {
  const $ = (id) => document.getElementById(id);
  const chiedi = (...a) => window.avvio.chiedi(...a);
  // crea un elemento: el("p.classe", {attributi}, figli…). I testi restano testi.
  function el(cosa, attr, ...figli) {
    const [tag, ...cl] = cosa.split("."), e = document.createElement(tag);
    if (cl.length) e.className = cl.join(" ");
    if (tag === "button") e.type = "button";
    for (const k in attr || {}) k.startsWith("on") ? e.addEventListener(k.slice(2), attr[k]) : k in e ? (e[k] = attr[k]) : e.setAttribute(k, attr[k]);
    e.append(...figli.flat().filter((f) => f != null && f !== false)); return e;
  }
  let S = null, L = "it", inVista = null, pulisci = null, occupato = false;
  const T = (k, v) => { let s = TESTI[L][k] || TESTI.it[k] || k; for (const n in v || {}) s = s.split("{" + n + "}").join(v[n]); return s; };
  const sbaglio = (r) => T(TESTI.it["e." + (r && r.codice)] ? "e." + r.codice : "e.boh");

  // ── date e misure ───────────────────────────────────────────────────
  function quando(t) {
    const d = new Date(t), o = new Date(), loc = L === "en" ? "en-GB" : "it-IT", ora = d.toLocaleTimeString(loc, { hour: "2-digit", minute: "2-digit" });
    const g = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), diff = Math.round((g(o) - g(d)) / 864e5);
    if (diff === 0) return T("oggi", { ora }); if (diff === 1) return T("ieri", { ora });
    return T("giorno", { data: d.toLocaleDateString(loc, { day: "numeric", month: "long", ...(d.getFullYear() !== o.getFullYear() ? { year: "numeric" } : {}) }), ora });
  }
  const ISO = [["A0", 841, 1189], ["A1", 594, 841], ["A2", 420, 594], ["A3", 297, 420], ["A4", 210, 297], ["A5", 148, 210]];
  function foglio(q) {
    if (!q.w || !q.h) return "";
    const a = Math.min(q.w, q.h), b = Math.max(q.w, q.h), i = ISO.find((x) => Math.abs(x[1] - a) < 1.5 && Math.abs(x[2] - b) < 1.5);
    return i ? i[0] + " " + T(q.w > q.h ? "orizzontale" : "verticale") : Math.round(q.w) + " × " + Math.round(q.h) + " mm";
  }
  const tessere = (q) => (q.n ? T(q.n === 1 ? "tessera" : "tessere", { n: q.n.toLocaleString(L === "en" ? "en-GB" : "it-IT") }) : "");
  const elenco = (...x) => x.filter(Boolean).join(", ");
  const nomeDi = (q) => (q.sessione ? T("senzaNome") : q.nome);

  // la miniatura, o un foglietto vuoto con le proporzioni giuste
  function mini(q) {
    const r = q.w && q.h ? q.w / q.h : 0.707, f = q.mini ? el("img", { src: q.mini, alt: "", draggable: false }) : el("i");
    if (!q.mini) { f.style.aspectRatio = String(r); f.classList.add(r > 1 ? "largo" : "alto"); }
    return el("span.mini", { "aria-hidden": "true" }, f);
  }

  // ════════════ l'inizio ════════════
  let VOCI = [], scelta = 0, contoFine = 0, contoTimer = 0;
  const lista = $("voci"), segno = el("span", { id: "segno" });
  const FAI = {
    continua: () => apri(() => chiedi("apri", S.ultimo.id)), nuovo: () => apri(() => chiedi("nuovo")), apri: () => apri(() => chiedi("scegli")),
    progetti, recupera, uscite, prova: () => prova("mouse"), computer, guida, impostazioni
  };
  const righe = () => [...lista.querySelectorAll("[role=option]")];
  function disegnaInizio() {
    VOCI = ["nuovo", "apri", "progetti", "recupera", "uscite", "prova", "computer", "guida", "impostazioni"];
    if (S.ultimo) VOCI.unshift("continua");
    lista.replaceChildren(...VOCI.map((id, i) => {
      const attr = { id: "v-" + id, role: "option", "aria-selected": "false", onmousemove: () => { if (scelta !== i) { fermaConto(); scegli(i); } }, onclick: () => { scegli(i); vai(); } };
      if (id !== "continua") return el("div.voce", attr, el("span", {}, T("v." + id)));
      const u = S.ultimo;
      return el("div.ultimo", attr, mini(u), el("span.detto", {}, el("b", {}, T("v.continua")), el("span.nome", {}, nomeDi(u)), el("span.poi", {}, quando(u.t)), el("span.poi", {}, elenco(foglio(u), tessere(u)))));
    }), segno);
    const n = $("benvenuto"); n.hidden = !!(S.ultimo || S.quanti); n.textContent = T("benvenuto");
    const r = $("recenti"); r.hidden = !S.recenti.length;
    r.replaceChildren(el("h2", {}, T("recenti")), el("div.fila", {}, S.recenti.slice(0, 4).map((q) =>
      el("button.recente", { title: q.nome + "\n" + elenco(quando(q.t), foglio(q), tessere(q)), onclick: () => apri(() => chiedi("apri", q.id)), onmouseenter: () => Mosaico.foto(q.mini, "apri"), onfocus: () => Mosaico.foto(q.mini, "apri"), onmouseleave: figura }, mini(q), el("span", {}, q.nome)))));
    document.documentElement.lang = L; $("versione").textContent = "Workspace Pro " + S.versione;
    $("riduci").setAttribute("aria-label", T("f.riduci")); $("riduci").title = T("f.riduci"); $("chiudi").setAttribute("aria-label", T("f.chiudi")); $("chiudi").title = T("f.chiudi");
  }
  const figura = () => (VOCI[scelta] === "continua" ? Mosaico.foto(S.ultimo.mini, "continua") : Mosaico.mostra(VOCI[scelta]));
  function scegli(i) {
    scelta = (i + VOCI.length) % VOCI.length;
    const l = righe(), q = l[scelta];
    l.forEach((r, k) => r.setAttribute("aria-selected", String(k === scelta)));
    lista.setAttribute("aria-activedescendant", q.id);
    segno.hidden = VOCI[scelta] === "continua";
    segno.style.transform = "translateY(" + (q.offsetTop + (q.offsetHeight - 13) / 2) + "px) rotate(" + (scelta % 2 ? -5 : 4) + "deg)";
    $("spiega").textContent = T("d." + VOCI[scelta]);
    q.scrollIntoView({ block: "nearest" });
    figura();
  }
  function vai() { fermaConto(); FAI[VOCI[scelta]](); }

  // ── il conto alla rovescia, solo se acceso nelle impostazioni ───────
  function partiConto() {
    if (!S.imp.conto || !S.ultimo) return;
    contoFine = performance.now() + S.imp.conto * 1000;
    const passo = () => {
      const m = contoFine - performance.now();
      if (m <= 0) { fermaConto(); scegli(0); return vai(); }
      $("conto").textContent = T("conto", { n: Math.ceil(m / 1000) });
      Mosaico.conto(1 - m / (S.imp.conto * 1000)); contoTimer = setTimeout(passo, 120);
    };
    passo();
  }
  function fermaConto() {
    if (!contoFine) return;
    contoFine = 0; clearTimeout(contoTimer); $("conto").textContent = ""; Mosaico.conto(0);
  }

  // Apre Mosaica. Se va bene questa finestra si chiude da sola quando il foglio è davanti.
  async function apri(domanda) {
    if (occupato) return; occupato = true; fermaConto(); dici("");
    let r = null;
    try { r = await domanda(); } catch (_) {}
    if (r && r.ok) { document.body.classList.add("parte"); Mosaico.conto(1); dici(T("apro")); setTimeout(() => { occupato = false; document.body.classList.remove("parte"); }, 9000); return; }
    occupato = false;
    if (!r || r.codice !== "annullato") dici(sbaglio(r), true);
  }
  // un messaggio, dove si sta guardando
  function dici(testo, male) { const n = inVista ? $("avviso") : $("conto"); n.textContent = testo; n.className = male ? "male-t" : testo ? "bene-t" : ""; }

  // ════════════ le schermate ════════════
  const TASTO_MENU = () => el("button.indietro", { onclick: menu }, T("menu"));
  function vista(nome, titolo, corpo, tasti, opz) {
    if (pulisci) { pulisci(); pulisci = null; }
    fermaConto(); $("conto").textContent = ""; inVista = nome; $("inizio").hidden = true; $("vista").hidden = false; $("vista").dataset.nome = nome;
    document.body.classList.toggle("largo", !!(opz && opz.largo));
    $("titolo").textContent = titolo; $("attrezzi").replaceChildren(...((opz && opz.attrezzi) || [])); $("corpo").replaceChildren(...[].concat(corpo)); piede(tasti); dici("");
    $("corpo").scrollTop = 0; $("titolo").focus();
  }
  const piede = (tasti) => $("piede").replaceChildren(TASTO_MENU(), ...(tasti || []));
  async function menu() {
    if (pulisci) { pulisci(); pulisci = null; }
    inVista = null; document.body.classList.remove("largo"); $("vista").hidden = true; $("inizio").hidden = false; $("conto").textContent = ""; $("conto").className = "";
    const voce = VOCI[scelta]; await aggiorna();
    scegli(Math.max(0, VOCI.indexOf(voce))); lista.focus();
  }
  async function aggiorna() { S = await chiedi("stato"); L = S.lingua === "en" ? "en" : "it"; disegnaInizio(); }

  // Un elenco dove si sceglie: un clic sceglie, due clic (o Invio) aprono, le frecce si muovono.
  function scegliere(box, alScegliere, alAprire) {
    const voci = () => [...box.querySelectorAll("[data-id]")];
    const segna = (b) => { voci().forEach((x) => x.setAttribute("aria-pressed", String(x === b))); alScegliere(b && b.dataset.id); };
    box.addEventListener("click", (e) => { const b = e.target.closest("[data-id]"); if (b) segna(b); });
    box.addEventListener("dblclick", (e) => { const b = e.target.closest("[data-id]"); if (b) alAprire(b.dataset.id); });
    box.addEventListener("keydown", (e) => {
      const l = voci(), b = document.activeElement, i = l.indexOf(b); if (i < 0) return;
      if (e.key === "Enter") { e.preventDefault(); segna(b); return alAprire(b.dataset.id); }
      const cima = b.offsetTop, col = l.filter((x) => x.offsetTop === cima).length || 1;
      const passo = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: col, ArrowUp: -col }[e.key]; if (!passo) return;
      e.preventDefault(); const q = l[Math.max(0, Math.min(l.length - 1, i + passo))]; q.focus(); segna(q);
    });
    return { segna: (id) => { const b = voci().find((x) => x.dataset.id === id); if (b) { segna(b); b.scrollIntoView({ block: "nearest" }); } else segna(null); } };
  }

  // ── progetti e cartelle: due schede della stessa voce ───────────────
  const SCHEDE = (quale) => [["tutti", () => progetti()], ["cartelle", () => cartelle()]].map(([k, f]) => el("button.filtro", { "aria-pressed": String(k === quale), onclick: f }, T("k." + k)));
  // una domanda nel piede: sì a sinistra, il fuoco su Annulla
  function conferma(domanda, si, f, no) {
    $("avviso").textContent = domanda; $("avviso").className = "";
    const b = el("button", { onclick: no }, T("annulla")); $("piede").replaceChildren(el("button.primo", { onclick: f }, si), b); b.focus();
  }
  // un nome da scrivere nel piede
  function chiediNome(valore, salvaT, salva, no) {
    const campo = el("input", { type: "text", value: valore, maxLength: 120, "aria-label": T("p.nomeNuovo"), spellcheck: false }), ok = () => salva(campo.value);
    campo.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); ok(); } if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); no(); } });
    dici(""); $("piede").replaceChildren(campo, el("button.primo", { onclick: ok }, salvaT), el("button", { onclick: no }, T("annulla"))); campo.focus(); campo.select();
  }
  // una domanda al main che cambia qualcosa: se va male lo dice, se va bene si ridisegna. rifai(id, messaggio)
  const faiE = (rifai) => async (f, detto) => { const r = await f(); if (!r.ok) return r.codice === "annullato" ? dici("") : dici(sbaglio(r), true); await rifai(r.id, typeof detto === "function" ? detto(r) : detto); };
  const spostato = (r) => (r.dove ? T("p.spostato", { dove: r.dove }) : "");
  const provaA = async (...a) => { const r = await chiedi(...a); if (!r.ok) dici(sbaglio(r), true); };

  // i pulsanti di un progetto, uguali nell'elenco e dentro una cartella
  function tastiProgetto(q, rifai, no, inCartella) {
    const fai = faiE(rifai), c = q.manca;
    return [
      !c && el("button.primo", { onclick: () => apri(() => chiedi("apri", q.id)) }, T("p.apri")),
      !inCartella && el("button", { onclick: () => fai(() => chiedi("fissa", q.id, !q.fisso)) }, T(q.fisso ? "p.sfissa" : "p.fissa")),
      !c && el("button", { onclick: () => chiediNome(q.nome, T("p.salvaNome"), (n) => fai(() => chiedi("rinomina", q.id, n)), no) }, T("p.rinomina")),
      !c && el("button", { onclick: () => fai(() => chiedi("duplica", q.id)) }, T("p.duplica")),
      !c && el("button", { onclick: () => fai(() => chiedi("spostaProgetto", q.id), spostato) }, T("p.sposta")),
      !c && el("button", { onclick: () => provaA("mostraProgetto", q.id) }, T("p.mostra")),
      !c && el("button", { onclick: () => conferma(T("p.cestina?", { nome: q.nome }), T("p.cestinaSi"), () => fai(() => chiedi("cestina", q.id), T("p.cestinato", { nome: q.nome })), no) }, T("p.cestino")),
      !inCartella && el("button", { onclick: () => conferma(T("p.togli?", { nome: q.nome }), T("p.togli"), () => fai(() => chiedi("togli", q.id)), no) }, T("p.togli"))
    ].filter(Boolean);
  }
  const schedaProgetto = (q) => el("button.scheda" + (q.manca ? ".manca" : "") + (q.fisso ? ".fisso" : ""), { "data-id": q.id, "aria-pressed": "false", title: q.dove }, mini(q), el("b", {}, q.nome), el("span", {}, q.manca ? T("p.manca") : quando(q.t)), !q.manca && el("span", {}, elenco(foglio(q), tessere(q))), q.fisso && chiodo());
  const chiodo = () => el("i.chiodo", { title: T("p.fissato"), role: "img", "aria-label": T("p.fissato") });

  async function progetti(sceltoId, detto) {
    let l = await chiedi("progetti"), scelto = null;
    l = [...l.filter((q) => q.fisso), ...l.filter((q) => !q.fisso)];
    const griglia = el("div.griglia"), cerca = el("input", { type: "search", placeholder: T("p.cerca"), "aria-label": T("p.cerca"), oninput: () => riempi() });
    const S1 = scegliere(griglia, (id) => { scelto = l.find((q) => q.id === id) || null; azioni(); if (scelto) Mosaico.foto(scelto.mini, "progetti"); else Mosaico.mostra("progetti"); }, () => scelto && (scelto.manca ? dici(T("p.manca"), true) : apri(() => chiedi("apri", scelto.id))));
    function riempi() {
      const t = cerca.value.trim().toLocaleLowerCase(), m = l.filter((q) => q.nome.toLocaleLowerCase().includes(t));
      griglia.replaceChildren(...(m.length ? m.map(schedaProgetto) : [el("p.vuoto", {}, T(l.length ? "p.niente" : "p.vuoto"))]));
      if (scelto) S1.segna(scelto.id); else azioni();
    }
    const azioni = () => { dici(""); piede(scelto ? tastiProgetto(scelto, (id, d) => progetti(id || scelto.id, d), azioni) : [el("span.suggerimento", {}, l.length ? T("p.scegli") : "")]); };
    const vecchio = inVista === "progetti" ? $("corpo").scrollTop : 0;
    vista("progetti", T("v.progetti"), griglia, [], { largo: true, attrezzi: [...SCHEDE("tutti"), cerca] });
    Mosaico.mostra("progetti"); riempi(); $("corpo").scrollTop = vecchio;
    if (typeof sceltoId === "string") S1.segna(sceltoId);
    if (detto) dici(detto);
  }

  // ── le cartelle dei mosaici ─────────────────────────────────────────
  const quanti = (uno, tanti, n) => (n ? T(n === 1 ? uno : tanti, { n: n.toLocaleString(L === "en" ? "en-GB" : "it-IT") }) : "");
  const nomeCartella = (c) => (c.mosaica ? T("k.mosaica") : c.nome);
  function collage(foto) {
    return el("span.mini.collage", { "aria-hidden": "true" }, foto.length ? foto.map((u) => el("img", { src: u, alt: "", draggable: false })) : el("i.cartellina"));
  }
  async function cartelle(sceltoId, detto) {
    const r = await chiedi("cartelle"), l = r.cartelle; let scelto = null, timer = 0;
    const griglia = el("div.griglia"), conto = el("p.sotto", { role: "status" });
    const S1 = scegliere(griglia, (id) => { scelto = l.find((c) => c.id === id) || null; azioni(); if (scelto) Mosaico.foto(scelto.mini[0], "progetti"); }, () => scelto && !scelto.manca && dentro(scelto.id));
    const rifai = (id, d) => cartelle(id || (scelto && scelto.id), d), fai = faiE(rifai);
    function azioni() {
      dici(""); const c = scelto;
      if (!c) return piede([el("button", { onclick: cercaIn }, T("p.cercaCartella")), l.length && el("span.suggerimento", {}, T("p.scegli"))].filter(Boolean));
      piede([
        !c.manca && el("button.primo", { onclick: () => dentro(c.id) }, T("p.apri")),
        el("button", { onclick: () => fai(() => chiedi("segnaCartella", c.id, "fissa", !c.fissa)) }, T(c.fissa ? "p.sfissa" : "p.fissa")),
        !c.manca && !c.ferma && el("button", { onclick: () => chiediNome(c.nome, T("p.salvaNome"), (n) => fai(() => chiedi("rinominaVoce", c.id, n)), azioni) }, T("p.rinomina")),
        !c.manca && el("button", { onclick: () => provaA("mostraVoce", c.id) }, T("k.esplora")),
        el("button", { onclick: () => conferma(T("k.togli?", { nome: nomeCartella(c) }), T("p.togli"), () => { const id = c.id; scelto = null; fai(() => chiedi("segnaCartella", id, "via", true)); }, azioni) }, T("p.togli"))
      ].filter(Boolean));
    }
    async function cercaIn() { const q = await chiedi("cerca"); if (q.ok) await cartelle(null, q.n ? T("p.trovati", { n: q.n }) : T("p.trovati0")); }
    const dove = (s) => { conto.textContent = s.attiva ? T("k.cerco", { n: s.guardate.toLocaleString(L === "en" ? "en-GB" : "it-IT") }) : l.length ? T(l.length === 1 ? "k.trovata" : "k.trovate", { n: l.length }) : ""; };
    griglia.replaceChildren(...(l.length ? l.map((c) => el("button.scheda.cartella" + (c.manca ? ".manca" : ""), { "data-id": c.id, "aria-pressed": "false", title: c.dove }, collage(c.mini), el("b", {}, nomeCartella(c)), el("span", {}, c.manca ? T("k.manca") : elenco(quanti("k.progetto", "k.progetti", c.progetti), quanti("k.file1", "k.file", c.file))), c.in && el("span.dove", {}, T("k.in", { nome: c.in })), c.fissa && chiodo())) : [el("p.vuoto", {}, T(r.stato.attiva ? "k.vuotoCerco" : S.imp.cerca ? "k.vuoto" : "k.vuotoSpenta"))]));
    const ancora = el("button", { onclick: () => provaA("cercaAncora") }, T("k.ancora"));
    const vecchio = inVista === "cartelle" ? $("corpo").scrollTop : 0;
    vista("cartelle", T("v.progetti"), [conto, griglia], [], { largo: true, attrezzi: [...SCHEDE("cartelle"), ancora] });
    // mentre la ricerca va avanti l'elenco cresce, ma solo se non si sta già lavorando su una cartella
    const firma = (s) => s.trovati + "|" + s.cambi; let ultimi = firma(r.stato), era = r.stato.attiva;
    aCerca = (s) => {
      dove(s); ancora.hidden = s.attiva;
      const cambia = firma(s) !== ultimi || era !== s.attiva; ultimi = firma(s); era = s.attiva;
      if (cambia && !scelto && $("piede").querySelector("input") === null) { clearTimeout(timer); timer = setTimeout(() => { if (inVista === "cartelle" && !scelto) cartelle(); }, 500); }
    };
    dove(r.stato); ancora.hidden = r.stato.attiva; pulisci = () => { aCerca = null; clearTimeout(timer); };
    Mosaico.mostra("progetti"); azioni(); $("corpo").scrollTop = vecchio;
    if (typeof sceltoId === "string") S1.segna(sceltoId);
    if (detto) dici(detto);
  }
  let aCerca = null;
  window.avvio.quandoCerca((s) => { if (aCerca) aCerca(s); });

  // Dentro una cartella: sottocartelle, progetti, file esportati.
  async function dentro(id, sceltoId, detto) {
    const c = await chiedi("dentro", id);
    if (!c.ok) return dici(sbaglio(c), true);
    let scelto = null;
    const box = el("div.dentro"), kb = (n) => (n < 1048576 ? Math.max(1, Math.round(n / 1024)) + " KB" : (n / 1048576).toLocaleString(L === "en" ? "en-GB" : "it-IT", { maximumFractionDigits: 1 }) + " MB");
    const rifai = (nuovo, d) => dentro(id, nuovo || (scelto && scelto.id), d), fai = faiE(rifai);
    const S1 = scegliere(box, (x) => {
      scelto = null;
      for (const [genere, l] of [["cartella", c.cartelle], ["progetto", c.progetti], ["file", c.file]]) { const q = l.find((y) => y.id === x); if (q) scelto = { ...q, genere }; }
      azioni();
      if (scelto && scelto.genere === "progetto") Mosaico.foto(scelto.mini, "progetti"); else if (scelto && scelto.genere === "file" && /png|jpg/.test(scelto.tipo)) chiedi("anteprima", scelto.id).then((u) => scelto && scelto.id === x && Mosaico.foto(u, "uscite")); else Mosaico.mostra(scelto && scelto.genere === "file" ? "uscite" : "progetti");
    }, () => { if (!scelto) return; if (scelto.genere === "cartella") dentro(scelto.id); else if (scelto.genere === "progetto") apri(() => chiedi("apri", scelto.id)); else provaA("apriFile", scelto.id); });
    function azioni() {
      dici(""); const q = scelto;
      if (!q) return piede([
        el("button", { onclick: () => chiediNome(T("k.nuovaNome"), T("k.crea"), (n) => fai(() => chiedi("nuovaCartella", id, n)), azioni) }, T("k.nuova")),
        el("button", { onclick: () => provaA("mostraVoce", id) }, T("k.esplora")), el("span.suggerimento", {}, T("p.scegli"))]);
      const nome = () => el("button", { onclick: () => chiediNome(q.genere === "file" ? q.nome.replace(/\.[^.]+$/, "") : q.nome, T("p.salvaNome"), (n) => fai(() => chiedi("rinominaVoce", q.id, n)), azioni) }, T("p.rinomina"));
      if (q.genere === "progetto") return piede(tastiProgetto(q, rifai, azioni, true));
      if (q.genere === "cartella") return piede([el("button.primo", { onclick: () => dentro(q.id) }, T("p.apri")), !q.ferma && nome(), el("button", { onclick: () => provaA("mostraVoce", q.id) }, T("k.esplora"))].filter(Boolean));
      piede([el("button.primo", { onclick: () => provaA("apriFile", q.id) }, T("p.apri")), nome(), el("button", { onclick: () => fai(() => chiedi("spostaFile", q.id), spostato) }, T("p.sposta")), el("button", { onclick: () => provaA("mostraVoce", q.id) }, T("p.mostra")),
        el("button", { onclick: () => conferma(T("k.cestina?", { nome: q.nome }), T("p.cestinaSi"), () => { scelto = null; fai(() => chiedi("cestinaFile", q.id), T("p.cestinato", { nome: q.nome })); }, azioni) }, T("p.cestino"))]);
    }
    const gruppo = (t, l, f) => (l.length ? [el("h3", {}, T(t)), el("div.griglia", {}, l.map(f))] : []);
    const vuota = !c.cartelle.length && !c.progetti.length && !c.file.length;
    box.append(el("p.sotto.dove", {}, c.dove),
      ...gruppo("k.g.cartelle", c.cartelle, (q) => el("button.scheda.piccola", { "data-id": q.id, "aria-pressed": "false" }, el("i.cartellina", { "aria-hidden": "true" }), el("span.detto", {}, el("b", {}, q.nome), el("span", {}, elenco(quanti("k.progetto", "k.progetti", q.progetti), quanti("k.file1", "k.file", q.file)) || T("k.niente"))))),
      ...gruppo("k.g.progetti", c.progetti, schedaProgetto),
      ...gruppo("k.g.file", c.file, (q) => el("button.scheda", { "data-id": q.id, "aria-pressed": "false", title: q.nome }, el("span.mini.anteprima", { "aria-hidden": "true" }, el("i.tipo." + q.tipo, {}, q.tipo.toUpperCase())), el("b", {}, q.nome), el("span", {}, quando(q.t)), el("span", {}, q.tipo.toUpperCase() + ", " + kb(q.peso)))),
      ...(vuota ? [el("p.vuoto", {}, T("k.vuota"))] : []), ...(c.quanti > c.file.length ? [el("p.sotto", {}, T("k.tanti", { n: c.file.length }))] : []), ...(c.altri ? [el("p.sotto", {}, T(c.altri === 1 ? "k.altro" : "k.altri", { n: c.altri }))] : []));
    const vecchio = inVista === "dentro" && $("vista").dataset.id === id ? $("corpo").scrollTop : 0;
    vista("dentro", nomeCartella(c), box, [], { largo: true, attrezzi: [c.su && el("button", { onclick: () => dentro(c.su.id, id) }, T("k.su", { nome: c.su.nome })), el("button", { onclick: () => cartelle() }, T("k.tutte"))].filter(Boolean) });
    $("vista").dataset.id = id; Mosaico.mostra("progetti"); azioni(); $("corpo").scrollTop = vecchio;
    // le anteprime si chiedono quando la scheda si vede, due alla volta
    const fila = []; let attive = 0;
    const passo = async () => { while (attive < 2 && fila.length) { const b = fila.shift(); attive++; chiedi("anteprima", b.dataset.id).then((u) => { if (u && b.isConnected) b.querySelector(".anteprima").replaceChildren(el("img", { src: u, alt: "", draggable: false })); }).catch(() => {}).finally(() => { attive--; passo(); }); } };
    const occhio = new IntersectionObserver((v) => { for (const x of v) if (x.isIntersecting) { occhio.unobserve(x.target); fila.push(x.target); } passo(); }, { root: $("corpo"), rootMargin: "200px" });
    box.querySelectorAll(".scheda:has(.anteprima)").forEach((b) => occhio.observe(b)); pulisci = () => { occhio.disconnect(); fila.length = 0; };
    if (typeof sceltoId === "string") S1.segna(sceltoId);
    if (detto) dici(detto);
  }

  // ── recupera ────────────────────────────────────────────────────────
  async function recupera() {
    const l = await chiedi("recuperi"); let scelto = null;
    const riga = (q) => el("button.riga", { "data-id": q.id, "aria-pressed": "false" }, mini(q), el("span.detto", {}, el("b", {}, q.tipo === "copia" ? q.nome : quando(q.t)), el("span", {}, q.tipo === "copia" ? quando(q.t) : q.vuoto ? T("r.foglioVuoto") : tessere(q) || Math.max(1, Math.round(q.peso / 1024)).toLocaleString() + " KB")));
    const gruppo = (tipo, t, d) => { const g = l.filter((q) => q.tipo === tipo); return g.length ? [el("h3", {}, T(t)), el("p.sotto", {}, T(d)), el("div.righe", {}, g.map(riga))] : []; };
    const box = el("div", {}, l.length ? [el("p", {}, T("r.cosa")), ...gruppo("sessione", "r.sessioni", "r.sessioniD"), ...gruppo("copia", "r.copie", "r.copieD")] : el("p.vuoto", {}, T("r.vuoto")));
    const vaiQui = () => scelto && apri(() => chiedi("recupera", scelto.id));
    scegliere(box, (id) => { scelto = l.find((q) => q.id === id); dici(""); piede([el("button.primo", { onclick: vaiQui }, T("r.apri"))]); Mosaico.foto(scelto.mini, "recupera"); }, vaiQui);
    vista("recupera", T("v.recupera"), box, l.length ? [el("span.suggerimento", {}, T("r.scegli"))] : [], { largo: true });
    Mosaico.mostra("recupera");
  }

  // ── uscite ──────────────────────────────────────────────────────────
  async function uscite(filtro) {
    filtro = typeof filtro === "string" ? filtro : "";
    const tutte = await chiedi("uscite"); let scelto = null;
    const tipi = ["tavola", "pdf", "stampa", "svg", "png", "linee"].filter((t) => tutte.some((u) => u.tipo === t)), l = tutte.filter((u) => !filtro || u.tipo === filtro);
    const box = el("div.righe", {}, l.length ? l.map((u) => el("button.riga" + (u.manca ? ".manca" : ""), { "data-id": u.id, "aria-pressed": "false", title: u.dove }, el("i.tipo." + u.tipo, {}, T("u." + u.tipo)),
      el("span.detto", {}, el("b", {}, u.nome), el("span", {}, elenco(quando(u.t), u.da && T("u.da", { nome: u.da }))), el("span", {}, u.manca ? T("u.manca") : u.tipo === "tavola" ? T(u.quanti === 1 ? "u.file1" : "u.file", { n: u.quanti, dove: u.dove }) : u.dove)))) : el("p.vuoto", {}, T("u.vuoto")));
    const apriQui = async () => { if (!scelto || scelto.manca) return scelto && dici(sbaglio({ codice: "manca" }), true); const r = await chiedi("apriUscita", scelto.id); if (!r.ok) dici(sbaglio(r), true); };
    scegliere(box, (id) => {
      scelto = l.find((u) => u.id === id); dici("");
      piede([!scelto.manca && el("button.primo", { onclick: apriQui }, T(scelto.tipo === "tavola" ? "u.apriCartella" : "u.apri")), !scelto.manca && scelto.tipo !== "tavola" && el("button", { onclick: async () => { const r = await chiedi("mostraUscita", scelto.id); if (!r.ok) dici(sbaglio(r), true); } }, T("p.mostra")),
        el("button", { onclick: async () => { await chiedi("togliUscita", scelto.id); uscite(filtro); } }, T("p.togli"))].filter(Boolean));
    }, apriQui);
    const filtri = tipi.length > 1 ? ["", ...tipi].map((t) => el("button.filtro", { "aria-pressed": String(t === filtro), onclick: () => uscite(t) }, T(t ? "u." + t : "u.tutte"))) : [];
    vista("uscite", T("v.uscite"), box, l.length ? [el("span.suggerimento", {}, T("u.scegli"))] : [], { largo: true, attrezzi: filtri });
    Mosaico.mostra("uscite");
  }

  // ── il computer ─────────────────────────────────────────────────────
  async function computer() {
    const c = await chiedi("computer"), GB = (n) => (n / 1073741824).toLocaleString(L === "en" ? "en-GB" : "it-IT", { maximumFractionDigits: n > 1e10 ? 0 : 1 });
    const debole = /swiftshader|basic render|llvmpipe|software/i.test(c.gpu || ""), poco = c.libero != null && c.libero < 2 * 1073741824;
    const scheda = String(c.gpu || "").replace(/^ANGLE \((.*)\)$/, "$1").replace(/ (\(0x[0-9a-f]+\) )?Direct3D.*$/i, "").replace(/^[^,]+, /, "");
    const V = [["versione", "c.versione", T("c.agg.cerco", { v: c.versione }), "bene"], ["scheda", "c.scheda", c.gpu ? scheda + (debole ? ". " + T("c.scheda.no") : "") : T("c.scheda.boh"), !c.gpu || debole ? "occhio" : "bene"],
      c.libero != null && ["spazio", "c.spazio", T(poco ? "c.spazio.poco" : "c.gb", { n: GB(c.libero) }), poco ? "occhio" : "bene"], ["memoria", "c.memoria", T("c.gb", { n: GB(c.memoria) }), "bene"],
      ["schermo", "c.schermo", T("c.schermoD", { w: c.schermo[0], h: c.schermo[1], k: Math.round(c.schermo[2] * 100) }), "bene"], ["sistema", "c.sistema", c.sistema + ", Electron " + c.electron, "bene"]].filter(Boolean);
    const dl = el("dl.esiti", {}, V.map(([id, n, d, e]) => el("div." + e, { id: "c-" + id }, el("i", { "aria-hidden": "true" }), el("dt", {}, T(n)), el("dd", {}, d))));
    const testo = () => "Mosaica Workspace Pro\n" + [...dl.children].map((r) => r.querySelector("dt").textContent + ": " + r.querySelector("dd").textContent).join("\n");
    vista("computer", T("v.computer"), [dl, el("div.lista", {},
      el("button", { onclick: () => apri(() => chiedi("sicura")) }, el("b", {}, T("c.sicura")), el("span", {}, T("c.sicuraD"))),
      el("div.coppia", {}, el("button", { onclick: () => chiedi("cartella", "dati") }, T("c.dati")), el("button", { onclick: () => chiedi("cartella", "registri") }, T("c.registri"))))],
      [el("button", { onclick: async () => { await chiedi("copiaTesto", testo()); dici(T("copiato")); } }, T("copia"))]);
    Mosaico.mostra("computer");
    const r = await chiedi("aggiornamenti"); if (inVista !== "computer" || !dl.isConnected) return;
    const riga = dl.querySelector("#c-versione"), dd = riga.querySelector("dd");
    dd.textContent = T(!r.ok ? "c.agg.boh" : r.nuova ? "c.agg.si" : "c.agg.no", { v: c.versione, n: r.versione || "" }); riga.className = r.ok && r.nuova ? "occhio" : "bene";
    if (r.ok && r.nuova) piede([el("button.primo", { onclick: () => apri(() => chiedi("aggiorna")) }, T("c.aggiorna")), ...[...$("piede").children].slice(1)]);
  }

  // ── guida e novità ──────────────────────────────────────────────────
  async function guida() {
    const n = await chiedi("novita"), corpo = el("div.novita");
    if (!n) corpo.append(el("p", {}, T("g.manca")));
    else {
      corpo.append(el("h3", {}, T("g.novita", { v: n.versione })));
      let ul = null;
      for (const riga of n.testo.split("\n")) {
        const v = /^\s+[+*-]\s+(.*)$/.exec(riga);
        if (/^\S.*:$/.test(riga)) { const t = riga.slice(0, -1).replace(/A'$/, "À"); corpo.append(el("h4", {}, t.charAt(0) + t.slice(1).toLocaleLowerCase("it"))); ul = el("ul"); corpo.append(ul); }
        else if (v && ul) ul.append(el("li", {}, v[1]));
        else if (riga.trim() && ul && ul.lastChild) ul.lastChild.textContent += " " + riga.trim();
      }
    }
    vista("guida", T("v.guida"), corpo, [el("button.primo", { onclick: async () => { const r = await chiedi("guida"); if (!r.ok) dici(T("e.guida"), true); } }, T("g.apri"))], { largo: true });
    Mosaico.mostra("guida");
  }

  // ── impostazioni ────────────────────────────────────────────────────
  function impostazioni() {
    const cambia = async (o) => { S.imp = await chiedi("impostazioni", o); Mosaico.quieto(!S.imp.animazione); dici(T("i.salvato")); };
    const spunta = (k) => el("label", {}, el("input", { type: "checkbox", name: k, checked: S.imp[k], onchange: (e) => cambia({ [k]: e.target.checked }) }), T("i." + k));
    const tondo = (nome, testo, acceso, f, sotto) => el("label", {}, el("input", { type: "radio", name: nome, checked: acceso, onchange: f }), el("span", {}, testo, sotto && el("small", {}, sotto)));
    vista("impostazioni", T("v.impostazioni"), [
      el("fieldset.fila", {}, el("legend", {}, T("i.lingua")), el("div", {}, [["it", "Italiano"], ["en", "English"]].map(([l, t]) => tondo("lingua", t, L === l, async () => { L = await chiedi("lingua", l); await aggiorna(); impostazioni(); dici(T("i.salvato")); })))),
      el("fieldset", {}, el("legend", {}, T("i.avvio")), tondo("mostra", T("i.mostra"), S.imp.mostra, () => cambia({ mostra: true })), tondo("mostra", T("i.subito"), !S.imp.mostra, () => cambia({ mostra: false }), T("i.subitoD")), spunta("torna")),
      el("fieldset", {}, el("legend", {}, T("k.cartelle")), spunta("cerca")),
      el("fieldset.fila", {}, el("legend", {}, T("i.conto")), el("div", {}, [0, 8, 15].map((n) => tondo("conto", n ? T("i.dopo", { n }) : T("i.mai"), S.imp.conto === n, () => cambia({ conto: n }))))),
      el("fieldset", {}, el("legend", {}, T("i.aspetto")), spunta("intero"), spunta("animazione"))
    ]);
    Mosaico.mostra("impostazioni");
  }

  // ── prova del mouse e della penna ───────────────────────────────────
  // Lo stesso motore di Mosaica: quello che arriva qui arriva sul foglio.
  function prova(quale) {
    const scheda = ["mouse", "penna"].map((q) => el("button.filtro", { "aria-pressed": String(q === quale), onclick: () => prova(q) }, T("m." + q)));
    const tela = el("canvas", { id: "pista" }), v = el("div", { id: "verdetto", role: "status" });
    const dico = (cl, t, d) => v.replaceChildren(el("b." + cl, {}, t), d);
    const A = new AbortController(), o = { capture: true, signal: A.signal, passive: false };
    const spie = (l, p) => el("ul.spie", {}, l.map((k) => el("li", { id: "s-" + k }, el("i", { "aria-hidden": "true" }), T(p + k))));
    const accendi = (k) => { const s = $("s-" + k); if (s) s.classList.add("acceso"); };
    let g, r;
    function misura() { const d = window.devicePixelRatio || 1; r = tela.getBoundingClientRect(); tela.width = Math.round(r.width * d); tela.height = Math.round(r.height * d); g = tela.getContext("2d"); g.scale(d, d); g.lineCap = g.lineJoin = "round"; g.strokeStyle = "#e3b23c"; g.fillStyle = "#e3b23c"; }
    // la lastra si allarga mentre la schermata compare: il riquadro si rimisura quando cambia davvero
    const RO = new ResizeObserver(() => { const q = tela.getBoundingClientRect(); if (Math.abs(q.width - r.width) > 0.5 || Math.abs(q.height - r.height) > 0.5) misura(); });
    window.addEventListener("contextmenu", (e) => e.preventDefault(), o);
    window.addEventListener("auxclick", (e) => { if (e.button > 2) e.preventDefault(); }, o);
    if (quale === "mouse") {
      vista("prova", T("v.prova"), [el("p", {}, T("m.cosa")), tela, spie(["0", "2", "1", "giro", "3", "4"], "m."), v, el("p.sotto", {}, T("m.nota"))], [], { largo: true, attrezzi: scheda });
      misura(); RO.observe(tela); dico("oro-t", T("m.aspetto"), T("m.aspettoD"));
      let giu = null;
      const su = (come) => {
        const q = giu, dura = performance.now() - q.t; giu = null; accendi(String(q.b));
        const t = { tasto: T("m." + q.b) };
        if (come === "perso") dico("male-t", T("m.perso", t), T("m.persoD"));
        else if (q.l >= 12) dico("bene-t", T("m.giusto", t), T("m.giustoD", { s: (dura / 1000).toLocaleString(L === "en" ? "en-GB" : "it-IT", { maximumFractionDigits: 1 }), n: q.n }));
        else if (dura < 150) dico("oro-t", T("m.corto", t), T("m.cortoD"));
        else dico("oro-t", T("m.fermo", t), T("m.fermoD"));
      };
      window.addEventListener("mousedown", (e) => {
        if (e.target !== tela) return; if (e.button > 0) e.preventDefault(); if (giu || e.button > 4) return;
        r = tela.getBoundingClientRect(); giu = { b: e.button, x: e.clientX, y: e.clientY, n: 0, l: 0, t: performance.now() };
        g.clearRect(0, 0, r.width, r.height); g.lineWidth = 5; g.beginPath(); g.arc(e.clientX - r.left, e.clientY - r.top, 4, 0, 7); g.fill();
        dico("oro-t", T("m.giu", { tasto: T("m." + e.button) }), T("m.giuD"));
      }, o);
      window.addEventListener("mousemove", (e) => {
        if (!giu) return; giu.l += Math.hypot(e.clientX - giu.x, e.clientY - giu.y); giu.n++;
        g.beginPath(); g.moveTo(giu.x - r.left, giu.y - r.top); g.lineTo(e.clientX - r.left, e.clientY - r.top); g.stroke(); giu.x = e.clientX; giu.y = e.clientY;
      }, o);
      window.addEventListener("mouseup", (e) => { if (e.button > 2) e.preventDefault(); if (giu && e.button === giu.b) su("rilascio"); }, o);
      window.addEventListener("blur", (e) => { if (e.target === window && giu) su("perso"); }, o);
      window.addEventListener("wheel", (e) => { if (e.target !== tela || e.ctrlKey) return; e.preventDefault(); accendi("giro"); if (!giu) dico("bene-t", T("m.girato"), T("m.giratoD")); }, o);
    } else {
      const barra = el("i"), pc = el("output", {}, "0%"), ago = el("i"), inc = el("output", {}, "—");
      vista("prova", T("v.prova"), [el("p", {}, T("w.cosa")), tela, el("div.misure", {}, el("span", {}, T("w.pressione")), el("span.barra", {}, barra), pc, el("span", {}, T("w.inclinazione")), el("span.quadrante", {}, ago), inc), spie(["punta", "basso", "alto", "gomma"], "w."), v],
        [el("button", { onclick: () => prova("penna") }, T("w.pulisci"))], { largo: true, attrezzi: scheda });
      misura(); RO.observe(tela); dico("oro-t", T("w.aspetto"), T("w.aspettoD"));
      let ult = null, min = 1, max = 0, campioni = 0, tilt = false, penna = false;
      const leggi = (e) => {
        const p = e.pressure || 0; barra.style.width = Math.round(p * 100) + "%"; pc.textContent = Math.round(p * 100) + "%";
        const tx = e.tiltX || 0, ty = e.tiltY || 0, a = Math.round((Math.atan(Math.hypot(Math.tan((tx * Math.PI) / 180), Math.tan((ty * Math.PI) / 180))) * 180) / Math.PI);
        if (tx || ty) tilt = true;
        inc.textContent = !tilt ? "—" : a < 3 ? T("w.dritta") : T("w.gradi", { n: a }); ago.style.transform = "rotate(" + (Math.atan2(ty, tx) * 180) / Math.PI + "deg) scaleX(" + Math.min(1, a / 60) + ")";
      };
      window.addEventListener("pointermove", (e) => {
        if (e.pointerType !== "pen") return; leggi(e);
        if (e.buttons & 2) accendi("basso"); if (e.buttons & 4) accendi("alto"); if (e.buttons & 32) accendi("gomma");
        if (!ult || e.pointerId !== ult.id) return;
        const L1 = e.getCoalescedEvents ? e.getCoalescedEvents() : []; for (const q of L1.length ? L1 : [e]) {
          const gomma = (e.buttons & 32) !== 0, x = q.clientX - r.left, y = q.clientY - r.top;
          g.globalCompositeOperation = gomma ? "destination-out" : "source-over"; g.lineWidth = gomma ? 8 + 24 * q.pressure : 1 + 17 * q.pressure;
          g.beginPath(); g.moveTo(ult.x, ult.y); g.lineTo(x, y); g.stroke(); ult.x = x; ult.y = y;
          min = Math.min(min, q.pressure); max = Math.max(max, q.pressure); campioni++;
        }
      }, o);
      window.addEventListener("pointerdown", (e) => {
        if (e.target !== tela) return; e.preventDefault(); r = tela.getBoundingClientRect();
        if (e.pointerType !== "pen") { if (!penna && e.pointerType === "mouse") dico("oro-t", T("w.mouse"), T("w.mouseD")); return; }
        penna = true; leggi(e); accendi(e.button === 5 ? "gomma" : e.button === 2 ? "basso" : e.button === 1 ? "alto" : "punta");
        ult = { id: e.pointerId, x: e.clientX - r.left, y: e.clientY - r.top }; try { tela.setPointerCapture(e.pointerId); } catch (_) {}
      }, o);
      const su = (e) => {
        if (!ult || e.pointerId !== ult.id) return; ult = null; barra.style.width = "0"; pc.textContent = "0%";
        if (campioni < 6) return;
        if (max - min < 0.03) dico("male-t", T("w.fissa"), T("w.fissaD"));
        else dico("bene-t", T("w.bene"), T("w.beneD", { a: Math.round(min * 100), b: Math.round(max * 100), incl: T(tilt ? "w.incl" : "w.noincl") }));
      };
      window.addEventListener("pointerup", su, o); window.addEventListener("pointercancel", su, o);
    }
    pulisci = () => { A.abort(); RO.disconnect(); }; Mosaico.mostra(quale);
  }

  // ════════════ tastiera e finestra ════════════
  let entrata = true;
  const schermo = (v) => { document.body.classList.toggle("intero", v); if (S) S.imp.intero = v; const c = document.querySelector("input[name=intero]"); if (c) c.checked = v; };
  window.avvio.quandoSchermo(schermo);
  $("riduci").addEventListener("click", () => chiedi("riduci"));
  $("chiudi").addEventListener("click", () => chiedi("esci"));
  document.addEventListener("keydown", (e) => {
    if (e.key === "F11") { e.preventDefault(); if (!entrata) fermaConto(); if (S && !e.repeat) chiedi("impostazioni", { intero: !document.body.classList.contains("intero") }); return; }
    if (entrata) { Mosaico.salta(); if (e.key !== "Tab") e.preventDefault(); return; }
    if (inVista) { if (e.key === "Escape") { e.preventDefault(); menu(); } return; }
    fermaConto();
    if (e.target !== lista && e.target !== document.body) return; // un pulsante dei recenti fa da sé
    if (e.key === "ArrowDown") scegli(scelta + 1); else if (e.key === "ArrowUp") scegli(scelta - 1); else if (e.key === "Home") scegli(0); else if (e.key === "End") scegli(VOCI.length - 1);
    else if (e.key === "Enter" || e.key === " ") { if (!e.repeat) vai(); } else return;
    e.preventDefault();
  });
  document.addEventListener("pointerdown", () => { if (entrata) Mosaico.salta(); else fermaConto(); });
  let rt = 0; window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { Mosaico.rifai(); if (!inVista && VOCI.length) scegli(scelta); }, 60); });

  // ── si comincia ─────────────────────────────────────────────────────
  (async () => {
    await aggiorna(); schermo(S.intero); await document.fonts.ready;
    const ferma = matchMedia("(prefers-reduced-motion: reduce)").matches;
    scegli(0);
    await Mosaico.entra(S.imp.animazione && !ferma);
    entrata = false; if (!inVista) { figura(); lista.focus(); partiConto(); }
    window.__pronto = true;
  })();
})();
