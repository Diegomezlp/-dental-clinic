import { describe, it, expect, beforeEach } from 'vitest';
import { as, createStaff, createPatient, createTreatment, createQuote, prisma, useCleanDb } from './helpers.js';

useCleanDb();

let staff;
beforeEach(async () => { staff = await createStaff(); });

const admin = () => staff.ADMIN.token;
const doctor = () => staff.DENTIST.token;
const edit = (id, body, token = admin()) => as(token).put(`/api/treatments/${id}`, body);
const remove = (id, body, token = admin()) => as(token).delete(`/api/treatments/${id}`, body);
const changes = async (treatmentId) => (await as(admin()).get(`/api/treatments/changes${treatmentId ? `?treatmentId=${treatmentId}` : ''}`)).body;

describe('editar un tratamiento', () => {
  it('exige un motivo escrito y no cambia nada sin él', async () => {
    const t = await createTreatment({ name: 'Limpieza', price: 100 });
    for (const reason of [undefined, '', '   ', 'abc']) {
      const r = await edit(t.id, { price: 150, reason });
      expect(r.status, `motivo ${JSON.stringify(reason)}`).toBe(400);
    }
    expect((await prisma.treatment.findUnique({ where: { id: t.id } })).price).toBe(100);
    expect(await prisma.treatmentChange.count()).toBe(0);
  });

  it('cambia nombre y precio y guarda el motivo, quién lo hizo y el antes y después', async () => {
    const t = await createTreatment({ name: 'Limpieza', price: 100 });
    const r = await edit(t.id, { name: 'Limpieza profunda', price: 120.5, reason: 'Subió el costo del material' }, doctor());
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ name: 'Limpieza profunda', price: 120.5 });

    const [row] = await changes(t.id);
    expect(row).toMatchObject({
      action: 'UPDATE',
      reason: 'Subió el costo del material',
      userName: staff.DENTIST.user.name,
      role: 'DENTIST',
      treatmentName: 'Limpieza' // el nombre como era antes del cambio
    });
    expect(row.details).toContain('Nombre: "Limpieza" → "Limpieza profunda"');
    expect(row.details).toContain('Precio: Q 100.00 → Q 120.50');
    expect(JSON.parse(row.snapshot)).toMatchObject({ name: 'Limpieza', price: 100 });
  });

  it('un cambio sin diferencias da 400 y no deja historial', async () => {
    const t = await createTreatment({ name: 'Limpieza', price: 100 });
    const r = await edit(t.id, { name: 'Limpieza', price: 100, reason: 'sin cambiar nada' });
    expect(r.status).toBe(400);
    expect(await prisma.treatmentChange.count()).toBe(0);
  });

  it('el cambio de precio NO modifica los presupuestos ya hechos', async () => {
    const t = await createTreatment({ price: 100 });
    const patient = await createPatient();
    const q = await createQuote(staff.RECEPTIONIST.token, patient.id, [{ treatmentId: t.id, quantity: 2 }]);
    await edit(t.id, { price: 999, reason: 'nuevo precio de lista' });

    const detalle = await as(staff.RECEPTIONIST.token).get(`/api/quotes/${q.id}`);
    expect(detalle.body.total).toBe(200);
    // y un presupuesto nuevo sí usa el precio nuevo
    const q2 = await createQuote(staff.RECEPTIONIST.token, patient.id, [{ treatmentId: t.id }]);
    expect(q2.items[0].price).toBe(999);
  });

  it('rechaza precios y nombres inválidos', async () => {
    const t = await createTreatment({ price: 100 });
    for (const price of [-5, 'abc', 1e9, Infinity]) {
      expect((await edit(t.id, { price, reason: 'prueba de precio' })).status, `precio ${String(price)}`).toBe(400);
    }
    expect((await edit(t.id, { name: '   ', reason: 'nombre vacio' })).status).toBe(400);
    expect((await prisma.treatment.findUnique({ where: { id: t.id } })).price).toBe(100);
  });

  it('no permite repetir el nombre de otro tratamiento', async () => {
    await createTreatment({ name: 'Ortodoncia' });
    const t = await createTreatment({ name: 'Limpieza' });
    const r = await edit(t.id, { name: 'Ortodoncia', reason: 'cambio de nombre' });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/ya existe/i);
    expect((await prisma.treatment.findUnique({ where: { id: t.id } })).name).toBe('Limpieza');
  });

  it('ocultar y activar quedan en el historial como acciones propias', async () => {
    const t = await createTreatment();
    expect((await edit(t.id, { active: false, reason: 'ya no lo ofrecemos' })).status).toBe(200);
    expect((await edit(t.id, { active: true, reason: 'lo volvemos a ofrecer' })).status).toBe(200);
    const acciones = (await changes(t.id)).map((c) => c.action).sort();
    expect(acciones).toEqual(['ACTIVATE', 'DEACTIVATE']);
  });

  it('un tratamiento oculto ya no se puede agregar a un presupuesto nuevo', async () => {
    const t = await createTreatment();
    const patient = await createPatient();
    await edit(t.id, { active: false, reason: 'ya no se ofrece' });
    const r = await as(staff.RECEPTIONIST.token).post('/api/quotes', { patientId: patient.id, items: [{ treatmentId: t.id }] });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/oculto/i);
  });

  it('el seguimiento se cambia y se quita con motivo', async () => {
    const t = await createTreatment();
    expect((await edit(t.id, { followUpValue: 6, followUpUnit: 'MONTH', reason: 'control cada 6 meses' })).status).toBe(200);
    expect((await edit(t.id, { followUpValue: '', followUpUnit: '', reason: 'ya no necesita control' })).status).toBe(200);
    const filas = await changes(t.id);
    expect(filas.map((c) => c.details).join('\n')).toContain('cada 6 meses');
    expect((await prisma.treatment.findUnique({ where: { id: t.id } })).followUpValue).toBeNull();
    expect((await edit(t.id, { followUpValue: 0, followUpUnit: 'MONTH', reason: 'valor invalido' })).status).toBe(400);
  });

  it('solo administrador y odontólogo pueden editar', async () => {
    const t = await createTreatment({ price: 100 });
    const body = { price: 5, reason: 'intento sin permiso' };
    expect((await edit(t.id, body, staff.RECEPTIONIST.token)).status).toBe(403);
    expect((await edit(t.id, body, staff.ASSISTANT.token)).status).toBe(403);
    expect((await edit(t.id, body, staff.DENTIST.token)).status).toBe(200);
  });

  it('un tratamiento que no existe da 404', async () => {
    expect((await edit(999999, { price: 5, reason: 'no existe aqui' })).status).toBe(404);
  });
});

