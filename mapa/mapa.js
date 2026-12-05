// =====================================================================
// mapa.js — Conecta el buscador con el mapa.
// index.html llama a window.mostrarMapa(familia) cuando encuentra una
// familia (con n = primera mesa, h = última mesa) y window.ocultarMapa()
// cuando no hay resultado. Three.js recién se descarga la primera vez que
// hace falta, así la página sigue cargando igual de rápido que antes.
// =====================================================================
const $ = id => document.getElementById(id);
const seccion = $("mapa"), vistaCont = $("mapa-vista"), aviso = $("mapa-aviso"), campo = $("q");

// ---- Que escribir sea siempre fluido ----
// Mientras la persona tiene el teclado activo, el 3D no se arma ni se anima.
// Arranca cuando suelta el buscador o deja de tipear por un momento.
let ultimaTecla = 0;
const escribiendo = () => document.activeElement === campo && performance.now() - ultimaTecla < 1500;
campo.addEventListener("input", () => { ultimaTecla = performance.now(); actualizarPausa(); });
campo.addEventListener("focus", actualizarPausa);
campo.addEventListener("blur", () => setTimeout(actualizarPausa, 50));
let reloj = 0;
function actualizarPausa() {
  clearTimeout(reloj);
  vista?.setVisible(visible && !escribiendo());
  if (escribiendo()) reloj = setTimeout(actualizarPausa, 1600);
  else if (pendiente && vista && cuanto >= .35) arrancar();
}
// El 3D se arma cuando la persona baja hacia el mapa (o la portada ya no se ve).
// Así nunca compite con el video, las chispas ni la animación del número.
let cerca = false, portadaVisible = true;
const avisosCerca = [];
new IntersectionObserver(([e]) => { cerca = e.isIntersecting; if (cerca) avisosCerca.splice(0).forEach(f => f()); }, { rootMargin: "0px 0px 10% 0px" }).observe(vistaCont);
new IntersectionObserver(([e]) => { portadaVisible = e.isIntersecting; if (!portadaVisible) avisosCerca.splice(0).forEach(f => f()); }).observe(document.querySelector(".hero"));
const esperarCerca = () => vista || cerca || !portadaVisible ? Promise.resolve() : new Promise(ok => avisosCerca.push(ok));

// Espera a que no se esté tipeando y a que termine la animación del número de mesa
let vistoGirando = 0;
const animandoNumero = () => {
  if (document.querySelector("#results .num.rueda")) vistoGirando = performance.now();
  return performance.now() - vistoGirando < 1000;   // y un segundo más, para el destello final
};
function esperarCalma() {
  return new Promise(ok => {
    (function chequear() {
      if (escribiendo() || animandoNumero()) return setTimeout(chequear, 250);
      (window.requestIdleCallback || (f => setTimeout(f, 1)))(() => ok(), { timeout: 600 });
    })();
  });
}
let preparado = null, logica = null, salon = null, vista = null, pendiente = false, visible = false, cuanto = 0, pedido = 0;

const ceder = () => new Promise(r => globalThis.scheduler?.yield ? scheduler.yield().then(r) : setTimeout(r, 0));
let webgl2 = null;   // se averigua una sola vez
function tieneWebGL2() {
  if (webgl2 === null) try { webgl2 = !!document.createElement("canvas").getContext("webgl2"); } catch (e) { webgl2 = false; }
  return webgl2;
}

// Descarga todo una sola vez (si falla el 3D, cae al plano 2D)
function preparar() {
  if (preparado) return preparado;
  preparado = (async () => {
    // Mientras se arma el salón, la portada se queda quieta (video y chispas en pausa)
    // para que ninguna animación se vea trabada. Después vuelve a moverse.
    const video = document.getElementById("fondo"), andaba = video && !video.paused;
    window.mapaArmando = true; if (andaba) video.pause();
    try { await armar(); } finally {
      window.mapaArmando = false;
      if (andaba && portadaVisible) { const p = video.play(); if (p && p.catch) p.catch(() => {}); }
    }
  })();
  preparado.catch(() => { preparado = null; });
  return preparado;
}
async function armar() {
  {
    logica = await import("./logica.js");
    salon = await logica.cargarSalon();
    await ceder();
    if (tieneWebGL2()) {
      try { vista = await (await import("./vista3d.js")).crearVista3D(vistaCont, salon); }
      catch (e) { console.warn("Mapa 3D no disponible, uso el plano 2D", e); }
    }
    if (!vista) { vista = (await import("./vista2d.js")).crearVista2D(vistaCont, salon); seccion.classList.add("plano2d"); }
    vista.alTerminar(() => seccion.classList.add("libre"));
    vista.alTocar(() => abrirPantalla());   // tocar el mapa dentro de la página lo abre en grande
    actualizarPausa();
  }
}
// Mientras la persona escribe: solo DESCARGA los archivos en segundo plano
// ("prefetch": baja prioridad, sin procesarlos), así el teclado no se traba.
// El salón se arma recién cuando hay resultado y dejó de tipear.
window.precargarMapa = () => {
  const urls = ["https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.min.js",
    "https://cdn.jsdelivr.net/npm/three@0.170.0/examples/jsm/controls/OrbitControls.js",
    new URL("./logica.js", import.meta.url).href, new URL("./vista3d.js", import.meta.url).href, new URL("../salon.json", import.meta.url).href];
  for (const href of urls) { const l = document.createElement("link"); l.rel = "prefetch"; l.href = href; if (href.includes("jsdelivr")) l.crossOrigin = "anonymous"; document.head.append(l); }
};

