# App de mantenimiento

App web instalable (PWA) para el mantenimiento de las cuatro empresas del grupo: **INY** (inyectora de plásticos), **LIM** (productos de limpieza), **PIN** (pinturas) y **SAL** (salsas y aderezos). Las empresas se configuran desde la app.

- **Equipos** con código `EMPRESA DUEÑA-TIPO-NÚMERO` (ej.: `PIN-APL-001`), ficha, documentos, historial y etiqueta QR + chip NFC con el mismo enlace.
- **Reporte de falla en 3 toques** para el operario (escanea la etiqueta → qué le pasa → ¿está parada? → enviar), con foto o video.
- **Órdenes de trabajo**: asignación (a técnicos, encargados o al propio jefe de mantenimiento, que figura primero como «(vos)»), prioridad (el jefe la confirma), la orden se crea solo con el equipo y la falla, fichas a medida que se trabaja y ficha de cierre que suma horas y repuestos y firma el responsable del área (causa, «¿se podía prevenir?» y horómetro quedan opcionales), costos, pedidos de compra y **remito interno en PDF** al cerrar.
- **Movimientos**: préstamos entre empresas, reparación externa, reubicación y baja (los decide el jefe).
- **Intervenciones externas**: cada vez que un equipo sale a repararse afuera o trabaja un contratista, queda un informe PDF y un listado exportable.
- **Funciona sin señal**: lo cargado queda en el celular y se envía solo al volver la señal.
- **Avisos** push (máquina parada, orden asignada, compras y préstamos por aprobar, órdenes vencidas, resumen diario).
- **Apariencia** editable por el jefe (colores, logo, textos, etiquetas, pantallas de inicio…), con versiones y vuelta atrás.
- **Exportar** todo a Excel o CSV. **Registro de cambios** inmutable.

Tecnología: React + Vite + TypeScript · Supabase (Postgres, Auth, Storage, Edge Functions, Realtime) · GitHub Pages.

---

## Índice

