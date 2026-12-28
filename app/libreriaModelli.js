// libreriaModelli.js — Mosaica Workspace Pro
// =====================================================================
//  LA LIBRERIA DEI MODELLI 3D (cantiere «Mano Libera», Fetta 1)
//
//  Processo PRINCIPALE (lo carica main.js, come colorEngine.js): niente
//  finestre, niente DOM. Fa quattro cose:
//
//   1) IMPORTA un modello nella libreria di Mosaica (userData/modelli/<id>/):
//      un file solo (.glb, .fbx, .stl), un .gltf coi suoi .bin e le sue
//      texture, un .obj col suo .mtl e le sue texture, oppure uno ZIP come
//      quelli di Sketchfab e Poly Haven (scompattato qui, con lo zlib di
//      Node: nessuna dipendenza nuova).
//   2) LEGGE LA LICENZA da sola dove c'è: nel glTF (asset.extras, come li
//      scrive Sketchfab: author, license, source, title; e asset.copyright)
//      e nel license.txt che Sketchfab mette accanto al modello. Se non la
//      trova la scheda dice «daChiedere» e la chiede la Scena (renderer).
//   3) ELENCA, aggiorna (la licenza scritta a mano) e cancella i modelli.
//   4) Dà al renderer l'indirizzo file:// del modello: three.js lo carica da
//      lì (la CSP di Mosaica permette file:, non blob: nel connect-src).
//
//  ⚠ La licenza la LEGGE, non la giudica: Mosaica aiuta a non dimenticare,
//    la scelta resta di chi fa il mosaico (Claude non è un avvocato).
//  ⚠ Sicurezza: gli ZIP si scompattano solo DENTRO la cartella del modello
//    (niente «..», niente percorsi assoluti: lo «zip slip»), con un tetto
//    alla grandezza (niente «zip bomb»). Gli id si controllano a ogni
//    chiamata (solo lettere, cifre e trattini).
// =====================================================================
"use strict";

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const crypto = require("crypto");
const url = require("url");

const VERSIONE = "1";

// I formati che la Scena sa aprire, e quale si preferisce dentro uno zip
// che ne contiene più d'uno (il glTF binario è il più completo).
const FORMATI = { ".glb": "glb", ".gltf": "gltf", ".fbx": "fbx", ".obj": "obj", ".stl": "stl" };
const PRIORITA = ["glb", "gltf", "fbx", "obj", "stl"];

const MAX_TOTALE = 1024 * 1024 * 1024; // 1 GB scompattati al massimo
const MAX_VOCI = 5000; // file dentro uno zip
const ID_OK = /^[a-z0-9][a-z0-9-]{2,63}$/;

// ── piccoli aiuti ──────────────────────────────────────────────────────
function nuovoId() {
  const t = Date.now().toString(36);
  const r = crypto.randomBytes(4).toString("hex");
  return "m-" + t + "-" + r;
}

function impronta(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex").slice(0, 16);
}

function controllaId(id) {
  if (typeof id !== "string" || !ID_OK.test(id)) {
    const e = new Error("id non valido");
    e.codice = "idNonValido";
    throw e;
  }
  return id;
}

function errore(codice, testo) {
  const e = new Error(testo || codice);
  e.codice = codice;
  return e;
}

// Un percorso relativo «pulito»: barre in avanti, niente «.», niente «..»,
// niente assoluti né lettere di unità. null = da scartare.
function percorsoSicuro(nome) {
  if (typeof nome !== "string" || !nome) return null;
  const parti = nome.replace(/\\/g, "/").split("/").filter((p) => p && p !== ".");
  if (!parti.length) return null;
  if (parti.some((p) => p === ".." || /^[a-zA-Z]:$/.test(p) || p.includes("\0"))) return null;
  if (/^\//.test(nome) || /^[a-zA-Z]:/.test(nome)) return null;
  return parti.join("/");
}

function scrivi(radiceModello, rel, dati) {
  const dest = path.join(radiceModello, ...rel.split("/"));
  // seconda rete contro lo zip slip: il file deve stare DENTRO la cartella
  const r = path.resolve(radiceModello) + path.sep;
  if (!path.resolve(dest).startsWith(r)) throw errore("percorsoFuori", rel);
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, dati);
  return dest;
}

