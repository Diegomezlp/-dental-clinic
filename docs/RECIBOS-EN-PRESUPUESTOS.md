# Presupuestos como recibos

- El PDF del presupuesto ahora dice **RECIBO** (número RP-000123) y muestra los pagos recibidos, total, pagado y saldo.
- Solo se genera si ya se cobró algo. Sin cobros, la página avisa y no genera nada. En la lista, el botón "Recibo PDF" solo sale si hay cobros.
- Botón **Cobrar** en cada presupuesto aceptado o terminado con saldo. Pueden cobrar: administrador, odontólogo, asistente y recepción.
- El asistente ve los presupuestos, pero no los crea ni los cambia. Odontólogo y asistente no ven la pantalla de Finanzas (solo cobran).
- El servidor solo deja cobrar presupuestos aceptados o terminados, y nunca más que el saldo.
- No cambia la base de datos.
