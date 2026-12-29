# Instalación con Supabase (datos centralizados para todo el equipo)

Sin Supabase la plataforma funciona en "modo local": los datos quedan solo en el navegador de quien los carga. Para que toda la Dirección de Marketing vea los mismos datos, siga estos pasos.

## 1. Crear el proyecto

1. Entre a https://supabase.com y cree un proyecto (región más cercana: São Paulo o us-east).
2. Guarde la contraseña de la base de datos en un gestor de contraseñas. No la comparta por chat ni la ponga en el código.

## 2. Crear las tablas y la seguridad

1. Supabase > SQL Editor > New query.
2. Pegue el contenido de `supabase/schema.sql` y ejecútelo.
3. Verifique en Table Editor que existen `posts`, `post_metrics`, `account_snapshots`, etc., todas con RLS activado.

## 3. Usuarios y roles

1. Authentication > Users > Add user (correo institucional y contraseña). Cada usuario nuevo queda como **analista** (consulta e importa).
2. Para nombrar administradores (editan estructura, revierten importaciones, sincronizan APIs), ejecute en SQL Editor:
   ```sql
   update profiles set role = 'admin'
   where id = (select id from auth.users where email = 'correo@ute.edu.ec');
   ```
3. Authentication > Providers: desactive el registro abierto ("Allow new users to sign up") para que solo los administradores creen cuentas.

**Cambiar la clave de un creador o analista:** Configuración > Usuarios > **Cambiar clave**. La persona crea la suya al entrar. Requiere desplegar la función `user-admin` (`supabase/functions/user-admin/index.ts`) sin "Verify JWT". Se hizo así porque el filtro de correo de Microsoft de la UTE abre los enlaces de "Olvidé mi clave" antes que la persona y los deja vencidos.

## 4. Conectar la aplicación

1. En Supabase pulse **Connect** (arriba) o vaya a **Settings > API Keys**.
2. Copie la **Project URL** y la **publishable key** (o la `anon` key antigua; cualquiera de las dos sirve).
3. Péguelas en `js/config.js` (`supabaseUrl`, `supabaseAnonKey`). Esta clave es pública por diseño: la protección la dan las políticas RLS del paso 2.
4. **Nunca** coloque la `secret key` ni la `service_role key` en el frontend.
5. Abra la app: si aparece la pantalla de inicio de sesión, la conexión funciona.

Si ya tenía el esquema creado antes de diciembre de 2026, ejecute solo el bloque final "v2" de `supabase/schema.sql` (agrega alcance pagado, seguidores vs no seguidores y clics de contacto).

## 5. Publicar la aplicación

Es un sitio estático. Opciones: Netlify, Vercel, Cloudflare Pages, GitHub Pages o el servidor web de la universidad. Suba la carpeta completa (index.html, css, js). Use HTTPS.

## 6. Cargar el histórico

1. Ingrese como administrador. Si cargó datos DEMO, elimínelos en Configuración > Datos.
2. Cree las unidades (Configuración > Unidades) y los creadores, o impórtelos con las plantillas.
3. Importe los reportes de meses anteriores: primero **Seguidores históricos** (una fila por cuenta y fin de mes), luego **Métricas por publicación** con la fecha de corte de cada reporte.

## 7. Conectores automáticos

Siga `docs/INTEGRACIONES.md`.