describe('eliminar un tratamiento', () => {
  it('exige un motivo', async () => {
    const t = await createTreatment();
    expect((await remove(t.id, {})).status).toBe(400);
    expect((await remove(t.id, { reason: 'no' })).status).toBe(400);
    expect(await prisma.treatment.count()).toBe(1);
  });

  it('elimina uno que nunca se usó y el historial conserva su nombre y el motivo', async () => {
    const t = await createTreatment({ name: 'Prueba duplicada', price: 80 });
    const r = await remove(t.id, { reason: 'Se creó repetido por error' }, doctor());
    expect(r.status).toBe(200);
    expect(await prisma.treatment.count()).toBe(0);

    const [row] = await changes();
    expect(row).toMatchObject({ action: 'DELETE', treatmentId: t.id, treatmentName: 'Prueba duplicada', reason: 'Se creó repetido por error', role: 'DENTIST' });
    expect(JSON.parse(row.snapshot).price).toBe(80);
  });

  it('NO elimina uno que ya se usó en un presupuesto: lo explica y sigue existiendo', async () => {
    const t = await createTreatment();
    const patient = await createPatient();
    await createQuote(staff.RECEPTIONIST.token, patient.id, [{ treatmentId: t.id }]);

    const r = await remove(t.id, { reason: 'quiero borrarlo del catálogo' });
    expect(r.status).toBe(409);
    expect(r.body.canHide).toBe(true);
    expect(r.body.error).toMatch(/ocultarlo/i);
    expect(await prisma.treatment.count()).toBe(1);
    expect(await prisma.treatmentChange.count()).toBe(0);
  });

  it('uno ya usado se puede ocultar en su lugar, y el presupuesto viejo sigue intacto', async () => {
    const t = await createTreatment({ price: 100 });
    const patient = await createPatient();
    const q = await createQuote(staff.RECEPTIONIST.token, patient.id, [{ treatmentId: t.id }]);
    expect((await edit(t.id, { active: false, reason: 'ya no lo ofrecemos' })).status).toBe(200);
    const detalle = await as(staff.RECEPTIONIST.token).get(`/api/quotes/${q.id}`);
    expect(detalle.body.items[0].name).toBe(t.name);
  });

  it('solo administrador y odontólogo pueden eliminar', async () => {
    const t = await createTreatment();
    const body = { reason: 'intento sin permiso' };
    expect((await remove(t.id, body, staff.RECEPTIONIST.token)).status).toBe(403);
    expect((await remove(t.id, body, staff.ASSISTANT.token)).status).toBe(403);
    expect(await prisma.treatment.count()).toBe(1);
  });

  it('eliminar uno que no existe da 404', async () => {
    expect((await remove(999999, { reason: 'ya no existe' })).status).toBe(404);
  });
});

describe('historial de cambios', () => {
  it('solo lo ven administrador y odontólogo, y trae lo más reciente primero', async () => {
    const t = await createTreatment({ price: 10 });
    await edit(t.id, { price: 20, reason: 'primer cambio hecho' });
    await edit(t.id, { price: 30, reason: 'segundo cambio hecho' });

    const filas = await changes(t.id);
    expect(filas.map((c) => c.reason)).toEqual(['segundo cambio hecho', 'primer cambio hecho']);
    expect((await as(staff.RECEPTIONIST.token).get('/api/treatments/changes')).status).toBe(403);
    expect((await as(staff.DENTIST.token).get('/api/treatments/changes')).status).toBe(200);
  });
});
