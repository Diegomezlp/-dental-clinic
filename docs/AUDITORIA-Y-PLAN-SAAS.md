# DentalSys: auditoría técnica y plan de evolución a SaaS

Fecha del informe: 10 de diciembre de 2026.
Estado: **pendiente de aprobación**. Este documento no cambia nada del sistema.

**Alcance de la revisión.** Solo se leyó código y se corrieron comandos de lectura. No se modificaron archivos del sistema, no se ejecutaron migraciones y no se tocaron variables de entorno. Tampoco se pudo ejecutar el sistema: la computadora de la revisión no tenía Node. No se vio la configuración de Render ni la base de producción. Lo que depende de ellas está marcado como "verificar".

Las rutas de este documento son relativas a la carpeta del proyecto:
`C:\Users\prueb\workplace\kirocrew-workspace\dashboard_chat-1-1794970442\dental-clinic`

---

## Resumen

- El sistema hoy es **una sola clínica**. No existe el concepto de clínica en ningún modelo.
- La base técnica sirve para evolucionar sin reconstruir: React, Express, Prisma y PostgreSQL.
- Antes de multi-tenant hay **tres deudas que pueden costar datos**: no hay migraciones, no hay copias de seguridad y la base gratis de Render vence a los 30 días.
- Se recomienda **una base compartida con una columna `clinicId`**, aislamiento forzado por código y pruebas automáticas. Sin microservicios.

---

## 1. Estado actual

### Estructura

| Parte | Contenido | Tamaño aprox. |
|---|---|---|
| `backend/` | Express. `routes/` (13 archivos), `services/` (2), `middleware/` (4), `jobs/`, `notifiers/`, `time.js`, `prisma.js` | ~2,300 líneas |
| `frontend/` | React 18 + Vite 5 + Tailwind 3 + React Router 6 + Axios. 15 pantallas, 7 componentes, 6 servicios | ~4,400 líneas |
| `backend/prisma/schema.prisma` | 18 modelos, 14 enums | 350 líneas |
| Raíz | `README.md` (desactualizado). **No hay** `render.yaml`, pruebas, migraciones ni CI | |

### Modelos

`User, AuditLog, Patient, Appointment, ToothRecord, Treatment, Quote, QuoteItem, Payment, Expense, Supplier, InventoryItem, StockMovement, RestockRequest, FollowUp, FollowUpAlert, PatientFile, ClinicalNote`.

### Endpoints

Unos 70, en 13 grupos: `auth, patients, appointments, odontogram, treatments, quotes, finance, inventory, followups, records, users, dashboard, clinic`. Además `/health` y `/api/jobs/followups`.

### Autenticación y roles

- Login con correo y contraseña (bcrypt). JWT de 8 horas, guardado en `localStorage`.
- En cada petición se vuelve a leer al usuario en la base. Un cambio de rol o una desactivación aplica al instante.
- `POST /api/auth/register` solo funciona si no hay ningún usuario. Esto asume una sola clínica.
- Límites de intentos de login, `helmet`, CORS configurable y auditoría de escrituras.

**Roles:** `ADMIN`, `DENTIST`, `RECEPTIONIST`, `ASSISTANT`. Los permisos están escritos a mano en `backend/src/index.js`, en cada ruta, y otra vez en `frontend/src/services/modules.js`.

| Módulo | Quién entra |
|---|---|
| Pacientes, Citas, Dashboard, Seguimientos (ver) | Todos |
| Odontograma, Inventario | Admin, Odontólogo, Asistente |
| Presupuestos | Admin, Odontólogo, Recepción |
| Tratamientos | Ven: Admin, Odontólogo, Recepción. Editan: Admin y Odontólogo |
| Finanzas | Admin, Recepción |
| Usuarios | Admin |
| Eliminar o recuperar paciente, validar notas | Admin y Odontólogo |

### Funcionalidades

**Implementadas:** pacientes con edad y grupo, foto, antecedentes y eliminación recuperable; citas con calendario y control de choques; odontograma visual; tratamientos con seguimiento; presupuestos con productos que descuentan inventario; cobros, recibos y PDF; egresos; inventario con pedidos y proveedores; seguimientos con avisos y cierre automático; evidencias clínicas (fotos, radiografías, documentos, evolución y observaciones) con validación; usuarios y auditoría; ayuda; vista para celular; buscadores.

