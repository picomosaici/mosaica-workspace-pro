// preload.js
const { contextBridge, ipcRenderer } = require("electron");

console.log("[preload] preload.js caricato — API esposte");

/* ===============================
   🔗 SAVE LOADER BRIDGE
   ------------------------------------------------------------
   Permette al saveLoader (renderer) di registrare hook che
   vengono invocati all'inizio e alla fine di ogni IPC di
   salvataggio/export. Questo è necessario perché gli oggetti
   esposti via contextBridge sono deeply-frozen e NON possono
   essere wrappati dal renderer dopo l'esposizione.
================================ */
const _hooks = { onStart: null, onEnd: null };

contextBridge.exposeInMainWorld("saveLoaderBridge", {
   register: (handlers) => {
      _hooks.onStart = handlers && typeof handlers.onStart === "function" ? handlers.onStart : null;
      _hooks.onEnd = handlers && typeof handlers.onEnd === "function" ? handlers.onEnd : null;
   }
});

// Helper: avvolge una IPC di salvataggio in eventi onStart / onEnd.
// Gli errori dei hook NON devono mai compromettere l'IPC reale.
function tracked(kind, ipcChannel) {
   return async (payload) => {
      try {
         _hooks.onStart && _hooks.onStart(kind, payload);
      } catch (_) {}
      try {
         const res = await ipcRenderer.invoke(ipcChannel, payload);
         try {
            _hooks.onEnd && _hooks.onEnd(kind, { result: res });
         } catch (_) {}
         return res;
      } catch (e) {
         try {
            _hooks.onEnd && _hooks.onEnd(kind, { error: (e && e.message) || String(e) });
         } catch (_) {}
         throw e;
      }
   };
}

/* ===============================
   📏 SYSTEM DPI
================================ */
contextBridge.exposeInMainWorld("systemAPI", {
   getDPI: () => window.devicePixelRatio * 96 || 96
});

/* =============================== 
   💾 DESKTOP + PDF + SVG + FREEHAND + GUIDA + ESC FULLSCREEN
================================ */
contextBridge.exposeInMainWorld("desktopAPI", {
   exportPDFImage: tracked("exportPDFImage", "export-pdf-image"),
   exportFreehand: tracked("exportFreehand", "export-freehand"),
   exportFullPNG: tracked("exportFullPNG", "export-full-png"),
   exportShapesSVG: tracked("exportShapesSVG", "export-shapes-svg"),
   exportTileSheet: tracked("exportTileSheet", "export-tile-sheet"),
   restartApp: () => ipcRenderer.invoke("app:restart"),
   openGuide: (lang) => ipcRenderer.invoke("open-guide", lang),
   setFullScreen: (flag) => ipcRenderer.send("window:set-fullscreen", flag),
   isFullScreen: () => ipcRenderer.invoke("window:is-fullscreen"),
   onFullScreenChange: (cb) => {
      if (typeof cb !== "function") return () => {};
      const listener = (_event, isFs) => {
         try {
            cb(!!isFs);
         } catch (_) {}
      };
      ipcRenderer.on("window:fullscreen-changed", listener);
      // ritorna una funzione "unsubscribe" nel caso servisse
      return () => ipcRenderer.removeListener("window:fullscreen-changed", listener);
   }
});

/* ===============================
   📐 CALIBRAZIONE (unificata)
================================ */
contextBridge.exposeInMainWorld("calibrationAPI", {
   load: () => ipcRenderer.invoke("calibration:load"),
   save: (data) => ipcRenderer.invoke("calibration:save", data)
});

/* ===============================
   🖼️ TEXTURES
================================ */
contextBridge.exposeInMainWorld("textureAPI", {
   openTexturePicker: () => ipcRenderer.invoke("textures:select"),
   listTextures: () => ipcRenderer.invoke("textures:list")
});

/* ===============================
   🖌️ BRUSH TIPS
================================ */
contextBridge.exposeInMainWorld("brushAPI", {
   listBrushes: () => ipcRenderer.invoke("brushes:list")
});

/* ===============================
   🖊️ PUNTE DELLA PENNA (cantiere «Le Punte», Fetta 4)
   Una punta per volta (penTips.js usa readTip), solo i nomi
   per l'elenco, e la cartella da aprire per metterci le proprie.
================================ */
contextBridge.exposeInMainWorld("penTipsAPI", {
   list: () => ipcRenderer.invoke("pentips:list"),
   readTip: (nome) => ipcRenderer.invoke("pentips:read", nome),
   openFolder: () => ipcRenderer.invoke("pentips:openFolder")
});

