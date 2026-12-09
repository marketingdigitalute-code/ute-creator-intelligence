// Centro de importación de datos
import { esc, ICONS, table, toast, isNum, fmt, note, section, empty } from '../ui/components.js';
import { DATASETS, TEMPLATE_EXAMPLES, autoMap, analyze, commitPlan } from '../import/importer.js';
import { exportXLSX, exportCSV } from '../export/exporter.js';
import { store } from '../core/store.js';
import { ymd } from '../core/metrics.js';
import { renderBatch, bindBatch } from './batchimport.js';

const INSERT_ORDER = ['units', 'creators', 'creator_assignments', 'accounts', 'campaigns', 'posts', 'post_metrics', 'account_snapshots', 'audiences'];
const S = { step: 1, dataset: null, file: null, sheets: null, sheet: null, rows: [], headers: [], mapping: {}, cutDate: ymd(new Date()), result: null, createCreators: true };

export function openBatch() { S.mode = 'batch'; }

export const importView = {
  render() {
    if (S.mode === 'batch') return `<div class="page-head"><div><h1>Importar datos</h1></div></div>${renderBatch()}`;
    const steps = ['Tipo de datos', 'Archivo', 'Columnas', 'Revisión', 'Listo'];
    return `<div class="page-head"><div><h1>Importar datos</h1><p>Cargue los reportes que descarga de Meta Business Suite y TikTok Studio, o use las plantillas. Nada de lo que ya está guardado se borra ni se reemplaza.</p></div></div>
      <div class="steps">${steps.map((s, i) => `<div class="step ${S.step === i + 1 ? 'on' : S.step > i + 1 ? 'done' : ''}"><i>${S.step > i + 1 ? '✓' : i + 1}</i>${s}</div>`).join('')}</div>
      <div id="impBody">${[step1, step2, step3, step4, step5][S.step - 1]()}</div>
      ${S.step === 1 ? guide() : ''}`;
  },
  after(el, ctx) {
    if (S.mode === 'batch') { bindBatch(el, ctx, () => { S.mode = null; ctx.rerender(); }); return; }
    el.querySelector('#goBatch')?.addEventListener('click', () => { S.mode = 'batch'; ctx.rerender(); });
    const body = el.querySelector('#impBody');
    const rerender = () => ctx.rerender();
    body.querySelectorAll('[data-ds]').forEach((b) => b.addEventListener('click', () => { S.dataset = b.dataset.ds; S.step = 2; rerender(); }));
    body.querySelectorAll('[data-tpl]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); downloadTemplate(b.dataset.tpl, b.dataset.fmt); }));
    body.querySelector('#back')?.addEventListener('click', () => { S.step = Math.max(1, S.step - 1); rerender(); });
    body.querySelector('#restart')?.addEventListener('click', () => { Object.assign(S, { step: 1, dataset: null, file: null, rows: [], headers: [], mapping: {}, result: null }); rerender(); });
    // Paso 2: archivo
    const drop = body.querySelector('#drop'), fi = body.querySelector('#fileIn');
    if (drop) {
      drop.onclick = () => fi.click();
      drop.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') fi.click(); };
      drop.ondragover = (e) => { e.preventDefault(); drop.classList.add('over'); };
      drop.ondragleave = () => drop.classList.remove('over');
      drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove('over'); if (e.dataTransfer.files[0]) readFile(e.dataTransfer.files[0], rerender); };
      fi.onchange = () => fi.files[0] && readFile(fi.files[0], rerender);
    }
    body.querySelector('#sheetSel')?.addEventListener('change', (e) => { loadSheet(e.target.value); rerender(); });
    body.querySelector('#toMap')?.addEventListener('click', () => { S.step = 3; rerender(); });
    // Paso 3: mapeo
    body.querySelectorAll('[data-map]').forEach((s) => s.addEventListener('change', () => { S.mapping[s.dataset.map] = s.value || undefined; if (!s.value) delete S.mapping[s.dataset.map]; }));
    body.querySelector('#cutDate')?.addEventListener('change', (e) => { S.cutDate = e.target.value; });
    body.querySelector('#createCr')?.addEventListener('change', (e) => { S.createCreators = e.target.checked; });
    body.querySelector('#toReview')?.addEventListener('click', () => {
      S.result = analyze(S.rows, { dataset: S.dataset, mapping: S.mapping, state: store.state, cutDate: S.cutDate, createCreators: S.createCreators });
      if (!S.result.ok) return toast(S.result.fatal, 'err');
      S.step = 4; rerender();
    });
    body.querySelector('#save')?.addEventListener('click', async (e) => {
      e.target.disabled = true; e.target.textContent = 'Guardando…';
      try {
        const { importRecord, plan } = commitPlan(S.result, { mapping: S.mapping, fileName: S.file, cutDate: S.cutDate, user: store.user, rawRows: S.rows.slice(0, 5000) });
        await store.insert('imports', [importRecord]);
        for (const c of INSERT_ORDER) if (plan[c]?.length) await store.insert(c, plan[c]);
        S.saved = { rec: importRecord, counts: Object.fromEntries(Object.entries(plan).map(([k, v]) => [k, v.length])) };
        S.step = 5; toast('Importación guardada correctamente.', 'ok'); rerender();
      } catch (err) { toast(`Error al guardar: ${err.message}. No se guardó nada nuevo después del error; revise y reintente.`, 'err'); e.target.disabled = false; e.target.textContent = 'Confirmar y guardar'; }
    });
    body.querySelector('#errCsv')?.addEventListener('click', () => exportCSV(S.result.errors.map((x) => ({ fila: x.line, error: x.msg })), 'errores-importacion.csv'));
  },
};

