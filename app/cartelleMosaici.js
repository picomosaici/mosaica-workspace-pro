// cartelleMosaici.js — le cartelle dei mosaici: trovarle sui dischi e metterci ordine (cantiere «Avvio Mosaica», 27/12/2026).
//
// Detto con le mani: quando si apre la schermata di avvio, qui si fa il giro dei dischi e delle chiavette e si guardano i
// NOMI dei file. Dove c'è un .msp.json c'è un mosaico, e quella è una cartella di mosaici. Nessun file viene aperto.
// Poi si può entrare nella cartella: progetti, sottocartelle, tavole, PDF, SVG, immagini.
//
// ⚠ Processo principale. La pagina conosce solo numeri (id): i percorsi stanno in `visti`, e ci entra soltanto quello che
//   questo file ha elencato. Il giro si ferma quando si apre il foglio: il disco serve a Mosaica.
"use strict";
const fs = require("fs");
const path = require("path");
const { chiave, stesso, senzaEst } = require("./registroLavori");

const PROG = /\.msp\.json$/i;
const FILE = /(\.(pdf|svg|png|jpe?g|csv)|_(crediti|credits)( \(\d+\))?\.txt)$/i; // i crediti dei modelli 3D li scrive Mosaica
// dove i mosaici non stanno: Windows, i programmi, i dati nascosti dei programmi, il Cestino
const MAI = /^(windows|windows\.old|program files.*|programdata|appdata|\$.*|system volume information|recovery|perflogs|msocache|node_modules|site-packages|__pycache__|\..*)$/i;
const PROFONDO = 14, TANTE = 600000;

// I dischi collegati: le lettere di Windows che rispondono in fretta. (Sul banco si sostituisce.)
async function dischi() {
  if (process.platform !== "win32") return [];
  const l = [];
  await Promise.all([..."CDEFGHIJKLMNOPQRSTUVWXYZ"].map(async (c) => {
    const ok = await Promise.race([fs.promises.access(c + ":\\").then(() => true, () => false), new Promise((r) => setTimeout(() => r(false), 1500))]);
    if (ok) l.push(c + ":\\");
  }));
  return l.sort();
}

