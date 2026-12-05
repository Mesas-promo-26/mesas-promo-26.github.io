// =====================================================================
// vista3d.js — El salón en 3D con Three.js, estilo maqueta formal.
// Pensado para celulares baratos: materiales simples (sin sombras ni
// postprocesado), las 153 mesas en UN solo objeto (InstancedMesh), los
// números de todas las mesas en UNA sola textura, y la calidad (pixelRatio)
// baja sola si el celular no llega a ~45 cuadros por segundo.
// El manejo con el dedo está hecho a medida (ver "MANEJO DEL MAPA").
// =====================================================================
import * as THREE from "three";

const ROJO = 0xd7263d, FONDO = 0x0d0e12;
const suave = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;   // curva de aceleración
// Deja respirar al celular entre pedazo y pedazo del armado (así nada se traba)
const ceder = () => new Promise(r => globalThis.scheduler?.yield ? scheduler.yield().then(r) : setTimeout(r, 0));
// Achica la letra hasta que el texto entre en el ancho disponible (para nombres largos)
const ajustar = (g, txt, anchoMax, tam, molde) => { do { g.font = molde(tam); } while (g.measureText(txt).width > anchoMax && (tam -= 2) > 14); };
const textoMesas = n => n.length === 1 ? `MESA ${n[0]}` : n.length === 2 ? `MESAS ${n[0]} Y ${n[1]}` : `MESAS ${n[0]} A ${n.at(-1)}`;
const entre = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const FUENTE = "Archivo, Arial, sans-serif";