**Incompletas:**

| Qué | Estado |
|---|---|
| Correo y WhatsApp automáticos | Solo el texto y la estructura. El envío está vacío. |
| Recordatorio de la cita | No existe |
| Dashboard | Sin ingresos ni cobros pendientes |
| Reportes descargables | No existen |
| Contraseña | Solo el admin la cambia. No hay "olvidé mi contraseña". |
| README | Dice una cosa del despliegue y Render hace otra |

> No hay confirmación de prueba para varias funciones recientes (evidencias, presupuesto con productos, eliminar y recuperar paciente, buscadores). Nunca se ejecutaron en la computadora donde se escribieron.

### Despliegue

Render: servicio web para el backend, sitio estático para el frontend y PostgreSQL gratis. Build del backend con `prisma db push` (verificar). El README dice `migrate deploy`.

---

## 2. Problemas técnicos y de seguridad encontrados

| # | Gravedad | Problema | Evidencia |
|---|---|---|---|
| 1 | Alta | Base de datos gratis: sin copias y se borra a los 30 días | Documentación de Render |
| 2 | Alta | Sin migraciones. Producción usa `db push` | No existe `prisma/migrations` |
| 3 | Alta | Dinero en `Float` | 5 campos: `Payment.amount`, `Expense.amount`, `Treatment.price`, `QuoteItem.price`, `InventoryItem.salePrice` |
| 4 | Alta | Cero pruebas automáticas y cero CI | 0 archivos de prueba |
| 5 | Media | Fotos y radiografías dentro de PostgreSQL. Límite gratis de 1 GB. Cada copia crece igual | `PatientFile.data` es `Bytes` |
| 6 | Media | Casi sin índices (5 en todo el esquema). Citas, presupuestos y pagos filtran por columnas sin índice | `schema.prisma` |
| 7 | Media | Token en `localStorage`. Un fallo XSS lo expone. No se puede cerrar sesión en el servidor | `Login.jsx` |
| 8 | Media | CORS queda abierto si `FRONTEND_URL` no está puesta (verificar en Render) | `index.js` |
| 9 | Media | Límite de intentos en memoria. Se pierde al reiniciar y no sirve con varias instancias | `rateLimit.js` |
| 10 | Media | Auditoría solo de escrituras, a nivel de ruta, sin id del registro ni valores. No registra quién **leyó** un expediente | `audit.js` |
| 11 | Media | Permisos duplicados en tres lugares. Ya hay una filtración menor: Recepción ve existencias por `/quotes/products` | `index.js`, `modules.js`, `quotes.js` |
| 12 | Baja | Tres rutas abren su propia conexión a la base | `finance.js`, `inventory.js`, `odontogram.js` |
| 13 | Baja | Zona horaria y moneda (Q) fijas para todo el sistema | `time.js`, `money()` en pantallas |
| 14 | Baja | Tarea diaria dentro del proceso web. En plan gratis el servidor se duerme | `jobs/followups.js` |
| 15 | Baja | SPA sin SEO: `index.html` solo tiene un título | `frontend/index.html` |

**Bloqueos para multi-tenant (unicidad global):** `User.email`, `Patient.email`, `Treatment.name`, `InventoryItem.name` y `Supplier.name` son únicos en toda la base. Dos clínicas no podrían tener "Limpieza dental".

---

## 3. Arquitectura objetivo

```
www.tudominio.com      → Landing pública (sitio estático, SEO)
app.tudominio.com      → Panel de clínica + Panel Superadmin (/platform)
api.tudominio.com      → Backend Express (un solo servicio)
                          └─ PostgreSQL (una base, columna clinicId)
```

### Decisiones

