import { describe, it, expect, beforeEach } from 'vitest';
import { as, createStaff, createPatient, createProduct, createQuote, prisma, useCleanDb } from './helpers.js';

useCleanDb();

let staff;
beforeEach(async () => { staff = await createStaff(); });

const doctor = () => staff.DENTIST.token;
const stockOf = async (id) => (await prisma.inventoryItem.findUnique({ where: { id } })).stock;
const move = (body, token = staff.ASSISTANT.token) => as(token).post('/api/inventory/movements', body);
// reason = null significa "no mandar motivo" (undefined usaria el valor por defecto)
const reverse = (id, reason = 'Me equivoqué al registrar', token = doctor()) =>
  as(token).post(`/api/inventory/movements/${id}/reverse`, reason === null ? {} : { reason });
const adjust = (itemId, newStock, reason = 'Conteo físico del mes', token = doctor()) =>
  as(token).post(`/api/inventory/items/${itemId}/adjust`, reason === null ? { newStock } : { newStock, reason });

describe('anular un movimiento hecho por error', () => {
  it('anular una ENTRADA quita lo que se sumó por error', async () => {
    const p = await createProduct({ stock: 5 });
    const entrada = (await move({ itemId: p.id, type: 'IN', quantity: 3 })).body;
    expect(await stockOf(p.id)).toBe(8);

    const r = await reverse(entrada.id);
    expect(r.status).toBe(201);
    expect(await stockOf(p.id)).toBe(5);
    expect(r.body).toMatchObject({ type: 'OUT', quantity: 3, source: 'CORRECTION', reversesId: entrada.id, reason: 'Me equivoqué al registrar' });
  });

  it('anular una SALIDA devuelve lo que se restó por error', async () => {
    const p = await createProduct({ stock: 5 });
    const salida = (await move({ itemId: p.id, type: 'OUT', quantity: 2 })).body;
    expect(await stockOf(p.id)).toBe(3);
    expect((await reverse(salida.id)).status).toBe(201);
    expect(await stockOf(p.id)).toBe(5);
  });

  it('el movimiento original queda marcado como anulado en la lista', async () => {
    const p = await createProduct({ stock: 5 });
    const entrada = (await move({ itemId: p.id, type: 'IN', quantity: 1 })).body;
    await reverse(entrada.id);
    const lista = (await as(doctor()).get('/api/inventory/movements')).body;
    const original = lista.find((m) => m.id === entrada.id);
    expect(original.reversal).toMatchObject({ id: expect.any(Number) });
    expect(lista.find((m) => m.reversesId === entrada.id)).toBeDefined();
  });

  it('exige un motivo', async () => {
    const p = await createProduct();
    const m = (await move({ itemId: p.id, type: 'IN', quantity: 1 })).body;
    for (const reason of [null, '', '  ', 'no']) {
      expect((await reverse(m.id, reason)).status, `motivo ${JSON.stringify(reason)}`).toBe(400);
    }
    expect(await stockOf(p.id)).toBe(6);
  });

  it('no se puede anular dos veces (ni a la vez)', async () => {
    const p = await createProduct({ stock: 5 });
    const m = (await move({ itemId: p.id, type: 'IN', quantity: 3 })).body;
    const res = await Promise.all([reverse(m.id), reverse(m.id)]);
    expect(res.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await stockOf(p.id)).toBe(5); // se corrigió una sola vez
    expect((await reverse(m.id)).status).toBe(409);
  });

  it('una anulación no se anula otra vez', async () => {
    const p = await createProduct({ stock: 5 });
    const m = (await move({ itemId: p.id, type: 'IN', quantity: 3 })).body;
    const anulacion = (await reverse(m.id)).body;
    const r = await reverse(anulacion.id);
    expect(r.status).toBe(409);
    expect(await stockOf(p.id)).toBe(5);
  });

  it('no se puede anular una entrada si parte ya se usó (no deja existencia negativa)', async () => {
    const p = await createProduct({ stock: 5 });
    const entrada = (await move({ itemId: p.id, type: 'IN', quantity: 3 })).body; // 8
    await move({ itemId: p.id, type: 'OUT', quantity: 6 });                         // 2
    const r = await reverse(entrada.id);
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/ajuste de existencia/i);
    expect(await stockOf(p.id)).toBe(2);
  });

  it('los movimientos de ventas se corrigen desde el presupuesto, no a mano', async () => {
    const p = await createProduct({ stock: 5 });
    const patient = await createPatient();
    const q = await createQuote(staff.RECEPTIONIST.token, patient.id, [{ inventoryItemId: p.id, quantity: 2 }]);
    await as(staff.RECEPTIONIST.token).put(`/api/quotes/items/${q.items[0].id}/done`, { done: true });
    expect(await stockOf(p.id)).toBe(3);

    const venta = await prisma.stockMovement.findFirst({ where: { itemId: p.id, source: 'SALE' } });
    expect(venta).toBeTruthy();
    const r = await reverse(venta.id);
    expect(r.status).toBe(409);
    expect(r.body.error).toMatch(/presupuesto/i);
    expect(await stockOf(p.id)).toBe(3);
  });

  it('también protege ventas viejas guardadas antes de existir el campo de origen', async () => {
    const p = await createProduct({ stock: 5 });
    const vieja = await prisma.stockMovement.create({
      data: { itemId: p.id, type: 'OUT', quantity: 1, notes: 'Venta · Presupuesto #1', source: 'MANUAL' }
    });
    expect((await reverse(vieja.id)).status).toBe(409);
  });

  it('un movimiento que no existe da 404', async () => {
    expect((await reverse(999999)).status).toBe(404);
  });

  it('solo administrador y odontólogo pueden anular', async () => {
    const p = await createProduct({ stock: 5 });
    const m = (await move({ itemId: p.id, type: 'IN', quantity: 1 })).body;
    expect((await reverse(m.id, undefined, staff.ASSISTANT.token)).status).toBe(403);
    expect((await reverse(m.id, 'motivo valido', staff.RECEPTIONIST.token)).status).toBe(403);
    expect((await reverse(m.id, 'motivo valido', staff.ASSISTANT.token)).status).toBe(403);
    expect(await stockOf(p.id)).toBe(6);
    expect((await reverse(m.id, 'motivo valido', staff.ADMIN.token)).status).toBe(201);
  });
});