// d: { lavori, casa: { home, desktop, documenti, scaricati, immagini }, progetti: cartella di Mosaica, eSessione, avvisa, nativeImage }
function crea(d) {
  const { lavori, eSessione } = d;
  const basso = (p) => path.resolve(p).toLowerCase();
  const dentroA = (p, d0) => basso(p).startsWith(basso(d0).replace(/[\\/]$/, "") + path.sep);

  // ───────────── il giro dei dischi ─────────────
  const st = { attiva: false, guardate: 0, trovati: 0, disco: "", cambi: 0 }; // cambi: si è staccato un disco, l'elenco va ridisegnato
  let turno = 0, noti = [], sorveglia = 0, viste = new Set(), detto = 0;
  const dico = (subito) => {
    if (!subito && Date.now() - detto < 700) return;
    detto = Date.now();
    d.avvisa({ ...st });
  };
  async function guarda(radice, mio) {
    // in larghezza: prima le cartelle vicine alla radice. Due alla volta, per non impegnare il disco
    let coda = [{ p: radice, k: 0 }], testa = 0;
    const uno = async () => {
      while (testa < coda.length) {
        if (mio !== turno || viste.size > TANTE) return;
        const { p, k } = coda[testa++];
        if (testa > 5000) { coda = coda.slice(testa); testa = 0; }
        const b = basso(p);
        if (viste.has(b)) continue;
        viste.add(b);
        let l;
        try { l = await fs.promises.readdir(p, { withFileTypes: true }); } catch (_) { continue; }
        if (mio !== turno) return;
        st.guardate++;
        for (const e of l) {
          const f = path.join(p, e.name);
          if (e.isDirectory()) { if (k < PROFONDO && !MAI.test(e.name)) coda.push({ p: f, k: k + 1 }); } // i collegamenti ad altre cartelle non si seguono
          else if (e.isFile() && PROG.test(e.name) && !eSessione(f)) {
            const s = await fs.promises.stat(f).catch(() => null);
            if (s && s.size) { lavori.usato(f, { trovato: true, t: s.mtimeMs, dopo: true }); st.trovati++; }
          }
        }
        dico();
      }
    };
    const altro = async () => { await new Promise((r) => setTimeout(r, 40)); await uno(); };
    await Promise.all([uno(), altro()]);
    if (testa < coda.length && mio === turno && viste.size <= TANTE) await uno();
  }
  async function cerca(radici) {
    const mio = ++turno;
    if (!radici) viste = new Set();
    Object.assign(st, { attiva: true, guardate: 0, trovati: 0 });
    dico(true);
    try {
      noti = await module.exports.dischi();
      const c = d.casa, prima = radici || [d.progetti, c.desktop, c.documenti, c.immagini, c.scaricati, c.home, ...noti];
      for (const r of prima) {
        if (mio !== turno) return;
        if (!r) continue;
        for (const x of radici ? [r] : []) for (const v of [...viste]) if (v === basso(x) || dentroA(v, x)) viste.delete(v); // una chiavetta rimessa si riguarda
        st.disco = r;
        await guarda(r, mio);
        if (mio === turno && st.trovati) lavori.scrivi();
      }
    } finally {
      if (mio === turno) { st.attiva = false; st.disco = ""; conti.clear(); dico(true); }
    }
  }
  function parti() {
    cerca();
    clearInterval(sorveglia);
    // una chiavetta infilata mentre la schermata è aperta
    sorveglia = setInterval(async () => {
      if (st.attiva) return;
      const ora = await module.exports.dischi(), nuovi = ora.filter((x) => !noti.includes(x)), tolti = noti.some((x) => !ora.includes(x));
      noti = ora;
      if (nuovi.length && !st.attiva) cerca(nuovi);
      else if (tolti) { conti.clear(); st.cambi++; dico(true); }
    }, 5000);
  }
  function ferma() {
    clearInterval(sorveglia);
    turno++;
    if (st.attiva) lavori.scrivi();
    st.attiva = false;
  }

  // ───────────── l'elenco delle cartelle ─────────────
  const visti = new Map(); // id → { p, tipo }
  const vedo = (p, tipo) => { const id = chiave(p); visti.set(id, { p, tipo }); return id; };
  const trovo = (id, tipo) => { const v = visti.get(String(id)); return v && (!tipo || v.tipo === tipo) ? v.p : null; };
  // Desktop, Documenti, la radice di un disco: contengono di tutto, non si prendono dentro le altre e non si rinominano
  const larga = (p) => [d.casa.home, d.casa.desktop, d.casa.documenti, d.casa.scaricati, d.casa.immagini].some((x) => x && stesso(x, p)) || path.dirname(path.resolve(p)) === path.resolve(p);
  const ferme = (p) => larga(p) || stesso(p, d.progetti);

  // Quanti progetti e quanti file, fino a tre piani sotto. Il conto si tiene per un minuto.
  const conti = new Map();
  async function conta(dir) {
    const c = conti.get(basso(dir));
    if (c && Date.now() - c.quando < 60000) return c;
    const r = { quando: Date.now(), progetti: 0, file: 0, altre: 0 };
    let visto = 0;
    const giro = async (p, k) => {
      let l;
      try { l = await fs.promises.readdir(p, { withFileTypes: true }); } catch (_) { return; }
      for (const e of l) {
        if (++visto > 4000) return;
        if (e.isFile()) { if (PROG.test(e.name)) { if (!eSessione(path.join(p, e.name))) r.progetti++; } else if (FILE.test(e.name)) r.file++; }
        else if (e.isDirectory() && !MAI.test(e.name)) { if (k === 0) r.altre++; if (k < 3 && !larga(dir)) await giro(path.join(p, e.name), k + 1); }
      }
    };
    await giro(dir, 0);
    conti.set(basso(dir), r);
    return r;
  }
  async function cartelle() {
    const pr = (await lavori.progetti()).filter((q) => !q.sessione && !q.manca);
    const segnate = lavori.cartelleSegnate(), nascoste = new Map(segnate.filter((c) => c.via).map((c) => [basso(c.p), c.p])), fisse = new Set(segnate.filter((c) => c.fissa).map((c) => basso(c.p)));
    // le cartelle che contengono p, dalla più vicina in su (p esclusa)
    const sopra = function* (p) {
      for (let a = path.dirname(p); ; a = path.dirname(a)) { yield a; if (path.dirname(a) === a) return; }
    };
    const fuori = (p) => { if (nascoste.has(basso(p))) return true; for (const a of sopra(p)) if (nascoste.has(basso(a)) && !larga(a)) return true; return false; };
    const dove = new Map();
    for (const q of pr) if (!dove.has(basso(q.dove)) && !fuori(q.dove)) dove.set(basso(q.dove), q.dove);
    for (const c of segnate) if (c.fissa) dove.set(basso(c.p), c.p);
    // una cartella dentro un'altra cartella di mosaici si trova lì dentro, a meno che non sia fissata in alto
    const madre = (p) => { for (const a of sopra(p)) if (dove.has(basso(a)) && !larga(a)) return basso(a); return null; };
    const suoi = new Map([...dove].filter(([b, p]) => fisse.has(b) || !madre(p)).map(([b]) => [b, []]));
    for (const q of pr) {
      if (suoi.has(basso(q.dove))) suoi.get(basso(q.dove)).push(q);
      for (const a of sopra(q.dove)) if (suoi.has(basso(a)) && !larga(a)) suoi.get(basso(a)).push(q);
    }
    const out = [];
    for (const [b, l] of suoi) {
      const p = dove.get(b), n = await conta(p), mosaica = stesso(p, d.progetti), su = path.dirname(p);
      out.push({
        id: vedo(p, "cartella"), nome: mosaica ? "" : path.basename(p) || p, mosaica, dove: p, in: mosaica || su === p ? "" : path.basename(su) || su, ferma: ferme(p), fissa: fisse.has(b), manca: !fs.existsSync(p),
        progetti: n.progetti, file: n.file, altre: n.altre, t: Math.max(0, ...l.map((q) => q.t)), _l: l
      });
    }
    out.sort((a, b) => b.fissa - a.fissa || b.t - a.t);
    return out.map(({ _l, ...c }) => ({ ...c, mini: _l.slice(0, 40).map((q) => lavori.miniatura(q.id)).filter(Boolean).slice(0, 4) }));
  }

  // ───────────── dentro una cartella ─────────────
  async function dentro(id) {
    const p = trovo(id, "cartella");
    if (!p) return { ok: false, codice: "manca" };
    let l;
    try { l = await fs.promises.readdir(p, { withFileTypes: true }); } catch (_) { return { ok: false, codice: "manca" }; }
    const out = { ok: true, id: String(id), nome: stesso(p, d.progetti) ? "" : path.basename(p) || p, mosaica: stesso(p, d.progetti), dove: p, ferma: ferme(p), su: null, cartelle: [], progetti: [], file: [], altri: 0 };
    const su = path.dirname(p);
    if (!larga(p) && !ferme(p) && visti.has(chiave(su)) && visti.get(chiave(su)).tipo === "cartella") out.su = { id: chiave(su), nome: path.basename(su) || su };
    const suoi = [];
    let nuovi = false;
    await Promise.all(l.map(async (e) => {
      const f = path.join(p, e.name);
      if (e.isDirectory()) {
        if (MAI.test(e.name)) return;
        const n = await conta(f);
        // nel Desktop o nei Documenti si fanno vedere solo le sottocartelle che c'entrano
        if (larga(p) && !n.progetti) return;
        out.cartelle.push({ id: vedo(f, "cartella"), tipo: "cartella", nome: e.name, progetti: n.progetti, file: n.file, ferma: ferme(f) });
      } else if (e.isFile()) {
        const s = PROG.test(e.name) || FILE.test(e.name) ? await fs.promises.stat(f).catch(() => null) : null;
        if (!s) out.altri++;
        else if (PROG.test(e.name)) {
          if (eSessione(f)) return;
          lavori.usato(f, { trovato: true, t: s.mtimeMs, dopo: true }); nuovi = true;
          suoi.push(chiave(f));
        } else out.file.push({ id: vedo(f, "file"), tipo: path.extname(f).slice(1).toLowerCase().replace("jpeg", "jpg"), nome: e.name, t: s.mtimeMs, peso: s.size });
      }
    }));
    if (nuovi) lavori.scrivi();
    out.progetti = suoi.map((x) => lavori.scheda(x)).filter(Boolean);
    const perNome = (a, b) => a.nome.localeCompare(b.nome, undefined, { numeric: true, sensitivity: "base" });
    out.cartelle.sort(perNome); out.progetti.sort((a, b) => b.t - a.t); out.file.sort(perNome);
    out.quanti = out.file.length;
    out.file = out.file.slice(0, 500);
    return out;
  }

  // ───────────── le anteprime dei file ─────────────
  const foto = new Map();
  async function anteprima(id) {
    const p = trovo(id, "file");
    if (!p || /\.(csv|txt)$/i.test(p)) return null;
    try {
      const s = await fs.promises.stat(p), k = p + s.mtimeMs;
      if (foto.has(k)) return foto.get(k);
      let u = null;
      if (/\.svg$/i.test(p)) {
        if (s.size < 1.5e6) u = "data:image/svg+xml;base64," + (await fs.promises.readFile(p)).toString("base64");
      } else {
        let im = null;
        try { im = await d.nativeImage.createThumbnailFromPath(p, { width: 320, height: 320 }); } catch (_) {}
        if ((!im || im.isEmpty()) && /\.(png|jpe?g)$/i.test(p) && s.size < 3e7) {
          im = d.nativeImage.createFromPath(p);
          const z = im.getSize(), f = 320 / Math.max(z.width, z.height, 1);
          if (f < 1) im = im.resize({ width: Math.max(1, Math.round(z.width * f)), height: Math.max(1, Math.round(z.height * f)) });
        }
        if (im && !im.isEmpty()) u = im.toDataURL();
      }
      foto.set(k, u);
      if (foto.size > 300) foto.delete(foto.keys().next().value);
      return u;
    } catch (_) {
      return null;
    }
  }

  // ───────────── mettere ordine ─────────────
  const no = (codice) => ({ ok: false, codice });
  function nuova(id, nome) {
    const p = trovo(id, "cartella"), n = lavori.nomeBuono(nome);
    if (!p) return no("manca");
    if (!n) return no("nome");
    const a = path.join(p, n);
    if (fs.existsSync(a)) return no("esisteC");
    try { fs.mkdirSync(a); } catch (_) { return no("scrittura"); }
    conti.clear();
    return { ok: true, id: vedo(a, "cartella") };
  }
  function rinomina(id, nome) {
    const v = visti.get(String(id)), n = lavori.nomeBuono(nome);
    if (!v || !fs.existsSync(v.p)) return no("manca");
    if (!n) return no("nome");
    if (v.tipo === "cartella" && ferme(v.p)) return no("ferma");
    const a = path.join(path.dirname(v.p), v.tipo === "file" ? n.replace(new RegExp("\\" + path.extname(v.p) + "$", "i"), "") + path.extname(v.p) : n);
    if (a === v.p) return { ok: true, id };
    if (fs.existsSync(a) && !stesso(a, v.p)) return no(v.tipo === "file" ? "esisteF" : "esisteC");
    try { fs.renameSync(v.p, a); } catch (_) { return no(v.tipo === "file" ? "scrittura" : "occupata"); }
    conti.clear();
    if (v.tipo === "file") { lavori.uscitaSpostata(v.p, a); return { ok: true, id: vedo(a, "file") }; }
    for (const m of lavori.cartellaSpostata(v.p, a)) d.autoApertura(m.da, m.a);
    for (const x of visti.values()) if (dentroA(x.p, v.p)) x.p = path.join(a, path.resolve(x.p).slice(path.resolve(v.p).length + 1));
    return { ok: true, id: vedo(a, "cartella") };
  }
  // dove: una cartella scelta dalla persona nella finestra di Windows
  function sposta(id, dove) {
    const p = trovo(id, "file");
    if (!p || !fs.existsSync(p)) return no("manca");
    const a = path.join(dove, path.basename(p));
    if (stesso(a, p)) return { ok: true, id, fermo: true };
    if (fs.existsSync(a)) return no("esisteF");
    try { lavori.porta(p, a); } catch (_) { return no("scrittura"); }
    conti.clear();
    lavori.uscitaSpostata(p, a);
    return { ok: true, id: vedo(a, "file") };
  }
  async function cestina(id, butta) {
    const p = trovo(id, "file");
    if (!p || !fs.existsSync(p)) return no("manca");
    try { await butta(p); } catch (_) { return no("cestino"); }
    conti.clear();
    return { ok: true };
  }

  return {
    parti, ferma, cerca: () => { cerca(); return { ok: true }; }, stato: () => ({ ...st }), cartelle, dentro, anteprima, nuova, rinomina, sposta, cestina,
    segna: (id, n) => { const p = trovo(id, "cartella"); if (!p) return no("manca"); lavori.segnaCartella(p, n); return { ok: true }; },
    percorso: (id) => trovo(id), svuotaConti: () => conti.clear()
  };
}

module.exports = { crea, dischi, senzaEst };
