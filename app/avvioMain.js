// avvioMain.js — la schermata di avvio di Mosaica installata: la finestra e quello che può chiedere (cantiere «Avvio
// Mosaica», 27/12/2026). La pagina sta in app/avvio/. Il quaderno dei lavori è registroLavori.js.
//
// ⚠ Processo principale. Regole:
//  • la pagina manda un NUMERO (id) o una parola dell'elenco chiuso CHIEDI, mai un percorso: i percorsi li sa solo il main;
//  • la finestra ha una sessione sua («avvio»), senza permessi, senza rete, chiusa in una sandbox;
//  • la pagina si chiama avvio.html e non index.html: security.js dà la webcam solo a index.html.
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const { leggiProgetto, senzaEst } = require("./registroLavori");

const BASE = { mostra: true, intero: true, animazione: true, torna: false, cerca: true, conto: 0 };
const VERI = ["mostra", "intero", "animazione", "torna", "cerca"];
const CONTI = [0, 8, 15];

// d: quello che serve da main.js — vedi la chiamata là.
function crea(d) {
  const { app, BrowserWindow, ipcMain, dialog, shell, screen, clipboard, lavori } = d;
  const FILE = path.join(app.getPath("userData"), "avvio.json");
  let win = null, partita = false, viva = false; // viva = la pagina ha fatto la sua prima domanda

  // Le cartelle dei mosaici: la ricerca sui dischi e l'ordine dentro le cartelle
  const doveSta = (n) => { try { return app.getPath(n); } catch (_) { return null; } };
  const cartelle = require("./cartelleMosaici").crea({
    lavori, eSessione: d.eSessione, progetti: d.cartellaSessioni(), nativeImage: d.nativeImage, autoApertura: d.autoApertura,
    casa: { home: doveSta("home"), desktop: doveSta("desktop"), documenti: doveSta("documents"), scaricati: doveSta("downloads"), immagini: doveSta("pictures") },
    avvisa: (x) => { if (win && !win.isDestroyed()) win.webContents.send("avvio:cerca", x); }
  });

  // ───────────── impostazioni ─────────────
  let imp = { ...BASE };
  try {
    const x = JSON.parse(fs.readFileSync(FILE, "utf8"));
    for (const k of VERI) if (typeof x[k] === "boolean") imp[k] = x[k];
    if (CONTI.includes(x.conto)) imp.conto = x.conto;
  } catch (_) {}
  function cambia(n) {
    if (n && typeof n === "object") {
      for (const k of VERI) if (typeof n[k] === "boolean") imp[k] = n[k];
      if (n.cerca === true && !cartelle.stato().attiva) cartelle.parti();
      if (n.cerca === false) cartelle.ferma();
      if (CONTI.includes(n.conto)) imp.conto = n.conto;
      try {
        fs.writeFileSync(FILE + ".tmp", JSON.stringify(imp), "utf8");
        fs.renameSync(FILE + ".tmp", FILE);
      } catch (e) {
        console.warn("[avvio] impostazioni non scritte:", e.message);
      }
      if (typeof n.intero === "boolean" && win && win.isFullScreen() !== n.intero) win.setFullScreen(n.intero);
    }
    return imp;
  }

  // ───────────── aprire Mosaica ─────────────
  // cosa: { nuovo } | { path } | { path, copia, nome } | {} (come sempre: l'apertura automatica, se c'è)
  function parti(cosa) {
    if (partita) return { ok: true };
    if (cosa.path) {
      const r = leggiProgetto(cosa.path);
      if (!r.ok) return r;
    }
    partita = true;
    cartelle.ferma(); // il disco adesso serve al foglio
    d.apriMosaica(cosa, () => {
      // Mosaica è davanti: questa finestra ha finito, e lascia libera la scheda video
      partita = false;
      if (win && !win.isDestroyed()) win.destroy();
    });
    return { ok: true };
  }
  const ultimo = async () => (await lavori.progetti()).find((q) => !q.manca && !q.tr && !(q.sessione && q.vuoto)) || null; // un foglio vuoto salvato da solo non è un lavoro
  const conMini = (l) => l.map((q) => ({ ...q, mini: lavori.miniatura(q.id) }));

  function versione() {
    const m = /^(\d+)\.(\d+)\.(\d+)/.exec(app.getVersion()) || [0, 0, 0, 0];
    return { interna: app.getVersion(), mostrata: String(m[1]).padStart(2, "0") + "." + m[2] + (m[3] !== "0" ? "." + m[3] : ""), k: m[2] * 1e6 + m[1] * 1e3 + +m[3] };
  }
  function novita() {
    for (const f of [path.join(process.resourcesPath || "", "CHANGELOG.txt"), path.join(__dirname, "..", "build", "CHANGELOG.txt")]) {
      try {
        const t = fs.readFileSync(f, "utf8").replace(/\r/g, ""), v = versione().mostrata;
        const parti = t.split(/^Versione (?=\d)/m).slice(1); // ogni pezzo comincia col suo numero
        const mio = parti.find((p) => p.startsWith(v + " ")) || parti[0];
        if (mio) return { versione: /^[\d.]+/.exec(mio)[0], testo: mio.replace(/^.*\n-+\n+/, "").replace(/\n[-=]{10,}[\s\S]*$/, "").trim() };
      } catch (_) {}
    }
    return null;
  }

  async function scegliCartella(da) {
    const r = await dialog.showOpenDialog(win, { defaultPath: da, properties: ["openDirectory", "createDirectory", "promptToCreate"] });
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0];
  }

  // ───────────── cosa può chiedere la pagina ─────────────
  const CARTELLE = { dati: () => app.getPath("userData"), registri: () => path.join(app.getPath("userData"), "logs"), sessioni: () => d.cartellaSessioni() };
  const CHIEDI = {
    stato: async () => {
      const l = (await lavori.progetti()).filter((q) => !q.sessione), u = await ultimo();
      return {
        versione: versione().mostrata, lingua: d.lingua(), imp, windows: process.platform === "win32", intero: !!win && win.isFullScreen(), primaVolta: lavori.primaVolta && !l.length && !u,
        ultimo: u && conMini([u])[0], recenti: conMini((l.some((q) => !q.tr) ? l.filter((q) => !q.tr) : l).filter((q) => !q.manca && (!u || q.id !== u.id)).slice(0, 5)), quanti: l.length
      };
    },
    // ── aprire
    nuovo: () => parti({ nuovo: true }),
    apri: (id) => {
      const p = lavori.percorso(String(id));
      return p ? parti({ path: p, copia: !!d.eSessione(p) }) : { ok: false, codice: "manca" };
    },
    scegli: async () => {
      const r = await dialog.showOpenDialog(win, { defaultPath: lavori.ultimaCartella() || d.cartellaSessioni(), properties: ["openFile"], filters: [{ name: "Mosaica", extensions: ["msp.json"] }] });
      if (r.canceled || !r.filePaths[0]) return { ok: false, codice: "annullato" };
      return parti({ path: r.filePaths[0], copia: !!d.eSessione(r.filePaths[0]) });
    },
    recupera: async (id) => {
      const x = (await lavori.recuperi(d.cartellaSessioni())).find((q) => q.id === String(id));
      return x ? parti({ path: x._p, copia: true, nome: x.nome + ".msp.json" }) : { ok: false, codice: "manca" };
    },
    sicura: () => {
      app.relaunch({ args: process.argv.slice(1).filter((a) => !/^--(avvio|diretta|disable-gpu)$/.test(a)).concat("--diretta", "--disable-gpu") });
      setTimeout(() => app.quit(), 300);
      return { ok: true };
    },
    aggiorna: () => {
      const r = parti({ nuovo: true });
      if (r.ok) d.verificaAggiornamenti();
      return r;
    },
    // ── gli elenchi
    progetti: async () => conMini((await lavori.progetti()).filter((q) => !q.sessione)),
    recuperi: async () => (await lavori.recuperi(d.cartellaSessioni())).map(({ _p, ...q }) => ({ ...q, mini: lavori.miniatura(q.id) })),
    uscite: () => lavori.uscite(),
    // ── mettere ordine
    rinomina: (id, nome) => {
      const r = lavori.rinomina(String(id), nome);
      if (r.ok && r.a) d.autoApertura(r.da, r.a);
      return { ok: r.ok, id: r.id, codice: r.codice };
    },
    duplica: (id) => {
      const r = lavori.duplica(String(id), d.lingua() === "en" ? "copy" : "copia");
      return { ok: r.ok, id: r.id, codice: r.codice };
    },
    cestina: async (id) => {
      const r = await lavori.cestina(String(id), (p) => shell.trashItem(p));
      if (r.ok) d.autoApertura(r.p, null);
      return { ok: r.ok, codice: r.codice };
    },
    togli: (id) => lavori.togli(String(id)),
    fissa: (id, v) => lavori.fissa(String(id), v === true),
    mostraProgetto: (id) => {
      const p = lavori.percorso(String(id));
      if (!p || !fs.existsSync(p)) return { ok: false, codice: "manca" };
      shell.showItemInFolder(p);
      return { ok: true };
    },
    cerca: async () => {
      const r = await dialog.showOpenDialog(win, { defaultPath: lavori.ultimaCartella() || app.getPath("desktop"), properties: ["openDirectory"] });
      if (r.canceled || !r.filePaths[0]) return { ok: false, codice: "annullato" };
      const n = await lavori.cerca(r.filePaths[0], 6);
      cartelle.svuotaConti();
      return { ok: true, n };
    },
    spostaProgetto: async (id) => {
      const p = lavori.percorso(String(id)), dove = p && (await scegliCartella(path.dirname(p)));
      if (!dove) return { ok: false, codice: p ? "annullato" : "manca" };
      const r = lavori.sposta(String(id), dove);
      if (r.ok && r.a) d.autoApertura(r.da, r.a);
      cartelle.svuotaConti();
      return { ok: r.ok, id: r.id, codice: r.codice, dove: r.fermo ? "" : path.basename(dove) || dove };
    },
    // ── le cartelle dei mosaici
    cartelle: async () => ({ stato: cartelle.stato(), cartelle: await cartelle.cartelle() }),
    dentro: (id) => cartelle.dentro(String(id)),
    anteprima: (id) => cartelle.anteprima(String(id)),
    cercaAncora: () => cartelle.cerca(),
    segnaCartella: (id, cosa, v) => (cosa === "fissa" || cosa === "via" ? cartelle.segna(String(id), { [cosa]: v === true }) : { ok: false, codice: "manca" }),
    nuovaCartella: (id, nome) => cartelle.nuova(String(id), nome),
    rinominaVoce: (id, nome) => cartelle.rinomina(String(id), nome),
    spostaFile: async (id) => {
      const p = cartelle.percorso(String(id)), dove = p && (await scegliCartella(path.dirname(p)));
      if (!dove) return { ok: false, codice: p ? "annullato" : "manca" };
      const r = cartelle.sposta(String(id), dove);
      return { ...r, dove: r.fermo ? "" : path.basename(dove) || dove };
    },
    cestinaFile: (id) => cartelle.cestina(String(id), (p) => shell.trashItem(p)),
    apriFile: async (id) => {
      const p = cartelle.percorso(String(id));
      if (!p || !fs.existsSync(p) || !lavori.apribile(p)) return { ok: false, codice: "manca" };
      return (await shell.openPath(p)) ? { ok: false, codice: "apri" } : { ok: true };
    },
    mostraVoce: async (id) => {
      const p = cartelle.percorso(String(id));
      if (!p || !fs.existsSync(p)) return { ok: false, codice: "manca" };
      if (fs.statSync(p).isDirectory()) return { ok: !(await shell.openPath(p)), codice: "apri" };
      shell.showItemInFolder(p);
      return { ok: true };
    },
    // ── le uscite
    apriUscita: async (id) => {
      const u = lavori.uscita(String(id));
      if (!u || !fs.existsSync(u.p)) return { ok: false, codice: "manca" };
      if (u.tipo === "tavola" ? !fs.statSync(u.p).isDirectory() : !lavori.apribile(u.p)) return { ok: false, codice: "manca" };
      const e = await shell.openPath(u.p);
      return e ? { ok: false, codice: "apri" } : { ok: true };
    },
    mostraUscita: (id) => {
      const u = lavori.uscita(String(id));
      if (!u || !fs.existsSync(u.p)) return { ok: false, codice: "manca" };
      const primo = u.tipo === "tavola" && u.file.map((n) => path.join(u.p, n)).find((f) => fs.existsSync(f));
      shell.showItemInFolder(primo || u.p);
      return { ok: true };
    },
    togliUscita: (id) => lavori.togliUscita(String(id)),
    // ── il computer, la guida
    computer: () => {
      let libero = null;
      try {
        const s = fs.statfsSync(app.getPath("userData"));
        libero = s.bavail * s.bsize;
      } catch (_) {}
      const v = screen.getPrimaryDisplay();
      return { versione: versione().mostrata, electron: process.versions.electron, sistema: (os.version ? os.version() : os.type()) + " " + os.release(), memoria: os.totalmem(), libero, schermo: [Math.round(v.size.width * v.scaleFactor), Math.round(v.size.height * v.scaleFactor), v.scaleFactor], gpu: d.gpu(), installata: app.isPackaged };
    },
    aggiornamenti: async () => {
      try {
        const r = await d.ultimaRelease(), m = /^v?(\d{1,2})\.(\d{4})(?:\.(\d+))?$/.exec(String((r && r.tag_name) || ""));
        if (!m) return { ok: false };
        const nuova = m[2] * 1e6 + m[1] * 1e3 + +(m[3] || 0) > versione().k;
        return { ok: true, nuova, versione: m[1].padStart(2, "0") + "." + m[2] + (m[3] && m[3] !== "0" ? "." + m[3] : "") };
      } catch (_) {
        return { ok: false };
      }
    },
    novita,
    guida: () => d.apriGuida(d.lingua()).then((r) => ({ ok: !!(r && r.success) })),
    cartella: async (quale) => {
      if (!Object.prototype.hasOwnProperty.call(CARTELLE, quale)) return { ok: false, codice: "manca" };
      const p = CARTELLE[quale]();
      fs.mkdirSync(p, { recursive: true });
      return { ok: !(await shell.openPath(p)) };
    },
    // ── le impostazioni
    impostazioni: (n) => cambia(n),
    lingua: (l) => {
      d.cambiaLingua(l);
      return d.lingua();
    },
    copiaTesto: (t) => {
      clipboard.writeText(String(t).slice(0, 100000));
      return { ok: true };
    },
    riduci: () => { if (win) win.minimize(); },
    esci: () => { app.quit(); }
  };
  ipcMain.handle("avvio:chiedi", (e, cosa, ...a) => {
    if (!win || win.isDestroyed() || e.sender !== win.webContents || !Object.prototype.hasOwnProperty.call(CHIEDI, cosa)) throw new Error("richiesta non prevista");
    viva = true;
    return CHIEDI[cosa](...a);
  });

  // ───────────── la finestra ─────────────
  // A schermo intero tutto cresce insieme, scritte e tessere: le proporzioni restano quelle della finestra.
  const ingrandimento = (w, h) => Math.max(1, Math.min(2, Math.min(w / 1240, h / 800)));
  function primoPiano(w) {
    if (w.isDestroyed()) return;
    if (w.isMinimized()) w.restore();
    w.show();
    w.setAlwaysOnTop(true); // sopra a tutte per un istante: è il modo di Windows per farsi vedere davvero
    w.moveTop();
    w.focus();
    app.focus({ steal: true });
    w.setAlwaysOnTop(false);
  }
  function apriFinestra() {
    if (win && !win.isDestroyed()) return win.focus();
    partita = false;
    viva = false;
    const s = screen.getPrimaryDisplay().size;
    const w = (win = new BrowserWindow({
      width: 1180, height: 740, minWidth: 980, minHeight: 640, center: true, fullscreen: imp.intero,
      backgroundColor: "#101b45", title: "Mosaica Workspace Pro", autoHideMenuBar: true,
      titleBarStyle: "hidden", titleBarOverlay: { color: "#101b45", symbolColor: "#efe6d0", height: 34 },
      webPreferences: { preload: path.join(__dirname, "avvio", "preload.js"), partition: "avvio", contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false, zoomFactor: imp.intero ? ingrandimento(s.width, s.height) : 1 }
    }));
    const wc = w.webContents;
    wc.setWindowOpenHandler(() => ({ action: "deny" }));
    wc.on("will-navigate", (e) => e.preventDefault());
    wc.session.setPermissionRequestHandler((_w, _p, r) => r(false));
    wc.session.setPermissionCheckHandler(() => false);
    const misura = () => {
      if (w.isDestroyed()) return;
      const [a, b] = w.getContentSize();
      wc.setZoomFactor(w.isFullScreen() ? ingrandimento(a, b) : 1);
      wc.send("avvio:schermo", w.isFullScreen());
    };
    for (const e of ["enter-full-screen", "leave-full-screen", "resize"]) w.on(e, misura);
    wc.on("did-finish-load", misura);
    // Se questa pagina non parte o muore, Mosaica si apre lo stesso, come ha sempre fatto
    const riserva = (perche) => {
      console.error("[avvio] la schermata di avvio non funziona:", perche);
      if (win === w && !w.isDestroyed() && !partita) parti({});
    };
    wc.on("render-process-gone", (_e, x) => riserva(x && x.reason));
    wc.on("preload-error", (_e, _f, x) => riserva(x && x.message));
    setTimeout(() => { if (!viva) riserva("la pagina non risponde"); }, 12000);
    wc.on("did-fail-load", (_e, c, t) => riserva(t || c));
    // La finestra nasce visibile (blu notte) e poi viene davanti. ⚠ Nascosta fino a «ready-to-show», come prima, quando la
    // apriva un altro programma restava dietro: Windows dà il primo piano solo a chi si mostra subito.
    w.once("ready-to-show", () => {
      primoPiano(w);
      console.log("[avvio] schermata visibile"); // il launcher di sviluppo aspetta questa riga prima di farsi da parte
    });
    setTimeout(() => { if (!w.isDestroyed() && !w.isFocused() && !partita) primoPiano(w); }, 1500);
    if (imp.cerca) wc.once("did-finish-load", () => setTimeout(() => { if (win === w && !partita) cartelle.parti(); }, 1500));
    w.on("closed", () => {
      if (win === w) { win = null; cartelle.ferma(); }
    });
    w.loadFile(path.join(__dirname, "avvio", "avvio.html"));
  }

  return {
    apri: apriFinestra,
    davanti: () => {
      if (!win || win.isDestroyed()) return false;
      primoPiano(win);
      return true;
    },
    finestra: () => win,
    impostazioni: () => imp,
    cambia,
    _chiedi: CHIEDI
  };
}

module.exports = { crea, senzaEst };
