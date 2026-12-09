// Carga rápida: varios archivos a la vez (uno por cuenta, como los descarga Meta Business Suite o TikTok Studio).
// Detecta el tipo de datos, la red y la cuenta por las columnas y el nombre del archivo. Si el archivo no trae
// la columna de cuenta o de red, se elige una vez por archivo. Luego valida y guarda todo junto.
import { esc, ICONS, toast, platBadge } from '../ui/components.js';
import { autoMap, analyze, commitPlan } from '../import/importer.js';
import { store } from '../core/store.js';
import { ymd } from '../core/metrics.js';

const INSERT_ORDER = ['units', 'creators', 'creator_assignments', 'accounts', 'campaigns', 'posts', 'post_metrics', 'account_snapshots', 'audiences'];
const B = { files: [], cutDate: ymd(new Date()), checked: false, saving: false, done: null };
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const PL = { instagram: 'Instagram', facebook: 'Facebook', tiktok: 'TikTok' };

function guessPlatform(name, headers) {
  const h = norm(headers.join(' ')), n = norm(name);
  if (/tiktok/.test(n) || /video views|total play time|average watch time|tiempo de reproduccion|visualizaciones del video/.test(h)) return 'tiktok';
  if (/\b(fb|facebook)\b/.test(n) || /page name|nombre de la pagina|page id|identificador de la pagina/.test(h)) return 'facebook';
  if (/\b(ig|instagram)\b/.test(n) || /account username|nombre de usuario de la cuenta|instagram/.test(h)) return 'instagram';
  return '';
}
function guessAccount(name, platform) {
  const n = norm(name).replace(/\s+/g, '');
  const accs = store.state.accounts.filter((a) => !platform || a.platform === platform);
  const hit = accs.filter((a) => { const k = norm(a.handle).replace(/\s+/g, '').replace(/demo$/, ''); return k.length > 2 && n.includes(k); }).sort((a, b) => b.handle.length - a.handle.length)[0];
  return hit?.id || '';
}
function readOne(file) {
  return new Promise((res) => {
    if (/\.json$/i.test(file.name)) {
      const fj = new FileReader();
      fj.onload = () => { try { const j = JSON.parse(fj.result); const items = (j.items || []).filter((t) => t && t.external_id && isImg(t.thumb));
        if (!items.length) return res({ name: file.name, error: 'El .json no trae miniaturas válidas' });
        res({ name: file.name, rows: items, headers: [], thumbs: items, dataset: 'miniaturas', mapping: {}, hasPlat: true, hasAcc: true, platform: '', account: '', result: null }); } catch (e) { res({ name: file.name, error: `No se pudo leer: ${e.message}` }); } };
      fj.onerror = () => res({ name: file.name, error: 'No se pudo leer el archivo' }); return fj.readAsText(file);
    }
    if (!/\.(xlsx|xls|csv)$/i.test(file.name)) return res({ name: file.name, error: 'Formato no admitido (use .xlsx, .csv o el .json de miniaturas)' });
    const fr = new FileReader();
    fr.onload = () => {
      try {
        const X = globalThis.XLSX; const wb = X.read(fr.result, { type: 'array', cellDates: true, codepage: 65001, raw: /\.csv$/i.test(file.name) });
        const sheet = wb.SheetNames.find((n) => !/instruc/i.test(n)) || wb.SheetNames[0];
        const rows = X.utils.sheet_to_json(wb.Sheets[sheet], { defval: null, raw: true }).filter((r) => Object.values(r).some((v) => v !== null && v !== ''));
        const headers = Object.keys(rows[0] || {});
        const mp = autoMap(headers, 'publicaciones'), ms = autoMap(headers, 'seguidores');
        const looksPost = mp.titulo || mp.id_publicacion || mp.url; const looksFol = ms.seguidores || ms.ganados || ms.perdidos;
        const dataset = looksFol && !looksPost ? 'seguidores' : 'publicaciones';
        const mapping = dataset === 'publicaciones' ? mp : ms;
        const platform = mapping.plataforma ? '' : guessPlatform(file.name, headers);
        res({ name: file.name, rows, headers, dataset, mapping, hasPlat: !!mapping.plataforma, hasAcc: !!mapping.cuenta, platform, account: mapping.cuenta ? '' : guessAccount(file.name, platform), result: null });
      } catch (e) { res({ name: file.name, error: `No se pudo leer: ${e.message}` }); }
    };
    fr.onerror = () => res({ name: file.name, error: 'No se pudo leer el archivo' });
    fr.readAsArrayBuffer(file);
  });
}
function prepared(f) {
  const acc = store.state.accounts.find((a) => a.id === f.account);
  const rows = f.rows.map((r) => ({ ...r, ...(f.hasPlat ? {} : { __plataforma: f.platform }), ...(f.hasAcc ? {} : { __cuenta: acc?.handle || f.newAcc || '' }) }));
  const mapping = { ...f.mapping, ...(f.hasPlat ? {} : { plataforma: '__plataforma' }), ...(f.hasAcc ? {} : { cuenta: '__cuenta' }) };
  return { rows, mapping };
}
const handleOf = (f) => { if (!f.hasAcc) return store.state.accounts.find((a) => a.id === f.account)?.handle || (f.newAcc || '').trim(); const v = f.rows.find((r) => r[f.mapping.cuenta])?.[f.mapping.cuenta]; return v ? String(v).trim() : ''; };
const hk = (h) => norm(h).replace(/^@/, '').replace(/\s+/g, '');
const accOfFile = (f) => store.state.accounts.find((a) => a.platform === f.platform && hk(a.handle) === hk(handleOf(f)));
const unitCell = (f, i) => {
  if (f.dataset !== 'publicaciones') return '<span class="small muted">—</span>';
  const a = accOfFile(f); if (a?.unit_id) return `<span class="small">${esc(store.state.units.find((u) => u.id === a.unit_id)?.name.replace('Facultad de ', 'Fac. ') || '')}</span>`;
  return `<select class="input sm ${f.unit ? '' : 'need'}" data-bun="${i}"><option value="">¿De quién es la cuenta?</option>${store.state.units.filter((u) => u.active !== false).map((u) => `<option value="${u.id}" ${f.unit === u.id ? 'selected' : ''}>${esc(u.name.replace('Facultad de ', 'Fac. '))}</option>`).join('')}</select>`;
};
const isImg = (u) => typeof u === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(u) && u.length < 400000;
// Miniaturas: se cruzan por el identificador de la publicación en la red (el mismo del export de Meta).
const thumbMatches = (f) => { const by = new Map(store.state.posts.map((p) => [`${p.platform}|${p.external_id}`, p])); return f.thumbs.map((t) => [by.get(`${t.platform || 'instagram'}|${t.external_id}`), t]).filter(([p]) => p); };
const ready = (f) => !f.error && (f.hasPlat || f.platform) && (f.hasAcc || f.account || f.newAcc);