window.mostrarMapa = async (familia) => {
  const yo = ++pedido;
  await esperarCalma();               // nada de trabajo mientras se tipea
  if (yo !== pedido) return;
  seccion.hidden = false;
  seccion.classList.remove("libre");
  vistaCont.classList.add("cargando");
  $("mapa-pasos").innerHTML = "";
  await esperarCerca();
  if (yo !== pedido) return;
  try { await preparar(); } catch (e) {
    aviso.textContent = "No pudimos cargar el mapa. Revisá la conexión y volvé a buscar.";
    vistaCont.classList.remove("cargando"); return;
  }
  if (yo !== pedido) return;
  vistaCont.classList.remove("cargando");

  // Todas las mesas de la familia (son consecutivas: de n a h)
  const n = Number(familia.n), h = Number(familia.h) || n + (Number(familia.cant) || 1) - 1;
  const mesas = [];
  for (let i = n; i <= h; i++) if (salon.porNumero.has(i)) mesas.push(salon.porNumero.get(i));
  $("mapa-num").textContent = n === h ? `Mesa ${n}` : `Mesas ${n}–${h}`;
  if (!mesas.length) {
    aviso.textContent = `La mesa ${n} todavía no está ubicada en el plano del salón.`;
    vista.mostrar([], null); $("mapa-pasos").innerHTML = ""; return;
  }
  aviso.textContent = "";
  await ceder();
  const ruta = logica.calcularRuta(salon, mesas[0]);
  await ceder();
  if (yo !== pedido) return;
  vista.mostrar(mesas, ruta, { nombre: familia.nombre });
  $("mapa-pasos").innerHTML = logica.indicaciones(mesas, ruta).map(p => `<li>${p}</li>`).join("");
  pendiente = true;
  actualizarPausa();
};

window.ocultarMapa = () => { cerrarPantalla(false); pedido++; seccion.hidden = true; pendiente = false; vista?.setVisible(false); };

function arrancar() { pendiente = false; seccion.classList.remove("libre"); vista.arrancar(); }

// El 3D solo trabaja mientras se ve en pantalla. El recorrido arranca
// recién cuando la persona llega al mapa (no se lo pierde).
new IntersectionObserver(([e]) => {
  visible = e.isIntersecting; cuanto = e.intersectionRatio;
  actualizarPausa();
}, { threshold: [0, .35, .7] }).observe(vistaCont);

// Botones sobre el mapa
$("mapa-mas").addEventListener("click", () => vista?.zoom(.62));
$("mapa-menos").addEventListener("click", () => vista?.zoom(1.6));
$("mapa-mesa").addEventListener("click", () => { pendiente = false; vista?.miMesa(); });
$("mapa-izq").addEventListener("click", () => vista?.girar(-45));
$("mapa-der").addEventListener("click", () => vista?.girar(45));

// Pantalla completa: el mapa ocupa todo y se maneja como un mapa del celular.
// El botón "atrás" del celular también la cierra.
function abrirPantalla() {
  if (vistaCont.classList.contains("pantalla")) return;
  vistaCont.classList.add("pantalla"); document.documentElement.classList.add("mapa-abierto");
  vista?.modoManejo(true); history.pushState({ mapa: 1 }, "");
}
function cerrarPantalla(desdeAtras) {
  if (!vistaCont.classList.contains("pantalla")) return;
  vistaCont.classList.remove("pantalla"); document.documentElement.classList.remove("mapa-abierto");
  vista?.modoManejo(false);
  if (!desdeAtras && history.state?.mapa) history.back();
  vistaCont.scrollIntoView({ block: "center" });
}
$("mapa-full").addEventListener("click", () => { pendiente = false; abrirPantalla(); });
$("mapa-cerrar").addEventListener("click", () => cerrarPantalla(false));
addEventListener("popstate", () => cerrarPantalla(true));
addEventListener("keydown", e => { if (e.key === "Escape") cerrarPantalla(false); });

$("mapa-repetir").addEventListener("click", () => vista && arrancar());
$("mapa-arriba").addEventListener("click", () => { pendiente = false; vista?.vistaArriba(); });
$("mapa-3d").addEventListener("click", () => { pendiente = false; vista?.vista3D(); });
