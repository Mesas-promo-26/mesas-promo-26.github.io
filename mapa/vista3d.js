// =====================================================================
// vista3d.js — El salón en 3D con Three.js.
// Pensado para celulares baratos: materiales simples (sin sombras ni
// postprocesado), las 153 mesas en UN solo objeto (InstancedMesh), los
// números de todas las mesas en UNA sola textura, y la calidad (pixelRatio)
// baja sola si el celular no llega a ~45 cuadros por segundo.
// =====================================================================
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";

const ROJO = 0xff2440, FONDO = 0x050203;
const suave = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;   // curva de aceleración
// Deja respirar al celular entre pedazo y pedazo del armado (así nada se traba)
const ceder = () => new Promise(r => globalThis.scheduler?.yield ? scheduler.yield().then(r) : setTimeout(r, 0));
// Achica la letra hasta que el texto entre en el ancho disponible (para nombres largos)
const ajustar = (g, txt, anchoMax, tam, molde) => { do { g.font = molde(tam); } while (g.measureText(txt).width > anchoMax && (tam -= 2) > 14); };
const textoMesas = n => n.length === 1 ? `MESA ${n[0]}` : n.length === 2 ? `MESAS ${n[0]} Y ${n[1]}` : `MESAS ${n[0]} A ${n.at(-1)}`;
const entre = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export async function crearVista3D(cont, salon) {
  const cfg = salon.cfg, S = cfg.escala_m_por_px, P = cfg.paredes, T = cfg.entrada.tunel;
  // Pasaje de píxeles del croquis a metros. El centro del salón queda en (0,0).
  const OX = (P.x1 + P.x2) / 2, OZ = (P.y1 + P.y2) / 2;
  const X = px => (px - OX) * S, Z = py => (py - OZ) * S;
  const anchoSalon = (P.x2 - P.x1) * S, largoSalon = (P.y2 - P.y1) * S;

  try { await document.fonts.load("italic 900 40px Saira"); await document.fonts.load("800 40px Archivo"); } catch (e) {}

  // ---------- Motor ----------
  const maxPR = Math.min(2, devicePixelRatio || 1);
  let pr = (navigator.hardwareConcurrency || 8) <= 4 ? Math.min(maxPR, 1.5) : maxPR;   // celulares flojos arrancan más livianos
  const renderer = new THREE.WebGLRenderer({ antialias: maxPR < 1.5, powerPreference: "high-performance" });
  renderer.setPixelRatio(pr);
  renderer.setClearColor(FONDO);
  cont.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x0a0306, 80, 200);   // se ajusta en cada cuadro según qué tan lejos está la cámara
  const cieloGrupo = new THREE.Group(); scene.add(cieloGrupo);   // el cielo acompaña a la cámara: nunca se sale de él
  {
    // Cúpula de cielo: negro arriba, resplandor rojo en el horizonte (como las luces de una ciudad)
    const cielo = new THREE.Mesh(new THREE.SphereGeometry(260, 24, 12), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: `varying float vY; void main(){ vY = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
      fragmentShader: `varying float vY; void main(){
        float h = clamp(vY, -.2, 1.);
        vec3 c = mix(vec3(.16,.012,.035), vec3(.012,.004,.01), smoothstep(-.02, .35, h));
        c += vec3(.35,.02,.06) * exp(-abs(h) * 18.) ;
        gl_FragColor = vec4(c, 1.); }`,
    }));
    cieloGrupo.add(cielo);
    const n = 260, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, e = .12 + Math.random() * 1.3, r = 240;
      pos.set([Math.cos(a) * Math.cos(e) * r, Math.sin(e) * r, Math.sin(a) * Math.cos(e) * r], i * 3);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    cieloGrupo.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffe6ea, size: 1.4, sizeAttenuation: false, fog: false, transparent: true, opacity: .7 })));
  }
  // Campo de noche alrededor del terreno: al alejarse no queda un vacío negro
  {
    const campo = new THREE.Mesh(new THREE.CircleGeometry(700, 48), new THREE.MeshBasicMaterial({ color: 0x0b120a }));
    campo.rotation.x = -Math.PI / 2; campo.position.y = -.12; scene.add(campo);
  }
  const camera = new THREE.PerspectiveCamera(50, 1, .3, 900);
  scene.add(new THREE.HemisphereLight(0xffe4e8, 0x2a0610, 2.4));
  const sol = new THREE.DirectionalLight(0xffffff, 1.4);
  sol.position.set(-20, 40, 30);
  scene.add(sol);

  const mat = c => new THREE.MeshLambertMaterial({ color: c });
  const neon = new THREE.MeshBasicMaterial({ color: ROJO });
  const bordeMat = new THREE.LineBasicMaterial({ color: ROJO, transparent: true, opacity: .55 });
  const aditivo = (opts = {}) => new THREE.MeshBasicMaterial({ transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, ...opts });

  // Una caja con borde de neón. x1..y2 en px del croquis, alto en metros.
  function caja(x1, y1, x2, y2, alto, color, { y0 = 0, borde = true, material } = {}) {
    const g = new THREE.BoxGeometry((x2 - x1) * S, alto, (y2 - y1) * S);
    const m = new THREE.Mesh(g, material || mat(color));
    m.position.set(X((x1 + x2) / 2), y0 + alto / 2, Z((y1 + y2) / 2));
    scene.add(m);
    if (borde) { const l = new THREE.LineSegments(new THREE.EdgesGeometry(g), bordeMat); m.add(l); }
    return m;
  }

  // ---------- Texturas dibujadas en un canvas (sin descargar imágenes) ----------
  const texturas = [];   // se suben a la placa de video de a una, al final
  const textura = cv => { const t = new THREE.CanvasTexture(cv); texturas.push(t); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy()); return t; };
  const lienzo = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return [c, c.getContext("2d")]; };

  // Brillo redondo reutilizable (para halos)
  const brillo = (() => {
    const [c, g] = lienzo(64, 64), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(.25, "rgba(255,80,100,.8)"); gr.addColorStop(1, "rgba(255,36,64,0)");
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return textura(c);
  })();
  const halo = (escala, opacidad = 1) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: brillo, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: opacidad, fog: false }));
    s.scale.setScalar(escala); return s;
  };

  await ceder();
  // ---------- PISO: un solo canvas con estacionamiento, ruta, pista, pasillo y alfombra ----------
  {
    const E = cfg.estacionamiento, pi = cfg.pista, pa = cfg.pasillo, Zm = cfg.recorrido.zona_mesas;
    const FX0 = -60, FX1 = 1220, FY0 = E.y1 - 140, FY1 = P.y2 + 80, k = .8;
    const [c, g] = lienzo(Math.round((FX1 - FX0) * k), Math.round((FY1 - FY0) * k));
    g.setTransform(k, 0, 0, k, -FX0 * k, -FY0 * k);
    g.fillStyle = "#0a1009"; g.fillRect(FX0, FY0, FX1 - FX0, FY1 - FY0);   // afuera: pasto de noche
    // Azar "fijo": el terreno se ve siempre igual
    let semilla = 7; const azar = () => ((semilla = (semilla * 16807) % 2147483647) / 2147483647);
    const manchas = (x1, y1, x2, y2, n, r1, r2, colores) => {
      for (let i = 0; i < n; i++) {
        g.fillStyle = colores[i % colores.length];
        g.beginPath(); g.ellipse(x1 + azar() * (x2 - x1), y1 + azar() * (y2 - y1), r1 + azar() * (r2 - r1), (r1 + azar() * (r2 - r1)) * .6, azar() * 3, 0, 7); g.fill();
      }
    };
    manchas(FX0, FY0, FX1, P.y1, 90, 10, 40, ["rgba(20,34,16,.7)", "rgba(6,10,6,.6)"]);
    // Ruta 41
    const ry = E.y1 - 115;
    g.fillStyle = "#141417"; g.fillRect(FX0, ry, FX1 - FX0, 90);
    g.strokeStyle = "#c9a227"; g.lineWidth = 3; g.setLineDash([34, 26]);
    g.beginPath(); g.moveTo(FX0, ry + 45); g.lineTo(FX1, ry + 45); g.stroke(); g.setLineDash([]);
    // Postes de luz del estacionamiento (dónde van; se usan abajo también para los postes en 3D)
    var postes = [[E.x1 + 90, E.y1 + 170], [E.x1 + 360, E.y1 + 170], [T.x - 140, E.y1 + 170], [E.x2 - 40, E.y1 + 170]];
    // Estacionamiento de TIERRA con algo de pasto (sin cocheras pintadas)
    g.fillStyle = "#2b2016"; g.fillRect(E.x1, E.y1, E.x2 - E.x1, E.y2 - E.y1);
    manchas(E.x1, E.y1, E.x2, E.y2, 140, 6, 26, ["rgba(58,44,30,.55)", "rgba(22,16,11,.5)", "rgba(70,54,36,.35)"]);   // tierra despareja
    // Huellas de autos hacia la entrada, más claras y gastadas
    g.strokeStyle = "rgba(78,60,40,.55)"; g.lineWidth = 10; g.lineCap = "round";
    for (const dx of [-14, 14]) { g.beginPath(); g.moveTo(T.x + dx, E.y1 - 40); g.bezierCurveTo(T.x + dx - 60, E.y1 + 120, T.x + dx + 20, E.y2 - 120, T.x + dx, E.y2); g.stroke(); }
    // Matas de pasto, más en los bordes que en el medio
    manchas(E.x1, E.y1, E.x2, E.y1 + 40, 40, 6, 22, ["rgba(38,58,24,.85)", "rgba(28,44,18,.8)"]);
    manchas(E.x1, E.y1, E.x1 + 60, E.y2, 30, 6, 22, ["rgba(38,58,24,.85)", "rgba(28,44,18,.8)"]);
    manchas(E.x1, E.y1, E.x2, E.y2, 60, 3, 10, ["rgba(44,66,28,.75)", "rgba(30,48,20,.7)"]);
    manchas(E.x1, E.y2 - 30, E.x2, E.y2, 30, 5, 16, ["rgba(38,58,24,.8)"]);
    // Charcos de luz cálida debajo de cada poste: así se ve que es tierra
    g.globalCompositeOperation = "lighter";
    for (const [px, py] of postes) {
      const lz = g.createRadialGradient(px, py, 0, px, py, 190);
      lz.addColorStop(0, "rgba(150,105,55,.55)"); lz.addColorStop(.5, "rgba(90,60,30,.22)"); lz.addColorStop(1, "rgba(60,40,20,0)");
      g.fillStyle = lz; g.fillRect(px - 190, py - 190, 380, 380);
    }
    g.globalCompositeOperation = "source-over";
    // Piso del salón y alfombra de la zona de mesas
    g.fillStyle = "#120709"; g.fillRect(P.x1, P.y1, P.x2 - P.x1, P.y2 - P.y1);
    g.fillStyle = "#190a0e"; g.fillRect(Zm.x1, Zm.y1, Zm.x2 - Zm.x1, Zm.y2 - Zm.y1);
    // Pista: baldosas de discoteca con borde de neón
    const tile = 40;
    for (let y = pi.y1, f = 0; y < pi.y2; y += tile, f++) for (let x = pi.x1, cc = 0; x < pi.x2; x += tile, cc++) {
      g.fillStyle = (f + cc) % 2 ? "#1d0a10" : "#130609"; g.fillRect(x, y, Math.min(tile, pi.x2 - x), Math.min(tile, pi.y2 - y));
    }
    g.strokeStyle = "rgba(255,36,64,.22)"; g.lineWidth = 1.2;
    for (let x = pi.x1; x <= pi.x2; x += tile) { g.beginPath(); g.moveTo(x, pi.y1); g.lineTo(x, pi.y2); g.stroke(); }
    for (let y = pi.y1; y <= pi.y2; y += tile) { g.beginPath(); g.moveTo(pi.x1, y); g.lineTo(pi.x2, y); g.stroke(); }
    for (const [a, lw] of [[.12, 26], [.25, 14], [1, 4]]) { g.strokeStyle = `rgba(255,36,64,${a})`; g.lineWidth = lw; g.strokeRect(pi.x1, pi.y1, pi.x2 - pi.x1, pi.y2 - pi.y1); }
    // Pasillo central: alfombra roja con bordes dorados
    const gp = g.createLinearGradient(pa.x1, 0, pa.x2, 0);
    gp.addColorStop(0, "#4c0412"); gp.addColorStop(.5, "#7a0a1e"); gp.addColorStop(1, "#4c0412");
    g.fillStyle = gp; g.fillRect(pa.x1 + 4, pa.y1, pa.x2 - pa.x1 - 8, pa.y2 - pa.y1);
    g.fillStyle = "#e9b44c"; g.fillRect(pa.x1 + 4, pa.y1, 2, pa.y2 - pa.y1); g.fillRect(pa.x2 - 6, pa.y1, 2, pa.y2 - pa.y1);
    // Alfombra roja del túnel, desde el estacionamiento hasta la pista
    const iy = cfg.entrada.inicio[1] - 20;
    g.fillStyle = "#6a0819"; g.fillRect(T.x - T.ancho / 2 + 8, iy, T.ancho - 16, T.y2 - iy + 20);
    // Alfombra de la zona de mesas con un dibujo de rombos sutil (un patrón chico que se repite)
    {
      const [pc, pg] = lienzo(24, 24);
      pg.strokeStyle = "rgba(233,180,76,.07)"; pg.lineWidth = 1.2;
      pg.beginPath(); pg.moveTo(12, 0); pg.lineTo(24, 12); pg.lineTo(12, 24); pg.lineTo(0, 12); pg.closePath(); pg.stroke();
      pg.fillStyle = "rgba(233,180,76,.08)"; pg.fillRect(11, 11, 2, 2);
      g.fillStyle = g.createPattern(pc, "repeat");
      g.fillRect(Zm.x1, Zm.y1, pa.x1 - Zm.x1, Zm.y2 - Zm.y1); g.fillRect(pa.x2, Zm.y1, Zm.x2 - pa.x2, Zm.y2 - Zm.y1);
    }
    // Sombras suaves pintadas en el piso (no cuestan nada al moverse): debajo de cada mesa con sus sillas
    for (const m of salon.mesas) {
      const sg = g.createRadialGradient(m.x, m.y + 2, m.r * .6, m.x, m.y + 2, m.r * 1.75);
      sg.addColorStop(0, "rgba(0,0,0,.55)"); sg.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = sg; g.fillRect(m.x - m.r * 1.8, m.y - m.r * 1.8, m.r * 3.6, m.r * 3.6);
    }
    // ...debajo de las zonas (escenario, barra, baños, etc.)
    for (const z of cfg.zonas) {
      g.save();
      if (z.angulo != null) { g.translate(z.cx, z.cy); g.rotate(z.angulo * Math.PI / 180); }
      const [x1, y1, x2, y2] = z.angulo != null ? [-z.largo / 2, -z.ancho / 2, z.largo / 2, z.ancho / 2] : [z.x1, z.y1, z.x2, z.y2];
      for (let i = 0; i < 4; i++) { const m2 = 4 + i * 5; g.fillStyle = `rgba(0,0,0,${.16 - i * .03})`; g.fillRect(x1 - m2, y1 - m2 + 4, x2 - x1 + m2 * 2, y2 - y1 + m2 * 2); }
      g.restore();
    }
    // ...y contra las paredes, por dentro (da profundidad)
    for (const [ax, ay, bx, by, x, y, w, h] of [
      [P.x1, 0, P.x1 + 40, 0, P.x1, P.y1, 40, P.y2 - P.y1], [P.x2, 0, P.x2 - 40, 0, P.x2 - 40, P.y1, 40, P.y2 - P.y1],
      [0, P.y1, 0, P.y1 + 40, P.x1, P.y1, P.x2 - P.x1, 40], [0, P.y2, 0, P.y2 - 40, P.x1, P.y2 - 40, P.x2 - P.x1, 40]]) {
      const lg = g.createLinearGradient(ax, ay, bx, by); lg.addColorStop(0, "rgba(0,0,0,.5)"); lg.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = lg; g.fillRect(x, y, w, h);
    }
    const piso = new THREE.Mesh(new THREE.PlaneGeometry((FX1 - FX0) * S, (FY1 - FY0) * S), new THREE.MeshBasicMaterial({ map: textura(c) }));
    piso.rotation.x = -Math.PI / 2; piso.position.set(X((FX0 + FX1) / 2), 0, Z((FY0 + FY1) / 2));
    scene.add(piso);
  }

  await ceder();
  // ---------- PAREDES bajas, sin techo, con una línea de neón arriba ----------
  {
    const e = 5, h = P.alto_m, pared = mat(0x1d0b10), mt = T.ancho / 2;
    const tramos = [[P.x1, P.y1 - e, T.x - mt, P.y1 + e], [T.x + mt, P.y1 - e, P.x2, P.y1 + e], [P.x1, P.y2 - e, P.x2, P.y2 + e],
      [P.x1 - e, P.y1, P.x1 + e, P.y2], [P.x2 - e, P.y1, P.x2 + e, P.y2]];
    for (const [a, b, c2, d] of tramos) {
      caja(a, b, c2, d, h, 0, { material: pared, borde: false });
      caja(a, b, c2, d, .06, 0, { y0: h, material: neon, borde: false });
    }
  }

  await ceder();
  // ---------- ZONAS (escenario, barra, baños...) ----------
  const carteles = [], haces = [];
  let pantallaLienzo = null, pantallaTex = null;   // la pantalla del escenario (se redibuja por familia)
  for (const z of cfg.zonas) {
    let tope = z.alto_m;
    if (z.tipo === "escenario") {
      caja(z.x1, z.y1, z.x2, z.y2, z.alto_m, 0x24090f);
      caja(z.x1, z.y2 - 2, z.x2, z.y2 + 1, .08, 0, { y0: z.alto_m - .08, material: neon, borde: false });
      // Pantalla con el logo de la promo
      const w = (z.x2 - z.x1) * S * .72, hP = w * .42, yP = z.alto_m + .4 + hP / 2;
      const pantalla = new THREE.Mesh(new THREE.PlaneGeometry(w, hP), new THREE.MeshBasicMaterial({ map: texturaPantalla() }));
      pantalla.position.set(X((z.x1 + z.x2) / 2), yP, Z(z.y1) + .25);
      scene.add(pantalla);
      const marco = new THREE.Mesh(new THREE.BoxGeometry(w + .3, hP + .3, .2), mat(0x0c0406));
      marco.position.copy(pantalla.position).add(new THREE.Vector3(0, 0, -.12)); scene.add(marco);
      // Parlantes
      for (const lx of [z.x1 + 14, z.x2 - 14]) caja(lx - 10, z.y1 + 4, lx + 10, z.y1 + 24, 2.6, 0x0d0507, { y0: z.alto_m });
      // Haces de luz que se mueven despacio (conos aditivos, muy livianos)
      crearHaces(z, yP + hP / 2 + .6);
      // Estructura de luces: dos columnas y una viga reticulada con reflectores colgando
      {
        const hT = yP + hP / 2 + .9, xa = X(z.x1 + 6), xb = X(z.x2 - 6), zt = Z(z.y1) + 1.4, matT = mat(0x3a3a42);
        for (const xx of [xa, xb]) { const col = new THREE.Mesh(new THREE.BoxGeometry(.3, hT - z.alto_m, .3), matT); col.position.set(xx, (hT + z.alto_m) / 2, zt); scene.add(col); }
        for (const dy of [-.14, .14]) { const viga = new THREE.Mesh(new THREE.BoxGeometry(xb - xa + .3, .06, .3), matT); viga.position.set((xa + xb) / 2, hT + dy, zt); scene.add(viga); }
        const nF = Math.round((xb - xa) / 1.6), cuerpoF = new THREE.InstancedMesh(new THREE.CylinderGeometry(.16, .2, .38, 10), mat(0x15151a), nF);
        const lente = new THREE.InstancedMesh(new THREE.CircleGeometry(.15, 12), new THREE.MeshBasicMaterial({ color: 0xffffff }), nF);
        const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), uno = new THREE.Vector3(1, 1, 1), c = new THREE.Color();
        for (let i = 0; i < nF; i++) {
          const xx = xa + (xb - xa) * (i + .5) / nF;
          q.setFromEuler(e.set(.55, 0, 0)); m4.compose(new THREE.Vector3(xx, hT - .34, zt + .05), q, uno); cuerpoF.setMatrixAt(i, m4);
          q.setFromEuler(e.set(.55 - Math.PI / 2 + Math.PI, 0, 0)); m4.compose(new THREE.Vector3(xx, hT - .5, zt + .16), q, uno); lente.setMatrixAt(i, m4);
          lente.setColorAt(i, c.set(i % 2 ? 0xff2440 : 0xfff1e6));
        }
        scene.add(cuerpoF, lente);
      }
      tope = yP + hP / 2;
    } else if (z.tipo === "fotos") {
      caja(z.x1, z.y1, z.x2, z.y1 + 6, z.alto_m, 0x2a0b13);
      const aro = new THREE.Mesh(new THREE.TorusGeometry(.55, .06, 8, 32), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      aro.position.set(X((z.x1 + z.x2) / 2), 1.5, Z(z.y2) - .2); scene.add(aro);
      const h2 = halo(2.2, .5); h2.position.copy(aro.position); scene.add(h2);
    } else if (z.tipo === "barra") {
      const a = z.angulo * Math.PI / 180, g = new THREE.Group();
      g.position.set(X(z.cx), 0, Z(z.cy)); g.rotation.y = -a; scene.add(g);
      const L = z.largo * S, A = z.ancho * S;
      const cuerpo = new THREE.Mesh(new THREE.BoxGeometry(L, z.alto_m, A * .45), mat(0x2b0f16));
      cuerpo.position.set(0, z.alto_m / 2, A * .2); g.add(cuerpo);
      cuerpo.add(new THREE.LineSegments(new THREE.EdgesGeometry(cuerpo.geometry), bordeMat));
      const tira = new THREE.Mesh(new THREE.BoxGeometry(L, .06, .06), neon); tira.position.set(0, z.alto_m - .05, A * .43); g.add(tira);
      const estante = new THREE.Mesh(new THREE.BoxGeometry(L, 2.4, .3), mat(0x16070b)); estante.position.set(0, 1.2, -A * .4); g.add(estante);
      const tira2 = new THREE.Mesh(new THREE.BoxGeometry(L, .05, .05), neon); tira2.position.set(0, 1.6, -A * .4 + .17); g.add(tira2);
      tope = 2.4;
    } else if (z.tipo === "carro") {
      caja(z.x1, z.y1, z.x2, z.y2, 1.1, 0x2b0f16);
      caja(z.x1 - 4, z.y1 - 4, z.x2 + 4, z.y2 + 4, .12, 0, { y0: 2.3, material: mat(0xc3001b) });
      tope = 2.4;
    } else if (z.tipo === "mesa-larga") {
      const dorada = z.id === "egresados";
      caja(z.x1, z.y1, z.x2, z.y2, z.alto_m, dorada ? 0x3d1419 : 0x2d1217);
      if (dorada) caja(z.x1, z.y1, z.x2, z.y2, .03, 0, { y0: z.alto_m, material: new THREE.MeshBasicMaterial({ color: 0xe9b44c }), borde: false });
    } else {
      caja(z.x1, z.y1, z.x2, z.y2, z.alto_m, 0x1f0d13);
    }
    const [cx, cy] = z.cx != null ? [z.cx, z.cy] : [(z.x1 + z.x2) / 2, (z.y1 + z.y2) / 2];
    carteles.push(cartel(z.nombre, X(cx), tope + 1.6, Z(cy), z.id === "egresados" ? .85 : 1));
  }
  carteles.push(cartel(cfg.pista.nombre, X((cfg.pista.x1 + cfg.pista.x2) / 2), 2.2, Z((cfg.pista.y1 + cfg.pista.y2) / 2), 1.3));
  carteles.push(cartel(cfg.pasillo.nombre, X((cfg.pasillo.x1 + cfg.pasillo.x2) / 2), 1.8, Z(cfg.pasillo.y2) - 1.5, .75));
  {
    const E = cfg.estacionamiento;
    carteles.push(cartel(E.nombre, X(E.x2 - 90), 3, Z(E.y1 + 40), 1));
    carteles.push(cartel(E.ruta, X(E.x1 + 140), 1.6, Z(E.y1 - 70), .9, true));
  }
  const cartelera = carteleraBienvenida(), lamparitas = cartelera.luces;
  carteles.push(cartel("ENTRADA", X(T.x), T.alto_m + 7.5, Z(T.y1), .8));

  await ceder();
  // ---------- TÚNEL de arcos con luces LED rojas que corren ----------
  const tunel = (() => {
    const R = T.ancho / 2 * S, piernas = T.alto_m - R, pts = [];
    pts.push(new THREE.Vector3(-R, 0, 0), new THREE.Vector3(-R, piernas, 0));
    for (let i = 1; i < 16; i++) { const a = Math.PI - Math.PI * i / 16; pts.push(new THREE.Vector3(Math.cos(a) * R, piernas + Math.sin(a) * R, 0)); }
    pts.push(new THREE.Vector3(R, piernas, 0), new THREE.Vector3(R, 0, 0));
    const curva = new THREE.CatmullRomCurve3(pts, false, "catmullrom", .1);
    const n = T.arcos, z1 = Z(T.y1), z2 = Z(T.y2);
    const arco = new THREE.InstancedMesh(new THREE.TubeGeometry(curva, 48, .07, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), n);
    const brilloArco = new THREE.InstancedMesh(new THREE.TubeGeometry(curva, 32, .17, 6), aditivo({ color: 0xffffff, opacity: .22 }), n);
    const m4 = new THREE.Matrix4(), col = new THREE.Color();
    for (let i = 0; i < n; i++) {
      m4.makeTranslation(X(T.x), 0, z1 + (z2 - z1) * i / (n - 1));
      arco.setMatrixAt(i, m4); brilloArco.setMatrixAt(i, m4);
      arco.setColorAt(i, col.set(ROJO)); brilloArco.setColorAt(i, col);
    }
    scene.add(arco, brilloArco);
    // Barandas bajas a los costados, con tira LED en la base
    const mt = T.ancho / 2;
    for (const s of [-1, 1]) {
      caja(T.x + s * mt - 3, T.y1, T.x + s * mt + 3, T.y2, 1, 0x150609, { borde: false });
      caja(T.x + s * (mt - 5) - 1.5, T.y1, T.x + s * (mt - 5) + 1.5, T.y2, .05, 0, { material: neon, borde: false });
    }
    const resplandor = new THREE.Mesh(new THREE.PlaneGeometry(T.ancho * S, (T.y2 - T.y1) * S), aditivo({ color: ROJO, opacity: .18 }));
    resplandor.rotation.x = -Math.PI / 2; resplandor.position.set(X(T.x), .02, (z1 + z2) / 2); scene.add(resplandor);
    return { animar(t) {   // la luz "corre" hacia adentro del salón
      for (let i = 0; i < n; i++) {
        const v = .25 + .75 * Math.pow(.5 + .5 * Math.sin(t * 5 - i * .75), 3);
        col.setRGB(v, .05 * v * v, .1 * v * v);
        arco.setColorAt(i, col); brilloArco.setColorAt(i, col);
      }
      arco.instanceColor.needsUpdate = brilloArco.instanceColor.needsUpdate = true;
    } };
  })();

  await ceder();
  // ---------- AUTOS en el estacionamiento (2 objetos para todos) ----------
  {
    const E = cfg.estacionamiento, lugares = [];
    for (const [fy, dir] of [[E.y1 + 65, 1], [E.y1 + 275, -1]]) for (let x = E.x1 + 48; x <= E.x2 - 30; x += 56) if ((x * 7 + fy) % 5 > 1 && Math.abs(x - T.x) > 80) lugares.push([x, fy, dir]);   // el carril hacia el túnel queda libre
    const cuerpo = new THREE.InstancedMesh(new THREE.BoxGeometry(1.8, .7, 4.2), mat(0xffffff), lugares.length);
    const cabina = new THREE.InstancedMesh(new THREE.BoxGeometry(1.6, .55, 2.1), mat(0xffffff), lugares.length);
    const m4 = new THREE.Matrix4(), c = new THREE.Color(), tonos = [0x2a2a30, 0x3a3d44, 0x15151a, 0x5a0a14, 0x8c8f96, 0x1c2433];
    const base4 = new THREE.Matrix4(), off = new THREE.Matrix4();
    lugares.forEach(([x, y], i) => {
      // en la tierra cada uno estaciona como puede: un poco corridos y torcidos
      const giro = Math.sin(i * 12.9) * .28, ox = Math.sin(i * 7.3) * 8, oy = Math.cos(i * 5.1) * 10;
      base4.makeRotationY(giro).setPosition(X(x + ox), 0, Z(y + oy));
      cuerpo.setMatrixAt(i, m4.multiplyMatrices(base4, off.makeTranslation(0, .55, 0)));
      cabina.setMatrixAt(i, m4.multiplyMatrices(base4, off.makeTranslation(0, 1.15, .2)));
      c.set(tonos[i % tonos.length]); cuerpo.setColorAt(i, c); cabina.setColorAt(i, c.multiplyScalar(.6));
    });
    scene.add(cuerpo, cabina);
    // Postes de luz: un solo objeto para todos + un brillo cálido arriba de cada uno
    const palo = new THREE.InstancedMesh(new THREE.CylinderGeometry(.09, .12, 7, 6), mat(0x2a2a2e), postes.length);
    postes.forEach(([x, y], i) => { palo.setMatrixAt(i, m4.makeTranslation(X(x), 3.5, Z(y))); });
    scene.add(palo);
    for (const [x, y] of postes) {
      const foco = new THREE.Mesh(new THREE.BoxGeometry(.7, .18, .35), new THREE.MeshBasicMaterial({ color: 0xffe2b0 }));
      foco.position.set(X(x), 7, Z(y)); scene.add(foco);
      const h = halo(4, .5); h.material.color.set(0xffc27a); h.position.set(X(x), 6.9, Z(y)); scene.add(h);
    }
  }

  await ceder();
  // ---------- LAS 153 MESAS: un solo InstancedMesh ----------
  const ALTO_MESA = .78, rMesa = salon.mesas[0].r * S;
  const geoMesa = new THREE.CylinderGeometry(rMesa, rMesa * 1.05, ALTO_MESA, 22);
  const mesas = new THREE.InstancedMesh(geoMesa, mat(0xffffff), salon.mesas.length);
  {
    const m4 = new THREE.Matrix4();
    salon.mesas.forEach((m, i) => { m4.makeTranslation(X(m.x), ALTO_MESA / 2, Z(m.y)); mesas.setMatrixAt(i, m4); });
    scene.add(mesas);
  }
  const geoAro = new THREE.TorusGeometry(rMesa * 1.02, .045, 6, 40); geoAro.rotateX(Math.PI / 2);
  const matAroOn = new THREE.MeshBasicMaterial({ color: 0xffe0e5 });
  const aros = new THREE.InstancedMesh(geoAro, new THREE.MeshBasicMaterial({ color: 0xff2440, transparent: true, opacity: .55 }), salon.mesas.length);
  {
    const m4 = new THREE.Matrix4();
    salon.mesas.forEach((m, i) => { m4.makeTranslation(X(m.x), ALTO_MESA + .01, Z(m.y)); aros.setMatrixAt(i, m4); });
    scene.add(aros);
  }
  // Sillas doradas alrededor de cada mesa: 8 por mesa, en diagonal para no chocar con las vecinas.
  // Asiento y respaldo son dos InstancedMesh (2 dibujos para las 1.224 sillas).
  {
    const n = salon.mesas.length * 8, matSilla = mat(0x3e2f1c);
    const geoAsiento = new THREE.BoxGeometry(.36, .06, .34); geoAsiento.translate(0, .45, 0);
    const geoRespaldo = new THREE.BoxGeometry(.36, .42, .05); geoRespaldo.translate(0, .68, .17);
    const asientos = new THREE.InstancedMesh(geoAsiento, matSilla, n), respaldos = new THREE.InstancedMesh(geoRespaldo, matSilla, n);
    const m4 = new THREE.Matrix4(); let i = 0;
    for (const m of salon.mesas) for (let k = 0; k < 8; k++, i++) {
      const a = Math.PI / 8 + k * Math.PI / 4, d = rMesa + .24;
      m4.makeRotationY(Math.PI / 2 - a).setPosition(X(m.x) + Math.cos(a) * d, 0, Z(m.y) + Math.sin(a) * d);
      asientos.setMatrixAt(i, m4); respaldos.setMatrixAt(i, m4);
    }
    scene.add(asientos, respaldos);
  }
  // Luz cálida que cae sobre el salón (le da volumen a mesas y sillas)
  { const sol = new THREE.DirectionalLight(0xffd9b8, .7); sol.position.set(-20, 40, 25); scene.add(sol); }
  const colorMesa = new THREE.Color(0x4a1d25), colorApagada = new THREE.Color(0x26100f);
  function pintarMesas(apagar) {
    for (let i = 0; i < salon.mesas.length; i++) mesas.setColorAt(i, apagar ? colorApagada : colorMesa);
    mesas.instanceColor.needsUpdate = true;
    numeros.material.opacity = apagar ? .55 : .9;
    aros.material.opacity = apagar ? .22 : .55;
  }

  // Números de TODAS las mesas en una sola textura, apoyada sobre las mesas
  const numeros = (() => {
    const xs = salon.mesas.map(m => m.x), ys = salon.mesas.map(m => m.y), mg = 30;
    const x0 = Math.min(...xs) - mg, x1 = Math.max(...xs) + mg, y0 = Math.min(...ys) - mg, y1 = Math.max(...ys) + mg;
    const k = Math.min(2048 / (x1 - x0), 2048 / (y1 - y0), 2.4);
    const [c, g] = lienzo(Math.round((x1 - x0) * k), Math.round((y1 - y0) * k));
    // giro = 0, 1, 2 o 3 cuartos de vuelta: los números se dibujan derechos para quien mira desde ese lado
    const dibujar = giro => {
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height);
      g.textAlign = "center"; g.textBaseline = "middle"; g.font = `italic 900 ${Math.round(19 * k)}px Saira, Arial Black, sans-serif`;
      g.lineWidth = 3 * k; g.strokeStyle = "rgba(120,0,20,.85)"; g.fillStyle = "#fff"; g.lineJoin = "round";
      for (const m of salon.mesas) {
        g.setTransform(1, 0, 0, 1, (m.x - x0) * k, (m.y - y0) * k); g.rotate(-giro * Math.PI / 2);
        g.strokeText(String(m.numero), 0, k); g.fillText(String(m.numero), 0, k);
      }
    };
    dibujar(0);
    const tex = textura(c);
    const plano = new THREE.Mesh(new THREE.PlaneGeometry((x1 - x0) * S, (y1 - y0) * S),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: .9 }));
    // Se llama en cada cuadro con el ángulo de la cámara; solo redibuja cuando cambia de lado (con margen, sin parpadeo)
    let giroActual = 0;
    plano.userData.orientar = angulo => {
      const cuarto = angulo / (Math.PI / 2), dif = Math.abs(((cuarto - giroActual) % 4 + 6) % 4 - 2);
      if (dif < .62) return;   // todavía cerca del lado actual (margen para que no parpadee)
      giroActual = ((Math.round(cuarto) % 4) + 4) % 4; dibujar(giroActual); tex.needsUpdate = true;
    };
    plano.rotation.x = -Math.PI / 2; plano.position.set(X((x0 + x1) / 2), ALTO_MESA + .015, Z((y0 + y1) / 2));
    scene.add(plano); return plano;
  })();

  await ceder();
  // ---------- MESA DESTACADA: color neón que late + halo + pin flotante ----------
  const destacadas = [];   // un objeto por mesa resaltada (máximo 4 por familia)
  const pin = new THREE.Group();
  {
    const cono = new THREE.Mesh(new THREE.ConeGeometry(.42, 1.2, 20), new THREE.MeshBasicMaterial({ color: ROJO }));
    cono.rotation.x = Math.PI; cono.position.y = .6;
    const bola = new THREE.Mesh(new THREE.SphereGeometry(.55, 20, 14), new THREE.MeshBasicMaterial({ color: ROJO }));
    bola.position.y = 1.35;
    const centro = new THREE.Mesh(new THREE.SphereGeometry(.24, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    centro.position.set(0, 1.38, .38);
    const h = halo(3.4, .9); h.position.y = 1.2;
    pin.add(cono, bola, centro, h);
    pin.visible = false; scene.add(pin);
  }
  let etiquetaPin = null;
  const onda = new THREE.Mesh(new THREE.RingGeometry(1, 1.12, 48), aditivo({ color: ROJO, side: THREE.DoubleSide }));
  onda.rotation.x = -Math.PI / 2; onda.visible = false; scene.add(onda);
  const centroMesa = new THREE.Vector3();

  function destacar(lista) {
    destacadas.forEach(d => { scene.remove(d.mesa, d.halo, d.aro); d.mesa.material.dispose(); });
    destacadas.length = 0;
    if (etiquetaPin) { pin.remove(etiquetaPin.sprite); etiquetaPin.sprite.material.map.dispose(); etiquetaPin.sprite.material.dispose(); etiquetaPin = null; }
    pintarMesas(lista.length > 0);
    if (!lista.length) { pin.visible = onda.visible = false; return; }
    centroMesa.set(0, 0, 0);
    for (const m of lista) {
      const malla = new THREE.Mesh(geoMesa, new THREE.MeshLambertMaterial({ color: 0x7a0016, emissive: ROJO }));
      malla.scale.set(1.05, 1.012, 1.05); malla.position.set(X(m.x), ALTO_MESA * 1.012 / 2, Z(m.y));   // apenas más alta: no se pisa con la mesa de abajo
      const h = halo(rMesa * 4.2, .6); h.position.set(X(m.x), ALTO_MESA + .1, Z(m.y));
      const aro = new THREE.Mesh(geoAro, matAroOn); aro.position.set(X(m.x), ALTO_MESA + .01, Z(m.y));
      scene.add(malla, h, aro); destacadas.push({ mesa: malla, halo: h, aro });
      centroMesa.add(malla.position);
    }
    centroMesa.divideScalar(lista.length).setY(0);
    const n = lista.map(m => m.numero);
    etiquetaPin = cartel(textoMesas(n), 0, 2.9, 0, 1.25, false, true);
    scene.remove(etiquetaPin.sprite); pin.add(etiquetaPin.sprite);
    carteles.pop();   // la etiqueta del pin se escala aparte
    pin.position.copy(centroMesa); pin.visible = true;
    onda.position.set(centroMesa.x, .03, centroMesa.z); onda.visible = true;
  }

  await ceder();
  // ---------- RECORRIDO: cinta luminosa con flechas que avanzan ----------
  let ruta = null;
  const caminante = new THREE.Group();
  {
    const bola = new THREE.Mesh(new THREE.SphereGeometry(.32, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    bola.position.y = .55;
    const h = halo(2.6, 1); h.position.y = .55;
    const aro = new THREE.Mesh(new THREE.RingGeometry(.45, .6, 32), aditivo({ color: ROJO, side: THREE.DoubleSide }));
    aro.rotation.x = -Math.PI / 2; aro.position.y = .04;
    caminante.add(bola, h, aro); caminante.visible = false; scene.add(caminante);
  }
  const matCinta = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uTiempo: { value: 0 }, uRevelado: { value: 0 }, uColor: { value: new THREE.Color(ROJO) } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform float uTiempo, uRevelado; uniform vec3 uColor; varying vec2 vUv;
      void main(){
        float a = abs(vUv.y - .5) * 2.;                       // 0 en el centro, 1 en el borde
        float nucleo = 1. - smoothstep(.10, .30, a);
        float halo = pow(1. - a, 2.) * .5;
        float f = fract((vUv.x - a * .5 - uTiempo * 2.4) / 1.6);  // flechas ">" que avanzan
        float flecha = smoothstep(.0, .05, f) * (1. - smoothstep(.2, .28, f)) * (1. - smoothstep(.7, 1., a));
        float corte = 1. - smoothstep(uRevelado - .8, uRevelado, vUv.x);   // la línea se dibuja a medida que avanza
        vec3 c = uColor * (halo + nucleo * .9) + vec3(1., .82, .86) * flecha;
        gl_FragColor = vec4(c * corte, 1.);
      }`,
  });

  function ponerRuta(puntosPx) {
    if (ruta) { scene.remove(ruta.malla); ruta.malla.geometry.dispose(); ruta = null; }
    caminante.visible = false;
    if (!puntosPx || puntosPx.length < 2) return;
    const px = puntosPx.map(([x, y]) => X(x)), pz = puntosPx.map(([x, y]) => Z(y));
    const acum = [0];
    for (let i = 1; i < px.length; i++) acum.push(acum[i - 1] + Math.hypot(px[i] - px[i - 1], pz[i] - pz[i - 1]));
    const largo = acum.at(-1);
    // Punto a "d" metros del inicio (sigue derecho si se pasa del principio o del final)
    const puntoEn = (d, v = new THREE.Vector3()) => {
      if (d <= 0) { const l = acum[1] || 1; return v.set(px[0] + (px[1] - px[0]) / l * d, 0, pz[0] + (pz[1] - pz[0]) / l * d); }
      if (d >= largo) { const n = px.length - 1, l = (acum[n] - acum[n - 1]) || 1; return v.set(px[n] + (px[n] - px[n - 1]) / l * (d - largo), 0, pz[n] + (pz[n] - pz[n - 1]) / l * (d - largo)); }
      let lo = 0, hi = acum.length - 1;
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (acum[mid] <= d) lo = mid; else hi = mid; }
      const t = (d - acum[lo]) / ((acum[hi] - acum[lo]) || 1);
      return v.set(px[lo] + (px[hi] - px[lo]) * t, 0, pz[lo] + (pz[hi] - pz[lo]) * t);
    };
    // Cinta: un punto cada 25 cm, con ancho de 70 cm
    const pasos = Math.max(2, Math.ceil(largo / .25)), pos = [], uv = [], idx = [], a = new THREE.Vector3(), b = new THREE.Vector3(), p = new THREE.Vector3();
    for (let i = 0; i <= pasos; i++) {
      const d = largo * i / pasos;
      puntoEn(d, p); puntoEn(Math.min(largo, d + .3), a); puntoEn(Math.max(0, d - .3), b);
      let tx = a.x - b.x, tz = a.z - b.z; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      const w = .38;
      pos.push(p.x - tz * w, .04, p.z + tx * w, p.x + tz * w, .04, p.z - tx * w);
      uv.push(d, 0, d, 1);
      if (i < pasos) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    const malla = new THREE.Mesh(geo, matCinta); malla.frustumCulled = false; malla.renderOrder = 2;
    scene.add(malla);
    // Metros de túnel: ahí la cámara va bajita, después se eleva
    const metrosTunel = (T.y2 - cfg.entrada.inicio[1]) * S;
    ruta = { malla, largo, puntoEn, metrosTunel };
  }

  await ceder();
  // ---------- CARTELES flotantes (sprites con texto dibujado) ----------
  function cartel(texto, x, y, z, tam = 1, suelo = false, grande = false) {
    const fs = 64, [c0, g0] = lienzo(8, 8);
    g0.font = `italic 900 ${fs}px Saira, Arial Black, sans-serif`;
    const w = Math.ceil(g0.measureText(texto).width) + fs * 1.1, h = Math.round(fs * 1.55);
    const [c, g] = lienzo(w + 24, h + 24);
    g.translate(12, 12);
    g.beginPath(); if (g.roundRect) g.roundRect(2, 2, w - 4, h - 4, h / 2); else g.rect(2, 2, w - 4, h - 4);
    // brillo de neón con trazos anchos y transparentes (mucho más rápido que una sombra difuminada)
    g.strokeStyle = "rgba(255,36,64,.18)"; g.lineWidth = 20; g.stroke(); g.strokeStyle = "rgba(255,36,64,.35)"; g.lineWidth = 11; g.stroke();
    g.fillStyle = grande ? "rgba(255,36,64,.95)" : suelo ? "rgba(30,26,10,.82)" : "rgba(10,3,5,.82)";
    g.strokeStyle = grande ? "#ffd0d6" : suelo ? "#c9a227" : "#ff2440"; g.lineWidth = 4; g.fill(); g.stroke();
    g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "middle";
    g.font = `italic 900 ${fs}px Saira, Arial Black, sans-serif`; g.fillText(texto, w / 2, h / 2 + 3);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: textura(c), transparent: true, depthWrite: false, fog: false }));
    s.position.set(x, y, z); s.renderOrder = 5; scene.add(s);
    const item = { sprite: s, base: tam * 1.3, aspecto: c.width / c.height };
    carteles.push(item);
    return item;
  }
  // Mantiene los carteles legibles: de lejos crecen un poco, de cerca se achican
  const tmp = new THREE.Vector3();
  function escalarCarteles() {
    for (const c of carteles) {
      const d = camera.position.distanceTo(c.sprite.getWorldPosition(tmp));
      const s = c.base * THREE.MathUtils.clamp(d / 32, .35, 2.1);
      c.sprite.scale.set(s * c.aspecto, s, 1);
    }
    if (etiquetaPin) {
      const d = camera.position.distanceTo(pin.position), s = etiquetaPin.base * THREE.MathUtils.clamp(d / 26, .4, 2.6);
      etiquetaPin.sprite.scale.set(s * etiquetaPin.aspecto, s, 1);
    }
  }

  // Pantalla del escenario: logo de la promo y, cuando hay familia, su saludo personal
  function texturaPantalla() {
    pantallaLienzo = lienzo(1024, 430);
    pantallaTex = textura(pantallaLienzo[0]);
    dibujarPantalla(null, null);
    return pantallaTex;
  }
  function dibujarPantalla(nombre, mesasTxt) {
    const g = pantallaLienzo[1];
    const gr = g.createLinearGradient(0, 0, 0, 430); gr.addColorStop(0, "#1a0308"); gr.addColorStop(1, "#050102");
    g.fillStyle = gr; g.fillRect(0, 0, 1024, 430);
    const rg = g.createRadialGradient(512, 175, 20, 512, 175, 420); rg.addColorStop(0, "rgba(255,36,64,.35)"); rg.addColorStop(1, "rgba(255,36,64,0)");
    g.fillStyle = rg; g.fillRect(0, 0, 1024, 430);
    g.textAlign = "center"; g.textBaseline = "middle";
    const logo = document.querySelector("img.logo"), hayLogo = logo && logo.complete && logo.naturalWidth;
    if (!nombre) {
      if (hayLogo) { const w = 860, h = w * logo.naturalHeight / logo.naturalWidth; g.drawImage(logo, (1024 - w) / 2, 175 - h / 2, w, h); }
      else { g.font = "italic 900 170px Saira, Arial Black, sans-serif"; g.fillStyle = "#fff"; g.fillText("INDU 26", 512, 200); }
      g.font = "800 46px Archivo, Arial, sans-serif"; g.fillStyle = "#ffd0d7"; g.fillText("P R O M O   2 0 2 6", 512, 380);
    } else {
      if (hayLogo) { const w = 360, h = w * logo.naturalHeight / logo.naturalWidth; g.drawImage(logo, (1024 - w) / 2, 62 - h / 2, w, h); }
      g.fillStyle = "#ffd0d7"; g.font = "800 40px Archivo, Arial, sans-serif"; g.fillText("¡ B I E N V E N I D O S !", 512, 148);
      const txt = nombre.toUpperCase();
      ajustar(g, txt, 940, 104, t => `italic 900 ${t}px Saira, Arial Black, sans-serif`);
      g.lineJoin = "round"; g.strokeStyle = "rgba(255,36,64,.45)"; g.lineWidth = 14; g.strokeText(txt, 512, 248);
      g.fillStyle = "#fff"; g.fillText(txt, 512, 248);
      g.fillStyle = "#ff2440"; g.font = "italic 900 78px Saira, Arial Black, sans-serif"; g.fillText(mesasTxt || "", 512, 360);
    }
    pantallaTex.needsUpdate = true;
  }

  // Haces de luz desde arriba del escenario
  function crearHaces(z, altura) {
    const h = 15, geo = new THREE.ConeGeometry(2.8, h, 20, 1, true); geo.translate(0, -h / 2, 0);
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uColor: { value: new THREE.Color(ROJO) } },
      vertexShader: `varying float vA; void main(){ vA = 1. + position.y / ${h.toFixed(1)}; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
      fragmentShader: `uniform vec3 uColor; varying float vA; void main(){ gl_FragColor = vec4(uColor * pow(vA, 2.2) * .32, 1.); }`,
    });
    const blanco = m.clone(); blanco.uniforms = { uColor: { value: new THREE.Color(0xffd8de) } };
    for (const f of [.2, .5, .8]) {
      const g = new THREE.Group(); g.position.set(X(z.x1 + (z.x2 - z.x1) * f), altura, Z(z.y2) + .5);
      g.add(new THREE.Mesh(geo, f === .5 ? blanco : m)); scene.add(g); haces.push({ g, fase: f * 7 });
    }
  }

  await ceder();
  // ---------- CARTEL DE BIENVENIDA estilo Las Vegas, arriba del túnel ----------
  function carteleraBienvenida() {
    const W = 512, H = 400, [c, g] = lienzo(W, H), [cl, gl] = lienzo(W, H);
    // forma de rombo estirado
    const forma = (ctx, m = 0) => { ctx.beginPath(); ctx.moveTo(W / 2, 10 + m); ctx.lineTo(W - 10 - m, H / 2); ctx.lineTo(W / 2, H - 10 - m); ctx.lineTo(10 + m, H / 2); ctx.closePath(); };
    const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, "#3a0510"); gr.addColorStop(1, "#14030a");
    forma(g); g.fillStyle = gr; g.fill(); g.lineWidth = 10; g.strokeStyle = "#ff2440"; g.stroke();
    forma(g, 26); g.lineWidth = 3; g.strokeStyle = "#ffd0d7"; g.stroke();
    g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#ffd0d7";
    g.font = "800 30px Archivo, Arial, sans-serif"; g.fillText("BIENVENIDOS A LA", W / 2, 128);
    const cr = g.createLinearGradient(0, 150, 0, 250); cr.addColorStop(0, "#ffffff"); cr.addColorStop(.5, "#9a99a6"); cr.addColorStop(.62, "#e4e1e8"); cr.addColorStop(1, "#ffe1e6");
    g.font = "italic 900 104px Saira, Arial Black, sans-serif"; g.lineJoin = "round";
    g.strokeStyle = "rgba(255,36,64,.35)"; g.lineWidth = 16; g.strokeText("INDU", W / 2, 200); g.strokeStyle = "#ff2440"; g.lineWidth = 5; g.strokeText("INDU", W / 2, 200);
    g.fillStyle = cr; g.fillText("INDU", W / 2, 200);
    g.fillStyle = "#ff2440"; g.font = "italic 900 58px Saira, Arial Black, sans-serif"; g.fillText("2026", W / 2, 278);
    g.fillStyle = "#ffd0d7"; g.font = "800 20px Archivo, Arial, sans-serif"; g.fillText("PROMO · VEGAS NIGHT", W / 2, 322);
    // lamparitas del borde, en una capa aparte para hacerlas titilar
    const pts = [[W / 2, 24], [W - 24, H / 2], [W / 2, H - 24], [24, H / 2]];
    for (let lado = 0; lado < 4; lado++) {
      const [ax, ay] = pts[lado], [bx, by] = pts[(lado + 1) % 4];
      for (let i = 0; i < 12; i++) {
        const t2 = i / 12, x = ax + (bx - ax) * t2, y = ay + (by - ay) * t2;
        const rg = gl.createRadialGradient(x, y, 0, x, y, 12); rg.addColorStop(0, "rgba(255,255,255,1)"); rg.addColorStop(.35, "rgba(255,220,170,.9)"); rg.addColorStop(1, "rgba(255,120,60,0)");
        gl.fillStyle = rg; gl.fillRect(x - 12, y - 12, 24, 24);
      }
    }
    const ancho = 6.4, alto = ancho * H / W, y0 = T.alto_m + 1.45;
    const grupo = new THREE.Group(); grupo.position.set(X(T.x), y0 + alto / 2, Z(T.y1) - .2); grupo.rotation.set(-.12, Math.PI, 0, "YXZ"); scene.add(grupo);   // mira hacia el estacionamiento
    const geo = new THREE.PlaneGeometry(ancho, alto);
    grupo.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: textura(c), transparent: true, side: THREE.DoubleSide })));
    const luces = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: textura(cl), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    luces.position.z = .02; grupo.add(luces);
    const hb = halo(9, .35); hb.position.z = -.3; grupo.add(hb);
    // Letrero colgante con el nombre de la familia (se dibuja en cada búsqueda)
    const [cb, gb] = lienzo(1024, 150), texB = textura(cb);
    const letrero = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 7.2 * 150 / 1024), new THREE.MeshBasicMaterial({ map: texB, transparent: true, side: THREE.DoubleSide }));
    letrero.position.set(X(T.x), T.alto_m + .78, Z(T.y1) - .25); letrero.rotation.y = Math.PI; letrero.visible = false; scene.add(letrero);
    return { luces: luces.material, ponerNombre(nombre) {
      letrero.visible = !!nombre; if (!nombre) return;
      gb.clearRect(0, 0, 1024, 150);
      gb.beginPath(); gb.roundRect ? gb.roundRect(8, 8, 1008, 134, 30) : gb.rect(8, 8, 1008, 134);
      gb.strokeStyle = "rgba(255,36,64,.3)"; gb.lineWidth = 16; gb.stroke();
      gb.fillStyle = "rgba(14,3,6,.92)"; gb.fill(); gb.strokeStyle = "#ff2440"; gb.lineWidth = 5; gb.stroke();
      gb.textAlign = "center"; gb.textBaseline = "middle";
      gb.fillStyle = "#ffd0d7"; gb.font = "800 30px Archivo, Arial, sans-serif"; gb.fillText("B I E N V E N I D A   L A   F A M I L I A   D E", 512, 46);
      const txt = nombre.toUpperCase();
      ajustar(gb, txt, 940, 62, t => `italic 900 ${t}px Saira, Arial Black, sans-serif`);
      gb.fillStyle = "#fff"; gb.fillText(txt, 512, 102);
      texB.needsUpdate = true;
    } };
  }

  await ceder();
  // ---------- LUCES DE BOLICHE que recorren la pista (un solo plano, todo en la placa de video) ----------
  const lucesPista = (() => {
    const pi = cfg.pista, w = (pi.x2 - pi.x1) * S, d = (pi.y2 - pi.y1) * S;
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uT: { value: 0 }, uTam: { value: new THREE.Vector2(w, d) } },
      vertexShader: `varying vec2 vP; uniform vec2 uTam; void main(){ vP = (uv - .5) * uTam; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
      fragmentShader: `varying vec2 vP; uniform float uT; uniform vec2 uTam;
        void main(){
          vec3 c = vec3(0.);
          for (int i = 0; i < 5; i++) {
            float f = float(i);
            vec2 p = vec2(sin(uT * (.23 + f * .05) + f * 1.7), cos(uT * (.19 + f * .04) + f * 2.3)) * uTam * .38;
            float r = 3.2 + mod(f, 2.) * 1.4;
            float k = smoothstep(r, r * .2, length(vP - p));
            vec3 col = mod(f, 3.) < 1. ? vec3(1., .14, .25) : mod(f, 3.) < 2. ? vec3(1., .75, .8) : vec3(.85, .1, .5);
            c += col * k * .32;
          }
          gl_FragColor = vec4(c, 1.); }`,
    });
    const plano = new THREE.Mesh(new THREE.PlaneGeometry(w, d), m);
    plano.rotation.x = -Math.PI / 2; plano.position.set(X((pi.x1 + pi.x2) / 2), .025, Z((pi.y1 + pi.y2) / 2));
    scene.add(plano); return m;
  })();

  await ceder();
  // ---------- CENTROS DE MESA con lucecita (153 puntos, un solo objeto) ----------
  const velas = (() => {
    const n = salon.mesas.length, pos = new Float32Array(n * 3), fase = new Float32Array(n);
    salon.mesas.forEach((m, i) => { pos.set([X(m.x), ALTO_MESA + .32, Z(m.y)], i * 3); fase[i] = Math.random() * 6.28; });
    const base = new THREE.InstancedMesh(new THREE.CylinderGeometry(.07, .11, .3, 8), new THREE.MeshBasicMaterial({ color: 0xffc9a0 }), n);
    const m4 = new THREE.Matrix4();
    salon.mesas.forEach((m, i) => { m4.makeTranslation(X(m.x), ALTO_MESA + .15, Z(m.y)); base.setMatrixAt(i, m4); });
    scene.add(base);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.setAttribute("fase", new THREE.BufferAttribute(fase, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uT: { value: 0 }, uMapa: { value: brillo }, uPR: { value: pr }, uFuerza: { value: 1 } },
      vertexShader: `attribute float fase; uniform float uT, uPR; varying float vA;
        void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * mv;
          vA = .7 + .3 * sin(uT * 7. + fase) * sin(uT * 3.1 + fase * 2.);
          gl_PointSize = 70. * uPR / -mv.z; }`,
      fragmentShader: `uniform sampler2D uMapa; uniform float uFuerza; varying float vA;
        void main(){ vec4 t = texture2D(uMapa, gl_PointCoord); gl_FragColor = vec4(t.rgb * vec3(1., .78, .55), 1.) * t.a * vA * uFuerza * .9; }`,
    });
    const p = new THREE.Points(geo, mat); p.frustumCulled = false; scene.add(p);
    return mat;
  })();

  await ceder();
  // ---------- PAPELITOS cuando se llega a la mesa ----------
  const papelitos = (() => {
    const n = 240, vel3 = new Float32Array(n * 3), col = new Float32Array(n * 3), pos = new Float32Array(n * 3);
    const tonos = [[1, .14, .25], [1, 1, 1], [.95, .75, .3], [1, .55, .62]];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.283, v = 2 + Math.random() * 5;
      vel3.set([Math.cos(a) * v * .6, 6 + Math.random() * 7, Math.sin(a) * v * .6], i * 3);
      col.set(tonos[i % 4], i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.setAttribute("vel", new THREE.BufferAttribute(vel3, 3)); geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uEdad: { value: 99 }, uOrigen: { value: new THREE.Vector3() }, uPR: { value: pr } },
      vertexShader: `attribute vec3 vel; attribute vec3 color; uniform float uEdad, uPR; uniform vec3 uOrigen; varying vec3 vC; varying float vA;
        void main(){ float t = uEdad; vec3 p = uOrigen + vel * t + vec3(0., -9.8, 0.) * t * t * .5;
          p.y = max(p.y, .05); vC = color; vA = 1. - smoothstep(2.2, 3.4, t);
          vec4 mv = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * mv; gl_PointSize = 46. * uPR / -mv.z; }`,
      fragmentShader: `varying vec3 vC; varying float vA; void main(){ if (vA <= 0.) discard; gl_FragColor = vec4(vC, vA); }`,
    });
    const p = new THREE.Points(geo, mat); p.frustumCulled = false; p.visible = false; scene.add(p);
    return { mat, p, lanzar(o) { mat.uniforms.uOrigen.value.copy(o).setY(2.2); mat.uniforms.uEdad.value = 0; p.visible = true; },
      animar(dt) { if (!p.visible) return; mat.uniforms.uEdad.value += dt; if (mat.uniforms.uEdad.value > 3.5) p.visible = false; } };
  })();

  await ceder();
  // ---------- BOLA DE BOLICHE sobre la pista ----------
  const bola = new THREE.Mesh(new THREE.IcosahedronGeometry(.9, 1), new THREE.MeshLambertMaterial({ color: 0xd9d4dc, emissive: 0x3a0a12, flatShading: true }));
  {
    const pi = cfg.pista, bx = X((pi.x1 + pi.x2) / 2), bz = Z((pi.y1 + pi.y2) / 2);
    bola.position.set(bx, 13, bz); scene.add(bola);
    const hb = halo(5, .55); hb.position.copy(bola.position); scene.add(hb);
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(.02, .02, 4, 4), new THREE.MeshBasicMaterial({ color: 0x3a3a40 }));
    cable.position.set(bx, 15.4, bz); scene.add(cable);
  }

  await ceder();
  // ---------- BRILLITOS flotando en el salón ----------
  const brillitos = (() => {
    const n = 160, pos = new Float32Array(n * 3), fase = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      pos[i * 3] = (Math.random() - .5) * anchoSalon; pos[i * 3 + 1] = 1 + Math.random() * 9; pos[i * 3 + 2] = (Math.random() - .5) * largoSalon;
      fase[i] = Math.random() * 6.28;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.setAttribute("fase", new THREE.BufferAttribute(fase, 1));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uT: { value: 0 }, uMapa: { value: brillo }, uPR: { value: pr } },
      vertexShader: `attribute float fase; uniform float uT, uPR; varying float vA;
        void main(){ vec3 p = position; p.y += sin(uT * .4 + fase) * .6; p.x += sin(uT * .3 + fase * 2.) * .4;
          vec4 mv = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * mv;
          vA = .35 + .65 * pow(.5 + .5 * sin(uT * 2. + fase * 3.), 3.);
          gl_PointSize = 55. * uPR / -mv.z; }`,
      fragmentShader: `uniform sampler2D uMapa; varying float vA; void main(){ gl_FragColor = texture2D(uMapa, gl_PointCoord) * vA * .8; }`,
    });
    const pts = new THREE.Points(geo, m); pts.frustumCulled = false; scene.add(pts);
    return m;
  })();

  // ---------- CÁMARA y CONTROLES ----------
  const controles = new OrbitControls(camera, renderer.domElement);
  controles.enableDamping = true; controles.dampingFactor = .08;
  controles.maxPolarAngle = 1.42; controles.minDistance = 13; controles.maxDistance = 160;   // alcanza para ver todo el salón aun en celulares angostos
  controles.enabled = false;
  controles.rotateSpeed = .75; controles.zoomSpeed = 1.1; controles.panSpeed = .9;
  controles.screenSpacePanning = false;   // mover = deslizarse sobre el piso, como un mapa
  // Que no se pueda llevar la vista fuera del salón
  controles.addEventListener("change", () => {
    const tg = controles.target, mx = anchoSalon / 2 + 6, mz = largoSalon / 2 + 8;
    tg.x = THREE.MathUtils.clamp(tg.x, -mx, mx); tg.z = THREE.MathUtils.clamp(tg.z, -mz - 10, mz); tg.y = 0;
  });

  // DOS MANERAS DE MANEJAR EL MAPA
  // - Dentro de la página: el mapa es para MIRAR. El dedo baja la página normal; un toque abre la pantalla completa.
  // - Pantalla completa: como cualquier mapa del celular. Un dedo arrastra, pellizco acerca,
  //   doble toque acerca donde tocaste. Girar se hace con los botones (es lo que más confunde con gestos).
  let pantallaCompleta = false;
  function modoManejo(completa) {
    pantallaCompleta = completa;
    controles.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN };
    controles.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
    controles.enabled = completa && (modo === "libre");
    renderer.domElement.style.touchAction = completa ? "none" : "manipulation";
    renderer.domElement.style.cursor = completa ? "grab" : "pointer";
  }
  modoManejo(false);
  // Safari (iPhone) agranda toda la página al pellizcar: en pantalla completa el pellizco es solo para el mapa
  for (const ev of ["gesturestart", "gesturechange"]) cont.addEventListener(ev, e => { if (pantallaCompleta) e.preventDefault(); });

  // Toques: uno solo (sin arrastrar) y doble toque
  let alTocar = null, toque = null, ultimoToque = 0;
  const rayo = new THREE.Raycaster(), pisoPlano = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), ndc = new THREE.Vector2();
  renderer.domElement.addEventListener("pointerdown", e => { toque = { x: e.clientX, y: e.clientY, t: performance.now(), n: 0 }; });
  renderer.domElement.addEventListener("pointerup", e => {
    if (!toque || Math.hypot(e.clientX - toque.x, e.clientY - toque.y) > 10 || performance.now() - toque.t > 350) { toque = null; return; }
    toque = null;
    if (modo === "recorrido") { saltarAlFinal(); return; }
    if (!pantallaCompleta) { alTocar?.(); return; }
    const ahora = performance.now();
    if (ahora - ultimoToque < 320) {   // doble toque: acerca justo donde tocaste
      ultimoToque = 0;
      const r = renderer.domElement.getBoundingClientRect();
      ndc.set((e.clientX - r.left) / r.width * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      rayo.setFromCamera(ndc, camera);
      const punto = new THREE.Vector3();
      if (rayo.ray.intersectPlane(pisoPlano, punto)) {
        const dir = camera.position.clone().sub(controles.target), d = THREE.MathUtils.clamp(dir.length() * .55, controles.minDistance, controles.maxDistance);
        viajarA({ pos: punto.clone().add(dir.setLength(d)), mira: punto }, .45, liberar);
      }
    } else ultimoToque = ahora;
  });
  // En la compu, la ruedita del mouse sigue bajando la página (salvo en pantalla completa o pellizcando el trackpad)
  renderer.domElement.addEventListener("wheel", e => { if (!pantallaCompleta && !e.ctrlKey) e.stopImmediatePropagation(); }, { capture: true });

  const mira = new THREE.Vector3();          // hacia dónde mira la cámara ahora
  let modo = "espera", u = 0, vel = 7, viaje = null, alTerminar = null, tArranque = 0;

  function poseFinal() {
    const k = camera.aspect < .9 ? 1.45 : 1.15;
    return { pos: centroMesa.clone().add(new THREE.Vector3(0, 19 * k, 10 * k)), mira: centroMesa.clone().add(new THREE.Vector3(0, 0, -1.5)) };
  }
  function poseArriba() {
    const tv = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const H = Math.max((largoSalon / 2 + 3) / tv, (anchoSalon / 2 + 2) / (tv * camera.aspect));
    return { pos: new THREE.Vector3(0, H, .01), mira: new THREE.Vector3(0, 0, 0) };
  }
  function pose3D() {
    const k = THREE.MathUtils.clamp(.9 / camera.aspect, 1, 1.5);
    return { pos: new THREE.Vector3(-12 * k, 40 * k, 40 * k), mira: new THREE.Vector3(0, 0, 1) };
  }
  function viajarA(p, dur = 1.3, fin) {
    controles.enabled = false;
    viaje = { dPos: camera.position.clone(), dMira: mira.clone(), aPos: p.pos, aMira: p.mira, t: 0, dur, fin };
    modo = "viaje";
  }
  function liberar() { modo = "libre"; controles.target.copy(mira); controles.enabled = pantallaCompleta; controles.update(); alTerminar?.(); }

  const INTRO = 12;   // metros de "toma de presentación" antes de entrar al túnel
  function poseDelRecorrido(d, pos, objetivo) {
    const k = entre(ruta.metrosTunel - 1, ruta.metrosTunel + 9, d);   // 0 dentro del túnel, 1 ya en la pista
    const ki = entre(-INTRO, -1, d);                                   // 0 al principio de la presentación, 1 ya en la boca
    ruta.puntoEn(d - THREE.MathUtils.lerp(12, THREE.MathUtils.lerp(4, 10, k), ki), pos).y = THREE.MathUtils.lerp(3, THREE.MathUtils.lerp(1.8, 9, k), ki);
    ruta.puntoEn(d + THREE.MathUtils.lerp(INTRO + 2, THREE.MathUtils.lerp(6, 9, k), ki), objetivo).y = THREE.MathUtils.lerp(5.4, THREE.MathUtils.lerp(1.5, 0, k), ki);
  }

  function arrancarRecorrido() {
    if (!ruta) { papelitos.lanzar(centroMesa); viajarA(poseFinal(), 1.6, liberar); return; }
    u = -INTRO; vel = ruta.largo / THREE.MathUtils.clamp(ruta.largo / 7, 6, 11);
    matCinta.uniforms.uRevelado.value = 0;
    poseDelRecorrido(u, camera.position, mira); camera.lookAt(mira);
    caminante.visible = true; controles.enabled = false; modo = "recorrido"; tArranque = t;
  }
  function saltarAlFinal() {
    if (modo !== "recorrido") return;
    u = ruta.largo; matCinta.uniforms.uRevelado.value = ruta.largo + 1;
    ruta.puntoEn(u, caminante.position);
    papelitos.lanzar(centroMesa);
    viajarA(poseFinal(), 1, liberar);
  }

  // ---------- CUADRO A CUADRO ----------
  // ---------- Ambientación de evento ----------
  // Guirnaldas de lamparitas sobre la zona de mesas + luces de color contra las paredes.
  // Todo en UN solo objeto de puntos (cada lamparita es un brillo) y una sola línea para los cables.
  const guirnaldas = (() => {
    const pos = [], col = [], tam = [], cable = [];
    const cA = new THREE.Color(0xffd9a0), cB = new THREE.Color(0xfff3dc);
    const xIzq = X(P.x1 + 6), xDer = X(P.x2 - 6), yMin = Math.min(...salon.mesas.map(m => m.y)), yMax = Math.max(...salon.mesas.map(m => m.y));
    const filas = 6, alto = 5.2, panza = 1.1;
    for (let f = 0; f < filas; f++) {
      const zz = Z(yMin + (yMax - yMin) * (f + .5) / filas), n = Math.round((xDer - xIzq) / 1.15);
      let ant = null;
      for (let i = 0; i <= n; i++) {
        const u = i / n, x = xIzq + (xDer - xIzq) * u, y = alto - panza * 4 * u * (1 - u) * (1 + .15 * Math.sin(f));
        if (ant) cable.push(...ant, x, y + .05, zz);
        ant = [x, y + .05, zz];
        if (i % 1 === 0) { pos.push(x, y, zz); col.push(...(i % 3 ? cA : cB).toArray()); tam.push(1); }
      }
    }
    // Luces de pared (uplights): manchas grandes de color al pie de las paredes, rojo y violeta alternados
    const cR = new THREE.Color(0xff2440), cV = new THREE.Color(0x9b2cff);
    const lados = [[P.x1 + 5, P.y1 + 60, P.x1 + 5, P.y2 - 30], [P.x2 - 5, P.y1 + 60, P.x2 - 5, P.y2 - 30], [P.x1 + 60, P.y2 - 5, P.x2 - 60, P.y2 - 5]];
    let k = 0;
    for (const [ax, ay, bx, by] of lados) {
      const largo = Math.hypot(bx - ax, by - ay) * S, n = Math.round(largo / 7);
      for (let i = 0; i <= n; i++, k++) { pos.push(X(ax + (bx - ax) * i / n), 1.6, Z(ay + (by - ay) * i / n)); col.push(...(k % 2 ? cV : cR).clone().multiplyScalar(.75).toArray()); tam.push(10); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute("tam", new THREE.Float32BufferAttribute(tam, 1));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true,
      uniforms: { uMapa: { value: brillo }, uT: { value: 0 }, uPR: { value: pr }, uAlto: { value: 500 } },
      vertexShader: `attribute float tam; uniform float uT, uPR, uAlto; varying vec3 vC; varying float vA;
        void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.);
          float tit = tam < 2. ? .75 + .25 * sin(uT * 2.3 + position.x * 1.7 + position.z) : 1.;   // titilan apenas
          vC = color * tit; vA = tam < 2. ? smoothstep(18., 34., -mv.z) : .8;   // cerca de la cámara se apagan, para no tapar los números
          gl_PointSize = max(tam < 2. ? 2.5 : 4., (tam < 2. ? 1.25 : tam) * uAlto * 1.07 / -mv.z) * uPR; gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform sampler2D uMapa; varying vec3 vC; varying float vA;
        void main(){ float a = texture2D(uMapa, gl_PointCoord).a; gl_FragColor = vec4(vC * a * vA, a); }`,
    });
    const puntos = new THREE.Points(g, m); puntos.frustumCulled = false; scene.add(puntos);
    const gc = new THREE.BufferGeometry(); gc.setAttribute("position", new THREE.Float32BufferAttribute(cable, 3));
    scene.add(new THREE.LineSegments(gc, new THREE.LineBasicMaterial({ color: 0x5a4630, transparent: true, opacity: .7 })));
    return m;
  })();

  const reloj = new THREE.Clock(); let t = 0;
  const pDeseada = new THREE.Vector3(), mDeseada = new THREE.Vector3();
  const corrimiento = new THREE.Vector3();
  let cuadros = 0, acumulado = 0, ignorar = 40;

  function cuadro() {
    const dt = Math.min(.05, reloj.getDelta()); t += dt;
    tunel.animar(t);
    bola.rotation.y = t * .5; brillitos.uniforms.uT.value = t; brillitos.uniforms.uPR.value = pr;
    lucesPista.uniforms.uT.value = t; guirnaldas.uniforms.uT.value = t; guirnaldas.uniforms.uPR.value = pr; guirnaldas.uniforms.uAlto.value = renderer.domElement.height / pr; velas.uniforms.uT.value = t; velas.uniforms.uPR.value = pr;
    papelitos.mat.uniforms.uPR.value = pr; papelitos.animar(dt);
    lamparitas.opacity = Math.sin(t * 6) > -.2 ? 1 : .35;   // las lamparitas titilan
    matCinta.uniforms.uTiempo.value = t;
    for (const h of haces) { h.g.rotation.z = Math.sin(t * .5 + h.fase) * .35; h.g.rotation.x = .25 + Math.sin(t * .37 + h.fase) * .15; }
    // Latido de la mesa destacada
    const lat = .5 + .5 * Math.sin(t * 4);
    for (const d of destacadas) { d.mesa.material.emissiveIntensity = .3 + .45 * lat; d.halo.material.opacity = .3 + .35 * lat; }
    pin.position.y = 2.8 + Math.sin(t * 2) * .25;
    const o = (t * .6) % 1; onda.scale.setScalar(rMesa + o * 3.2); onda.material.opacity = (1 - o) * .9;

    if (modo === "recorrido") {
      // la presentación va un poco más lenta, para que se vea el cartel
    u = Math.min(ruta.largo, u + vel * dt * Math.min(1, .3 + (t - tArranque) * 1.4) * (u < -2 ? .75 : 1));
      matCinta.uniforms.uRevelado.value = u + .4;
      ruta.puntoEn(u, caminante.position);
      caminante.position.y = Math.abs(Math.sin(t * 9)) * .12;
      poseDelRecorrido(u, pDeseada, mDeseada);
      const s = 1 - Math.exp(-dt * 3.2);
      camera.position.lerp(pDeseada, s); mira.lerp(mDeseada, s); camera.lookAt(mira);
      if (u >= ruta.largo) { papelitos.lanzar(centroMesa); viajarA(poseFinal(), 2.4, liberar); }
    } else if (modo === "viaje") {
      viaje.t += dt / viaje.dur; const e = suave(Math.min(1, viaje.t));
      camera.position.lerpVectors(viaje.dPos, viaje.aPos, e); mira.lerpVectors(viaje.dMira, viaje.aMira, e); camera.lookAt(mira);
      if (viaje.t >= 1) { const f = viaje.fin; viaje = null; modo = "quieto"; f?.(); }
    } else if (modo === "libre") {
      controles.update();
      // Lejos, el salón se va centrando solo (se mueven cámara y punto de mira juntos, sin girar)
      const lejos = camera.position.distanceTo(controles.target);
      if (lejos > 75) {
        corrimiento.copy(controles.target).multiplyScalar(-Math.min(1, (lejos - 75) / 60) * (1 - Math.exp(-dt * 4)));
        corrimiento.y = 0; controles.target.add(corrimiento); camera.position.add(corrimiento);
      }
      mira.copy(controles.target);
    }
    escalarCarteles();
    // La niebla empieza siempre detrás del salón: alejando el zoom se sigue viendo todo
    const dCam = camera.position.distanceTo(mira);
    scene.fog.near = dCam + 25; scene.fog.far = dCam + 260;
    cieloGrupo.position.copy(camera.position);
    numeros.userData.orientar(Math.atan2(camera.position.x - mira.x, camera.position.z - mira.z));
    renderer.render(scene, camera);

    // Calidad automática: si van menos de ~45 cuadros por segundo, baja la resolución
    if (ignorar > 0) { ignorar--; return; }
    acumulado += dt; cuadros++;
    if (cuadros === 60) {
      if (acumulado / cuadros > 1 / 45 && pr > 1) { pr = Math.max(1, pr - .25); renderer.setPixelRatio(pr); medir(); ignorar = 20; }
      cuadros = 0; acumulado = 0;
    }
  }

  // ---------- Tamaño y pausa cuando no se ve ----------
  function medir() {
    const w = cont.clientWidth, h = cont.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(medir); ro.observe(cont); medir();
  let andando = false;
  function setVisible(v) {
    if (v === andando) return;
    andando = v; reloj.getDelta();
    renderer.setAnimationLoop(v ? cuadro : null);
  }
  // Pose inicial: mirando la boca del túnel desde el estacionamiento
  camera.position.set(X(T.x), 2, Z(cfg.entrada.inicio[1]) - 6); mira.set(X(T.x), 1.5, Z(T.y2)); camera.lookAt(mira);
  for (const tx of texturas) { renderer.initTexture(tx); await ceder(); }
  await ceder();
  if (renderer.compileAsync) await renderer.compileAsync(scene, camera); else renderer.compile(scene, camera);

  return {
    tipo: "3d",
    // Muestra una familia: resalta sus mesas y prepara el recorrido (todavía no lo arranca)
    mostrar(lista, rutaCalc, extra = {}) {
      destacar(lista); ponerRuta(rutaCalc?.puntos);
      // Saludo personal en la pantalla del escenario y en el letrero de la entrada
      const mt = lista.length ? textoMesas(lista.map(m => m.numero)) : null;
      dibujarPantalla(extra.nombre || null, mt); cartelera.ponerNombre(extra.nombre || null);
      modo = "espera"; controles.enabled = false;
      if (ruta) { poseDelRecorrido(-INTRO, camera.position, mira); camera.lookAt(mira); }
      renderer.render(scene, camera);
    },
    arrancar: arrancarRecorrido,
    repetir: arrancarRecorrido,
    vistaArriba() { if (ruta) matCinta.uniforms.uRevelado.value = ruta.largo + 1; caminante.visible = false; viajarA(poseArriba(), 1.3, liberar); },
    vista3D() { if (ruta) matCinta.uniforms.uRevelado.value = ruta.largo + 1; caminante.visible = false; viajarA(pose3D(), 1.3, liberar); },
    alTerminar(f) { alTerminar = f; },
    // Botones + y −: acercan o alejan suave hacia donde se está mirando
    zoom(f) {
      if (modo === "recorrido") saltarAlFinal();
      const tg = modo === "libre" ? controles.target.clone() : mira.clone();
      const dir = camera.position.clone().sub(tg), d = THREE.MathUtils.clamp(dir.length() * f, controles.minDistance, controles.maxDistance);
      viajarA({ pos: tg.clone().add(dir.setLength(d)), mira: tg }, .45, liberar);
    },
    miMesa() { if (modo === "recorrido") saltarAlFinal(); else viajarA(poseFinal(), 1, liberar); },
    modoManejo,
    alTocar(f) { alTocar = f; },
    // Botones ⟲ ⟳: gira la vista alrededor de lo que se está mirando
    girar(grados) {
      if (modo === "recorrido") saltarAlFinal();
      const tg = modo === "libre" ? controles.target.clone() : mira.clone();
      const pos = camera.position.clone().sub(tg).applyAxisAngle(new THREE.Vector3(0, 1, 0), THREE.MathUtils.degToRad(grados)).add(tg);
      viajarA({ pos, mira: tg }, .5, liberar);
    },
    setVisible,
  };
}