| Tema | Decisión | Por qué |
|---|---|---|
| Multi-tenant | Base y esquema compartidos con `clinicId` en cada tabla | Es lo más simple en Render y lo más barato. El riesgo es olvidar un filtro |
| Aislamiento | Una extensión de Prisma que agrega `clinicId` a **toda** consulta, tomándolo de la sesión. Después, seguridad por fila de PostgreSQL (RLS) como segunda capa | Un filtro olvidado no debe filtrar datos clínicos |
| Usuario y clínica | Cada usuario pertenece a **una** clínica. El correo sigue siendo único global | Login sin escribir la clínica |
| Superadmin | Tabla **aparte** (`PlatformAdmin`), login aparte y token con otro "audience" | Un fallo en las rutas de clínica no abre la plataforma |
| Backend | Monolito modular: rutas → servicios → Prisma | Sin microservicios |
| Landing | Sitio estático separado, con Astro (recomendado) o React prerenderizado | SEO real. La SPA actual no lo da |
| Archivos | Almacén de objetos (Cloudflare R2 o S3), con enlace temporal y cuota por clínica | Saca los archivos de la base |
| Permisos | Una sola tabla de permisos en el backend, entregada al frontend por `/api/me` | Se acaba la triple copia |
| Facturación | Fuera de este plan. Se deja `Plan` y `Subscription` listos | Primero aislamiento y seguridad |

### Qué conservar, modificar y agregar

| Se conserva | Se modifica | Se agrega |
|---|---|---|
| Los 13 módulos y sus pantallas | `clinicId` en 18 modelos | `Clinic`, `ClinicSetting`, `Plan`, `Subscription` (futuro) |
| Lógica de seguimientos, inventario, presupuestos | Unicidades pasan a `[clinicId, campo]` | `PlatformAdmin`, `PlatformAuditLog` |
| Roles de clínica (4) | JWT con `clinicId` | `DemoRequest` (contactos de la landing) |
| Auditoría, límites de intentos, helmet | Tarea diaria recorre cada clínica | Rutas `/api/platform/*` y `/api/public/*` |
| Diseño y vista de celular | Zona horaria, moneda y nombre salen de la clínica | `render.yaml`, pruebas, CI |

---

## 4. Diferencias entre ambas

| Tema | Hoy | Objetivo |
|---|---|---|
| Clínicas | Una implícita | Muchas, con tabla `Clinic` |
| Datos | Sin separación | `clinicId` forzado + RLS |
| Quién administra | `ADMIN` de la única clínica | `PlatformAdmin` y `ADMIN` por clínica |
| Alta de clínica | No existe | Superadmin la crea y envía invitación |
| Registro | `/register` solo la primera vez | Cerrado. Alta por invitación |
| Cambios de base | `db push` | `migrate deploy` + entorno de pruebas |
| Archivos | Dentro de PostgreSQL | Almacén externo |
| Sitio público | No hay | Landing con SEO |
| Calidad | 0 pruebas | Pruebas de aislamiento y de permisos en CI |

---

## 5. Riesgos técnicos

| Riesgo | Efecto | Mitigación |
|---|---|---|
| **Filtración entre clínicas** | Datos clínicos de una clínica visibles a otra. Es el peor riesgo | Extensión de Prisma, RLS, y una prueba automática que recorre **todos** los endpoints con dos clínicas |
| Migrar datos existentes | Perder o mezclar datos reales | Copia probada, entorno de pruebas, migración en 3 pasos (agregar → llenar → exigir) |
| Base gratis vence | Se pierde todo | Plan de pago o copia semanal **antes** de empezar |
| Fotos en la base | Se llena, sube el costo, copias lentas | Mover a R2 o S3 en la etapa 5 |
| Un solo servicio web | Una clínica con mucha carga frena a las demás | Plan de pago, índices, límites por clínica |
| Datos de salud | Obligaciones legales según el país | Revisar con un abogado antes de vender (privacidad, retención, consentimiento) |
| Sin pruebas | Cada cambio rompe algo sin avisar | La etapa 1 las crea **antes** de tocar el esquema |

---

## 6. Plan de implementación

### Etapa 1. Auditoría y preparación