/* =============================== 
   🖼️ PAPER TEXTURE (carta.png)
================================ */
contextBridge.exposeInMainWorld("paperTextureAPI", {
   getDataURL: () => ipcRenderer.invoke("papertexture:get")
});

/* ===============================
   🎨 COLORE DI STAMPA (cantiere «Tintometro», Fetta 1)
   ------------------------------------------------------------
   Profili di stampa, preferenze (profilo, intento, simula carta),
   tabella del soft-proof, analisi dei colori della ruota.
   Il renderer chiede per «id» di profilo: i percorsi restano nel
   processo principale (colorEngine.js).
================================ */
contextBridge.exposeInMainWorld("colorAPI", {
   listProfiles: (rescan) => ipcRenderer.invoke("color:list", !!rescan),
   getSettings: () => ipcRenderer.invoke("color:getSettings"),
   setSettings: (s) => ipcRenderer.invoke("color:setSettings", s),
   proofLut: (args) => ipcRenderer.invoke("color:proofLut", args || {}),
   analyze: (colors, args) => ipcRenderer.invoke("color:analyze", Object.assign({}, args || {}, { colors })),
   cmykToRgb: (cmyk, args) => ipcRenderer.invoke("color:cmykToRgb", Object.assign({}, args || {}, { cmyk })),
   addProfile: () => ipcRenderer.invoke("color:addProfile"),
   removeProfile: (id) => ipcRenderer.invoke("color:removeProfile", id),
   // Fetta 2: esporta per la stampa (pdfx.js). I pixel del foglio arrivano come Uint8Array RGBA.
   exportPrint: (args) => ipcRenderer.invoke("color:exportPrint", args || {})
});

/* ===============================
   🧊 LIBRERIA DEI MODELLI 3D (cantiere «Mano Libera», Fetta 1)
   ------------------------------------------------------------
   Importa (anche gli ZIP di Sketchfab), elenca, licenza scritta
   a mano, cancella. Il modello si carica da file:// (scheda.url).
================================ */
contextBridge.exposeInMainWorld("modelliAPI", {
   list: () => ipcRenderer.invoke("modelli:list"),
   importDialog: () => ipcRenderer.invoke("modelli:importDialog"),
   setLicenza: (id, licenza) => ipcRenderer.invoke("modelli:setLicenza", id, licenza || {}),
   remove: (id) => ipcRenderer.invoke("modelli:delete", id),
   openFolder: () => ipcRenderer.invoke("modelli:openFolder"),
   // Fetta 1b: dopo un'esportazione del foglio il main chiede i crediti dei modelli
   quandoCrediti: (cb) => { ipcRenderer.on("modelli:crediti", (_e, r) => cb(r)); },
   scriviCrediti: (id, testo) => ipcRenderer.invoke("modelli:scriviCrediti", id, testo)
});

/* ===============================
   📁 PROJECTS + AUTO-OPEN (Feature B)
================================ */
// La schermata di avvio (ponteAvvio.js): fotografia del foglio, ritorno alla schermata, aggiornamenti.
contextBridge.exposeInMainWorld("lavoriAPI", {
   quandoFoto: (cb) => { ipcRenderer.on("lavori:foto", (_e, r) => cb(r)); },
   foto: (r) => ipcRenderer.send("lavori:foto", r),
   nuovo: () => ipcRenderer.send("lavori:nuovo"),
   pronta: () => ipcRenderer.invoke("lavori:pronta"),
   tornaAvvio: () => ipcRenderer.invoke("lavori:tornaAvvio")
});

contextBridge.exposeInMainWorld("projectAPI", {
   listProjects: () => ipcRenderer.invoke("projects:list"),
   saveProject: tracked("saveProject", "projects:save"),
   openProjectDialog: () => ipcRenderer.invoke("projects:openDialog"),

   // Auto-Open
   readForResume: (p) => ipcRenderer.invoke("projects:readForResume", p),
   setAutoOpen: (fullPathOrNull) => ipcRenderer.invoke("projects:setAutoOpen", fullPathOrNull),
   getAutoOpen: () => ipcRenderer.invoke("projects:getAutoOpen"),
   tryAutoOpen: () => ipcRenderer.invoke("projects:tryAutoOpen")
});

/* ===============================
   🧩 PROGETTI PALLADIANA (.mspp.json)
   ------------------------------------------------------------
   File separati dai progetti mosaico. `save` passa da tracked()
   così riusa la barra di avanzamento del saveLoader.
================================ */
contextBridge.exposeInMainWorld("palladianaAPI", {
   listPalladiana: () => ipcRenderer.invoke("palladiana:list"),
   save: tracked("savePalladiana", "palladiana:save"),
   openDialog: () => ipcRenderer.invoke("palladiana:openDialog")
});

