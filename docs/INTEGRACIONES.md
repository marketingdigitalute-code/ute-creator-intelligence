# Conectores con Meta y TikTok

Los conectores son funciones de servidor (Supabase Edge Functions). Cada día guardan una nueva "foto" de seguidores y de métricas por publicación, sin borrar las anteriores. Así se construye el histórico que las plataformas no conservan (Instagram solo entrega la demografía de la semana o del mes, y TikTok los seguidores de los últimos 60 días).

> Seguridad: los tokens se guardan como **secretos de Supabase** o en la tabla `integration_credentials`, que ningún usuario puede leer. Nunca los pegue en un chat, en un correo, en `js/config.js` ni en el navegador.

> Estado (9 dic 2026): probado contra la API real de Meta v27.0 desde el Explorador con 9 páginas y 8 cuentas de Instagram de la UTE: seguidores diarios, ganados/perdidos y métricas por publicación de Instagram funcionan. Las publicaciones de Facebook requieren `pages_read_user_content`. El estado de TikTok está en su sección.

## Preparación común

1. Instale la CLI de Supabase en su computadora: https://supabase.com/docs/guides/cli
2. En una terminal, dentro de la carpeta del proyecto:
   ```
   supabase login
   supabase link --project-ref <PROJECT_REF>
   supabase secrets set CRON_SECRET=<una cadena larga y aleatoria>
   supabase functions deploy meta-sync
   supabase functions deploy tiktok-sync --no-verify-jwt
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

## TikTok: estadísticas automáticas

Trae cada día lo que se publicó en cada cuenta de TikTok, con sus métricas. Solo lee. Las publicaciones entran en ARTI sin creador y se asignan en **Etiquetar publicaciones**.

| | Vía rápida (Sandbox) | Vía completa (API for Business) |
|---|---|---|
| Aprobación de TikTok | No hace falta | Sí, con formulario y revisión |
| Cuentas | Hasta 10 | Sin ese límite |
| Vistas, me gusta, comentarios, compartidos | Sí | Sí |
| Seguidores | Total de cada día, desde que se conecta | También 60 días atrás, ganados y perdidos |
| Alcance, guardados, tiempo de visualización, audiencia | No | Sí |

Empiece por la rápida y pida la completa en paralelo. TikTok describe el Sandbox como un entorno de pruebas: puede cambiar sus reglas, así que no conviene quedarse solo con él.

> Estado (30 dic 2026): la vía rápida funciona con 7 cuentas reales (156 publicaciones en la primera carga, sin duplicados en la segunda) y corre cada día a las 06:15 de Ecuador. La vía completa no se ha probado con claves reales. Los pasos de la vía rápida salen de la documentación oficial (developers.tiktok.com/doc/add-a-sandbox, login-kit-web, tiktok-api-v2-video-list); los de la completa, sobre todo de guías de terceros.

### Vía rápida

**1. Crear la app**

1. Entre a https://developers.tiktok.com/apps, regístrese con el correo institucional y pulse **Connect an app**.
2. En la página de la app, cambie el interruptor junto al nombre a **Sandbox** y pulse **Create Sandbox**.
3. En **App details** complete nombre ("ARTI UTE", sin la palabra TikTok), ícono de 1024 x 1024, categoría y descripción. Plataforma: **Web**. Si pide enlaces de términos y privacidad, use los de la web de la universidad.
4. Agregue el producto **Login Kit** con esta Redirect URI, con la barra final: `https://<PROJECT_REF>.supabase.co/functions/v1/tiktok-auth/`
5. En **Scopes** deje: `user.info.basic`, `user.info.profile`, `user.info.stats` y `video.list`. Ninguno de publicación.
6. Pulse **Apply changes**.
7. En **Target users** agregue cada cuenta de TikTok entrando con su usuario. Puede tardar hasta una hora en aparecer.

**Cuentas sin contraseña, con la sesión abierta en un celular.** Donde TikTok pida iniciar sesión (Target users y paso 4), elija **Usar código QR**. En la app del celular, deje activa esa cuenta, abra el escáner de códigos QR de TikTok, escanee y confirme. Entre una cuenta y otra, cierre la sesión de TikTok solo en el navegador de la computadora, **nunca en el celular**: sin la contraseña podría perder el acceso.