// ── 1) LO ZIP (lettura, con lo zlib di Node) ───────────────────────────
// Formato: in fondo il «registro centrale» (End Of Central Directory,
// firma 0x06054b50) dice dove sta l'elenco dei file (firma 0x02014b50);
// ogni voce punta alla sua intestazione locale (0x04034b50), dopo la quale
// ci sono i dati: «stored» (0) o «deflate» (8). Niente ZIP64 (oltre 4 GB)
// né cifratura: uno zip così si rifiuta con un errore chiaro.
function leggiZip(buf) {
  const min = Math.max(0, buf.length - 65557);
  let eocd = -1;
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw errore("zipRotto", "non è uno zip");
  const voci = buf.readUInt16LE(eocd + 10);
  const cdOff = buf.readUInt32LE(eocd + 16);
  if (voci === 0xffff || cdOff === 0xffffffff) throw errore("zip64", "zip troppo grande (ZIP64)");
  if (voci > MAX_VOCI) throw errore("zipTroppiFile");
  const out = [];
  let totale = 0;
  let p = cdOff;
  for (let n = 0; n < voci; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) throw errore("zipRotto", "elenco rovinato");
    const flag = buf.readUInt16LE(p + 8);
    const metodo = buf.readUInt16LE(p + 10);
    const compresso = buf.readUInt32LE(p + 20);
    const dimensione = buf.readUInt32LE(p + 24);
    const lNome = buf.readUInt16LE(p + 28);
    const lExtra = buf.readUInt16LE(p + 30);
    const lComm = buf.readUInt16LE(p + 32);
    const locale = buf.readUInt32LE(p + 42);
    const nomeBuf = buf.slice(p + 46, p + 46 + lNome);
    const nome = flag & 0x800 ? nomeBuf.toString("utf8") : nomeBuf.toString("latin1");
    p += 46 + lNome + lExtra + lComm;
    if (nome.endsWith("/")) continue; // cartella
    if (/(^|\/)__MACOSX\//.test(nome) || /(^|\/)\.DS_Store$/.test(nome)) continue;
    if (flag & 0x1) throw errore("zipCifrato");
    const rel = percorsoSicuro(nome);
    if (!rel) { out.push({ nome, scartato: true }); continue; }
    totale += dimensione;
    if (totale > MAX_TOTALE) throw errore("zipTroppoGrande");
    if (locale + 30 > buf.length || buf.readUInt32LE(locale) !== 0x04034b50) throw errore("zipRotto", "voce rovinata");
    const inizio = locale + 30 + buf.readUInt16LE(locale + 26) + buf.readUInt16LE(locale + 28);
    const grezzo = buf.slice(inizio, inizio + compresso);
    let dati;
    if (metodo === 0) dati = Buffer.from(grezzo);
    else if (metodo === 8) dati = zlib.inflateRawSync(grezzo, { maxOutputLength: Math.max(dimensione, 1) });
    else throw errore("zipMetodo", "compressione " + metodo + " non supportata");
    if (dati.length !== dimensione) throw errore("zipRotto", "dimensione diversa: " + rel);
    out.push({ nome: rel, dati });
  }
  return out;
}

// ── 2) LA LICENZA ──────────────────────────────────────────────────────
// «CC-BY-NC-4.0 (http://…)», «CC Attribution-NonCommercial», «CC0 Public
// Domain», «CC BY-SA 4.0»… → { tipo: "CC-BY-NC", versione: "4.0", url }.
function normalizzaTipo(testo) {
  const t = String(testo || "");
  const s = t.toUpperCase();
  const urlM = t.match(/https?:\/\/[^\s)]+/);
  const ver = (s.match(/(\d\.\d)/) || [])[1] || "";
  let tipo = "";
  if (/\bCC0\b|CC ZERO|PUBLIC DOMAIN|PUBLICDOMAIN\/ZERO/.test(s)) tipo = "CC0";
  else if (/\bCC\b|CREATIVE ?COMMONS|CREATIVECOMMONS\.ORG|ATTRIBUTION/.test(s)) {
    const nc = /\bNC\b|-NC\b|NONCOMMERCIAL|NON-COMMERCIAL|BY-NC/.test(s);
    const nd = /\bND\b|-ND\b|NODERIVATIVES|NO DERIVATIVES|NODERIVS|BY-ND|-ND-/.test(s);
    const sa = /\bSA\b|-SA\b|SHAREALIKE|SHARE ALIKE|BY-SA|-SA-/.test(s);
    tipo = "CC-BY" + (nc ? "-NC" : "") + (nd ? "-ND" : sa ? "-SA" : "");
  }
  return { tipo, versione: tipo && tipo !== "CC0" ? ver : tipo === "CC0" ? ver || "1.0" : "", url: urlM ? urlM[0] : "" };
}

