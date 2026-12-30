// Registro de vistas y menú lateral.
import { overview, intelligence } from './overview.js';
import { community } from './community.js';
import { content } from './content.js';
import { creators } from './creators.js';
import { engagement } from './engagement.js';
import { audience } from './audience.js';
import { units } from './units.js';
import { campaigns } from './campaigns.js';
import { compare, history } from './history.js';
import { importView } from './import.js';
import { reports } from './reports.js';
import { calendar } from './calendar.js';
import { start, labeler } from './start.js';
import { settings } from './settings.js';
import { updateView } from './update.js';
import { goalsView } from './goals.js';
import { insightsView } from './insights.js';
import { dashboardView, execSummary } from './dashboard.js';
import { dailyView } from './daily.js';
import { wallView } from './wall.js';
import { planView } from './plan.js';
import { commentsView } from './comments.js';
import { askView } from './ask.js';

export const VIEWS = { consulta: askView, inicio: start, resumen: execSummary, etiquetar: labeler, inteligencia: intelligence, comunidad: community, contenido: content, calendario: calendar, creadores: creators, engagement, audiencias: audience,
  unidades: units, campanas: campaigns, comparador: compare, historicos: history, importacion: importView, actualizar: updateView, metas: goalsView, insights: insightsView, dashboard: dashboardView, dia: dailyView, publicaciones: wallView, planificacion: planView, comentarios: commentsView, reportes: reports, configuracion: settings };

export const NAV = [
  { group: '', items: [
    { id: 'dashboard', label: 'Dashboard', icon: 'chart' }, { id: 'publicaciones', label: 'Publicaciones', icon: 'play' }, { id: 'comentarios', label: 'Comentarios', icon: 'bell' },
    { id: 'consulta', label: 'Consulta rápida', icon: 'compare' }, { id: 'contenido', label: 'Rankings', icon: 'trophy' }, { id: 'insights', label: 'Recomendaciones', icon: 'bulb' },
    { id: 'calendario', label: 'Calendario', icon: 'calendar' }, { id: 'planificacion', label: 'Planificación', icon: 'file' }, { id: 'metas', label: 'Metas', icon: 'flag' }] },
  { group: 'Equipo', items: [{ id: 'creadores', label: 'Creadores', icon: 'star' }, { id: 'etiquetar', label: 'Etiquetar publicaciones', icon: 'tag' }] },
  { group: 'Más análisis', more: true, items: [
    { id: 'comparador', label: 'Comparador', icon: 'compare' }, { id: 'engagement', label: 'Engagement', icon: 'heart' },
    { id: 'audiencias', label: 'Audiencias', icon: 'globe' }, { id: 'unidades', label: 'Facultades', icon: 'building' },
    { id: 'campanas', label: 'Campañas', icon: 'flag' }, { id: 'historicos', label: 'Históricos', icon: 'clock' }, { id: 'reportes', label: 'Reportes', icon: 'file' }] },
  { group: 'Datos', items: [{ id: 'actualizar', label: 'Actualizar datos', icon: 'upload' }, { id: 'importacion', label: 'Importar archivos', icon: 'upload' }, { id: 'configuracion', label: 'Configuración', icon: 'gear' }] },
];
// "Resumen ejecutivo" se fusionó con el Dashboard y "Día a día" vive dentro de Publicaciones: siguen accesibles por enlace.
export const REDIRECT = { inicio: 'dashboard', resumen: 'dashboard' };

// Rol "creador": solo ve lo suyo (los datos ya vienen filtrados por la base, RLS) y solo estas secciones.
export const CREATOR_VIEWS = new Set(['consulta', 'dashboard', 'publicaciones', 'dia', 'contenido', 'insights', 'calendario', 'planificacion', 'comentarios', 'etiquetar']);
export const navFor = (role) => (role !== 'creador' ? NAV : [{ group: '', items: [
  { id: 'dashboard', label: 'Mi dashboard', icon: 'chart' }, { id: 'publicaciones', label: 'Mis publicaciones', icon: 'play' }, { id: 'comentarios', label: 'Comentarios', icon: 'bell' },
  { id: 'consulta', label: 'Consulta rápida', icon: 'compare' }, { id: 'contenido', label: 'Rankings', icon: 'trophy' }, { id: 'insights', label: 'Recomendaciones', icon: 'bulb' }, { id: 'calendario', label: 'Calendario', icon: 'calendar' },
  { id: 'planificacion', label: 'Planificación', icon: 'file' }, { id: 'etiquetar', label: 'Etiquetar mis publicaciones', icon: 'tag' }] }]);
