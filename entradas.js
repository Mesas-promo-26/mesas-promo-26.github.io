// Lo que comparten la página de la entrada (familias) y la de la puerta (seguridad).
// La lista de quién entró está en Supabase (proyecto "mesas-promo"); acá solo va la clave pública.
import QRCode from "https://cdn.jsdelivr.net/npm/qrcode@1.5.4/+esm";

const URL_BASE = "https://pcteqigmiysurhzlgwnc.supabase.co/rest/v1/rpc/";
const CLAVE_PUBLICA = "sb_publishable_HrenwTe_iHl7LpCDWYa4VQ_vbChfbrj";

export async function rpc(nombre, datos) {
  const r = await fetch(URL_BASE + nombre, {
    method: "POST",
    headers: { apikey: CLAVE_PUBLICA, "Content-Type": "application/json" },
    body: JSON.stringify(datos),
  });
  const cuerpo = await r.json().catch(() => null);
  if (!r.ok) { const e = new Error(cuerpo?.message || "red"); e.codigo = cuerpo?.message; throw e; }
  return cuerpo;
}

export const esc = s => String(s ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
export const textoMesas = m => { const [a, b] = String(m).split("-"); return !b ? `Mesa ${a}` : +b === +a + 1 ? `Mesas ${a} y ${b}` : `Mesas ${a} a ${b}`; };
export const hora = iso => new Date(iso).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hour12: false });

// Lo que va adentro del QR: el link a la puerta con el código de la entrada
export const linkEntrada = token => new URL("puerta.html#" + token, location.href).href;
export const tokenDeTexto = t => {
  const m = String(t).match(/#([a-f0-9]{32})\b/) || String(t).trim().match(/^([a-f0-9]{32})$/);
  return m ? m[1] : null;
};

export async function dibujarQR(canvas, token) {
  await QRCode.toCanvas(canvas, linkEntrada(token), { width: 480, margin: 0, errorCorrectionLevel: "M", color: { dark: "#0a0306", light: "#ffffff" } });
  canvas.style.removeProperty("width"); canvas.style.removeProperty("height");   // el tamaño en pantalla lo pone el estilo
}

// ---------- Buscar al egresado (igual que la página de mesas: la lista está cifrada por apellido) ----------
const norm = s => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
const te = new TextEncoder();
const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, "0")).join("");
const b64d = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const idDe = async t => hex(await crypto.subtle.digest("SHA-256", te.encode("indu26-id|" + t))).slice(0, 32);
const claveDe = async t => crypto.subtle.importKey("raw", await crypto.subtle.digest("SHA-256", te.encode("indu26-clave|" + t)), "AES-GCM", false, ["decrypt"]);
let sorteo = null;

export async function buscarEgresado(texto) {
  if (!sorteo) { const r = await fetch("sorteo.json?t=" + Date.now(), { cache: "no-store" }); if (!r.ok) throw new Error("red"); sorteo = await r.json(); }
  const t = norm(texto);
  if (!t) return [];
  const palabras = t.split(" ").filter(w => w.length >= 2);
  const terminos = [...new Set([t, ...palabras.filter(w => w.length >= 3)])];
  const hallados = new Map();
  for (const term of terminos) {
    const id = await idDe(term), filas = (sorteo.entradas || []).filter(e => e.k === id);
    if (!filas.length) continue;
    const clave = await claveDe(term);
    for (const e of filas) {
      try {
        const x = JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: b64d(e.iv) }, clave, b64d(e.d))));
        const nombres = [x.nombre, ...(x.alias || [])].map(n => norm(n).split(" "));
        if (nombres.some(n => palabras.every(w => n.includes(w)))) {
          const n = Number(x.n), cant = Number(x.cant) || 1;
          hallados.set(x.nombre + "|" + n, { nombre: x.nombre, curso: x.curso, desde: n, hasta: Number(x.h) || n + cant - 1 });
        }
      } catch (err) { /* no es esta */ }
    }
  }
  return [...hallados.values()].sort((a, b) => a.desde - b.desde);
}

