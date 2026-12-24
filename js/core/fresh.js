// Versión nueva de ARTI: el navegador puede guardar archivos viejos unos 10 minutos, o una pestaña quedar abierta varios días.
// Compara los archivos que está usando esta pestaña con los publicados. Recién abierta se recarga sola; si ya se está trabajando, avisa con un botón.
const EVERY = 5 * 6e4, EARLY = 2e4, KEY = 'arti_reload';
const text = async (u, cache) => { const r = await fetch(u, { cache }); if (!r.ok) throw new Error(String(r.status)); return r.text(); };
/** ¿Algún archivo en uso cambió? base: Map(url → contenido en uso). get(url) trae el publicado y, de paso, renueva el caché. */
export async function changed(base, get) {
  const now = await Promise.all([...base].map(async ([u, t]) => (await get(u)) !== t));
  return now.some(Boolean);
}
export function watchVersion({ busy, notify, reload = () => location.reload() }) {
  const born = Date.now(); let base = null, last = 0, running = false, told = false;
  const check = async () => {
    if (running || told || Date.now() - last < EVERY) return; running = true; last = Date.now();
    try {
      if (!base) {
        const own = [...new Set(performance.getEntriesByType('resource').map((e) => e.name).filter((u) => u.startsWith(location.origin) && /\.(js|css)$/.test(u)))];
        base = new Map(await Promise.all(own.map(async (u) => [u, await text(u, 'force-cache')])));
      }
      if (await changed(base, (u) => text(u, 'no-cache'))) {
        const again = Date.now() - Number(sessionStorage.getItem(KEY) || 0) < 6e4; // nunca entra en un ciclo de recargas
        if (!again && Date.now() - born < EARLY && !busy()) { sessionStorage.setItem(KEY, String(Date.now())); reload(); } else if (!again) { told = true; notify(reload); }
      }
    } catch { /* sin conexión: se intenta en la próxima revisión */ }
    running = false;
  };
  check(); setInterval(() => { if (!document.hidden) check(); }, EVERY); document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });
}
