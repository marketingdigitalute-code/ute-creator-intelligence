// Canción para un reel de Instagram: búsqueda en la biblioteca que Meta autoriza para publicar desde otras apps.
import { esc, modal, toast, ICONS } from '../ui/components.js';
import { store } from '../core/store.js';

const secs = (ms) => (ms ? `${Math.floor(ms / 6e4)}:${String(Math.round((ms % 6e4) / 1000)).padStart(2, '0')}` : '');
const web = (u) => (/^https:\/\//.test(u || '') ? u : '');
export const songName = (a) => (a ? `${a.title}${a.artist ? ` · ${a.artist}` : ''}` : '');

/** Renglón de la pieza. rows: cuentas elegidas; solo Instagram lleva la canción. */
export const musicHtml = (a, fb, edit) => `<div class="mu"><div><b>${ICONS.music} Música del reel</b><small>${a ? `${esc(songName(a))} · ${a.mode === 'fondo' ? 'de fondo' : 'principal'}` : 'Sin canción: sale con el sonido del video'}${a && fb ? '<br>Solo en Instagram. En Facebook sale con el sonido del video.' : ''}</small></div>${edit ? `<span class="row"><button type="button" class="btn sm" id="muPick">${a ? 'Cambiar' : 'Elegir canción'}</button>${a ? '<button type="button" class="btn ghost sm" id="muDel">Quitar</button>' : ''}</span>` : ''}</div>`;

/** Buscador. Devuelve la canción elegida o null si se cierra. */
export function pickSong(accountId, cur) {
  return new Promise((done) => {
    let out = null, n = 0, wait = null; const player = new Audio(); let list = [];
    const m = modal(`<div class="modal-head"><h2>Elegir canción</h2><button class="btn ghost" data-close aria-label="Cerrar">✕</button></div>
      <input class="input" id="muQ" type="search" maxlength="80" placeholder="Canción, artista o estilo" aria-label="Buscar canción">
      <div class="mu-mode" role="radiogroup" aria-label="Volumen">${[['principal', 'Música principal', 'el sonido del video casi no se oye'], ['fondo', 'Música de fondo', 'se oye la voz del video']].map(([k, t, d]) => `<label><input type="radio" name="muMode" value="${k}" ${(cur?.mode || 'principal') === k ? 'checked' : ''}><span><b>${t}</b><small>${d}</small></span></label>`).join('')}</div>
      <div class="mu-l" id="muL" aria-live="polite"></div><p class="small muted">Es la música que Instagram autoriza para publicar desde otras apps: puede no estar la canción de moda. Aquí no se elige qué parte suena.</p>`, { onClose: () => { player.pause(); clearTimeout(wait); done(out); } });
    const box = m.el.querySelector('#muL'), q = m.el.querySelector('#muQ');
    const load = async () => {
      const me = ++n; box.innerHTML = '<p class="muted">Buscando…</p>'; player.pause();
      const { data, error } = await store.supabase.functions.invoke('auto-publish', { body: { mode: 'audio', account_id: accountId, q: q.value.trim() } }); if (me !== n) return;
      if (error || data?.error || !Array.isArray(data?.audio)) { box.innerHTML = `<p class="pb-no">${esc(data?.error || 'No se pudo buscar. Inténtelo otra vez.')}</p>`; return; }
      list = data.audio; box.innerHTML = list.length ? list.map((a, i) => `<div class="mu-i">${web(a.cover) ? `<img src="${esc(a.cover)}" alt="" loading="lazy">` : `<i>${ICONS.music}</i>`}<span><b>${esc(a.title)}</b><small>${esc([a.artist, secs(a.ms)].filter(Boolean).join(' · '))}</small></span>${web(a.preview) ? `<button type="button" class="btn ghost sm" data-play="${i}" aria-label="Escuchar ${esc(a.title)}">▶</button>` : ''}<button type="button" class="btn primary sm" data-use="${i}">Usar</button></div>`).join('') : '<p class="muted">No hay canciones con ese nombre en la música que Instagram permite aquí.</p>';
    };
    const stop = () => box.querySelectorAll('[data-play]').forEach((b) => { b.textContent = '▶'; }); player.onended = stop;
    q.addEventListener('input', () => { clearTimeout(wait); wait = setTimeout(load, 450); });
    box.addEventListener('click', async (e) => {
      const p = e.target.closest('[data-play]'), u = e.target.closest('[data-use]');
      if (p) { const on = p.textContent === '⏸'; stop(); player.pause(); if (on) return; player.src = list[p.dataset.play].preview; p.textContent = '⏸'; try { await player.play(); } catch (err) { if (err.name !== 'AbortError') { stop(); toast('Esta canción no se puede escuchar aquí.', 'err'); } } }
      if (u) { const a = list[u.dataset.use]; out = { id: a.id, title: a.title, artist: a.artist, ms: a.ms, mode: m.el.querySelector('[name=muMode]:checked').value }; m.close(); }
    });
    load();
  });
}
