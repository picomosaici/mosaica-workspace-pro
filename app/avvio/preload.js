// Il ponte della schermata di avvio: una domanda sola, con l'elenco chiuso in avvioMain.js.
"use strict";
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("avvio", {
  chiedi: (cosa, ...a) => ipcRenderer.invoke("avvio:chiedi", String(cosa), ...a),
  quandoCerca: (f) => ipcRenderer.on("avvio:cerca", (_e, s) => f(s)),
  quandoSchermo: (f) => ipcRenderer.on("avvio:schermo", (_e, v) => f(v === true))
});
