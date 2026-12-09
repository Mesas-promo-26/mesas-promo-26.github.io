// =====================================================================
// vista2d.js — Plano 2D de respaldo (canvas común), por si el celular no
// tiene WebGL 2 o no se pudo bajar Three.js. Usa el mismo salon.json y el
// mismo recorrido; el puntito camina desde la entrada hasta la mesa.
// =====================================================================
export function crearVista2D(cont, salon) {
  const cfg = salon.cfg, P = cfg.paredes, T = salon.tunel, E = cfg.estacionamiento, ini = cfg.entrada.inicio;
  const cv = document.createElement("canvas"); cont.prepend(cv);
  const g = cv.getContext("2d");
  // Zona a mostrar: el salón más el túnel y el punto de partida en el estacionamiento
  // (si el punto de partida queda muy lejos, como en el plano a escala real, se muestra el salón y el túnel; el camino entra desde el borde)
  const lejos = Math.hypot(ini[0] - (P.x1 + P.x2) / 2, ini[1] - (P.y1 + P.y2) / 2) > Math.max(P.x2 - P.x1, P.y2 - P.y1);
  const ix = lejos ? T.a[0] : ini[0], iy = lejos ? P.y1 : ini[1];
  const VX0 = Math.min(P.x1, ix) - 10, VX1 = Math.max(P.x2, ix) + 30, VY0 = Math.min(P.y1, iy) - 30, VY1 = Math.max(P.y2, iy) + 10;
  let k = 1, ox = 0, oy = 0, dpr = 1, lista = [], ruta = null, acum = [], largo = 0, avance = 0, raf = 0, visible = false, inicio = 0;

  function medir() {
    dpr = Math.min(2, devicePixelRatio || 1);
    const w = cont.clientWidth, h = cont.clientHeight; if (!w || !h) return;
    cv.width = w * dpr; cv.height = h * dpr;
    k = Math.min(w / (VX1 - VX0), h / (VY1 - VY0)) * dpr;
    ox = (cv.width - (VX1 - VX0) * k) / 2 - VX0 * k; oy = (cv.height - (VY1 - VY0) * k) / 2 - VY0 * k;
    dibujar();
  }
  const rect = (x1, y1, x2, y2) => g.fillRect(x1, y1, x2 - x1, y2 - y1);

  function dibujar() {
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = "#050203"; g.fillRect(0, 0, cv.width, cv.height);
    g.setTransform(k, 0, 0, k, ox, oy);
    g.fillStyle = "#2b2016"; rect(Math.max(E.x1, VX0), Math.max(E.y1, VY0), Math.min(E.x2, VX1), Math.min(E.y2, VY1));   // estacionamiento de tierra
    if (E.acceso) rect(Math.max(E.acceso.x1, VX0), E.acceso.y1, Math.min(E.acceso.x2, VX1), E.acceso.y2);
    g.fillStyle = "#120709"; rect(P.x1, P.y1, P.x2, P.y2);
    g.strokeStyle = "#ff2440"; g.lineWidth = 3; g.strokeRect(P.x1, P.y1, P.x2 - P.x1, P.y2 - P.y1);
    g.fillStyle = "#1d0a10"; rect(cfg.pista.x1, cfg.pista.y1, cfg.pista.x2, cfg.pista.y2);
    g.fillStyle = "#5a0616"; rect(cfg.pasillo.x1 + 4, cfg.pasillo.y1, cfg.pasillo.x2 - 4, cfg.pasillo.y2);
    // Túnel (en la dirección que tenga): alfombra y aros
    g.strokeStyle = "#5a1a24"; g.lineWidth = T.ancho; g.lineCap = "butt";
    g.beginPath(); g.moveTo(T.a[0], T.a[1]); g.lineTo(T.b[0], T.b[1]); g.stroke();
    g.strokeStyle = "#d7263d"; g.lineWidth = 4;
    for (let i = 0; i < T.arcos; i++) {
      const f = i / (T.arcos - 1), cx = T.a[0] + (T.b[0] - T.a[0]) * f, cy = T.a[1] + (T.b[1] - T.a[1]) * f;
      g.beginPath(); g.moveTo(cx - T.uy * T.mt, cy + T.ux * T.mt); g.lineTo(cx + T.uy * T.mt, cy - T.ux * T.mt); g.stroke();
    }
    g.font = "italic 900 22px Saira, Arial Black, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
    for (const z of cfg.zonas) {
      g.fillStyle = "#2b0f16"; g.strokeStyle = "rgba(255,36,64,.7)"; g.lineWidth = 2;
      if (z.angulo != null) {
        g.save(); g.translate(z.cx, z.cy); g.rotate(z.angulo * Math.PI / 180);
        g.fillRect(-z.largo / 2, -z.ancho / 2, z.largo, z.ancho); g.strokeRect(-z.largo / 2, -z.ancho / 2, z.largo, z.ancho);
        g.fillStyle = "#fff"; g.fillText(z.nombre, 0, 2); g.restore();
      } else {
        g.fillRect(z.x1, z.y1, z.x2 - z.x1, z.y2 - z.y1); g.strokeRect(z.x1, z.y1, z.x2 - z.x1, z.y2 - z.y1);
        g.save(); g.translate((z.x1 + z.x2) / 2, (z.y1 + z.y2) / 2); if (z.y2 - z.y1 > (z.x2 - z.x1) * 1.5) g.rotate(-Math.PI / 2);
        g.fillStyle = "#fff"; g.font = `italic 900 ${z.id === "egresados" ? 22 : 18}px Saira, Arial Black, sans-serif`; g.fillText(z.nombre, 0, 1); g.restore();
      }
    }
    g.fillStyle = "rgba(255,255,255,.5)"; g.font = "italic 900 44px Saira, Arial Black, sans-serif";
    g.fillText("PISTA", (cfg.pista.x1 + cfg.pista.x2) / 2, (cfg.pista.y1 + cfg.pista.y2) / 2);
    g.save(); g.translate(T.a[0] - T.ux * 30, T.a[1] - T.uy * 30 - 50); g.font = "italic 900 24px Saira, Arial Black, sans-serif"; g.fillText("ENTRADA", 0, 0); g.restore();
    // Mesas
    const elegidas = new Set(lista.map(m => m.id));
    g.font = "italic 900 17px Saira, Arial Black, sans-serif";
    for (const m of salon.mesas) {
      const on = elegidas.has(m.id);
      g.beginPath(); g.arc(m.x, m.y, m.r, 0, 7);
      g.fillStyle = on ? "#ff2440" : lista.length ? "#2a1114" : "#4a1d25"; g.fill();
      if (on) { g.shadowColor = "#ff2440"; g.shadowBlur = 20; g.strokeStyle = "#fff"; g.lineWidth = 3; g.stroke(); g.shadowBlur = 0; }
      g.fillStyle = on ? "#fff" : "rgba(255,255,255,.7)"; g.fillText(String(m.numero), m.x, m.y + 1);
    }
    // Recorrido hasta donde va el puntito
    if (ruta) {
      g.lineCap = g.lineJoin = "round"; g.strokeStyle = "#ff2440"; g.lineWidth = 9; g.shadowColor = "#ff2440"; g.shadowBlur = 14;
      g.beginPath(); g.moveTo(...ruta[0]);
      let p = ruta[0];
      for (let i = 1; i < ruta.length; i++) {
        if (acum[i] <= avance) { g.lineTo(...ruta[i]); p = ruta[i]; continue; }
        const t = (avance - acum[i - 1]) / (acum[i] - acum[i - 1]);
        p = [ruta[i - 1][0] + (ruta[i][0] - ruta[i - 1][0]) * t, ruta[i - 1][1] + (ruta[i][1] - ruta[i - 1][1]) * t]; g.lineTo(...p); break;
      }
      g.stroke(); g.shadowBlur = 0;
      g.beginPath(); g.arc(p[0], p[1], 11, 0, 7); g.fillStyle = "#fff"; g.fill();
    }
  }

  function paso(ts) {
    if (!inicio) inicio = ts;
    avance = Math.min(largo, (ts - inicio) / 1000 * Math.max(70, largo / 7));
    dibujar();
    raf = avance < largo && visible ? requestAnimationFrame(paso) : 0;
  }
  function arrancar() { cancelAnimationFrame(raf); inicio = 0; avance = 0; if (ruta) raf = requestAnimationFrame(paso); else dibujar(); }

  new ResizeObserver(medir).observe(cont); medir();
  return {
    tipo: "2d",
    mostrar(l, r) {
      lista = l; ruta = r?.puntos || null; acum = [0];
      if (ruta) for (let i = 1; i < ruta.length; i++) acum.push(acum[i - 1] + Math.hypot(ruta[i][0] - ruta[i - 1][0], ruta[i][1] - ruta[i - 1][1]));
      largo = acum.at(-1); avance = 0; dibujar();
    },
    arrancar, repetir: arrancar,
    vistaArriba() { avance = largo; dibujar(); }, vista3D() {},
    alTerminar() {}, zoom() {}, miMesa() { avance = largo; dibujar(); }, modoManejo() {}, alTocar() {}, girar() {},
    setVisible(v) { visible = v; if (v && ruta && avance < largo && !raf) { inicio = 0; raf = requestAnimationFrame(paso); } },
  };
}