describe('ajustar la existencia al conteo real', () => {
  it('subir el número registra una entrada de corrección con la diferencia', async () => {
    const p = await createProduct({ stock: 10 });
    const r = await adjust(p.id, 12, 'Faltaba registrar una compra');
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ before: 10, after: 12 });
    expect(await stockOf(p.id)).toBe(12);
    expect(r.body.movement).toMatchObject({ type: 'IN', quantity: 2, source: 'CORRECTION', reason: 'Faltaba registrar una compra' });
    expect(r.body.movement.notes).toContain('de 10 a 12');
  });

  it('bajar el número registra una salida de corrección', async () => {
    const p = await createProduct({ stock: 10 });
    const r = await adjust(p.id, 4);
    expect(r.status).toBe(201);
    expect(await stockOf(p.id)).toBe(4);
    expect(r.body.movement).toMatchObject({ type: 'OUT', quantity: 6 });
  });

  it('se puede dejar en cero', async () => {
    const p = await createProduct({ stock: 3 });
    expect((await adjust(p.id, 0)).status).toBe(201);
    expect(await stockOf(p.id)).toBe(0);
  });

  it('si el número es el mismo, no hace nada', async () => {
    const p = await createProduct({ stock: 10 });
    expect((await adjust(p.id, 10)).status).toBe(400);
    expect(await prisma.stockMovement.count()).toBe(0);
  });

  it('rechaza números inválidos y no cambia nada', async () => {
    const p = await createProduct({ stock: 10 });
    for (const value of [-1, 2.5, 'abc', null, undefined, 1e9]) {
      expect((await adjust(p.id, value)).status, `valor ${String(value)}`).toBe(400);
    }
    expect(await stockOf(p.id)).toBe(10);
  });

  it('exige un motivo', async () => {
    const p = await createProduct({ stock: 10 });
    for (const reason of [null, '', '   ', 'ok']) {
      expect((await adjust(p.id, 8, reason)).status, `motivo ${JSON.stringify(reason)}`).toBe(400);
    }
    expect(await stockOf(p.id)).toBe(10);
  });

  it('solo administrador y odontólogo pueden ajustar', async () => {
    const p = await createProduct({ stock: 10 });
    expect((await adjust(p.id, 8, 'motivo valido', staff.ASSISTANT.token)).status).toBe(403);
    expect((await adjust(p.id, 8, 'motivo valido', staff.RECEPTIONIST.token)).status).toBe(403);
    expect(await stockOf(p.id)).toBe(10);
    expect((await adjust(p.id, 8, 'motivo valido', staff.ADMIN.token)).status).toBe(201);
  });

  it('un insumo que no existe da 404', async () => {
    expect((await adjust(999999, 5)).status).toBe(404);
  });

  it('una corrección no se puede anular: se hace otro ajuste', async () => {
    const p = await createProduct({ stock: 10 });
    const aj = (await adjust(p.id, 12)).body.movement;
    const r = await reverse(aj.id);
    expect(r.status).toBe(409);
    expect((await adjust(p.id, 10)).status).toBe(201);
    expect(await stockOf(p.id)).toBe(10);
  });

  it('dos ajustes a la vez no se pisan: queda un resultado coherente con el historial', async () => {
    const p = await createProduct({ stock: 10 });
    await Promise.all([adjust(p.id, 20), adjust(p.id, 5)]);
    const final = await stockOf(p.id);
    const movs = await prisma.stockMovement.findMany({ where: { itemId: p.id } });
    const calculado = movs.reduce((s, m) => s + (m.type === 'IN' ? m.quantity : -m.quantity), 10);
    expect(final).toBe(calculado); // la existencia siempre cuadra con la suma de los movimientos
    expect([5, 20]).toContain(final);
  });

  it('al corregir hacia arriba, un pedido pendiente se cierra solo', async () => {
    const p = await createProduct({ stock: 0 });
    const patient = await createPatient();
    await createQuote(staff.RECEPTIONIST.token, patient.id, [{ inventoryItemId: p.id, quantity: 3 }]);
    expect((await as(doctor()).get('/api/inventory/restock')).body.open).toHaveLength(1);
    await adjust(p.id, 5, 'Había más producto del que se registró');
    expect((await as(doctor()).get('/api/inventory/restock')).body.open).toHaveLength(0);
  });
});
