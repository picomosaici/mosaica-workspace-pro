// scenaModelli.js — Mosaica Workspace Pro
// =====================================================================
//  LA SCENA 3D (cantiere «Mano Libera», Fetta 1)
//
//  Si importano modelli 3D (glTF/GLB, OBJ, STL, FBX, anche gli ZIP di
//  Sketchfab), si mettono in posa SUL FOGLIO — sotto le tessere, che restano
//  visibili sopra — e alla fine «📌 Fissa sfondo» li fotografa alla
//  risoluzione di stampa: la foto diventa lo sfondo di Mosaica, come
//  un'immagine caricata. Si torna in Scena quando si vuole, si ritocca e si
//  rifissa. Le tessere NON seguono i modelli (sono 2D).
//
//  COME È FATTA
//  • three.js (MIT, app/libs/three/, versione fissata nel cantiere) si
//    carica SOLO la prima volta che si entra in Scena: moduli ES con la
//    mappa degli import di index.html (trappola 334: niente WebAssembly,
//    la CSP di Mosaica lo blocca → Draco col decodificatore in JavaScript).
//  • La tela WebGL sta DENTRO canvas.wrapperEl, prima della tela bassa di
//    Fabric: lo zoom (CSS sul #paper) la porta con sé. Fabric in Scena ha il
//    fondo trasparente; sfondo e carta si nascondono (e tornano uscendo).
//    Sopra tutto un velo prende il mouse: Fabric e il pan non lo vedono.
//  • L'«occhio» è quello del pittore davanti al quadro: guarda dritto il
//    foglio (le verticali restano verticali), all'altezza dell'ORIZZONTE e
//    in fronte al PUNTO DI FUGA, da una DISTANZA in cm (prospettiva forte =
//    vicino; «piatta» = assonometria). Il foglio è il piano z = 0, in mm.
//  • Tre stili: ombreggiato, contorni (linee trovate dove cambiano la
//    profondità e l'orientamento della superficie), tutti e due.
//  • La scena va nel file del progetto dentro canvas.toJSON (chiave
//    «mosaicaScena», solo nei salvataggi: quelli che chiedono
//    «__isBackground»); i modelli NO: stanno nella libreria di Mosaica
//    (libreriaModelli.js, processo principale), il progetto li ricorda per
//    id e impronta. Riaprendo, la scena torna con l'apertura del progetto
//    (applyProjectData rivestita).
//  • Licenze: la libreria le legge (glTF di Sketchfab, license.txt); quando
//    mancano la Scena le chiede. NC / ND / SA danno un avviso; «📜 Crediti»
//    scrive l'attribuzione dei modelli della scena fissata.
//  • Gli AIUTI per la tessera a mano (Fetta 3): «Fissa sfondo» tiene anche
//    la POSA (modelli, posizioni, rotazioni, scala, occhio, foglio) in
//    fissata.scena; scenaModelli.aiuti.prepara() rimette in piedi quella
//    posa (copie dei modelli senza mappe, materiale a due facce) e tocca()
//    tira il raggio esatto dall'occhio a un punto del foglio (mm): punto,
//    normale verso chi guarda, quanto la superficie si vede di fronte.
//    proietta() fa il contrario. Rifissando o riaprendo, si rifà da capo.
//
//  PATTO: zero righe nei file protetti. Porte usate (con la guardia typeof):
//  canvas, A4_MM_W/H, view, mm2px, backgroundImageObject, paperTextureObject,
//  setCanvasBackgroundFromDataURL, applyProjectData (rivestita),
//  canvas.toJSON (rivestita sull'istanza), flashToast, hideRadial,
//  window.setInspectorSection, window.refreshInspectorContext (rivestita),
//  window.modelliAPI (preload).
// =====================================================================
(function () {
  "use strict";

  const VERSIONE = "1";
  const CHIAVE_FILE = "mosaicaScena";
  const DPI_FISSA = 300;
  const LATO_VISTA_MAX = 4096; // tetto del buffer della vista (px, lato lungo)
  const SCALA_PX = 150; // «Scala» col mouse: 150 px in su = il doppio (con Shift 750 px)
  const GRADI_PX = 0.5; // «Ruota» col mouse: mezzo grado per pixel (180° = 360 px)
  const SOGLIA_PX = 6; // «Ruota»: dopo quanti pixel si decide se è Giro o Inclina

  // ── testi ────────────────────────────────────────────────────────────
  function tr(key, params, fallback) {
    if (typeof __t === "function") return __t(key, params, fallback);
    let s = String(fallback != null ? fallback : key);
    if (params) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m));
    return s;
  }
  function avviso(msg) {
    try {
      if (typeof flashToast === "function") flashToast(msg);
      else console.log("[scena]", msg);
    } catch (_) {}
  }
  function lingua() {
    try {
      return (window.i18n && window.i18n.getLanguage && window.i18n.getLanguage()) || "it";
    } catch (_) {
      return "it";
    }
  }
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
  const r2 = (v) => Math.round(v * 100) / 100;

  // ── lo stato (quello che va nel file) ───────────────────────────────
  function statoVuoto() {
    return {
      modelli: [],
      occhio: { orizzonte: 0.45, fugaX: 0.5, prospettiva: 80 },
      luce: { azimut: -35, elevazione: 40, forza: 2.4, ambiente: 0.9, ombra: true },
      stile: { modo: "ombre", coloreLinee: "#1a1a1a", spessoreMm: 0.35, sensibilita: 50, filari: true },
      tessereOpacita: 1,
      fissata: null
    };
  }
  let S = statoVuoto();
  // quello che NON va nel file
  const V = {
    attiva: false,
    scelto: null,
    gizmo: "sposta",
    annulla: [],
    ripristina: [],
    sporco: true,
    raf: 0,
    salvato: null, // stato di Fabric prima di entrare
    caricando: 0,
    trascina: null, // il modello preso col mouse
    calamita: true, // i pezzi di base si attaccano fra loro (Fetta L)
    insieme: false, // Sposta, Ruota e Scala valgono per tutta la scena
    lib: { scheda: "base", gruppo: "", alto: 0 } // dove si era rimasti nella Libreria
  };
  let G = null; // three.js e i suoi oggetti, dopo caricaThree()

  // ── il foglio ────────────────────────────────────────────────────────
  function foglio() {
    const W = typeof A4_MM_W === "number" ? A4_MM_W : 210;
    const H = typeof A4_MM_H === "number" ? A4_MM_H : 297;
    return { W, H, diag: Math.hypot(W, H) };
  }
  // Distanza dell'occhio dal foglio (mm). prospettiva 100 = mezza diagonale
  // (fortissima), 80 ≈ 1,5 diagonali (una foto «normale»), ogni 12,5 punti
  // in meno la distanza raddoppia; 0 = piatta (assonometria).
  function distanzaOcchio() {
    const p = Math.max(0, Math.min(100, num(S.occhio.prospettiva, 80)));
    if (p <= 0) return Infinity;
    return foglio().diag * 0.5 * Math.pow(2, (100 - p) / 12.5);
  }

  // =====================================================================
  //  THREE.JS (si carica la prima volta)
  // =====================================================================
  async function caricaThree() {
    if (G) return G;
    const T = await import("three");
    const [g, o, m, s, f, d, tcm] = await Promise.all([
      import("three/addons/loaders/GLTFLoader.js"),
      import("three/addons/loaders/OBJLoader.js"),
      import("three/addons/loaders/MTLLoader.js"),
      import("three/addons/loaders/STLLoader.js"),
      import("three/addons/loaders/FBXLoader.js"),
      import("three/addons/loaders/DRACOLoader.js"),
      import("three/addons/controls/TransformControls.js")
    ]);
    const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: false });
    renderer.setPixelRatio(1);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = T.PCFShadowMap; // r187: PCFSoftShadowMap non c'è più (diventa questa)
    renderer.domElement.id = "scenaGL";
    renderer.domElement.style.cssText = "position:absolute;left:0;top:0;pointer-events:none;";

    const scene = new T.Scene();
    scene.background = new T.Color(0xffffff);
    const radice = new T.Group();
    radice.name = "modelli";
    scene.add(radice);
    const ambiente = new T.HemisphereLight(0xffffff, 0x8a8a8a, 1);
    scene.add(ambiente);
    const sole = new T.DirectionalLight(0xffffff, 2.4);
    sole.castShadow = true;
    sole.shadow.mapSize.set(2048, 2048);
    sole.shadow.bias = -0.0005;
    sole.shadow.normalBias = 0.6;
    scene.add(sole);
    scene.add(sole.target);
    const terra = new T.Mesh(new T.PlaneGeometry(1, 1), new T.ShadowMaterial({ opacity: 0.28 }));
    terra.rotation.x = -Math.PI / 2;
    terra.receiveShadow = true;
    terra.layers.set(1); // non entra nei contorni
    scene.add(terra);

    const camP = new T.PerspectiveCamera();
    const camO = new T.OrthographicCamera();
    for (const c of [camP, camO]) { c.layers.enable(1); }

    // sopra: gizmo e scatola del modello scelto (solo nella vista, mai nella foto)
    const sopra = new T.Scene();
    const tc = new tcm.TransformControls(camP, document.createElement("div"));
    tc.setSize(0.9);
    const tcHelper = tc.getHelper();
    sopra.add(tcHelper);
    const scatola = new T.BoxHelper(undefined, 0xffc107);
    scatola.visible = false;
    sopra.add(scatola);

    // i bersagli: colore (MSAA), normali + profondità
    const rtC = new T.WebGLRenderTarget(4, 4, { samples: 4, type: T.HalfFloatType });
    const rtN = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType });
    rtN.depthTexture = new T.DepthTexture(4, 4);
    const matNormali = new T.MeshNormalMaterial({ side: T.DoubleSide });

    const composito = new T.ShaderMaterial({
      uniforms: {
        tColore: { value: rtC.texture },
        tNormali: { value: rtN.texture },
        tProf: { value: rtN.depthTexture },
        risoluzione: { value: new T.Vector2(4, 4) },
        spessore: { value: 1.5 },
        vicino: { value: 1 },
        lontano: { value: 1000 },
        orto: { value: false },
        usaColore: { value: true },
        usaLinee: { value: false },
        coloreLinee: { value: new T.Color(0x1a1a1a) },
        sogliaN: { value: 0.25 },
        sogliaP: { value: 0.02 }
      },
      vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: `
        uniform sampler2D tColore; uniform sampler2D tNormali; uniform sampler2D tProf;
        uniform vec2 risoluzione; uniform float spessore; uniform float vicino; uniform float lontano;
        uniform bool orto; uniform bool usaColore; uniform bool usaLinee; uniform vec3 coloreLinee;
        uniform float sogliaN; uniform float sogliaP;
        varying vec2 vUv;
        float prof(vec2 uv){
          float z = texture2D(tProf, uv).x;
          if (z >= 0.99999) return 1e9;
          if (orto) return vicino + z * (lontano - vicino);
          float n = z * 2.0 - 1.0;
          return (2.0 * vicino * lontano) / (lontano + vicino - n * (lontano - vicino));
        }
        vec4 nor(vec2 uv){ vec4 t = texture2D(tNormali, uv); return vec4(t.rgb * 2.0 - 1.0, t.a); }
        float bordo(vec2 uv, vec2 passo){
          float d0 = prof(uv); vec4 n0 = nor(uv);
          float e = 0.0;
          for (int i = 0; i < 8; i++) {
            float a = float(i) * 0.7853982;
            vec2 o = vec2(cos(a), sin(a)) * passo;
            float d1 = prof(uv + o); vec4 n1 = nor(uv + o);
            float vuoti = abs(n0.a - n1.a);
            float ed = 0.0;
            if (vuoti > 0.5) ed = 1.0;
            else if (n0.a > 0.5) {
              float rel = abs(d1 - d0) / max(min(d0, d1), 1e-3);
              ed = smoothstep(sogliaP, sogliaP * 2.0, rel);
              float dn = 1.0 - dot(normalize(n0.xyz), normalize(n1.xyz));
              ed = max(ed, smoothstep(sogliaN, sogliaN * 1.6, dn));
            }
            e = max(e, ed);
          }
          return e;
        }
        void main(){
          vec3 base = usaColore ? texture2D(tColore, vUv).rgb : vec3(1.0);
          float linea = 0.0;
          if (usaLinee) {
            vec2 px = 1.0 / risoluzione;
            float r = max(spessore * 0.5, 0.5);
            linea = 0.5 * bordo(vUv, px * r) + 0.5 * bordo(vUv, px * r * 0.5);
            linea = clamp(linea * 1.25, 0.0, 1.0);
          }
          gl_FragColor = vec4(mix(base, coloreLinee, linea), 1.0);
          #include <colorspace_fragment>
        }`,
      depthTest: false,
      depthWrite: false
    });
    const quad = new T.Mesh(new T.PlaneGeometry(2, 2), composito);
    quad.frustumCulled = false;
    const scenaQuad = new T.Scene();
    scenaQuad.add(quad);
    const camQuad = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1);

    const draco = new d.DRACOLoader();
    draco.setDecoderPath("libs/three/addons/libs/draco/");
    draco.setDecoderConfig({ type: "js" }); // trappola 334: niente wasm sotto la CSP
    const gltf = new g.GLTFLoader();
    gltf.setDRACOLoader(draco);
    // Le immagini DENTRO il file (GLB, data URI) il caricatore le apre con createImageBitmap,
    // cioè con fetch() di un indirizzo blob:, e la CSP di Mosaica non ha blob: nel connect-src:
    // la texture non arriva e il modello resta grigio (trappola 343). Si fa leggere con un
    // <img>, come le immagini nei file separati (img-src ha già blob: e data:).
    gltf.register((parser) => {
      const tl = new T.TextureLoader(parser.options.manager);
      if (typeof tl.setPriority === "function") tl.setPriority(parser.options.priority);
      if (typeof tl.setCache === "function") tl.setCache(parser.options.cache);
      tl.setCrossOrigin(parser.options.crossOrigin);
      tl.setWithCredentials(parser.options.withCredentials);
      tl.setRequestHeader(parser.options.requestHeader);
      parser.textureLoader = tl;
      return { name: "mosaica_immagini_con_img" };
    });

    G = {
      T, renderer, scene, radice, ambiente, sole, terra, camP, camO, cam: camP, sopra, tc, tcHelper, scatola,
      rtC, rtN, matNormali, composito, scenaQuad, camQuad,
      loaders: { gltf, obj: new o.OBJLoader(), mtl: m.MTLLoader, stl: new s.STLLoader(), fbx: new f.FBXLoader() },
      oggetti: new Map(), // uid → Group
      cache: new Map(), // libId → Promise<{ nucleo, dimensioni }>
      raggio: new T.Raycaster(),
      filari: { mat: new Set(), on: null }, // i materiali dei modelli di base, con e senza filari di tessere
      vistaW: 0,
      vistaH: 0
    };
    tc.addEventListener("dragging-changed", (e) => {
      if (!e.value) {
        leggiDaOggetto(V.scelto);
        fotografa();
        aggiornaPannello();
      }
    });
    tc.addEventListener("objectChange", () => {
      leggiDaOggetto(V.scelto);
      sporca();
      aggiornaNumeri();
    });
    tc.addEventListener("change", sporca);
    return G;
  }

  // =====================================================================
  //  LA CAMERA (l'occhio del pittore)
  // =====================================================================
  function aggiornaCamera() {
    if (!G) return;
    const { W, H } = foglio();
    const ex = num(S.occhio.fugaX, 0.5) * W;
    const ey = -num(S.occhio.orizzonte, 0.45) * H; // y del mondo (in su)
    const D = distanzaOcchio();
    const est = estensioneScena();
    if (Number.isFinite(D)) {
      const c = G.camP;
      const vicino = Math.max(0.5, D * 0.01);
      const lontano = D + est + 4 * foglio().diag;
      c.position.set(ex, ey, D);
      c.quaternion.identity();
      c.near = vicino;
      c.far = lontano;
      // frustum fuori asse: il foglio intero, guardando dritto (lens shift)
      const k = vicino / D;
      c.projectionMatrix.makePerspective((0 - ex) * k, (W - ex) * k, (0 - ey) * k, (-H - ey) * k, vicino, lontano);
      c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
      c.updateMatrixWorld(true);
      G.cam = c;
    } else {
      const c = G.camO;
      const z = est + 2 * foglio().diag;
      c.position.set(ex, ey, z);
      c.quaternion.identity();
      c.left = 0 - ex; c.right = W - ex; c.top = 0 - ey; c.bottom = -H - ey;
      c.near = 0.5;
      c.far = 2 * z + est;
      c.updateProjectionMatrix();
      c.updateMatrixWorld(true);
      G.cam = c;
    }
    G.tc.camera = G.cam;
  }
  function estensioneScena() {
    if (!G) return 0;
    const b = new G.T.Box3().setFromObject(G.radice);
    if (b.isEmpty()) return 0;
    return Math.max(Math.abs(b.min.z), Math.abs(b.max.z), b.max.x - b.min.x, b.max.y - b.min.y);
  }

  function aggiornaLuce() {
    if (!G) return;
    const L = S.luce;
    const az = (num(L.azimut, -35) * Math.PI) / 180;
    const el = (Math.max(2, Math.min(89, num(L.elevazione, 40))) * Math.PI) / 180;
    const dir = new G.T.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
    const b = new G.T.Box3().setFromObject(G.radice);
    const { W, H } = foglio();
    const centro = b.isEmpty() ? new G.T.Vector3(W / 2, -H / 2, 0) : b.getCenter(new G.T.Vector3());
    const raggio = b.isEmpty() ? foglio().diag : Math.max(20, b.getSize(new G.T.Vector3()).length());
    G.sole.intensity = Math.max(0, num(L.forza, 2.4));
    G.ambiente.intensity = Math.max(0, num(L.ambiente, 0.9));
    G.sole.position.copy(centro).addScaledVector(dir, raggio * 2);
    G.sole.target.position.copy(centro);
    G.sole.target.updateMatrixWorld();
    const sc = G.sole.shadow.camera;
    sc.left = -raggio * 1.6; sc.right = raggio * 1.6; sc.top = raggio * 1.6; sc.bottom = -raggio * 1.6;
    sc.near = 1; sc.far = raggio * 5;
    sc.updateProjectionMatrix();
    G.sole.castShadow = !!L.ombra;
    // la terra: sotto il modello più basso, grande
    G.terra.visible = !!L.ombra && !b.isEmpty();
    if (!b.isEmpty()) {
      G.terra.position.set(centro.x, b.min.y + 0.01, centro.z);
      const lato = raggio * 8;
      G.terra.scale.set(lato, lato, 1);
    }
  }

  // =====================================================================
  //  I MODELLI
  // =====================================================================
  function voce(uid) {
    return S.modelli.find((m) => m.uid === uid) || null;
  }
  function nuovoUid() {
    return "s" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  // Carica dalla libreria (una volta per modello: le copie condividono
  // geometrie e materiali) e normalizza: il «nucleo» ha la base al centro
  // del fondo della sua scatola nell'origine.
  function caricaDaLibreria(scheda) {
    if (G.cache.has(scheda.id)) return G.cache.get(scheda.id);
    const T = G.T;
    const p = (async () => {
      let obj;
      const fmt = scheda.formato;
      if (fmt === "glb" || fmt === "gltf") {
        const r = await G.loaders.gltf.loadAsync(scheda.url);
        obj = r.scene || (r.scenes && r.scenes[0]);
      } else if (fmt === "fbx") {
        obj = await G.loaders.fbx.loadAsync(scheda.url);
      } else if (fmt === "stl") {
        const geo = await G.loaders.stl.loadAsync(scheda.url);
        if (!geo.attributes.normal) geo.computeVertexNormals();
        const col = geo.hasColors ? null : 0xc4c0b8;
        obj = new T.Mesh(geo, new T.MeshStandardMaterial({ color: col || 0xffffff, vertexColors: !!geo.hasColors, roughness: 0.55, metalness: 0 }));
        obj.rotation.x = -Math.PI / 2; // gli STL sono quasi sempre «Z in su»
        const gg = new T.Group();
        gg.add(obj);
        obj = gg;
      } else if (fmt === "obj") {
        const testo = await new T.FileLoader().loadAsync(scheda.url);
        const libs = String(testo).match(/^\s*mtllib\s+(.+?)\s*$/im);
        const ol = new (G.loaders.obj.constructor)();
        if (libs) {
          try {
            const ml = new G.loaders.mtl();
            ml.setPath(scheda.cartellaUrl);
            const mats = await ml.loadAsync(libs[1]);
            mats.preload();
            ol.setMaterials(mats);
          } catch (e) {
            console.warn("[scena] mtl non caricato", e);
          }
        }
        obj = ol.parse(String(testo));
      } else {
        throw new Error("formato " + fmt);
      }
      if (!obj) throw new Error("vuoto");
      obj.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = true;
          o.receiveShadow = true;
          if (!o.material) o.material = new T.MeshStandardMaterial({ color: 0xc4c0b8 });
          if (scheda.base) preparaFilari(o.material);
        }
      });
      obj.updateMatrixWorld(true);
      const b = new T.Box3().setFromObject(obj);
      if (b.isEmpty()) throw new Error("modello vuoto");
      const c = b.getCenter(new T.Vector3());
      const nucleo = new T.Group();
      obj.position.sub(new T.Vector3(c.x, b.min.y, c.z));
      nucleo.add(obj);
      return { nucleo, dimensioni: b.getSize(new T.Vector3()).toArray() };
    })();
    G.cache.set(scheda.id, p);
    p.catch(() => G.cache.delete(scheda.id));
    return p;
  }

  // «Filari di tessere» sui modelli di base: la texture si toglie e resta la tinta
  // media, per chi vuole decidere da sé l'andamento delle tessere.
  function preparaFilari(mat) {
    if (!mat || !mat.map || G.filari.mat.has(mat)) return;
    mat.map.anisotropy = Math.min(8, G.renderer.capabilities.getMaxAnisotropy());
    let t = mat.userData && Array.isArray(mat.userData.tinta) ? mat.userData.tinta : null;
    const liscia = new G.T.Color(0.6, 0.55, 0.45);
    if (t) liscia.setRGB(t[0], t[1], t[2]);
    else try {
      const c = document.createElement("canvas");
      c.width = c.height = 1;
      const x = c.getContext("2d");
      x.imageSmoothingQuality = "high";
      x.drawImage(mat.map.image, 0, 0, 1, 1);
      const d = x.getImageData(0, 0, 1, 1).data;
      liscia.setRGB(d[0] / 255, d[1] / 255, d[2] / 255, G.T.SRGBColorSpace);
    } catch (_) {}
    mat.userData.filari = { mappa: mat.map, liscia };
    G.filari.mat.add(mat);
    G.filari.on = null; // da riapplicare
  }
  function applicaFilari() {
    const on = S.stile.filari !== false;
    if (!G || G.filari.on === on) return;
    G.filari.on = on;
    for (const m of G.filari.mat) {
      m.map = on ? m.userData.filari.mappa : null;
      if (on) m.color.setRGB(1, 1, 1);
      else m.color.copy(m.userData.filari.liscia);
      m.needsUpdate = true;
    }
  }

  function segnaPosto(it) {
    // un modello che manca nella libreria: una scatola tratteggiata col suo posto
    const T = G.T;
    const d = it.dimensioni || [1, 1, 1];
    const geo = new T.EdgesGeometry(new T.BoxGeometry(d[0], d[1], d[2]));
    const linee = new T.LineSegments(geo, new T.LineDashedMaterial({ color: 0xd04040, dashSize: 2, gapSize: 1.5 }));
    linee.position.y = d[1] / 2;
    linee.computeLineDistances();
    const n = new T.Group();
    n.add(linee);
    return n;
  }

  function applicaAOggetto(it) {
    const g = G && G.oggetti.get(it.uid);
    if (!g) return;
    g.position.fromArray(it.pos);
    g.rotation.set((it.rot[0] * Math.PI) / 180, (it.rot[1] * Math.PI) / 180, (it.rot[2] * Math.PI) / 180, "YXZ");
    g.scale.setScalar(it.scala);
    g.updateMatrixWorld(true);
  }
  function leggiDaOggetto(uid) {
    const it = voce(uid);
    const g = G && G.oggetti.get(uid);
    if (!it || !g) return;
    it.pos = g.position.toArray().map((v) => r2(v));
    const e = new G.T.Euler().setFromQuaternion(g.quaternion, "YXZ");
    it.rot = [e.x, e.y, e.z].map((v) => r2((v * 180) / Math.PI));
    it.scala = g.scale.x;
  }

  async function costruisciOggetto(it) {
    const T = G.T;
    const g = new T.Group();
    g.name = it.uid;
    g.userData.uid = it.uid;
    g.userData.chi = it.libId + "|" + it.impronta; // se cambia (Ritrova, annulla) l'oggetto si rifà
    G.oggetti.set(it.uid, g);
    G.radice.add(g);
    let scheda = null;
    try {
      scheda = await trovaInLibreria(it);
    } catch (_) {}
    if (!G.oggetti.has(it.uid)) return; // tolto nel frattempo
    if (!scheda) {
      it.manca = true;
      g.add(segnaPosto(it));
    } else {
      it.manca = false;
      try {
        V.caricando++;
        const { nucleo, dimensioni } = await caricaDaLibreria(scheda);
        if (!G.oggetti.has(it.uid)) return;
        g.add(nucleo.clone(true));
        it.dimensioni = dimensioni;
      } catch (e) {
        console.warn("[scena] modello non caricato", e);
        it.manca = true;
        g.add(segnaPosto(it));
        avviso(tr("scena.toast.loadError", { nome: it.nome }, "⚠️ Non riesco ad aprire «{nome}»"));
      } finally {
        V.caricando--;
      }
    }
    applicaAOggetto(it);
    aggiornaCamera();
    aggiornaLuce();
    sporca();
    aggiornaPannello();
  }

  let _libreria = null;
  async function libreria(ricarica) {
    if (!_libreria || ricarica) {
      try {
        _libreria = window.modelliAPI && window.modelliAPI.list ? (await window.modelliAPI.list()) || [] : [];
      } catch (_) {
        _libreria = [];
      }
    }
    return _libreria;
  }
  async function trovaInLibreria(it) {
    const lib = await libreria(false);
    return lib.find((s) => s.id === it.libId && s.presente !== false) || lib.find((s) => it.impronta && s.impronta === it.impronta && s.presente !== false) || null;
  }

  function rifaiOggetto(it) {
    const g = G.oggetti.get(it.uid);
    if (g) { G.radice.remove(g); G.oggetti.delete(it.uid); }
    return costruisciOggetto(it);
  }

  // =====================================================================
  //  RITROVARE UN MODELLO CHE MANCA (Fetta 1b)
  // =====================================================================
  // Il progetto ricorda la posa ma non il modello (B4): su un altro PC, o se
  // il modello è stato cancellato dalla Libreria, al suo posto c'è una scatola
  // tratteggiata. Lo STESSO file (stessa impronta) torna da solo; un file
  // DIVERSO prende il posto solo su richiesta, con la posa e l'altezza di prima.
  const mancanti = () => S.modelli.filter((m) => m.manca);
  const stessoFile = (it, scheda) => !!it.impronta && it.impronta === scheda.impronta;

  // Rimette al loro posto i modelli che la libreria adesso ha. Ritorna quanti.
  async function ricollega() {
    let n = 0;
    for (const it of mancanti()) {
      const scheda = await trovaInLibreria(it);
      if (!scheda) continue;
      aggiornaVoce(it, scheda);
      if (G) await rifaiOggetto(it);
      else it.manca = false;
      if (!it.manca) n++;
    }
    if (n) {
      A = null;
      if (V.scelto) scegli(V.scelto);
      fotografa();
    }
    return n;
  }
  function aggiornaVoce(it, scheda) {
    const prima = it.libId;
    const stesso = stessoFile(it, scheda);
    it.libId = scheda.id;
    it.impronta = scheda.impronta;
    it.formato = scheda.formato;
    if (!stesso) it.nome = scheda.nome;
    // la licenza: quella della libreria, ma una già scritta nel progetto non si perde
    if ((scheda.licenza && scheda.licenza.tipo) || !stesso) it.licenza = Object.assign({}, scheda.licenza || {});
    if (stesso && S.fissata && S.fissata.scena) {
      (S.fissata.scena.modelli || []).forEach((m) => { if (m.impronta === scheda.impronta || m.libId === prima) { m.libId = scheda.id; m.impronta = scheda.impronta; } });
    }
  }
  // Un altro modello al posto di quello che manca: stessa posa, stessa altezza.
  async function metti(uid, scheda) {
    const it = voce(uid);
    if (!it) return false;
    await caricaThree();
    let dim;
    try {
      dim = (await caricaDaLibreria(scheda)).dimensioni;
    } catch (_) {
      avviso(tr("scena.toast.loadError", { nome: scheda.nome }, "⚠️ Non riesco ad aprire «{nome}»"));
      return false;
    }
    const stesso = stessoFile(it, scheda);
    if (!stesso && it.dimensioni && it.dimensioni[1] > 0 && dim[1] > 0) it.scala = (it.dimensioni[1] * it.scala) / dim[1];
    aggiornaVoce(it, scheda);
    it.dimensioni = dim;
    A = null;
    await rifaiOggetto(it);
    scegli(it.uid);
    fotografa();
    avviso(tr("scena.toast.found", { nome: it.nome }, "🔗 «{nome}» è di nuovo al suo posto"));
    if (!stesso) avvisiLicenza(it.licenza, it.nome).forEach((a, i) => setTimeout(() => avviso(a.testo), 1600 * (i + 1)));
    return true;
  }
  // «🔎 Ritrova»: si sceglie il file. Se è lo stesso, tornano tutti quelli che lo usano.
  async function ritrova(uid) {
    const it = voce(uid);
    if (!it || !window.modelliAPI || !window.modelliAPI.importDialog) return false;
    const r = (await window.modelliAPI.importDialog()) || {};
    for (const er of r.errori || []) {
      avviso(tr("scena.toast.importError", { file: er.file, motivo: tr("scena.err." + er.errore, null, er.errore) }, "⚠️ «{file}» non importato: {motivo}"));
    }
    if (!r.schede || !r.schede.length) return false;
    await libreria(true);
    if (r.schede.some((s) => mancanti().some((m) => stessoFile(m, s)))) {
      const n = await ricollega();
      if (n) avviso(tr(n === 1 ? "scena.toast.found" : "scena.toast.foundMany", { nome: it.nome, n }, n === 1 ? "🔗 «{nome}» è di nuovo al suo posto" : "🔗 Modelli di nuovo al loro posto: {n}"));
      if (!voce(uid) || !voce(uid).manca) return true;
    }
    let scheda = r.schede[0];
    if (!window.confirm(tr("scena.find.other", { file: scheda.nome, nome: it.nome }, "«{file}» non è lo stesso file di «{nome}». Lo metto al suo posto, con la stessa posa e la stessa altezza?"))) return false;
    if (scheda.licenza && scheda.licenza.daChiedere) scheda = (await chiediLicenza(scheda)) || scheda;
    return metti(uid, scheda);
  }

  // Sincronizza gli oggetti three con S.modelli (dopo annulla, apertura…)
  async function sincronizza() {
    if (!G) return;
    const vivi = new Set(S.modelli.map((m) => m.uid));
    for (const [uid, g] of G.oggetti) {
      if (!vivi.has(uid)) {
        G.radice.remove(g);
        G.oggetti.delete(uid);
      }
    }
    const nuovi = [];
    for (const it of S.modelli) {
      const g = G.oggetti.get(it.uid);
      if (g && g.userData.chi === it.libId + "|" + it.impronta) applicaAOggetto(it);
      else nuovi.push(rifaiOggetto(it));
    }
    if (V.scelto && !vivi.has(V.scelto)) scegli(null);
    await Promise.all(nuovi);
    aggiornaCamera();
    aggiornaLuce();
    sporca();
  }

  // =====================================================================
  //  IL KIT DI BASE (Fetta L): pezzi in metri veri, con un modulo di 3 m
  // =====================================================================
  // Ogni modello importato entra alto il 40 % del foglio; i pezzi del kit no:
  // dal secondo in poi prendono la scala di quelli che ci sono già (un vaso
  // resta un vaso accanto a una colonna) e si mettono al posto giusto: una
  // colonna a 3 m dalla colonna scelta, un'arcata sopra, un muro di fianco.
  // Quello che serve sta nell'indice di app/modelliBase: largo (la misura per
  // affiancare), asse (l'interasse fra due colonne), tipo «sopra» / «suolo».
  const kitDi = (it) => (it && !it.manca && (_libreria || []).find((s) => s.base && s.kit && s.id === it.libId)) || null;
  const pezziKit = () => S.modelli.filter(kitDi);
  function rifKit() {
    const l = pezziKit(), sc = voce(V.scelto);
    return sc && l.includes(sc) ? sc : l[l.length - 1] || null;
  }
  function accanto(rif, b) {
    const s = rif.scala, { W } = foglio();
    const kit = pezziKit(), terraDi = (m) => m.pos[1];
    let a = kitDi(rif);
    const alto = (k) => k.misure[1] * s;
    const posto = (r, lato, y) => { const g = (r.rot[1] * Math.PI) / 180; return [r2(r.pos[0] + Math.cos(g) * lato), r2(y), r2(r.pos[2] - Math.sin(g) * lato)]; };
    if (b.tipo === "suolo" && a.tipo !== "suolo") return posto(rif, 0, rif.pos[1] - alto(b));
    if (a.tipo === "suolo" && b.tipo !== "suolo") return posto(rif, 0, rif.pos[1] + alto(a));
    if (b.tipo === "sopra" && a.id !== b.id) return posto(rif, a.asse ? (b.largo / 2) * s : 0, rif.pos[1] + alto(a)); // da colonna a colonna, o in cima
    let r = rif;
    if (b.tipo !== "sopra" && a.tipo === "sopra") { r = kit.filter((m) => kitDi(m).tipo !== "sopra").pop() || rif; a = kitDi(r); }
    const passo = (a.asse && b.asse ? Math.max(a.asse, b.asse) : (a.largo + b.largo) / 2) * s;
    // a destra; se esce dal foglio, a sinistra dell'ultimo della fila
    let p = posto(r, passo, terraDi(r));
    if (p[0] > W * 1.02) {
      const occupato = (q) => S.modelli.some((m) => Math.hypot(m.pos[0] - q[0], m.pos[1] - q[1], m.pos[2] - q[2]) < 1);
      p = posto(r, -passo, terraDi(r));
      for (let i = 2; i < 12 && occupato(p); i++) p = posto(r, -passo * i, terraDi(r));
      if (p[0] < -W * 0.02) p = [r2(r.pos[0] + W * 0.08), r2(terraDi(r)), r.pos[2]]; // non c'è posto da nessuna parte: un po' spostato, come Duplica
    }
    return p;
  }
  // Il primo pezzo: 40 % del foglio come gli altri modelli, ma quelli fatti per
  // ripetersi (colonne, archi, muri… ogni 3 m) lasciano posto a due campate.
  function primaScala(b, lato) {
    const { W, H } = foglio(), passo = b.base && b.kit ? b.asse || (b.largo > 2.9 && b.largo < 3.2 ? b.largo : 0) : 0;
    return Math.min((0.4 * H) / lato, passo ? (0.42 * W) / passo : Infinity);
  }
  // «📏 In proporzione»: tutti i pezzi del kit alla scala di quello scelto (i piedi restano dove sono)
  const fuoriScala = (it) => pezziKit().some((m) => Math.abs(m.scala / it.scala - 1) > 0.005);
  function inProporzione(uid) {
    const it = voce(uid);
    if (!kitDi(it) || !fuoriScala(it)) return false;
    pezziKit().forEach((m) => { m.scala = it.scala; applicaAOggetto(m); });
    aggiornaCamera(); aggiornaLuce(); sporca(); fotografa(); aggiornaPannello();
    return true;
  }
  // La calamita: mentre si trascina, i bordi e il centro del pezzo si attaccano
  // a quelli degli altri pezzi del kit entro CALAMITA_MM. assi = [0, 1] o [2].
  const CALAMITA_MM = 2.2;
  function mezzi(it) {
    const k = kitDi(it), g = (it.rot[1] * Math.PI) / 180, c = Math.abs(Math.cos(g)), s = Math.abs(Math.sin(g));
    const l = (k.largo / 2) * it.scala, d = (k.misure[2] / 2) * it.scala;
    return [c * l + s * d, k.misure[1] * it.scala, s * l + c * d];
  }
  function calamita(it, pos, assi) {
    if (!V.calamita || V.insieme || !kitDi(it) || it.rot[0] || it.rot[2]) return pos;
    const p = pos.slice(), m = mezzi(it);
    const altri = pezziKit().filter((o) => o.uid !== it.uid && !o.rot[0] && !o.rot[2]).map((o) => ({ p: o.pos, m: mezzi(o) }));
    for (const i of assi) {
      let meglio = CALAMITA_MM, di = 0;
      for (const o of altri) {
        const miei = i === 1 ? [0, m[1]] : [-m[i], 0, m[i]], suoi = i === 1 ? [0, o.m[1]] : [-o.m[i], 0, o.m[i]];
        for (const a of miei) for (const b of suoi) {
          const d = o.p[i] + b - (pos[i] + a);
          if (Math.abs(d) < meglio) { meglio = Math.abs(d); di = d; }
        }
      }
      p[i] = r2(pos[i] + di);
    }
    return p;
  }
  // «🧩 Tutta la scena»: quello che si fa al modello scelto (spostarlo, girarlo,
  // ingrandirlo) lo fanno anche gli altri, come un blocco solo attorno ai suoi piedi.
  const posa = (m) => ({ uid: m.uid, pos: m.pos.slice(), rot: m.rot.slice(), scala: m.scala });
  function trascinaTutti(it, inizio) {
    const da = inizio.find((q) => q.uid === it.uid);
    if (!da) return;
    const f = it.scala / da.scala, g = ((it.rot[1] - da.rot[1]) * Math.PI) / 180, c = Math.cos(g), s = Math.sin(g);
    for (const q of inizio) {
      const m = q.uid !== it.uid && voce(q.uid);
      if (!m) continue;
      const x = (q.pos[0] - da.pos[0]) * f, y = (q.pos[1] - da.pos[1]) * f, z = (q.pos[2] - da.pos[2]) * f;
      m.pos = [r2(it.pos[0] + x * c + z * s), r2(it.pos[1] + y), r2(it.pos[2] - x * s + z * c)];
      m.rot = [q.rot[0], r2(((((q.rot[1] + it.rot[1] - da.rot[1] + 180) % 360) + 360) % 360) - 180), q.rot[2]];
      m.scala = q.scala * f;
      applicaAOggetto(m);
    }
  }

  // Mette un modello della libreria nella scena: al centro, appoggiato a
  // tre quarti del foglio, alto quanto il 40 % del foglio. Un pezzo del kit
  // invece va in proporzione e accanto a quelli che ci sono (vedi sopra).
  async function aggiungi(scheda, opz) {
    opz = opz || {};
    await caricaThree();
    const { W, H } = foglio();
    let dimensioni = [1, 1, 1];
    try {
      dimensioni = (await caricaDaLibreria(scheda)).dimensioni;
    } catch (e) {
      avviso(tr("scena.toast.loadError", { nome: scheda.nome }, "⚠️ Non riesco ad aprire «{nome}»"));
      throw e;
    }
    const lato = Math.max(dimensioni[0], dimensioni[1], dimensioni[2]) || 1;
    if (scheda.base) await libreria(false);
    const rif = scheda.base && scheda.kit && !opz.pos && !opz.scala ? rifKit() : null;
    if (rif) {
      const lung = lato * rif.scala; // in proporzione starebbe ancora sul foglio?
      if (lung <= 1.7 * Math.max(W, H) && lung >= 0.01 * H) opz = { pos: accanto(rif, scheda), rot: [0, rif.rot[1], 0], scala: rif.scala };
      else avviso(tr("scena.toast.outOfScale", { nome: scheda.nome, altro: rif.nome }, "📏 In proporzione a «{altro}» non starebbe sul foglio: «{nome}» entra a misura piena. «Tutti in proporzione a questo», nel pannello, li riporta alla stessa scala"));
    }
    const it = {
      uid: nuovoUid(),
      libId: scheda.id,
      impronta: scheda.impronta,
      nome: scheda.nome,
      formato: scheda.formato,
      licenza: Object.assign({}, scheda.licenza || {}),
      dimensioni,
      pos: opz.pos || [r2(W / 2), r2(-H * 0.78), 0],
      rot: opz.rot || [0, 0, 0],
      scala: opz.scala || primaScala(scheda, lato)
    };
    S.modelli.push(it);
    await costruisciOggetto(it);
    scegli(it.uid);
    fotografa();
    avvisiLicenza(it.licenza, it.nome).forEach((a) => avviso(a.testo));
    return it;
  }

  function togli(uid) {
    const i = S.modelli.findIndex((m) => m.uid === uid);
    if (i < 0) return false;
    S.modelli.splice(i, 1);
    const g = G && G.oggetti.get(uid);
    if (g) { G.radice.remove(g); G.oggetti.delete(uid); }
    if (V.scelto === uid) scegli(null);
    fotografa();
    aggiornaCamera();
    aggiornaLuce();
    sporca();
    aggiornaPannello();
    return true;
  }

  function duplica(uid) {
    const it = voce(uid);
    if (!it) return null;
    const { W } = foglio();
    const c = JSON.parse(JSON.stringify(it));
    c.uid = nuovoUid();
    c.pos = kitDi(it) ? accanto(it, kitDi(it)) : [r2(c.pos[0] + W * 0.08), c.pos[1], c.pos[2]];
    S.modelli.push(c);
    costruisciOggetto(c).then(() => { scegli(c.uid); fotografa(); });
    return c;
  }

  function scegli(uid) {
    V.scelto = uid && voce(uid) ? uid : null;
    if (G) {
      const g = V.scelto ? G.oggetti.get(V.scelto) : null;
      if (g) {
        // Niente gizmo, in nessun modo: le frecce di Sposta passavano in mezzo
        // al modello e rubavano il trascinamento; le maniglie di Scala stanno
        // alla base (mezze nascoste) e l'asse blu punta verso chi guarda; degli
        // anelli di Ruota, col foglio guardato di fronte, due si vedono di
        // taglio (una riga) e il terzo si prende di rado e non gira lungo
        // l'anello (misurato, trappola 344; Mirko, 17/11: «ingestibili con il
        // mouse»). Si prende il modello stesso: Sposta = trascina, Scala = in su
        // / in giù, Ruota = ↔ Giro, ↕ Inclina, Shift ↔ Pende.
        G.tc.detach();
        G.scatola.setFromObject(g);
        G.scatola.visible = true;
      } else {
        G.tc.detach();
        G.scatola.visible = false;
      }
    }
    sporca();
    aggiornaPannello();
  }

  // Cambia posizione / rotazione / grandezza di un modello (coi numeri).
  function imposta(uid, cosa, muto) {
    const it = voce(uid);
    if (!it) return false;
    if (cosa.pos) it.pos = cosa.pos.map((v, i) => r2(num(v, it.pos[i])));
    if (cosa.rot) it.rot = cosa.rot.map((v, i) => r2(num(v, it.rot[i])));
    if (cosa.scala != null) it.scala = Math.max(1e-6, num(cosa.scala, it.scala));
    if (cosa.altezzaMm != null && it.dimensioni) it.scala = Math.max(1e-6, num(cosa.altezzaMm, 1) / Math.max(1e-9, it.dimensioni[1]));
    applicaAOggetto(it);
    if (G && V.scelto === uid) G.scatola.setFromObject(G.oggetti.get(uid));
    aggiornaCamera();
    aggiornaLuce();
    sporca();
    if (!muto) { fotografa(); aggiornaPannello(); }
    return true;
  }

  // Come imposta, ma dall'interfaccia (numeri e frecce): con «Tutta la scena» si muovono tutti
  function impostaTutti(uid, cosa, muto) {
    const it = voce(uid);
    if (!it || !V.insieme) return imposta(uid, cosa, muto);
    const inizio = S.modelli.map(posa);
    const r = imposta(uid, cosa, true);
    trascinaTutti(it, inizio);
    aggiornaCamera(); aggiornaLuce(); sporca();
    if (!muto) { fotografa(); aggiornaPannello(); }
    return r;
  }

  function impostaGruppo(chiave, valori, muto) {
    Object.assign(S[chiave], valori || {});
    aggiornaCamera();
    aggiornaLuce();
    sporca();
    if (!muto) { fotografa(); aggiornaPannello(); }
  }

  // ── annulla dentro la Scena ──────────────────────────────────────────
  function istantanea() {
    return JSON.stringify({ modelli: S.modelli, occhio: S.occhio, luce: S.luce, stile: S.stile, tessereOpacita: S.tessereOpacita });
  }
  let _ultima = null;
  function fotografa() {
    const s = istantanea();
    if (s === _ultima) return;
    if (_ultima != null) {
      V.annulla.push(_ultima);
      if (V.annulla.length > 80) V.annulla.shift();
      V.ripristina = [];
    }
    _ultima = s;
  }
  function ripristinaDa(s) {
    const d = JSON.parse(s);
    S.modelli = d.modelli;
    S.occhio = d.occhio;
    S.luce = d.luce;
    S.stile = d.stile;
    S.tessereOpacita = d.tessereOpacita;
    _ultima = s;
    applicaOpacita();
    sincronizza().then(() => aggiornaPannello());
    aggiornaPannello();
  }
  function annulla() {
    if (!V.annulla.length) return false;
    V.ripristina.push(_ultima);
    ripristinaDa(V.annulla.pop());
    return true;
  }
  function ripristina() {
    if (!V.ripristina.length) return false;
    V.annulla.push(_ultima);
    ripristinaDa(V.ripristina.pop());
    return true;
  }

  // =====================================================================
  //  IL DISEGNO (vista e foto)
  // =====================================================================
  function sporca() {
    V.sporco = true;
  }

  function preparaBersagli(w, h) {
    if (G.rtC.width !== w || G.rtC.height !== h) {
      G.rtC.setSize(w, h);
      G.rtN.setSize(w, h);
    }
    G.composito.uniforms.risoluzione.value.set(w, h);
  }

  // Disegna la scena nel buffer del renderer (w × h px). conSopra = gizmo e
  // scatola (solo nella vista).
  function disegna(w, h, conSopra) {
    applicaFilari();
    const { T, renderer, scene, cam } = G;
    const st = S.stile;
    const modo = st.modo || "ombre";
    const usaLinee = modo === "contorni" || modo === "entrambi";
    const usaColore = modo === "ombre" || modo === "entrambi";
    preparaBersagli(w, h);
    const u = G.composito.uniforms;
    u.usaColore.value = usaColore;
    u.usaLinee.value = usaLinee;
    u.coloreLinee.value.setStyle(st.coloreLinee || "#1a1a1a");
    u.spessore.value = Math.max(1, (num(st.spessoreMm, 0.35) * w) / foglio().W);
    const sens = Math.max(0, Math.min(100, num(st.sensibilita, 50))) / 100;
    u.sogliaN.value = 0.55 - 0.45 * sens; // 0,55 … 0,10
    u.sogliaP.value = 0.06 * Math.pow(0.12, sens); // 0,06 … 0,007
    u.vicino.value = cam.near;
    u.lontano.value = cam.far;
    u.orto.value = !!cam.isOrthographicCamera;

    const clear = renderer.getClearColor(new T.Color());
    const clearA = renderer.getClearAlpha();
    if (usaColore) {
      renderer.setRenderTarget(G.rtC);
      renderer.render(scene, cam);
    }
    if (usaLinee) {
      const bg = scene.background;
      const terraVis = G.terra.visible;
      scene.background = null;
      scene.overrideMaterial = G.matNormali;
      G.terra.visible = false;
      renderer.setClearColor(0x000000, 0);
      renderer.setRenderTarget(G.rtN);
      renderer.clear();
      renderer.render(scene, cam);
      scene.overrideMaterial = null;
      scene.background = bg;
      G.terra.visible = terraVis;
      renderer.setClearColor(clear, clearA);
    }
    renderer.setRenderTarget(null);
    renderer.render(G.scenaQuad, G.camQuad);
    if (conSopra && (G.scatola.visible || G.tc.object)) {
      const ac = renderer.autoClear;
      renderer.autoClear = false;
      renderer.clearDepth();
      renderer.render(G.sopra, cam);
      renderer.autoClear = ac;
    }
  }

  function dimensioniVista() {
    const cssW = typeof canvas !== "undefined" && canvas ? canvas.getWidth() : 800;
    const cssH = typeof canvas !== "undefined" && canvas ? canvas.getHeight() : 1100;
    const scala = typeof view !== "undefined" && view && view.scale ? view.scale : 1;
    let pr = (window.devicePixelRatio || 1) * scala;
    pr = Math.min(pr, LATO_VISTA_MAX / Math.max(cssW, cssH));
    pr = Math.max(0.25, pr);
    return { cssW, cssH, w: Math.round(cssW * pr), h: Math.round(cssH * pr) };
  }

  function ciclo() {
    V.raf = 0;
    if (!V.attiva || !G) return;
    const d = dimensioniVista();
    const el = G.renderer.domElement;
    if (d.w !== G.vistaW || d.h !== G.vistaH) {
      G.renderer.setSize(d.w, d.h, false);
      G.vistaW = d.w;
      G.vistaH = d.h;
      el.style.width = d.cssW + "px";
      el.style.height = d.cssH + "px";
      if (V.velo) { V.velo.style.width = d.cssW + "px"; V.velo.style.height = d.cssH + "px"; }
      V.sporco = true;
    }
    if (V.sporco) {
      V.sporco = false;
      try {
        aggiornaCamera();
        if (V.scelto && G.oggetti.get(V.scelto)) G.scatola.setFromObject(G.oggetti.get(V.scelto));
        disegna(d.w, d.h, true);
      } catch (e) {
        console.error("[scena] disegno", e);
      }
    }
    // l'ispettore resta sulla Scena anche se qualcuno lo riporta altrove
    try {
      const sez = document.querySelector('#historyPanel .inspector-section[data-section="scena"]');
      if (sez && !sez.classList.contains("active") && typeof window.setInspectorSection === "function") {
        window.setInspectorSection("scena", tr("scena.inspector.subtitle", null, "Scena 3D"));
      }
    } catch (_) {}
    V.raf = requestAnimationFrame(ciclo);
  }

  // ── la foto per lo sfondo ────────────────────────────────────────────
  // Ritorna { dataURL, w, h, dpi } (PNG sRGB, proporzioni del foglio).
  async function fotografaSfondo(dpi) {
    await caricaThree();
    await attendiCaricamenti();
    const { W, H } = foglio();
    const gl = G.renderer.getContext();
    const max = Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), gl.getParameter(gl.MAX_TEXTURE_SIZE), 16384);
    let d = num(dpi, DPI_FISSA);
    let w = Math.round((W / 25.4) * d), h = Math.round((H / 25.4) * d);
    if (Math.max(w, h) > max) {
      const k = max / Math.max(w, h);
      w = Math.floor(w * k); h = Math.floor(h * k); d = d * k;
    }
    aggiornaCamera();
    aggiornaLuce();
    const ombra = G.sole.shadow.mapSize.x;
    G.sole.shadow.mapSize.set(4096, 4096);
    if (G.sole.shadow.map) { G.sole.shadow.map.dispose(); G.sole.shadow.map = null; }
    const prima = { w: G.vistaW, h: G.vistaH };
    G.renderer.setSize(w, h, false);
    disegna(w, h, false);
    const dataURL = G.renderer.domElement.toDataURL("image/png");
    G.sole.shadow.mapSize.set(ombra, ombra);
    if (G.sole.shadow.map) { G.sole.shadow.map.dispose(); G.sole.shadow.map = null; }
    G.renderer.setSize(Math.max(1, prima.w), Math.max(1, prima.h), false);
    G.vistaW = prima.w; G.vistaH = prima.h;
    sporca();
    return { dataURL, w, h, dpi: Math.round(d) };
  }
  function attendiCaricamenti() {
    return new Promise((res) => {
      const t0 = Date.now();
      (function guarda() {
        if (V.caricando <= 0 || Date.now() - t0 > 30000) res();
        else setTimeout(guarda, 50);
      })();
    });
  }

  // «📌 Fissa sfondo»: la foto diventa lo sfondo di Mosaica, poi si esce.
  async function fissaSfondo(opz) {
    opz = opz || {};
    if (!S.modelli.length) {
      avviso(tr("scena.toast.empty", null, "La scena è vuota: importa un modello prima"));
      return null;
    }
    if (typeof setCanvasBackgroundFromDataURL !== "function") return null;
    // Un modello che manca non si può fotografare: sparirebbe dal disegno senza dirlo
    const via = mancanti();
    if (via.length && !opz.sicuro && !window.confirm(tr("scena.fix.missing", { nomi: via.map((m) => "«" + m.nome + "»").join(", ") }, "Manca nella Libreria: {nomi}. Nello sfondo non ci sarà. Fisso lo stesso?"))) return null;
    avviso(tr("scena.toast.fixing", null, "📌 Fisso lo sfondo…"));
    const f = await fotografaSfondo(opz.dpi);
    const nome = tr("scena.bg.filename", null, "Scena 3D") + ".png";
    S.fissata = {
      quando: new Date().toISOString(),
      dpi: f.dpi,
      w: f.w,
      h: f.h,
      crediti: S.modelli.filter((m) => !m.manca).map((m) => ({ nome: m.nome, libId: m.libId, licenza: Object.assign({}, m.licenza || {}) })),
      // Fetta 3: la POSA di quando si è fissato (gli aiuti prospettici usano
      // questa, non la scena di adesso, che si può ritoccare senza rifissare)
      scena: posaAdesso()
    };
    A = null;
    if (V.attiva) esci({ silenziosa: true });
    await setCanvasBackgroundFromDataURL(f.dataURL, nome, { fit: "contain", rotation: 0 });
    const avv = [];
    S.modelli.forEach((m) => avvisiLicenza(m.licenza, m.nome).forEach((a) => avv.push(a.testo)));
    avviso(tr("scena.toast.fixed", { dpi: f.dpi }, "📌 Sfondo fissato ({dpi} dpi). Per ritoccarlo torna in Scena 🧊"));
    avv.forEach((t, i) => setTimeout(() => avviso(t), 1600 * (i + 1)));
    return Object.assign({ fissata: S.fissata }, f);
  }

  // =====================================================================
  //  LE LICENZE E I CREDITI
  // =====================================================================
  const TIPI = ["CC0", "CC-BY", "CC-BY-SA", "CC-BY-NC", "CC-BY-NC-SA", "CC-BY-ND", "CC-BY-NC-ND", "mio", "altro"];
  function nomeLicenza(l) {
    if (!l || !l.tipo) return tr("scena.lic.unknown", null, "licenza sconosciuta");
    if (l.tipo === "mio") return tr("scena.lic.mine", null, "mio o comprato");
    if (l.tipo === "altro") return tr("scena.lic.other", null, "altra licenza");
    if (l.tipo === "CC0") return "CC0" + (l.versione ? " " + l.versione : "");
    return l.tipo.replace(/^CC-/, "CC ").replace(/-/g, "-") + (l.versione ? " " + l.versione : "");
  }
  function avvisiLicenza(l, nome) {
    const out = [];
    const t = (l && l.tipo) || "";
    if (!t) out.push({ livello: "chiedi", testo: tr("scena.lic.warn.unknown", { nome }, "❓ «{nome}»: non so che licenza ha. Scrivila dalla 📚 Libreria") });
    if (/-NC/.test(t)) out.push({ livello: "nc", testo: tr("scena.lic.warn.nc", { nome }, "⚠️ «{nome}» è NC (non commerciale): non usarlo per mosaici venduti") });
    if (/-ND/.test(t)) out.push({ livello: "nd", testo: tr("scena.lic.warn.nd", { nome }, "⚠️ «{nome}» è ND (niente opere derivate): un mosaico tratto dal modello lo è") });
    if (/-SA/.test(t)) out.push({ livello: "sa", testo: tr("scena.lic.warn.sa", { nome }, "ℹ️ «{nome}» è SA: il mosaico va condiviso con la stessa licenza") });
    return out;
  }
  // Le righe dei crediti (CC chiede: titolo, autore, licenza col link, fonte,
  // e che si dica se l'opera è stata modificata).
  function righeCrediti(elenco) {
    const it = lingua() !== "en";
    const righe = [];
    let modificati = false;
    for (const c of elenco) {
      const l = c.licenza || {};
      if (l.tipo === "mio") continue;
      const titolo = l.titolo || c.nome;
      const aut = l.autore ? (it ? " di " : " by ") + l.autore + (l.autoreUrl ? " (" + l.autoreUrl + ")" : "") : "";
      const lic = l.tipo ? (it ? ", licenza " : ", licensed under ") + nomeLicenza(l) + (l.licenzaUrl ? " (" + l.licenzaUrl + ")" : "") : "";
      const fonte = l.fonte ? (it ? ", da " : ", from ") + l.fonte : "";
      const nota = l.tipo === "CC0" ? (it ? " — attribuzione non obbligatoria" : " — attribution not required")
        : !l.tipo ? (it ? " — licenza sconosciuta: da completare dalla Libreria" : " — licence unknown: complete it from the Library") : "";
      righe.push("«" + titolo + "»" + aut + lic + fonte + nota);
      if (/^CC-BY/.test(l.tipo || "")) modificati = true;
    }
    if (modificati) righe.push(it ? "Modifiche: modelli messi in posa, illuminati e trasformati nel disegno di un mosaico." : "Changes: models posed, lit and turned into a mosaic design.");
    return righe;
  }
  function testoCrediti() {
    const el = S.fissata && S.fissata.crediti ? S.fissata.crediti : S.modelli.map((m) => ({ nome: m.nome, licenza: m.licenza }));
    const righe = righeCrediti(el);
    if (!righe.length) return "";
    return (lingua() !== "en" ? "Modelli 3D:\n" : "3D models:\n") + righe.join("\n");
  }

  // Il testo per il file accanto alle esportazioni (B6): solo se lo sfondo
  // fissato ha almeno un modello che chiede l'attribuzione, o di cui non si sa.
  function creditiPerFile() {
    const el = (S.fissata && S.fissata.crediti) || [];
    return el.some((c) => { const t = (c.licenza || {}).tipo; return t !== "mio" && t !== "CC0"; }) ? testoCrediti() : "";
  }

  // =====================================================================
  //  IL FILE DEL PROGETTO
  // =====================================================================
  function perFile() {
    if (!S.modelli.length && !S.fissata) return null;
    return {
      versione: VERSIONE,
      modelli: S.modelli.map((m) => ({
        uid: m.uid, libId: m.libId, impronta: m.impronta, nome: m.nome, formato: m.formato,
        licenza: m.licenza || {}, dimensioni: m.dimensioni, pos: m.pos, rot: m.rot, scala: m.scala
      })),
      occhio: S.occhio,
      luce: S.luce,
      stile: S.stile,
      tessereOpacita: S.tessereOpacita,
      fissata: S.fissata
    };
  }
  async function daFile(d) {
    if (V.attiva) esci({ silenziosa: true });
    const base = statoVuoto();
    if (d && typeof d === "object") {
      base.modelli = Array.isArray(d.modelli) ? d.modelli.filter((m) => m && m.uid && Array.isArray(m.pos)) : [];
      Object.assign(base.occhio, d.occhio || {});
      Object.assign(base.luce, d.luce || {});
      Object.assign(base.stile, d.stile || {});
      if (d.tessereOpacita != null) base.tessereOpacita = num(d.tessereOpacita, 1);
      base.fissata = d.fissata || null;
    }
    S = base;
    A = null; // gli aiuti prospettici si rifanno (Fetta 3)
    _libreria = null; // la libreria si rilegge: il progetto può venire da un altro PC
    V.scelto = null;
    V.annulla = [];
    V.ripristina = [];
    _ultima = null;
    if (G) {
      for (const [, g] of G.oggetti) G.radice.remove(g);
      G.oggetti.clear();
      G.tc.detach();
      G.scatola.visible = false;
    }
    _ultima = istantanea();
    aggiornaPannello();
  }

  // canvas.toJSON rivestita (sull'istanza): nei salvataggi (salvataggio e
  // autosalvataggio chiedono «__isBackground») mette la scena; e in Scena il
  // fondo di Fabric è trasparente solo a schermo: nel file resta quello vero.
  function rivestiToJSON() {
    if (typeof canvas === "undefined" || !canvas || canvas.__scenaToJSON) return;
    const orig = canvas.toJSON;
    const vestita = function (props) {
      const out = orig.apply(this, arguments);
      try {
        if (out && V.attiva && V.salvato) {
          const bgv = V.salvato.backgroundColor;
          if (bgv) out.background = bgv;
          else delete out.background;
        }
        if (out && Array.isArray(props) && props.indexOf("__isBackground") >= 0) {
          const f = perFile();
          if (f) out[CHIAVE_FILE] = f;
          else delete out[CHIAVE_FILE];
        }
      } catch (e) {
        console.warn("[scena] toJSON", e);
      }
      return out;
    };
    vestita.__orig = orig;
    canvas.toJSON = vestita;
    canvas.__scenaToJSON = true;
  }

  function rivestiApertura() {
    if (typeof applyProjectData !== "function" || applyProjectData.__scena) return;
    const orig = applyProjectData;
    const vestita = function (data) {
      const sc = data && data.canvas && typeof data.canvas === "object" ? data.canvas[CHIAVE_FILE] : null;
      if (V.attiva) esci({ silenziosa: true });
      const r = orig.apply(this, arguments);
      Promise.resolve(r).then(() => {
        try { if (typeof canvas !== "undefined" && canvas) delete canvas[CHIAVE_FILE]; } catch (_) {}
        return daFile(sc || null);
      });
      return r;
    };
    for (const k of Object.keys(orig)) if (/^__\w+Wrapped$/.test(k)) vestita[k] = orig[k]; // trappola 320
    vestita.__scena = true;
    window.applyProjectData = vestita;
  }

  // =====================================================================
  //  ENTRARE E USCIRE
  // =====================================================================
  function applicaOpacita() {
    if (!V.attiva || typeof canvas === "undefined" || !canvas) return;
    const o = Math.max(0, Math.min(1, num(S.tessereOpacita, 1)));
    if (canvas.lowerCanvasEl) canvas.lowerCanvasEl.style.opacity = o >= 0.999 ? "" : String(o);
  }

  async function entra() {
    if (V.attiva) return true;
    if (typeof canvas === "undefined" || !canvas || !canvas.wrapperEl) return false;
    try {
      const sel = document.getElementById("selectToolBtn");
      if (sel && !sel.classList.contains("active")) sel.click();
    } catch (_) {}
    try {
      if (canvas.getActiveObject()) canvas.discardActiveObject();
      if (typeof hideRadial === "function") hideRadial();
    } catch (_) {}
    try {
      await caricaThree();
    } catch (e) {
      console.error("[scena] three.js", e);
      avviso(tr("scena.toast.noWebgl", null, "⚠️ La Scena 3D non parte su questo computer (WebGL)"));
      return false;
    }
    V.attiva = true;
    // Fabric: fondo trasparente, sfondo e carta nascosti
    const bg = typeof backgroundImageObject !== "undefined" ? backgroundImageObject : null;
    const carta = typeof paperTextureObject !== "undefined" ? paperTextureObject : null;
    V.salvato = {
      backgroundColor: canvas.backgroundColor,
      bg, bgVis: bg ? bg.visible : null,
      carta, cartaVis: carta ? carta.visible : null
    };
    canvas.backgroundColor = "rgba(0,0,0,0)";
    if (bg) bg.visible = false;
    if (carta) carta.visible = false;
    canvas.requestRenderAll();
    // la tela 3D sotto Fabric, il velo sopra
    const w = canvas.wrapperEl;
    const el = G.renderer.domElement;
    w.insertBefore(el, w.firstChild);
    G.vistaW = 0; G.vistaH = 0;
    if (!V.velo) creaVelo();
    w.appendChild(V.velo);
    G.tc.disconnect();
    G.tc.connect(V.velo);
    V.velo.removeEventListener("pointerdown", giu);
    V.velo.addEventListener("pointerdown", giu);
    applicaOpacita();
    const btn = document.getElementById("scenaBtn");
    if (btn) { btn.classList.add("active"); btn.setAttribute("aria-pressed", "true"); }
    document.body.classList.add("scena-attiva");
    _ultima = istantanea();
    costruisciPannello();
    await libreria(true);
    await sincronizza();
    aggiornaPannello();
    if (typeof window.setInspectorSection === "function") window.setInspectorSection("scena", tr("scena.inspector.subtitle", null, "Scena 3D"));
    sporca();
    if (!V.raf) V.raf = requestAnimationFrame(ciclo);
    if (!S.modelli.length) avviso(tr("scena.toast.enter", null, "🧊 Scena 3D: importa un modello e mettilo in posa sul foglio"));
    else if (mancanti().length) {
      const via = mancanti();
      scegli(via[0].uid);
      avviso(tr("scena.toast.missing", { nomi: via.map((m) => "«" + m.nome + "»").join(", ") }, "⚠️ Manca nella Libreria: {nomi}. Premi 🔎 Ritrova"));
    }
    return true;
  }

  function esci(opz) {
    opz = opz || {};
    if (!V.attiva) return false;
    V.attiva = false;
    if (V.raf) { cancelAnimationFrame(V.raf); V.raf = 0; }
    finisciTrascina();
    const sv = V.salvato || {};
    if (typeof canvas !== "undefined" && canvas) {
      canvas.backgroundColor = sv.backgroundColor != null ? sv.backgroundColor : "#fff";
      // lo sfondo può essere cambiato nel frattempo (Fissa sfondo): si rimette
      // visibile quello di adesso
      const bg = typeof backgroundImageObject !== "undefined" ? backgroundImageObject : null;
      if (bg) bg.visible = true;
      if (sv.bg && sv.bg !== bg) sv.bg.visible = true;
      const carta = typeof paperTextureObject !== "undefined" ? paperTextureObject : null;
      if (carta) carta.visible = sv.cartaVis == null ? true : sv.cartaVis;
      if (canvas.lowerCanvasEl) canvas.lowerCanvasEl.style.opacity = "";
      canvas.requestRenderAll();
    }
    V.salvato = null;
    if (G) {
      const el = G.renderer.domElement;
      if (el.parentNode) el.parentNode.removeChild(el);
      G.tc.disconnect();
    }
    if (V.velo && V.velo.parentNode) V.velo.parentNode.removeChild(V.velo);
    const btn = document.getElementById("scenaBtn");
    if (btn) { btn.classList.remove("active"); btn.setAttribute("aria-pressed", "false"); }
    document.body.classList.remove("scena-attiva");
    try {
      if (typeof window.refreshInspectorContext === "function") window.refreshInspectorContext();
    } catch (_) {}
    if (!opz.silenziosa && S.modelli.length && !S.fissata) avviso(tr("scena.toast.exitNotFixed", null, "La scena non è ancora fissata: lo sfondo resta quello di prima"));
    return true;
  }

  // =====================================================================
  //  IL MOUSE (il velo)
  // =====================================================================
  function creaVelo() {
    const v = document.createElement("div");
    v.id = "scenaVelo";
    v.style.cssText = "position:absolute;left:0;top:0;z-index:997;touch-action:none;cursor:default;";
    // ⚠ il «pointerdown» si aggancia in entra(), DOPO il gizmo: così, se il
    // clic cade su una freccia del gizmo, il gizmo lo prende per primo
    // (tc.dragging) e il modello dietro non si trascina.
    v.addEventListener("pointermove", muovi);
    // ⚠ il pan di Mosaica (renderer.js) parte da un «mousedown» sinistro su
    // tutto ciò che non è una tela: il velo è un div, quindi senza questo
    // trascinando il modello si trascinava anche il foglio (trappola 337).
    // Alt + trascina resta il pan, come nel resto di Mosaica.
    v.addEventListener("mousedown", (e) => { if (e.button === 0 && !e.altKey) e.stopPropagation(); });
    v.addEventListener("pointerup", su);
    v.addEventListener("pointercancel", su);
    v.addEventListener("dblclick", (e) => { e.stopPropagation(); });
    v.addEventListener("contextmenu", (e) => { e.preventDefault(); e.stopPropagation(); });
    V.velo = v;
  }
  function ndc(e) {
    const r = V.velo.getBoundingClientRect();
    return new G.T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -(((e.clientY - r.top) / r.height) * 2 - 1));
  }
  function colpisci(e) {
    G.raggio.setFromCamera(ndc(e), G.cam);
    G.raggio.layers.set(0);
    const hits = G.raggio.intersectObject(G.radice, true);
    for (const h of hits) {
      let o = h.object;
      while (o && !(o.userData && o.userData.uid)) o = o.parent;
      if (o) return { uid: o.userData.uid, punto: h.point };
    }
    return null;
  }
  function giu(e) {
    if (e.button !== 0 || e.altKey) return; // Alt + trascina e il centrale restano al pan, la rotella allo zoom
    e.stopPropagation();
    if (G.tc.dragging || G.tc.axis) return; // il gizmo ha preso il clic
    const h = colpisci(e);
    if (!h) { scegli(null); return; }
    if (h.uid !== V.scelto) scegli(h.uid);
    const it = voce(h.uid);
    const inizio = V.insieme ? S.modelli.map(posa) : null;
    if (V.gizmo === "ruota") {
      // tutta la scena si gira solo su se stessa: inclinata non poggerebbe più a terra
      V.trascina = { uid: h.uid, ruota: true, inizio, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, asse: V.insieme ? 1 : e.shiftKey ? 2 : -1, mosso: false };
      try { V.velo.setPointerCapture(e.pointerId); } catch (_) {}
      return;
    }
    if (V.gizmo === "scala") {
      // Scala: in su = più grande, in giù = più piccolo (il doppio ogni
      // SCALA_PX px, con Shift cinque volte più piano); la base resta a terra
      // (il modello ha il perno al centro della base)
      V.trascina = { uid: h.uid, scala: true, inizio, y: e.clientY, mosso: false };
      try { V.velo.setPointerCapture(e.pointerId); } catch (_) {}
      return;
    }
    const piano = new G.T.Plane(new G.T.Vector3(0, 0, 1), -h.punto.z);
    V.trascina = { uid: h.uid, inizio, piano, da: h.punto.clone(), pos: it.pos.slice(), profondita: !!e.shiftKey, y: e.clientY, mosso: false };
    try { V.velo.setPointerCapture(e.pointerId); } catch (_) {}
  }
  function muovi(e) {
    if (!V.trascina) {
      if (!G || !G.tc) return;
      if (!G.tc.dragging) {
        const h = colpisci(e);
        V.velo.style.cursor = h ? (V.gizmo === "scala" ? "ns-resize" : V.gizmo === "ruota" ? "grab" : "move") : "default";
      }
      return;
    }
    e.stopPropagation();
    const it = voce(V.trascina.uid);
    if (!it) return;
    if (V.trascina.ruota) {
      // un asse alla volta, deciso dal primo movimento (in diagonale si
      // girerebbe in due versi insieme e la posa scapperebbe di mano)
      const T0 = V.trascina;
      if (T0.asse < 0) {
        const tx = e.clientX - T0.x0, ty = e.clientY - T0.y0;
        if (Math.hypot(tx, ty) < SOGLIA_PX) return;
        T0.asse = Math.abs(tx) >= Math.abs(ty) ? 1 : 0;
      }
      const dx = e.clientX - T0.x, dy = e.clientY - T0.y;
      T0.x = e.clientX;
      T0.y = e.clientY;
      const r = it.rot.slice();
      // i segni: la faccia davanti va dove va il mouse (Giro, Inclina), la
      // punta va dove va il mouse (Pende)
      if (T0.asse === 1) r[1] += dx * GRADI_PX;
      else if (T0.asse === 0) r[0] += dy * GRADI_PX;
      else r[2] -= dx * GRADI_PX;
      it.rot = r.map((v) => r2(((((v + 180) % 360) + 360) % 360) - 180));
    } else if (V.trascina.scala) {
      // a passi (dall'ultimo movimento), così premere o lasciare Shift a metà
      // non fa saltare il modello
      const px = SCALA_PX * (e.shiftKey ? 5 : 1);
      it.scala = Math.max(1e-6, it.scala * Math.pow(2, -(e.clientY - V.trascina.y) / px));
      V.trascina.y = e.clientY;
    } else if (V.trascina.profondita) {
      const r = V.velo.getBoundingClientRect();
      const mmPerPx = foglio().W / r.width;
      it.pos = [V.trascina.pos[0], V.trascina.pos[1], r2(V.trascina.pos[2] - (e.clientY - V.trascina.y) * mmPerPx * 2)];
      if (!e.ctrlKey) it.pos = calamita(it, it.pos, [2]);
    } else {
      G.raggio.setFromCamera(ndc(e), G.cam);
      const p = new G.T.Vector3();
      if (!G.raggio.ray.intersectPlane(V.trascina.piano, p)) return;
      it.pos = [r2(V.trascina.pos[0] + p.x - V.trascina.da.x), r2(V.trascina.pos[1] + p.y - V.trascina.da.y), V.trascina.pos[2]];
      if (!e.ctrlKey) it.pos = calamita(it, it.pos, [0, 1]); // Ctrl = senza calamita
    }
    V.trascina.mosso = true;
    V.trascina.ux = e.clientX;
    V.trascina.uy = e.clientY;
    applicaAOggetto(it);
    if (V.trascina.inizio) trascinaTutti(it, V.trascina.inizio);
    aggiornaLuce();
    sporca();
    aggiornaNumeri();
  }
  function su(e) {
    if (!V.trascina) return;
    if (e) {
      e.stopPropagation();
      // il modello va DOVE si lascia il mouse: con un disegno lento Chromium
      // raggruppa i movimenti e il rilascio può arrivare prima dell'ultimo
      // (trappola 335)
      if (e.clientX != null && (e.clientX !== V.trascina.ux || e.clientY !== V.trascina.uy)) muovi(e);
    }
    finisciTrascina();
  }
  function finisciTrascina() {
    if (!V.trascina) return;
    const fatto = V.trascina.mosso;
    V.trascina = null;
    if (fatto) { fotografa(); aggiornaPannello(); }
  }

  // =====================================================================
  //  I TASTI (in cattura, al caricamento: prima di tutti, trappola 321)
  // =====================================================================
  function tasti(e) {
    if (!V.attiva) return;
    const t = e.target;
    const inCampo = t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
    if (document.querySelector(".scena-modale[data-aperta='1']")) {
      if (e.key === "Escape") { chiudiModali(); e.preventDefault(); e.stopImmediatePropagation(); }
      return;
    }
    const ctrl = e.ctrlKey || e.metaKey;
    const k = (e.key || "").toLowerCase();
    // passano: salva, apri, zoom, schermo intero, console, lo spazio (pan)
    if (ctrl && ["s", "o", "+", "=", "-", "0"].includes(k)) return;
    if (["f11", "f12", " "].includes(k) || (ctrl && e.shiftKey && k === "i")) return;
    if (inCampo) {
      if (e.key === "Escape") { t.blur(); e.preventDefault(); e.stopImmediatePropagation(); }
      return;
    }
    let preso = true;
    if (e.key === "Escape" || e.key === "Enter") esci();
    else if (ctrl && k === "z") { if (e.shiftKey) ripristina(); else annulla(); }
    else if (ctrl && k === "y") ripristina();
    else if ((e.key === "Delete" || e.key === "Backspace") && V.scelto) togli(V.scelto);
    else if (ctrl && k === "d" && V.scelto) duplica(V.scelto);
    else if (k === "g") modoGizmo("sposta");
    else if (k === "r") modoGizmo("ruota");
    else if (k === "s") modoGizmo("scala");
    else if (e.key.startsWith("Arrow") && V.scelto) {
      const it = voce(V.scelto);
      const passo = e.shiftKey ? 10 : ctrl ? 0.1 : 1;
      const p = it.pos.slice();
      if (e.altKey) { if (e.key === "ArrowUp") p[2] -= passo; else if (e.key === "ArrowDown") p[2] += passo; }
      else if (e.key === "ArrowLeft") p[0] -= passo;
      else if (e.key === "ArrowRight") p[0] += passo;
      else if (e.key === "ArrowUp") p[1] += passo;
      else if (e.key === "ArrowDown") p[1] -= passo;
      impostaTutti(V.scelto, { pos: p }, true);
      clearTimeout(tasti._t);
      tasti._t = setTimeout(() => { fotografa(); aggiornaPannello(); }, 350);
    }
    // tutto il resto si ferma qui (gli strumenti di Mosaica sotto non
    // devono partire mentre si lavora sui modelli)
    if (preso) { e.preventDefault(); e.stopImmediatePropagation(); }
  }
  function modoGizmo(m) {
    V.gizmo = m === "ruota" || m === "scala" ? m : "sposta";
    scegli(V.scelto); // attacca o stacca il gizmo
  }

  // =====================================================================
  //  L'INTERFACCIA
  // =====================================================================
  function sezione() {
    let s = document.querySelector('#historyPanel .inspector-section[data-section="scena"]');
    if (!s) {
      const body = document.querySelector("#historyPanel .inspector-body");
      if (!body) return null;
      s = document.createElement("div");
      s.className = "inspector-section";
      s.dataset.section = "scena";
      s.id = "inspectorScenaSection";
      body.appendChild(s);
    }
    return s;
  }

  function riga(lbl, html, cls) {
    return `<div class="inspector-row${cls ? " " + cls : ""}"><span class="lbl">${lbl}</span>${html}</div>`;
  }
  function campo(id, passo, unita, titolo) {
    return `<input type="number" id="${id}" class="inspector-dim-input" step="${passo}" title="${esc(titolo || "")}" /><span class="val">${unita}</span>`;
  }
  function cursore(id, min, max, passo, titolo) {
    return `<input type="range" id="${id}" min="${min}" max="${max}" step="${passo}" title="${esc(titolo || "")}" /><span class="val" id="${id}Val"></span>`;
  }

  function costruisciPannello() {
    const s = sezione();
    if (!s || s.dataset.fatto === VERSIONE) return;
    s.dataset.fatto = VERSIONE;
    s.innerHTML = `
      <p class="inspector-section-title">🧊 ${esc(tr("scena.inspector.title", null, "Scena 3D"))}</p>
      <div class="sc-due">
        <button class="inspector-btn" id="scImporta" title="${esc(tr("scena.import.tooltip", null, "Importa modelli 3D: glTF/GLB, OBJ, STL, FBX o lo ZIP scaricato da Sketchfab / Poly Haven. Entrano nella libreria di Mosaica."))}">📥 ${esc(tr("scena.import", null, "Importa modello"))}</button>
        <button class="inspector-btn tg-secondary" id="scLibreria" title="${esc(tr("scena.library.tooltip", null, "I modelli che arrivano con Mosaica (colonne, archi, vasi, solidi…) e quelli importati da te"))}">📚 ${esc(tr("scena.library", null, "Libreria"))}</button>
      </div>
      <div id="scElenco" class="sc-elenco"></div>
      <div id="scScelto">
        <div class="inspector-divider"></div>
        <p class="inspector-section-title" id="scNomeScelto"></p>
        <div class="sc-lic" id="scLicScelto"></div>
        <div id="scManca" style="margin-bottom:8px">
          <div class="sc-nota">${esc(tr("scena.find.hint", null, "Il modello non è in questa Libreria: al suo posto c'è una scatola tratteggiata. Scegli il file da cui veniva, o un altro dalla 📚 Libreria."))}</div>
          <button class="inspector-btn" id="scRitrova" title="${esc(tr("scena.find.tooltip", null, "Scegli il file del modello: torna con la posa e la grandezza di prima"))}">🔎 ${esc(tr("scena.find", null, "Ritrova il modello…"))}</button>
        </div>
        <div class="sc-seg" id="scGizmo">
          <button data-g="sposta" title="${esc(tr("scena.gizmo.move.tooltip", null, "Sposta (G): trascina il modello sul foglio; con Shift lo avvicini o lo allontani. Frecce della tastiera: 1 mm (Shift 10, Ctrl 0,1), Alt + ↑ ↓ = profondità."))}">✥ ${esc(tr("scena.gizmo.move", null, "Sposta"))}</button>
          <button data-g="ruota" title="${esc(tr("scena.gizmo.rotate.tooltip", null, "Ruota (R): prendi il modello e trascina a destra / sinistra = Giro, in su / in giù = Inclina (vale il primo movimento); con Shift a destra / sinistra = Pende"))}">⟳ ${esc(tr("scena.gizmo.rotate", null, "Ruota"))}</button>
          <button data-g="scala" title="${esc(tr("scena.gizmo.scale.tooltip", null, "Ingrandisci o rimpicciolisci (S): prendi il modello e trascina in su (più grande) o in giù (più piccolo), con Shift piano piano; la base resta a terra"))}">⤢ ${esc(tr("scena.gizmo.scale", null, "Scala"))}</button>
        </div>
        <label class="sc-check" title="${esc(tr("scena.all.tooltip", null, "Sposta, Ruota, Scala, frecce e numeri valgono per tutti i modelli insieme, come un blocco solo"))}"><input type="checkbox" id="scInsieme" /> 🧩 ${esc(tr("scena.all", null, "Tutta la scena insieme"))}</label>
        <div id="scKit">
          <label class="sc-check" title="${esc(tr("scena.magnet.tooltip", null, "Trascinando, i pezzi di base si attaccano ai bordi e al centro degli altri. Con Ctrl premuto si va liberi."))}"><input type="checkbox" id="scCalamita" /> 🧲 ${esc(tr("scena.magnet", null, "Calamita fra i pezzi"))}</label>
          <button class="inspector-btn tg-secondary" id="scProporzione" title="${esc(tr("scena.sameScale.tooltip", null, "I pezzi di base sono in metri veri: li porta tutti alla scala di questo"))}">📏 ${esc(tr("scena.sameScale", null, "Tutti in proporzione a questo"))}</button>
        </div>
        ${riga(esc(tr("scena.pos.x", null, "Orizzontale")), campo("scX", 1, "mm", tr("scena.pos.x.tooltip", null, "Dove sta il modello da sinistra a destra, in mm sul foglio. Frecce ← →.")))}
        ${riga(esc(tr("scena.pos.y", null, "Verticale")), campo("scY", 1, "mm", tr("scena.pos.y.tooltip", null, "Quanto è in alto (+) o in basso (−), in mm. 0 = bordo alto del foglio. Frecce ↑ ↓.")))}
        ${riga(esc(tr("scena.pos.z", null, "Profondità")), campo("scZ", 1, "mm", tr("scena.pos.z.tooltip", null, "Davanti (+) o dietro (−) il foglio, in mm. Alt + frecce ↑ ↓, o Shift + trascina.")))}
        ${riga(esc(tr("scena.rot.y", null, "Giro")), campo("scRy", 1, "°", tr("scena.rot.y.tooltip", null, "Gira il modello su se stesso (attorno alla verticale)")))}
        ${riga(esc(tr("scena.rot.x", null, "Inclina")), campo("scRx", 1, "°", tr("scena.rot.x.tooltip", null, "Inclina avanti / indietro")))}
        ${riga(esc(tr("scena.rot.z", null, "Pende")), campo("scRz", 1, "°", tr("scena.rot.z.tooltip", null, "Pende a destra / sinistra")))}
        ${riga(esc(tr("scena.size", null, "Altezza")), campo("scAlt", 1, "mm", tr("scena.size.tooltip", null, "Quanto è alto il modello, in mm (davanti al foglio sembra più grande, dietro più piccolo)")))}
        <div class="sc-due">
          <button class="inspector-btn tg-secondary" id="scDuplica" title="Ctrl+D">⧉ ${esc(tr("scena.duplicate", null, "Duplica"))}</button>
          <button class="inspector-btn danger" id="scTogli" title="${esc(tr("scena.remove.tooltip", null, "Toglie il modello dalla scena (resta nella libreria). Canc."))}">🗑 ${esc(tr("scena.remove", null, "Togli"))}</button>
        </div>
      </div>
      <div class="inspector-divider"></div>
      <p class="inspector-section-title">👁 ${esc(tr("scena.eye.title", null, "Occhio"))}</p>
      ${riga(esc(tr("scena.eye.horizon", null, "Orizzonte")), cursore("scOrizz", 0, 100, 1, tr("scena.eye.horizon.tooltip", null, "L'altezza dell'occhio: la linea dell'orizzonte sul foglio (0 = in alto, 100 = in basso)")))}
      ${riga(esc(tr("scena.eye.vp", null, "Punto di fuga")), cursore("scFuga", 0, 100, 1, tr("scena.eye.vp.tooltip", null, "Dove sta l'occhio da sinistra a destra (50 = in mezzo al foglio)")))}
      ${riga(esc(tr("scena.eye.persp", null, "Prospettiva")), cursore("scPersp", 0, 100, 1, tr("scena.eye.persp.tooltip", null, "Forte = occhio vicino al foglio; 0 = piatta (assonometria, niente fuga)")))}
      <div class="sc-nota" id="scDistanza"></div>
      <div class="inspector-divider"></div>
      <p class="inspector-section-title">☀️ ${esc(tr("scena.light.title", null, "Luce"))}</p>
      ${riga(esc(tr("scena.light.az", null, "Da dove")), cursore("scAz", -180, 180, 1, tr("scena.light.az.tooltip", null, "Da che parte viene la luce: 0 = da davanti, −90 = da sinistra, 90 = da destra, 180 = da dietro")))}
      ${riga(esc(tr("scena.light.el", null, "Altezza")), cursore("scEl", 2, 89, 1, tr("scena.light.el.tooltip", null, "Quanto è alta la luce: bassa = ombre lunghe")))}
      ${riga(esc(tr("scena.light.power", null, "Forza")), cursore("scForza", 0, 6, 0.1, ""))}
      ${riga(esc(tr("scena.light.ambient", null, "Luce diffusa")), cursore("scAmb", 0, 3, 0.05, tr("scena.light.ambient.tooltip", null, "La luce che arriva da tutte le parti: schiarisce le ombre")))}
      <label class="sc-check"><input type="checkbox" id="scOmbra" /> ${esc(tr("scena.light.shadow", null, "Ombra a terra"))}</label>
      <div class="inspector-divider"></div>
      <p class="inspector-section-title">🖌 ${esc(tr("scena.style.title", null, "Stile dello sfondo"))}</p>
      <div class="sc-seg" id="scModo">
        <button data-m="ombre">${esc(tr("scena.style.shaded", null, "Ombreggiato"))}</button>
        <button data-m="contorni">${esc(tr("scena.style.lines", null, "Contorni"))}</button>
        <button data-m="entrambi">${esc(tr("scena.style.both", null, "Tutti e due"))}</button>
      </div>
      <div id="scLinee">
        ${riga(esc(tr("scena.style.lineColor", null, "Colore linee")), `<input type="color" id="scColLinee" />`)}
        ${riga(esc(tr("scena.style.lineWidth", null, "Spessore")), campo("scSpess", 0.05, "mm", tr("scena.style.lineWidth.tooltip", null, "Spessore delle linee sul foglio, in mm")))}
        ${riga(esc(tr("scena.style.sens", null, "Dettaglio")), cursore("scSens", 0, 100, 1, tr("scena.style.sens.tooltip", null, "Poco = solo i contorni esterni e gli spigoli forti; tanto = anche le pieghe leggere")))}
      </div>
      <label class="sc-check" title="${esc(tr("scena.style.rows.tooltip", null, "I modelli di base hanno le file di tessere già disegnate, come guida. Spento: restano lisci, e l'andamento lo decidi tu."))}"><input type="checkbox" id="scFilari" /> ${esc(tr("scena.style.rows", null, "Filari di tessere sui modelli di base"))}</label>
      <div class="inspector-divider"></div>
      ${riga(esc(tr("scena.tiles.opacity", null, "Tessere")), cursore("scOpac", 0, 100, 1, tr("scena.tiles.opacity.tooltip", null, "Quanto si vedono le tessere sopra la scena mentre lavori (solo a schermo)")))}
      <button class="inspector-btn sc-fissa" id="scFissa" title="${esc(tr("scena.fix.tooltip", null, "Fotografa la scena a 300 dpi e la mette come sfondo del foglio. Si può tornare in Scena e rifissare quando si vuole."))}">📌 ${esc(tr("scena.fix", null, "Fissa sfondo"))}</button>
      <div class="sc-due">
        <button class="inspector-btn tg-secondary" id="scCrediti" title="${esc(tr("scena.credits.tooltip", null, "L'attribuzione dei modelli usati, pronta da copiare (le licenze CC BY la chiedono)"))}">📜 ${esc(tr("scena.credits", null, "Crediti"))}</button>
        <button class="inspector-btn tg-secondary" id="scEsci" title="Esc">✔ ${esc(tr("scena.exit", null, "Esci"))}</button>
      </div>
      <div class="sc-nota">${esc(tr("scena.hint", null, "Clic = scegli un modello · trascina = sposta (Shift = profondità) · in Ruota: ↔ Giro, ↕ Inclina, Shift ↔ Pende · in Scala: ↕ · G / R / S · Ctrl+Z dentro la Scena · Esc = esci"))}</div>
    `;
    const $ = (id) => s.querySelector("#" + id);
    // Invio in un campo numerico applica (in Chromium «change» parte solo
    // quando il campo perde il fuoco: trappola 336)
    s.querySelectorAll('input[type="number"]').forEach((inp) => {
      inp.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); inp.blur(); }
      });
    });
    $("scImporta").addEventListener("click", importaDaDialogo);
    $("scLibreria").addEventListener("click", apriLibreria);
    $("scDuplica").addEventListener("click", () => V.scelto && duplica(V.scelto));
    $("scTogli").addEventListener("click", () => V.scelto && togli(V.scelto));
    $("scRitrova").addEventListener("click", () => V.scelto && ritrova(V.scelto));
    $("scFissa").addEventListener("click", () => fissaSfondo());
    $("scCrediti").addEventListener("click", apriCrediti);
    $("scEsci").addEventListener("click", () => esci());
    s.querySelectorAll("#scGizmo button").forEach((b) => b.addEventListener("click", () => modoGizmo(b.dataset.g)));
    s.querySelectorAll("#scModo button").forEach((b) => b.addEventListener("click", () => impostaGruppo("stile", { modo: b.dataset.m })));
    const numeri = [
      ["scX", (v) => ({ pos: [v, null, null] })],
      ["scY", (v) => ({ pos: [null, -v, null] })],
      ["scZ", (v) => ({ pos: [null, null, v] })],
      ["scRx", (v) => ({ rot: [v, null, null] })],
      ["scRy", (v) => ({ rot: [null, v, null] })],
      ["scRz", (v) => ({ rot: [null, null, v] })],
      ["scAlt", (v) => ({ altezzaMm: Math.max(0.1, v) })]
    ];
    for (const [id, fa] of numeri) {
      $(id).addEventListener("change", () => {
        const it = voce(V.scelto);
        if (!it) return;
        const v = parseFloat($(id).value);
        if (!Number.isFinite(v)) { aggiornaNumeri(); return; }
        const c = fa(v);
        if (c.pos) c.pos = c.pos.map((x, i) => (x == null ? it.pos[i] : x));
        if (c.rot) c.rot = c.rot.map((x, i) => (x == null ? it.rot[i] : x));
        impostaTutti(V.scelto, c);
      });
    }
    const cursori = [
      ["scOrizz", "occhio", "orizzonte", (v) => v / 100],
      ["scFuga", "occhio", "fugaX", (v) => v / 100],
      ["scPersp", "occhio", "prospettiva", (v) => v],
      ["scAz", "luce", "azimut", (v) => v],
      ["scEl", "luce", "elevazione", (v) => v],
      ["scForza", "luce", "forza", (v) => v],
      ["scAmb", "luce", "ambiente", (v) => v],
      ["scSens", "stile", "sensibilita", (v) => v]
    ];
    for (const [id, gr, k, f] of cursori) {
      $(id).addEventListener("input", () => { impostaGruppo(gr, { [k]: f(parseFloat($(id).value)) }, true); aggiornaValori(); });
      $(id).addEventListener("change", () => { fotografa(); aggiornaPannello(); });
    }
    $("scOpac").addEventListener("input", () => { S.tessereOpacita = parseFloat($("scOpac").value) / 100; applicaOpacita(); aggiornaValori(); });
    $("scOpac").addEventListener("change", () => fotografa());
    $("scInsieme").addEventListener("change", () => { V.insieme = $("scInsieme").checked; });
    $("scCalamita").addEventListener("change", () => { V.calamita = $("scCalamita").checked; });
    $("scProporzione").addEventListener("click", () => V.scelto && inProporzione(V.scelto));
    $("scFilari").addEventListener("change", () => impostaGruppo("stile", { filari: $("scFilari").checked }));
    $("scOmbra").addEventListener("change", () => impostaGruppo("luce", { ombra: $("scOmbra").checked }));
    $("scColLinee").addEventListener("input", () => impostaGruppo("stile", { coloreLinee: $("scColLinee").value }, true));
    $("scColLinee").addEventListener("change", () => fotografa());
    $("scSpess").addEventListener("change", () => {
      const v = parseFloat($("scSpess").value);
      if (Number.isFinite(v)) impostaGruppo("stile", { spessoreMm: Math.max(0.05, Math.min(5, v)) });
      else aggiornaPannello();
    });
  }

  function aggiornaValori() {
    const s = sezione();
    if (!s || !s.dataset.fatto) return;
    const put = (id, t) => { const e = s.querySelector("#" + id); if (e) e.textContent = t; };
    const D = distanzaOcchio();
    put("scOrizzVal", Math.round(S.occhio.orizzonte * 100));
    put("scFugaVal", Math.round(S.occhio.fugaX * 100));
    put("scPerspVal", Math.round(S.occhio.prospettiva));
    put("scAzVal", Math.round(S.luce.azimut) + "°");
    put("scElVal", Math.round(S.luce.elevazione) + "°");
    put("scForzaVal", Number(S.luce.forza).toFixed(1));
    put("scAmbVal", Number(S.luce.ambiente).toFixed(2));
    put("scSensVal", Math.round(S.stile.sensibilita));
    put("scOpacVal", Math.round(S.tessereOpacita * 100) + "%");
    put("scDistanza", Number.isFinite(D)
      ? tr("scena.eye.distance", { cm: (D / 10).toFixed(D < 1000 ? 1 : 0) }, "Come guardare il foglio da {cm} cm")
      : tr("scena.eye.flat", null, "Prospettiva piatta: niente punto di fuga"));
  }

  function aggiornaNumeri() {
    const s = sezione();
    if (!s || !s.dataset.fatto) return;
    const it = voce(V.scelto);
    if (!it) return;
    const put = (id, v) => { const e = s.querySelector("#" + id); if (e && document.activeElement !== e) e.value = String(r2(v)); };
    put("scX", it.pos[0]);
    put("scY", -it.pos[1]);
    put("scZ", it.pos[2]);
    put("scRx", it.rot[0]);
    put("scRy", it.rot[1]);
    put("scRz", it.rot[2]);
    if (it.dimensioni) put("scAlt", it.dimensioni[1] * it.scala);
  }

  function aggiornaPannello() {
    const s = sezione();
    if (!s || !s.dataset.fatto) return;
    const $ = (id) => s.querySelector("#" + id);
    // elenco dei modelli nella scena
    const el = $("scElenco");
    el.innerHTML = S.modelli.length
      ? S.modelli.map((m) => `<button class="sc-voce${m.uid === V.scelto ? " on" : ""}${m.manca ? " manca" : ""}" data-uid="${esc(m.uid)}" title="${esc(m.nome)}"><span class="sc-voce-nome">${m.manca ? "⚠️ " : ""}${esc(m.nome)}</span><span class="sc-badge ${classeLic(m.licenza)}">${esc(nomeBreve(m.licenza))}</span></button>`).join("")
      : `<div class="sc-nota">${esc(tr("scena.emptyList", null, "Nessun modello nella scena"))}</div>`;
    el.querySelectorAll(".sc-voce").forEach((b) => b.addEventListener("click", () => scegli(b.dataset.uid)));
    const acceso = el.querySelector(".sc-voce.on"); // con tanti pezzi l'elenco scorre: quello scelto si vede sempre
    if (acceso) el.scrollTop = Math.max(0, acceso.offsetTop - el.offsetTop - el.clientHeight / 2 + acceso.offsetHeight / 2);
    const it = voce(V.scelto);
    $("scScelto").style.display = it ? "" : "none";
    if (it) {
      $("scNomeScelto").textContent = it.nome + (it.manca ? " — " + tr("scena.missing", null, "manca nella libreria") : "");
      $("scManca").style.display = it.manca ? "" : "none";
      const av = avvisiLicenza(it.licenza, it.nome);
      $("scLicScelto").innerHTML = `<span class="sc-badge ${classeLic(it.licenza)}">${esc(nomeLicenza(it.licenza))}</span>${it.licenza && it.licenza.autore ? " " + esc(it.licenza.autore) : ""}${av.length ? `<div class="sc-avv">${av.map((a) => esc(a.testo)).join("<br>")}</div>` : ""}`;
      s.querySelectorAll("#scGizmo button").forEach((b) => b.classList.toggle("active", b.dataset.g === V.gizmo));
      $("scInsieme").checked = V.insieme;
      $("scInsieme").parentNode.style.display = S.modelli.length > 1 ? "" : "none";
      $("scKit").style.display = kitDi(it) && pezziKit().length > 1 ? "" : "none";
      $("scCalamita").checked = V.calamita;
      $("scProporzione").style.display = kitDi(it) && fuoriScala(it) ? "" : "none";
      aggiornaNumeri();
    }
    // occhio, luce, stile
    const val = (id, v) => { const e = $(id); if (e && document.activeElement !== e) e.value = String(v); };
    val("scOrizz", Math.round(S.occhio.orizzonte * 100));
    val("scFuga", Math.round(S.occhio.fugaX * 100));
    val("scPersp", Math.round(S.occhio.prospettiva));
    val("scAz", Math.round(S.luce.azimut));
    val("scEl", Math.round(S.luce.elevazione));
    val("scForza", S.luce.forza);
    val("scAmb", S.luce.ambiente);
    $("scOmbra").checked = !!S.luce.ombra;
    $("scFilari").checked = S.stile.filari !== false;
    s.querySelectorAll("#scModo button").forEach((b) => b.classList.toggle("active", b.dataset.m === S.stile.modo));
    $("scLinee").style.display = S.stile.modo === "ombre" ? "none" : "";
    val("scColLinee", S.stile.coloreLinee);
    val("scSpess", S.stile.spessoreMm);
    val("scSens", Math.round(S.stile.sensibilita));
    val("scOpac", Math.round(S.tessereOpacita * 100));
    $("scFissa").disabled = !S.modelli.length;
    aggiornaValori();
  }
  function nomeBreve(l) {
    if (!l || !l.tipo) return "?";
    if (l.tipo === "mio") return tr("scena.lic.mineShort", null, "mio");
    if (l.tipo === "altro") return tr("scena.lic.otherShort", null, "altra");
    return l.tipo.replace(/^CC-/, "");
  }
  function classeLic(l) {
    const t = (l && l.tipo) || "";
    if (!t) return "lic-chiedi";
    if (/-NC|-ND/.test(t)) return "lic-attento";
    if (/-SA/.test(t)) return "lic-sa";
    return "lic-ok";
  }

  // ── le finestrelle ───────────────────────────────────────────────────
  function modale(id, titolo, corpo) {
    let m = document.getElementById(id);
    if (!m) {
      m = document.createElement("div");
      m.id = id;
      m.className = "scena-modale";
      m.innerHTML = `<div class="sc-mod-box"><div class="sc-mod-testa"><h3></h3><button class="sc-mod-x" title="Esc">✕</button></div><div class="sc-mod-corpo"></div></div>`;
      document.body.appendChild(m);
      m.querySelector(".sc-mod-x").addEventListener("click", () => chiudiModale(m));
      m.addEventListener("pointerdown", (e) => { if (e.target === m) chiudiModale(m); });
    }
    m.querySelector("h3").textContent = titolo;
    m.querySelector(".sc-mod-corpo").innerHTML = corpo;
    m.dataset.aperta = "1";
    m.style.display = "flex";
    return m;
  }
  function chiudiModale(m) {
    if (!m) return;
    m.style.display = "none";
    m.dataset.aperta = "0";
    if (typeof m.__chiusa === "function") { const f = m.__chiusa; m.__chiusa = null; f(); }
  }
  function chiudiModali() {
    document.querySelectorAll(".scena-modale[data-aperta='1']").forEach(chiudiModale);
  }

  async function importaDaDialogo() {
    if (!window.modelliAPI || !window.modelliAPI.importDialog) return;
    const r = await window.modelliAPI.importDialog();
    return importaSchede(r);
  }
  // r = { schede, errori } (dal dialogo, o dalle prove)
  async function importaSchede(r) {
    r = r || { schede: [], errori: [] };
    for (const er of r.errori || []) {
      avviso(tr("scena.toast.importError", { file: er.file, motivo: tr("scena.err." + er.errore, null, er.errore) }, "⚠️ «{file}» non importato: {motivo}"));
    }
    await libreria(true);
    const messi = [];
    // un file che era quello mancante torna al suo posto, non se ne aggiunge un altro
    const tornati = new Set((r.schede || []).filter((s) => mancanti().some((m) => stessoFile(m, s))).map((s) => s.id));
    if (tornati.size) {
      const n = await ricollega();
      if (n) avviso(tr("scena.toast.foundMany", { n }, "🔗 Modelli di nuovo al loro posto: {n}"));
    }
    for (const sc of r.schede || []) {
      if (tornati.has(sc.id)) continue;
      let scheda = sc;
      if (scheda.licenza && scheda.licenza.daChiedere) scheda = (await chiediLicenza(scheda)) || scheda;
      try {
        messi.push(await aggiungi(scheda));
      } catch (_) {}
    }
    if (messi.length) avviso(tr("scena.toast.imported", { n: messi.length }, "🧊 Modelli nella scena: {n}"));
    return messi;
  }

  // Due schede: «Di base» (i modelli che arrivano con Mosaica, a categorie, con
  // la miniatura) e «I miei» (quelli importati, con licenza e cestino).
  const GRUPPI = [
    ["solidi", "Solidi"], ["vasi", "Vasi"], ["colonne", "Colonne e pilastri"], ["archi", "Archi"], ["muri", "Muri"], ["volte", "Volte, nicchie e cupole"],
    ["piani", "Scale, pavimenti e tetti"], ["giardino", "Acqua e giardino"], ["insiemi", "Costruzioni pronte"], ["giza", "Piramidi di Giza"]
  ];
  const fotina = (m) => m ? `background-image:url("${m.url}");background-size:1000% ${m.righe * 100}%;background-position:${(m.x / 9) * 100}% ${m.righe > 1 ? (m.y / (m.righe - 1)) * 100 : 0}%` : "";
  async function apriLibreria() {
    const tutti = await libreria(true);
    const lib = tutti.filter((s) => !s.base), base = tutti.filter((s) => s.base);
    const vuoto = voce(V.scelto) && voce(V.scelto).manca ? voce(V.scelto) : null; // scelto un modello che manca: se ne può mettere un altro al suo posto
    const gruppi = GRUPPI.filter(([g]) => base.some((s) => s.gruppo === g));
    const nomeGruppo = (g, it) => esc(tr("scena.group." + g, null, it));
    if (!base.length) V.lib.scheda = "miei";
    const corpo = `
      ${base.length ? `<div class="sc-seg" id="scLibSchede">
        <button data-t="base">🏛 ${esc(tr("scena.library.base", null, "Di base"))}</button>
        <button data-t="miei">📁 ${esc(tr("scena.library.mine", null, "I miei modelli"))} (${lib.length})</button>
      </div>` : ""}
      <div id="scLibBase">
        ${vuoto ? `<label class="sc-check"><input type="checkbox" id="scLibPosto" checked /> 🔗 ${esc(tr("scena.library.replace", { nome: vuoto.nome }, "Al posto di «{nome}»"))}</label>` : ""}
        <div class="sc-gruppi"><button data-gr="">${esc(tr("scena.group.all", null, "Tutti"))}</button>${gruppi.map(([g, it]) => `<button data-gr="${g}">${nomeGruppo(g, it)}</button>`).join("")}</div>
        <div class="sc-base">${gruppi.map(([g, it]) => `<section data-gr="${g}"><h4>${nomeGruppo(g, it)}</h4><div class="sc-griglia">${base.filter((s) => s.gruppo === g).map((s) => `
          <button class="sc-mini" data-id="${esc(s.id)}" title="${esc(s.nome)}"><i style="${esc(fotina(s.miniatura))}"></i><span>${esc(s.nome)}</span></button>`).join("")}</div></section>`).join("")}</div>
        <div class="sc-nota">${esc(tr("scena.library.base.hint", null, "Clic = nella scena · Shift + clic = ne metti più d'uno senza chiudere. I pezzi sono in metri veri: restano in proporzione fra loro e si mettono accanto a quello scelto."))}</div>
      </div>
      <div id="scLibMiei">
      <div class="sc-due"><button class="inspector-btn" id="scLibImporta">📥 ${esc(tr("scena.import", null, "Importa modello"))}</button>
      <button class="inspector-btn tg-secondary" id="scLibCartella">📂 ${esc(tr("scena.library.folder", null, "Apri la cartella"))}</button></div>
      <div class="sc-lib">${lib.length ? lib.map((s) => `
        <div class="sc-lib-voce" data-id="${esc(s.id)}">
          <div class="sc-lib-nome">${s.presente === false ? "⚠️ " : ""}${esc(s.nome)} <span class="sc-nota">${esc(String(s.formato || "").toUpperCase())} · ${(s.byte / 1048576).toFixed(1)} MB</span></div>
          <div><span class="sc-badge ${classeLic(s.licenza)}">${esc(nomeLicenza(s.licenza))}</span> ${esc((s.licenza && s.licenza.autore) || "")}</div>
          <div class="sc-due">
            <button class="inspector-btn" data-az="metti">➕ ${esc(tr("scena.library.add", null, "Metti nella scena"))}</button>
            ${vuoto && s.presente !== false ? `<button class="inspector-btn" data-az="posto">🔗 ${esc(tr("scena.library.replace", { nome: vuoto.nome }, "Al posto di «{nome}»"))}</button>` : ""}
            <button class="inspector-btn tg-secondary" data-az="lic">📝 ${esc(tr("scena.library.license", null, "Licenza"))}</button>
            <button class="inspector-btn danger" data-az="via" title="${esc(tr("scena.library.delete.tooltip", null, "Cancella il modello dalla libreria (non dai progetti già fissati)"))}">🗑</button>
          </div>
        </div>`).join("") : `<div class="sc-nota">${esc(tr("scena.library.empty", null, "La libreria è vuota: importa il primo modello"))}</div>`}</div></div>`;
    const m = modale("scenaLibreriaModal", "📚 " + tr("scena.library.title", null, "Libreria dei modelli"), corpo);
    m.querySelector(".sc-mod-box").classList.add("sc-larga");
    const griglia = m.querySelector(".sc-base");
    const mostra = () => {
      const suBase = V.lib.scheda === "base";
      m.querySelectorAll("#scLibSchede button").forEach((b) => b.classList.toggle("active", b.dataset.t === V.lib.scheda));
      m.querySelector("#scLibBase").style.display = suBase ? "" : "none";
      m.querySelector("#scLibMiei").style.display = suBase ? "none" : "";
      m.querySelectorAll(".sc-gruppi button").forEach((b) => b.classList.toggle("on", b.dataset.gr === V.lib.gruppo));
      griglia.querySelectorAll("section").forEach((x) => { x.style.display = !V.lib.gruppo || x.dataset.gr === V.lib.gruppo ? "" : "none"; });
    };
    mostra();
    griglia.scrollTop = V.lib.alto;
    griglia.addEventListener("scroll", () => { V.lib.alto = griglia.scrollTop; });
    m.querySelectorAll("#scLibSchede button").forEach((b) => b.addEventListener("click", () => { V.lib.scheda = b.dataset.t; mostra(); }));
    m.querySelectorAll(".sc-gruppi button").forEach((b) => b.addEventListener("click", () => { V.lib.gruppo = b.dataset.gr; griglia.scrollTop = 0; mostra(); }));
    let _fila = Promise.resolve(); // con Shift + clic veloci uno dopo l'altro: ognuno si mette accanto al precedente
    griglia.querySelectorAll(".sc-mini").forEach((b) => b.addEventListener("click", (e) => {
      const sch = base.find((x) => x.id === b.dataset.id), posto = m.querySelector("#scLibPosto");
      if (posto && posto.checked) { chiudiModale(m); metti(vuoto.uid, sch); return; }
      if (!e.shiftKey) chiudiModale(m);
      _fila = _fila.then(() => aggiungi(sch)).then(() => { if (e.shiftKey) avviso(tr("scena.toast.added", { nome: sch.nome }, "➕ «{nome}» è nella scena")); }).catch(() => {});
    }));
    m.querySelector("#scLibImporta").addEventListener("click", async () => { chiudiModale(m); await importaDaDialogo(); });
    m.querySelector("#scLibCartella").addEventListener("click", () => window.modelliAPI && window.modelliAPI.openFolder && window.modelliAPI.openFolder());
    m.querySelectorAll(".sc-lib-voce").forEach((v) => {
      const sch = lib.find((x) => x.id === v.dataset.id);
      v.querySelector('[data-az="metti"]').addEventListener("click", async () => { chiudiModale(m); try { await aggiungi(sch); } catch (_) {} });
      const posto = v.querySelector('[data-az="posto"]');
      if (posto) posto.addEventListener("click", async () => { chiudiModale(m); await metti(vuoto.uid, sch); });
      v.querySelector('[data-az="lic"]').addEventListener("click", async () => { chiudiModale(m); await chiediLicenza(sch); apriLibreria(); });
      v.querySelector('[data-az="via"]').addEventListener("click", async () => {
        if (!window.confirm(tr("scena.library.delete.confirm", { nome: sch.nome }, "Cancellare «{nome}» dalla libreria?"))) return;
        await window.modelliAPI.remove(sch.id);
        G && G.cache.delete(sch.id);
        apriLibreria();
      });
    });
    return m;
  }

  // «Da dove viene?» — la licenza scritta a mano. Ritorna la scheda aggiornata.
  function chiediLicenza(scheda) {
    return new Promise((fine) => {
      const l = scheda.licenza || {};
      const opz = TIPI.map((t) => `<option value="${t}"${l.tipo === t ? " selected" : ""}>${esc(nomeLicenza({ tipo: t }))}</option>`).join("");
      const corpo = `
        <p class="sc-nota">${esc(tr("scena.lic.ask.intro", { nome: scheda.nome }, "Non ho trovato la licenza di «{nome}». Scrivila qui: Mosaica la ricorda e prepara i crediti."))}</p>
        ${riga(esc(tr("scena.lic.name", null, "Nome")), `<input id="scLcNome" class="inspector-dim-input sc-testo" value="${esc(scheda.nome)}" />`)}
        ${riga(esc(tr("scena.lic.type", null, "Licenza")), `<select id="scLcTipo" class="stamp-select"><option value="">—</option>${opz}</select>`)}
        ${riga(esc(tr("scena.lic.version", null, "Versione")), `<input id="scLcVer" class="inspector-dim-input sc-testo" value="${esc(l.versione || "")}" placeholder="4.0" />`)}
        ${riga(esc(tr("scena.lic.author", null, "Autore")), `<input id="scLcAut" class="inspector-dim-input sc-testo" value="${esc(l.autore || "")}" />`)}
        ${riga(esc(tr("scena.lic.authorUrl", null, "Link autore")), `<input id="scLcAutUrl" class="inspector-dim-input sc-testo" value="${esc(l.autoreUrl || "")}" />`)}
        ${riga(esc(tr("scena.lic.title", null, "Titolo")), `<input id="scLcTit" class="inspector-dim-input sc-testo" value="${esc(l.titolo || "")}" />`)}
        ${riga(esc(tr("scena.lic.source", null, "Fonte (link)")), `<input id="scLcFonte" class="inspector-dim-input sc-testo" value="${esc(l.fonte || "")}" />`)}
        <div class="sc-due"><button class="inspector-btn" id="scLcOk">✔ ${esc(tr("scena.lic.save", null, "Salva"))}</button>
        <button class="inspector-btn tg-secondary" id="scLcDopo">${esc(tr("scena.lic.later", null, "Dopo"))}</button></div>`;
      const m = modale("scenaLicenzaModal", "📝 " + tr("scena.lic.ask.title", null, "Da dove viene questo modello?"), corpo);
      m.__chiusa = () => fine(null);
      m.querySelector("#scLcDopo").addEventListener("click", () => chiudiModale(m));
      m.querySelector("#scLcOk").addEventListener("click", async () => {
        const g = (id) => m.querySelector("#" + id).value.trim();
        const lic = { nome: g("scLcNome"), tipo: g("scLcTipo"), versione: g("scLcVer"), autore: g("scLcAut"), autoreUrl: g("scLcAutUrl"), titolo: g("scLcTit"), fonte: g("scLcFonte") };
        let nuova = null;
        try {
          nuova = window.modelliAPI && window.modelliAPI.setLicenza ? await window.modelliAPI.setLicenza(scheda.id, lic) : null;
        } catch (_) {}
        if (nuova && !nuova.errore) {
          // i modelli della scena con quella scheda prendono la licenza nuova
          S.modelli.forEach((it) => { if (it.libId === nuova.id) { it.licenza = Object.assign({}, nuova.licenza); it.nome = nuova.nome; } });
          // e anche i crediti dello sfondo già fissato: erano una copia di allora
          if (S.fissata && S.fissata.crediti) S.fissata.crediti.forEach((c) => { if (c.libId ? c.libId === nuova.id : c.nome === scheda.nome) { c.licenza = Object.assign({}, nuova.licenza); c.nome = nuova.nome; } });
          await libreria(true);
          aggiornaPannello();
        }
        m.__chiusa = null;
        chiudiModale(m);
        fine(nuova && !nuova.errore ? nuova : null);
      });
    });
  }

  function apriCrediti() {
    const t = testoCrediti();
    const corpo = t
      ? `<p class="sc-nota">${esc(tr("scena.credits.intro", null, "Da mettere dove mostri o vendi il mosaico (descrizione, cartellino, post). Le licenze CC BY lo chiedono."))}</p>
         <textarea id="scCredTesto" class="sc-cred" readonly>${esc(t)}</textarea>
         <button class="inspector-btn" id="scCredCopia">📋 ${esc(tr("scena.credits.copy", null, "Copia"))}</button>`
      : `<p class="sc-nota">${esc(tr("scena.credits.none", null, "Nessun credito da scrivere: i modelli della scena sono tuoi o senza obblighi"))}</p>`;
    const m = modale("scenaCreditiModal", "📜 " + tr("scena.credits.title", null, "Crediti dei modelli"), corpo);
    const b = m.querySelector("#scCredCopia");
    if (b) b.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(t); } catch (_) { const ta = m.querySelector("#scCredTesto"); ta.select(); document.execCommand("copy"); }
      avviso(tr("scena.toast.copied", null, "📋 Crediti copiati"));
    });
    return m;
  }

  // =====================================================================
  //  GLI AGGANCI (al caricamento)
  // =====================================================================
  window.addEventListener("keydown", tasti, true);

  // Dopo un PNG, un PDF o un file per la stampa: i crediti accanto (Fetta 1b)
  if (window.modelliAPI && window.modelliAPI.quandoCrediti) {
    window.modelliAPI.quandoCrediti(async (r) => {
      const t = creditiPerFile();
      if (!t || !r) return;
      let e = null;
      try { e = await window.modelliAPI.scriviCrediti(r.id, t); } catch (_) {}
      const testo = e && e.ok ? tr("scena.toast.creditsFile", { file: e.nome }, "📜 Accanto ci sono i crediti dei modelli: {file}") : tr("scena.toast.creditsError", null, "⚠️ I crediti dei modelli non si sono scritti: copiali da 🧊 Scena → 📜 Crediti");
      setTimeout(() => avviso(testo), 1800); // dopo l'avviso dell'esportazione
    });
  }

  function aggancia() {
    rivestiToJSON();
    rivestiApertura();
    const btn = document.getElementById("scenaBtn");
    if (btn && !btn.__scena) {
      btn.__scena = true;
      btn.addEventListener("click", () => (V.attiva ? esci() : entra()));
    }
    // un altro strumento della barra a sinistra: prima si esce dalla Scena
    const barra = document.getElementById("leftToolbar");
    if (barra && !barra.__scena) {
      barra.__scena = true;
      barra.addEventListener("click", (e) => {
        const b = e.target && e.target.closest ? e.target.closest("button") : null;
        if (V.attiva && b && b.id !== "scenaBtn") esci({ silenziosa: true });
      }, true);
    }
    // nuovo progetto: la scena riparte vuota
    const okNuovo = document.getElementById("newProjectConfirmOkBtn");
    if (okNuovo && !okNuovo.__scena) {
      okNuovo.__scena = true;
      okNuovo.addEventListener("click", () => { daFile(null); }, true);
    }
    // l'ispettore: in Scena resta sulla Scena
    if (typeof window.refreshInspectorContext === "function" && !window.refreshInspectorContext.__scena) {
      const orig = window.refreshInspectorContext;
      const vestita = function () {
        if (V.attiva && typeof window.setInspectorSection === "function") {
          window.setInspectorSection("scena", tr("scena.inspector.subtitle", null, "Scena 3D"));
          return;
        }
        return orig.apply(this, arguments);
      };
      for (const k of Object.keys(orig)) if (/^__\w+Wrapped$/.test(k)) vestita[k] = orig[k];
      vestita.__scena = true;
      window.refreshInspectorContext = vestita;
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => setTimeout(aggancia, 0));
  else setTimeout(aggancia, 0);

  // =====================================================================
  //  GLI AIUTI PROSPETTICI (cantiere «Mano Libera», Fetta 3)
  //
  //  manoLibera.js chiede: «sotto questo punto del foglio, cosa c'è?». La
  //  risposta è ESATTA, senza mappe: un raggio dall'occhio del pittore
  //  attraverso il punto del foglio, contro i modelli messi nella POSA DELLO
  //  SFONDO FISSATO (S.fissata.scena); torna il punto sulla superficie (mm,
  //  y in su, il foglio è z = 0) e la normale verso chi guarda. proietta() fa
  //  il contrario: un punto dello spazio → dove cade sul foglio, con lo
  //  stesso occhio (M4: e + (x − e)·D/(D − z)). Sfondi fissati prima della
  //  Fetta 3 (senza la posa): si usa la scena di adesso («vecchia»).
  //  I modelli sono copie dei nuclei già in cache (non toccano la Scena).
  // =====================================================================
  let A = null;
  function posaAdesso() {
    const { W, H } = foglio();
    return {
      W, H,
      occhio: { orizzonte: num(S.occhio.orizzonte, 0.45), fugaX: num(S.occhio.fugaX, 0.5), prospettiva: num(S.occhio.prospettiva, 80) },
      modelli: S.modelli.filter((m) => !m.manca).map((m) => ({
        uid: m.uid, libId: m.libId, impronta: m.impronta, nome: m.nome,
        pos: (m.pos || [0, 0, 0]).slice(), rot: (m.rot || [0, 0, 0]).slice(), scala: num(m.scala, 1)
      }))
    };
  }
  function occhioDi(posa) {
    const W = num(posa.W, foglio().W), H = num(posa.H, foglio().H);
    const p = Math.max(0, Math.min(100, num(posa.occhio && posa.occhio.prospettiva, 80)));
    const D = p <= 0 ? Infinity : Math.hypot(W, H) * 0.5 * Math.pow(2, (100 - p) / 12.5);
    return { ex: num(posa.occhio && posa.occhio.fugaX, 0.5) * W, ey: -num(posa.occhio && posa.occhio.orizzonte, 0.45) * H, D, W, H };
  }
  async function preparaAiuti() {
    if (!S.fissata) return { ok: false, motivo: "nonFissata", mancano: [] };
    const posa = S.fissata.scena && Array.isArray(S.fissata.scena.modelli) ? S.fissata.scena : Object.assign(posaAdesso(), { vecchia: true });
    const firma = JSON.stringify(posa);
    if (A && A.firma === firma) return A.stato;
    await caricaThree();
    const T = G.T;
    const gruppo = new T.Group();
    const mancano = [];
    const matAiuti = new T.MeshBasicMaterial({ side: T.DoubleSide });
    for (const m of posa.modelli) {
      let scheda = null;
      try { scheda = await trovaInLibreria(m); } catch (_) {}
      if (!scheda) { mancano.push(m.nome || "?"); continue; }
      try {
        const { nucleo } = await caricaDaLibreria(scheda);
        const g = new T.Group();
        g.userData.uid = m.uid;
        g.userData.nome = m.nome;
        const copia = nucleo.clone(true);
        // le copie degli aiuti non si disegnano: un materiale a due facce,
        // così il raggio trova la superficie anche nei modelli con le facce
        // girate al contrario (il Raycaster guarda il «side» del materiale)
        copia.traverse((x) => { if (x.isMesh) x.material = matAiuti; });
        g.add(copia);
        g.position.fromArray(m.pos);
        g.rotation.set((m.rot[0] * Math.PI) / 180, (m.rot[1] * Math.PI) / 180, (m.rot[2] * Math.PI) / 180, "YXZ");
        g.scale.setScalar(m.scala);
        gruppo.add(g);
      } catch (e) {
        console.warn("[scena] aiuti: modello non caricato", e);
        mancano.push(m.nome || "?");
      }
    }
    gruppo.updateMatrixWorld(true);
    const stato = { ok: gruppo.children.length > 0, motivo: gruppo.children.length ? "" : "nessunModello", mancano, vecchia: !!posa.vecchia, modelli: gruppo.children.length };
    A = { firma, gruppo, occhio: occhioDi(posa), raggio: new T.Raycaster(), stato };
    return stato;
  }
  // Il punto della superficie sotto (xmm, ymm) del foglio (y in giù, come i
  // mm del foglio); null se lì non c'è un modello.
  function tocca(xmm, ymm) {
    if (!A || !A.stato.ok) return null;
    const T = G.T;
    const { ex, ey, D } = A.occhio;
    const wy = -ymm;
    let o, d;
    if (Number.isFinite(D)) { o = new T.Vector3(ex, ey, D); d = new T.Vector3(xmm - ex, wy - ey, -D).normalize(); }
    else { o = new T.Vector3(xmm, wy, 1e7); d = new T.Vector3(0, 0, -1); }
    A.raggio.set(o, d);
    A.raggio.near = 0;
    A.raggio.far = Infinity;
    const hits = A.raggio.intersectObject(A.gruppo, true);
    for (const h of hits) {
      if (!h.face || !h.object.isMesh) continue;
      const nm = new T.Matrix3().getNormalMatrix(h.object.matrixWorld);
      const n = (h.normal ? h.normal.clone() : h.face.normal.clone()).applyMatrix3(nm).normalize();
      const nf = h.face.normal.clone().applyMatrix3(nm).normalize();
      if (nf.dot(d) > 0) nf.negate();
      if (n.dot(nf) < 0) n.negate(); // la normale liscia dalla parte della faccia vista
      let g = h.object;
      while (g && !(g.userData && g.userData.uid)) g = g.parent;
      return { p: [h.point.x, h.point.y, h.point.z], n: [n.x, n.y, n.z], vista: -n.dot(d), uid: g ? g.userData.uid : null, nome: g ? g.userData.nome : null };
    }
    return null;
  }
  // Un punto dello spazio (mm, y in su) → il foglio (mm, y in giù).
  function proietta(p) {
    if (!A) return null;
    const { ex, ey, D } = A.occhio;
    if (!Number.isFinite(D)) return [p[0], -p[1]];
    const t = D / (D - p[2]);
    return [ex + (p[0] - ex) * t, -(ey + (p[1] - ey) * t)];
  }
  // La direzione dello sguardo verso un punto dello spazio (unitaria)
  function sguardo(p) {
    if (!A) return null;
    const { ex, ey, D } = A.occhio;
    if (!Number.isFinite(D)) return [0, 0, -1];
    const v = [p[0] - ex, p[1] - ey, p[2] - D], l = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  }

  // =====================================================================
  //  L'API (per l'interfaccia e per il banco)
  // =====================================================================
  window.scenaModelli = {
    version: VERSIONE,
    entra, esci,
    attiva: () => V.attiva,
    stato: () => JSON.parse(JSON.stringify(S)),
    scelto: () => V.scelto,
    aggiungi, togli, duplica, scegli, imposta,
    occhio: (o, muto) => impostaGruppo("occhio", o, muto),
    luce: (l, muto) => impostaGruppo("luce", l, muto),
    stile: (s, muto) => impostaGruppo("stile", s, muto),
    opacitaTessere: (v) => { S.tessereOpacita = Math.max(0, Math.min(1, num(v, 1))); applicaOpacita(); fotografa(); aggiornaPannello(); },
    gizmo: modoGizmo,
    annulla, ripristina,
    fissaSfondo, fotografaSfondo,
    importaSchede, apriLibreria, chiediLicenza, apriCrediti, chiudiModali,
    inProporzione, tuttaLaScena: (v) => { V.insieme = !!v; aggiornaPannello(); }, calamita: (v) => { V.calamita = !!v; aggiornaPannello(); },
    ritrova, ricollega, metti, mancanti: () => mancanti().map((m) => m.uid), creditiPerFile,
    testoCrediti, righeCrediti, avvisiLicenza, nomeLicenza,
    perFile, daFile,
    distanzaOcchio,
    caricaThree,
    attendiCaricamenti,
    // Fetta 3: gli aiuti prospettici (manoLibera.js)
    aiuti: {
      fissata: () => !!S.fissata,
      prepara: preparaAiuti,
      pronti: () => !!(A && A.stato.ok),
      stato: () => (A ? Object.assign({}, A.stato) : null),
      foto: () => (S.fissata ? { w: S.fissata.w, h: S.fissata.h } : null),
      tocca, proietta, sguardo,
      occhio: () => (A ? Object.assign({}, A.occhio) : null)
    },
    _G: () => G,
    _V: V
  };
})();
