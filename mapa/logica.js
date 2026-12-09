// =====================================================================
// logica.js — Todo lo que NO es dibujo.
// Lee salon.json, arma las mesas con su número, calcula el recorrido
// desde la entrada hasta la mesa (A* sobre una grilla) y escribe las
// indicaciones en texto. Lo usan tanto el mapa 3D como el plano 2D.
// =====================================================================

export async function cargarSalon(url = "salon.json") {
  const r = await fetch(url, { cache: "no-cache" });
  if (!r.ok) throw new Error("No se pudo leer salon.json");
  return prepararSalon(await r.json());
}

export function prepararSalon(cfg) {
  const mesas = armarMesas(cfg);
  numerar(mesas, cfg.numeracion || {});
  contarDesdePasillo(mesas, cfg);
  const porNumero = new Map(mesas.map(m => [m.numero, m]));
  const tunel = datosTunel(cfg);
  const grilla = armarGrilla(cfg, mesas, tunel);
  return { cfg, mesas, porNumero, grilla, tunel };
}

// ---------------------------------------------------------------------
// TÚNEL DE ENTRADA: va de la "boca" (afuera, en el estacionamiento) a la
// "salida" (adentro del salón). Puede estar en cualquier dirección.
// Devuelve la dirección (ux, uy) y una función para pasar un punto a
// coordenadas del túnel: "a lo largo" (desde la boca) y "de costado".
// ---------------------------------------------------------------------
export function datosTunel(cfg) {
  const T = cfg.entrada.tunel;
  // Formato viejo (túnel vertical con x, y1, y2): se sigue entendiendo
  const a = T.boca || [T.x, T.y1], b = T.salida || [T.x, T.y2];
  const largo = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / largo, uy = (b[1] - a[1]) / largo;
  return {
    a, b, largo, ux, uy, ancho: T.ancho, mt: T.ancho / 2, arcos: T.arcos, alto_m: T.alto_m,
    local: (x, y) => [(x - a[0]) * ux + (y - a[1]) * uy, -(x - a[0]) * uy + (y - a[1]) * ux],
  };
}

// ---------------------------------------------------------------------
// MESAS: sale de "mesas" en salon.json. Cada una tiene un código fijo
// (I-fila-columna o D-fila-columna) que no cambia aunque cambie el número.
// ---------------------------------------------------------------------
function armarMesas(cfg) {
  const M = cfg.mesas, lista = [], r = M.diametro / 2;
  const ajustes = M.ajustes || {};
  for (const [lado, L] of Object.entries(M.lados)) {
    M.filas_y.forEach((y, i) => {
      const rango = L.filas[i];
      if (!rango) return;
      for (let c = rango[0]; c <= rango[1]; c++) {
        const id = `${lado === "izquierdo" ? "I" : "D"}-${i + 1}-${c}`;
        const aj = ajustes[id];
        if (aj === null) continue;                       // mesa sacada a mano
        lista.push({ id, lado, fila: i + 1, columna: c, r,
          x: aj?.x ?? L.columnas_x[c - 1], y: aj?.y ?? y });
      }
    });
  }
  // Mesas agregadas a mano: { "id": "X-1", "x": 600, "y": 1300 }
  const medio = (cfg.pasillo.x1 + cfg.pasillo.x2) / 2;
  for (const e of M.extra || []) {
    const fila = 1 + M.filas_y.reduce((b, y, i) => Math.abs(y - e.y) < Math.abs(M.filas_y[b] - e.y) ? i : b, 0);
    lista.push({ id: e.id, lado: e.lado || (e.x < medio ? "izquierdo" : "derecho"), fila, columna: 0, r, x: e.x, y: e.y });
  }
  return lista;
}

