# Etapa 1: respaldo, estabilización, migraciones, pruebas e integración continua

Rama de trabajo: `etapa-1-estabilizacion` (no se tocó `main`).
Plan de origen: `docs/AUDITORIA-Y-PLAN-SAAS.md`.

> **Regla de esta etapa:** no se accedió a la base de producción, no se ejecutó ninguna migración sobre ella y no se cambió ninguna configuración de Render. Todo lo que dice "tú" lo ejecuta el dueño del proyecto, con calma y con un respaldo hecho antes.

---

## 1. Respaldo y seguridad

### 1.1 Qué configuración de base de datos usa el proyecto

| Dato | Valor | Cómo se verificó |
|---|---|---|
| Motor | PostgreSQL | `backend/prisma/schema.prisma`, bloque `datasource db` |
| Conexión | Variable de entorno `DATABASE_URL` (nunca dentro del código) | Mismo bloque. `.env` está en `backend/.gitignore` |
| Acceso | Prisma 5.22 (`@prisma/client`) con **una** conexión compartida en `backend/src/prisma.js` | Código (ver sección 2) |
| Alojamiento | PostgreSQL gratis de Render | Según lo hablado en el proyecto. **Verificar en Render** |
| Secretos en Git | Solo `.env.example` (sin valores reales) | `git ls-files` |

### 1.2 Cómo se hacen hoy los cambios de base de datos

- Hoy **no hay migraciones**. La carpeta `backend/prisma/migrations` no existía.
- El comando de construcción en Render (según lo configurado en el proyecto, **verificar**) usa `prisma db push`, que compara el esquema con la base y la cambia directo.
- El `README.md` decía `prisma migrate deploy`. No coincidía con lo que hace Render. Con esta etapa pasa a ser posible, pero **no hay que cambiarlo en Render todavía** (ver sección 3).

### 1.3 Riesgos de pérdida de información