function step1() {
  const desc = { publicaciones: 'Una fila por publicación con sus métricas (alcance, reproducciones, me gusta…). Puede reimportar el mismo archivo con otra fecha de corte para guardar la evolución.', seguidores: 'Una fila por cuenta y fecha de corte: seguidores, ganados, perdidos, visitas al perfil.', creadores: 'Lista de creadores con su unidad y usuarios en redes.', audiencias: 'Distribuciones por país, ciudad, edad y género (en porcentaje).', campanas: 'Campañas con fechas, unidad, creadores e inversión.' };
  return `<button class="card batch-cta" id="goBatch">${ICONS.upload}<div><b>Carga rápida: varios archivos a la vez</b><span>Suelte todos los reportes de Meta y TikTok juntos (uno por cuenta o facultad). Se detecta tipo, red y cuenta.</span></div><span class="go">→</span></button>
    <p class="small muted" style="margin:14px 0 8px">O cargue un solo archivo paso a paso:</p>
    <div class="grid g3">${Object.entries(DATASETS).map(([k, d]) => `<div class="card" style="cursor:pointer" data-ds="${k}" role="button" tabindex="0"><h3>${esc(d.label)} <span class="info" tabindex="0" data-tip='${esc(JSON.stringify({ t: d.label, w: desc[k] }))}'>i</span></h3>
    <div class="row" style="margin-top:10px"><button class="btn sm" data-tpl="${k}" data-fmt="xlsx">${ICONS.download} Plantilla Excel</button><button class="btn sm ghost" data-tpl="${k}" data-fmt="csv">CSV</button></div></div>`).join('')}</div>`;
}
function step2() {
  return `<div class="card"><div class="row between" style="margin-bottom:14px"><h2>${esc(DATASETS[S.dataset].label)}</h2><button class="btn ghost" id="back">← Cambiar tipo</button></div>
    <div class="drop" id="drop" tabindex="0" role="button" aria-label="Seleccionar archivo">${ICONS.upload}<b>Arrastre aquí su archivo Excel (.xlsx) o CSV</b><span class="muted small">o haga clic para buscarlo en su equipo</span></div>
    <input type="file" id="fileIn" accept=".xlsx,.xls,.csv" hidden>
    ${S.rows.length ? `<div style="margin-top:16px"><div class="row between"><div><b>${esc(S.file)}</b> · ${S.rows.length} filas · ${S.headers.length} columnas</div>${S.sheets?.length > 1 ? `<div class="fsel"><label>Hoja</label><select id="sheetSel">${S.sheets.map((s) => `<option ${s === S.sheet ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></div>` : ''}</div>
      <h3 style="margin:14px 0 8px">Vista previa</h3>${preview()}<div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn primary" id="toMap">Continuar: revisar columnas</button></div></div>` : ''}</div>`;
}
function preview() {
  const h = S.headers.slice(0, 12);
  return `<div class="table-wrap"><table><thead><tr>${h.map((x) => `<th>${esc(x)}</th>`).join('')}${S.headers.length > 12 ? `<th>+${S.headers.length - 12} más</th>` : ''}</tr></thead><tbody>${S.rows.slice(0, 6).map((r) => `<tr>${h.map((x) => `<td>${esc(r[x] instanceof Date ? ymd(r[x]) : r[x] ?? '')}</td>`).join('')}${S.headers.length > 12 ? '<td></td>' : ''}</tr>`).join('')}</tbody></table></div>`;
}
function step3() {
  const def = DATASETS[S.dataset];
  const detected = Object.keys(S.mapping).length;
  return `<div class="card"><div class="row between"><div><h2>Relacione las columnas</h2><p class="muted small" style="margin:4px 0 0">Se reconocieron automáticamente ${detected} de ${Object.keys(def.fields).length} campos. Revise y corrija si es necesario. Los campos marcados con * son obligatorios.</p></div><button class="btn ghost" id="back">← Volver</button></div>
    ${def.needsCutDate ? `<div class="grid g2" style="margin:16px 0"><div class="field"><label for="cutDate">Fecha de corte del reporte *</label><input class="input" type="date" id="cutDate" value="${S.cutDate}"><span class="hint">Día en que se descargó el reporte. Las métricas de cada publicación son acumuladas hasta esta fecha. Si el archivo trae la columna "fecha de captura", se usa esa.</span></div>
      <div class="field"><label>Creadores no registrados</label><label class="check"><input type="checkbox" id="createCr" ${S.createCreators ? 'checked' : ''}> Crearlos automáticamente</label><span class="hint">Si se desmarca, las publicaciones de creadores no registrados quedan sin creador.</span></div></div>` : ''}
    <div class="table-wrap"><table><thead><tr><th>Campo de la plataforma</th><th>Columna de su archivo</th><th>Ejemplo</th></tr></thead><tbody>
    ${Object.entries(def.fields).map(([f, d]) => `<tr><td><b>${esc(f.replace(/_/g, ' '))}</b>${d.req ? ' *' : ''}</td><td><select class="input" data-map="${f}" style="min-height:36px"><option value="">— No incluir —</option>${S.headers.map((h) => `<option ${S.mapping[f] === h ? 'selected' : ''}>${esc(h)}</option>`).join('')}</select></td><td class="small muted">${esc(S.mapping[f] ? fmtEx(S.rows[0]?.[S.mapping[f]]) : '')}</td></tr>`).join('')}
    </tbody></table></div>
    ${note('Columnas sin relacionar se guardan como "No disponible", nunca como cero. El archivo original se conserva en el registro de la importación.')}
    <div class="row" style="justify-content:flex-end;margin-top:14px"><button class="btn primary" id="toReview">Validar datos</button></div></div>`;
}
const fmtEx = (v) => (v instanceof Date ? ymd(v) : v ?? '');
function step4() {
  const r = S.result;
  return `<div class="card"><div class="row between"><h2>Resumen antes de guardar</h2><button class="btn ghost" id="back">← Corregir columnas</button></div>
    <div class="kv" style="margin:16px 0"><div><span>Filas leídas</span><b>${r.total}</b></div>${Object.entries(r.summary).map(([k, v]) => `<div><span>${esc(k)}</span><b>${v}</b></div>`).join('')}<div><span>Filas con error (no se guardan)</span><b style="color:${r.errors.length ? 'var(--down)' : ''}">${r.errors.length}</b></div></div>
    ${r.warnings.length ? `<div class="banner warn" style="display:block"><b>Advertencias (${r.warnings.length})</b><ul style="margin:6px 0 0;padding-left:18px">${r.warnings.slice(0, 15).map((w) => `<li>${esc(w)}</li>`).join('')}</ul>${r.warnings.length > 15 ? `<div class="small">y ${r.warnings.length - 15} más.</div>` : ''}</div>` : '<div class="banner binfo">Sin advertencias.</div>'}
    ${r.errors.length ? `<details style="margin-bottom:12px"><summary><b>Ver filas con error (${r.errors.length})</b></summary>${table([{ key: 'l', label: 'Fila', get: (x) => x.line, kind: 'int' }, { key: 'm', label: 'Problema', get: (x) => x.msg }], r.errors.slice(0, 100))}<button class="btn sm" id="errCsv" style="margin-top:8px">Descargar errores (CSV)</button></details>` : ''}
    ${r.duplicates.length ? `<details style="margin-bottom:12px"><summary><b>Ver duplicados omitidos (${r.duplicates.length})</b></summary>${table([{ key: 'l', label: 'Fila', get: (x) => x.line, kind: 'int' }, { key: 'm', label: 'Motivo', get: (x) => x.reason }], r.duplicates.slice(0, 100))}</details>` : ''}
    <div class="row" style="justify-content:flex-end"><button class="btn primary" id="save" ${Object.values(r.plan).every((a) => !a.length) ? 'disabled' : ''}>Confirmar y guardar</button></div>
    ${Object.values(r.plan).every((a) => !a.length) ? '<p class="small muted" style="text-align:right">No hay filas nuevas para guardar.</p>' : ''}</div>`;
}
function step5() {
  const c = S.saved?.counts || {};
  const L = { posts: 'publicaciones', post_metrics: 'capturas de métricas', account_snapshots: 'registros de seguidores', audiences: 'filas de audiencia', creators: 'creadores', accounts: 'cuentas', campaigns: 'campañas', creator_assignments: 'asignaciones' };
  return `<div class="card" style="text-align:center;padding:40px"><div style="width:56px;height:56px;border-radius:50%;background:#E7F3EC;color:var(--up);display:grid;place-items:center;margin:0 auto 12px;font-size:28px">✓</div><h2>Importación completada</h2>
    <p>${Object.entries(c).filter(([, v]) => v).map(([k, v]) => `${v} ${L[k] || k}`).join(' · ') || 'Sin filas nuevas.'}</p>
    <p class="small muted">Registrada en Históricos &gt; Registro de importaciones con estado "${esc(S.saved?.rec.status)}".</p>
    <div class="row" style="justify-content:center;margin-top:16px"><button class="btn" id="restart">Importar otro archivo</button><a class="btn primary" href="#calendario">Ver el calendario</a></div></div>`;
}
function guide() {
  return `<details class="more card glass" style="margin-top:24px"><summary>${ICONS.book}<span>Guía: cómo descargar los reportes de Meta y TikTok</span></summary><div class="grid g3 more-body">
    <div class="card"><h3>Instagram y Facebook</h3><ol class="small" style="padding-left:18px;margin:8px 0 0"><li>Abra Meta Business Suite &gt; Estadísticas &gt; Contenido.</li><li>Elija el rango de fechas y la cuenta.</li><li>Use "Exportar datos" y descargue en CSV o Excel.</li><li>Importe como "Métricas por publicación" con la fecha de descarga como fecha de corte.</li></ol></div>
    <div class="card"><h3>TikTok</h3><ol class="small" style="padding-left:18px;margin:8px 0 0"><li>Abra TikTok Studio en computadora &gt; Analíticas.</li><li>Elija el rango (TikTok limita a los últimos 60 días: descargue cada mes para no perder histórico).</li><li>Descargue los datos y use la plantilla de publicaciones si el archivo no trae una fila por video.</li></ol></div>
    <div class="card"><h3>Buenas prácticas</h3><ul class="small" style="padding-left:18px;margin:8px 0 0"><li>Descargue los reportes siempre el mismo día de cada mes.</li><li>Cargue los seguidores con fecha de corte de fin de mes.</li><li>Si un dato no existe, deje la celda vacía: vacío es "No disponible"; 0 es cero.</li><li>Reimportar el mismo archivo no duplica: se detecta y se omite.</li></ul></div></div></details>`;
}

function readFile(file, done) {
  if (!/\.(xlsx|xls|csv)$/i.test(file.name)) return toast('Formato no admitido. Use .xlsx o .csv.', 'err');
  if (file.size > 25 * 1024 * 1024) return toast('El archivo supera 25 MB. Divídalo por periodos.', 'err');
  const X = globalThis.XLSX; if (!X) return toast('No se cargó la librería de lectura de Excel.', 'err');
  const fr = new FileReader();
  fr.onload = () => {
    try {
      const wb = X.read(fr.result, { type: 'array', cellDates: true, codepage: 65001, raw: /\.csv$/i.test(file.name) });
      S.wb = wb; S.sheets = wb.SheetNames; S.file = file.name;
      loadSheet(wb.SheetNames.find((n) => !/instruc/i.test(n)) || wb.SheetNames[0]);
      if (!S.rows.length) toast('El archivo no tiene filas de datos.', 'err');
      done();
    } catch (e) { toast(`No se pudo leer el archivo: ${e.message}`, 'err'); }
  };
  fr.onerror = () => toast('No se pudo leer el archivo.', 'err');
  fr.readAsArrayBuffer(file);
}
function loadSheet(name) {
  const X = globalThis.XLSX; S.sheet = name;
  const rows = X.utils.sheet_to_json(S.wb.Sheets[name], { defval: null, raw: true });
  // Encabezados limpios (se respetan los originales)
  S.rows = rows.filter((r) => Object.values(r).some((v) => v !== null && v !== ''));
  S.headers = Object.keys(S.rows[0] || {});
  S.mapping = autoMap(S.headers, S.dataset);
}
function downloadTemplate(ds, fmt) {
  const def = DATASETS[ds]; const cols = Object.keys(def.fields);
  const ex = TEMPLATE_EXAMPLES[ds];
  try {
    if (fmt === 'csv') exportCSV([ex], `plantilla-${ds}.csv`, cols);
    else exportXLSX([{ name: 'Datos', rows: [ex], columns: cols }, { name: 'Instrucciones', aoa: [['Campo', 'Obligatorio', 'Descripción'], ...cols.map((c) => [c, def.fields[c].req ? 'Sí' : 'No', def.fields[c].type === 'date' ? 'Fecha AAAA-MM-DD' : def.fields[c].type === 'num' ? 'Número. Vacío = no disponible; 0 = cero.' : def.fields[c].type === 'pct' ? 'Porcentaje 0–100' : 'Texto'])] }], `plantilla-${ds}.xlsx`);
    toast('Plantilla generada. Borre la fila de ejemplo antes de importar.', 'ok');
  } catch (e) { toast(e.message, 'err'); }
}