// ---------- Imagen de la entrada para guardar o mandar por WhatsApp ----------
export async function imagenEntrada(e) {
  await document.fonts.ready;
  const W = 1080, H = 1560, c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d");
  const fondo = g.createLinearGradient(0, 0, 0, H); fondo.addColorStop(0, "#2a0710"); fondo.addColorStop(1, "#0d0306");
  g.fillStyle = fondo; g.fillRect(0, 0, W, H);
  const marco = (r, ancho, color) => { g.beginPath(); g.roundRect(40, 40, W - 80, H - 80, r); g.lineWidth = ancho; g.strokeStyle = color; g.stroke(); };
  marco(44, 26, "rgba(255,36,64,.25)"); marco(44, 8, "#ff2440"); marco(44, 2, "#ffb3bd");
  g.textAlign = "center"; g.textBaseline = "alphabetic";
  g.fillStyle = "#ffd0d7"; g.font = "800 30px Archivo, Arial, sans-serif"; g.fillText("P R O M O   2 0 2 6   ·   V E G A S   N I G H T", W / 2, 140);
  g.fillStyle = "#fff"; g.font = "italic 900 92px Saira, Arial Black, sans-serif"; g.fillText("ENTRADA A LA CENA", W / 2, 245, W - 160);
  const qr = document.createElement("canvas"); await dibujarQR(qr, e.token);
  const q = 600, qx = (W - q) / 2, qy = 340;
  g.fillStyle = "#fff"; g.beginPath(); g.roundRect(qx - 36, qy - 36, q + 72, q + 72, 28); g.fill();
  g.imageSmoothingEnabled = false; g.drawImage(qr, qx, qy, q, q);
  g.fillStyle = "#fff"; g.font = "italic 900 78px Saira, Arial Black, sans-serif"; g.fillText(e.invitado, W / 2, 1095, W - 140);
  g.fillStyle = "#b9a3a8"; g.font = "600 38px Archivo, Arial, sans-serif"; g.fillText("Invitado/a por la familia de", W / 2, 1172);
  g.fillStyle = "#fff"; g.font = "800 50px Archivo, Arial, sans-serif"; g.fillText(e.egresado, W / 2, 1236, W - 140);
  g.fillStyle = "#ff5d72"; g.font = "italic 900 56px Saira, Arial Black, sans-serif"; g.fillText(textoMesas(e.mesas), W / 2, 1318);
  g.fillStyle = "#ffd0d7"; g.font = "700 34px Archivo, Arial, sans-serif";
  g.fillText("Vale para 1 persona y se usa una sola vez.", W / 2, 1414); g.fillText("Mostrala en la puerta.", W / 2, 1462);
  return new Promise(res => c.toBlob(res, "image/png"));
}

export async function guardarImagen(e) {
  const blob = await imagenEntrada(e), nombre = `entrada-cena-${e.invitado.replace(/[^\p{L}\p{N}]+/gu, "-").toLowerCase()}.png`;
  const archivo = new File([blob], nombre, { type: "image/png" });
  if (navigator.canShare?.({ files: [archivo] })) {
    try { await navigator.share({ files: [archivo], title: "Entrada a la cena" }); return; } catch (err) { if (err.name === "AbortError") return; }
  }
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = nombre; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// La entrada lista para mostrar en pantalla
export function htmlEntrada(e, estado) {
  return `<article class="ticket" aria-label="Entrada de ${esc(e.invitado)}">
    <span class="sub">Promo 2026 · Vegas Night</span>
    <span class="tit">Entrada a la cena</span>
    ${estado ? `<span class="estado ${estado.usada ? "usada" : "valida"}">${estado.usada ? `Ya se usó a las ${hora(estado.usada)}` : "Válida"}</span>` : ""}
    <div class="qr"><canvas data-qr="${esc(e.token)}" role="img" aria-label="Código QR de la entrada"></canvas></div>
    <span class="quien">${esc(e.invitado)}</span>
    <span class="de">Invitado/a por la familia de <b>${esc(e.egresado)}</b></span>
    <span class="mesas">${esc(textoMesas(e.mesas))}</span>
    <p class="regla">Vale para 1 persona y se usa una sola vez. Mostrala en la puerta.</p>
  </article>`;
}
export async function pintarQRs(raiz) { for (const cv of raiz.querySelectorAll("canvas[data-qr]")) await dibujarQR(cv, cv.dataset.qr); }

// Las entradas que se sacaron desde este celular quedan guardadas acá
const LS = "indu26-entradas";
export const misEntradas = () => { try { return JSON.parse(localStorage.getItem(LS)) || []; } catch { return []; } };
export function guardarMia(e) { const l = misEntradas().filter(x => x.token !== e.token); l.unshift(e); try { localStorage.setItem(LS, JSON.stringify(l.slice(0, 40))); } catch {} }
