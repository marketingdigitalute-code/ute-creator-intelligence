// Arrastrar piezas en el calendario con mouse o con el dedo (en pantallas táctiles: mantener presionado y mover).
// onDrop(id, fecha, idSiguiente): idSiguiente es la pieza que queda debajo, o null si se suelta al final del día.
export function enableDrag(root, onDrop) {
  let st = null;
  const cellAt = (x, y) => document.elementFromPoint(x, y)?.closest('.pl-cell[data-newday]');
  const start = () => {
    const r = st.card.getBoundingClientRect(); st.on = true; st.dx = st.x - r.left; st.dy = st.y - r.top;
    st.ghost = st.card.cloneNode(true); st.ghost.classList.add('pl-ghost'); st.ghost.style.width = `${r.width}px`;
    st.line = document.createElement('div'); st.line.className = 'pl-dropline';
    document.body.append(st.ghost); document.body.classList.add('pl-dragging'); st.card.classList.add('is-drag');
    move();
  };
  const move = () => {
    st.ghost.style.transform = `translate(${st.x - st.dx}px, ${st.y - st.dy}px)`;
    const cell = cellAt(st.x, st.y);
    if (st.cell !== cell) { st.cell?.classList.remove('is-over'); cell?.classList.add('is-over'); st.cell = cell; }
    if (!cell) { st.line.remove(); st.before = null; return; }
    const next = [...cell.querySelectorAll('.pl-card')].find((c) => { if (c === st.card) return false; const b = c.getBoundingClientRect(); return st.y < b.top + b.height / 2; });
    st.before = next?.dataset.plan || null;
    if (next) next.before(st.line); else cell.append(st.line);
  };
  const scroll = () => { if (!st?.on) return; const m = 60; const v = st.y < m ? -12 : st.y > innerHeight - m ? 12 : 0; if (v) { scrollBy(0, v); move(); } st.raf = requestAnimationFrame(scroll); };
  const end = (drop) => {
    if (!st) return; const s = st; st = null; clearTimeout(s.timer); cancelAnimationFrame(s.raf);
    removeEventListener('pointermove', onMove); removeEventListener('pointerup', onUp); removeEventListener('pointercancel', onCancel); removeEventListener('keydown', onKey, true);
    removeEventListener('touchmove', noScroll); removeEventListener('contextmenu', noMenu, true);
    if (!s.on) return;
    s.ghost.remove(); s.line.remove(); s.cell?.classList.remove('is-over'); s.card.classList.remove('is-drag'); document.body.classList.remove('pl-dragging');
    // El clic que sigue a soltar no debe abrir la ficha.
    const eat = (e) => { e.stopPropagation(); e.preventDefault(); }; addEventListener('click', eat, { capture: true, once: true }); setTimeout(() => removeEventListener('click', eat, true), 50);
    if (drop && s.cell) onDrop(s.card.dataset.plan, s.cell.dataset.newday, s.before);
  };
  const onMove = (e) => {
    if (!st || e.pointerId !== st.pid) return; st.x = e.clientX; st.y = e.clientY;
    if (st.on) { move(); return; }
    const far = Math.hypot(st.x - st.x0, st.y - st.y0) > 6;
    if (far && st.touch) end(false); else if (far) { start(); scroll(); }
  };
  const onUp = (e) => { if (st && e.pointerId === st.pid) end(true); };
  const onCancel = () => end(false);
  const onKey = (e) => { if (e.key === 'Escape' && st?.on) { e.stopPropagation(); end(false); } };
  const noScroll = (e) => { if (st?.on) e.preventDefault(); };
  const noMenu = (e) => { if (st) e.preventDefault(); };
  root.addEventListener('pointerdown', (e) => {
    const card = e.target.closest('.pl-cell .pl-card'); if (!card || e.button !== 0 || st) return;
    const touch = e.pointerType === 'touch';
    st = { card, pid: e.pointerId, touch, x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, on: false };
    if (touch) st.timer = setTimeout(() => { if (st) { start(); scroll(); navigator.vibrate?.(15); } }, 350);
    addEventListener('pointermove', onMove); addEventListener('pointerup', onUp); addEventListener('pointercancel', onCancel); addEventListener('keydown', onKey, true);
    addEventListener('touchmove', noScroll, { passive: false }); addEventListener('contextmenu', noMenu, true);
  });
}