**2. Guardar las claves** en Supabase > Edge Functions > Secrets (nunca en el chat ni en el código)

| Secreto | Valor |
|---|---|
| `TIKTOK_CLIENT_KEY` | Client key **del Sandbox** |
| `TIKTOK_CLIENT_SECRET` | Client secret **del Sandbox** |
| `TIKTOK_REDIRECT_URI` | La misma Redirect URI, idéntica y con la barra final |
| `TIKTOK_STATE` | Una cadena larga inventada, solo letras y números |

**3. Desplegar las funciones.** Con la CLI: `supabase functions deploy tiktok-sync --no-verify-jwt` y `supabase functions deploy tiktok-auth --no-verify-jwt`. Desde el panel: pegar `supabase/dashboard/tiktok-auth.ts` y `supabase/dashboard/tiktok-sync.ts` y desactivar "Verify JWT" en ambas. Cada función hace su propio control: `tiktok-auth` exige `TIKTOK_STATE` y `tiktok-sync` solo la ejecutan un administrador o el programador. La corrida diaria (06:15 de Ecuador) está en `supabase/cron.sql`.

**4. Autorizar cada cuenta (una vez por cuenta).** Abra este enlace con la sesión de esa cuenta de TikTok y acepte todos los permisos:
`https://<PROJECT_REF>.supabase.co/functions/v1/tiktok-auth/?conectar=<TIKTOK_STATE>`
La página dice "LISTO" con el nombre de la cuenta. ARTI la conecta sola, o la crea si no existía; en ese caso asígnele su facultad en Configuración > Cuentas. No comparta el enlace: contiene `TIKTOK_STATE`. El permiso se renueva solo durante un año.

**5. Probar.** Autorice primero una sola cuenta. En Configuración > Integraciones API > TikTok pulse **Sincronizar ahora**: el estado debe ser `ok`. Compare en TikTok Studio 3 publicaciones y los seguidores. Sincronice otra vez: el número de publicaciones no debe subir. Si cuadra, autorice las demás.

### Vía completa (pedirla en paralelo)

1. **Registro de desarrollador** en https://business-api.tiktok.com/portal con correo institucional y la web de la universidad (mismo dominio). Un Gmail puede ser motivo de rechazo.
2. **Formulario "Accounts API Access Application Form"**: obligatorio desde el 20 de marzo de 2026, antes de enviar la app.
3. **Crear la app** (My Apps > Create app):
   - Redirect URL: `https://<PROJECT_REF>.supabase.co/functions/v1/tiktok-auth/` (con la barra final).
   - Permiso: solo **TikTok Accounts**. Si el portal lo divide, marque únicamente los de lectura: datos de la cuenta (`user.info…`), `user.insights`, `video.list` y `video.insights`. No pida permisos de publicación, comentarios ni anuncios.
   - Suba un logo y no use la palabra "TikTok" en el nombre.
   - Uso, texto sugerido: *"Internal analytics dashboard for Universidad UTE. It reads organic performance of the TikTok accounts owned by the university (posts, views, engagement, followers, audience) to report results. Read-only: it does not publish content or message users. Access is limited to the university marketing team."*
4. Esperar la aprobación. La revisión de la app suele tardar 2 a 3 días hábiles; el plazo del formulario no está publicado.
5. Al aprobarse, guarde `TIKTOK_APP_ID` y `TIKTOK_APP_SECRET` en los mismos secretos. Copie "TikTok account holder authorization URL" (My Apps > App Detail), agregue `&state=<TIKTOK_STATE>` y ábralo con cada cuenta. La cuenta pasa sola a la vía completa sin duplicar publicaciones.

Qué agrega: alcance, favoritos, tiempo de visualización, finalización, seguidores ganados y perdidos por día, y audiencia por edad, género, país y ciudad (100 seguidores o más). Ninguna vía entrega impresiones ni quién hizo cada pieza.

### Publicar en TikTok desde la plataforma

