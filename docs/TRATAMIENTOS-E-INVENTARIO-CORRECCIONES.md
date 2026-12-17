# Editar y eliminar tratamientos, y corregir existencias

Rama: `mejoras-tratamientos-inventario` (sale de `etapa-1-estabilizacion`, para poder usar las pruebas).
Quién puede: **solo administrador y odontólogo**. El servidor lo exige; ocultar los botones en la pantalla es solo comodidad.

## Principio: nada se borra sin dejar rastro

Cada cambio exige un **motivo escrito** (5 a 300 letras). Queda guardado con quién lo hizo, su rol y la fecha.

## Tratamientos

| Acción | Regla |
|---|---|
| **Editar** nombre, precio o seguimiento | Pide motivo. Si no cambió nada, se rechaza. Guarda el antes y el después |
| **Ocultar / Activar** | Pide motivo. Un tratamiento oculto ya no se puede agregar a un presupuesto nuevo (el servidor lo rechaza) |
| **Eliminar** | Pide motivo. Solo si **nunca se usó** en un presupuesto. Si ya se usó, responde 409 y se ofrece ocultarlo, para no dañar el historial de pacientes y cobros |
| **Historial de cambios** | Pestaña nueva. Incluye los tratamientos ya eliminados (el registro guarda su nombre y una copia) |

Cambiar un precio **no modifica los presupuestos ya hechos**: guardan el precio del momento. Hay una prueba que lo comprueba.

Endpoints: `PUT /api/treatments/:id`, `DELETE /api/treatments/:id` (ambos con `reason`), `GET /api/treatments/changes`.

## Inventario: dos formas de corregir un error

El historial de movimientos **no se borra ni se edita**. Se corrige con un movimiento nuevo.

| Situación | Qué hacer | Qué pasa |
|---|---|---|
| Registré una entrada o salida equivocada | **Anular** (botón en *Entradas y salidas*) | Se crea el movimiento contrario. El original queda marcado "Anulado" y tachado |
| No sé qué se registró mal, pero el conteo real es otro | **Corregir existencia** (botón en *Existencias*) | Escribes lo que hay de verdad. Se guarda la diferencia como una entrada o salida de corrección |

Reglas de seguridad:
- No se puede anular dos veces el mismo movimiento (ni a la vez: la base lo impide).
- No se anula una anulación ni una corrección: se hace otro ajuste.
- No se anula una **entrada** si parte ya se usó (dejaría existencia negativa). Se explica y se sugiere el ajuste.
- Los movimientos de **ventas y devoluciones** (vienen de presupuestos) no se anulan a mano: se corrigen desmarcando "entregado" en el presupuesto. Esto también protege los movimientos viejos, guardados antes de existir el campo de origen.
- La existencia nunca queda negativa. Dos correcciones a la vez no se pisan: la segunda avisa que la existencia cambió.
- Un ajuste hacia arriba cierra solo los pedidos pendientes que ya quedan cubiertos.

Endpoints: `POST /api/inventory/movements/:id/reverse` y `POST /api/inventory/items/:id/adjust` (ambos con `reason`).

## Base de datos

Migración nueva: `backend/prisma/migrations/20261217120000_correcciones_tratamientos_inventario/`.
- Tabla nueva `TreatmentChange` (historial, sin llave foránea a propósito para conservar lo eliminado).
- `StockMovement`: columnas nuevas `source`, `reason` y `reversesId`.
- Los cambios son **solo aditivos**: no borran ni cambian datos existentes.

**Con el comando de construcción actual de Render (`prisma db push`)** estos cambios se aplican solos y sin pérdida. La migración incluye además un paso que marca como "venta" o "devolución" los movimientos viejos; con `db push` ese paso no corre, y por eso el servidor también revisa el texto de la nota. **Respalda antes de desplegar** (ver `docs/ETAPA-1-ESTABILIZACION.md`, sección 1.4).

## Pruebas

65 pruebas nuevas (251 en total, todas pasan): `tests/treatments.test.js` (18) y `tests/corrections.test.js` (22), más filas nuevas en la matriz de permisos y datos nuevos en la prueba de respaldo.

Hallazgo de las pruebas: en Windows el PostgreSQL de pruebas nacía en codificación WIN1252 y no guardaba el símbolo "→". Se corrigió en las pruebas (`--encoding=UTF8`). No afecta a Render ni a GitHub, que ya usan UTF-8.