/* ===============================
   💾 AUTO-SAVE (silenzioso, NON tracked)
   ------------------------------------------------------------
   Non passa da `tracked()` di proposito: l'auto-salvataggio
   deve essere invisibile (no saveLoader modale). Espone una
   API dedicata usata dal modulo autoSave.js.
================================ */
contextBridge.exposeInMainWorld("autoSaveAPI", {
   // Scrive direttamente a un percorso esistente (sovrascrittura in-place,
   // qualunque sia il volume: HDD / USB / SD)
   writeToPath: (filePath, content) => ipcRenderer.invoke("autosave:writeToPath", { path: filePath, content }),

   // Crea/sovrascrive il file "di sessione" in userData/projects/ con
   // nome data+ora italiana, derivato dal timestamp passato.
   writeSession: (sessionDateMs, content) => ipcRenderer.invoke("autosave:writeSession", { sessionDateMs, content }),

   // Pruning: tiene solo gli ultimi N file di sessione (default 10 lato main).
   pruneSessions: (currentFilename) => ipcRenderer.invoke("autosave:pruneSessions", currentFilename),

   // Conferma chiusura: chiamata DOPO il salvataggio per far distruggere la finestra.
   confirmClose: () => ipcRenderer.invoke("autosave:confirm-close"),

   // Annulla chiusura: l'utente ha cliccato "Annulla chiusura" nell'overlay.
   abortClose: () => ipcRenderer.invoke("autosave:abort-close"),

   // Listener invocato quando il main intercetta il "close" della finestra.
   onCloseRequested: (cb) => {
      if (typeof cb !== "function") return () => {};
      const listener = () => {
         try {
            cb();
         } catch (_) {}
      };
      ipcRenderer.on("autosave:close-requested", listener);
      return () => ipcRenderer.removeListener("autosave:close-requested", listener);
   }
});

/* ===============================
   🖊️ WACOM TABLET API
   ------------------------------------------------------------
   Bridge IPC per il modulo wacomTablet.js (renderer-side).
================================ */
contextBridge.exposeInMainWorld("wacomAPI", {
   detectDevices: () => ipcRenderer.invoke("wacom:detect-devices"),
   openPreferences: () => ipcRenderer.invoke("wacom:open-preferences"),
   getInfo: () => ipcRenderer.invoke("wacom:get-info")
});

/* ===============================
   🌐 LANGUAGE API (i18n)
   ------------------------------------------------------------
   Bridge IPC per il modulo i18n.js (renderer-side).
   Persistenza della lingua dell'interfaccia in
   userData/language.json (gestito dal main process).
================================ */
contextBridge.exposeInMainWorld("languageAPI", {
   getLanguage: () => ipcRenderer.invoke("language:getLanguage"),
   setLanguage: (lang) => ipcRenderer.invoke("language:setLanguage", lang),
   getAvailableLanguages: () => ipcRenderer.invoke("language:getAvailableLanguages")
});

/* ===============================
   🔄 UPDATER API
   ------------------------------------------------------------
   Bridge IPC per il modulo updateChecker.js (renderer-side).
   Tutti gli handler IPC sono definiti in main.js sotto la sezione
   "SISTEMA AGGIORNAMENTI".
================================ */
contextBridge.exposeInMainWorld("updaterAPI", {
   getPlatformInfo: () => ipcRenderer.invoke("update:get-platform-info"),
   getSettings: () => ipcRenderer.invoke("update:get-settings"),
   setSettings: (settings) => ipcRenderer.invoke("update:set-settings", settings),
   fetchLatestRelease: (owner, repo) => ipcRenderer.invoke("update:fetch-latest", owner, repo),
   findReady: (args) => ipcRenderer.invoke("update:find-ready", args),
   clearDownloads: () => ipcRenderer.invoke("update:clear-downloads"),
   downloadAsset: (args) => ipcRenderer.invoke("update:download-asset", args),
   cancelDownload: () => ipcRenderer.invoke("update:cancel-download"),
   installAndQuit: (installerPath) => ipcRenderer.invoke("update:install-and-quit", installerPath),

   // Listener progress: ritorna una funzione di unsubscribe.
   onDownloadProgress: (cb) => {
      if (typeof cb !== "function") return () => {};
      const listener = (_event, progress) => {
         try { cb(progress); } catch (_) {}
      };
      ipcRenderer.on("update:download-progress", listener);
      return () => ipcRenderer.removeListener("update:download-progress", listener);
   }
});