// Arrastrar piezas en el calendario con mouse, con el dedo (mantener presionado y mover) o con el teclado (Alt + flechas).
// onDrop(id, fecha, idSiguiente): idSiguiente es la pieza que queda debajo, o null si va al final del día. Debe actualizar la pantalla de inmediato.
// label(fecha, lugar): texto que acompaña a la pieza. months(): [anterior, siguiente]. onMonth(±1): cambia de mes sin soltar la pieza.
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const cardOf = (id) => document.querySelector(`.pl-cell .pl-card[data-plan="${CSS.escape(id)}"]`);
// Cada pieza va dentro de una caja con su botón ⋮: se mueve la caja completa.
const boxOf = (c) => c?.closest('.pl-wrap') || c;
const idOf = (b) => b.dataset.plan || b.querySelector('.pl-card').dataset.plan;
const HOLD = 350, FLIP_WAIT = 650;

export function enableDrag(root, { onDrop, onMonth, months, label }) {
  let st = null;
  const cards = (cell) => [...cell.querySelectorAll('.pl-card')].filter((c) => c.dataset.plan !== st.id).map(boxOf);
  // Posición sin contar animaciones en curso: evita que el hueco salte mientras las piezas se acomodan.
  const midOf = (c, cell) => cell.getBoundingClientRect().top + (c.offsetParent === cell ? c.offsetTop : c.offsetTop - cell.offsetTop) + c.offsetHeight / 2;

  /** Marca la pieza original y fija el alto de los días. Se repite si la pantalla se redibuja a mitad del arrastre. */
  const adopt = () => {
    const h = cardOf(st.id); if (st.home === h && st.grid?.isConnected) return;
    st.home = h; h?.classList.add('is-drag'); st.grid = document.querySelector('.pl-cal'); st.cell = null; st.before = undefined; st.slot.remove();
    if (st.grid) { const cs = [...st.grid.querySelectorAll('.cal-cell')]; const hs = cs.map((c) => c.offsetHeight); cs.forEach((c, i) => { c.style.minHeight = `${hs[i]}px`; }); }
  };
  const dockHtml = () => { const [a, b] = months(); st.dock.innerHTML = `<button type="button" data-go="-1" tabindex="-1">‹ ${a}</button><span></span><button type="button" data-go="1" tabindex="-1">${b} ›</button>`; };
  const start = () => {
    const r = st.card.getBoundingClientRect(); st.on = true; st.dx = st.x - r.left; st.dy = st.y - r.top;
    st.ghost = document.createElement('div'); st.ghost.className = 'pl-ghost'; st.ghost.style.width = `${r.width}px`;
    st.tag = document.createElement('div'); st.tag.className = 'pl-ghost-tag'; const inner = document.createElement('div'); inner.className = 'pl-wrap'; inner.append(st.card.cloneNode(true)); st.ghost.append(inner, st.tag);
    st.slot = document.createElement('div'); st.slot.className = 'pl-slot'; st.slot.style.height = `${r.height}px`;
    st.dock = document.createElement('div'); st.dock.className = 'pl-dock'; dockHtml();
    document.body.append(st.dock, st.ghost); document.body.classList.add('pl-dragging');
    move();
  };
  const place = (cell, before) => {
    if (cell === st.cell && before === st.before) return;
    const near = [...new Set([st.cell, cell])].filter(Boolean).flatMap(cards); const was = new Map(near.map((c) => [c, c.getBoundingClientRect().top]));
    st.cell?.classList.remove('is-over'); st.cell = cell; st.before = before;
    boxOf(st.home)?.classList.toggle('is-home', !!cell && cell.contains(st.home));
    if (!cell) st.slot.remove(); else { cell.classList.add('is-over'); const next = before && cards(cell).find((c) => idOf(c) === before); if (next) next.before(st.slot); else cell.append(st.slot); }
    if (!calm()) for (const [c, top] of was) { const d = top - c.getBoundingClientRect().top; if (Math.abs(d) > 1) c.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: 160, easing: 'ease-out' }); }
    const xs = cell ? cards(cell) : []; const at = before ? xs.findIndex((c) => idOf(c) === before) : xs.length;
    st.tag.textContent = cell ? label(cell.dataset.newday, xs.length ? `${at + 1}.ª de ${xs.length + 1}` : '') : 'Suelte para dejarla donde estaba';
    st.tag.classList.toggle('is-out', !cell);
    st.dock.querySelector('span').textContent = st.touch ? 'Suelte en un día' : 'Suelte en un día · Esc cancela';
  };
  const move = () => {
    adopt();
    const gx = st.x - st.dx, gy = st.y - st.dy; st.ghost.style.transform = `translate(${gx}px, ${gy}px)`;
    st.ghost.classList.toggle('tag-l', gx + 230 > innerWidth);
    const under = document.elementFromPoint(st.x, st.y);
    const go = under?.closest('.pl-dock [data-go]') || null;
    if (go?.dataset.go !== st.go) { clearTimeout(st.goT); st.go = go?.dataset.go; st.dock.querySelectorAll('[data-go]').forEach((b) => b.classList.toggle('on', b === go)); if (go) st.goT = setTimeout(flip, FLIP_WAIT); }
    if (under && under === st.grid && st.cell) return; // en la rendija entre dos días se queda en el último
    const cell = under?.closest('.pl-cell[data-newday]') || null;
    const next = cell && cards(cell).find((c) => st.y < midOf(c, cell));
    place(cell, next ? idOf(next) : null);
  };
  const flip = () => { if (!st?.go) return; onMonth(Number(st.go)); st.go = undefined; dockHtml(); move(); };
  const tick = () => {
    if (!st?.on) return; const m = 80, top = 64; let v = 0;
    if (st.y >= top && st.y < top + m) v = -(top + m - st.y) / m; else if (st.y > innerHeight - m) v = (st.y - innerHeight + m) / m;
    if (v) { scrollBy(0, Math.max(-1, Math.min(1, v)) * 16); move(); } st.raf = requestAnimationFrame(tick);
  };
  /** La pieza vuela a su lugar final (o al original si se canceló). */
  const land = (s) => {
    const to = cardOf(s.id); const done = () => { s.ghost.remove(); if (to) { to.classList.remove('is-landing'); to.classList.add('is-landed'); setTimeout(() => to.classList.remove('is-landed'), 900); } };
    s.tag.remove(); if (!to || calm()) { done(); return; }
    const r = to.getBoundingClientRect(); to.classList.add('is-landing');
    const a = s.ghost.animate([{ transform: s.ghost.style.transform }, { transform: `translate(${r.left}px, ${r.top}px)` }], { duration: 170, easing: 'ease-out', fill: 'forwards' }); a.onfinish = done; a.oncancel = done;
  };
  const end = (drop) => {
    if (!st) return; const s = st; st = null; clearTimeout(s.timer); clearTimeout(s.goT); cancelAnimationFrame(s.raf);
    removeEventListener('pointermove', onMove); removeEventListener('pointerup', onUp); removeEventListener('pointercancel', onCancel); removeEventListener('keydown', onKey, true); removeEventListener('contextmenu', noMenu, true);
    s.card.removeEventListener('touchmove', onTouch); s.card.removeEventListener('touchend', onTouchEnd); s.card.removeEventListener('touchcancel', onTouchEnd);
    if (!s.on) return;
    s.slot.remove(); s.dock.remove(); s.cell?.classList.remove('is-over'); s.home?.classList.remove('is-drag'); boxOf(s.home)?.classList.remove('is-home'); document.body.classList.remove('pl-dragging');
    s.grid?.querySelectorAll('.cal-cell').forEach((c) => { c.style.minHeight = ''; });
    // El clic que sigue a soltar no debe abrir la ficha.
    const eat = (e) => { e.stopPropagation(); e.preventDefault(); }; addEventListener('click', eat, { capture: true, once: true }); setTimeout(() => removeEventListener('click', eat, true), 50);
    if (drop && s.cell) onDrop(s.id, s.cell.dataset.newday, s.before);
    land(s);
  };
  const to = (x, y) => { st.x = x; st.y = y; if (st.on) move(); };
  const onMove = (e) => {
    if (!st || e.pointerId !== st.pid || (st.on && st.touch)) return; to(e.clientX, e.clientY); if (st.on) return;
    const far = Math.hypot(st.x - st.x0, st.y - st.y0);
    if (st.touch) { if (far > 10) end(false); } else if (far > 5) { start(); tick(); }
  };
  const onUp = (e) => { if (st && e.pointerId === st.pid && !(st.on && st.touch)) end(true); };
  const onCancel = () => { if (st && !(st.on && st.touch)) end(false); };
  // En táctil se sigue el dedo con eventos touch: continúan aunque la pieza original desaparezca al cambiar de mes.
  const onTouch = (e) => { if (!st?.on) return; e.preventDefault(); to(e.touches[0].clientX, e.touches[0].clientY); };
  const onTouchEnd = (e) => { if (!st?.on) return; if (e.cancelable) e.preventDefault(); end(e.type === 'touchend'); };
  const onKey = (e) => { if (e.key === 'Escape' && st?.on) { e.stopPropagation(); end(false); } };
  const noMenu = (e) => { if (st) e.preventDefault(); };
  root.addEventListener('pointerdown', (e) => {
    const card = e.target.closest('.pl-cell .pl-card'); if (!card || e.button !== 0 || st) return;
    const touch = e.pointerType === 'touch';
    st = { card, id: card.dataset.plan, pid: e.pointerId, touch, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, on: false };
    if (touch) st.timer = setTimeout(() => { if (st) { start(); tick(); navigator.vibrate?.(15); } }, HOLD);
    addEventListener('pointermove', onMove); addEventListener('pointerup', onUp); addEventListener('pointercancel', onCancel); addEventListener('keydown', onKey, true); addEventListener('contextmenu', noMenu, true);
    card.addEventListener('touchmove', onTouch, { passive: false }); card.addEventListener('touchend', onTouchEnd); card.addEventListener('touchcancel', onTouchEnd);
  });
  // Teclado: Alt + ←/→ cambia de día, Alt + ↑/↓ cambia el orden dentro del día.
  root.addEventListener('keydown', (e) => {
    const card = e.target.closest?.('.pl-cell .pl-card'); if (!card || !e.altKey || st || !e.key.startsWith('Arrow')) return;
    e.preventDefault(); const id = card.dataset.plan; const cell = card.closest('.pl-cell'); let date = cell.dataset.newday; let before = null;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { const d = new Date(`${date}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + (e.key === 'ArrowLeft' ? -1 : 1)); date = d.toISOString().slice(0, 10); } else {
      const xs = [...cell.querySelectorAll('.pl-card')]; const i = xs.indexOf(card); const j = e.key === 'ArrowUp' ? i - 1 : i + 2;
      if (j < 0 || j > xs.length) return; before = xs[j]?.dataset.plan || null;
    }
    onDrop(id, date, before); cardOf(id)?.focus();
  });
}