| # | Riesgo | Gravedad | Detalle y mitigación |
|---|---|---|---|
| 1 | La base gratis de Render **vence a los 30 días** y se borra 14 días después | Alta | [Documentación de Render](https://render.com/docs/free). Pasar a plan de pago, o respaldar a mano (1.4) |
| 2 | Las bases gratis **no tienen copias de seguridad** | Alta | Mismo documento. Usar el respaldo de este repositorio |
| 3 | Sin historial de cambios de esquema | Media | `db push` no deja registro. Se corrige con migraciones (sección 3) |
| 4 | `db push` aplica el cambio **antes** de que el código nuevo esté activo | Media | Si el despliegue falla, el esquema ya cambió. Las migraciones se ensayan antes en pruebas |
| 5 | Volver a una versión anterior del código no revierte la base | Media | Respaldar **antes de cada cambio de esquema** |
| 6 | `db push` pide `--accept-data-loss` para borrar columnas | Baja | En Render sin ese permiso la construcción falla y no borra. No se debe agregar ese permiso |
| 7 | Fotos y radiografías viven dentro de la base | Media | Una base de 1 GB se llena y los respaldos pesan igual. Se mueven a otro almacén en la etapa 5 |
| 8 | El respaldo mismo contiene datos de pacientes | Alta | Guardarlo en un lugar privado y cifrado. No subirlo a GitHub |
| 9 | Dinero guardado como `Float` | Media | Se trata en 3.4. No se cambió |

### 1.4 Procedimiento de respaldo y restauración

Se agregó una herramienta que **no necesita instalar PostgreSQL**: `backend/scripts/backup.js`.

- `counts` y `export` corren en una transacción de **solo lectura**: no pueden cambiar nada.
- `import` se niega si la base de destino tiene datos y obliga a escribir su nombre (`--confirm=`).
- Cada archivo lleva una huella (sha256) que se revisa al restaurar. Si algo se dañó, se cancela.
- La restauración es **todo o nada**: si falla a la mitad, no queda nada cargado.
- Después de restaurar compara filas y sumas de dinero y existencias.
- Quedó probada con la base de pruebas: 10 pruebas (incluida la línea de comandos).

**Hacer un respaldo (tú, antes de cualquier cambio y una vez por semana):**

```powershell
cd C:\Users\prueb\workplace\kirocrew-workspace\dashboard_chat-1-1794970442\dental-clinic\backend
npm install   # solo la primera vez

# Pega la "External Database URL" de Render. No se muestra ni se guarda en ningún archivo:
$s = Read-Host "External Database URL" -AsSecureString
$env:DATABASE_URL = [System.Net.NetworkCredential]::new('', $s).Password

npm run backup:counts                                   # anota estos números
npm run backup:export -- "C:\Respaldos\dentalsys-AAAA-MM-DD"   # carpeta NUEVA
```

**Restaurar y comprobar en una base de PRUEBAS** (nunca como primer paso en producción):

```powershell
# 1) Crea en Render una base nueva y vacía (la de pruebas) y pega su External Database URL:
$s = Read-Host "URL de la base de PRUEBAS" -AsSecureString
$env:DATABASE_URL = [System.Net.NetworkCredential]::new('', $s).Password

npx prisma migrate deploy                                # crea las tablas vacías
npm run backup:import -- "C:\Respaldos\dentalsys-AAAA-MM-DD" --confirm=NOMBRE_DE_LA_BASE_DE_PRUEBAS
npm run backup:counts                                    # deben coincidir con los de producción
```

**Reglas:** guardar al menos 3 copias; una fuera de tu computadora; probar una restauración cada mes; el respaldo trae datos de pacientes, protegerlo como un expediente.

> Si instalas las herramientas de línea de comandos de PostgreSQL (`pg_dump` y `pg_restore`), también sirven. Pero el respaldo de este repositorio es el que está probado aquí. Los respaldos automáticos y la restauración a un momento exacto de Render solo existen en planes de pago.

---

## 2. Estabilización del backend

| Revisión | Resultado |
|---|---|
| Conexiones a Prisma | Había **4**: la compartida (`src/prisma.js`) y una propia en `finance.js`, `inventory.js` y `odontogram.js`. Ahora hay **1** |
| Dependencias | Instalan sin errores (124 paquetes). Prisma 5.22.0, Express 4.22.3 |
| Archivos de bloqueo | **No existían** (`package-lock.json`). Render instalaba versiones sueltas cada vez. Se agregaron para backend y frontend |
| Esquema | `prisma validate` correcto. `prisma generate` correcto |
| Sintaxis | 24 de 24 archivos correctos |
| Arranque | El servidor arranca, `/health` responde, una ruta protegida sin sesión da 401 y sin `JWT_SECRET` se detiene con un mensaje claro |
| Frontend | Instala (152 paquetes) y compila con Vite 5 (120 módulos, 375 KB de JavaScript) |

**Único cambio de estructura del servidor:** `src/index.js` se partió en dos.
- `src/app.js`: arma la aplicación (rutas, permisos, seguridad). No abre puerto.
- `src/index.js`: lee la configuración, abre el puerto e inicia la tarea diaria.

Es el mismo código y el mismo comportamiento. Era necesario para que las pruebas usen la aplicación sin abrir un puerto. `npm start` sigue siendo `node src/index.js`.

---

## 3. Migraciones de Prisma

### 3.1 Qué se hizo

Se generó `backend/prisma/migrations/0_init/migration.sql` con el comando de solo lectura `prisma migrate diff --from-empty --to-schema-datamodel`. No se conectó a ninguna base. Contiene 18 tablas, 14 enumeraciones, 13 índices y 21 claves foráneas.

Dos pruebas automáticas cuidan que esté bien:
1. Se aplica sobre una base vacía con `migrate deploy`.
2. `prisma migrate diff --exit-code` compara la base resultante con `schema.prisma`. **Si alguien cambia el esquema y olvida la migración, la prueba falla.**

### 3.2 Riesgos de pasar de `db push` a `migrate deploy`

| Riesgo | Qué pasa | Cómo se evita |
|---|---|---|
| Base existente sin línea base | `migrate deploy` falla con el error **P3005** ("la base no está vacía"). La construcción en Render falla. El servicio anterior sigue funcionando, pero no se despliega nada | Marcar `0_init` como ya aplicada (paso 4). Solo después cambiar Render |
| La base real difiere del esquema | La línea base sería falsa y habría errores en el futuro | Comparar antes (paso 2) |
| Cambio manual en la base | Mismo caso | Mismo paso |
| Migración con pérdida de datos | Borrar columnas o cambiar tipos puede destruir información | Revisar el SQL a mano. Respaldar antes. Ensayar con una copia |
| Dos personas cambian el esquema a la vez | Migraciones en conflicto | Una rama, una migración. La CI detecta diferencias |
| La migración tarda | Bloqueo de tablas | Con este volumen de datos es mínimo. Hacerlo fuera de horario |

### 3.3 Procedimiento para migrar sin perder datos

**No se ejecutó ningún paso sobre producción.**

1. **Respaldo y conteos** (sección 1.4). Anotar los números.
2. **Comparar la base real con el esquema** (solo lectura):
   ```powershell
   cd ...\dental-clinic\backend
   $s = Read-Host "External Database URL (producción)" -AsSecureString
   $env:DATABASE_URL = [System.Net.NetworkCredential]::new('', $s).Password
   npx prisma migrate diff --from-url $env:DATABASE_URL --to-schema-datamodel prisma/schema.prisma --exit-code
   ```
   Código de salida `0` = idénticas. Si sale `2`, imprime el SQL que falta: **no seguir** hasta entender la diferencia.
3. **Ensayo en la base de pruebas, imitando producción:**
   ```powershell
   # base de PRUEBAS vacía:
   npx prisma db push                       # igual que hace Render hoy
   npm run backup:import -- "C:\Respaldos\..." --confirm=NOMBRE_BASE_PRUEBAS
   npx prisma migrate resolve --applied 0_init
   npx prisma migrate deploy                # debe decir: "No pending migrations to apply"
   ```
   Arrancar el backend contra esa base y revisar que todo funcione.
4. **Producción** (una sola escritura: una fila en la tabla `_prisma_migrations`, sin tocar datos):
   ```powershell
   npx prisma migrate resolve --applied 0_init
   ```
5. En Render, cambiar el comando de construcción a: `npm install && npx prisma generate && npx prisma migrate deploy`. Desplegar.
6. **Si algo sale mal:** devolver el comando a `prisma db push`. La tabla `_prisma_migrations` no estorba.

**Desde entonces, para cada cambio de esquema:** `npx prisma migrate dev --name descripcion` en una base local, subir el archivo de migración nuevo, y la CI comprueba que coincide.

### 3.4 Plan de conversión de `Float` a `Decimal` (no ejecutado)

Campos: `Payment.amount`, `Expense.amount`, `Treatment.price`, `QuoteItem.price`, `InventoryItem.salePrice`.

**El obstáculo real:** Prisma devuelve los `Decimal` como objetos que se convierten en **texto** (`"100.50"`) en el JSON. Las pantallas hacen `price.toFixed(2)` y se romperían. Por eso no es solo un cambio de columna.

| Paso | Qué | Prueba |
|---|---|---|
| 1 | Consulta previa (solo lectura): filas con más de 2 decimales | La lista debe estar vacía o revisada. Un `ROUND` las cambiaría |
| 2 | Migración: `ALTER COLUMN ... TYPE DECIMAL(12,2) USING ROUND(columna::numeric, 2)` | Ensayo en la base de pruebas con una copia de producción |
| 3 | Una función única `toMoney()` en el servidor que convierte a número con 2 decimales en toda respuesta | Prueba: ninguna respuesta de la API trae el dinero como texto |
| 4 | Sumas con aritmética exacta en el servidor | Pruebas de cobros ya existentes: deben seguir pasando. Agregar casos de 0.1 + 0.2 y miles de pagos |
| 5 | Comparar `backup:counts` antes y después: sumas iguales con diferencia menor a 0.01 | Se ejecuta en el ensayo |

**Reversa:** restaurar el respaldo. **Mientras no se apruebe este plan, el `Float` queda como está.** Las pruebas de hoy (`tres pagos de 0.10 saldan un presupuesto de 0.30`) confirman que el redondeo actual cuadra.

---

## 4. Pruebas automatizadas

**Herramientas:** Vitest 5 + Supertest. Para la base de pruebas se usa `embedded-postgres` (un PostgreSQL temporal que se crea y se borra solo; PostgreSQL 19 beta).

**Resultado:** 6 archivos, **186 pruebas, todas pasan** (unos 130 segundos).

| Archivo | Pruebas | Qué cubre |
|---|---|---|
| `tests/auth.test.js` | 20 | Login, mensaje igual si el correo no existe, usuario desactivado, bloqueo tras 5 intentos (429), token falso o con otra clave, rol cambiado o usuario desactivado se aplican al instante, registro del primer administrador, usuarios |
| `tests/permissions.test.js` | 116 | **Matriz de 22 rutas × 4 roles** (sí o no, 401 sin sesión), eliminar y recuperar pacientes, evidencias, notas validadas inmutables, auditoría sin guardar contenido |
| `tests/payments.test.js` | 16 | Por cobrar, abonos, saldo, sobrepago, montos inválidos, pago de otro paciente, centavos, recibos, quién puede cobrar, egresos |
| `tests/inventory.test.js` | 22 | Entradas y salidas, salida mayor que la existencia, entregas simultáneas, venta desde presupuesto, devolución, pedidos por falta de producto |
| `tests/migrations.test.js` | 2 | La migración inicial se aplica y reproduce `schema.prisma` |
| `tests/backup.test.js` | 10 | Respaldo y restauración completos, ids automáticos, base no vacía, archivo alterado, falla a la mitad, línea de comandos |

**Las pruebas tienen dientes:** se cambió a propósito el permiso de Finanzas para el odontólogo y 2 pruebas fallaron. Se restauró el archivo.

**Seguridad de las pruebas:** la preparación (`tests/globalSetup.mjs`) y el vaciado de tablas se **niegan** a correr si la base no es local y su nombre no contiene "test". Es imposible apuntarlas a producción por error.

### Cómo ejecutarlas

```powershell
cd ...\dental-clinic\backend
npm install
npm test                                  # crea su propia base temporal. No necesita nada más
```
- **Requiere Node 22.12 o más nuevo** (lo pide Vitest 5). Esto solo afecta a las pruebas, no al servidor.
- Para usar tu propio PostgreSQL local: `$env:TEST_DATABASE_URL = "postgresql://usuario:clave@localhost:5432/dental_test"`.
- Para ver los mensajes del PostgreSQL temporal: `$env:VERBOSE_PG = 1`.

---

## 5. Integración continua (GitHub Actions)

Archivo: `.github/workflows/ci.yml`. Corre en cada subida a cualquier rama y en cada solicitud de cambio hacia `main`. **No despliega nada y no toca Render.**

| Trabajo | Pasos |
|---|---|
| Backend | Instalar Node 22 → `npm ci` → `npm run validate` (esquema de Prisma + sintaxis) → `npm test` contra un PostgreSQL 16 descartable |
| Frontend | Instalar Node 22 → `npm ci` → `npm run build` |

**Pendiente tuyo (en GitHub, Settings → Branches):** exigir que estas dos revisiones pasen antes de aceptar un cambio en `main`. Sin eso la CI avisa pero no bloquea.

> La CI no se ha visto correr en GitHub todavía: el archivo es nuevo. Las mismas órdenes sí se corrieron aquí. Ver el resultado en la pestaña **Actions** del repositorio.

---

## 6. Problemas encontrados

| # | Problema | Estado |
|---|---|---|
| 1 | No había archivos de bloqueo: cada despliegue instalaba versiones sueltas | Corregido |
| 2 | `index.js` abría el puerto al cargarse y no se podía probar | Corregido (`app.js` + `index.js`) |
| 3 | 3 archivos abrían su propia conexión a la base | Corregido |
| 4 | El `README.md` decía `migrate deploy` y Render usa `db push` | README aclarado. Render sin cambios |
| 5 | Sin migraciones ni pruebas ni CI | Corregido (esta etapa) |
| 6 | `npm audit` (producción): 2 avisos moderados, de `node-cron` → `uuid` (falta de revisión de límites cuando se pasa un `buf`). **No se usa así** en este sistema | Pendiente. Arreglarlo exige `node-cron` 4 (cambio mayor). Revisar en la etapa 2 |
| 7 | Vitest 5 pide Node 22.12 o más. Esta computadora tiene Node 26 | Documentado. La CI usa Node 22 |
| 8 | Vite avisa que su API en CommonJS está obsoleta y que `postcss.config.js` no declara su tipo | Sin efecto hoy. Se arregla poniendo `"type": "module"` en el frontend (no se hizo para no tocar nada innecesario) |
| 9 | El PostgreSQL de pruebas es la versión 19 beta y la CI usa la 16. Render puede usar otra | Pendiente: igualar a la versión de Render en la etapa 2 |
| 10 | `GET /api/quotes/products` deja ver la existencia de inventario a Recepción, que no tiene permiso al Inventario | Pendiente: se corrige junto con la tabla única de permisos (etapa 3) |

**Lo que NO se encontró:** las 186 pruebas pasaron sin cambiar el comportamiento de ningún módulo. No se cambió ninguna funcionalidad ni diseño.

---

## 7. Cómo ejecutar el proyecto

```powershell
# Backend
cd ...\dental-clinic\backend
npm install
copy .env.example .env      # y completar DATABASE_URL y JWT_SECRET (nunca subir .env)
npx prisma migrate deploy   # en una base VACÍA y de desarrollo
npm run dev                 # o npm start
npm run validate            # esquema + sintaxis
npm test                    # pruebas (base temporal propia)

# Frontend
cd ..\frontend
npm install
npm run dev
npm run build
```

---

## 8. Pendientes para la etapa 2 (multi-tenant)

No se avanzó a la etapa 2. Antes de empezarla:

1. **Validar esta etapa:** revisar la rama, ver la CI en verde en GitHub, y fusionar a `main` solo si estás de acuerdo.
2. **Hacer un respaldo real** de producción y **restaurarlo** en una base de pruebas (sección 1.4). Es la condición para tocar el esquema.
3. **Crear el entorno de pruebas en Render** (segunda base y segundo servicio).
4. **Baselinear producción** con el procedimiento 3.3 (o decidir hacerlo junto con la etapa 2).
5. **Decidir** las 4 preguntas del informe de auditoría (base compartida, un usuario una clínica, dominio, país).
6. **Aprobar el plan de `Float` a `Decimal`** (3.4) y ejecutarlo antes de agregar `clinicId`, para no mezclar dos cambios grandes.
7. **Igualar la versión de PostgreSQL** de las pruebas con la de Render.
8. **Tabla única de permisos** y arreglo del punto 10.
9. Revisar `node-cron` (punto 6).
10. Si la base gratis sigue en uso: **pasarla a plan de pago o respaldar cada semana**.