1. [Perfiles y qué puede hacer cada uno](#1-perfiles)
2. [Crear el proyecto de Supabase](#2-crear-el-proyecto-de-supabase) (o usar el de W-Main)
3. [Claves: cuáles son públicas y cuáles no](#3-claves)
4. [Instalar la base (migraciones)](#4-instalar-la-base)
5. [Primera cuenta del jefe](#5-primera-cuenta-del-jefe)
6. [Conectar GitHub](#6-conectar-github)
7. [Publicar en GitHub Pages](#7-publicar-en-github-pages)
8. [Avisos push](#8-avisos-push)
9. [Imprimir etiquetas y grabar los chips NFC](#9-imprimir-etiquetas-y-grabar-los-chips-nfc)
10. [Datos de ejemplo](#10-datos-de-ejemplo)
11. [Pasar de W-Main a la app nueva](#11-pasar-de-w-main-a-la-app-nueva)
12. [Remito interno e intervenciones externas](#12-remito-interno-e-intervenciones-externas)
    - [Indicadores de mantenimiento](#12-bis-indicadores-de-mantenimiento)
    - [Gestión del mantenimiento: anticiparse a las fallas](#12-ter-gestión-del-mantenimiento-anticiparse-a-las-fallas)
13. [Registro de cambios](#13-registro-de-cambios)
14. [Exportar y respaldar](#14-exportar-y-respaldar)
15. [Desarrollo y pruebas](#15-desarrollo-y-pruebas)
16. [Estructura del repositorio](#16-estructura)

---

## 1. Perfiles

| Perfil | Qué hace |
|---|---|
| **Jefe de mantenimiento** | Todo: alta, baja y reubicación de equipos, alta y baja de usuarios, préstamos y reparaciones externas, **aprueba las compras**, confirma prioridades, reabre órdenes, apariencia, datos. |
| **Encargado** | Crea y asigna órdenes, carga fichas, cierra órdenes, descarta reportes, registra la llegada de compras. Marca equipos detenidos u operativos. |
| **Técnico** | Sus órdenes, historial y manuales de los equipos de sus empresas; fichas, lecturas de horómetro y pedidos de repuesto. |
| **Operario** | Escanea la etiqueta, reporta la falla (foto/video/texto) y marca si la máquina está parada. Ve sus reportes. |
| **Dirección** | Ve informes, pendientes, órdenes, intervenciones externas y el registro de cambios. No aprueba ni modifica nada. |

- Cada usuario accede a **una o varias empresas**; ve solo los equipos cuya empresa dueña o empresa donde está sea una de las suyas.
- Los **manuales y documentos** los ve solo mantenimiento.
- **Borrar intervenciones** (Historial de intervenciones): el jefe las borra directo, con el motivo; el encargado y los técnicos piden el borrado y el jefe lo autoriza o lo rechaza (le llega el aviso). Se borran con sus fotos y firma; si era la ficha de cierre, la orden vuelve a «en curso». Queda el registro de cada pedido con un resumen de lo borrado.
- **Tipo de mantenimiento** (correctiva, preventiva, predictiva, calibración o mejora): se elige a la vista al crear la orden y el jefe o el encargado lo confirman o lo corrigen en la ficha de cierre.
- **Orden mal cerrada**: el jefe la puede **reabrir** (con el motivo; la ficha de cierre pasa a ficha común, sin firma) o **eliminar** (escribiendo su número para confirmar). Al eliminarla se borran sus fichas, fotos, firma y costos, los repuestos que usó vuelven al stock y, si venía de un reporte, el reporte vuelve a la bandeja.
- **Toda orden** se cierra con la firma del responsable del área en el celular del técnico (no necesita cuenta). El nombre del cargo se cambia en Configuración → palabras de la app.
- Todos los permisos los controla la base (RLS). La app solo muestra lo que la base deja.

## 2. Crear el proyecto de Supabase

> Si ya usás W-Main, **no crees otro**: la app nueva se instala en el mismo proyecto y migra los datos (ver [punto 11](#11-pasar-de-w-main-a-la-app-nueva)).

1. Entrá a <https://supabase.com> → **Sign in** (podés ingresar con GitHub).
2. **New project** → elegí la organización → nombre (ej.: `mantenimiento`), una **contraseña de la base** (guardala en un gestor de contraseñas: no se pone en la app ni en GitHub) y la región **South America (São Paulo)**.
3. Esperá a que termine de crearse (1–2 minutos).
4. **Authentication → Sign In / Providers → Email**: dejá **Email** habilitado y **desactivá «Allow new users to sign up»** (los usuarios los crea el jefe desde la app). Desactivá también **«Confirm email»** si aparece (las cuentas se crean ya confirmadas).

## 3. Claves

En **Project Settings → API** (o **API Keys**) están:

| Dato | ¿Es secreto? | Dónde va |
|---|---|---|
| **Project URL** (`https://xxxx.supabase.co`) | No | GitHub (secreto `SUPABASE_URL`), `avisos-activar.sql` |
| **anon / publishable key** | **No**: es pública por diseño (los permisos los controla la base) | GitHub (secreto `SUPABASE_ANON_KEY`), `avisos-activar.sql` |
| **service_role / secret key** | **Sí. Nunca** en la app, en GitHub ni en un chat | No se usa en ningún lado: las funciones de avisos y de recuperar la contraseña la reciben solas de Supabase |
| **Contraseña de la base** | **Sí** | Solo para entrar al SQL Editor o a la CLI |
| **Clave privada VAPID** (avisos) | **Sí** | Solo en los secretos de la función «avisos» de Supabase |
| **Clave de Brevo** (mails para recuperar la contraseña) | **Sí** | Solo en los secretos de la función «recuperar-clave» de Supabase |
| **Clave pública VAPID** | No | GitHub (variable `VAPID_PUBLIC_KEY`) y secretos de la función |

El archivo `.env.example` tiene la lista de variables de la app. Para trabajar en tu computadora, copialo como `.env.local` y completalo (está en `.gitignore`: no se sube).

## 4. Instalar la base

Las migraciones están en `supabase/migrations/` (numeradas, se aplican en orden). Para no tener que correrlas de a una, `supabase/instalar.sql` las junta todas en un solo archivo.

**Forma recomendada (sin instalar nada):**

1. Supabase → **SQL Editor** → **New query**.
2. Abrí `supabase/instalar.sql` del repositorio (en GitHub: botón **Raw**, seleccionar todo, copiar), pegalo y tocá **Run**.
3. Tiene que terminar sin errores. Se puede volver a correr: no borra datos.

Esto crea las tablas, permisos, reglas, buckets de Storage (`adjuntos`, `documentos`, `marca`), el tiempo real, el tema de fábrica y las tareas programadas de los avisos.

**Con la CLI (opcional, para quien programa):** `npx supabase login`, `npx supabase link --project-ref <ref>` y `npx supabase db push`.

> Cada vez que se agregue una migración nueva, alcanza con correr **solo ese archivo nuevo** de `supabase/migrations/` en el SQL Editor (o `db push`). También se puede volver a correr `supabase/instalar.sql` entero: no borra datos. El archivo se regenera con `npm run sql`; la prueba automática avisa si quedó desactualizado.

## 5. Primera cuenta del jefe

1. SQL Editor → **New query** → pegá el contenido de `supabase/primera-cuenta.sql`.
2. Reemplazá `<usuario>`, `<Nombre y apellido>`, `<clave>` (mínimo 8 caracteres) y el teléfono (o dejalo vacío: `''`).
3. **Run**. Con ese usuario y clave ingresás a la app.
4. Ya en la app: **Mi cuenta → Cambiar la contraseña** (el SQL Editor guarda el historial de lo que corrés).
5. Los demás usuarios se crean desde **Usuarios** (perfil, empresas a las que accede, clave inicial). Ahí también se dan de baja y se reactivan; un usuario dado de baja se puede **eliminar** (si nunca cargó nada se borra del todo; si tiene historia, deja de figurar y libera su usuario, pero su nombre queda en las órdenes y fichas). Con **Editar mis datos** cambiás tu nombre, teléfono o el usuario con el que ingresás.

Se ingresa con **usuario** (no con email). Si migrás desde W-Main, tu administrador ya queda como jefe (ver punto 11).

**Olvidé mi contraseña.** En la pantalla de ingreso, la persona toca **Olvidé mi contraseña** y escribe su usuario o su mail.

- **Si tiene mail cargado** (cada uno lo pone en **Mi cuenta**, o el jefe en **Usuarios → Editar**), le llega un mail con un enlace para poner una contraseña nueva. El enlace vence en 1 hora y sirve una sola vez; se mandan como mucho 3 por hora a la misma persona. Los mails solo los ven la propia persona y el jefe.
- **Si no tiene mail**, al jefe le llega un aviso y en **Usuarios** aparece el recuadro **Pidieron contraseña nueva** (con la cantidad en el menú). Con **Poner contraseña** le asignás una nueva y se la pasás en persona; el pedido queda atendido. El aviso no le llega a quien lo pidió: si el que se olvidó es el único jefe, nadie lo recibe (por eso conviene que el jefe cargue su mail).

La pantalla responde igual aunque el usuario no exista, para no revelar quién tiene cuenta. Necesita las migraciones `20261214000100_olvide_clave.sql` y `20261215000100_mail_recuperacion.sql` (SQL Editor → pegar → Run) y, para el mail, la función `recuperar-clave` (ver abajo). Sin la función, se avisa al jefe como antes.

**Recuperar la contraseña por mail (Brevo, gratis, 300 mails por día)** — una sola vez:

1. Creá una cuenta en **brevo.com**. En **Senders, Domains & Dedicated IPs → Senders → Add a sender**, cargá el mail desde el que van a salir los correos (por ejemplo, un Gmail de la empresa) y confirmalo con el mail que te llega.
2. En **SMTP & API → API Keys → Generate a new API key**, creá una clave y copiala. Es secreta: no la pegues en GitHub, en Vercel ni en un chat.
3. Supabase → **Edge Functions → Deploy a new function → Via Editor**. Nombre: `recuperar-clave`. Pegá el contenido de `supabase/functions/recuperar-clave/index.ts` y **Deploy**. En los ajustes de la función, desactivá **Verify JWT (Enforce JWT verification)**: la llama la pantalla de ingreso, sin sesión. (Con la CLI: `npx supabase functions deploy recuperar-clave --no-verify-jwt`.)
4. **Edge Functions → Secrets**: `BREVO_API_KEY` = la clave del punto 2, `BREVO_REMITENTE` = el mail del punto 1, y `APP_URL` = `https://weizur-main.vercel.app` (si la dirección de la app cambia, cambiá este secreto).
5. Probalo: cargá tu mail en **Mi cuenta**, cerrá sesión, tocá **Olvidé mi contraseña** y escribí tu usuario. Si no llega, mirá **Edge Functions → recuperar-clave → Logs** (y la carpeta de correo no deseado).

Si el jefe no cargó su mail y se olvidó la contraseña, se resuelve desde Supabase → **SQL Editor** (reemplazá `<usuario>` y `<clave nueva>`, mínimo 8 caracteres), y después cambiala en **Mi cuenta**:

```sql
update auth.users set encrypted_password = extensions.crypt('<clave nueva>', extensions.gen_salt('bf', 10))
 where email = '<usuario>@cuentas.mantenimiento.app';
```

### 5 bis. Informe semanal a Dirección

**Menú → Informe semanal** (de lunes a domingo) se arma solo: cada falla con su descripción y qué se hizo, horas de máquina parada, trabajos y gastos. El jefe lo revisa, corrige los textos, suma un comentario y toca **Programar el envío** (día, hora y mails) o lo envía en el momento. Se envía una copia fija de lo que revisó: lo que se cargue después no la cambia, y **Volver a revisar** cancela el envío. Nada sale sin que el jefe lo programe; los viernes a las 15 la app se lo recuerda si falta. Dirección y los encargados ven solo los informes enviados de las empresas a las que acceden (el de todas las empresas, quien accede a todas). El día, la hora y los mails que propone la primera vez se eligen en **Configuración → Informes**.

Puesta en marcha, una sola vez:

1. SQL Editor → pegá `supabase/migrations/20261222000300_informe_semanal.sql` → **Run**. Con esto ya llega como aviso en la app.
2. Para el mail: hacé los pasos 1, 2 y 4 de **Recuperar la contraseña por mail** (cuenta de Brevo y los tres secretos), si no los hiciste.
3. Supabase → **Edge Functions → Deploy a new function → Via Editor**. Nombre: `informe-semanal`. Pegá `supabase/functions/informe-semanal/index.ts`, **Deploy**, y desactivá **Verify JWT**: la llama la propia base y solo envía lo que ya está programado. (Con la CLI: `npx supabase functions deploy informe-semanal --no-verify-jwt`.)

Si el mail falla, Dirección igual lo ve en la app, al jefe le llega un aviso con el motivo y en el informe aparece **Reintentar el mail**.

### 5 ter. Proyectos

**Menú → Proyectos** reúne lo que se averigua para cada desarrollo u obra (parque solar, encajadora, llenado de químicos…):

- **Averiguaciones**: mails (pegando el texto), cotizaciones, hojas de datos, llamadas, visitas, planos, fotos y enlaces, con sus archivos (hasta 50 MB cada uno) y su proveedor. Se buscan por cualquier palabra, también desde el buscador general (Ctrl+K).
- **Proveedores**: son los mismos de «Proveedores y contratistas», con en qué quedó cada uno en este proyecto. Se suman solos al cargar una averiguación.
- **Presupuesto**: renglones en pesos o dólares, con IVA e imprevistos, y alternativas para comparar. Se baja en Excel.
- **Presentación**: diapositivas que salen solas de lo anterior. Se muestran a pantalla completa o se guardan en PDF.

Los carga el jefe. **Compartir con Dirección** les manda un aviso; Dirección ve la presentación, los proveedores y el presupuesto, y de las averiguaciones solo las marcadas con la estrella. Necesita la migración `20261223000100_proyectos.sql`.

## 6. Conectar GitHub

El código vive en este repositorio. Para que las tareas automáticas funcionen:

1. GitHub → repositorio → **Settings → Secrets and variables → Actions**.
2. Pestaña **Secrets** → **New repository secret**: `SUPABASE_URL` (Project URL) y `SUPABASE_ANON_KEY` (clave pública). Los usan «Publicar la app» y «Mantener activa la base» (consulta la base cada 3 días para que el plan gratuito de Supabase no la pause).
3. Pestaña **Variables** → **New repository variable**: `VAPID_PUBLIC_KEY` = la clave pública de los avisos push (punto 8), cuando la tengas.

Tareas automáticas (`.github/workflows/`):

| Tarea | Cuándo | Qué hace |
|---|---|---|
| **Pruebas** | En cada cambio | Levanta un Supabase temporal y prueba los permisos de cada perfil, la función de avisos, los datos de ejemplo y que la app compile. No toca la base real. |
| **Mantener activa la base** | Cada 3 días | Una consulta liviana para que Supabase no pause el proyecto. |
| **Publicar la app** | En cada cambio de `main` | Arma la app y la publica en GitHub Pages. |

## 7. Publicar en GitHub Pages

La app se publica gratis en GitHub Pages, sin anuncios ni carteles, en la misma dirección que tenía W-Main:
**https://aguscoto.github.io/plan-mantenimiento/**

1. GitHub → repositorio → **Settings → Pages** → en **Source** elegí **GitHub Actions** (W-Main ya lo tenía así).
2. Cargá los secretos `SUPABASE_URL` y `SUPABASE_ANON_KEY` (punto 6).
3. Cada cambio que llega a `main` se publica solo con la tarea **Publicar la app** (pestaña **Actions**). También se puede correr a mano: **Actions → Publicar la app → Run workflow**.
4. Para instalarla en el celular: abrí la dirección en Chrome (Android) o Safari (iPhone) → menú → **Agregar a la pantalla de inicio**. Si tenías W-Main instalado, se actualiza solo a la app nueva.

La dirección queda impresa en las etiquetas QR y grabada en los chips NFC. Las etiquetas viejas de W-Main (`…/plan-mantenimiento/#código`) abren el equipo en la app nueva por su código viejo.

### 7 bis. Dirección con nombre comercial: weizur-main.vercel.app (gratis)

Para que la dirección no lleve el usuario de GitHub, la app se publica también en **Vercel** (plan gratuito *Hobby*). El repositorio ya trae `vercel.json`.

1. Entrá a **vercel.com** → **Sign Up** → **Continue with GitHub** (con la cuenta dueña del repositorio).
2. **Add New… → Project** → importá `plan-mantenimiento` (si no aparece: **Adjust GitHub App Permissions** y dale acceso a ese repositorio).
3. En **Project Name** poné el nombre que quieras en la dirección (este proyecto usa `weizur-main`; si está tomado, Vercel avisa y hay que probar otro). La dirección será **https://weizur-main.vercel.app**. Se puede cambiar después en Settings → Domains.
4. **Framework Preset**: Vite (lo detecta solo). No cambies los comandos.
5. **Environment Variables**: cargá estas tres (son públicas por diseño; **nunca** la clave `service_role` ni la contraseña de la base):
   - `VITE_SUPABASE_URL` = la URL del proyecto de Supabase (Settings → API → Project URL)
   - `VITE_SUPABASE_ANON_KEY` = la clave **anon / publishable**
   - `VITE_VAPID_PUBLIC_KEY` = la clave pública de las notificaciones (la misma variable `VAPID_PUBLIC_KEY` de GitHub)
6. **Deploy**. Desde ahí, cada cambio que llega a `main` se publica solo en Vercel.
7. Probá la dirección nueva: ingresá, abrí un equipo, escaneá una etiqueta.

**Mudar a todos a la dirección nueva** (cuando Vercel ya ande):

1. Pediles que abran la app vieja **con señal** para que se envíe lo que tengan cargado sin señal (cada dirección guarda lo suyo en el celular).
2. GitHub → **Settings → Secrets and variables → Actions → Variables → New variable**: `NUEVA_DIRECCION` = `https://weizur-main.vercel.app` (la que te dio Vercel). Si después cambiás la dirección en Vercel, actualizá esta variable y corré de nuevo **Publicar la app**: si no, la dirección vieja manda a una página que no existe.
3. **Actions → Publicar la app → Run workflow**. Desde ahí, `aguscoto.github.io/plan-mantenimiento/…` redirige sola a la dirección nueva, conservando el resto: **las etiquetas QR y los chips NFC ya impresos siguen andando**, y las etiquetas nuevas salen con la dirección nueva.
4. Cada uno instala la app desde la dirección nueva (**Agregar a la pantalla de inicio**), borra el ícono viejo y vuelve a activar los avisos (**Mi cuenta → Activar avisos en este celular**).

Para volver atrás, se borra la variable `NUEVA_DIRECCION` y se corre de nuevo **Publicar la app**. Si más adelante se compra un dominio (por ejemplo `w-main.com.ar`), se suma en Vercel → Settings → Domains.

## 8. Avisos push

Los avisos siempre se ven en la **campanita** de la app. Para que además lleguen como notificación al celular (con la app cerrada) hay que hacer esto una vez:

1. **Claves VAPID** — en una computadora con Node instalado: `npx web-push generate-vapid-keys`. Da una **clave pública** y una **privada**.
2. **Publicar la función** — Supabase → **Edge Functions** → **Deploy a new function → Via Editor**. Nombre: `avisos`. Pegá el contenido de `supabase/functions/avisos/index.ts` y **Deploy**. En los ajustes de la función, desactivá **Verify JWT (Enforce JWT verification)**: la llama la propia base; solo envía lo que esté pendiente.
   (Con la CLI: `npx supabase functions deploy avisos --no-verify-jwt`.)
3. **Secretos de la función** — **Edge Functions → Secrets** (o **Manage secrets**): `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` y `VAPID_SUBJECT` = la dirección de la app (`https://weizur-main.vercel.app`).
4. **Conectar la base con la función** — SQL Editor: pegá `supabase/avisos-activar.sql`, reemplazá la URL del proyecto y la clave pública, y **Run**. Al final muestra lo configurado y las dos tareas programadas (avisos diarios a las 8 y reintentos cada 5 minutos).
5. **Vercel** — **Settings → Environment Variables**: `VITE_VAPID_PUBLIC_KEY` = la clave pública del punto 1, y volvé a publicar (**Deployments → ⋯ → Redeploy**). (En GitHub Pages es la variable `VAPID_PUBLIC_KEY`.) Sin esta clave, **Mi cuenta** dice «Las notificaciones push todavía no están configuradas».
6. **En cada celular** — **Mi cuenta** (o la campanita) → **Activar avisos en este celular**.

**Con la app abierta**, cada aviso nuevo aparece además como tarjeta emergente arriba de la pantalla: tocándola vas a lo que avisa; las de máquina parada quedan hasta cerrarlas. Al abrir la app, si hay avisos sin leer, se muestra un resumen. Si el celular tiene permiso de notificaciones pero no recibe las push del servidor, la app abierta en segundo plano igual muestra la notificación del sistema.

**Borrar avisos**: en la campanita, la **×** de cada aviso lo borra; también están **Borrar los leídos** y **Borrar todos**. Cada uno borra solo los suyos (migración `20261215000200_borrar_avisos.sql`).

**iPhone**: los avisos llegan solo con la app instalada en la pantalla de inicio (Safari → Compartir → **Agregar a inicio**) y con iOS 16.4 o más nuevo. La app muestra esta guía cuando hace falta.

Qué avisa y a quién (siempre solo a quien tiene acceso a la empresa del equipo):

| Aviso | Para |
|---|---|
| Máquina parada | Jefe, encargados y técnicos |
| Reporte de falla nuevo (sin parada), por ejemplo de un operario | Jefe y encargados |
| Orden asignada | El técnico asignado |
| Compra por aprobar | Jefe |
| Compra aprobada/rechazada | Quien la pidió |
| Orden vencida (todos los días) | El asignado y los encargados |
| Resumen del día (8 h) | Jefe y dirección |

**WhatsApp**: la estructura está lista (cada aviso tiene sus «canales» y los usuarios su teléfono), pero no está activado: requiere una cuenta de WhatsApp Business Cloud y una plantilla aprobada por Meta. Se suma en una etapa siguiente.

## 9. Imprimir etiquetas y grabar los chips NFC

Cada equipo tiene un enlace `https://<dirección de la app>/e/<CÓDIGO>`. El QR y el chip NFC llevan **el mismo enlace**. Al abrirlo:

- el **operario** va directo al reporte de falla de ese equipo;
- el **técnico**, al historial y las órdenes;
- el **jefe**, a la ficha completa;
- **sin sesión**, pide ingresar y después vuelve al equipo.

### Relevar y dar de alta
**Equipos → Relevamiento**, en la máquina, con el celular: foto de la chapa, tipo, empresa dueña, datos y ubicación. Al guardar, la base genera el código y aparece la etiqueta lista para imprimir o grabar.

### Imprimir
1. **Menú → Configuración → Etiqueta**: tamaño (**50×30, 70×40 o 100×50 mm**), campos visibles, logo, y si se imprime en **hoja A4** o **impresora de rollo**.
2. **Equipos → Etiquetas**: filtrá (empresa, tipo, estado), **Elegir los filtrados** (o tildá uno por uno) → **PDF**.
3. Al imprimir el PDF: escala **100 % / Tamaño real** (no «Ajustar a la página»).
   - **A4**: hojas de etiquetas autoadhesivas o papel adhesivo y cortar por las líneas.
   - **Rollo** (Zebra, Brother, etc.): configurá en la impresora el mismo tamaño de etiqueta; el PDF trae una etiqueta por página.
4. Para planta, usá etiquetas de **poliéster o vinilo** (resisten aceite y limpieza) o laminalas.
5. Probá un QR con la cámara del celular antes de pegar todas.

### Grabar el chip NFC
- Hace falta un **celular Android con Chrome** (el iPhone **lee** los chips, pero la web no puede grabarlos).
- Chips **NTAG213 o NTAG215**, del tipo **«anti-metal»** si van sobre chapa.
1. Abrí la app en Chrome en el celular, ingresá como jefe y entrá a la ficha del equipo (o a la pantalla que aparece después del alta).
2. Tocá **Grabar el chip NFC** y acercá el chip a la parte de atrás del celular hasta que diga «Chip NFC grabado».
3. Probá: con la pantalla desbloqueada, acercá el celular al chip → tiene que abrir el equipo.
4. Opcional: para que nadie lo regrabe, se puede bloquear con una app como *NFC Tools* (**es irreversible**: si cambia la dirección de la app, habría que cambiar el chip).

## 10. Datos de ejemplo

Para probar la app con las cuatro empresas: 20 equipos, 6 usuarios de prueba (empiezan con `ej.`), órdenes en distintos estados, una máquina parada, un préstamo en curso, una reparación externa, una orden vencida y compras por aprobar.

- **Cargar** — SQL Editor:
  ```sql
  select public.cargar_datos_ejemplo('una-clave-de-al-menos-8');
  ```
  Usuarios: `ej.encargado`, `ej.tecnico1` (INY y LIM), `ej.tecnico2` (PIN y SAL), `ej.operario1` (INY), `ej.operario2` (SAL), `ej.direccion` (todas), todos con esa clave.
- **Borrar** (antes de empezar a usarla en serio):
  ```sql
  select public.borrar_datos_ejemplo();
  ```
  Si mientras probabas cargaste cosas sobre los datos de ejemplo (por ejemplo, una orden en un equipo de ejemplo), **no borra nada** y te dice qué hay. Si eso también era de prueba:
  ```sql
  select public.borrar_datos_ejemplo(p_tambien_lo_cargado_encima => true);
  ```
  El registro de cambios conserva que se cargaron y se borraron. Las fotos subidas durante las pruebas quedan en **Storage → adjuntos** (se pueden borrar desde ahí).

Estas dos funciones solo se pueden usar desde el SQL Editor: desde la app no.

## 11. Pasar de W-Main a la app nueva

W-Main sigue funcionando hasta que decidas el cambio. La app nueva se instala **en el mismo proyecto de Supabase**, sin tocar las tablas de W-Main, y **copia** sus datos.

1. **Respaldo**: Supabase → **Database → Backups** (o exportá desde W-Main).
2. **Instalar la base** (punto 4) en el proyecto de W-Main.
3. **Migrar los datos** — SQL Editor:
   ```sql
   select public.migrar_w_main();
   ```
   Muestra qué se pasó: equipos (con código nuevo; los códigos viejos se guardan y siguen funcionando), manuales, órdenes, trabajos anteriores (como órdenes cerradas con sus fichas), reportes con fotos y usuarios. Los usuarios desde ahora ingresan con **usuario** (lo que estaba antes de la @ del email) y **la misma contraseña**. El plan de preventivos se arma en la app nueva (Menú → Preventivos).
4. Revisá en **Usuarios** a qué empresas accede cada uno (quedan con todas) y el perfil de cada uno.
5. **Publicar** (punto 7) y **avisos** (punto 8). La app nueva reemplaza a W-Main en su misma dirección de GitHub Pages: las etiquetas viejas siguen funcionando y abren el equipo en la app nueva. W-Main de escritorio deja de usarse.

## 11 bis. Empresas, proveedores y contratistas

- **Siglas de las empresas** (Configuración → Estados y empresas): se pueden cambiar mientras la empresa **no tenga equipos activos**. Los equipos dados de baja conservan su código viejo; los nuevos toman la sigla nueva y empiezan en 001.
- **Proveedores y contratistas** (menú): talleres, contratistas y proveedores de repuestos. Además, en cualquier lista de contratista, taller o proveedor (orden de trabajo, ficha, compra, reparación externa, ficha del equipo) está la opción **«+ Cargar uno nuevo…»** para escribir el nombre, el rubro y el teléfono en el momento. Los cargan el jefe y el encargado; el jefe los edita o desactiva.

## 11 ter. Preventivos, menú y consultas (como W-Main)

- **Buscar** (arriba, o **Ctrl+K** en la computadora): encuentra equipos (por código, nombre, marca o serie), órdenes, repuestos, proveedores y cualquier pantalla, aunque la llames de otra forma («MTBF», «auditoría»).
- **+ Nuevo** (arriba): orden de trabajo, reporte de falla, tarea preventiva, pedido de compra o equipo, según el perfil. **Tu nombre** (arriba a la derecha): Mi cuenta, ayuda y Cerrar sesión.
- **Menú** por secciones que se pliegan: Día a día, Equipos, Stock y compras, Historial, Informes y Ajustes. Cada dispositivo recuerda las que dejaste abiertas, y una sección plegada muestra cuántos pendientes tiene adentro. En el celular, abajo: **Inicio**, **Órdenes**, el botón grande **Escanear** (lee el QR también en iPhone, o el chip NFC en Android), **Fallas** (los reportes; para el operario es **Falla** y abre el formulario para avisar) y **Menú**.
- **Más acciones** (en la ficha del equipo y en la orden): lo que se usa menos, con lo delicado (Anular, Eliminar, Dar de baja) al final y en rojo.
- **Preventivos** (Menú → Preventivos, y en la ficha de cada equipo): tareas cada N días, semanas, meses, años u horas de uso. Tarjetas **Vencidas / Próximas / Al día / Sin datos** (también en Inicio) y la lista con lo más urgente primero. El jefe arma el plan; el jefe y el encargado tocan **Generar orden** (o «Ya se hizo»). Al terminar la orden, la tarea queda al día. Los vencidos llegan en los avisos diarios.
- **Historial e Informes**: Buscar fallas anteriores, Historial de intervenciones (con Excel), Intervenciones externas, Informe semanal y Resumen para Dirección (se imprimen o guardan en PDF), Historial de modificaciones y Exportar datos. **Manuales** reúne los documentos de todos los equipos. **¿Dónde está cada cosa?** explica dónde se hace cada cosa.
- La app se llama **W-Main · Plan de mantenimiento** y el perfil del jefe figura como **Gerente de mantenimiento** (se cambia en Configuración → Vocabulario).

## 12. Remito interno e intervenciones externas

- **Remito interno de la orden**: al cerrar una orden se descarga solo un PDF «Remito interno RI-<número de la orden>» con el equipo, la empresa a la que se carga, los trabajos (quién, cuándo, horas), la causa, los repuestos y costos, las fotos, la firma del supervisor (equipos críticos) y lugar para las firmas de mantenimiento y producción. Se puede volver a bajar desde la orden (**Remito interno (PDF)**). Es un documento interno: no reemplaza al remito ni a la factura fiscal (ARCA).
- **Informe de baja de un equipo**: al dar de baja un equipo (**Más acciones → Dar de baja** en su ficha) se pide la fecha, el destino, el **motivo detallado**, quién lo retira y el valor de venta o recupero. Se descarga solo un PDF con esos datos y el historial completo del equipo (órdenes, fallas, horas de parada, costo de mantenimiento y movimientos). La ficha del equipo muestra la baja con su motivo y el informe se vuelve a bajar desde ahí o desde **Movimientos → Historial → Bajas**.
- **Intervenciones externas** (menú): todos los casos en que un equipo **salió de planta para repararlo** (Reparación externa) o en que **un contratista trabajó en él** (ficha cargada por el jefe a nombre del contratista). Cada caso tiene su **Informe PDF** (taller o contratista, fechas, días fuera, costo, remito, garantía, fotos y firmas) y el listado se filtra por empresa, tipo y fechas y se exporta a Excel.

## 12 bis. Indicadores de mantenimiento

**Menú → Indicadores** (jefe, encargado y dirección) muestra los 8 indicadores clásicos de la gestión del mantenimiento, para el período y la empresa que se elijan, con su referencia y cómo se calcula cada uno:

| # | Indicador | Cálculo | Referencia |
|---|---|---|---|
| 1 | **MTBF** (tiempo medio entre fallas) | (horas de operación − horas de parada) ÷ fallas, por equipo | Cuanto más alto, mejor |
| 2 | **MTTR** (tiempo medio de reparación) | horas de parada ÷ fallas | Cuanto más bajo, mejor |
| 3 | **Disponibilidad** | MTBF ÷ (MTBF + MTTR) | Más de 90 % |
| 4 | **Confiabilidad** | e^(−t ÷ MTBF), con t = 168 h (configurable) | Siempre ligada a un período |
| 5 | **Backlog** | horas de trabajo pendientes ÷ horas por día del equipo de mantenimiento | Mirar la curva de 6 meses |
| 6 | **CMF** (costo sobre facturación) | costo de mantenimiento ÷ facturación | ~4 % promedio de la industria |
| 7 | **CPMV** (costo sobre valor de reposición) | costo de los últimos 12 meses ÷ valor de reposición, por equipo | Hasta 6 % por año |
| 8 | **Distribución por tipo** | % de órdenes correctivas, preventivas y de mejora | Correctivo hasta 20 % |

**Evolución mes a mes**: gráficos de los últimos 12 meses (disponibilidad, fallas, horas de parada, MTTR, cumplimiento del preventivo y costo), que comparan el último mes completo con el anterior. Los tres principales también están en el **Resumen para Dirección**.

**Se calculan solos** con lo que ya se carga en la app: una *falla* es una orden correctiva con máquina parada; las horas de parada son las de las fichas (si no se cargaron, se estiman con las fechas del reporte y de la orden); los costos son la mano de obra (horas × valor hora), los repuestos y servicios de las órdenes y las reparaciones externas.

**A mano** solo va lo que la app no puede saber, y la pantalla avisa qué falta:
- **Horas de operación por semana** de cada equipo (en *Editar ficha*; si no, el valor general, 40 h).
- **Valor de reposición** de cada equipo (en *Editar ficha*), para el CPMV.
- **Horas estimadas** de cada orden (al crearla o en *Editar / asignar*), para el backlog; si no, se usa el promedio real de las órdenes del mismo tipo.
- **Facturación mensual** de cada empresa (en la misma pantalla; la carga el jefe y la ve también dirección), para el CMF.
- **Parámetros** (jefe): horas de operación generales, horas por día de cada técnico, período de la confiabilidad, valor hora del técnico.

La ficha de cada equipo muestra su disponibilidad, fallas, MTBF, MTTR y CPMV de los últimos 12 meses. Para usarlo hay que correr la migración `20261127000100_indicadores.sql` (o `instalar.sql` entero).

## 12 ter. Gestión del mantenimiento: anticiparse a las fallas

Para correrlo hay que aplicar la migración `20261130000100_gestion.sql` (o `instalar.sql` entero). Mientras no se corra, la app sigue andando como antes y las pantallas nuevas no aparecen en el menú.

| Qué | Dónde | Quién |
|---|---|---|
| **Checklists con mediciones**: cada tarea preventiva tiene pasos para tildar (bien / con problema) o medir con su rango aceptable. Se completan en la ficha de cierre. Lo que sale de rango **crea sola una orden correctiva** y avisa. | Preventivos → tarea → *Checklist*; la orden muestra los resultados | El jefe arma; el técnico completa |
| **Órdenes preventivas automáticas**: cada mañana, cuando una tarea pasa a «próxima», se genera su orden (con checklist, horas estimadas, técnico y kit). También con **Generar ahora**. Se apaga y se prende en Preventivos. | Preventivos | Solo la tarea diaria, el jefe o el encargado |
| **Programación semanal**: grilla por técnico y día con horas asignadas contra disponibles (en rojo si se pasa). **Programar automáticamente** reparte lo urgente primero y junta en el mismo día las órdenes del mismo equipo. Las órdenes que el jefe se asignó a sí mismo se le programan a él (el reparto automático no le suma otras). | Menú → Programación semanal | Jefe y encargado programan; el técnico ve *Mi semana* |
| **Stock de repuestos**: mínimo, punto de pedido, reservado para los kits de las órdenes abiertas, ingresos, conteos y movimientos. En la orden, **Usar del stock** descuenta y suma el costo a la orden (y **Devolver** lo resta). Al llegar al punto de pedido avisa; **Pedir** genera el pedido de compra y al recibirlo entra solo al stock. | Menú → Stock de repuestos | Jefe y encargado cargan; técnico usa en sus órdenes; dirección ve |
| **Aprender de las fallas**: aviso de **falla repetida** (3 correctivas en 90 días, configurable), **Pareto** de equipos y causas, **análisis de causa raíz con los 5 porqués**, y en la ficha de cierre de cada correctiva **«¿se podía prevenir?»**: si sí, el jefe recibe la sugerencia de sumar una tarea preventiva. | Menú → Análisis de fallas | Jefe y encargado; dirección ve |
| **Checklist de inicio de turno** del operario, por tipo de equipo (limpieza, ruidos, pérdidas, niveles) y **lectura del horómetro**. Lo que tiene problema le llega a mantenimiento como reporte de falla. Funciona sin señal. | Al escanear la etiqueta: «¿Empezás el turno?» | Todos; el jefe lo arma en *Plantillas por tipo* |
| **Plantillas por tipo de equipo**: el plan de un tipo (por ejemplo, compresores) se arma una vez y se aplica a todos; los equipos nuevos lo reciben solos; *Actualizar las tareas* pasa los cambios. | Preventivos → Plantillas por tipo | Jefe |
| **Vencimientos legales y de seguridad**: matafuegos, puesta a tierra (Res. SRT 900/15), recipientes a presión, ascensores, habilitaciones, garantías, seguros. Aviso previo y semanal, certificado cargado y renovación con el próximo vencimiento calculado. | Menú → Vencimientos legales (y en la ficha del equipo) | Jefe carga; encargado y dirección ven |
| **Bloqueo de energías** de cada equipo: qué se corta, dónde y cómo se verifica, y el EPP. Se muestra en cada orden y el técnico **confirma el bloqueo** al cargar la ficha. | Ficha del equipo → Bloqueo de energías | Jefe carga; el técnico confirma |
| **Cumplimiento del preventivo** (9.º indicador): % de órdenes preventivas terminadas hasta su vencimiento. Meta: 90 %. | Menú → Indicadores | Jefe, encargado y dirección |

El inicio suma la tarjeta **Para anticiparse** (programadas para hoy, fuera de rango, fallas repetidas, sugerencias, repuestos para pedir y vencimientos). Las mediciones, el stock y los vencimientos también salen en **Exportar datos**.

## 13. Registro de cambios

Muestra por defecto los cambios de las **órdenes de trabajo** (altas, modificaciones, cambios de estado y cierres). Con el filtro se ven equipos y movimientos, compras, usuarios o configuración. Los **ingresos a la app** quedan guardados aparte (filtro «Ingresos a la app») y no se mezclan con el resto.

## 14. Exportar y respaldar

- **Exportar datos** (jefe y dirección): Excel (.xlsx, una hoja por tabla) o CSV (un archivo por tabla en un .zip). Equipos, órdenes, fichas, costos, compras, movimientos, reportes, usuarios y registro de cambios, con nombres y códigos en vez de identificadores. No incluye fotos ni documentos (quedan en Storage).
- **Supabase** hace copias diarias en los planes pagos (**Database → Backups**). En el plan gratuito, exportá a Excel periódicamente.

## 15. Desarrollo y pruebas

Requisitos: Node 22, Docker (para el Supabase local) y `psql`.

```bash
npm ci
cp .env.example .env.local      # completar con los datos del Supabase local o de prueba
npm run dev                     # http://localhost:5173
npm run build                   # control de tipos y compilación
npm run sql                     # regenera supabase/instalar.sql después de tocar una migración
```

Supabase local: `npx supabase@2.58.5 init`, copiar `supabase/migrations/*` a la carpeta creada, `npx supabase start` y tomar URL, claves y `DB_URL` de `npx supabase status -o env`.

| Prueba | Comando (con `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `DB_URL` definidos) |
|---|---|
| Permisos de cada perfil (364 casos) | `npm run test:permisos` (base recién reseteada) |
| Función de avisos | `SERVICE_ROLE_KEY=… npm run test:avisos` (después de la de permisos) |
| Función de recuperar la contraseña por mail | `SERVICE_ROLE_KEY=… npm run test:recuperar` (después de la de permisos) |
| Datos de ejemplo | `npm run test:ejemplo` (base recién reseteada) |
| Recorrido completo en el navegador | `APP_URL=http://localhost:5173/ npm run test:e2e [carpeta-capturas]` (base recién reseteada y `npm run dev` andando) |

La de permisos, las de las funciones y la de ejemplo corren solas en GitHub (tarea **Pruebas**).

## 16. Estructura

```
src/
  sistema/        tokens de diseño, tema activo en tiempo real, íconos, logos, vocabulario editable
  datos/          conexión con Supabase, sesión, datos en memoria, cola sin señal, avisos push
  comun/          componentes comunes, fotos y videos, QR/NFC, etiquetas PDF, exportar, campanita
  pantallas/      inicio, equipos, órdenes, reportes, operario, movimientos, compras, apariencia, usuarios…
public/           service worker (sin señal y notificaciones), íconos, manifiesto
supabase/
  migrations/     la base, versionada (tablas, permisos, reglas, avisos, datos de ejemplo, migración de W-Main)
  instalar.sql    todas las migraciones juntas para el SQL Editor (se genera con npm run sql)
  primera-cuenta.sql · avisos-activar.sql
  functions/avisos/   envío de notificaciones push (Edge Function)
  functions/recuperar-clave/   mail para recuperar la contraseña (Edge Function, con Brevo)
  tests/          pruebas de permisos, avisos y datos de ejemplo
  w-main-anterior/    esquema de W-Main (referencia para la migración)
tests/            recorrido completo en el navegador (Playwright)
etiquetas-viejas/ página que lleva las etiquetas de W-Main a la app nueva
referencia/       especificación original
```

### Qué sigue

- **Etapa 2** y **etapa 3**: cada una con su propio plan (preventivos, informes, pantalla de oficina, WhatsApp, etc.).
