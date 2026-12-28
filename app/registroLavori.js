// registroLavori.js — la memoria dei lavori: i progetti aperti e i file esportati (cantiere «Avvio Mosaica», 27/12/2026).
//
// Detto con le mani: Mosaica sapeva salvare e aprire, ma non si ricordava niente. Qui si tiene un quaderno solo,
// userData/lavori.json: quali progetti si sono aperti e quando, che foglio e quante tessere hanno, e dove sono finite le
// tavole, i PDF, gli SVG e i PNG. Le miniature stanno accanto, in userData/miniature/. Il quaderno ricorda e basta: i
// file li tocca solo chi lo chiede dalla schermata di avvio (rinomina, duplica, Cestino).
//
// ⚠ Processo principale. Gli errori del quaderno non devono MAI fermare un salvataggio: chi chiama da main.js usa
//   usato() ed esportato(), che non lanciano.
"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const MAX_PROGETTI = 200; // aperti almeno una volta
const MAX_TROVATI = 1500; // visti sui dischi da cartelleMosaici.js, mai aperti da qui
const MAX_USCITE = 300;
const EST = ".msp.json";
const TIPI = ["tavola", "pdf", "stampa", "svg", "png", "linee"];
const APRIBILI = /(\.(pdf|png|svg|csv|jpe?g)|_(crediti|credits)( \(\d+\))?\.txt)$/i; // quello che si può aprire dall'elenco delle uscite
const COPIE = [".bak1", ".bak2"]; // le copie che main.js tiene accanto a ogni progetto

const chiave = (p) => crypto.createHash("sha1").update(path.resolve(p).toLowerCase()).digest("hex").slice(0, 20);
// Windows non distingue maiuscole e minuscole. Con molti progetti questo confronto si fa milioni di volte: si tiene a mente.
const piatti = new Map();
function piatto(p) {
  let v = piatti.get(p);
  if (v === undefined) {
    if (piatti.size > 20000) piatti.clear();
    piatti.set(p, (v = path.resolve(p).toLowerCase()));
  }
  return v;
}
const stesso = (a, b) => !!a && !!b && piatto(a) === piatto(b);
const senzaEst = (p) => path.basename(p).replace(/\.msp\.json$/i, "");

