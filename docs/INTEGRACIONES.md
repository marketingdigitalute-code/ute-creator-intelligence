# Conectores con Meta y TikTok

Los conectores son funciones de servidor (Supabase Edge Functions). Cada día guardan una nueva "foto" de seguidores y de métricas por publicación, sin borrar las anteriores. Así se construye el histórico que las plataformas no conservan (Instagram solo entrega la demografía de la semana o del mes, y TikTok la de los últimos 60 días).

> Seguridad: los tokens se guardan como **secretos de Supabase** o en la tabla `integration_credentials`, que ningún usuario puede leer. Nunca los pegue en un chat, en un correo, en `js/config.js` ni en el navegador.

> Estado (9 dic 2026): probado contra la API real de Meta v27.0 desde el Explorador con 9 páginas y 8 cuentas de Instagram de la UTE: seguidores diarios, ganados/perdidos y métricas por publicación de Instagram funcionan. Las publicaciones de Facebook requieren `pages_read_user_content`. TikTok aún no se ha probado con credenciales reales.

## Preparación común

1. Instale la CLI de Supabase en su computadora: https://supabase.com/docs/guides/cli
2. En una terminal, dentro de la carpeta del proyecto:
   ```
   supabase login
   supabase link --project-ref <PROJECT_REF>
   supabase secrets set CRON_SECRET=<una cadena larga y aleatoria>
   supabase functions deploy meta-sync
   supabase functions deploy tiktok-sync
   supabase functions deploy tiktok-auth --no-verify-jwt
   ```
3. Active las extensiones `pg_cron` y `pg_net` (Database > Extensions), edite `supabase/cron.sql` con su PROJECT_REF y CRON_SECRET y ejecútelo en SQL Editor. Meta se sincroniza cada 3 horas; TikTok, a las 06:15 de Ecuador.

## Meta: Instagram y Facebook

Requisitos: las cuentas de Instagram deben ser **profesionales** (empresa o creador) y estar vinculadas a una Página de Facebook dentro del Business Manager de UTE.

1. **App**: https://developers.facebook.com > Mis apps > Crear app > tipo "Empresa" (Business). Asóciela al Business Manager de UTE.
2. **Productos**: agregue "Instagram" (API con inicio de sesión de Facebook) y "Facebook Login for Business".
3. **Usuario del sistema** (token que no caduca): Business Manager > Configuración del negocio > Usuarios > Usuarios del sistema > Agregar (rol Administrador). Asígnele los activos: Páginas y cuentas de Instagram de UTE (control total) y la app del paso 1.
4. **Generar token** del usuario del sistema con estos permisos: `instagram_basic`, `instagram_manage_insights`, `pages_show_list`, `pages_read_engagement`, `read_insights`, `business_management`, `pages_read_user_content` (sin este último Meta no entrega las publicaciones de Facebook; verificado el 9 dic 2026).
   (probable) Para activos propios del mismo Business Manager basta el acceso estándar; si Meta pide revisión de la app, solicite "Advanced Access" para esos permisos.
5. **Guardar el token** (en su terminal, no en el chat):
   ```
   supabase secrets set META_ACCESS_TOKEN=<token>
   supabase secrets set META_GRAPH_VERSION=v27.0
   ```
6. **IDs de las cuentas**: en el Explorador de la API Graph (developers.facebook.com/tools/explorer), con el token, consulte `me/accounts?fields=id,name,instagram_business_account`. El `id` es el de la Página; `instagram_business_account.id` es el de Instagram.
7. En la plataforma: Configuración > Cuentas > Editar cada cuenta institucional, pegue el ID externo y active "Sincronizar por API".
8. Configuración > Integraciones > "Sincronizar ahora" para la primera prueba.

Qué se obtiene: seguidores diarios; ganados y perdidos (Instagram, cuentas con 100+ seguidores); por publicación: alcance, visualizaciones, me gusta, comentarios, compartidos, guardados, visitas al perfil, follows y tiempo de reproducción de reels; demografía de seguidores y de quienes interactuaron (edad, género, ciudad, país) cada lunes.
Qué NO entrega Meta: impresiones de publicaciones de Instagram creadas desde julio 2024, guardados en Facebook, clics por publicación de Instagram, edad y género combinados.

## TikTok API for Business

Requisitos: la cuenta de TikTok de UTE debe ser **Business Account**.

1. **Registro de desarrollador**: https://business-api.tiktok.com/portal > Become a developer (con la cuenta TikTok for Business de UTE).
2. **Crear app**: My Apps > Create app. En "Redirect URL" ponga `https://<PROJECT_REF>.supabase.co/functions/v1/tiktok-auth`.
3. **Permisos**: solicite el alcance de **TikTok Accounts** (datos orgánicos de la cuenta y de los videos). TikTok revisa la app; el plazo suele ser de días. Hasta que la aprueben, el conector no puede funcionar.
4. **Secretos** (en su terminal):
   ```
   supabase secrets set TIKTOK_APP_ID=<app id> TIKTOK_APP_SECRET=<secret>
   supabase secrets set TIKTOK_REDIRECT_URI=https://<PROJECT_REF>.supabase.co/functions/v1/tiktok-auth
   supabase secrets set TIKTOK_STATE=<otra cadena aleatoria>
   ```