// «Mario Rossi (https://sketchfab.com/mario)» → { nome, url }
function autoreConLink(s) {
  const t = String(s || "").trim();
  const m = t.match(/^(.*?)\s*\((https?:\/\/[^)]+)\)\s*$/);
  return m ? { nome: m[1].trim(), url: m[2] } : { nome: t, url: "" };
}

// Il license.txt di Sketchfab (righe «* chiave:<tab>valore»).
function leggiLicenseTxt(testo) {
  if (!testo) return null;
  const campo = (k) => {
    const m = String(testo).match(new RegExp("^\\s*\\*?\\s*" + k + "\\s*:\\s*(.+)$", "im"));
    return m ? m[1].trim() : "";
  };
  const tipoTxt = campo("license type") || campo("license");
  const autore = autoreConLink(campo("author"));
  const titolo = campo("title");
  const fonte = campo("source");
  if (!tipoTxt && !autore.nome && !titolo) return null;
  const n = normalizzaTipo(tipoTxt);
  return {
    tipo: n.tipo, versione: n.versione, licenzaUrl: n.url, licenzaTesto: tipoTxt,
    autore: autore.nome, autoreUrl: autore.url, titolo, fonte, origine: "license.txt"
  };
}

// asset.extras di un glTF (Sketchfab) e asset.copyright (glTF 2.0).
function licenzaDaAsset(asset) {
  if (!asset || typeof asset !== "object") return null;
  const ex = asset.extras && typeof asset.extras === "object" ? asset.extras : {};
  const tipoTxt = ex.license || ex.licence || "";
  const autore = autoreConLink(ex.author || asset.copyright || "");
  if (!tipoTxt && !autore.nome && !ex.title) return null;
  const n = normalizzaTipo(tipoTxt || asset.copyright || "");
  return {
    tipo: n.tipo, versione: n.versione, licenzaUrl: n.url, licenzaTesto: tipoTxt || "",
    autore: autore.nome, autoreUrl: autore.url, titolo: ex.title || "", fonte: ex.source || "", origine: "gltf"
  };
}

function assetDiGlb(buf) {
  try {
    if (buf.length < 20 || buf.readUInt32LE(0) !== 0x46546c67) return null; // «glTF»
    const len = buf.readUInt32LE(12);
    if (buf.readUInt32LE(16) !== 0x4e4f534a) return null; // «JSON»
    return JSON.parse(buf.slice(20, 20 + len).toString("utf8")).asset || null;
  } catch (_) {
    return null;
  }
}

// Unisce: quello che c'è nel license.txt vince sui campi vuoti del glTF e
// viceversa; il tipo letto da una delle due fonti basta.
function unisciLicenze(a, b) {
  if (!a) return b;
  if (!b) return a;
  const out = Object.assign({}, b);
  for (const k of Object.keys(a)) if (a[k] && !out[k]) out[k] = a[k];
  if (a.tipo) out.tipo = a.tipo;
  if (a.versione) out.versione = a.versione;
  out.origine = a.origine + "+" + b.origine;
  return out;
}

function licenzaVuota() {
  return { tipo: "", versione: "", licenzaUrl: "", licenzaTesto: "", autore: "", autoreUrl: "", titolo: "", fonte: "", origine: "" };
}

// ── 3) I FILE COLLEGATI (gltf → bin e immagini; obj → mtl → immagini) ──
function uriLocali(gltf) {
  const out = [];
  for (const k of ["buffers", "images"]) {
    for (const b of gltf[k] || []) {
      if (b && typeof b.uri === "string" && !/^data:/i.test(b.uri) && !/^[a-z]+:\/\//i.test(b.uri)) {
        try { out.push(decodeURIComponent(b.uri)); } catch (_) { out.push(b.uri); }
      }
    }
  }
  return out;
}

// «map_Kd -bm 1 cartella/legno.jpg» → «cartella/legno.jpg» (l'ultima parola;
// i nomi con spazi tengono tutto quello che segue le opzioni).
function texturesDiMtl(testo) {
  const out = [];
  for (const riga of String(testo).split(/\r?\n/)) {
    const m = riga.match(/^\s*(map_\w+|bump|disp|decal|refl|norm)\s+(.+?)\s*$/i);
    if (!m) continue;
    const toks = m[2].split(/\s+/);
    let i = 0;
    while (i < toks.length - 1 && toks[i].startsWith("-")) {
      const opz = toks[i].toLowerCase();
      const quanti = { "-o": 3, "-s": 3, "-t": 3, "-mm": 2 }[opz] || 1;
      i += 1 + quanti;
    }
    const nome = toks.slice(Math.min(i, toks.length - 1)).join(" ");
    if (nome) out.push(nome);
  }
  return out;
}

