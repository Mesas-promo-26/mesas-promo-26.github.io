// =====================================================================
// vista3d.js — El salón en 3D con Three.js.
// Pensado para celulares baratos: materiales simples (sin sombras; el
// resplandor del neón solo en equipos con resto), todas las mesas en UN solo objeto (InstancedMesh), los
// números de todas las mesas en UNA sola textura, y la calidad (pixelRatio)
// baja sola si el celular no llega a ~45 cuadros por segundo.
// El manejo con el dedo está hecho a medida (ver "MANEJO DEL MAPA").
// =====================================================================
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { CopyShader } from "three/addons/shaders/CopyShader.js";
import { Pass } from "three/addons/postprocessing/Pass.js";

const ROJO = 0xff2440, FONDO = 0x050203;
const suave = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;   // curva de aceleración
// Deja respirar al celular entre pedazo y pedazo del armado (así nada se traba)
const ceder = () => new Promise(r => globalThis.scheduler?.yield ? scheduler.yield().then(r) : setTimeout(r, 0));
// Achica la letra hasta que el texto entre en el ancho disponible (para nombres largos)
const ajustar = (g, txt, anchoMax, tam, molde) => { do { g.font = molde(tam); } while (g.measureText(txt).width > anchoMax && (tam -= 2) > 14); };
const textoMesas = n => n.length === 1 ? `MESA ${n[0]}` : n.length === 2 ? `MESAS ${n[0]} Y ${n[1]}` : `MESAS ${n[0]} A ${n.at(-1)}`;
const entre = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export async function crearVista3D(cont, salon) {
  const cfg = salon.cfg, S = cfg.escala_m_por_px, P = cfg.paredes, E = cfg.estacionamiento, TU = salon.tunel, T = TU, ini = cfg.entrada.inicio;
  // Calles: si salon.json trae "calles" (medidas reales), van donde dice; si no, pegadas al salón como antes
  const CA = cfg.calles || {};
  const rutaX1 = CA.derecha?.x1 ?? E.x2 + 24, rutaX2 = CA.derecha?.x2 ?? rutaX1 + 84;   // calle Carrasco (de tierra), a la derecha: por ahí se entra
  const rutaLejos = CA.ruta?.distancia_m;              // la Ruta 41 queda lejos: no se dibuja, solo un cartel con la distancia
  const r41Y1 = rutaLejos ? P.y2 + 260 : P.y2 + 150, r41Y2 = r41Y1 + 92;   // Ruta 41: pasa del lado de las mesas
  const c4X1 = CA.izquierda?.x1 ?? P.x1 - 154, c4X2 = CA.izquierda?.x2 ?? P.x1 - 70;   // calle 4 de Febrero, a la izquierda
  // Pasaje de píxeles del croquis a metros. El centro del salón queda en (0,0).
  const OX = (P.x1 + P.x2) / 2, OZ = (P.y1 + P.y2) / 2;
  const X = px => (px - OX) * S, Z = py => (py - OZ) * S;
  const anchoSalon = (P.x2 - P.x1) * S, largoSalon = (P.y2 - P.y1) * S;

  try { await document.fonts.load("italic 900 40px Saira"); await document.fonts.load("800 40px Archivo"); } catch (e) {}

  // ---------- Motor ----------
  // Nitidez: se dibuja a la resolución real de la pantalla (Full HD o más). Los celulares flojos
  // arrancan un poco más livianos y, si algún celular no da abasto, la calidad automática baja sola.
  const maxPR = Math.min(3, devicePixelRatio || 1);
  const flojo = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 3;
  let pr = flojo ? Math.min(maxPR, 2) : maxPR;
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
  // ---------- Resplandor del neón (brillo real alrededor de las luces) y bordes suaves ----------
  // La escena se dibuja en memoria con los mismos colores que en pantalla y encima se suma el brillo.
  // Solo en equipos con resto: si el celular no da abasto, la calidad automática lo apaga primero.
  let resplandor = null;
  if (!flojo) {
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    rt.texture.colorSpace = THREE.SRGBColorSpace;
    const comp = new EffectComposer(renderer, rt);
    for (const b of [comp.renderTarget1, comp.renderTarget2]) { b.isXRRenderTarget = true; b.texture.colorSpace = THREE.SRGBColorSpace; }
    comp.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), .45, .3, .66);
    // si algún punto da un valor inválido, el brillo lo ignora (si no, lo desparrama como una mancha negra)
    const hp = bloom.materialHighPassFilter;
    hp.fragmentShader = hp.fragmentShader.replace("vec4 texel = texture2D( tDiffuse, vUv );", "vec4 texel = texture2D( tDiffuse, vUv ); if (any(isnan(texel)) || any(isinf(texel))) texel = vec4(0.); texel = clamp(texel, 0., 1.);");
    if (!/isnan/.test(hp.fragmentShader)) console.warn("resplandor: no se pudo agregar la limpieza");
    hp.needsUpdate = true;
    comp.addPass(bloom);
    // Los textos (carteles, nombre de la familia, pantalla) se dibujan después del brillo: nítidos y tapados por lo que corresponda
    const capaTextos = new Pass(); capaTextos.needsSwap = false;
    capaTextos.render = (rend, escritura, lectura) => {
      rend.setRenderTarget(lectura); const ac = rend.autoClear; rend.autoClear = false;
      camera.layers.set(1); rend.render(scene, camera); camera.layers.set(0); rend.autoClear = ac;
    };
    comp.addPass(capaTextos);
    comp.addPass(new ShaderPass(CopyShader));
    resplandor = { comp, bloom, off: false };
    globalThis.__resplandor = resplandor;
  }
  // Los textos (carteles, nombre de la familia, pantalla) van en una capa aparte que no brilla
  const sinBrillo = o => { o.layers.set(1); return o; };
  camera.layers.enable(1);
  const dibujar = dt => {
    if (!resplandor || resplandor.off) { renderer.render(scene, camera); return; }
    camera.layers.set(0); resplandor.comp.render(dt); camera.layers.enable(1);
  };
  scene.add(new THREE.HemisphereLight(0xffe4e8, 0x2a0610, 2.4));
  const sol = new THREE.DirectionalLight(0xffffff, 1.4);
  sol.position.set(-20, 40, 30);
  scene.add(sol);

  const mat = c => new THREE.MeshLambertMaterial({ color: c });
  const neon = new THREE.MeshBasicMaterial({ color: ROJO }), neonBase = new THREE.Color(ROJO);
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
  const textura = cv => { const t = new THREE.CanvasTexture(cv); texturas.push(t); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(flojo ? 4 : 8, renderer.capabilities.getMaxAnisotropy()); return t; };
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
    const FX0 = c4X1 - 70, FX1 = rutaX2 + 70, FY0 = Math.min(P.y1, E.y1) - 140, FY1 = r41Y2 + 70;
    const k = Math.min(flojo ? .9 : 1.3, (renderer.capabilities.maxTextureSize || 4096) / Math.max(FX1 - FX0, FY1 - FY0));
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
    manchas(FX0, FY0, FX1, FY1, 120, 10, 40, ["rgba(20,34,16,.7)", "rgba(6,10,6,.6)"]);
    // Calle Carrasco (de tierra, a la derecha) y Ruta 41 (asfalto, del lado de las mesas)
    g.fillStyle = "#2e2519"; g.fillRect(rutaX1, FY0, rutaX2 - rutaX1, r41Y1 - FY0);
    manchas(rutaX1, FY0, rutaX2, r41Y1, 70, 5, 16, ["rgba(70,56,38,.5)", "rgba(20,15,10,.45)"]);
    g.fillStyle = "#2e2519"; g.fillRect(c4X1, FY0, c4X2 - c4X1, r41Y1 - FY0);
    manchas(c4X1, FY0, c4X2, r41Y1, 70, 5, 16, ["rgba(70,56,38,.5)", "rgba(20,15,10,.45)"]);
    if (!rutaLejos) {
      g.fillStyle = "#141417"; g.fillRect(FX0, r41Y1, FX1 - FX0, r41Y2 - r41Y1);
      g.strokeStyle = "#c9a227"; g.lineWidth = 3; g.setLineDash([34, 26]);
      g.beginPath(); g.moveTo(FX0, (r41Y1 + r41Y2) / 2); g.lineTo(FX1, (r41Y1 + r41Y2) / 2); g.stroke(); g.setLineDash([]);
    }
    // Estacionamiento de TIERRA con algo de pasto (sin cocheras pintadas)
    g.fillStyle = "#2b2016"; g.fillRect(E.x1, E.y1, E.x2 - E.x1, E.y2 - E.y1);
    if (E.acceso) { const A = E.acceso; g.fillRect(A.x1, A.y1, A.x2 - A.x1, A.y2 - A.y1); manchas(A.x1, A.y1, A.x2, A.y2, 40, 6, 22, ["rgba(58,44,30,.55)", "rgba(38,58,24,.7)"]); }
    manchas(E.x1, E.y1, E.x2, E.y2, 140, 6, 26, ["rgba(58,44,30,.55)", "rgba(22,16,11,.5)", "rgba(70,54,36,.35)"]);   // tierra despareja
    // Huellas de autos hacia la entrada, más claras y gastadas
    g.strokeStyle = "rgba(78,60,40,.55)"; g.lineWidth = 10; g.lineCap = "round";
    // de la ruta al estacionamiento, y del estacionamiento (atrás del escenario) por el costado hasta el túnel
    for (const d of [-15, 15]) { g.beginPath(); g.moveTo(rutaX1, ini[1] - 120 + d); g.quadraticCurveTo(ini[0] + 80, ini[1] - 100 + d, ini[0] + d, ini[1]); g.stroke(); }
    g.strokeStyle = "rgba(92,72,48,.6)"; g.lineWidth = 44;
    g.beginPath(); g.moveTo(ini[0], ini[1]); g.quadraticCurveTo(ini[0], TU.a[1], TU.a[0] - TU.ux * 10, TU.a[1]); g.stroke();
    g.strokeStyle = "rgba(78,60,40,.55)"; g.lineWidth = 10;
    // Matas de pasto, más en los bordes que en el medio
    manchas(E.x1, E.y1, E.x2, E.y1 + 40, 40, 6, 22, ["rgba(38,58,24,.85)", "rgba(28,44,18,.8)"]);
    manchas(E.x1, E.y1, E.x1 + 60, E.y2, 30, 6, 22, ["rgba(38,58,24,.85)", "rgba(28,44,18,.8)"]);
    manchas(E.x1, E.y1, E.x2, E.y2, 60, 3, 10, ["rgba(44,66,28,.75)", "rgba(30,48,20,.7)"]);
    manchas(E.x1, E.y2 - 30, E.x2, E.y2, 30, 5, 16, ["rgba(38,58,24,.8)"]);
    // Piso del salón y alfombra de la zona de mesas
    // Todo el piso del salón negro
    g.fillStyle = "#050203"; g.fillRect(P.x1, P.y1, P.x2 - P.x1, P.y2 - P.y1);
    // Pista: negra y brillante, con un marco de neón que "irradia" sobre el piso
    g.fillStyle = "#020101"; g.fillRect(pi.x1, pi.y1, pi.x2 - pi.x1, pi.y2 - pi.y1);
    for (const [a, lw] of [[.05, 90], [.08, 50], [.16, 26], [.3, 12], [1, 4]]) { g.strokeStyle = `rgba(255,36,64,${a})`; g.lineWidth = lw; g.strokeRect(pi.x1, pi.y1, pi.x2 - pi.x1, pi.y2 - pi.y1); }
    // Logo de la promo dibujado en neón en el medio de la pista
    {
      const cx = (pi.x1 + pi.x2) / 2, cy = (pi.y1 + pi.y2) / 2 + 70;
      g.save(); g.textAlign = "center"; g.textBaseline = "middle"; g.lineJoin = "round";
      g.font = "italic 900 170px Saira, Arial Black, sans-serif";
      for (const [a, lw] of [[.06, 34], [.12, 16], [.55, 3]]) { g.strokeStyle = `rgba(255,36,64,${a})`; g.lineWidth = lw; g.strokeText("INDU 2026", cx, cy); }
      g.restore();
    }
    // Pasillo central: alfombra roja con bordes dorados
    const gp = g.createLinearGradient(pa.x1, 0, pa.x2, 0);
    gp.addColorStop(0, "#4c0412"); gp.addColorStop(.5, "#7a0a1e"); gp.addColorStop(1, "#4c0412");
    g.fillStyle = gp; g.fillRect(pa.x1 + 4, pa.y1, pa.x2 - pa.x1 - 8, pa.y2 - pa.y1);
    g.fillStyle = "#e9b44c"; g.fillRect(pa.x1 + 4, pa.y1, 2, pa.y2 - pa.y1); g.fillRect(pa.x2 - 6, pa.y1, 2, pa.y2 - pa.y1);
    // Alfombra roja del túnel, desde el estacionamiento hasta la pista
    g.strokeStyle = "#6a0819"; g.lineWidth = TU.ancho - 16; g.lineCap = "butt";
    g.beginPath(); g.moveTo(TU.a[0] - TU.ux * 24, TU.a[1] - TU.uy * 24); g.lineTo(TU.b[0] + TU.ux * 20, TU.b[1] + TU.uy * 20); g.stroke();
    // Sombras suaves pintadas en el piso (no cuestan nada al moverse): debajo de cada mesa
    for (const m of salon.mesas) {
      const sg = g.createRadialGradient(m.x, m.y + 2, m.r * .7, m.x, m.y + 2, m.r * 1.4);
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
    // ...y contra las paredes, por dentro: el reflejo rojo del neón
    for (const [ax, ay, bx, by, x, y, w, h] of [
      [P.x1, 0, P.x1 + 40, 0, P.x1, P.y1, 40, P.y2 - P.y1], [P.x2, 0, P.x2 - 40, 0, P.x2 - 40, P.y1, 40, P.y2 - P.y1],
      [0, P.y1, 0, P.y1 + 40, P.x1, P.y1, P.x2 - P.x1, 40], [0, P.y2, 0, P.y2 - 40, P.x1, P.y2 - 40, P.x2 - P.x1, 40]]) {
      const lg = g.createLinearGradient(ax, ay, bx, by); lg.addColorStop(0, "rgba(255,36,64,.16)"); lg.addColorStop(1, "rgba(255,36,64,0)");   // el neón de las paredes se refleja en el piso
      g.fillStyle = lg; g.fillRect(x, y, w, h);
    }
    const piso = new THREE.Mesh(new THREE.PlaneGeometry((FX1 - FX0) * S, (FY1 - FY0) * S), new THREE.MeshBasicMaterial({ map: textura(c) }));
    piso.rotation.x = -Math.PI / 2; piso.position.set(X((FX0 + FX1) / 2), 0, Z((FY0 + FY1) / 2));
    scene.add(piso);
  }

  await ceder();
  // ---------- PAREDES bajas, sin techo, con una línea de neón arriba ----------
  {
    const e = 5, h = P.alto_m, pared = mat(0x1d0b10);
    const lados = [["h", P.y1, P.x1, P.x2], ["h", P.y2, P.x1, P.x2], ["v", P.x1, P.y1, P.y2], ["v", P.x2, P.y1, P.y2]];
    const [a, b] = [TU.a, TU.b];
    for (const [tipo, fijo, desde, hasta] of lados) {
      let tramos = [[desde, hasta]];
      const ia = tipo === "h" ? a[1] : a[0], ib = tipo === "h" ? b[1] : b[0];
      if ((ia - fijo) * (ib - fijo) < 0) {   // el túnel cruza esta pared: dejo el hueco
        const t = (fijo - ia) / (ib - ia), cruce = tipo === "h" ? a[0] + (b[0] - a[0]) * t : a[1] + (b[1] - a[1]) * t;
        const medio = TU.mt / Math.max(.2, Math.abs(tipo === "h" ? TU.uy : TU.ux));
        tramos = [[desde, cruce - medio], [cruce + medio, hasta]];
      }
      for (const [d1, d2] of tramos) {
        if (d2 - d1 < 1) continue;
        const [x1, y1, x2, y2] = tipo === "h" ? [d1, fijo - e, d2, fijo + e] : [fijo - e, d1, fijo + e, d2];
        caja(x1, y1, x2, y2, h, 0, { material: pared, borde: false });
        caja(x1, y1, x2, y2, .06, 0, { y0: h, material: neon, borde: false });
      }
    }
  }
  // El túnel se arma "a lo largo" (eje z local) y se gira hacia donde va: de la boca a la salida
  const grupoTunel = new THREE.Group();
  grupoTunel.position.set(X(TU.a[0]), 0, Z(TU.a[1]));
  grupoTunel.rotation.y = Math.atan2(TU.ux, TU.uy);
  scene.add(grupoTunel); grupoTunel.updateMatrixWorld(true);
  {
  }

  { const pi = cfg.pista, a = 2.5;
    for (const [x1, y1, x2, y2] of [[pi.x1 - a, pi.y1 - a, pi.x2 + a, pi.y1 + a], [pi.x1 - a, pi.y2 - a, pi.x2 + a, pi.y2 + a], [pi.x1 - a, pi.y1, pi.x1 + a, pi.y2], [pi.x2 - a, pi.y1, pi.x2 + a, pi.y2]])
      caja(x1, y1, x2, y2, .04, 0, { material: neon, borde: false }); }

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
      sinBrillo(pantalla); scene.add(pantalla);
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
    carteles.push(cartel(E.nombre, X((E.x1 + E.x2) / 2), 3.4, Z((E.y1 + E.y2) / 2), 1.1));
    carteles.push(cartel(E.calle || "CALLE CARRASCO", X((rutaX1 + rutaX2) / 2), 1.6, Z(TU.a[1] + 120), .85, true));
    if (rutaLejos) carteles.push(cartel(`${E.ruta} · A ${rutaLejos} M`, X((P.x1 + P.x2) / 2), 1.6, Z(P.y2 + 150), 1, true));
    else carteles.push(cartel(E.ruta, X((P.x1 + P.x2) / 2), 1.6, Z((r41Y1 + r41Y2) / 2), 1, true));
    if (E.calleIzq) carteles.push(cartel(E.calleIzq, X((c4X1 + c4X2) / 2), 1.6, Z((P.y1 + P.y2) / 2), .8, true));
  }
  const cartelera = carteleraBienvenida(), lamparitas = cartelera.luces;
  { const p = new THREE.Vector3(0, T.alto_m + 7.5, 0); grupoTunel.localToWorld(p); carteles.push(cartel("ENTRADA", p.x, p.y, p.z, .8)); }

  await ceder();
  // ---------- TÚNEL de arcos con luces LED rojas que corren ----------
  const tunel = (() => {
    const R = T.ancho / 2 * S, piernas = T.alto_m - R, pts = [];
    pts.push(new THREE.Vector3(-R, 0, 0), new THREE.Vector3(-R, piernas, 0));
    for (let i = 1; i < 16; i++) { const a = Math.PI - Math.PI * i / 16; pts.push(new THREE.Vector3(Math.cos(a) * R, piernas + Math.sin(a) * R, 0)); }
    pts.push(new THREE.Vector3(R, piernas, 0), new THREE.Vector3(R, 0, 0));
    const curva = new THREE.CatmullRomCurve3(pts, false, "catmullrom", .1);
    const n = T.arcos, L = TU.largo * S;
    const arco = new THREE.InstancedMesh(new THREE.TubeGeometry(curva, 48, .07, 6), new THREE.MeshBasicMaterial({ color: 0xffffff }), n);
    const brilloArco = new THREE.InstancedMesh(new THREE.TubeGeometry(curva, 32, .17, 6), aditivo({ color: 0xffffff, opacity: .22 }), n);
    const m4 = new THREE.Matrix4(), col = new THREE.Color();
    for (let i = 0; i < n; i++) {
      m4.makeTranslation(0, 0, L * i / (n - 1));
      arco.setMatrixAt(i, m4); brilloArco.setMatrixAt(i, m4);
      arco.setColorAt(i, col.set(ROJO)); brilloArco.setColorAt(i, col);
    }
    grupoTunel.add(arco, brilloArco);
    // Barandas bajas a los costados, con tira LED en la base
    for (const s of [-1, 1]) {
      const baranda = new THREE.Mesh(new THREE.BoxGeometry(6 * S, 1, L), mat(0x150609)); baranda.position.set(s * R, .5, L / 2);
      const led = new THREE.Mesh(new THREE.BoxGeometry(3 * S, .05, L), neon); led.position.set(s * (R - 5 * S), .025, L / 2);
      grupoTunel.add(baranda, led);
    }
    const resplandor = new THREE.Mesh(new THREE.PlaneGeometry(TU.ancho * S, L), aditivo({ color: ROJO, opacity: .18 }));
    resplandor.rotation.x = -Math.PI / 2; resplandor.position.set(0, .02, L / 2); grupoTunel.add(resplandor);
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
    const lugares = [];
    // Dos hileras de autos a lo largo del estacionamiento, dejando libre el paso hacia el túnel
    const distAlPaso = (x, y) => {
      const [ax, ay] = ini, [bx, by] = TU.a, dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2));
      return Math.hypot(x - ax - dx * t, y - ay - dy * t);
    };
    // Hileras de autos en el estacionamiento de atrás del escenario, dejando libre el paso hacia el túnel
    for (let y = E.y1 + 70; y <= E.y2 - 50; y += 118) for (let x = E.x1 + 45; x <= E.x2 - 40; x += 56)
      if (Math.abs(x * 7 + y * 3) % 7 > 2 && distAlPaso(x, y) > 90 && Math.hypot(x - ini[0], y - ini[1]) > 110) lugares.push([x, y]);
    const cuerpo = new THREE.InstancedMesh(new THREE.BoxGeometry(1.8, .7, 4.2), mat(0xffffff), lugares.length);
    const cabina = new THREE.InstancedMesh(new THREE.BoxGeometry(1.6, .55, 2.1), mat(0xffffff), lugares.length);
    const m4 = new THREE.Matrix4(), c = new THREE.Color(), tonos = [0x2a2a30, 0x3a3d44, 0x15151a, 0x5a0a14, 0x8c8f96, 0x1c2433];
    const base4 = new THREE.Matrix4(), off = new THREE.Matrix4();
    lugares.forEach(([x, y], i) => {
      // en la tierra cada uno estaciona como puede: un poco corridos y torcidos
      const giro = (i % 2) * Math.PI + Math.sin(i * 12.9) * .2, ox = Math.sin(i * 7.3) * 8, oy = Math.cos(i * 5.1) * 10;
      base4.makeRotationY(giro).setPosition(X(x + ox), 0, Z(y + oy));
      cuerpo.setMatrixAt(i, m4.multiplyMatrices(base4, off.makeTranslation(0, .55, 0)));
      cabina.setMatrixAt(i, m4.multiplyMatrices(base4, off.makeTranslation(0, 1.15, .2)));
      c.set(tonos[i % tonos.length]); cuerpo.setColorAt(i, c); cabina.setColorAt(i, c.multiplyScalar(.6));
    });
    scene.add(cuerpo, cabina);
  }

  await ceder();
  // ---------- LAS MESAS: un solo InstancedMesh ----------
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
  // Luz cálida que cae sobre el salón (le da volumen a mesas y sillas)
  { const sol = new THREE.DirectionalLight(0xffd9b8, .7); sol.position.set(-20, 40, 25); scene.add(sol); }
  const colorMesa = new THREE.Color(0x4a1d25), colorApagada = new THREE.Color(0x26100f);
  function pintarMesas(apagar) {
    for (let i = 0; i < salon.mesas.length; i++) mesas.setColorAt(i, apagar ? colorApagada : colorMesa);
    mesas.instanceColor.needsUpdate = true;
    numeros.material.uniforms.uOpac.value = apagar ? .55 : .9;
    aros.material.opacity = apagar ? .22 : .55;
  }

  // Números de TODAS las mesas: una sola "hoja" con todos los números y un cuadradito por mesa.
  // Los cuadraditos giran en la placa de video según desde dónde mira la cámara: siempre se leen derechos
  // y girar el mapa no cuesta nada (no se redibuja ni se vuelve a subir ninguna imagen).
  const numeros = (() => {
    const n = salon.mesas.length, COL = 8, FIL = Math.ceil(n / COL), CW = 256, CH = 144;
    const [c, g] = lienzo(COL * CW, FIL * CH);
    g.textAlign = "center"; g.textBaseline = "middle"; g.font = "italic 900 100px Saira, Arial Black, sans-serif";
    g.lineWidth = 16; g.strokeStyle = "rgba(120,0,20,.85)"; g.fillStyle = "#fff"; g.lineJoin = "round";
    const celda = new Float32Array(n);
    salon.mesas.forEach((m, i) => {
      const cx = (i % COL) * CW + CW / 2, cy = Math.floor(i / COL) * CH + CH / 2 + 6;
      g.strokeText(String(m.numero), cx, cy); g.fillText(String(m.numero), cx, cy); celda[i] = i;
    });
    const geo = new THREE.PlaneGeometry(40 * S, 40 * S * CH / CW);
    geo.setAttribute("celda", new THREE.InstancedBufferAttribute(celda, 1));
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uMapa: { value: textura(c) }, uGiro: { value: 0 }, uOpac: { value: .9 }, uGrilla: { value: new THREE.Vector2(COL, FIL) } },
      vertexShader: `attribute float celda; uniform float uGiro; uniform vec2 uGrilla; varying vec2 vUv;
        void main(){
          float co = cos(uGiro), si = sin(uGiro);
          vec2 p = vec2(co * position.x - si * position.y, si * position.x + co * position.y);
          vec2 cel = vec2(mod(celda, uGrilla.x), floor(celda / uGrilla.x));
          vUv = vec2((cel.x + uv.x) / uGrilla.x, (uGrilla.y - 1. - cel.y + uv.y) / uGrilla.y);
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p.x, 0., -p.y, 1.); }`,
      fragmentShader: `uniform sampler2D uMapa; uniform float uOpac; varying vec2 vUv;
        void main(){ vec4 t = texture2D(uMapa, vUv); if (t.a < .02) discard; gl_FragColor = vec4(t.rgb, t.a * uOpac); }`,
    });
    const im = new THREE.InstancedMesh(geo, material, n), m4 = new THREE.Matrix4();
    salon.mesas.forEach((m, i) => im.setMatrixAt(i, m4.makeTranslation(X(m.x), ALTO_MESA + .015, Z(m.y))));
    im.frustumCulled = false; scene.add(im);
    return im;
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
    const metrosTunel = (Math.hypot(TU.a[0] - ini[0], TU.a[1] - ini[1]) + TU.largo) * S;
    ruta = { malla, largo, puntoEn, metrosTunel };
  }

  await ceder();
  // ---------- CARTELES flotantes (sprites con texto dibujado) ----------
  function cartel(texto, x, y, z, tam = 1, suelo = false, grande = false) {
    const fs = 64, [c0, g0] = lienzo(8, 8);
    g0.font = `italic 900 ${fs}px Saira, Arial Black, sans-serif`;
    const w = Math.ceil(g0.measureText(texto).width) + fs * 1.1, h = Math.round(fs * 1.55);
    const q = 2, [c, g] = lienzo((w + 24) * q, (h + 24) * q);
    g.scale(q, q); g.translate(12, 12);
    g.beginPath(); if (g.roundRect) g.roundRect(2, 2, w - 4, h - 4, h / 2); else g.rect(2, 2, w - 4, h - 4);
    // brillo de neón con trazos anchos y transparentes (mucho más rápido que una sombra difuminada)
    g.strokeStyle = "rgba(255,36,64,.18)"; g.lineWidth = 20; g.stroke(); g.strokeStyle = "rgba(255,36,64,.35)"; g.lineWidth = 11; g.stroke();
    g.fillStyle = grande ? "rgba(255,36,64,.95)" : suelo ? "rgba(30,26,10,.82)" : "rgba(10,3,5,.82)";
    g.strokeStyle = grande ? "#ffd0d6" : suelo ? "#c9a227" : "#ff2440"; g.lineWidth = 4; g.fill(); g.stroke();
    g.fillStyle = "#fff"; g.textAlign = "center"; g.textBaseline = "middle";
    g.font = `italic 900 ${fs}px Saira, Arial Black, sans-serif`; g.fillText(texto, w / 2, h / 2 + 3);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: textura(c), transparent: true, depthWrite: false, fog: false }));
    s.position.set(x, y, z); s.renderOrder = 5; sinBrillo(s); scene.add(s);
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
      fragmentShader: `uniform vec3 uColor; varying float vA; void main(){ gl_FragColor = vec4(uColor * pow(vA, 2.2) * .38, 1.); }`,
    });
    const blanco = m.clone(); blanco.uniforms = { uColor: { value: new THREE.Color(0xffd8de) } };
    for (const f of [.1, .3, .5, .7, .9]) {
      const g = new THREE.Group(); g.position.set(X(z.x1 + (z.x2 - z.x1) * f), altura, Z(z.y2) + .5);
      g.add(new THREE.Mesh(geo, f === .5 ? blanco : m)); scene.add(g); haces.push({ g, fase: f * 7 });
    }
  }

  await ceder();
  // ---------- CARTEL DE BIENVENIDA estilo Las Vegas, arriba del túnel ----------
  function carteleraBienvenida() {
    const W = 512, H = 400, [c, g] = lienzo(W * 2, H * 2), [cl, gl] = lienzo(W * 2, H * 2);
    g.scale(2, 2); gl.scale(2, 2);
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
    const grupo = new THREE.Group(); grupo.position.set(0, y0 + alto / 2, -.2); grupo.rotation.set(-.12, Math.PI, 0, "YXZ"); grupoTunel.add(grupo);   // mira hacia el estacionamiento
    const geo = new THREE.PlaneGeometry(ancho, alto);
    grupo.add(sinBrillo(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: textura(c), transparent: true, side: THREE.DoubleSide }))));
    const luces = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: textura(cl), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    luces.position.z = .02; sinBrillo(luces); grupo.add(luces);
    const hb = halo(9, .35); hb.position.z = -.3; grupo.add(hb);
    // Letrero colgante con el nombre de la familia (se dibuja en cada búsqueda)
    const [cb, gb] = lienzo(1024, 150), texB = textura(cb);
    const letrero = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 7.2 * 150 / 1024), new THREE.MeshBasicMaterial({ map: texB, transparent: true, side: THREE.DoubleSide }));
    letrero.position.set(0, T.alto_m + .78, -.25); letrero.rotation.y = Math.PI; letrero.visible = false; sinBrillo(letrero); grupoTunel.add(letrero);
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
          for (int i = 0; i < 7; i++) {
            float f = float(i);
            vec2 p = vec2(sin(uT * (.23 + f * .05) + f * 1.7), cos(uT * (.19 + f * .04) + f * 2.3)) * uTam * .38;
            float r = 3.2 + mod(f, 2.) * 1.4;
            float k = smoothstep(r, r * .2, length(vP - p));
            vec3 col = mod(f, 3.) < 1. ? vec3(1., .14, .25) : mod(f, 3.) < 2. ? vec3(1., .75, .8) : vec3(.85, .1, .5);
            c += col * k * .42;
          }
          gl_FragColor = vec4(c, 1.); }`,
    });
    const plano = new THREE.Mesh(new THREE.PlaneGeometry(w, d), m);
    plano.rotation.x = -Math.PI / 2; plano.position.set(X((pi.x1 + pi.x2) / 2), .025, Z((pi.y1 + pi.y2) / 2));
    scene.add(plano); return m;
  })();


  await ceder();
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

  // =====================================================================
  // MANEJO DEL MAPA (hecho a medida, como un mapa del celular)
  // La cámara se describe con 4 números: a qué punto del piso mira ("centro"),
  // a qué distancia está, hacia dónde está girada y cuánto está inclinada.
  // - Un dedo: el punto del piso que tocaste queda PEGADO al dedo (nunca se siente al revés).
  // - Dos dedos: pellizcar acerca/aleja y girar gira, todo 1 a 1 con los dedos.
  // - Al soltar, sigue un poquito y frena suave (corto, para que se sienta controlado).
  // - Dentro de la página el mapa es solo para mirar: un toque lo abre en pantalla completa.
  // =====================================================================
  const LIM = { dMin: 12, dMax: 160, inclMax: 1.12 };
  const estado = { centro: new THREE.Vector3(), d: 60, giro: 0, incl: .8 };
  const bordes = { x1: X(P.x1) - 4, x2: X(Math.max(P.x2, E.x2)), z1: Z(Math.min(P.y1, E.y1)) - 6, z2: Z(r41Y2) };
  const mira = new THREE.Vector3();   // hacia dónde mira la cámara ahora
  function limitar() {
    estado.d = THREE.MathUtils.clamp(estado.d, LIM.dMin, LIM.dMax);
    estado.incl = THREE.MathUtils.clamp(estado.incl, .02, LIM.inclMax);
    estado.centro.x = THREE.MathUtils.clamp(estado.centro.x, bordes.x1, bordes.x2);
    estado.centro.z = THREE.MathUtils.clamp(estado.centro.z, bordes.z1, bordes.z2);
    estado.centro.y = 0;
  }
  const posDe = (e, v = new THREE.Vector3()) => v.set(
    e.centro.x + Math.sin(e.incl) * Math.sin(e.giro) * e.d, (e.centro.y || 0) + Math.cos(e.incl) * e.d, e.centro.z + Math.sin(e.incl) * Math.cos(e.giro) * e.d);
  function aplicar() { posDe(estado, camera.position); mira.copy(estado.centro); camera.lookAt(mira); camera.updateMatrixWorld(); }
  // Lee la cámara actual y la pasa a los 4 números (cuando una animación se corta a mitad de camino)
  function desdeCamara() {
    const o = camera.position.clone().sub(mira.clone().setY(0));
    estado.centro.copy(mira).setY(0); estado.d = o.length();
    estado.incl = Math.acos(THREE.MathUtils.clamp(o.y / estado.d, -1, 1)); estado.giro = Math.atan2(o.x, o.z);
    limitar();
  }

  const rayo = new THREE.Raycaster(), pisoPlano = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), ndc = new THREE.Vector2();
  // Qué punto del piso está debajo de (x, y) de la pantalla
  function puntoPiso(cx, cy, out = new THREE.Vector3()) {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set((cx - r.left) / r.width * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    rayo.setFromCamera(ndc, camera);
    const p = rayo.ray.intersectPlane(pisoPlano, out);
    return p && p.distanceTo(camera.position) < 500 ? p : null;
  }

  let pantallaCompleta = false, modo = "espera", alTerminar = null, alTocar = null;
  const dedos = new Map();   // dedos (o mouse) apoyados: id -> {x, y, boton}
  let gesto = null, inercia = null, historial = [], toque = null, ultimoToque = 0;
  const angulo = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);

  // Arranca (o re-arranca, si se suma o se levanta un dedo) el gesto desde donde está todo ahora
  function empezarGesto() {
    aplicar(); historial = []; inercia = null;
    const ps = [...dedos.values()];
    if (ps.length === 1) {
      const p = ps[0];
      if (p.boton === 2 || p.shift) gesto = { tipo: "girar", x: p.x, y: p.y };   // compu: botón derecho gira e inclina
      else { const ancla = puntoPiso(p.x, p.y); gesto = ancla ? { tipo: "mover", ancla } : null; }
    } else if (ps.length >= 2) {
      const [a, b] = ps, mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2, ancla = puntoPiso(mx, my);
      gesto = ancla ? { tipo: "dos", ancla, separacion: Math.hypot(b.x - a.x, b.y - a.y) || 1, ang: angulo(a, b) } : null;
    } else gesto = null;
  }
  // Corrige el centro para que el punto "ancla" del piso vuelva a quedar debajo de (cx, cy)
  const tmpP = new THREE.Vector3();
  function pegarAncla(ancla, cx, cy) {
    aplicar();
    const p = puntoPiso(cx, cy, tmpP);
    if (p) { estado.centro.x += ancla.x - p.x; estado.centro.z += ancla.z - p.z; }
    limitar(); aplicar();
  }
  function seguirGesto() {
    if (!gesto) return;
    const ps = [...dedos.values()];
    if (gesto.tipo === "mover" && ps.length === 1) {
      pegarAncla(gesto.ancla, ps[0].x, ps[0].y);
      historial.push({ t: performance.now(), x: estado.centro.x, z: estado.centro.z });
      if (historial.length > 8) historial.shift();
    } else if (gesto.tipo === "dos" && ps.length >= 2) {
      const [a, b] = ps, sep = Math.hypot(b.x - a.x, b.y - a.y) || 1, ang = angulo(a, b);
      estado.d *= gesto.separacion / sep;                                         // pellizco: acerca/aleja 1 a 1
      let dg = ang - gesto.ang; dg = Math.atan2(Math.sin(dg), Math.cos(dg));
      estado.giro += dg;                                                           // giro: el mapa gira con los dedos
      gesto.separacion = sep; gesto.ang = ang;
      limitar();
      pegarAncla(gesto.ancla, (a.x + b.x) / 2, (a.y + b.y) / 2);                   // y el punto entre los dedos no se mueve
    } else if (gesto.tipo === "girar" && ps.length === 1) {
      const p = ps[0];
      estado.giro -= (p.x - gesto.x) * .006; estado.incl -= (p.y - gesto.y) * .004;
      gesto.x = p.x; gesto.y = p.y; limitar(); aplicar();
    }
  }
  // Si el mapa se estaba moviendo solo, el dedo toma el control desde donde está
  function tomarControl() {
    if (modo === "libre") return;
    viaje = null; anim = null;
    if (ruta) matCinta.uniforms.uRevelado.value = ruta.largo + 1;
    desdeCamara(); aplicar(); liberar();
  }

  const lienzoMapa = renderer.domElement;
  lienzoMapa.addEventListener("pointerdown", e => {
    if (!pantallaCompleta) { toque = { x: e.clientX, y: e.clientY, t: performance.now() }; return; }
    if (e.pointerType === "mouse" && e.button === 1) return;
    lienzoMapa.setPointerCapture?.(e.pointerId);
    let corta = false;
    if (modo === "recorrido") { saltarAlFinal(); corta = true; }       // tocar durante el recorrido: vuela a la mesa
    else if (modo !== "libre") { tomarControl(); }
    dedos.set(e.pointerId, { x: e.clientX, y: e.clientY, boton: e.button, shift: e.shiftKey });
    toque = dedos.size === 1 && !corta ? { x: e.clientX, y: e.clientY, t: performance.now() } : null;
    if (dedos.size > 1) ultimoToque = 0;                                 // con dos dedos no hay doble toque
    if (modo === "libre") empezarGesto(); else gesto = null;
  });
  lienzoMapa.addEventListener("pointermove", e => {
    const p = dedos.get(e.pointerId); if (!p) return;
    p.x = e.clientX; p.y = e.clientY;
    if (modo === "libre") { if (gesto) seguirGesto(); else empezarGesto(); }   // si el dedo quedó apoyado mientras volaba, retoma desde acá
  });
  const soltar = (e, cancelado) => {
    const habia = dedos.delete(e.pointerId);
    if (dedos.size) { if (modo === "libre") empezarGesto(); return; }
    gesto = null;
    // Inercia corta: sigue con la velocidad de los últimos ~100 ms y frena suave
    if (habia && !cancelado && historial.length > 2 && modo === "libre") {
      const ult = historial.at(-1), ahora = performance.now();
      const pri = historial.find(h => ult.t - h.t < 110) || historial[0], dt = (ult.t - pri.t) / 1000;
      if (ahora - ult.t < 110 && dt > .015) {   // si se quedó quieto antes de soltar, no sigue
        const vx = (ult.x - pri.x) / dt, vz = (ult.z - pri.z) / dt, v = Math.hypot(vx, vz), tope = estado.d * 1.2;
        if (v > 1.5) inercia = { vx: vx * Math.min(1, tope / v) * .75, vz: vz * Math.min(1, tope / v) * .75 };
      }
    }
    historial = [];
  };
  lienzoMapa.addEventListener("pointercancel", e => { soltar(e, true); toque = null; });
  lienzoMapa.addEventListener("pointerup", e => {
    soltar(e, false);
    if (!toque || Math.hypot(e.clientX - toque.x, e.clientY - toque.y) > 10 || performance.now() - toque.t > 350) { toque = null; return; }
    toque = null;
    if (modo === "recorrido") { saltarAlFinal(); return; }
    if (!pantallaCompleta) { alTocar?.(); return; }
    const ahora = performance.now();
    if (ahora - ultimoToque < 320) {   // doble toque: acerca justo donde tocaste
      ultimoToque = 0; inercia = null;
      const punto = puntoPiso(e.clientX, e.clientY);
      if (punto) animarA({ centro: punto, d: estado.d * .5, giro: estado.giro, incl: estado.incl }, .4);
    } else ultimoToque = ahora;
  });
  lienzoMapa.addEventListener("contextmenu", e => { if (pantallaCompleta) e.preventDefault(); });
  // Ruedita del mouse / pellizco del trackpad: acerca hacia donde está el puntero.
  // Dentro de la página la ruedita baja la página (salvo el pellizco del trackpad, que viene con ctrlKey).
  lienzoMapa.addEventListener("wheel", e => {
    if (!pantallaCompleta && !e.ctrlKey) return;
    e.preventDefault();
    if (modo !== "libre") tomarControl();
    inercia = null; anim = null;
    aplicar();
    const ancla = puntoPiso(e.clientX, e.clientY);
    estado.d *= Math.exp(e.deltaY * (e.ctrlKey ? .01 : .0012)); limitar();
    if (ancla) pegarAncla(ancla, e.clientX, e.clientY); else aplicar();
  }, { passive: false });
  // Safari (iPhone) agranda toda la página al pellizcar: en pantalla completa el pellizco es solo para el mapa
  for (const ev of ["gesturestart", "gesturechange"]) cont.addEventListener(ev, e => { if (pantallaCompleta) e.preventDefault(); });

  function modoManejo(completa) {
    pantallaCompleta = completa; dedos.clear(); gesto = null; inercia = null;
    lienzoMapa.style.touchAction = completa ? "none" : "manipulation";   // adentro de la página, el dedo baja la página
    lienzoMapa.style.cursor = completa ? "grab" : "pointer";
  }
  modoManejo(false);

  // ---------- Poses de cámara y animaciones ----------
  let viaje = null, anim = null, u = 0, vel = 7, tArranque = 0;
  function poseFinal() {
    const k = camera.aspect < .9 ? 1.45 : 1.15;
    return { centro: centroMesa.clone().add(new THREE.Vector3(0, 0, -1.5)), d: Math.hypot(19, 10) * k, giro: modo === "libre" ? estado.giro : 0, incl: Math.atan2(10, 19) };
  }
  function poseArriba() {
    const tv = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const H = Math.max((largoSalon / 2 + 3) / tv, (anchoSalon / 2 + 2) / (tv * camera.aspect));
    return { centro: new THREE.Vector3(0, 0, 0), d: Math.min(LIM.dMax, H), giro: 0, incl: .02 };
  }
  function pose3D() {
    const k = THREE.MathUtils.clamp(.9 / camera.aspect, 1, 1.5) * Math.max(1, anchoSalon / 55.5, largoSalon / 61.25);   // salones más grandes: la cámara se aleja
    return { centro: new THREE.Vector3(4, 0, 2), d: Math.min(LIM.dMax, 60 * k), giro: Math.atan2(-12, 40), incl: Math.atan2(41.76, 40) };
  }
  // Cámara actual pasada a "centro, distancia, giro, inclinación" (sin limitar)
  function poseActual() {
    const o = camera.position.clone().sub(mira), d = Math.max(.5, o.length());
    return { centro: mira.clone(), d, giro: Math.atan2(o.x, o.z), incl: Math.acos(THREE.MathUtils.clamp(o.y / d, -1, 1)) };
  }
  // Desde el recorrido (cámara libre): vuela en un arco suave hasta la pose y después la deja manejable
  function viajarA(p, dur = 1.3) {
    const de = poseActual(), giro = de.giro + Math.atan2(Math.sin(p.giro - de.giro), Math.cos(p.giro - de.giro));
    viaje = { de, a: { ...p, giro, centro: p.centro.clone().setY(0) }, destino: p, t: 0, dur };
    anim = null; modo = "viaje";
  }
  const vPose = { centro: new THREE.Vector3(), d: 1, giro: 0, incl: 0 };
  function mezclarPoses(A, B, e, out) {
    out.centro.lerpVectors(A.centro, B.centro, e);
    out.d = Math.exp(THREE.MathUtils.lerp(Math.log(A.d), Math.log(B.d), e));
    out.giro = THREE.MathUtils.lerp(A.giro, B.giro, e); out.incl = THREE.MathUtils.lerp(A.incl, B.incl, e);
    return out;
  }
  const salida = t => 1 - Math.pow(1 - t, 3);   // arranca rápido y frena suave (para botones y gestos)
  // Ya manejable: anima los 4 números (gira por el camino más corto)
  function animarA(p, dur = .45) {
    if (modo !== "libre") return viajarA(p, dur);
    const giro = estado.giro + Math.atan2(Math.sin(p.giro - estado.giro), Math.cos(p.giro - estado.giro));
    anim = { de: { centro: estado.centro.clone(), d: estado.d, giro: estado.giro, incl: estado.incl }, a: { ...p, giro, centro: p.centro.clone().setY(0) }, t: 0, dur, curva: dur <= .5 ? salida : suave };
    inercia = null;
  }
  function liberar() { modo = "libre"; aplicar(); alTerminar?.(); }

  const INTRO = 12;   // metros de "toma de presentación" antes de entrar al túnel
  function poseDelRecorrido(d, pos, objetivo) {
    const k = entre(ruta.metrosTunel - 1, ruta.metrosTunel + 9, d);   // 0 dentro del túnel, 1 ya en la pista
    const ki = entre(-INTRO, -1, d);                                   // 0 al principio de la presentación, 1 ya en la boca
    ruta.puntoEn(d - THREE.MathUtils.lerp(12, THREE.MathUtils.lerp(4, 10, k), ki), pos).y = THREE.MathUtils.lerp(3, THREE.MathUtils.lerp(1.8, 9, k), ki);
    ruta.puntoEn(d + THREE.MathUtils.lerp(INTRO + 2, THREE.MathUtils.lerp(6, 9, k), ki), objetivo).y = THREE.MathUtils.lerp(5.2, THREE.MathUtils.lerp(1.5, 0, k), ki);
  }
  function arrancarRecorrido() {
    if (!ruta) { viajarA(poseFinal(), 1.6); return; }
    u = -INTRO; vel = ruta.largo / THREE.MathUtils.clamp(ruta.largo / 7, 6, 13);
    matCinta.uniforms.uRevelado.value = 0;
    poseDelRecorrido(u, camera.position, mira); camera.lookAt(mira);
    pS.copy(camera.position); mS.copy(mira);
    caminante.visible = true; viaje = anim = inercia = null; modo = "recorrido"; tArranque = t; llegada = -9;
  }
  function saltarAlFinal() {
    if (modo !== "recorrido") return;
    u = ruta.largo; matCinta.uniforms.uRevelado.value = ruta.largo + 1;
    ruta.puntoEn(u, caminante.position);
    viajarA(poseFinal(), .9); llegada = t;
  }

  // ---------- Ambientación de evento ----------
  // Luces de color contra las paredes (uplights).
  // Todo en UN solo objeto de puntos (cada lamparita es un brillo) y una sola línea para los cables.
  const guirnaldas = (() => {
    const pos = [], col = [], tam = [], cable = [];
    const cA = new THREE.Color(0xffd9a0), cB = new THREE.Color(0xfff3dc);
    const xIzq = X(P.x1 + 6), xDer = X(P.x2 - 6), yMin = Math.min(...salon.mesas.map(m => m.y)), yMax = Math.max(...salon.mesas.map(m => m.y));
    const filas = 0, alto = 5.2, panza = 1.1;   // sin guirnaldas colgando: solo las luces de color de las paredes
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
      for (let i = 0; i <= n; i++, k++) { pos.push(X(ax + (bx - ax) * i / n), 1.6, Z(ay + (by - ay) * i / n)); col.push(...(k % 2 ? cV : cR).clone().multiplyScalar(1.05).toArray()); tam.push(12); }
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
    return m;
  })();

  // ---------- CUADRO A CUADRO ----------
  const reloj = new THREE.Clock(); let t = 0;
  const pDeseada = new THREE.Vector3(), mDeseada = new THREE.Vector3(), pS = new THREE.Vector3(), mS = new THREE.Vector3();
  let llegada = -9;   // momento en que el recorrido llegó a la mesa (el marcador hace un saltito)
  let cuadros = 0, acumulado = 0, ignorar = 40;

  function cuadro() {
    const dt = Math.min(.05, reloj.getDelta()); t += dt;
    matCinta.uniforms.uTiempo.value = t;
    tunel.animar(t);
    bola.rotation.y = t * .5; brillitos.uniforms.uT.value = t; brillitos.uniforms.uPR.value = pr;
    lucesPista.uniforms.uT.value = t; guirnaldas.uniforms.uT.value = t; guirnaldas.uniforms.uPR.value = pr; guirnaldas.uniforms.uAlto.value = renderer.domElement.height / pr;
    neon.color.copy(neonBase).multiplyScalar(.72 + .28 * Math.sin(t * 2.2));   // el neón "respira"
    lamparitas.opacity = Math.sin(t * 6) > -.2 ? 1 : .35;   // las lamparitas del cartel titilan
    for (const h of haces) { h.g.rotation.z = Math.sin(t * .5 + h.fase) * .35; h.g.rotation.x = .25 + Math.sin(t * .37 + h.fase) * .15; }
    // Latido de la mesa destacada
    const lat = .5 + .5 * Math.sin(t * 4);
    for (const d of destacadas) { d.mesa.material.emissiveIntensity = .3 + .45 * lat; d.halo.material.opacity = .3 + .35 * lat; }
    const tl = t - llegada, salto = tl < .9 ? Math.sin(Math.PI * tl / .9) * (1 - tl / .9) * 1.6 : 0;
    pin.position.y = 2.8 + Math.sin(t * 2) * .25 + salto;   // el marcador flota (y da un saltito al llegar)
    const o = (t * .6) % 1; onda.scale.setScalar(rMesa + o * 3.2); onda.material.opacity = (1 - o) * .9;

    if (modo === "recorrido") {
      // arranca suave, va parejo y frena suave en los últimos metros
      const frena = THREE.MathUtils.clamp((ruta.largo - u) / 7, .22, 1);
      u = Math.min(ruta.largo, u + vel * dt * Math.min(1, .3 + (t - tArranque) * 1.4) * (u < -2 ? .75 : 1) * frena);
      matCinta.uniforms.uRevelado.value = u + .4;
      ruta.puntoEn(u, caminante.position);
      caminante.position.y = Math.abs(Math.sin(t * 9)) * .12;
      poseDelRecorrido(u, pDeseada, mDeseada);
      // Doble suavizado: las curvas del camino se sienten redondas, sin tirones
      const s1 = 1 - Math.exp(-dt * 5), s2 = 1 - Math.exp(-dt * 4.2);
      pS.lerp(pDeseada, s1); mS.lerp(mDeseada, s1);
      camera.position.lerp(pS, s2); mira.lerp(mS, s2); camera.lookAt(mira);
      if (u >= ruta.largo) { viajarA(poseFinal(), 2); llegada = t; }
    } else if (modo === "viaje") {
      viaje.t += dt / viaje.dur; const e = suave(Math.min(1, viaje.t));
      mezclarPoses(viaje.de, viaje.a, e, vPose);
      posDe(vPose, camera.position); mira.copy(vPose.centro); camera.lookAt(mira);
      if (viaje.t >= 1) {
        const p = viaje.destino; viaje = null;
        estado.centro.copy(p.centro).setY(0); estado.d = p.d; estado.giro = p.giro; estado.incl = p.incl; limitar();
        liberar();
      }
    } else if (modo === "libre") {
      if (anim) {
        anim.t += dt / anim.dur;
        mezclarPoses(anim.de, anim.a, anim.curva(Math.min(1, anim.t)), estado);
        if (anim.t >= 1) anim = null;
        limitar();
      } else if (inercia && !dedos.size) {
        estado.centro.x += inercia.vx * dt; estado.centro.z += inercia.vz * dt;
        const f = Math.exp(-dt * 6); inercia.vx *= f; inercia.vz *= f;
        if (Math.hypot(inercia.vx, inercia.vz) < .3) inercia = null;
        limitar();
      }
      // Muy lejos, el salón se va centrando solo (así nunca se pierde de vista)
      if (!dedos.size && !anim && estado.d > 75) {
        const k = Math.min(1, (estado.d - 75) / 60) * (1 - Math.exp(-dt * 3));
        estado.centro.x -= estado.centro.x * k; estado.centro.z -= estado.centro.z * k;
      }
      aplicar();
    }
    escalarCarteles();
    // La niebla empieza siempre detrás del salón: alejando el zoom se sigue viendo todo
    const dCam = camera.position.distanceTo(mira);
    scene.fog.near = dCam + 30; scene.fog.far = dCam + 280;
    cieloGrupo.position.copy(camera.position);
    numeros.material.uniforms.uGiro.value = Math.atan2(camera.position.x - mira.x, camera.position.z - mira.z);   // números siempre derechos
    dibujar(dt);

    // Calidad automática: si van menos de ~45 cuadros por segundo, baja la resolución
    if (ignorar > 0) { ignorar--; return; }
    acumulado += dt; cuadros++;
    if (cuadros === 60) {
      if (acumulado / cuadros > 1 / 45) {
        if (resplandor && !resplandor.off) { resplandor.off = true; ignorar = 30; }   // primero se apaga el resplandor
        else if (pr > 1) { pr = Math.max(1, pr - (pr > 2 ? .5 : .25)); renderer.setPixelRatio(pr); medir(); ignorar = 20; }
      }
      cuadros = 0; acumulado = 0;
    }
  }

  // ---------- Tamaño y pausa cuando no se ve ----------
  function medir() {
    const w = cont.clientWidth, h = cont.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
    if (resplandor) { resplandor.comp.setPixelRatio(Math.min(pr, 2)); resplandor.comp.setSize(w, h); }
  }
  const ro = new ResizeObserver(medir); ro.observe(cont); medir();
  let andando = false;
  function setVisible(v) {
    if (v === andando) return;
    andando = v; reloj.getDelta();
    renderer.setAnimationLoop(v ? cuadro : null);
  }
  // Pose inicial: el salón entero en 3D
  Object.assign(estado, pose3D()); aplicar();
  for (const tx of texturas) { renderer.initTexture(tx); await ceder(); }
  await ceder();
  if (renderer.compileAsync) await renderer.compileAsync(scene, camera); else renderer.compile(scene, camera);
  if (resplandor) { resplandor.comp.render(0); await ceder(); }   // deja listos los efectos del resplandor antes de mostrarse

  const quitarRecorrido = () => { if (ruta) matCinta.uniforms.uRevelado.value = ruta.largo + 1; caminante.visible = false; };
  return {
    tipo: "3d",
    // Muestra una familia: resalta sus mesas y prepara el recorrido (todavía no lo arranca)
    mostrar(lista, rutaCalc, extra = {}) {
      destacar(lista); ponerRuta(rutaCalc?.puntos);
      // Saludo personal en la pantalla del escenario y en el letrero de la entrada
      const mt = lista.length ? textoMesas(lista.map(m => m.numero)) : null;
      dibujarPantalla(extra.nombre || null, mt); cartelera.ponerNombre(extra.nombre || null);
      modo = "espera"; viaje = anim = inercia = null; dedos.clear(); gesto = null;
      if (ruta) { poseDelRecorrido(-INTRO, camera.position, mira); camera.lookAt(mira); }
      dibujar(0);
    },
    arrancar: arrancarRecorrido,
    repetir: arrancarRecorrido,
    vistaArriba() { if (modo === "recorrido") saltarAlFinal(); quitarRecorrido(); animarA(poseArriba(), 1.1); },
    vista3D() { if (modo === "recorrido") saltarAlFinal(); quitarRecorrido(); animarA(pose3D(), 1.1); },
    alTerminar(f) { alTerminar = f; },
    // Botones + y −: acercan o alejan suave hacia donde se está mirando
    zoom(f) {
      if (modo === "recorrido") { saltarAlFinal(); return; }
      if (modo !== "libre") tomarControl();
      animarA({ centro: estado.centro.clone(), d: THREE.MathUtils.clamp(estado.d * f, LIM.dMin, LIM.dMax), giro: estado.giro, incl: estado.incl }, .35);
    },
    miMesa() { if (modo === "recorrido") saltarAlFinal(); else animarA(poseFinal(), .9); },
    modoManejo,
    alTocar(f) { alTocar = f; },
    // Botones ⟲ ⟳: gira la vista alrededor de lo que se está mirando
    girar(grados) {
      if (modo === "recorrido") { saltarAlFinal(); return; }
      if (modo !== "libre") tomarControl();
      animarA({ centro: estado.centro.clone(), d: estado.d, giro: estado.giro + THREE.MathUtils.degToRad(grados), incl: estado.incl }, .45);
    },
    setVisible,
  };
}