5. **Autorizar la cuenta**: abra el "Authorization URL" que muestra el portal para su app, agregue `&state=<TIKTOK_STATE>` y acepte con la cuenta Business de UTE. La página de confirmación mostrará el `open_id`.
6. En la plataforma: Configuración > Cuentas > Editar la cuenta de TikTok, pegue el `open_id` como ID externo y active "Sincronizar por API".
7. El token de acceso dura 24 horas; la función lo renueva sola con el token de actualización (válido aproximadamente un año). Si deja de funcionar, repita el paso 5.

Qué se obtiene: seguidores diarios, visitas al perfil, por video: reproducciones, alcance, me gusta, comentarios, compartidos, favoritos, tiempo total y promedio, porcentaje de finalización, nuevos seguidores; audiencia por país y género.
Qué NO entrega TikTok por esta API: seguidores perdidos (el neto se calcula con la diferencia diaria), ciudad y edad de la audiencia, impresiones.

### Publicar en TikTok desde la plataforma

El conector solo **lee** métricas; ARTI planifica, no publica. La API de publicación de TikTok (Content Posting API) deja en privado todo lo que sube una app sin auditar, y sus normas ponen como ejemplo no permitido una herramienta para subir contenido a cuentas propias o del equipo (https://developers.tiktok.com/doc/content-sharing-guidelines, revisado el 23 dic 2026).

## Cuentas personales de creadores

Las APIs anteriores solo leen cuentas que UTE administra. Para medir las cuentas personales de los creadores hay dos caminos: (a) que cada creador comparta mensualmente sus reportes y se importen con la plantilla, o (b) que cada creador autorice la app (requiere un flujo de autorización por creador, no incluido en esta versión).

## Análisis de IA por publicación (opcional)

Botón **Analizar esta publicación** en la ficha de cada post. Corre solo en el servidor (Edge Function `post-analyzer`); la clave nunca llega al navegador.

```bash
supabase secrets set ANTHROPIC_API_KEY=<su clave de la Consola de Anthropic>
supabase secrets set AI_DAILY_LIMIT=50        # opcional: tope de análisis por día
supabase functions deploy post-analyzer
```

- Usa solo datos guardados: la última captura de métricas del post y la mediana de las últimas 200 publicaciones de la misma cuenta. Nunca inventa datos faltantes.
- Modelo por defecto `claude-opus-5-5` (cambiable con `AI_MODEL`), con respaldo automático si el modelo declina.
- Cada análisis queda guardado (insert-only) en `post_ai_analyses` con fecha y modelo; al abrir la ficha se muestra el último.
- Sin Supabase o sin clave, la ficha lo indica y no simula ningún resultado. No analiza publicaciones DEMO.
- Costo: cada análisis es una llamada corta; revise el consumo en la Consola de Anthropic.

## Hora de publicación

- API: Meta (`timestamp`, `created_time`) y TikTok (`create_time`) se convierten a hora local de Ecuador (UTC-5) y se guardan en `posts.published_time`.
- Importación: se toma de una columna "Hora" o de la fecha-hora completa (por ejemplo, "Hora de publicación" de Meta Business Suite).
- Instalaciones previas: el `schema.sql` incluye `alter table posts add column if not exists published_time text;`. Vuelva a ejecutarlo.

## Modelo de cuentas y creadores

- **Cuentas oficiales:** Facebook, Instagram y TikTok de la UTE, y el Instagram y Facebook de cada facultad o unidad. Solo estas cuentas suman seguidores.
- **Creadores:** son personas del equipo que producen publicaciones para esas cuentas. No tienen cuentas propias en la plataforma. El creador se asigna a cada publicación de tres formas: con la columna "creador" al importar, desde la ficha de la publicación o, en Supabase, mediante la función `classify_post`, que cualquier miembro puede usar y que registra el cambio en `post_classification_log`.
- **Lo que llega por API entra "sin asignar":** Meta y TikTok no saben quién hizo la pieza. Para asignarla, use el filtro de creador "Sin asignar" y vaya clasificando las publicaciones.
- **Etapa del embudo:** Reconocimiento, Consideración, Conversión o Fidelización. Se asigna igual que el creador. Al importar, se reconoce la columna "Etapa del embudo" (acepta TOFU/MOFU/BOFU).

## Historias

- **Instagram:** la API solo devuelve las historias activas, es decir, las de las últimas 24 horas. `cron.sql` agenda una captura cada 4 horas (`"only":"stories"`). Dentro del mismo día, la métrica de la historia se actualiza con el valor más completo. Una historia que se publica y expira entre dos capturas pierde hasta 4 horas de datos finales.
- **Facebook:** las historias se cargan por importación. El conector no las trae.
- **Comparación:** las historias se comparan con las historias de la misma cuenta, nunca con publicaciones del feed.