// ---------------------------------------------------------------------
// NUMERACIÓN: todo se decide en "numeracion" de salon.json.
// ---------------------------------------------------------------------
function numerar(mesas, N) {
  const porId = new Map(mesas.map(m => [m.id, m]));
  let orden = [];
  if (Array.isArray(N.lista) && N.lista.length) {
    // Lista manual: el primer código es la mesa 1 (o "empieza_en")
    orden = N.lista.map(id => porId.get(id) || console.warn("salon.json: no existe la mesa", id)).filter(Boolean);
  } else {
    const sentidoFila = N.filas === "desde-el-fondo" ? -1 : 1;
    const sentidoX = N.dentro_de_fila === "derecha-a-izquierda" ? -1 : 1;
    for (const lado of N.orden_lados || ["izquierdo", "derecho"]) {
      const delLado = mesas.filter(m => m.lado === lado);
      const filas = [...new Set(delLado.map(m => m.fila))].sort((a, b) => (a - b) * sentidoFila);
      filas.forEach((f, k) => {
        const dir = N.zigzag && k % 2 ? -sentidoX : sentidoX;   // zigzag: una fila para cada lado
        orden.push(...delLado.filter(m => m.fila === f).sort((a, b) => (a.x - b.x) * dir));
      });
    }
  }
  // "saltear": números que no se usan (mesas sacadas) — así las de después no cambian de número
  const saltar = new Set((N.saltear || []).map(Number));
  let num = N.empieza_en ?? 1;
  orden.forEach(m => { while (saltar.has(num)) num++; m.numero = num++; });
  for (const [id, num] of Object.entries(N.cambios || {})) {
    if (porId.has(id)) porId.get(id).numero = Number(num);
  }
  // Aviso en la consola si quedó un número repetido o una mesa sin número
  const vistos = new Map();
  for (const m of mesas) {
    if (m.numero == null) console.warn("salon.json: la mesa", m.id, "quedó sin número");
    else if (vistos.has(m.numero)) console.warn("salon.json: el número", m.numero, "está repetido en", vistos.get(m.numero), "y", m.id);
    else vistos.set(m.numero, m.id);
  }
}

// Para las indicaciones: cuántas mesas hay entre esta y el pasillo central
function contarDesdePasillo(mesas, cfg) {
  const medio = (cfg.pasillo.x1 + cfg.pasillo.x2) / 2;
  const grupos = new Map();
  for (const m of mesas) {
    const k = m.lado + m.fila;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(m);
  }
  for (const g of grupos.values()) {
    g.sort((a, b) => Math.abs(a.x - medio) - Math.abs(b.x - medio));
    g.forEach((m, i) => { m.desdePasillo = i + 1; m.enFila = g.length; });
  }
}

