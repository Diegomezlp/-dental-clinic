# Insumos por tratamiento

- Cada tratamiento puede tener una lista de insumos y la cantidad que gasta **cada vez que se realiza**.
- Se pone al agregar o editar un tratamiento (solo administrador y odontólogo). Cambiar los insumos pide motivo y queda en el historial de cambios.
- El descuento ocurre cuando el tratamiento se marca como **realizado** en el presupuesto (casilla de la línea). Cantidad gastada = cantidad del tratamiento x veces de la línea.
- Si falta existencia, no queda negativa: se descuenta lo que hay y sale un aviso con lo que faltó.
- Si se desmarca, se devuelve exactamente lo que se descontó (aunque el tratamiento haya cambiado después).
- En Inventario los movimientos salen como "Uso en tratamiento" y "Devolución de uso". No se anulan a mano.

## Al publicar
Render usa `prisma db push`: agrega 2 tablas (`TreatmentSupply`, `QuoteItemUsage`) y 2 valores al tipo de movimiento. No borra datos.
Los tratamientos que ya existen quedan sin insumos hasta que se les agreguen.
