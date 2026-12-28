// calibrationStore.js
const fs = require("fs");
const path = require("path");
const { app } = require("electron");

// (Caccia ai bug, 24/12/2026) Le impostazioni si scrivevano accanto al
// programma. Con «npm run dev» va; nell'app INSTALLATA quella cartella sta dentro
// app.asar, che è di sola lettura: la calibrazione (e la soglia del lazo, il
// timbro, la lente…) tornava sempre quella di fabbrica. Ora si scrive nei dati
// dell'utente. ⚠ Il nome è nuovo apposta: in quella cartella può esserci un
// «calibration.json» di una versione vecchia, con una calibrazione sbagliata.
function getDataPath() {
  return path.join(app.getPath("userData"), "calibrazione.json");
}
// Il file che arriva col programma: i valori di partenza, mai riscritti.
function getFactoryPath() {
  return path.join(__dirname, "../data/calibration.json");
}

function loadCalibration() {
    for (const file of [getDataPath(), getFactoryPath()]) {
        try {
            if (!fs.existsSync(file)) continue;
            const dati = JSON.parse(fs.readFileSync(file, "utf8"));
            if (dati && typeof dati === "object") return dati;
        } catch (err) {
            console.error("Errore lettura calibrazione:", err);
        }
    }
    return { calibrationFactor: 1 };
}

function saveCalibration(data) {
    const file = getDataPath();

    try {
        // prima un file a parte, poi lo scambio: spegnendosi il PC a metà le
        // impostazioni non si azzerano
        fs.writeFileSync(file + ".tmp", JSON.stringify(data, null, 2));
        fs.renameSync(file + ".tmp", file);
    } catch (err) {
        console.error("Errore salvataggio calibrazione:", err);
    }
}

module.exports = {
    loadCalibration,
    saveCalibration
};