export function renderBatch() {
  const accs = store.state.accounts;
  const units = store.state.units;
  const accOptions = (f) => `<option value="">Elegir cuenta…</option>${units.filter((u) => accs.some((a) => a.unit_id === u.id && (!f.platform || a.platform === f.platform))).map((u) => `<optgroup label="${esc(u.name.replace(' (DEMO)', ''))}">${accs.filter((a) => a.unit_id === u.id && (!f.platform || a.platform === f.platform)).map((a) => `<option value="${a.id}" ${f.account === a.id ? 'selected' : ''}>${PL[a.platform]} · ${esc(a.handle)}</option>`).join('')}</optgroup>`).join('')}<option value="__new" ${f.newAcc ? 'selected' : ''}>+ Cuenta nueva…</option>`;
  const rowsHtml = B.files.map((f, i) => {
    if (f.error) return `<tr><td><b>${esc(f.name)}</b></td><td colspan="6" class="down">${esc(f.error)}</td><td><button class="btn ghost sm" data-bx="${i}">×</button></td></tr>`;
    if (f.thumbs) { const r = f.result; return `<tr><td><b>${esc(f.name)}</b><div class="small muted">${f.thumbs.length} imágenes</div></td><td colspan="4"><span class="small muted">Miniaturas de publicaciones: se cruzan solas con los posts ya cargados.</span></td><td>${r ? `<span class="gstat ok">${r.summary['Miniaturas']} miniaturas</span>${r.miss ? ` <span class="gstat warn">${r.miss} sin publicación cargada</span>` : ''}` : '<span class="gstat">Listo para validar</span>'}</td><td><button class="btn ghost sm" data-bx="${i}" aria-label="Quitar">×</button></td></tr>`; }
    const r = f.result;
    const status = !ready(f) ? '<span class="gstat warn">Falta elegir</span>' : !r ? '<span class="gstat">Listo para validar</span>' : !r.ok ? `<span class="gstat bad" title="${esc(r.fatal)}">Error</span>` : `<span class="gstat ok">${Object.entries(r.summary).slice(0, 1).map(([k, v]) => `${v} ${k.toLowerCase()}`).join(' · ')}</span>${r.errors.length ? ` <span class="gstat bad">${r.errors.length} filas con error</span>` : ''}`;
    return `<tr><td><b>${esc(f.name)}</b><div class="small muted">${f.rows.length} filas</div></td>
      <td><select class="input sm" data-bds="${i}"><option value="publicaciones" ${f.dataset === 'publicaciones' ? 'selected' : ''}>Publicaciones</option><option value="seguidores" ${f.dataset === 'seguidores' ? 'selected' : ''}>Seguidores</option></select></td>
      <td>${f.hasPlat ? '<span class="small muted">En el archivo</span>' : `<select class="input sm ${f.platform ? '' : 'need'}" data-bpl="${i}"><option value="">Elegir…</option>${Object.entries(PL).map(([k, l]) => `<option value="${k}" ${f.platform === k ? 'selected' : ''}>${l}</option>`).join('')}</select>`}</td>
      <td>${f.hasAcc ? '<span class="small muted">En el archivo</span>' : `<select class="input sm ${f.account || f.newAcc ? '' : 'need'}" data-bac="${i}">${accOptions(f)}</select>${f.newAcc ? `<input class="input sm" data-bnew="${i}" value="${esc(f.newAcc)}" placeholder="@usuario o nombre de página" style="margin-top:4px">` : ''}`}</td>
      <td>${unitCell(f, i)}</td><td>${status}</td><td><button class="btn ghost sm" data-bx="${i}" aria-label="Quitar">×</button></td></tr>`;
  }).join('');
  const allReady = B.files.length && B.files.every((f) => f.error || ready(f));
  const validated = B.files.length && B.files.every((f) => f.error || f.result?.ok);
  if (B.done) {
    return `<div class="card" style="text-align:center;padding:36px"><h2>Carga rápida completada</h2><p>${B.done.map((d) => `${esc(d.name)}: ${d.txt}`).join('<br>')}</p>
      <div class="row" style="justify-content:center;margin-top:14px"><button class="btn" id="bAgain">Cargar más archivos</button><a class="btn primary" href="#calendario">Ver el calendario</a></div></div>`;
  }
  return `<div class="card">
    <div class="row between"><div><h2>Carga rápida · varios archivos</h2><p class="small muted" style="margin:4px 0 0">Suelte todos los reportes juntos (uno por cuenta). Se detecta el tipo, la red y la cuenta; solo elige lo que falte.</p></div><button class="btn ghost" id="bBack">← Volver</button></div>
    <div class="drop" id="bDrop" tabindex="0" role="button" style="margin-top:14px">${ICONS.upload}<b>Arrastre aquí todos los archivos (.xlsx o .csv)</b><span class="muted small">o haga clic para elegir varios a la vez</span></div>
    <input type="file" id="bIn" accept=".xlsx,.xls,.csv,.json" multiple hidden>
    ${B.files.length ? `<div class="row" style="margin:14px 0 8px;gap:14px;flex-wrap:wrap"><div class="field" style="margin:0"><label for="bCut">Fecha de corte (día de descarga)</label><input class="input sm" type="date" id="bCut" value="${B.cutDate}"></div><span class="small muted">Para seguidores se usa la fecha que trae el archivo.</span></div>
      <div class="table-wrap"><table><thead><tr><th>Archivo</th><th>Tipo</th><th>Red</th><th>Cuenta</th><th>Facultad / unidad</th><th>Estado</th><th></th></tr></thead><tbody>${rowsHtml}</tbody></table></div>
      <div class="row" style="justify-content:flex-end;margin-top:12px;gap:8px"><button class="btn" id="bCheck" ${allReady ? '' : 'disabled'}>Validar todo</button><button class="btn primary" id="bSave" ${validated && !B.saving ? '' : 'disabled'}>${B.saving ? 'Guardando…' : 'Guardar todo'}</button></div>
      ${!allReady ? '<p class="small muted" style="text-align:right">Complete la red y la cuenta en las filas marcadas.</p>' : ''}` : ''}
  </div>`;
}