- **Archivos:** `backend/package.json`, `backend/src/routes/{finance,inventory,odontogram}.js` (conexión compartida), nuevos `render.yaml`, `.github/workflows/ci.yml`, `backend/tests/`, `backend/prisma/migrations/`, `README.md`.
- **Base de datos:** migración **base** igual al esquema actual. Después, `Float` → `Decimal(12,2)` en los 5 campos. Índices en `patientId`, `date`, `dentistId`, `quoteId`, `createdAt`.
- **Componentes y endpoints:** ninguno nuevo.
- **Dependencias:** Vitest o Jest, Supertest, una base de pruebas, GitHub Actions.
- **Pruebas de aceptación:**
  - Una copia de producción se restaura en una base vacía y los conteos de filas coinciden.
  - `prisma migrate deploy` sobre una base vacía crea el esquema idéntico.
  - Las pruebas de permisos por rol y de pagos e inventario pasan en CI.
  - Existe un entorno de pruebas en Render, separado de producción.

### Etapa 2. Arquitectura multi-tenant

- **Archivos:** `schema.prisma`, `backend/src/prisma.js` (extensión), nuevo `backend/src/middleware/tenant.js`, `services/followups.js`, `jobs/followups.js`, `time.js`, `routes/records.js`.
- **Base de datos:** modelos `Clinic` y `ClinicSetting` (zona horaria, moneda, nombre, logo). Columna `clinicId` en los 18 modelos. Unicidades pasan a `@@unique([clinicId, …])`. Índices que empiezan por `clinicId`. Se crea la clínica "Principal" y se llenan todas las filas existentes.
- **Componentes:** ninguno visible. Los PDF toman nombre y moneda de la clínica.
- **Endpoints:** todos cambian por dentro. Ninguno nuevo.
- **Dependencias:** `AsyncLocalStorage` (viene en Node).
- **Pruebas de aceptación:**
  - Con dos clínicas, **ningún** endpoint lee ni escribe datos de la otra. Una prueba recorre los ~70.
  - Pedir un id de otra clínica da 404.
  - Los conteos de filas antes y después de migrar coinciden.
  - Los avisos de seguimiento se generan por clínica y con su zona horaria.

### Etapa 3. Autenticación y autorización

- **Archivos:** `routes/auth.js`, `middleware/auth.js`, `index.js`, nuevo `backend/src/permissions.js`, `frontend/src/services/{api,modules}.js`, `pages/Login.jsx`.
- **Base de datos:** `User.clinicId`, tabla de invitaciones y restablecimiento (token con vencimiento), `passwordChangedAt`. Opcional: tabla de sesiones para poder cerrarlas.
- **Componentes:** "Mi cuenta" (cambiar contraseña), "Olvidé mi contraseña", aceptar invitación.
- **Endpoints:** `GET /api/me`, `POST /api/auth/change-password`, `/forgot`, `/reset`, `/accept-invite`.
- **Dependencias:** proveedor de correo (SMTP, Resend o similar). Es necesario para recuperar contraseña.
- **Pruebas de aceptación:**
  - El token lleva la clínica. Un token de una clínica no abre otra.
  - Un rol sin permiso recibe 403 en cada ruta de la matriz.
  - Una sesión desactivada deja de funcionar al instante.
  - El enlace de restablecimiento sirve una sola vez y vence.

### Etapa 4. Panel Superadministrador

- **Archivos:** nuevo `backend/src/routes/platform/*.js`, `middleware/platformAuth.js`, `frontend/src/pages/platform/*`.
- **Base de datos:** `PlatformAdmin`, `PlatformAuditLog`, `Plan`. Estado de clínica: activa, suspendida, en prueba.
- **Componentes:** lista de clínicas, ficha de clínica, crear clínica con su primer administrador, suspender y reactivar, uso (pacientes, usuarios, espacio), bitácora.
- **Endpoints:** `POST /api/platform/auth/login`, `GET/POST /api/platform/clinics`, `PUT /api/platform/clinics/:id`, `/suspend`, `/reactivate`, `GET /api/platform/stats`. Opcional: entrar como una clínica, solo lectura, por tiempo limitado y registrado.
- **Dependencias:** ninguna nueva.
- **Pruebas de aceptación:**
  - Un administrador de clínica no entra a `/api/platform/*`.
  - Una clínica suspendida no puede iniciar sesión ni usar su token.
  - Toda acción del superadmin queda en la bitácora.
  - El superadmin **no** ve datos clínicos salvo con el acceso registrado.