function apri({ cartella, eSessione }) {
  const FILE = path.join(cartella, "lavori.json");
  const MINI = path.join(cartella, "miniature");
  // progetti: tr = trovato sul disco e mai aperto da qui, via = tolto dall'elenco (il file c'è ancora)
  // cartelle: solo quelle che hanno una preferenza (fissa in alto, o tolta dall'elenco)
  let D = { v: 1, progetti: [], uscite: [], cartelle: [] };
  // il progetto che Mosaica ha aperto adesso: { p, s } — s = sessione salvata da sola, mai salvata a mano
  let corrente = null;

  // ───────────── il quaderno ─────────────
  const num = (v, max) => (Number.isFinite(+v) && +v > 0 ? Math.min(+v, max) : 0);
  function leggi() {
    let x = null;
    for (const f of [FILE, FILE + ".bak"]) {
      try {
        x = JSON.parse(fs.readFileSync(f, "utf8"));
        if (x && typeof x === "object") break;
      } catch (_) {
        x = null;
      }
    }
    if (!x) return false;
    const testo = (s) => typeof s === "string" && s.length > 0 && s.length < 2000;
    D.progetti = (Array.isArray(x.progetti) ? x.progetti : [])
      .filter((q) => q && testo(q.p) && /\.msp\.json$/i.test(q.p) && path.isAbsolute(q.p))
      .map((q) => ({ p: q.p, t: num(q.t, 9e15), fisso: q.fisso === true, s: q.s === true, v: q.v === true, tr: q.tr === true, via: q.via === true, w: num(q.w, 5000), h: num(q.h, 5000), n: num(q.n, 1e6) }));
    D.uscite = (Array.isArray(x.uscite) ? x.uscite : [])
      .filter((q) => q && testo(q.p) && path.isAbsolute(q.p) && TIPI.includes(q.tipo))
      .map((q) => ({ p: q.p, tipo: q.tipo, t: num(q.t, 9e15), da: testo(q.da) ? q.da : null, file: (Array.isArray(q.file) ? q.file : []).filter((n) => testo(n) && path.basename(n) === n).slice(0, 100) }));
    D.cartelle = (Array.isArray(x.cartelle) ? x.cartelle : [])
      .filter((q) => q && testo(q.p) && path.isAbsolute(q.p) && (q.fissa === true || q.via === true)).slice(0, 500)
      .map((q) => ({ p: q.p, fissa: q.fissa === true, via: q.via === true }));
    return true;
  }
  function scrivi() {
    // i fissi restano sempre; degli altri, i più recenti
    D.progetti.sort((a, b) => b.t - a.t);
    let liberi = MAX_PROGETTI, trovati = MAX_TROVATI;
    D.progetti = D.progetti.filter((q) => q.fisso || (q.tr || q.via ? trovati-- > 0 : liberi-- > 0));
    D.uscite.sort((a, b) => b.t - a.t);
    D.uscite.length = Math.min(D.uscite.length, MAX_USCITE);
    try {
      const t = FILE + ".tmp";
      fs.writeFileSync(t, JSON.stringify(D), "utf8");
      try {
        fs.copyFileSync(FILE, FILE + ".bak");
      } catch (_) {}
      fs.renameSync(t, FILE);
    } catch (e) {
      console.warn("[lavori] quaderno non scritto:", e.message);
    }
  }
  const primaVolta = !leggi();

  const trova = (p) => D.progetti.find((q) => stesso(q.p, p));
  const perId = (id) => D.progetti.find((q) => chiave(q.p) === id);
  const fileMini = (p) => path.join(MINI, chiave(p) + ".jpg");

  // ───────────── quello che succede in Mosaica ─────────────
  // Un progetto è stato aperto o salvato.
  function usato(p, opz) {
    try {
      if (typeof p !== "string" || !/\.msp\.json$/i.test(p)) return;
      const s = !!(eSessione && eSessione(p));
      let q = trova(p);
      if (opz && opz.trovato) {
        // visto su un disco: entra in elenco, ma non è «l'ultimo aperto» e non torna se era stato tolto
        if (!q) D.progetti.push({ p, t: opz.t || 0, fisso: false, s, v: s, tr: true, via: false, w: 0, h: 0, n: 0 });
        else {
          if (opz.scopri) q.via = false;
          if (q.tr && opz.t) q.t = opz.t;
        }
        if (!opz.dopo) scrivi();
        return;
      }
      if (!q) D.progetti.push((q = { p, t: 0, fisso: false, s, v: s, tr: false, via: false, w: 0, h: 0, n: 0 }));
      q.tr = q.via = false;
      q.p = p;
      q.s = s;
      q.t = (opz && opz.t) || Date.now();
      if (!(opz && opz.soloElenco)) corrente = { p, s };
      if (!(opz && opz.dopo)) scrivi();
    } catch (e) {
      console.warn("[lavori]", e.message);
    }
  }
  // La pagina ha mandato la fotografia del foglio.
  function fotografato(p, f) {
    try {
      const q = trova(p);
      if (!q || !f) return;
      q.w = num(f.w, 5000);
      q.h = num(f.h, 5000);
      q.n = Math.round(num(f.n, 1e6));
      q.v = f.vuoto === true;
      const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(f.img || "").slice(0, 400000));
      if (m) {
        fs.mkdirSync(MINI, { recursive: true });
        fs.writeFileSync(fileMini(p), Buffer.from(m[1], "base64"));
      }
      scrivi();
    } catch (e) {
      console.warn("[lavori] fotografia:", e.message);
    }
  }
  // Un'esportazione RIUSCITA. p = il file, o la cartella della Tavola (e allora `file` sono i nomi).
  function esportato(tipo, p, da, file) {
    try {
      if (!TIPI.includes(tipo) || typeof p !== "string" || !path.isAbsolute(p)) return;
      const nomi = (file || []).slice(0, 100);
      // lo stesso file riscritto non fa due righe; due tavole nella stessa cartella ma di progetti diversi sì
      const gia = D.uscite.findIndex((u) => u.tipo === tipo && stesso(u.p, p) && (tipo !== "tavola" || (u.da || "") === (da || "")));
      if (gia >= 0) D.uscite.splice(gia, 1);
      D.uscite.push({ p, tipo, t: Date.now(), da: da || null, file: nomi });
      scrivi();
    } catch (e) {
      console.warn("[lavori]", e.message);
    }
  }

  // ───────────── gli elenchi per la schermata di avvio ─────────────
  // Una chiavetta tolta o una cartella di rete lenta non devono bloccare la schermata: si aspetta poco.
  const stat = (p) => Promise.race([fs.promises.stat(p).catch(() => null), new Promise((r) => setTimeout(() => r(null), 1500))]);
  function miniatura(p) {
    try {
      return "data:image/jpeg;base64," + fs.readFileSync(fileMini(p)).toString("base64");
    } catch (_) {
      return null;
    }
  }
  async function progetti() {
    const l = await Promise.all(
      D.progetti.filter((q) => !q.via).map(async (q) => {
        const st = await stat(q.p);
        return { id: chiave(q.p), tr: q.tr, nome: senzaEst(q.p), dove: path.dirname(q.p), t: q.t, fisso: q.fisso, sessione: q.s, vuoto: q.v === true, w: q.w, h: q.h, n: q.n, peso: st ? st.size : 0, manca: !st };
      })
    );
    return l.filter((x) => !((x.sessione || x.tr) && x.manca && !x.fisso)).sort((a, b) => b.t - a.t);
  }
  // Un progetto solo, per la vista di una cartella (che c'è, l'ha appena visto chi chiama).
  function scheda(id) {
    const q = perId(id);
    return q ? { id, nome: senzaEst(q.p), dove: path.dirname(q.p), t: q.t, fisso: q.fisso, sessione: false, w: q.w, h: q.h, n: q.n, manca: false, mini: miniatura(q.p) } : null;
  }
  // Le sessioni salvate da sole e le copie accanto ai progetti.
  async function recuperi(cartellaSessioni) {
    const out = [];
    let nomi = [];
    try {
      nomi = await fs.promises.readdir(cartellaSessioni);
    } catch (_) {}
    for (const n of nomi) {
      const p = path.join(cartellaSessioni, n);
      if (!eSessione(p)) continue;
      const st = await stat(p), q = trova(p);
      if (st && st.size) out.push({ id: chiave(p), tipo: "sessione", nome: senzaEst(p), t: st.mtimeMs, peso: st.size, n: q ? q.n : 0, vuoto: !!q && q.n > 0 && q.v === true, _p: p });
    }
    await Promise.all(
      D.progetti.filter((x) => !x.s).flatMap((q) => COPIE.map(async (c) => {
        const p = q.p + c, st = await stat(p);
        if (st && st.size) out.push({ id: chiave(p), tipo: "copia", nome: senzaEst(q.p), t: st.mtimeMs, peso: st.size, n: 0, _p: p });
      }))
    );
    return out.sort((a, b) => b.t - a.t);
  }
  async function uscite() {
    return Promise.all(
      D.uscite.map(async (u) => {
        const st = await stat(u.p);
        let ci = 0;
        if (st && u.tipo === "tavola") for (const n of u.file) if (await stat(path.join(u.p, n))) ci++;
        return {
          id: chiave(u.p) + "-" + u.tipo + "-" + (u.da ? chiave(u.da).slice(0, 6) : "0"), tipo: u.tipo, nome: path.basename(u.p) || u.p, dove: u.tipo === "tavola" ? u.p : path.dirname(u.p), t: u.t,
          da: u.da ? senzaEst(u.da) : "", daId: u.da && trova(u.da) ? chiave(u.da) : "", quanti: u.file.length, ci, peso: st && u.tipo !== "tavola" ? st.size : 0, manca: !st || (u.tipo === "tavola" && u.file.length > 0 && !ci)
        };
      })
    );
  }
  const uscitaPerId = (id) => D.uscite.find((u) => chiave(u.p) + "-" + u.tipo + "-" + (u.da ? chiave(u.da).slice(0, 6) : "0") === id);

  // ───────────── mettere ordine ─────────────
  // Un nome che Windows accetta. Restituisce il nome pulito o null.
  function nomeBuono(n) {
    n = String(n == null ? "" : n).normalize("NFC").trim().replace(/\.msp\.json$/i, "").trim();
    if (!n || n.length > 120 || /[\\/:*?"<>|\x00-\x1f]/.test(n) || /[. ]$/.test(n) || /^\.+$/.test(n)) return null;
    if (/^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(n)) return null;
    return n;
  }
  function spostaMini(da, a) {
    try {
      fs.renameSync(fileMini(da), fileMini(a));
    } catch (_) {}
  }
  function rinomina(id, nome) {
    const q = perId(id), n = nomeBuono(nome);
    if (!q) return { ok: false, codice: "manca" };
    if (!n) return { ok: false, codice: "nome" };
    const da = q.p, a = path.join(path.dirname(da), n + EST);
    if (a === da) return { ok: true, id };
    if (!fs.existsSync(da)) return { ok: false, codice: "manca" };
    // «Fiore» → «fiore» è lo stesso file per Windows: si può
    if (fs.existsSync(a) && !stesso(a, da)) return { ok: false, codice: "esiste" };
    return trasloca(q, a);
  }
  // Un file da qui a lì, anche su un altro disco. Non sovrascrive mai: chi chiama ha già guardato che «a» sia libero.
  function porta(da, a) {
    try {
      fs.renameSync(da, a);
    } catch (e) {
      if (e.code !== "EXDEV") throw e;
      fs.copyFileSync(da, a, fs.constants.COPYFILE_EXCL);
      if (fs.statSync(a).size !== fs.statSync(da).size) {
        fs.unlinkSync(a);
        throw new Error("copia incompleta");
      }
      fs.unlinkSync(da);
    }
  }
  // Il progetto cambia posto o nome, e si porta dietro le copie .bak, la miniatura e le uscite che lo nominano.
  function trasloca(q, a) {
    const da = q.p;
    try {
      porta(da, a);
    } catch (e) {
      return { ok: false, codice: "scrittura", perche: e.message };
    }
    for (const c of COPIE) {
      try {
        if (fs.existsSync(da + c) && !(fs.existsSync(a + c) && !stesso(a, da))) porta(da + c, a + c);
      } catch (_) {}
    }
    if (!stesso(da, a)) spostaMini(da, a);
    D.progetti = D.progetti.filter((x) => x === q || !stesso(x.p, a));
    q.p = a;
    for (const u of D.uscite) if (stesso(u.da, da)) u.da = a;
    scrivi();
    return { ok: true, id: chiave(a), da, a };
  }
  function sposta(id, cartella) {
    const q = perId(id);
    if (!q || !fs.existsSync(q.p)) return { ok: false, codice: "manca" };
    const a = path.join(cartella, path.basename(q.p));
    if (stesso(a, q.p)) return { ok: true, id, fermo: true };
    if (fs.existsSync(a)) return { ok: false, codice: "esiste" };
    return trasloca(q, a);
  }
  // Un file esportato ha cambiato posto o nome.
  function uscitaSpostata(da, a) {
    let c = false;
    for (const u of D.uscite) if (stesso(u.p, da)) { u.p = a; c = true; }
    if (c) scrivi();
  }
  // Una cartella intera ha cambiato nome: tutto quello che ci sta dentro cambia percorso. Restituisce i progetti spostati.
  function cartellaSpostata(da, a) {
    const D0 = path.resolve(da).toLowerCase(), nuovo = (p) => {
      const r = path.resolve(p), l = r.toLowerCase();
      return l === D0 ? a : l.startsWith(D0 + path.sep) ? path.join(a, r.slice(D0.length + 1)) : null;
    };
    const mossi = [];
    for (const q of D.progetti) { const n = nuovo(q.p); if (n) { spostaMini(q.p, n); mossi.push({ da: q.p, a: n }); q.p = n; } }
    for (const u of D.uscite) { u.p = nuovo(u.p) || u.p; if (u.da) u.da = nuovo(u.da) || u.da; }
    for (const c of D.cartelle) c.p = nuovo(c.p) || c.p;
    scrivi();
    return mossi;
  }
  // Le preferenze di una cartella: fissa in alto, o tolta dall'elenco.
  const prefCartella = (p) => D.cartelle.find((c) => stesso(c.p, p)) || { p, fissa: false, via: false };
  function segnaCartella(p, n) {
    const c = { ...prefCartella(p), ...n };
    D.cartelle = D.cartelle.filter((x) => !stesso(x.p, p));
    if (c.fissa || c.via) D.cartelle.push(c);
    scrivi();
  }
  function duplica(id, parola) {
    const q = perId(id);
    if (!q || !fs.existsSync(q.p)) return { ok: false, codice: "manca" };
    const dir = path.dirname(q.p), base = senzaEst(q.p).slice(0, 100);
    let a = null;
    for (let i = 1; i < 1000 && !a; i++) {
      const c = path.join(dir, base + " " + parola + (i > 1 ? " " + i : "") + EST);
      if (!fs.existsSync(c)) a = c;
    }
    if (!a) return { ok: false, codice: "esiste" };
    try {
      fs.copyFileSync(q.p, a, fs.constants.COPYFILE_EXCL);
    } catch (e) {
      return { ok: false, codice: "scrittura", perche: e.message };
    }
    try {
      fs.copyFileSync(fileMini(q.p), fileMini(a));
    } catch (_) {}
    D.progetti.push({ p: a, t: Date.now(), fisso: false, s: false, v: false, tr: q.tr, via: false, w: q.w, h: q.h, n: q.n });
    scrivi();
    return { ok: true, id: chiave(a), a };
  }
  function togliMini(p) {
    try {
      fs.unlinkSync(fileMini(p));
    } catch (_) {}
  }
  // Nel Cestino di Windows, insieme alle sue copie. `butta` è shell.trashItem: mai cancellare per sempre.
  async function cestina(id, butta) {
    const q = perId(id);
    if (!q) return { ok: false, codice: "manca" };
    if (!fs.existsSync(q.p)) return { ok: false, codice: "manca" };
    try {
      await butta(q.p);
    } catch (e) {
      return { ok: false, codice: "cestino", perche: e.message };
    }
    for (const c of COPIE) {
      try {
        if (fs.existsSync(q.p + c)) await butta(q.p + c);
      } catch (_) {}
    }
    const p = q.p;
    D.progetti = D.progetti.filter((x) => x !== q);
    togliMini(p);
    scrivi();
    return { ok: true, p };
  }
  function togli(id) {
    const q = perId(id);
    if (!q) return { ok: false, codice: "manca" };
    q.via = true; // resta nel quaderno, o la ricerca sui dischi lo rimetterebbe in elenco
    q.fisso = false;
    scrivi();
    return { ok: true };
  }
  function fissa(id, v) {
    const q = perId(id);
    if (!q) return { ok: false, codice: "manca" };
    q.fisso = v === true;
    scrivi();
    return { ok: true };
  }
  function togliUscita(id) {
    const u = uscitaPerId(id);
    if (!u) return { ok: false, codice: "manca" };
    D.uscite = D.uscite.filter((x) => x !== u);
    scrivi();
    return { ok: true };
  }
  // I progetti già sul disco: la cartella scelta e quelle dentro, fino a due piani. Non si aprono: solo i nomi.
  async function cerca(dir, piani) {
    let n = 0, visti = 0;
    const giro = async (d, k) => {
      let l = [];
      try {
        l = await fs.promises.readdir(d, { withFileTypes: true });
      } catch (_) {
        return;
      }
      for (const e of l) {
        if (++visti > 20000 || n >= MAX_PROGETTI) return;
        const p = path.join(d, e.name);
        if (e.isFile() && /\.msp\.json$/i.test(e.name) && !eSessione(p) && !(trova(p) && !trova(p).via)) {
          const st = await stat(p);
          if (st && st.size) {
            usato(p, { t: st.mtimeMs, trovato: true, scopri: true, dopo: true });
            n++;
          }
        } else if (e.isDirectory() && k > 0 && !/^(node_modules|\$recycle\.bin|\..*)$/i.test(e.name)) await giro(p, k - 1);
      }
    };
    await giro(dir, piani);
    if (n) scrivi();
    return n;
  }
  // Le miniature di progetti che non ci sono più nel quaderno.
  function pulisci() {
    try {
      const vive = new Set(D.progetti.map((q) => chiave(q.p) + ".jpg"));
      for (const f of fs.readdirSync(MINI)) if (/^[0-9a-f]{20}\.jpg$/.test(f) && !vive.has(f)) fs.unlinkSync(path.join(MINI, f));
    } catch (_) {}
  }

  return {
    primaVolta, usato, fotografato, esportato, progetti, scheda, recuperi, uscite, rinomina, sposta, porta, uscitaSpostata, cartellaSpostata, prefCartella, segnaCartella, nomeBuono, scrivi, duplica, cestina, togli, fissa, togliUscita, cerca, pulisci,
    miniatura: (id) => { const q = perId(id); return q ? miniatura(q.p) : null; },
    cartelleSegnate: () => D.cartelle.map((c) => ({ ...c })),
    percorso: (id) => { const q = perId(id); return q ? q.p : null; },
    uscita: (id) => uscitaPerId(id) || null,
    apribile: (p) => APRIBILI.test(p),
    corrente: () => corrente,
    nessuno: () => { corrente = null; },
    ultimaCartella: () => { const q = D.progetti.find((x) => !x.s && !x.tr && fs.existsSync(path.dirname(x.p))); return q ? path.dirname(q.p) : null; }
  };
}

// Il file è un progetto di Mosaica? Stessa regola di eUnProgetto() in renderer.js, più il file rotto a metà.
function leggiProgetto(p) {
  let testo;
  try {
    testo = fs.readFileSync(p, "utf8");
  } catch (e) {
    return { ok: false, codice: e.code === "ENOENT" ? "manca" : "lettura" };
  }
  try {
    const d = JSON.parse(testo);
    const tela = d && d.canvas && typeof d.canvas === "string" ? null : (d && d.canvas) || d;
    if (!d || typeof d !== "object" || !(typeof d.canvas === "string" || Array.isArray(tela && tela.objects))) return { ok: false, codice: "nonProgetto" };
  } catch (_) {
    return { ok: false, codice: "rovinato" };
  }
  return { ok: true, testo };
}

module.exports = { apri, leggiProgetto, chiave, stesso, senzaEst };