// ---------------------------------------------------------------------
// GRILLA CAMINABLE: cuadraditos de "celda" px. 1 = bloqueado.
// Se puede caminar por el salón, el túnel y el estacionamiento; no por
// las paredes, la barra, el escenario, los baños, etc., ni por las mesas.
// ---------------------------------------------------------------------
function armarGrilla(cfg, mesas, T) {
  const R = cfg.recorrido, c = R.celda, P = cfg.paredes, ini = cfg.entrada.inicio;
  const E = cfg.estacionamiento, m = R.margen_obstaculos;
  // La grilla cubre el salón, el túnel y el estacionamiento, estén donde estén
  const x0 = Math.min(0, E.x1, ini[0] - 20), y0 = Math.min(P.y1 - 20, E.y1, ini[1] - 20);
  const x1 = Math.max(P.x2 + 40, E.x2, ini[0] + 20), y1 = Math.max(P.y2 + 20, E.y2, ini[1] + 20);
  const W = Math.ceil((x1 - x0) / c), H = Math.ceil((y1 - y0) / c);
  const bloq = new Uint8Array(W * H), costo = new Float32Array(W * H).fill(1);
  const Z = R.zona_mesas, pas = cfg.pasillo, mt = T.mt;
  const dentro = (x, y, a, mg = 0) => x >= a.x1 - mg && x <= a.x2 + mg && y >= a.y1 - mg && y <= a.y2 + mg;
  const obst = cfg.zonas.map(z => z.angulo != null ? rotadoComoCaja(z) : z);

  // 1) Qué cuadraditos se pueden pisar (salón, túnel, estacionamiento) y cuánto "cuesta" pisarlos
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = x0 + (i + .5) * c, y = y0 + (j + .5) * c, k = j * W + i;
    const enSalon = x > P.x1 + m && x < P.x2 - m && y > P.y1 + m && y < P.y2 - m;
    const [lo, co] = T.local(x, y);   // a lo largo del túnel / de costado
    const enTunel = Math.abs(co) < mt - m && lo > -40 && lo < T.largo;
    const enEstac = dentro(x, y, E) || (E.acceso && dentro(x, y, E.acceso));   // estacionamiento y el costado del salón
    let libre = enSalon || enTunel || enEstac;
    // Las paredes del túnel: no se puede entrar al túnel de costado
    if (libre && lo > -4 && lo < T.largo && Math.abs(Math.abs(co) - mt) < m + 3) libre = false;
    bloq[k] = libre ? 0 : 1;
    if (dentro(x, y, Z) && !dentro(x, y, pas)) costo[k] = R.costo_entre_mesas;
  }
  // 2) Cada obstáculo marca SOLO los cuadraditos que tiene cerca (mucho más rápido que revisar todo)
  const marcar = (bx1, by1, bx2, by2, adentro) => {
    const i1 = Math.max(0, Math.floor((bx1 - x0) / c)), i2 = Math.min(W - 1, Math.ceil((bx2 - x0) / c));
    const j1 = Math.max(0, Math.floor((by1 - y0) / c)), j2 = Math.min(H - 1, Math.ceil((by2 - y0) / c));
    for (let j = j1; j <= j2; j++) for (let i = i1; i <= i2; i++) {
      if (adentro(x0 + (i + .5) * c, y0 + (j + .5) * c)) bloq[j * W + i] = 1;
    }
  };
  for (const o of obst) {
    if (o.dentroDe) { const r = Math.hypot(o.largo, o.ancho) / 2 + m; marcar(o.cx - r, o.cy - r, o.cx + r, o.cy + r, (x, y) => o.dentroDe(x, y, m)); }
    else marcar(o.x1 - m, o.y1 - m, o.x2 + m, o.y2 + m, (x, y) => dentro(x, y, o, m));
  }
  for (const me of mesas) {
    const rr = me.r + R.margen_mesas;
    marcar(me.x - rr, me.y - rr, me.x + rr, me.y + rr, (x, y) => (x - me.x) ** 2 + (y - me.y) ** 2 < rr * rr);
  }
  return { W, H, c, x0, y0, bloq, costo };
}

// La barra está girada: guardo una función que dice si un punto cae adentro
function rotadoComoCaja(z) {
  const a = z.angulo * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a);
  return { ...z, dentroDe(x, y, mg) {
    const dx = x - z.cx, dy = y - z.cy;
    const u = dx * ca + dy * sa, v = -dx * sa + dy * ca;   // coordenadas a lo largo y a lo ancho
    return Math.abs(u) <= z.largo / 2 + mg && Math.abs(v) <= z.ancho / 2 + mg;
  } };
}

