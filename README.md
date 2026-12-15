# ARTI · Marketing UTE

Antes llamado "UTE Creator Intelligence".

Plataforma de Business Intelligence para la Dirección de Marketing de Universidad UTE: mide crecimiento de comunidad, impacto de contenido, creadores, facultades, audiencias y campañas en Instagram, Facebook y TikTok.

## Qué incluye

| Área | Estado |
|---|---|
| 15 módulos (Resumen, Hallazgos, Calendario, Comunidad, Contenido, Creadores, Engagement, Audiencias, Facultades, Campañas, Comparador, Históricos, Importación, Reportes, Configuración) | Funcional |
| Filtros globales (periodo, plataforma, unidad, creador) con comparación automática contra el periodo anterior, más selector de plataforma propio en cada módulo | Funcional |
| Calendario de publicaciones con hora, color por rendimiento frente a la mediana de su cuenta, y mapa de mejor horario | Funcional (la hora requiere que la fuente la entregue) |
| Ficha de publicación: comparación con su cuenta, posición en el ranking, enlace al post original, asignación de creador y etapa del embudo | Funcional |
| Comparador publicación vs publicación | Funcional |
| Resumen mensual por creador (tipos, embudo, resultados, índice vs cuenta, mejor publicación) | Funcional |
| Filtros por tipo (historias, posts, carruseles, reels, videos, TikToks) y etapa del embudo | Funcional |
| Análisis de IA por publicación (Edge Function `post-analyzer`) | Programado; **no probado contra la API real** (requiere ANTHROPIC_API_KEY en Supabase) |
| Importación XLSX/CSV con mapeo automático, vista previa, validación, duplicados y registro de cargas | Funcional |
| Histórico sin sobrescritura (capturas por fecha) y reversión de importaciones (solo administradores) | Funcional |
| Reporte mensual con 13 secciones, exportación PDF, Excel y CSV | Funcional |
| Conclusiones automáticas con umbrales de muestra | Funcional (reglas explícitas, sin IA generativa) |
| Glosario y tooltips (las explicaciones quedan en el icono "i") | Funcional |
| Datos DEMO marcados y eliminables | Funcional |
| Almacenamiento local (IndexedDB del navegador) | Funcional |
| Supabase (PostgreSQL, autenticación, roles admin/analista, RLS) | Código y SQL listos; requiere crear el proyecto (ver docs/INSTALACION.md) |
| Conector Meta (Instagram + Facebook) | Programado como Edge Function; **no probado contra la API real** (requiere sus tokens) |
| Conector TikTok API for Business | Programado como Edge Function; **no probado contra la API real** (requiere app aprobada por TikTok) |

## Estructura

```
index.html               Punto de entrada
css/styles.css           Sistema visual
js/config.js             Configuración pública (URL y anon key de Supabase, umbrales)
js/core/metrics.js       Fórmulas y fechas (puras, probadas)
js/core/analytics.js     Indicadores por módulo
js/core/insights.js      Inteligencia de Marketing (reglas con umbrales)
js/core/glossary.js      Definiciones de cada indicador
js/core/store.js         Capa de datos: IndexedDB o Supabase
js/core/demo.js          Generador de datos DEMO (ficticios, marcados)
js/import/importer.js    Lectura, mapeo, validación y duplicados
js/export/exporter.js    CSV, Excel, PDF
js/ui/                   Componentes y gráficos
js/views/                Un archivo por módulo
js/data/ecuador-map.js   Mapa provincial simplificado (INEC)
js/vendor/               Copias locales de Chart.js, SheetJS, jsPDF, Supabase
supabase/schema.sql      Esquema, roles y seguridad
supabase/cron.sql        Programación diaria de los conectores
supabase/functions/      Edge Functions: meta-sync, tiktok-sync, tiktok-auth
tests/core.test.mjs      Pruebas automáticas (node --test tests/*.test.mjs)
docs/                    Instalación, integraciones y reglas de cálculo
```

## Probar en 1 minuto

Sirva la carpeta con cualquier servidor estático (los módulos ES no abren con doble clic):

```
npx serve .        # o: python3 -m http.server 8080
```

Abra la dirección indicada y elija "Explorar con datos DEMO".

## Pruebas

```
node --test tests/*.test.mjs
```

20 pruebas cubren fórmulas, periodos, filtros, separación de cuentas institucionales y de creadores, reasignación de creadores, rankings, umbrales de conclusiones, antes/después de campañas, lectura de números y fechas, importación, duplicados y no sobrescritura.

## Reglas de precisión

Ver docs/REGLAS-DE-CALCULO.md. Lo esencial: vacío = "No disponible", nunca cero; las reproducciones no se suman a las interacciones; el alcance sumado se llama "alcance acumulado" porque no son personas únicas; los seguidores de creadores nunca se suman a los de UTE; el crecimiento durante una campaña se presenta como "observado", no atribuido.

## Pendiente de seguridad

SheetJS 0.18.5 (la última publicada en npm/cdnjs) tiene una vulnerabilidad conocida al leer archivos manipulados (CVE-2023-30533). Para producción reemplace `js/vendor/xlsx.full.min.js` por la versión 0.20.3 o superior desde https://cdn.sheetjs.com y actualice la URL en index.html. El riesgo se limita a usuarios autenticados que suben archivos.
