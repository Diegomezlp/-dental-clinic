# Doctores sin usuario y cambio de nombre (inventario)

## Doctores sin usuario
- Tabla nueva `Doctor` (nombre, especialidad, telefono, activo). No tiene contrasena ni entra al sistema.
- Pantalla **Doctores** (menu): solo ADMIN y DENTIST. Crear, editar, desactivar. No se borran, para no perder el historial.
- Todos los roles ven la lista de quien atiende al crear una cita (odontologos con usuario + doctores sin usuario).
- `Appointment` ahora tiene `dentistId` (con usuario) **o** `doctorId` (sin usuario). `dentistId` pasa a ser opcional.
- La API de citas acepta `dentistId` como `u:5`, `d:3` o un numero (= usuario, como antes).
- Choques de horario: tambien se revisan por doctor sin usuario.
- Los seguimientos de un doctor sin usuario quedan sin odontologo asignado.

## Cambiar nombre
- Tratamientos: ya se podia (ADMIN y DENTIST, con motivo e historial).
- Inventario: cambiar el nombre de un insumo solo ADMIN y DENTIST, con motivo (5 a 300 letras). Queda en `InventoryChange`
  (`GET /api/inventory/items/changes`, solo ADMIN y DENTIST). Los demas cambios del insumo (minimo, precio) siguen igual.

## Al publicar
Render usa `prisma db push`: solo agrega tablas y una columna (`doctorId`), y `dentistId` pasa a aceptar vacio. No borra datos.