function mtlDiObj(testo) {
  const out = [];
  for (const riga of String(testo).split(/\r?\n/)) {
    const m = riga.match(/^\s*mtllib\s+(.+?)\s*$/i);
    if (m) out.push(m[1]);
  }
  return out;
}

// Copia da una cartella sorgente un file collegato (percorso relativo al
// modello). Ritorna il relativo copiato, o null (e un avviso) se manca.
function copiaCollegato(dirSorgente, rel, radiceModello, avvisi, giaFatti) {
  const pulito = percorsoSicuro(rel);
  if (!pulito) { avvisi.push({ codice: "collegatoFuori", file: rel }); return null; }
  if (giaFatti.has(pulito)) return pulito;
  let src = path.join(dirSorgente, ...pulito.split("/"));
  if (!fs.existsSync(src)) {
    // tanti .mtl scrivono percorsi della macchina di chi li ha fatti: si
    // prova il solo nome del file accanto al modello
    const solo = path.join(dirSorgente, path.basename(pulito));
    if (fs.existsSync(solo)) src = solo;
    else { avvisi.push({ codice: "collegatoMancante", file: rel }); return null; }
  }
  scrivi(radiceModello, pulito, fs.readFileSync(src));
  giaFatti.add(pulito);
  return pulito;
}

// ── 4) IMPORTA ─────────────────────────────────────────────────────────
// sorgente = percorso del file scelto; radice = userData/modelli.
// Ritorna la scheda. In caso di errore la cartella del modello si toglie.
function importa(sorgente, radice) {
  const ext = path.extname(sorgente).toLowerCase();
  if (ext !== ".zip" && !FORMATI[ext]) throw errore("formatoNonSupportato", ext);
  const st = fs.statSync(sorgente);
  if (st.size > MAX_TOTALE) throw errore("fileTroppoGrande");
  const id = nuovoId();
  const dir = path.join(radice, id);
  fs.mkdirSync(dir, { recursive: true });
  const avvisi = [];
  let principale = null;
  let licTxt = null;
  try {
    if (ext === ".zip") {
      const voci = leggiZip(fs.readFileSync(sorgente));
      for (const v of voci) {
        if (v.scartato) { avvisi.push({ codice: "voceScartata", file: v.nome }); continue; }
        scrivi(dir, v.nome, v.dati);
      }
      const buone = voci.filter((v) => !v.scartato);
      const candidati = buone
        .map((v) => ({ rel: v.nome, f: FORMATI[path.extname(v.nome).toLowerCase()] }))
        .filter((c) => c.f)
        .sort((a, b) => PRIORITA.indexOf(a.f) - PRIORITA.indexOf(b.f) || a.rel.split("/").length - b.rel.split("/").length);
      if (!candidati.length) throw errore("nessunModello");
      principale = candidati[0].rel;
      if (candidati.length > 1) avvisi.push({ codice: "piuModelli", scelto: principale, altri: candidati.slice(1).map((c) => c.rel) });
      const lic = buone
        .filter((v) => /(^|\/)licen[cs]e(\.txt)?$/i.test(v.nome))
        .sort((a, b) => a.nome.split("/").length - b.nome.split("/").length)[0];
      if (lic) licTxt = leggiLicenseTxt(lic.dati.toString("utf8"));
    } else {
      const dirSrc = path.dirname(sorgente);
      principale = path.basename(sorgente);
      scrivi(dir, principale, fs.readFileSync(sorgente));
      const fatti = new Set([principale]);
      if (ext === ".gltf") {
        let g = null;
        try { g = JSON.parse(fs.readFileSync(sorgente, "utf8")); } catch (_) { throw errore("gltfRotto"); }
        for (const u of uriLocali(g)) copiaCollegato(dirSrc, u, dir, avvisi, fatti);
      } else if (ext === ".obj") {
        const testo = fs.readFileSync(sorgente, "utf8");
        for (const m of mtlDiObj(testo)) {
          const fatto = copiaCollegato(dirSrc, m, dir, avvisi, fatti);
          if (!fatto) continue;
          const mtl = fs.readFileSync(path.join(dir, ...fatto.split("/")), "utf8");
          const baseMtl = path.posix.dirname(fatto);
          for (const t of texturesDiMtl(mtl)) {
            copiaCollegato(dirSrc, baseMtl === "." ? t : baseMtl + "/" + t, dir, avvisi, fatti);
          }
        }
      }
      // il license.txt accanto al file (Sketchfab scompattato a mano)
      for (const n of ["license.txt", "LICENSE.txt", "License.txt", "licence.txt"]) {
        const p = path.join(dirSrc, n);
        if (fs.existsSync(p)) { licTxt = leggiLicenseTxt(fs.readFileSync(p, "utf8")); scrivi(dir, "license.txt", fs.readFileSync(p)); break; }
      }
    }

    // la licenza scritta dentro il glTF
    const fmt = FORMATI[path.extname(principale).toLowerCase()];
    const filePrinc = path.join(dir, ...principale.split("/"));
    const bufPrinc = fs.readFileSync(filePrinc);
    let licGltf = null;
    if (fmt === "gltf") { try { licGltf = licenzaDaAsset(JSON.parse(bufPrinc.toString("utf8")).asset); } catch (_) {} }
    else if (fmt === "glb") licGltf = licenzaDaAsset(assetDiGlb(bufPrinc));
    const lic = Object.assign(licenzaVuota(), unisciLicenze(licTxt, licGltf) || {});
    lic.daChiedere = !lic.tipo;

    let byte = 0;
    (function conta(d) { for (const n of fs.readdirSync(d)) { const p = path.join(d, n); const s = fs.statSync(p); if (s.isDirectory()) conta(p); else byte += s.size; } })(dir);

    const scheda = {
      versione: VERSIONE,
      id,
      nome: lic.titolo || path.basename(principale, path.extname(principale)),
      file: principale,
      formato: fmt,
      origine: path.basename(sorgente),
      impronta: impronta(bufPrinc),
      byte,
      importato: new Date().toISOString(),
      licenza: lic,
      avvisi
    };
    // lo stesso modello già in libreria, intero: si tiene quello (con la sua licenza), senza farne un doppione
    if (!avvisi.length) {
      const gia = lista(radice).find((s) => s.id !== id && s.presente && s.impronta === scheda.impronta && s.byte === byte && !(s.avvisi || []).length);
      if (gia) {
        fs.rmSync(dir, { recursive: true, force: true });
        return gia;
      }
    }
    fs.writeFileSync(path.join(dir, "scheda.json"), JSON.stringify(scheda, null, 2));
    return conIndirizzi(scheda, radice);
  } catch (e) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {}
    throw e;
  }
}