// ---------------------------------------------------------------------
// A*: camino más barato de la entrada a la mesa. Caminar entre mesas
// cuesta más, así que prefiere la pista y el pasillo central.
// ---------------------------------------------------------------------
export function calcularRuta(salon, mesa) {
  const G = salon.grilla, { W, H, c, x0, y0, bloq, costo } = G, cfg = salon.cfg;
  const celda = (x, y) => [Math.floor((x - x0) / c), Math.floor((y - y0) / c)];
  const centro = (i, j) => [x0 + (i + .5) * c, y0 + (j + .5) * c];
  const alcance = mesa.r + cfg.recorrido.llegada;

  let [si, sj] = celda(...cfg.entrada.inicio);
  const ini = libreMasCercana(G, si, sj);
  const N = W * H, g = new Float32Array(N).fill(Infinity), de = new Int32Array(N).fill(-1);
  const cerrado = new Uint8Array(N), heap = new Monticulo();
  const h = k => { const [x, y] = centro(k % W, (k / W) | 0); return Math.max(0, Math.hypot(x - mesa.x, y - mesa.y) - alcance) / c; };
  g[ini] = 0; heap.push(ini, h(ini));
  const vecinos = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.4142], [1, -1, 1.4142], [-1, 1, 1.4142], [-1, -1, 1.4142]];
  let fin = -1;
  while (heap.size) {
    const k = heap.pop();
    if (cerrado[k]) continue;
    cerrado[k] = 1;
    const i = k % W, j = (k / W) | 0, [x, y] = centro(i, j);
    if (Math.hypot(x - mesa.x, y - mesa.y) <= alcance) { fin = k; break; }
    for (const [di, dj, d] of vecinos) {
      const ni = i + di, nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
      const nk = nj * W + ni;
      if (bloq[nk] || cerrado[nk]) continue;
      if (di && dj && (bloq[j * W + ni] || bloq[nj * W + i])) continue;   // no cortar esquinas
      const ng = g[k] + d * (costo[k] + costo[nk]) / 2;
      if (ng < g[nk]) { g[nk] = ng; de[nk] = k; heap.push(nk, ng + h(nk)); }
    }
  }
  if (fin < 0) return null;

  // Reconstruyo el camino (en px del croquis)
  const celdas = [];
  for (let k = fin; k >= 0; k = de[k]) celdas.push(k);
  celdas.reverse();
  let pts = celdas.map(k => centro(k % W, (k / W) | 0));
  pts[0] = [...cfg.entrada.inicio];
  pts = estirar(G, pts);
  // Por el túnel se camina por el medio: el camino pasa por el centro de la salida
  const T = salon.tunel;
  const enTunel = p => { const [lo, co] = T.local(p[0], p[1]); return lo > -40 && lo <= T.largo && Math.abs(co) < T.mt; };
  let ultimo = -1; pts.forEach((p, k) => { if (enTunel(p)) ultimo = k; });
  // ...y se llega derecho a la boca (no se corta en diagonal por la pared del túnel)
  const antes = [T.a[0] - T.ux * 50, T.a[1] - T.uy * 50];
  if (ultimo >= 0 && ultimo < pts.length - 1) pts = [pts[0], antes, [...T.a], [...T.b], ...pts.slice(ultimo + 1)];
  const suave = redondearEsquinas(pts, 26);
  return { puntos: suave, ...analizar(cfg, suave) };
}

function libreMasCercana(G, i, j) {
  for (let r = 0; r < 30; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
    const ni = i + di, nj = j + dj;
    if (ni >= 0 && nj >= 0 && ni < G.W && nj < G.H && !G.bloq[nj * G.W + ni]) return nj * G.W + ni;
  }
  return j * G.W + i;
}

// Saca los zigzags de la grilla: une puntos en línea recta si no choca
// con nada y no se mete en una zona más "cara" (entre mesas).
function estirar(G, pts) {
  const costoEn = (x, y) => {
    const i = Math.floor((x - G.x0) / G.c), j = Math.floor((y - G.y0) / G.c);
    if (i < 0 || j < 0 || i >= G.W || j >= G.H) return Infinity;
    const k = j * G.W + i;
    return G.bloq[k] ? Infinity : G.costo[k];
  };
  const seVe = (a, b) => {
    const tope = Math.max(costoEn(...a), costoEn(...b));
    const pasos = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (G.c * .4));
    for (let s = 1; s < pasos; s++) {
      const t = s / pasos;
      if (costoEn(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t) > tope) return false;
    }
    return true;
  };
  const out = [pts[0]];
  let a = 0;
  while (a < pts.length - 1) {
    let b = pts.length - 1;
    while (b > a + 1 && !seVe(pts[a], pts[b])) b--;
    out.push(pts[b]); a = b;
  }
  return out;
}