export async function crearVista3D(cont, salon) {
  const cfg = salon.cfg, S = cfg.escala_m_por_px, P = cfg.paredes, E = cfg.estacionamiento, TU = salon.tunel;
  // Pasaje de píxeles del croquis a metros. El centro del salón queda en (0,0).
  const OX = (P.x1 + P.x2) / 2, OZ = (P.y1 + P.y2) / 2;
  const X = px => (px - OX) * S, Z = py => (py - OZ) * S;
  const anchoSalon = (P.x2 - P.x1) * S, largoSalon = (P.y2 - P.y1) * S;

  try { await document.fonts.load(`800 40px Archivo`); await document.fonts.load("italic 900 40px Saira"); } catch (e) {}

  // ---------- Motor ----------
  const maxPR = Math.min(2, devicePixelRatio || 1);
  let pr = (navigator.hardwareConcurrency || 8) <= 4 ? Math.min(maxPR, 1.5) : maxPR;   // celulares flojos arrancan más livianos
  const renderer = new THREE.WebGLRenderer({ antialias: maxPR < 1.5, powerPreference: "high-performance" });
  renderer.setPixelRatio(pr);
  renderer.setClearColor(FONDO);
  cont.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(FONDO, 80, 200);   // se ajusta en cada cuadro según qué tan lejos está la cámara
  const cieloGrupo = new THREE.Group(); scene.add(cieloGrupo);   // el cielo acompaña a la cámara
  cieloGrupo.add(new THREE.Mesh(new THREE.SphereGeometry(260, 24, 12), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: `varying float vY; void main(){ vY = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
    // cielo de noche sobrio: casi negro arriba, gris azulado en el horizonte
    fragmentShader: `varying float vY; void main(){ float h = clamp(vY, 0., 1.);
      gl_FragColor = vec4(mix(vec3(.075,.08,.095), vec3(.03,.032,.04), smoothstep(0., .45, h)), 1.); }`,
  })));
  // Campo alrededor del terreno: al alejarse no queda un vacío negro
  {
    const campo = new THREE.Mesh(new THREE.CircleGeometry(700, 48), new THREE.MeshBasicMaterial({ color: 0x121611 }));
    campo.rotation.x = -Math.PI / 2; campo.position.y = -.12; scene.add(campo);
  }
  const camera = new THREE.PerspectiveCamera(50, 1, .3, 900);
  // Luz pareja de maqueta: cielo claro + rebote cálido del piso, y una luz principal de costado
  scene.add(new THREE.HemisphereLight(0xf4f2ee, 0x4a4239, 1.45));
  const sol = new THREE.DirectionalLight(0xfff4e6, 1.35); sol.position.set(-25, 45, 30); scene.add(sol);

  const mat = c => new THREE.MeshLambertMaterial({ color: c });
  const bordeMat = new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: .28 });

  // Una caja. x1..y2 en px del croquis, alto en metros.
  function caja(x1, y1, x2, y2, alto, color, { y0 = 0, borde = true, material } = {}) {
    const g = new THREE.BoxGeometry((x2 - x1) * S, alto, (y2 - y1) * S);
    const m = new THREE.Mesh(g, material || mat(color));
    m.position.set(X((x1 + x2) / 2), y0 + alto / 2, Z((y1 + y2) / 2));
    scene.add(m);
    if (borde) m.add(new THREE.LineSegments(new THREE.EdgesGeometry(g), bordeMat));
    return m;
  }

  // ---------- Texturas dibujadas en un canvas (sin descargar imágenes) ----------
  const texturas = [];   // se suben a la placa de video de a una, al final
  const textura = cv => { const t = new THREE.CanvasTexture(cv); texturas.push(t); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy()); return t; };
  const lienzo = (w, h) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return [c, c.getContext("2d")]; };

  // Posiciones útiles del túnel y la ruta (en px del croquis)
  const ini = cfg.entrada.inicio;
  // Camino de afuera: portón (sobre la calle de tierra) → ~50 m con el estacionamiento a la derecha → boca del túnel
  const camino = [ini, ...(cfg.entrada.camino || []), TU.a];
  const calleX1 = ini[0] + 22, calleX2 = calleX1 + 84;                 // calle de tierra, a la derecha de todo
  const rutaY1 = Math.max(P.y2, E.y2) + 170, rutaY2 = rutaY1 + 92;     // Ruta 41, abajo (del lado de las mesas)
  const postes = [];
  for (let x = camino[camino.length - 2][0] + 120; x < ini[0] - 40; x += 260) postes.push([x, ini[1] - 46]);
  postes.push([E.x1 + 80, E.y1 + 60], [(E.x1 + E.x2) / 2, E.y1 + 60], [E.x2 - 80, E.y1 + 60]);

  await ceder();
  // ---------- PISO: un solo canvas con ruta, estacionamiento, salón, pista, pasillo y alfombras ----------
  {
    const pi = cfg.pista, pa = cfg.pasillo, Zm = cfg.recorrido.zona_mesas;
    const FX0 = Math.min(P.x1, E.x1) - 72, FX1 = calleX2 + 70, FY0 = Math.min(P.y1, E.y1) - 100, FY1 = rutaY2 + 60, k = .8;
    const [c, g] = lienzo(Math.round((FX1 - FX0) * k), Math.round((FY1 - FY0) * k));
    g.setTransform(k, 0, 0, k, -FX0 * k, -FY0 * k);
    g.fillStyle = "#121611"; g.fillRect(FX0, FY0, FX1 - FX0, FY1 - FY0);   // afuera: pasto de noche
    let semilla = 7; const azar = () => ((semilla = (semilla * 16807) % 2147483647) / 2147483647);   // azar "fijo"
    const manchas = (x1, y1, x2, y2, n, r1, r2, colores) => {
      for (let i = 0; i < n; i++) {
        g.fillStyle = colores[i % colores.length];
        g.beginPath(); g.ellipse(x1 + azar() * (x2 - x1), y1 + azar() * (y2 - y1), r1 + azar() * (r2 - r1), (r1 + azar() * (r2 - r1)) * .6, azar() * 3, 0, 7); g.fill();
      }
    };
    manchas(FX0, FY0, FX1, FY1, 120, 10, 40, ["rgba(26,34,22,.6)", "rgba(10,13,9,.5)"]);
    // Ruta 41 (abajo, de lado a lado) con línea amarilla discontinua y banquinas
    g.fillStyle = "#1c1c20"; g.fillRect(FX0, rutaY1, FX1 - FX0, rutaY2 - rutaY1);
    g.fillStyle = "rgba(230,230,230,.5)"; g.fillRect(FX0, rutaY1 + 4, FX1 - FX0, 2); g.fillRect(FX0, rutaY2 - 6, FX1 - FX0, 2);
    g.strokeStyle = "#c9a227"; g.lineWidth = 3; g.setLineDash([34, 26]);
    g.beginPath(); g.moveTo(FX0, (rutaY1 + rutaY2) / 2); g.lineTo(FX1, (rutaY1 + rutaY2) / 2); g.stroke(); g.setLineDash([]);
    // Calle de tierra (a la derecha), sale de la Ruta 41 hacia arriba
    g.fillStyle = "#3a3024"; g.fillRect(calleX1, FY0, calleX2 - calleX1, rutaY1 - FY0);
    manchas(calleX1, FY0, calleX2, rutaY1, 60, 5, 16, ["rgba(70,56,38,.5)", "rgba(24,19,13,.4)"]);
    // Estacionamiento de tierra con algo de pasto
    g.fillStyle = "#2c241b"; g.fillRect(E.x1, E.y1, E.x2 - E.x1, E.y2 - E.y1);
    manchas(E.x1, E.y1, E.x2, E.y2, 150, 6, 26, ["rgba(58,46,32,.5)", "rgba(24,19,13,.45)", "rgba(70,56,38,.3)"]);
    manchas(E.x1, E.y1, E.x1 + 40, E.y2, 30, 5, 18, ["rgba(40,56,28,.8)"]);
    manchas(E.x2 - 40, E.y1, E.x2, E.y2, 30, 5, 18, ["rgba(40,56,28,.8)"]);
    manchas(E.x1, E.y1, E.x2, E.y2, 50, 3, 9, ["rgba(44,62,30,.7)"]);
    // Camino de entrada: del portón hasta el túnel (tierra apisonada con borde de pasto)
    g.lineJoin = "round"; g.lineCap = "butt";
    for (const [ancho, color] of [[78, "#2a2419"], [62, "#57483a"]]) {
      g.strokeStyle = color; g.lineWidth = ancho;
      g.beginPath(); g.moveTo(calleX1 + 10, ini[1]); camino.forEach(([x, y]) => g.lineTo(x, y)); g.stroke();
    }
    // Charcos de luz cálida debajo de los postes (suaves)
    for (const [px, py] of postes) {
      const lz = g.createRadialGradient(px, py, 0, px, py, 150);
      lz.addColorStop(0, "rgba(255,214,160,.16)"); lz.addColorStop(1, "rgba(255,214,160,0)");
      g.fillStyle = lz; g.fillRect(px - 150, py - 150, 300, 300);
    }
    // Piso del salón
    g.fillStyle = "#26252b"; g.fillRect(P.x1, P.y1, P.x2 - P.x1, P.y2 - P.y1);
    // Zona de mesas: alfombra gris grafito con un dibujo muy suave
    g.fillStyle = "#1f1e24"; g.fillRect(Zm.x1, Zm.y1, Zm.x2 - Zm.x1, Zm.y2 - Zm.y1);
    {
      const [pc, pg] = lienzo(24, 24);
      pg.strokeStyle = "rgba(255,255,255,.035)"; pg.lineWidth = 1;
      pg.beginPath(); pg.moveTo(12, 0); pg.lineTo(24, 12); pg.lineTo(12, 24); pg.lineTo(0, 12); pg.closePath(); pg.stroke();
      g.fillStyle = g.createPattern(pc, "repeat"); g.fillRect(Zm.x1, Zm.y1, Zm.x2 - Zm.x1, Zm.y2 - Zm.y1);
    }
    // Pista: piso de madera (tablas con juntas desfasadas)
    {
      const tabla = 14, largoT = 90;
      for (let y = pi.y1, f = 0; y < pi.y2; y += tabla, f++) {
        for (let x = pi.x1 - (f % 3) * 30; x < pi.x2; x += largoT) {
          const x1 = Math.max(x, pi.x1), x2 = Math.min(x + largoT, pi.x2), tono = 40 + Math.floor(azar() * 14);
          g.fillStyle = `rgb(${tono + 30},${tono + 14},${tono})`; g.fillRect(x1, y, x2 - x1, Math.min(tabla, pi.y2 - y));
          g.fillStyle = "rgba(0,0,0,.28)"; g.fillRect(x1, y, 1.2, Math.min(tabla, pi.y2 - y));
        }
        g.fillStyle = "rgba(0,0,0,.22)"; g.fillRect(pi.x1, y, pi.x2 - pi.x1, 1);
      }
      g.strokeStyle = "rgba(225,215,195,.35)"; g.lineWidth = 3; g.strokeRect(pi.x1, pi.y1, pi.x2 - pi.x1, pi.y2 - pi.y1);
    }
    // Pasillo central: alfombra bordó con filetes claros
    g.fillStyle = "#4a1820"; g.fillRect(pa.x1 + 4, pa.y1, pa.x2 - pa.x1 - 8, pa.y2 - pa.y1);
    g.fillStyle = "rgba(225,205,160,.5)"; g.fillRect(pa.x1 + 6, pa.y1, 1.5, pa.y2 - pa.y1); g.fillRect(pa.x2 - 7.5, pa.y1, 1.5, pa.y2 - pa.y1);
    // Alfombra del túnel, desde donde se arranca hasta adentro del salón
    g.strokeStyle = "#5a1a24"; g.lineWidth = TU.ancho - 16; g.lineCap = "butt";
    g.beginPath(); g.moveTo(TU.a[0] - TU.ux * 12, TU.a[1] - TU.uy * 12); g.lineTo(TU.b[0] + TU.ux * 14, TU.b[1] + TU.uy * 14); g.stroke();
    // Sombras suaves pintadas en el piso (no cuestan nada al moverse)
    for (const m of salon.mesas) {
      const sg = g.createRadialGradient(m.x + 3, m.y + 4, m.r * .7, m.x + 3, m.y + 4, m.r * 1.45);
      sg.addColorStop(0, "rgba(0,0,0,.5)"); sg.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = sg; g.fillRect(m.x - m.r * 1.8, m.y - m.r * 1.8, m.r * 3.6, m.r * 3.6);
    }
    for (const z of cfg.zonas) {
      g.save();
      if (z.angulo != null) { g.translate(z.cx, z.cy); g.rotate(z.angulo * Math.PI / 180); }
      const [x1, y1, x2, y2] = z.angulo != null ? [-z.largo / 2, -z.ancho / 2, z.largo / 2, z.ancho / 2] : [z.x1, z.y1, z.x2, z.y2];
      for (let i = 0; i < 4; i++) { const m2 = 3 + i * 5; g.fillStyle = `rgba(0,0,0,${.15 - i * .03})`; g.fillRect(x1 - m2 + 4, y1 - m2 + 5, x2 - x1 + m2 * 2, y2 - y1 + m2 * 2); }
      g.restore();
    }
    for (const [ax, ay, bx, by, x, y, w, h] of [
      [P.x1, 0, P.x1 + 36, 0, P.x1, P.y1, 36, P.y2 - P.y1], [P.x2, 0, P.x2 - 36, 0, P.x2 - 36, P.y1, 36, P.y2 - P.y1],
      [0, P.y1, 0, P.y1 + 36, P.x1, P.y1, P.x2 - P.x1, 36], [0, P.y2, 0, P.y2 - 36, P.x1, P.y2 - 36, P.x2 - P.x1, 36]]) {
      const lg = g.createLinearGradient(ax, ay, bx, by); lg.addColorStop(0, "rgba(0,0,0,.4)"); lg.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = lg; g.fillRect(x, y, w, h);
    }
    const piso = new THREE.Mesh(new THREE.PlaneGeometry((FX1 - FX0) * S, (FY1 - FY0) * S), new THREE.MeshBasicMaterial({ map: textura(c) }));
    piso.rotation.x = -Math.PI / 2; piso.position.set(X((FX0 + FX1) / 2), 0, Z((FY0 + FY1) / 2));
    scene.add(piso);
  }

  await ceder();
  // ---------- PAREDES bajas, sin techo, con un remate claro arriba ----------
  // La pared que cruza el túnel queda abierta justo donde está el túnel (esté en el lado que esté).
  {
    const e = 5, h = P.alto_m, pared = mat(0x3a3940), remate = mat(0xd9d3c7);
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
        caja(x1, y1, x2, y2, .05, 0, { y0: h, material: remate, borde: false });
      }
    }
  }

  await ceder();
  // ---------- CARTELES flotantes (sprites con texto dibujado) ----------
  const carteles = [];
  function cartel(texto, x, y, z, tam = 1, estilo = "normal") {
    const fs = 56, [c0, g0] = lienzo(8, 8);
    const fuente = estilo === "mesa" ? `italic 900 ${fs * 1.15}px Saira, Arial Black, sans-serif` : `800 ${fs}px ${FUENTE}`;
    g0.font = fuente;
    const w = Math.ceil(g0.measureText(texto).width) + fs * 1.2, h = Math.round(fs * 1.7);
    const [c, g] = lienzo(w + 12, h + 12);
    g.translate(6, 6);
    g.beginPath(); if (g.roundRect) g.roundRect(2, 2, w - 4, h - 4, 14); else g.rect(2, 2, w - 4, h - 4);
    g.fillStyle = estilo === "mesa" ? "#d7263d" : estilo === "suelo" ? "rgba(28,28,32,.92)" : "rgba(248,246,241,.95)";
    g.fill();
    g.lineWidth = 3; g.strokeStyle = estilo === "mesa" ? "#ffffff" : estilo === "suelo" ? "rgba(255,255,255,.55)" : "rgba(0,0,0,.18)"; g.stroke();
    g.fillStyle = estilo === "normal" ? "#1d1d22" : "#fff"; g.textAlign = "center"; g.textBaseline = "middle";
    g.font = fuente; g.fillText(texto, w / 2, h / 2 + 2);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: textura(c), transparent: true, depthWrite: false, fog: false }));
    s.position.set(x, y, z); s.renderOrder = 5; scene.add(s);
    const item = { sprite: s, base: tam * 1.05, aspecto: c.width / c.height };
    carteles.push(item);
    return item;
  }
  // Mantiene los carteles legibles: de lejos crecen un poco, de cerca se achican
  const tmp = new THREE.Vector3();
  function escalarCarteles() {
    for (const c of carteles) {
      const d = camera.position.distanceTo(c.sprite.getWorldPosition(tmp));
      const s = c.base * THREE.MathUtils.clamp(d / 32, .35, 2);
      c.sprite.scale.set(s * c.aspecto, s, 1);
    }
    if (etiquetaPin) {
      const d = camera.position.distanceTo(pin.position), s = etiquetaPin.base * THREE.MathUtils.clamp(d / 26, .4, 2.4);
      etiquetaPin.sprite.scale.set(s * etiquetaPin.aspecto, s, 1);
    }
  }

  // ---------- ZONAS (escenario, barra, baños...) ----------
  let pantallaLienzo = null, pantallaTex = null;   // la pantalla del escenario (se redibuja por familia)
  for (const z of cfg.zonas) {
    let tope = z.alto_m;
    if (z.tipo === "escenario") {
      caja(z.x1, z.y1, z.x2, z.y2, z.alto_m, 0x2b2a30);
      caja(z.x1, z.y2 - 2, z.x2, z.y2 + 1, .06, 0, { y0: z.alto_m - .06, material: mat(0x8f1b2c), borde: false });   // filete bordó
      // Pantalla con el logo de la promo (y el saludo de la familia)
      const w = (z.x2 - z.x1) * S * .72, hP = w * .42, yP = z.alto_m + .4 + hP / 2;
      const pantalla = new THREE.Mesh(new THREE.PlaneGeometry(w, hP), new THREE.MeshBasicMaterial({ map: texturaPantalla() }));
      pantalla.position.set(X((z.x1 + z.x2) / 2), yP, Z(z.y1) + .25);
      scene.add(pantalla);
      const marco = new THREE.Mesh(new THREE.BoxGeometry(w + .3, hP + .3, .2), mat(0x16161a));
      marco.position.copy(pantalla.position).add(new THREE.Vector3(0, 0, -.12)); scene.add(marco);
      for (const lx of [z.x1 + 14, z.x2 - 14]) caja(lx - 10, z.y1 + 4, lx + 10, z.y1 + 24, 2.6, 0x18181c, { y0: z.alto_m });   // parlantes
      tope = yP + hP / 2;
    } else if (z.tipo === "fotos") {
      caja(z.x1, z.y1, z.x2, z.y1 + 6, z.alto_m, 0x34333a);
      const aro = new THREE.Mesh(new THREE.TorusGeometry(.55, .05, 8, 32), mat(0xe8e4dc));
      aro.position.set(X((z.x1 + z.x2) / 2), 1.5, Z(z.y2) - .2); scene.add(aro);
    } else if (z.tipo === "barra") {
      const a = z.angulo * Math.PI / 180, g = new THREE.Group();
      g.position.set(X(z.cx), 0, Z(z.cy)); g.rotation.y = -a; scene.add(g);
      const L = z.largo * S, A = z.ancho * S;
      const cuerpo = new THREE.Mesh(new THREE.BoxGeometry(L, z.alto_m, A * .45), mat(0x4a3428));
      cuerpo.position.set(0, z.alto_m / 2, A * .2); g.add(cuerpo);
      cuerpo.add(new THREE.LineSegments(new THREE.EdgesGeometry(cuerpo.geometry), bordeMat));
      const tapa = new THREE.Mesh(new THREE.BoxGeometry(L + .1, .06, A * .5), mat(0xdcd6ca)); tapa.position.set(0, z.alto_m + .03, A * .2); g.add(tapa);
      const estante = new THREE.Mesh(new THREE.BoxGeometry(L, 2.4, .3), mat(0x2e2622)); estante.position.set(0, 1.2, -A * .4); g.add(estante);
      tope = 2.4;
    } else if (z.tipo === "carro") {
      caja(z.x1, z.y1, z.x2, z.y2, 1.1, 0x4a3428);
      caja(z.x1 - 4, z.y1 - 4, z.x2 + 4, z.y2 + 4, .1, 0, { y0: 2.3, material: mat(0x8f1b2c) });
      tope = 2.4;
    } else if (z.tipo === "mesa-larga") {
      caja(z.x1, z.y1, z.x2, z.y2, z.alto_m, 0xe6e0d4);
      if (z.id === "egresados") {   // camino de mesa bordó en el medio
        const hz = (z.x2 - z.x1) > (z.y2 - z.y1), m = 8;
        const [x1, y1, x2, y2] = hz ? [z.x1 + 4, (z.y1 + z.y2) / 2 - m, z.x2 - 4, (z.y1 + z.y2) / 2 + m] : [(z.x1 + z.x2) / 2 - m, z.y1 + 4, (z.x1 + z.x2) / 2 + m, z.y2 - 4];
        caja(x1, y1, x2, y2, .02, 0, { y0: z.alto_m, material: mat(0x8f1b2c), borde: false });
      }
    } else {
      caja(z.x1, z.y1, z.x2, z.y2, z.alto_m, 0x4a4950);
    }
    const [cx, cy] = z.cx != null ? [z.cx, z.cy] : [(z.x1 + z.x2) / 2, (z.y1 + z.y2) / 2];
    cartel(z.nombre, X(cx), tope + 1.5, Z(cy), z.id === "egresados" ? .85 : 1);
  }
  cartel(cfg.pista.nombre, X((cfg.pista.x1 + cfg.pista.x2) / 2), 2, Z((cfg.pista.y1 + cfg.pista.y2) / 2), 1.2);
  cartel(cfg.pasillo.nombre, X((cfg.pasillo.x1 + cfg.pasillo.x2) / 2), 1.6, Z(cfg.pasillo.y2) - 1.5, .75);
  cartel(E.nombre, X((E.x1 + E.x2) / 2), 3, Z((E.y1 + E.y2) / 2), 1.1);
  cartel(E.ruta, X((P.x1 + P.x2) / 2), 1.2, Z((rutaY1 + rutaY2) / 2), 1, "suelo");
  cartel(E.calle, X((calleX1 + calleX2) / 2), 1.2, Z((ini[1] + rutaY1) / 2), .8, "suelo");
  cartel("PORTÓN DE ENTRADA", X(ini[0] + 8), 5, Z(ini[1]), .85);
  // El portón: dos pilares y un travesaño
  for (const lado of [-1, 1]) caja(ini[0] + 4, ini[1] + lado * 42 - 7, ini[0] + 18, ini[1] + lado * 42 + 7, 3.4, 0x55555c);
  caja(ini[0] + 6, ini[1] - 49, ini[0] + 16, ini[1] + 49, .22, 0x55555c, { y0: 3.4 });

  await ceder();
  // ---------- TÚNEL de aros (todo armado "a lo largo" del túnel y después girado hacia donde va) ----------
  const grupoTunel = new THREE.Group();
  grupoTunel.position.set(X(TU.a[0]), 0, Z(TU.a[1]));
  grupoTunel.rotation.y = Math.atan2(TU.ux, TU.uy);   // el eje del túnel (local +z) apunta de la boca a la salida
  scene.add(grupoTunel);
  {
    const L = TU.largo * S, R = TU.mt * S, piernas = TU.alto_m - R, pts = [];
    pts.push(new THREE.Vector3(-R, 0, 0), new THREE.Vector3(-R, piernas, 0));
    for (let i = 1; i < 16; i++) { const a = Math.PI - Math.PI * i / 16; pts.push(new THREE.Vector3(Math.cos(a) * R, piernas + Math.sin(a) * R, 0)); }
    pts.push(new THREE.Vector3(R, piernas, 0), new THREE.Vector3(R, 0, 0));
    const curva = new THREE.CatmullRomCurve3(pts, false, "catmullrom", .1);
    const n = TU.arcos, arcos = new THREE.InstancedMesh(new THREE.TubeGeometry(curva, 48, .08, 6), new THREE.MeshLambertMaterial({ color: 0xb3203a, emissive: 0x3a0610 }), n);
    const m4 = new THREE.Matrix4();
    for (let i = 0; i < n; i++) arcos.setMatrixAt(i, m4.makeTranslation(0, 0, L * i / (n - 1)));
    grupoTunel.add(arcos);
    for (const s of [-1, 1]) {   // barandas bajas a los costados
      const b = new THREE.Mesh(new THREE.BoxGeometry(.12, .9, L), mat(0x2c2b31)); b.position.set(s * R, .45, L / 2); grupoTunel.add(b);
    }
  }
  const cartelera = carteleraBienvenida();

  await ceder();
  // ---------- AUTOS en el estacionamiento y postes de luz ----------
  {
    const lugares = [];
    // Hileras de autos a lo largo del estacionamiento (con algunos lugares vacíos)
    for (let y = E.y1 + 70; y <= E.y2 - 50; y += 115) for (let x = E.x1 + 50; x <= E.x2 - 40; x += 58)
      if ((x * 7 + y * 3) % 7 > 2) lugares.push([x, y]);
    const cuerpo = new THREE.InstancedMesh(new THREE.BoxGeometry(1.8, .7, 4.2), mat(0xffffff), lugares.length);
    const cabina = new THREE.InstancedMesh(new THREE.BoxGeometry(1.6, .55, 2.1), mat(0xffffff), lugares.length);
    const m4 = new THREE.Matrix4(), c = new THREE.Color(), tonos = [0x2a2a30, 0x4a4d55, 0x1a1a1f, 0x5a1a22, 0x9a9da4, 0x233046];
    const base4 = new THREE.Matrix4(), off = new THREE.Matrix4();
    lugares.forEach(([x, y], i) => {
      // estacionados en fila, un poco torcidos (es de tierra)
      const giro = Math.sin(i * 12.9) * .15 + (i % 2) * Math.PI, ox = Math.sin(i * 7.3) * 8, oy = Math.cos(i * 5.1) * 6;
      base4.makeRotationY(giro).setPosition(X(x + ox), 0, Z(y + oy));
      cuerpo.setMatrixAt(i, m4.multiplyMatrices(base4, off.makeTranslation(0, .55, 0)));
      cabina.setMatrixAt(i, m4.multiplyMatrices(base4, off.makeTranslation(0, 1.15, .2)));
      c.set(tonos[i % tonos.length]); cuerpo.setColorAt(i, c); cabina.setColorAt(i, c.multiplyScalar(.6));
    });
    scene.add(cuerpo, cabina);
    const palo = new THREE.InstancedMesh(new THREE.CylinderGeometry(.09, .12, 7, 6), mat(0x2f2f34), postes.length);
    const foco = new THREE.InstancedMesh(new THREE.BoxGeometry(.6, .16, .3), new THREE.MeshBasicMaterial({ color: 0xffe9c8 }), postes.length);
    postes.forEach(([x, y], i) => { palo.setMatrixAt(i, m4.makeTranslation(X(x), 3.5, Z(y))); foco.setMatrixAt(i, m4.makeTranslation(X(x), 7, Z(y))); });
    scene.add(palo, foco);
    // Árboles: la arboleda entre el camino y la Ruta 41, y una hilera junto a la ruta
    const arboles = [];
    for (let y = ini[1] + 90; y < rutaY1 - 40; y += 85) for (let x = P.x2 + 70; x < calleX1 - 40; x += 85) arboles.push([x + Math.sin(x * y) * 22, y + Math.cos(x + y) * 22]);
    for (let x = P.x1 + 20; x < P.x2 + 40; x += 95) arboles.push([x + Math.sin(x) * 20, (P.y2 + rutaY1) / 2 + Math.cos(x) * 15]);
    const tronco = new THREE.InstancedMesh(new THREE.CylinderGeometry(.14, .2, 2.4, 5), mat(0x3a2c20), arboles.length);
    const copa = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.7, 0), mat(0xffffff), arboles.length);
    const verdes = [0x24361f, 0x2d4226, 0x1e2e1a, 0x34492b], esc = new THREE.Matrix4(), esc2 = new THREE.Matrix4();
    arboles.forEach(([x, y], i) => {
      const s = .8 + ((i * 37) % 10) / 18;
      tronco.setMatrixAt(i, m4.makeTranslation(X(x), 1.2 * s, Z(y)).multiply(esc.makeScale(s, s, s)));
      copa.setMatrixAt(i, m4.makeTranslation(X(x), 3.2 * s, Z(y)).multiply(esc.makeRotationY(i)).multiply(esc2.makeScale(s, s * 1.15, s)));
      c.set(verdes[i % verdes.length]); copa.setColorAt(i, c);
    });
    scene.add(tronco, copa);
  }

  await ceder();
  // ---------- LAS 153 MESAS: un solo InstancedMesh (mesas redondas con mantel) ----------
  const ALTO_MESA = .78, rMesa = salon.mesas[0].r * S;
  const geoMesa = new THREE.CylinderGeometry(rMesa, rMesa * 1.07, ALTO_MESA, 28);
  const mesas = new THREE.InstancedMesh(geoMesa, mat(0xffffff), salon.mesas.length);
  {
    const m4 = new THREE.Matrix4();
    salon.mesas.forEach((m, i) => { m4.makeTranslation(X(m.x), ALTO_MESA / 2, Z(m.y)); mesas.setMatrixAt(i, m4); });
    scene.add(mesas);
  }
  const colorMesa = new THREE.Color(0xf3efe7), colorApagada = new THREE.Color(0xd3cec4);

  // Números de TODAS las mesas: una sola "hoja" con los 153 números y un cuadradito por mesa.
  // Los cuadraditos giran en la placa de video según desde dónde mira la cámara (siempre derechos),
  // y cada uno sabe si su mesa está marcada (número blanco) o no (número gris oscuro).
  const numeros = (() => {
    const n = salon.mesas.length, COL = 8, FIL = Math.ceil(n / COL), CW = 128, CH = 72;
    const [c, g] = lienzo(COL * CW, FIL * CH);
    g.textAlign = "center"; g.textBaseline = "middle"; g.font = "italic 900 50px Saira, Arial Black, sans-serif"; g.fillStyle = "#fff";
    const celda = new Float32Array(n), marcada = new Float32Array(n);
    salon.mesas.forEach((m, i) => {
      g.fillText(String(m.numero), (i % COL) * CW + CW / 2, Math.floor(i / COL) * CH + CH / 2 + 3); celda[i] = i;
    });
    const geo = new THREE.PlaneGeometry(40 * S, 40 * S * CH / CW);
    geo.setAttribute("celda", new THREE.InstancedBufferAttribute(celda, 1));
    const attMarca = new THREE.InstancedBufferAttribute(marcada, 1); geo.setAttribute("marcada", attMarca);
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uMapa: { value: textura(c) }, uGiro: { value: 0 }, uApagar: { value: 0 }, uGrilla: { value: new THREE.Vector2(COL, FIL) } },
      vertexShader: `attribute float celda, marcada; uniform float uGiro; uniform vec2 uGrilla; varying vec2 vUv; varying float vM;
        void main(){
          float co = cos(uGiro), si = sin(uGiro);
          vec2 p = vec2(co * position.x - si * position.y, si * position.x + co * position.y);
          vec2 cel = vec2(mod(celda, uGrilla.x), floor(celda / uGrilla.x));
          vUv = vec2((cel.x + uv.x) / uGrilla.x, (uGrilla.y - 1. - cel.y + uv.y) / uGrilla.y); vM = marcada;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p.x, 0., -p.y, 1.); }`,
      fragmentShader: `uniform sampler2D uMapa; uniform float uApagar; varying vec2 vUv; varying float vM;
        void main(){ float a = texture2D(uMapa, vUv).a; if (a < .02) discard;
          vec3 c = vM > .5 ? vec3(1.) : mix(vec3(.17,.17,.19), vec3(.33,.32,.31), uApagar);
          gl_FragColor = vec4(c, a); }`,
    });
    const im = new THREE.InstancedMesh(geo, material, n), m4 = new THREE.Matrix4();
    salon.mesas.forEach((m, i) => im.setMatrixAt(i, m4.makeTranslation(X(m.x), ALTO_MESA * 1.015 + .012, Z(m.y))));
    im.frustumCulled = false; im.renderOrder = 3; scene.add(im);
    im.userData.marcar = ids => { marcada.fill(0); salon.mesas.forEach((m, i) => { if (ids.has(m.id)) marcada[i] = 1; }); attMarca.needsUpdate = true; };
    return im;
  })();
  function pintarMesas(apagar) {
    for (let i = 0; i < salon.mesas.length; i++) mesas.setColorAt(i, apagar ? colorApagada : colorMesa);
    mesas.instanceColor.needsUpdate = true;
    numeros.material.uniforms.uApagar.value = apagar ? 1 : 0;
  }
  pintarMesas(false);

  await ceder();
  // ---------- MESA DESTACADA: mantel rojo + marcador flotante ----------
  const destacadas = [];
  const matDestacada = new THREE.MeshLambertMaterial({ color: ROJO, emissive: 0x3a0008 });
  const pin = new THREE.Group();
  {
    const cono = new THREE.Mesh(new THREE.ConeGeometry(.4, 1.1, 24), new THREE.MeshLambertMaterial({ color: ROJO, emissive: 0x2a0006 }));
    cono.rotation.x = Math.PI; cono.position.y = .55;
    const bola = new THREE.Mesh(new THREE.SphereGeometry(.52, 24, 16), new THREE.MeshLambertMaterial({ color: ROJO, emissive: 0x2a0006 }));
    bola.position.y = 1.3;
    const centro = new THREE.Mesh(new THREE.SphereGeometry(.22, 16, 10), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    centro.position.set(0, 1.33, .36);
    pin.add(cono, bola, centro);
    pin.visible = false; scene.add(pin);
  }
  let etiquetaPin = null;
  const onda = new THREE.Mesh(new THREE.RingGeometry(1, 1.08, 48), new THREE.MeshBasicMaterial({ color: ROJO, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
  onda.rotation.x = -Math.PI / 2; onda.visible = false; scene.add(onda);
  const centroMesa = new THREE.Vector3();

  function destacar(lista) {
    destacadas.forEach(d => scene.remove(d));
    destacadas.length = 0;
    if (etiquetaPin) { pin.remove(etiquetaPin.sprite); etiquetaPin.sprite.material.map.dispose(); etiquetaPin.sprite.material.dispose(); etiquetaPin = null; }
    pintarMesas(lista.length > 0);
    numeros.userData.marcar(new Set(lista.map(m => m.id)));
    if (!lista.length) { pin.visible = onda.visible = false; return; }
    centroMesa.set(0, 0, 0);
    for (const m of lista) {
      const malla = new THREE.Mesh(geoMesa, matDestacada);
      malla.scale.set(1.04, 1.015, 1.04); malla.position.set(X(m.x), ALTO_MESA * 1.015 / 2, Z(m.y));   // apenas más grande: no se pisa con la de abajo
      scene.add(malla); destacadas.push(malla);
      centroMesa.add(malla.position);
    }
    centroMesa.divideScalar(lista.length).setY(0);
    etiquetaPin = cartel(textoMesas(lista.map(m => m.numero)), 0, 2.8, 0, 1.15, "mesa");
    scene.remove(etiquetaPin.sprite); pin.add(etiquetaPin.sprite);
    carteles.pop();   // la etiqueta del marcador se escala aparte
    pin.position.copy(centroMesa); pin.visible = true;
    onda.position.set(centroMesa.x, .03, centroMesa.z); onda.visible = true;
  }

  await ceder();
  // ---------- RECORRIDO: cinta roja con flechas blancas que avanzan ----------
  let ruta = null;
  const caminante = new THREE.Group();
  {
    const bola = new THREE.Mesh(new THREE.SphereGeometry(.3, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    bola.position.y = .5;
    const aro = new THREE.Mesh(new THREE.RingGeometry(.42, .55, 32), new THREE.MeshBasicMaterial({ color: ROJO, side: THREE.DoubleSide }));
    aro.rotation.x = -Math.PI / 2; aro.position.y = .05;
    caminante.add(bola, aro); caminante.visible = false; scene.add(caminante);
  }
  const matCinta = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uTiempo: { value: 0 }, uRevelado: { value: 0 }, uColor: { value: new THREE.Color(ROJO) } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform float uTiempo, uRevelado; uniform vec3 uColor; varying vec2 vUv;
      void main(){
        float a = abs(vUv.y - .5) * 2.;                          // 0 en el centro, 1 en el borde
        float cinta = 1. - smoothstep(.72, .95, a);
        float f = fract((vUv.x - a * .45 - uTiempo * 1.6) / 1.8); // flechas ">" que avanzan despacio
        float flecha = smoothstep(.0, .04, f) * (1. - smoothstep(.16, .22, f)) * (1. - smoothstep(.62, .8, a));
        float corte = 1. - smoothstep(uRevelado - .6, uRevelado, vUv.x);   // la línea se dibuja a medida que avanza
        vec3 c = mix(uColor, vec3(1.), flecha * .95);
        gl_FragColor = vec4(c, cinta * corte * .95);
      }`,
  });

  function ponerRuta(puntosPx) {
    if (ruta) { scene.remove(ruta.malla); ruta.malla.geometry.dispose(); ruta = null; }
    caminante.visible = false;
    if (!puntosPx || puntosPx.length < 2) return;
    const px = puntosPx.map(([x]) => X(x)), pz = puntosPx.map(([, y]) => Z(y));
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
    // Cinta: un punto cada 25 cm, con ancho de 60 cm
    const pasos = Math.max(2, Math.ceil(largo / .25)), pos = [], uv = [], idx = [], a = new THREE.Vector3(), b = new THREE.Vector3(), p = new THREE.Vector3();
    for (let i = 0; i <= pasos; i++) {
      const d = largo * i / pasos;
      puntoEn(d, p); puntoEn(Math.min(largo, d + .3), a); puntoEn(Math.max(0, d - .3), b);
      let tx = a.x - b.x, tz = a.z - b.z; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
      const w = .32;
      pos.push(p.x - tz * w, .045, p.z + tx * w, p.x + tz * w, .045, p.z - tx * w);
      uv.push(d, 0, d, 1);
      if (i < pasos) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    const malla = new THREE.Mesh(geo, matCinta); malla.frustumCulled = false; malla.renderOrder = 2;
    scene.add(malla);
    // Metros hasta la salida del túnel: ahí la cámara va bajita, después se eleva
    let afuera = 0; for (let i = 1; i < camino.length; i++) afuera += Math.hypot(camino[i][0] - camino[i - 1][0], camino[i][1] - camino[i - 1][1]);
    const metrosBoca = afuera * S, metrosTunel = (afuera + TU.largo) * S;
    ruta = { malla, largo, puntoEn, metrosTunel, metrosBoca };
  }

  // ---------- Pantalla del escenario: logo y, cuando hay familia, su saludo ----------
  function texturaPantalla() {
    pantallaLienzo = lienzo(1024, 430);
    pantallaTex = textura(pantallaLienzo[0]);
    dibujarPantalla(null, null);
    return pantallaTex;
  }
  function dibujarPantalla(nombre, mesasTxt) {
    const g = pantallaLienzo[1];
    const gr = g.createLinearGradient(0, 0, 0, 430); gr.addColorStop(0, "#17171c"); gr.addColorStop(1, "#0b0b0e");
    g.fillStyle = gr; g.fillRect(0, 0, 1024, 430);
    g.fillStyle = "#d7263d"; g.fillRect(0, 422, 1024, 8);
    g.textAlign = "center"; g.textBaseline = "middle";
    const logo = document.querySelector("img.logo"), hayLogo = logo && logo.complete && logo.naturalWidth;
    if (!nombre) {
      if (hayLogo) { const w = 760, h = w * logo.naturalHeight / logo.naturalWidth; g.drawImage(logo, (1024 - w) / 2, 180 - h / 2, w, h); }
      else { g.font = "italic 900 170px Saira, Arial Black, sans-serif"; g.fillStyle = "#fff"; g.fillText("INDU 26", 512, 190); }
      g.font = `700 40px ${FUENTE}`; g.fillStyle = "#c9c6c0"; g.fillText("P R O M O   2 0 2 6", 512, 370);
    } else {
      g.fillStyle = "#c9c6c0"; g.font = `700 38px ${FUENTE}`; g.fillText("B I E N V E N I D O S", 512, 92);
      const txt = nombre.toUpperCase();
      ajustar(g, txt, 920, 100, t => `800 ${t}px ${FUENTE}`);
      g.fillStyle = "#fff"; g.fillText(txt, 512, 214);
      g.fillStyle = "#e8475b"; g.font = `800 64px ${FUENTE}`; g.fillText(mesasTxt || "", 512, 336);
    }
    pantallaTex.needsUpdate = true;
  }

  // ---------- CARTEL DE BIENVENIDA sobre la boca del túnel (sobrio) ----------
  function carteleraBienvenida() {
    const W = 1024, H = 360, [c, g] = lienzo(W, H);
    g.fillStyle = "#141418"; g.fillRect(0, 0, W, H);
    g.strokeStyle = "#d7263d"; g.lineWidth = 10; g.strokeRect(5, 5, W - 10, H - 10);
    g.strokeStyle = "rgba(255,255,255,.25)"; g.lineWidth = 2; g.strokeRect(26, 26, W - 52, H - 52);
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillStyle = "#c9c6c0"; g.font = `700 40px ${FUENTE}`; g.fillText("B I E N V E N I D O S   A   L A", W / 2, 92);
    g.fillStyle = "#fff"; g.font = "italic 900 132px Saira, Arial Black, sans-serif"; g.fillText("INDU 2026", W / 2, 196);
    g.fillStyle = "#e8475b"; g.font = `700 36px ${FUENTE}`; g.fillText("PROMO  ·  VEGAS NIGHT", W / 2, 292);
    const ancho = 6.4, alto = ancho * H / W;
    const cartelPlano = new THREE.Mesh(new THREE.PlaneGeometry(ancho, alto), new THREE.MeshBasicMaterial({ map: textura(c), side: THREE.DoubleSide }));
    // En coordenadas del túnel, "afuera" es -z: el cartel mira hacia el estacionamiento
    cartelPlano.position.set(0, TU.alto_m + 1.45 + alto / 2, -.25); cartelPlano.rotation.set(-.12, Math.PI, 0, "YXZ");
    grupoTunel.add(cartelPlano);
    // Letrero con el nombre de la familia, colgando debajo (se dibuja en cada búsqueda)
    const [cb, gb] = lienzo(1024, 150), texB = textura(cb);
    const letrero = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 6.4 * 150 / 1024), new THREE.MeshBasicMaterial({ map: texB, transparent: true, side: THREE.DoubleSide }));
    letrero.position.set(0, TU.alto_m + .78, -.3); letrero.rotation.y = Math.PI; letrero.visible = false; grupoTunel.add(letrero);
    return { ponerNombre(nombre) {
      letrero.visible = !!nombre; if (!nombre) return;
      gb.clearRect(0, 0, 1024, 150);
      gb.fillStyle = "rgba(20,20,24,.95)"; gb.fillRect(4, 4, 1016, 142);
      gb.strokeStyle = "rgba(255,255,255,.3)"; gb.lineWidth = 3; gb.strokeRect(4, 4, 1016, 142);
      gb.textAlign = "center"; gb.textBaseline = "middle";
      gb.fillStyle = "#c9c6c0"; gb.font = `700 28px ${FUENTE}`; gb.fillText("B I E N V E N I D A   L A   F A M I L I A   D E", 512, 46);
      const txt = nombre.toUpperCase();
      ajustar(gb, txt, 940, 58, t => `800 ${t}px ${FUENTE}`);
      gb.fillStyle = "#fff"; gb.fillText(txt, 512, 102);
      texB.needsUpdate = true;
    } };
  }

  await ceder();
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
  const bordes = { x1: X(Math.min(P.x1, E.x1)) - 4, x2: X(Math.max(P.x2, calleX2)), z1: Z(Math.min(P.y1, E.y1)) - 6, z2: Z(rutaY2) };
  const mira = new THREE.Vector3();   // hacia dónde mira la cámara ahora
  function limitar() {
    estado.d = THREE.MathUtils.clamp(estado.d, LIM.dMin, LIM.dMax);
    estado.incl = THREE.MathUtils.clamp(estado.incl, .02, LIM.inclMax);
    estado.centro.x = THREE.MathUtils.clamp(estado.centro.x, bordes.x1, bordes.x2);
    estado.centro.z = THREE.MathUtils.clamp(estado.centro.z, bordes.z1, bordes.z2);
    estado.centro.y = 0;
  }
  const posDe = (e, v = new THREE.Vector3()) => v.set(
    e.centro.x + Math.sin(e.incl) * Math.sin(e.giro) * e.d, Math.cos(e.incl) * e.d, e.centro.z + Math.sin(e.incl) * Math.cos(e.giro) * e.d);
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
    const k = THREE.MathUtils.clamp(.9 / camera.aspect, 1, 1.5);
    return { centro: new THREE.Vector3(4, 0, 2), d: 60 * k, giro: Math.atan2(-12, 40), incl: Math.atan2(41.76, 40) };
  }
  // Desde el recorrido (cámara libre): vuela en línea recta hasta la pose y después la deja manejable
  function viajarA(p, dur = 1.3) {
    viaje = { dPos: camera.position.clone(), dMira: mira.clone(), aPos: posDe(p), aMira: p.centro.clone(), destino: p, t: 0, dur };
    anim = null; modo = "viaje";
  }
  // Ya manejable: anima los 4 números (gira por el camino más corto)
  function animarA(p, dur = .45) {
    if (modo !== "libre") return viajarA(p, dur);
    const giro = estado.giro + Math.atan2(Math.sin(p.giro - estado.giro), Math.cos(p.giro - estado.giro));
    anim = { de: { centro: estado.centro.clone(), d: estado.d, giro: estado.giro, incl: estado.incl }, a: { ...p, giro, centro: p.centro.clone().setY(0) }, t: 0, dur };
    inercia = null;
  }
  function liberar() { modo = "libre"; aplicar(); alTerminar?.(); }

  const INTRO = 12;   // metros de "toma de presentación" antes de entrar al túnel
  function poseDelRecorrido(d, pos, objetivo) {
    const L = THREE.MathUtils.lerp;
    const k = entre(ruta.metrosTunel - 1, ruta.metrosTunel + 9, d);   // 0 dentro del túnel, 1 ya en la pista
    const kb = entre(ruta.metrosBoca - 12, ruta.metrosBoca - 2, d);    // 0 por el camino de afuera, 1 llegando al túnel
    const ki = entre(-INTRO, -1, d);                                   // 0 al principio de la presentación, 1 ya en el portón
    ruta.puntoEn(d - L(12, L(L(7, 4, kb), 10, k), ki), pos).y = L(3, L(L(3.2, 1.8, kb), 9, k), ki);
    ruta.puntoEn(d + L(INTRO + 2, L(L(9, 6, kb), 9, k), ki), objetivo).y = L(5.2, L(L(1.7, 1.5, kb), 0, k), ki);
  }
  function arrancarRecorrido() {
    if (!ruta) { viajarA(poseFinal(), 1.6); return; }
    u = -INTRO; vel = ruta.largo / THREE.MathUtils.clamp(ruta.largo / 8, 6, 12);
    matCinta.uniforms.uRevelado.value = 0;
    poseDelRecorrido(u, camera.position, mira); camera.lookAt(mira);
    caminante.visible = true; viaje = anim = inercia = null; modo = "recorrido"; tArranque = t;
  }
  function saltarAlFinal() {
    if (modo !== "recorrido") return;
    u = ruta.largo; matCinta.uniforms.uRevelado.value = ruta.largo + 1;
    ruta.puntoEn(u, caminante.position);
    viajarA(poseFinal(), .7);
  }

  // ---------- CUADRO A CUADRO ----------
  const reloj = new THREE.Clock(); let t = 0;
  const pDeseada = new THREE.Vector3(), mDeseada = new THREE.Vector3();
  let cuadros = 0, acumulado = 0, ignorar = 40;

  function cuadro() {
    const dt = Math.min(.05, reloj.getDelta()); t += dt;
    matCinta.uniforms.uTiempo.value = t;
    pin.position.y = 2.6 + Math.sin(t * 2) * .18;   // el marcador flota despacito
    const o = (t * .45) % 1; onda.scale.setScalar(rMesa * 1.1 + o * 2.6); onda.material.opacity = (1 - o) * .55;
    matDestacada.emissive.setRGB(.16 + .1 * Math.sin(t * 3), 0, .02);

    if (modo === "recorrido") {
      u = Math.min(ruta.largo, u + vel * dt * Math.min(1, .3 + (t - tArranque) * 1.4) * (u < -2 ? .75 : 1));
      matCinta.uniforms.uRevelado.value = u + .4;
      ruta.puntoEn(u, caminante.position);
      caminante.position.y = Math.abs(Math.sin(t * 8)) * .08;
      poseDelRecorrido(u, pDeseada, mDeseada);
      const s = 1 - Math.exp(-dt * 3.2);
      camera.position.lerp(pDeseada, s); mira.lerp(mDeseada, s); camera.lookAt(mira);
      if (u >= ruta.largo) viajarA(poseFinal(), 2.2);
    } else if (modo === "viaje") {
      viaje.t += dt / viaje.dur; const e = suave(Math.min(1, viaje.t));
      camera.position.lerpVectors(viaje.dPos, viaje.aPos, e); mira.lerpVectors(viaje.dMira, viaje.aMira, e); camera.lookAt(mira);
      if (viaje.t >= 1) {
        const p = viaje.destino; viaje = null;
        estado.centro.copy(p.centro).setY(0); estado.d = p.d; estado.giro = p.giro; estado.incl = p.incl; limitar();
        liberar();
      }
    } else if (modo === "libre") {
      if (anim) {
        anim.t += dt / anim.dur; const e = suave(Math.min(1, anim.t)), A = anim.de, B = anim.a;
        estado.centro.lerpVectors(A.centro, B.centro, e);
        estado.d = Math.exp(THREE.MathUtils.lerp(Math.log(A.d), Math.log(B.d), e));
        estado.giro = THREE.MathUtils.lerp(A.giro, B.giro, e); estado.incl = THREE.MathUtils.lerp(A.incl, B.incl, e);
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
  // Pose inicial: el salón entero en 3D
  Object.assign(estado, pose3D()); aplicar();
  for (const tx of texturas) { renderer.initTexture(tx); await ceder(); }
  await ceder();
  if (renderer.compileAsync) await renderer.compileAsync(scene, camera); else renderer.compile(scene, camera);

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
      renderer.render(scene, camera);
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