El conector solo **lee** métricas; ARTI planifica, no publica. La API de publicación de TikTok (Content Posting API) deja en privado todo lo que sube una app sin auditar, y sus normas ponen como ejemplo no permitido una herramienta para subir contenido a cuentas propias o del equipo (https://developers.tiktok.com/doc/content-sharing-guidelines, revisado el 23 dic 2026).

## Publicación automática en Instagram y Facebook

Publica a su hora las piezas de Planificación que un administrador autorizó. TikTok todavía se programa a mano (ver "TikTok" al final de esta sección).

> Estado (23 dic 2026): probado con respuestas simuladas de Meta y las reglas en una base de prueba. **Aún no se ha publicado nada real.** Los pasos salen de la documentación de Meta: [Instagram](https://developers.facebook.com/docs/instagram-platform/content-publishing/), [Reels de Facebook](https://developers.facebook.com/docs/video-api/guides/reels-publishing), [fotos de Facebook](https://developers.facebook.com/docs/graph-api/reference/page/photos/).

Cómo protege las cuentas:
- Automatizan el **administrador** y los usuarios con permiso (Configuración > Usuarios), sin otra revisión. Un creador solo en sus cuentas asignadas, aunque manipule la app. Los usuarios nuevos empiezan sin permiso.
- Se autoriza una copia exacta. Si cambian el texto, el archivo, la cuenta, el formato o la hora, se detiene. Si el cambio lo hace un administrador, ARTI le pregunta en el momento si quiere actualizarla, con el antes y el ahora; si lo hace un creador, el administrador ve el aviso en Planificación.
- ARTI guarda la cola: hasta la hora de salida la pieza no existe en Meta Business Suite, así que nadie puede cambiarla allí. Lo programado directamente en Business Suite no se ve en ARTI.
- Si la red no confirma si algo salió, no se repite: queda en "Revisar en la red" para que una persona lo mire.
- Si el sistema estuvo caído y pasaron más de 30 minutos de la hora, no se publica tarde: se avisa.
- Cada pieza nace sin automatizar. **Detener todo** en Configuración frena lo que aún no empezó a salir.

Instalación (una vez):
1. **Base de datos**: ejecute `supabase/auto-publish.sql` y después `supabase/creators-publish.sql` en SQL Editor.
2. **Función**: cree la función `auto-publish` con `supabase/dashboard/auto-publish.ts` y desactive "Verify JWT" (hace su propio control). Con la CLI: `supabase functions deploy auto-publish --no-verify-jwt`.
3. **Token**: la app de ARTI es "UTE Creator Intelligence" (ID 1143645718577634) y no está en el portafolio de la UTE, por eso no aparece en "Usuarios del sistema". Genere el token en el Explorador de Graph con esa app y extiéndalo en el Depurador (dura unos 60 días). Permisos: `instagram_basic`, `instagram_content_publish`, `pages_show_list`, `pages_read_engagement`, `pages_manage_posts` y `business_management`. Guárdelo como secreto `META_PUBLISH_TOKEN`. El de métricas (`META_ACCESS_TOKEN`) no se toca. Para Instagram, Meta también menciona `ads_management` y `ads_read` cuando el acceso a la página viene del Business Manager; agréguelos solo si la prueba los pide, porque dan acceso a la pauta.
4. **Revisar conexión** en Configuración > Integraciones API: muestra permisos y cuentas sin publicar.
5. Automatizar una sola pieza de prueba y comprobarla en la red antes de usarlo con las demás.

(probable) Como la app solo maneja cuentas propias, basta el acceso estándar y no hace falta la revisión de Meta. Lo confirma la primera publicación.

En la pieza, "Lo que se publica" reúne red, cuenta, tipo, archivo, copy, día y hora, y dice qué falta según lo que pide Meta ([Instagram](https://developers.facebook.com/documentation/instagram-platform/instagram-graph-api/reference/ig-user/media), [Reels de Facebook](https://developers.facebook.com/documentation/video-api/guides/reels-publishing), revisado el 24 dic 2026). Título, pilar, idea, guion y objetivo son apoyo interno y nunca se envían. El interruptor **Automatizado**, al final de la pieza, muestra cuentas, copy, arte y hora; al aceptar guarda, aprueba, enciende y programa. Al apagarlo se cancela. Si todo estaba detenido y quedaban piezas en cola, el resumen avisa que también se reanudan. El reloj solo ofrece desde 5 minutos en adelante, en cualquier minuto y en hora de Ecuador.

### Música en reels de Instagram: sale sola

En un reel con cuenta de Instagram, "Elegir canción" busca en la música que Meta autoriza para otras apps y ARTI la manda al publicar (`audio_configuration`). No se puede elegir qué parte suena ni ver la mezcla antes. En Facebook el reel sale con el sonido del video.

- **Instalar:** pegue `supabase/dashboard/auto-publish.ts` en la función `auto-publish` y ejecute `supabase/reels-music.sql` (también si vuelve a ejecutar `auto-publish.sql`).
- Cambiar la canción de una pieza programada la detiene hasta actualizarla, igual que el copy o la hora.

### Música de Instagram o Facebook: aviso al celular

La API de Meta solo describe música para reels ([Audio API](https://developers.facebook.com/documentation/instagram-platform/content-publishing/audio-api)). Para historias y posts, encienda "Con música, avisarme al celular": a la hora, ARTI avisa a quien lo encendió y al creador de la pieza. Al tocar el aviso se abre la pieza lista: comparte el arte a la red, el copy ya está copiado y la persona pone la canción y publica. Una pieza sale sola o con aviso, nunca las dos.

- **Instalar:** ejecute `supabase/push-notify.sql` y despliegue la función `push-notify` (código en `supabase/dashboard/push-notify.ts`) sin verificación de JWT. No necesita secretos: crea su par de claves la primera vez y lo guarda en `push_keys`, que solo lee el servidor.
- **Cada persona, en su celular:** Android, abrir ARTI en Chrome y tocar "Avisos al celular". iPhone (iOS 16.4 o más), Safari › Compartir › Agregar a inicio, abrir desde el icono y activar ahí ([WebKit](https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/)).
- Si la pieza cambia de hora, el aviso se mueve con ella. Si el programador estuvo caído más de 30 minutos, el aviso no sale tarde y queda anotado en la pieza.

Qué admite: post, carrusel (2 a 10), reel e historia (1 imagen, o 1 video de hasta 60 s, sin texto) en ambas redes. Las imágenes se convierten a JPG. Los videos deben ser MP4 o MOV y, en el plan gratuito de Supabase, de hasta 50 MB. Los archivos se borran de ARTI 7 días después de publicarse, salvo que otra pieza los use; la publicación sigue en la red. No admite música de la biblioteca de Instagram, etiquetas de producto ni colaboradores.

### Elegir la red y repetir en las demás

- Al crear una pieza se toca Instagram, Facebook o TikTok y la lista muestra solo esas cuentas.
- Al guardarla o aprobarla en una sola red, ARTI pregunta si también sale en las otras. Propone la cuenta que ya se usó junto a esa o la única de su facultad; si no está claro, la elige la persona. Conviene asignar facultad a las cuentas de TikTok en Configuración.
- Al aprobar con Guardar, muestra el mismo resumen y dice qué le falta a cada red. Lo aprobado sin programar queda en Planificación > Publicación.

### TikTok

Hoy: ARTI entrega el video, el copy y la hora para TikTok Studio, y la persona marca "Ya la programé". Si la pieza cambia después, avisa que hay que actualizarla; TikTok no deja editar un video programado, hay que borrarlo y subirlo de nuevo.

Vías para automatizarlo (revisado el 24 dic 2026):
- **API for Business, Accounts API** ([publicar en una cuenta propia](https://business-api.tiktok.com/portal/docs/publish-a-public-video-post-to-an-owned-account/v1.3)): la adecuada para cuentas institucionales. Según guías de terceros exige registro como empresa con correo y web del mismo dominio, un formulario de acceso (desde marzo de 2026) y la revisión de la app. (probable: falta confirmar los requisitos en el portal, que no se pudo leer completo.)
- **Content Posting API, Direct Post**: descartada. Sus [normas](https://developers.tiktok.com/docs/en/content-sharing-guidelines) ponen como uso no aceptado una herramienta para subir contenido a las cuentas que administra el propio equipo, y sin auditoría todo sale privado.
- **Content Posting API, bandeja de entrada** ([video.upload](https://developers.tiktok.com/docs/en/content-posting-api-reference-upload-video)): deja el video en el teléfono de quien maneja la cuenta, que debe terminarlo a mano; hasta 5 pendientes por día. Ahorra poco frente a TikTok Studio.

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
