// Selector "Dónde se publica": una facultad con sus redes y, más abajo, las demás facultades.
// Deja en el formulario account_id (cuenta principal) y una casilla data-multi por cuenta, que es lo que leen el guardado y la publicación.
import { esc, PLAT_COLOR } from './components.js';
import { PLATFORMS } from '../core/analytics.js';
import { isAuto } from '../core/publish.js';
import { DEFAULT_NETS, blocked, defaultGroup, groupAccounts, mainOf, pickNets } from '../core/account-groups.js';

/** Estado del selector; vive fuera del formulario para no perderse cuando este se redibuja.
 *  on: cuentas ya elegidas, o null para abrir con las que vienen por defecto. */
export function pickerState(accs, units, { on = null, main = '', kept = [], ...hint }) {
  const groups = groupAccounts(accs, units); const group = defaultGroup(groups, { ...hint, accountId: main || hint.accountId });
  const g = groups.find((x) => x.id === group);
  // nets: redes que la persona quiere en la facultad elegida; se recuerdan aunque pase por una que no las tenga.
  const nets = new Set(on ? (g?.accs || []).filter((a) => on.includes(a.id)).map((a) => a.platform) : DEFAULT_NETS);
  return { accs, groups, group, nets, kept, more: false, main, on: new Set(on || (g ? [...pickNets(g), ...(hint.accountId ? [hint.accountId] : [])] : [])) };
}
const active = (st, format) => st.accs.filter((a) => st.on.has(a.id) && !blocked(a, format, st.kept)).map((a) => a.id);

/** onChange(cambióLaPrincipal). Devuelve { refresh } para cuando cambia el formato. */
export function mountPicker(host, st, { format, onChange }) {
  const pill = (a, on) => { const no = blocked(a, format(), st.kept);
    return `<label class="ac-p ${no ? 'is-no' : ''}" title="${esc(no ? 'TikTok no recibe historias' : `${PLATFORMS[a.platform]} · ${a.handle}`)}"><input type="checkbox" data-multi="${esc(a.id)}" ${on.includes(a.id) ? 'checked' : ''} ${no ? 'disabled' : ''}><i class="dot" style="background:${PLAT_COLOR[a.platform]}"></i><span><b>${PLATFORMS[a.platform]}</b><small>${esc(no ? 'no recibe historias' : a.handle)}</small></span></label>`; };
  const draw = () => {
    const on = active(st, format()); const g = st.groups.find((x) => x.id === st.group); st.main = mainOf(st.accs, on, st.main, g?.accs);
    const rest = st.groups.filter((x) => x !== g); const shown = rest.filter((x) => st.more || x.accs.some((a) => on.includes(a.id)));
    const fb = g?.accs.find((a) => a.platform === 'facebook');
    host.innerHTML = `<input type="hidden" name="account_id" value="${esc(st.main)}"><div class="ac-h">Dónde se publica</div>
      <div class="ac-g">${st.groups.length > 1 ? `<select class="input" data-acg aria-label="Facultad"><option value="">Elegir facultad…</option>${st.groups.map((x) => `<option value="${esc(x.id)}" ${x === g ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>` : `<b class="ac-n">${esc(st.groups[0]?.name || 'No tiene cuentas asignadas')}</b>`}
        ${g ? `<div class="ac-ps">${g.accs.map((a) => pill(a, on)).join('')}</div>` : ''}</div>
      ${fb && !on.includes(fb.id) ? '<p class="ac-t">Facebook está apagado. Tóquelo si también debe salir ahí.</p>' : ''}
      ${st.accs.some((a) => on.includes(a.id) && !isAuto(a.platform)) ? '<p class="ac-t">En TikTok la pieza queda planificada, pero todavía se sube a mano.</p>' : ''}
      ${shown.length ? `<div class="ac-m">${shown.map((x) => `<div class="ac-r" role="group" aria-label="${esc(x.name)}"><span class="ac-n">${esc(x.name)}</span><div class="ac-ps">${x.accs.map((a) => pill(a, on)).join('')}</div></div>`).join('')}</div>` : ''}
      ${rest.length && g ? `<button type="button" class="btn ghost sm" data-acmore aria-expanded="${st.more}">${st.more ? 'Ver menos cuentas' : '+ Agregar más cuentas'}</button>` : ''}`;
  };
  const apply = (focus) => { const was = st.main; draw(); if (focus) host.querySelector(focus)?.focus(); onChange(st.main !== was); };
  host.addEventListener('change', (e) => {
    const t = e.target;
    if (t.matches('[data-multi]')) { const id = t.dataset.multi; const mine = st.groups.find((x) => x.id === st.group)?.accs.find((a) => a.id === id);
      if (t.checked) { st.on.add(id); if (mine) st.nets.add(mine.platform); } else { st.on.delete(id); if (mine) st.nets.delete(mine.platform); } apply(`[data-multi="${CSS.escape(t.dataset.multi)}"]`); }
    else if (t.matches('[data-acg]')) {
      // Al cambiar de facultad se conservan las mismas redes que estaban marcadas.
      const old = st.groups.find((x) => x.id === st.group);
      for (const a of old?.accs || []) st.on.delete(a.id);
      st.group = t.value; const g = st.groups.find((x) => x.id === st.group); if (g) for (const id of pickNets(g, st.nets.size ? [...st.nets] : undefined)) st.on.add(id);
      apply('[data-acg]');
    }
  });
  host.addEventListener('click', (e) => { if (e.target.closest('[data-acmore]')) { st.more = !st.more; draw(); host.querySelector('[data-acmore]')?.focus(); } });
  draw();
  return { refresh: () => apply() };
}
