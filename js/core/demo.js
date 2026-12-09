// =====================================================================
// Generador de datos DEMO (ficticios). Todas las filas llevan source='demo'
// y los nombres incluyen la marca "(DEMO)". Se pueden borrar desde
// Configuración. Son deterministas (semilla fija) para que las pruebas
// sean reproducibles.
// =====================================================================
import { addDays, endOfMonth, pad } from './metrics.js';

function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

export function buildDemo({ endMonth = '2026-11', months = 24 } = {}) {
  const r = rng(20261206);
  const pick = (a) => a[Math.floor(r() * a.length)];
  const logn = (mu, sigma) => Math.exp(mu + sigma * Math.sqrt(-2 * Math.log(r() + 1e-9)) * Math.cos(2 * Math.PI * r()));
  const S = 'demo', now = new Date().toISOString();
  const importId = 'imp_demo';

  const units = [
    ['u_inst', 'Institucional UTE', 'institucional'], ['u_ing', 'Fac. Ciencias de la Ingeniería e Industrias (DEMO)', 'facultad'],
    ['u_adm', 'Fac. Derecho, Ciencias Administrativas y Sociales (DEMO)', 'facultad'], ['u_sal', 'Fac. Ciencias de la Salud Eugenio Espejo (DEMO)', 'facultad'],
    ['u_arq', 'Fac. Arquitectura y Urbanismo (DEMO)', 'facultad'], ['u_com', 'Fac. Ciencias Gastronómicas y Turismo (DEMO)', 'facultad'],
    ['u_odo', 'Fac. Odontología (DEMO)', 'facultad'], ['u_vet', 'Fac. Medicina Veterinaria y Agronomía (DEMO)', 'facultad'],
    ['u_con', 'Fac. Ciencias, Ingeniería y Construcción (DEMO)', 'facultad'],
    ['u_pos', 'Posgrados (DEMO)', 'posgrado'], ['u_ec', 'Educación Continua (DEMO)', 'educacion_continua'],
  ].map(([id, name, type]) => ({ id, name, type, parent_id: type === 'institucional' ? null : 'u_inst', active: true, source: S }));

  const cdefs = [
    ['c1', 'Valentina Ríos (DEMO)', 'u_ing', 1.25], ['c2', 'Mateo Cárdenas (DEMO)', 'u_adm', 0.9], ['c3', 'Camila Andrade (DEMO)', 'u_sal', 1.1],
    ['c4', 'Sebastián Mora (DEMO)', 'u_arq', 0.8], ['c5', 'Isabella Paredes (DEMO)', 'u_com', 1.45], ['c6', 'Joaquín Vega (DEMO)', 'u_ing', 0.7],
    ['c7', 'Daniela Suárez (DEMO)', 'u_pos', 1.0], ['c8', 'Nicolás Herrera (DEMO)', 'u_ec', 0.85], ['c9', 'Martina Loor (DEMO)', 'u_sal', 1.3],
    ['c10', 'Emilio Torres (DEMO)', 'u_adm', 1.05], ['c11', 'Paula Jaramillo (DEMO)', 'u_odo', 0.95], ['c12', 'Andrés Villacís (DEMO)', 'u_vet', 1.15],
    ['c13', 'Renata Salazar (DEMO)', 'u_con', 0.9],
  ];
  // Los creadores son personas del equipo que producen publicaciones para las cuentas oficiales (no tienen cuentas propias).
  const creators = cdefs.map(([id, name]) => ({ id, name, photo_url: null, handles: {}, links: {}, active: true, source: S }));
  const skill = Object.fromEntries(cdefs.map((c) => [c[0], c[3]]));
  // c6 fue reasignado de Ingeniería a Educación Continua en marzo 2026 (prueba de histórico)
  const creator_assignments = cdefs.flatMap(([id, , unit]) => id === 'c6'
    ? [{ id: 'as_c6a', creator_id: id, unit_id: 'u_ing', start_date: '2024-09-01', end_date: '2026-02-28', source: S },
       { id: 'as_c6b', creator_id: id, unit_id: 'u_ec', start_date: '2026-03-01', end_date: null, source: S }]
    : [{ id: `as_${id}`, creator_id: id, unit_id: unit, start_date: '2024-09-01', end_date: null, source: S }]);
  const unitOf = (cid, date) => (cid === 'c6' ? (date < '2026-03-01' ? 'u_ing' : 'u_ec') : cdefs.find((c) => c[0] === cid)[2]);

  // Cuentas oficiales: Facebook, Instagram y TikTok de la UTE y de cada facultad o unidad.
  // [id, platform, handle, owner, unit, creator, followers0, monthlyGrowth]
  const udefs = [['ing', 'u_ing', 'ingenieria', 9200, 6800], ['adm', 'u_adm', 'administrativas', 7400, 5900], ['sal', 'u_sal', 'salud', 11800, 8300],
    ['arq', 'u_arq', 'arquitectura', 5100, 3900], ['com', 'u_com', 'gastronomia', 4300, 3300], ['pos', 'u_pos', 'posgrados', 6900, 9800], ['ec', 'u_ec', 'educacioncontinua', 3600, 15200],
    ['odo', 'u_odo', 'odontologia', 4800, 3500], ['vet', 'u_vet', 'veterinaria', 6200, 4400], ['con', 'u_con', 'construccion', 3900, 2800]];
  const adefs = [
    ['a_ute_ig', 'instagram', '@ute.demo', 'institucional', 'u_inst', null, 84000, 0.018],
    ['a_ute_fb', 'facebook', 'UTE (DEMO)', 'institucional', 'u_inst', null, 121000, 0.004],
    ['a_ute_tt', 'tiktok', '@ute.demo', 'institucional', 'u_inst', null, 38000, 0.045],
    ...udefs.flatMap(([k, u, h, ig, fb], i) => [
      [`a_${k}_ig`, 'instagram', `@ute.${h}.demo`, 'institucional', u, null, ig, 0.009 + (i % 4) * 0.004],
      [`a_${k}_fb`, 'facebook', `UTE ${h} (DEMO)`, 'institucional', u, null, fb, 0.003 + (i % 3) * 0.001],
      [`a_${k}_tt`, 'tiktok', `@ute.${h}.demo`, 'institucional', u, null, Math.round(ig * 0.45), 0.03 + (i % 3) * 0.008],
    ]),
  ];
  const accounts = adefs.map(([id, platform, handle, owner_type, unit_id, creator_id]) => ({ id, platform, handle, owner_type, unit_id, creator_id, external_id: null, api_enabled: false, source: S }));

  // Meses
  const [ey, em] = endMonth.split('-').map(Number);
  const monthList = [];
  for (let i = months; i >= 0; i--) { const d = new Date(ey, em - 1 - i, 1); monthList.push([d.getFullYear(), d.getMonth()]); }

  const account_snapshots = [];
  for (const [id, , , owner, , , f0, g] of adefs) {
    let fol = f0;
    monthList.forEach(([y, m], i) => {
      const date = endOfMonth(y, m);
      if (i === 0) { account_snapshots.push({ id: `s_${id}_${y}${pad(m + 1)}`, account_id: id, date, followers: Math.round(fol), gained: null, lost: null, profile_visits: null, website_clicks: null, account_reach: null, leads: null, source: S, import_id: importId, validation: 'validado' }); return; }
      const season = [0, 1, 2, 7, 8].includes(m) ? 1.35 : 1; // temporadas de admisiones
      const gained = Math.round(fol * g * season * (0.7 + r() * 0.6) + fol * 0.006);
      const lost = Math.round(fol * 0.006 * (0.6 + r() * 0.8));
      fol = fol + gained - lost;
      account_snapshots.push({ id: `s_${id}_${y}${pad(m + 1)}`, account_id: id, date, followers: Math.round(fol), gained, lost,
        profile_visits: owner === 'institucional' ? Math.round(fol * (0.08 + r() * 0.05)) : null,
        website_clicks: owner === 'institucional' && !id.endsWith('_tt') ? Math.round(fol * (0.004 + r() * 0.004)) : null,
        account_reach: Math.round(fol * (1.2 + r())), leads: null, source: S, import_id: importId, validation: 'validado' });
      { const last = account_snapshots[account_snapshots.length - 1]; const h = ((i + 3) * 2654435761 + id.length * 97) >>> 0; const fShare = id.endsWith('_tt') ? 0.25 + (h % 15) / 100 : 0.45 + (h % 20) / 100;
        last.reach_followers = id.endsWith('_fb') ? null : Math.round(last.account_reach * fShare); last.reach_non_followers = id.endsWith('_fb') ? null : last.account_reach - last.reach_followers;
        last.contact_clicks = id.endsWith('_tt') ? null : Math.round(fol * (0.001 + (h % 10) / 5000)); }
    });
  }

  const topics = [['Experiencias estudiantiles', 1.15, 1.6, 1.8], ['Carreras y programas', 1.0, 0.9, 1.0], ['Investigación', 0.7, 0.9, 0.8],
    ['Vida en el campus', 1.1, 1.15, 1.1], ['Admisiones y becas', 1.05, 0.85, 1.2], ['Eventos', 0.85, 0.8, 0.6],
    ['Testimonios de graduados', 0.95, 1.25, 1.3], ['Tips académicos', 0.9, 1.05, 1.9]]; // [tema, alcance, engagement, guardados]
  const objectives = ['Posicionamiento', 'Captación', 'Comunidad', 'Información'];
  const FUNNEL_BY_OBJ = { Posicionamiento: 'reconocimiento', 'Información': 'consideracion', 'Captación': 'conversion', Comunidad: 'fidelizacion' };
  const fmtByPlat = { instagram: [['reel', 1.6], ['carrusel', 0.8], ['imagen', 0.55], ['historia', 0.3]], facebook: [['video', 1.1], ['imagen', 0.7], ['carrusel', 0.75], ['historia', 0.2]], tiktok: [['tiktok', 1.0]] };
  const baseReach = { instagram: 0.22, facebook: 0.06, tiktok: 0.32 };
  const titlesA = ['Un día en', 'Lo que nadie te cuenta de', '3 razones para estudiar', 'Así se vive', 'Detrás de cámaras:', 'Preguntas reales sobre', 'Mi primer semestre en', 'Conoce'];
  const titlesB = { u_inst: 'la UTE', u_ing: 'Ingeniería', u_adm: 'Administración', u_sal: 'Ciencias de la Salud', u_arq: 'Arquitectura', u_com: 'Gastronomía', u_pos: 'un posgrado', u_ec: 'Educación Continua', u_odo: 'Odontología', u_vet: 'Veterinaria', u_con: 'Construcción' };

  const campaigns = [
    { id: 'cmp1', name: 'Admisiones 2026 (DEMO)', objective: 'Captación de aspirantes de pregrado', unit_id: 'u_inst', start_date: '2026-01-01', end_date: '2026-02-15', platforms: ['instagram', 'tiktok'], investment: 4500, success_kpis: 'Leads ≥ 600 · Clics ≥ 5.000', creator_ids: ['c1', 'c5', 'c9'], source: S },
    { id: 'cmp2', name: 'Casa abierta Ingeniería (DEMO)', objective: 'Asistencia a casa abierta', unit_id: 'u_ing', start_date: '2026-05-01', end_date: '2026-05-20', platforms: ['instagram'], investment: 800, success_kpis: 'Registros ≥ 150', creator_ids: ['c1', 'c6'], source: S },
    { id: 'cmp3', name: 'Posgrados septiembre (DEMO)', objective: 'Leads de maestrías', unit_id: 'u_pos', start_date: '2026-09-01', end_date: '2026-09-30', platforms: ['instagram', 'facebook'], investment: 2200, success_kpis: 'Leads ≥ 200', creator_ids: ['c7'], source: S },
  ];
  const campaignFor = (date, unit, plat) => campaigns.find((c) => date >= c.start_date && date <= c.end_date && (c.unit_id === 'u_inst' || c.unit_id === unit) && c.platforms.includes(plat));

  const posts = [], post_metrics = [];
  const lastDay = endOfMonth(ey, em - 1);
  const folAt = (accId, date) => { const s = account_snapshots.filter((x) => x.account_id === accId && x.date <= date).pop(); return s ? s.followers : 5000; };
  let n = 0;
  monthList.slice(1).forEach(([y, m]) => {
    const perMonth = 44 + Math.floor(r() * 14);
    for (let i = 0; i < perMonth; i++) {
      const day = 1 + Math.floor(r() * new Date(y, m + 1, 0).getDate());
      const date = `${y}-${pad(m + 1)}-${pad(Math.min(day, 28))}`;
      const withCreator = r() < 0.86;
      const cid = withCreator ? pick(cdefs)[0] : null;
      const homeUnit = cid ? unitOf(cid, date) : pick(units).id;
      const acc = r() < 0.4 ? pick(accounts.filter((a) => a.unit_id === 'u_inst')) : pick(accounts.filter((a) => a.unit_id === homeUnit) .concat(accounts.filter((a) => a.unit_id === 'u_inst' && homeUnit === 'u_inst')));
      const unit = cid ? unitOf(cid, date) : acc.unit_id;
      const [format, fF] = pick(fmtByPlat[acc.platform]);
      const [topic, tR, tE, tS] = pick(topics);
      const cmp = campaignFor(date, unit, acc.platform);
      const fol = folAt(acc.id, date);
      const sk = cid ? skill[cid] : 1;
      // Hora de publicación determinista (no altera la secuencia aleatoria principal)
      const hh = ((n + 1) * 2654435761) >>> 0; const slots = [7, 8, 10, 12, 13, 15, 17, 18, 19, 20, 21];
      const hour = slots[hh % slots.length], minute = (hh >>> 8) % 4 * 15;
      const hourF = hour >= 18 && hour <= 20 ? 1.25 : hour <= 8 ? 0.8 : 1;
      const viral = r() < 0.03 ? 6 + r() * 10 : 1;
      const reach = Math.round(fol * baseReach[acc.platform] * fF * tR * sk * viral * hourF * logn(0, 0.45) + 150);
      const erBase = { instagram: 0.045, facebook: 0.022, tiktok: 0.06 }[acc.platform] * tE * (0.7 + sk * 0.3) * logn(0, 0.3) / Math.sqrt(viral);
      const inter = Math.max(1, Math.round(reach * erBase));
      const isVideo = ['reel', 'video', 'tiktok'].includes(format);
      const id = `p_demo_${++n}`;
      const duration = isVideo ? Math.round(15 + r() * 60) : null;
      const sharesW = 0.08 * (topic === 'Experiencias estudiantiles' ? 2.2 : 1), savesW = acc.platform === 'facebook' ? 0 : 0.07 * tS, commW = 0.06 * (topic === 'Admisiones y becas' ? 1.8 : 1);
      const story = format === 'historia';
      const likes = story ? null : Math.round(inter * (1 - sharesW - savesW - commW)), comments = Math.round(inter * commW * (story ? 2 : 1)), shares = Math.round(inter * sharesW);
      const saves = acc.platform === 'facebook' || story ? null : Math.round(inter * savesW);
      const views = isVideo ? Math.round(reach * (1.4 + r() * 1.1)) : story ? Math.round(reach * 1.15) : null;
      const objective = cmp ? 'Captación' : pick(objectives);
      const fh = ((n + 7) * 2246822519) >>> 0;
      const funnel = fh % 10 === 0 ? null : FUNNEL_BY_OBJ[objective];
      const avgW = isVideo ? Math.round(duration * (0.25 + r() * 0.35) * 10) / 10 : null;
      posts.push({ id, external_id: `demo${n}`, url: `https://example.com/demo/${acc.platform}/${n}`, platform: acc.platform, account_id: acc.id,
        creator_id: cid, unit_id: unit, campaign_id: cmp?.id || null, published_at: date, published_time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
        title: `${story ? 'Historia: ' : ''}${pick(titlesA)} ${titlesB[unit]}`, topic, objective, funnel_stage: funnel, format, duration_s: duration,
        thumbnail_url: null, source: S, import_id: importId, dedupe_key: `${acc.platform}|demo${n}` });
      const cap = story ? addDays(date, 1) : addDays(date, 28) > lastDay ? lastDay : addDays(date, 28);
      const metrics = { reach, impressions: acc.platform === 'facebook' ? Math.round(reach * 1.3) : null, views,
        views_3s: acc.platform === 'facebook' && isVideo ? Math.round(views * 0.55) : null,
        avg_watch_s: isVideo && acc.platform !== 'facebook' ? avgW : null,
        total_watch_s: isVideo && acc.platform !== 'facebook' ? Math.round(avgW * views) : null,
        completion_rate: acc.platform === 'tiktok' ? Math.round((8 + r() * 30) * 10) / 10 : null,
        likes, comments, shares, saves,
        profile_visits: Math.round(reach * (0.004 + r() * 0.01)),
        clicks: acc.platform === 'facebook' || cmp ? Math.round(reach * (0.003 + r() * 0.01)) : null,
        leads: cmp ? Math.round(reach * (0.0006 + r() * 0.0015)) : null, conversions: null,
        // Pauta (DEMO): solo cuentas oficiales UTE durante campañas; parte del alcance es pagado
        reach_paid: cmp && acc.unit_id === 'u_inst' ? Math.round(reach * (0.3 + ((n * 7919) % 30) / 100)) : (acc.unit_id === 'u_inst' ? 0 : null),
        views_paid: cmp && acc.unit_id === 'u_inst' && views ? Math.round(views * (0.3 + ((n * 104729) % 30) / 100)) : (acc.unit_id === 'u_inst' && views ? 0 : null),
        follows: acc.platform === 'instagram' && acc.owner_type === 'institucional' ? Math.round(reach * 0.002 * r()) : null };
      // Primera captura a los 7 días (valores menores) + captura final: prueba de "última captura"
      if (!story && r() < 0.3 && addDays(date, 7) < cap) {
        const early = Object.fromEntries(Object.entries(metrics).map(([k, v]) => [k, typeof v === 'number' && !['avg_watch_s', 'completion_rate'].includes(k) ? Math.round(v * 0.7) : v]));
        post_metrics.push({ id: `${id}_m0`, post_id: id, captured_at: addDays(date, 7), ...early, source: S, import_id: importId, validation: 'validado' });
      }
      post_metrics.push({ id: `${id}_m1`, post_id: id, captured_at: cap, ...metrics, source: S, import_id: importId, validation: 'validado' });
    }
  });

  // Audiencias (solo dimensiones que cada plataforma realmente entrega)
  const audiences = [];
  const cities = [['Quito', 46], ['Guayaquil', 14], ['Santo Domingo', 6], ['Latacunga', 4], ['Ambato', 4], ['Cuenca', 3.5], ['Ibarra', 3], ['Sangolquí', 3], ['Manta', 2], ['Riobamba', 2]];
  const ages = [['13-17', 6], ['18-24', 41], ['25-34', 30], ['35-44', 13], ['45-54', 6], ['55-64', 3], ['65+', 1]];
  const addDist = (account_id, date, audience_type, dimension, list, jitter = 0.15) => {
    const vals = list.map(([k, v]) => [k, v * (1 - jitter + r() * jitter * 2)]);
    const tot = list.reduce((s, [, v]) => s + v, 0), tv = vals.reduce((s, [, v]) => s + v, 0);
    for (const [k, v] of vals) audiences.push({ id: `au_${audiences.length}`, account_id, date, audience_type, dimension, key: k, value_pct: Math.round((v / tv) * tot * 10) / 10, source: S, import_id: importId });
  };
  // Actividad de seguidores por hora y día (Instagram la entrega como "seguidores en línea")
  const hourly = [1, 0.6, 0.4, 0.3, 0.3, 0.5, 1.2, 2.4, 3.2, 3.4, 3.6, 4.0, 4.6, 4.8, 4.2, 4.0, 4.3, 5.0, 6.1, 7.0, 7.4, 7.0, 5.3, 2.8];
  const daily = [['Lun', 14.6], ['Mar', 14.9], ['Mié', 15.2], ['Jue', 14.8], ['Vie', 14.1], ['Sáb', 12.6], ['Dom', 13.8]];
  for (const acc of ['a_ute_ig', 'a_sal_ig', 'a_ing_ig']) {
    addDist(acc, '2026-11-30', 'seguidores', 'actividad_hora', hourly.map((v, i) => [String(i).padStart(2, '0'), (v * 100) / hourly.reduce((a, b) => a + b, 0)]), 0.1);
    addDist(acc, '2026-11-30', 'seguidores', 'actividad_dia', daily, 0.05);
  }
  for (const date of ['2026-08-31', '2026-11-30']) {
    for (const acc of ['a_ute_ig', 'a_sal_ig', 'a_ing_ig']) {
      addDist(acc, date, 'seguidores', 'ciudad', cities); addDist(acc, date, 'seguidores', 'edad', ages);
      addDist(acc, date, 'seguidores', 'genero', [['Mujer', 56], ['Hombre', 44]]);
      addDist(acc, date, 'seguidores', 'pais', [['Ecuador', 92], ['Estados Unidos', 2.5], ['España', 2], ['Colombia', 1.5], ['Otros', 2]], 0.03);
      addDist(acc, date, 'interaccion', 'edad', [['13-17', 9], ['18-24', 52], ['25-34', 24], ['35-44', 9], ['45-54', 4], ['55-64', 1.5], ['65+', 0.5]]);
      addDist(acc, date, 'interaccion', 'ciudad', cities.map(([k, v]) => [k, k === 'Quito' ? v * 1.15 : v]));
    }
    addDist('a_ute_fb', date, 'seguidores', 'ciudad', cities.map(([k, v]) => [k, k === 'Guayaquil' ? v * 1.4 : v]));
    addDist('a_ute_fb', date, 'seguidores', 'edad', [['18-24', 22], ['25-34', 34], ['35-44', 23], ['45-54', 12], ['55-64', 6], ['65+', 3]]);
    addDist('a_ute_fb', date, 'seguidores', 'genero', [['Mujer', 53], ['Hombre', 47]]);
    addDist('a_ute_fb', date, 'seguidores', 'pais', [['Ecuador', 89], ['Estados Unidos', 4], ['España', 3], ['Otros', 4]], 0.03);
    // TikTok: solo país y género de seguidores (no entrega ciudad ni edad por API)
    addDist('a_ute_tt', date, 'seguidores', 'pais', [['Ecuador', 81], ['Colombia', 5], ['Perú', 4], ['México', 3], ['Otros', 7]], 0.05);
    addDist('a_ute_tt', date, 'seguidores', 'genero', [['Mujer', 58], ['Hombre', 40], ['Otro', 2]], 0.05);
  }

  const imports = ['seguidores', 'publicaciones', 'creadores', 'audiencias', 'campanas'].map((ds) => ({
    id: ds === 'publicaciones' ? importId : `${importId}_${ds}`, created_at: now, user_name: 'Sistema (DEMO)', dataset: ds, platform: null,
    period_from: `${monthList[0][0]}-${pad(monthList[0][1] + 1)}-01`, period_to: lastDay, source_id: 'demo', source: S,
    file_name: 'generado-demo', status: 'validado', rows_total: null, rows_ok: null, rows_duplicated: 0, rows_error: 0, notes: 'Datos ficticios para probar la plataforma.' }));

  return { units, creators, creator_assignments, accounts, account_snapshots, posts, post_metrics, audiences, campaigns, imports, sync_runs: [] };
}
