# Editar y eliminar tratamientos, y corregir existencias

Rama: `cambios-tratamientos-inventario` (sale de `main`, sin nada de la etapa 1).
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

Cambiar un precio **no modifica los presupuestos ya hechos**: guardan el precio del momento.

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
- Los movimientos de **ventas y devoluciones** (vienen de presupuestos) no se anulan a mano: se corrigen desmarcando "entregado" en el presupuesto. Esto también protege los movimientos viejos, guardados antes de existir el campo de origen (el servidor revisa el texto de la nota).
- La existencia nunca queda negativa. Dos correcciones a la vez no se pisan: la segunda avisa que la existencia cambió.
- Un ajuste hacia arriba cierra solo los pedidos pendientes que ya quedan cubiertos.

Endpoints: `POST /api/inventory/movements/:id/reverse` y `POST /api/inventory/items/:id/adjust` (ambos con `reason`).

## Base de datos

Cambios en `backend/prisma/schema.prisma`, **solo aditivos** (no borran ni cambian datos existentes):
- Tabla nueva `TreatmentChange` (historial, sin llave foránea a propósito para conservar lo eliminado).
- `StockMovement`: columnas nuevas `source` (por defecto `MANUAL`), `reason` y `reversesId`.

Con el comando de construcción actual de Render (`prisma db push`) se aplican solos al desplegar. **No hay archivo de migración** en esta rama: las migraciones llegan con la etapa 1.

**Respalda antes de desplegar.** El procedimiento está en la rama `etapa-1-estabilizacion`, en `docs/ETAPA-1-ESTABILIZACION.md`, sección 1.4.

## Cómo se probó

Estos mismos cambios se corrieron con la suite de pruebas de la etapa 1 (251 pruebas, todas pasan; 65 son nuevas para esto). Esa suite todavía no está en `main`.