### Etapa 5. Panel de administración de clínica

- **Archivos:** `pages/Users.jsx`, nueva `pages/ClinicSettings.jsx`, `routes/clinic.js`, `routes/records.js`.
- **Base de datos:** campos de `ClinicSetting` (horarios, logo, dirección, zona horaria, moneda), `PatientFile.storageKey`.
- **Componentes:** ajustes de la clínica, uso frente al plan, exportar datos, bitácora de lectura de expedientes.
- **Endpoints:** `GET/PUT /api/clinic/settings`, `POST /api/records/.../upload-url`, `GET /api/clinic/usage`.
- **Dependencias:** almacén de objetos (R2 o S3) y su librería.
- **Pruebas de aceptación:**
  - Cambiar la zona horaria cambia la hora de los avisos de esa clínica y no la de otra.
  - Un archivo de la clínica A no se descarga con el enlace de la B.
  - Al llegar a la cuota de espacio, se rechaza la subida con un mensaje claro.

### Etapa 6. Landing pública con SEO

- **Archivos:** nueva carpeta `landing/` (Astro), `backend/src/routes/public.js`.
- **Base de datos:** `DemoRequest`.
- **Componentes:** inicio, funciones, precios, contacto o demostración, privacidad y términos.
- **Endpoints:** `POST /api/public/demo-request` (con límite de envíos, campo trampa y validación).
- **Dependencias:** Astro, dominio propio, un servicio de correo para recibir los contactos.
- **Pruebas de aceptación:**
  - Lighthouse de 90 o más en SEO, rendimiento y accesibilidad.
  - Tiene `title`, `description`, Open Graph, `sitemap.xml`, `robots.txt` y datos estructurados.
  - El formulario guarda el contacto y rechaza el spam.
  - La landing funciona sin JavaScript.

### Etapa 7. Pruebas, seguridad y despliegue

- **Archivos:** `render.yaml`, flujo de CI, `index.js` (CSP), documentación.
- **Base de datos:** RLS de PostgreSQL como segunda capa. Copias automáticas.
- **Dependencias:** Sentry u otro monitor, `npm audit` en CI.
- **Pruebas de aceptación:**
  - Revisión de dependencias sin fallas críticas.
  - Prueba de carga con 10 clínicas simuladas.
  - Se hace un ensayo de restauración y de vuelta atrás.
  - Pasa por el entorno de pruebas antes de producción.

**Después:** planes, suscripciones y cobro, cuando el aislamiento esté probado.

---

## 7. Primera tarea concreta

**Tarea 1: respaldo y base de pruebas.** No toca el esquema ni la producción.

| Paso | Quién | Resultado |
|---|---|---|
| 1.1 | Dueño del proyecto | Pasar la base de datos a plan de pago, o bajar una copia con `pg_dump` y probar restaurarla en otra base |
| 1.2 | Dueño del proyecto | Crear en Render un segundo servicio y una segunda base: el **entorno de pruebas** |
| 1.3 | Desarrollo | Usar la conexión compartida en `finance.js`, `inventory.js` y `odontogram.js` |
| 1.4 | Desarrollo | Preparar la migración base y el `render.yaml` (sin ejecutarlos) |
| 1.5 | Desarrollo | Montar Vitest, Supertest y CI con las primeras pruebas: permisos por rol, pagos, inventario |

**Aceptación:** la copia restaura sin errores, el entorno de pruebas arranca con el mismo código y la CI queda en verde.

---

## 8. Decisiones pendientes antes de empezar

1. **Base compartida con `clinicId`.** Es la recomendación. Si se prefiere una base por clínica, el costo y el trabajo suben mucho.
2. **Cada usuario pertenece a una sola clínica.** Si un odontólogo debe trabajar en dos clínicas, el diseño cambia.
3. **Dominio propio.** La landing y los subdominios lo necesitan desde la etapa 6.
4. **País o países de venta.** Define moneda, idioma y reglas legales de los datos de salud.

**Estado:** no se modificó el sistema. Se espera aprobación antes de empezar.