export function bindBatch(el, ctx, back) {
  const rr = () => ctx.rerender();
  el.querySelector('#bBack')?.addEventListener('click', back);
  el.querySelector('#bAgain')?.addEventListener('click', () => { Object.assign(B, { files: [], done: null }); rr(); });
  const drop = el.querySelector('#bDrop'), fi = el.querySelector('#bIn');
  const add = async (list) => { const got = await Promise.all([...list].map(readOne)); B.files.push(...got); rr(); };
  if (drop) {
    drop.onclick = () => fi.click();
    drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
    drop.ondragleave = () => drop.classList.remove('over');
    drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); add(e.dataTransfer.files); };
    fi.onchange = () => add(fi.files);
  }
  el.querySelector('#bCut')?.addEventListener('change', (e) => { B.cutDate = e.target.value; B.files.forEach((f) => { f.result = null; }); rr(); });
  el.addEventListener('change', (e) => {
    const d = e.target.dataset; let f;
    if (d.bds) { f = B.files[+d.bds]; f.dataset = e.target.value; f.mapping = autoMap(f.headers, f.dataset); f.hasPlat = !!f.mapping.plataforma; f.hasAcc = !!f.mapping.cuenta; }
    else if (d.bpl) { f = B.files[+d.bpl]; f.platform = e.target.value; if (!f.account) f.account = guessAccount(f.name, f.platform); else if (store.state.accounts.find((a) => a.id === f.account)?.platform !== f.platform) f.account = ''; }
    else if (d.bac) { f = B.files[+d.bac]; if (e.target.value === '__new') { f.account = ''; f.newAcc = f.newAcc || ' '; } else { f.account = e.target.value; f.newAcc = ''; const a = store.state.accounts.find((x) => x.id === f.account); if (a && !f.hasPlat) f.platform = a.platform; } }
    else if (d.bnew) { f = B.files[+d.bnew]; f.newAcc = e.target.value.trim(); }
    else if (d.bun) { B.files[+d.bun].unit = e.target.value; return; }
    else return;
    f.result = null; rr();
  });
  el.addEventListener('click', (e) => { const x = e.target.closest('[data-bx]'); if (x) { B.files.splice(+x.dataset.bx, 1); rr(); } });
  el.querySelector('#bCheck')?.addEventListener('click', () => {
    // Se valida en orden contra el estado actual; las cuentas nuevas de un archivo no se ven en otro hasta guardar.
    for (const f of B.files) { if (f.error) continue; if (f.thumbs) { f.result = { ok: true, errors: [], summary: { Miniaturas: f.thumbs.length }, miss: 0 }; continue; } const { rows, mapping } = prepared(f); f.result = analyze(rows, { dataset: f.dataset, mapping, state: store.state, cutDate: B.cutDate, createCreators: false }); }
    const bad = B.files.filter((f) => f.result && !f.result.ok); if (bad.length) toast(`${bad.length} archivo(s) con error: ${bad[0].result.fatal}`, 'err');
    rr();
  });
  el.querySelector('#bSave')?.addEventListener('click', async () => {
    B.saving = true; rr(); const done = [];
    for (const f of [...B.files].sort((a, b) => (a.thumbs ? 1 : 0) - (b.thumbs ? 1 : 0))) {
      if (f.error || !f.result?.ok) continue;
      if (f.thumbs) { try { const m = thumbMatches(f); for (const [p, t] of m) await store.update('posts', p.id, { thumbnail_url: t.thumb, ...(t.permalink && !p.url ? { url: t.permalink } : {}) }); done.push({ name: f.name, txt: `${m.length} miniaturas guardadas${f.thumbs.length - m.length ? ` · ${f.thumbs.length - m.length} sin publicación cargada (cargue primero el export de esa cuenta)` : ''}` }); } catch (err) { done.push({ name: f.name, txt: `<span class="down">Error: ${esc(err.message)}</span>` }); } continue; }
      try {
        const { rows, mapping } = prepared(f);
        const fresh = analyze(rows, { dataset: f.dataset, mapping, state: store.state, cutDate: B.cutDate, createCreators: false }); // revalida con lo ya guardado
        const { importRecord, plan } = commitPlan(fresh, { mapping, fileName: f.name, cutDate: B.cutDate, user: store.user, rawRows: f.rows.slice(0, 5000) });
        await store.insert('imports', [importRecord]);
        for (const c of INSERT_ORDER) if (plan[c]?.length) await store.insert(c, plan[c]);
        if (f.unit) { const a = accOfFile(f); if (a && !a.unit_id) await store.update('accounts', a.id, { unit_id: f.unit }); }
        done.push({ name: f.name, txt: Object.entries(fresh.summary).map(([k, v]) => `${v} ${k.toLowerCase()}`).join(' · ') });
      } catch (err) { done.push({ name: f.name, txt: `<span class="down">Error: ${esc(err.message)}</span>` }); }
    }
    B.saving = false; B.done = done; toast('Carga rápida guardada', 'ok'); rr();
  });
}