// Curvas suaves en las esquinas (para que la cámara no gire de golpe)
function redondearEsquinas(pts, radio) {
  if (pts.length < 3) return pts;
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i], [cx, cy] = pts[i + 1];
    const l1 = Math.hypot(bx - ax, by - ay), l2 = Math.hypot(cx - bx, cy - by);
    const d = Math.min(radio, l1 / 2, l2 / 2);
    const p = [bx - (bx - ax) / l1 * d, by - (by - ay) / l1 * d], q = [bx + (cx - bx) / l2 * d, by + (cy - by) / l2 * d];
    for (let s = 0; s <= 6; s++) {
      const t = s / 6, u = 1 - t;
      out.push([u * u * p[0] + 2 * u * t * bx + t * t * q[0], u * u * p[1] + 2 * u * t * by + t * t * q[1]]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

// Mira por dónde pasa el camino para poder explicarlo con palabras
function analizar(cfg, pts) {
  const pas = cfg.pasillo, Z = cfg.recorrido.zona_mesas;
  let enPasillo = 0, izq = 0, der = 0;
  for (let i = 1; i < pts.length; i++) {
    const [x, y] = pts[i], d = Math.hypot(x - pts[i - 1][0], y - pts[i - 1][1]);
    if (y > Z.y1 && x >= pas.x1 - 6 && x <= pas.x2 + 6) enPasillo += d;
    if (y > Z.y1 + 30 && x < Z.x1 + 8) izq += d;
    if (y > Z.y1 + 30 && x > Z.x2 - 8) der += d;
  }
  return { usaPasillo: enPasillo > 60, costado: izq > 60 ? "izquierdo" : der > 60 ? "derecho" : null };
}

// ---------------------------------------------------------------------
// INDICACIONES EN TEXTO
// ---------------------------------------------------------------------
const ORD = ["", "1ra", "2da", "3ra", "4ta", "5ta", "6ta", "7ma", "8va", "9na", "10ma"];

export function indicaciones(mesas, ruta) {
  const m = mesas[0], pasos = [];
  pasos.push("Entrás por la calle Carrasco al estacionamiento (atrás del escenario). Caminá por el costado derecho del salón y entrá por el túnel de aros.");
  if (ruta?.usaPasillo) pasos.push("Cruzá la pista y bajá por el pasillo central, el que arranca justo detrás de la mesa de egresados.");
  else if (ruta?.costado) pasos.push(`Cruzá la pista y bordeá las mesas por el costado ${ruta.costado}.`);
  else if (m.fila === 1) pasos.push("Cruzá la pista hasta la primera fila de mesas.");
  else pasos.push(`Cruzá la pista hacia las mesas del lado ${m.lado} y metete entre las filas.`);
  const cuenta = m.enFila > 1 ? `, ${ORD[m.desdePasillo] || m.desdePasillo + "°"} mesa desde el pasillo` : "";
  pasos.push(`Mirando al escenario, tu mesa está del lado ${m.lado}, fila ${m.fila} contando desde la pista${cuenta}.`);
  if (mesas.length > 1) {
    const nums = mesas.map(x => x.numero);
    pasos.push(`Tus mesas son ${nums.length === 2 ? `la ${nums[0]} y la ${nums[1]}` : `de la ${nums[0]} a la ${nums.at(-1)}`}. Están marcadas en rojo en el mapa.`);
  }
  return pasos;
}

// Montículo (cola de prioridad) chiquito para el A*
class Monticulo {
  constructor() { this.k = []; this.p = []; }
  get size() { return this.k.length; }
  push(k, p) {
    const K = this.k, P = this.p; let i = K.length; K.push(k); P.push(p);
    while (i > 0) { const pa = (i - 1) >> 1; if (P[pa] <= p) break; K[i] = K[pa]; P[i] = P[pa]; i = pa; }
    K[i] = k; P[i] = p;
  }
  pop() {
    const K = this.k, P = this.p, top = K[0], lk = K.pop(), lp = P.pop(), n = K.length;
    if (n) {
      let i = 0;
      while (true) {
        let h = 2 * i + 1; if (h >= n) break;
        if (h + 1 < n && P[h + 1] < P[h]) h++;
        if (P[h] >= lp) break;
        K[i] = K[h]; P[i] = P[h]; i = h;
      }
      K[i] = lk; P[i] = lp;
    }
    return top;
  }
}