function conIndirizzi(scheda, radice) {
  const dir = path.join(radice, scheda.id);
  const file = path.join(dir, ...scheda.file.split("/"));
  return Object.assign({}, scheda, {
    url: url.pathToFileURL(file).href,
    cartellaUrl: url.pathToFileURL(dir + path.sep).href,
    presente: fs.existsSync(file)
  });
}

function leggiScheda(radice, id) {
  controllaId(id);
  const p = path.join(radice, id, "scheda.json");
  if (!fs.existsSync(p)) return null;
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

function lista(radice) {
  if (!fs.existsSync(radice)) return [];
  const out = [];
  for (const n of fs.readdirSync(radice)) {
    if (!ID_OK.test(n)) continue;
    try {
      const s = leggiScheda(radice, n);
      if (s) out.push(conIndirizzi(s, radice));
    } catch (_) {}
  }
  out.sort((a, b) => String(b.importato).localeCompare(String(a.importato)));
  return out;
}

// La libreria DI BASE (Fetta L): i modelli che arrivano con Mosaica, in
// app/modelliBase/ (indice.json, i GLB, miniature.jpg). Sola lettura: non hanno
// scheda.json, non si cancellano, la licenza è CC0. Gli id cominciano con «base-»,
// quindi un progetto li ritrova su qualunque PC.
const _base = new Map();
function listaBase(dir, lingua) {
  if (!_base.has(dir)) {
    let voci = [];
    try {
      voci = JSON.parse(fs.readFileSync(path.join(dir, "indice.json"), "utf8")).filter((v) => ID_OK.test(v.id));
    } catch (_) {}
    _base.set(dir, voci);
  }
  // le miniature stanno in un foglio solo (10 per riga, nell'ordine dell'indice)
  const foglio = url.pathToFileURL(path.join(dir, "miniature.jpg")).href, righe = Math.ceil(_base.get(dir).length / 10);
  return _base.get(dir).map((v, i) => {
    const nome = (lingua === "en" ? v.en : v.it) || v.it || v.id;
    return {
      id: v.id, nome, file: v.file, formato: "glb", impronta: v.impronta, byte: v.byte, avvisi: [], presente: true,
      base: true, gruppo: v.gruppo, kit: !!v.kit, misure: v.misure || null, largo: v.largo || 0, asse: v.asse || 0, tipo: v.tipo || "",
      licenza: Object.assign(licenzaVuota(), { tipo: "CC0", versione: "1.0", autore: "Mosaica Workspace Pro", titolo: nome, daChiedere: false }),
      url: url.pathToFileURL(path.join(dir, v.file)).href,
      cartellaUrl: url.pathToFileURL(dir + path.sep).href,
      miniatura: { url: foglio, x: i % 10, y: Math.floor(i / 10), righe }
    };
  });
}

// La licenza scritta a mano dalla Scena (finestrella «Da dove viene?»).
function aggiornaLicenza(radice, id, licenza) {
  const s = leggiScheda(radice, id);
  if (!s) throw errore("modelloMancante");
  const l = Object.assign(licenzaVuota(), s.licenza || {});
  const ok = ["tipo", "versione", "licenzaUrl", "autore", "autoreUrl", "titolo", "fonte"];
  for (const k of ok) if (licenza && typeof licenza[k] === "string") l[k] = licenza[k].slice(0, 500);
  l.origine = "utente";
  l.daChiedere = !l.tipo;
  s.licenza = l;
  if (licenza && typeof licenza.nome === "string" && licenza.nome.trim()) s.nome = licenza.nome.trim().slice(0, 200);
  fs.writeFileSync(path.join(radice, id, "scheda.json"), JSON.stringify(s, null, 2));
  return conIndirizzi(s, radice);
}

function elimina(radice, id) {
  controllaId(id);
  const dir = path.join(radice, id);
  if (!fs.existsSync(path.join(dir, "scheda.json"))) return false;
  fs.rmSync(dir, { recursive: true, force: true });
  return true;
}

// Cerca nella libreria un modello con la stessa impronta (per ritrovare un
// modello di un progetto aperto su un altro PC, Fetta 1b).
function cercaImpronta(radice, imp) {
  return lista(radice).find((s) => s.impronta === imp) || null;
}

// I crediti accanto a un'esportazione: «fiore.png» → «fiore_crediti.txt» (Fetta 1b, B6).
// Un file della persona con quel nome non si tocca: si riscrive solo quello fatto da Mosaica.
// Il BOM e gli a capo di Windows servono al Blocco note, che senza sbaglia le accentate.
const FIRMA_CREDITI = "Mosaica Workspace Pro";
function scriviCrediti(esportato, testo, lingua) {
  const it = lingua !== "en", dir = path.dirname(esportato), base = path.basename(esportato, path.extname(esportato));
  const corpo = "\ufeff" + [
    FIRMA_CREDITI + (it ? ", crediti di «" : ", credits for «") + path.basename(esportato) + "»", "", testo, "",
    it ? "Da riportare dove il mosaico si mostra o si vende: descrizione, cartellino, post." : "To be shown wherever the mosaic is displayed or sold: description, label, post.", ""
  ].join("\n").replace(/\r?\n/g, "\r\n");
  for (let i = 1; i < 50; i++) {
    const f = path.join(dir, base + (it ? "_crediti" : "_credits") + (i > 1 ? " (" + i + ")" : "") + ".txt");
    try {
      if (fs.existsSync(f) && !fs.readFileSync(f, "utf8").replace(/^\ufeff/, "").startsWith(FIRMA_CREDITI)) continue;
      fs.writeFileSync(f, corpo, "utf8");
      return { ok: true, nome: path.basename(f) };
    } catch (e) {
      return { ok: false, errore: e.message };
    }
  }
  return { ok: false };
}

module.exports = {
  VERSIONE,
  scriviCrediti,
  FORMATI,
  importa,
  lista,
  listaBase,
  aggiornaLicenza,
  elimina,
  cercaImpronta,
  // per le prove
  _leggiZip: leggiZip,
  _percorsoSicuro: percorsoSicuro,
  _normalizzaTipo: normalizzaTipo,
  _leggiLicenseTxt: leggiLicenseTxt,
  _licenzaDaAsset: licenzaDaAsset,
  _texturesDiMtl: texturesDiMtl
};
