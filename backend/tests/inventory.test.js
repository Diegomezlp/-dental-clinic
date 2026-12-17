import { describe, it, expect, beforeEach } from 'vitest';
import { as, createStaff, createPatient, createTreatment, createProduct, createQuote, prisma, useCleanDb } from './helpers.js';

useCleanDb();

let staff, patient;

beforeEach(async () => {
  staff = await createStaff();
  patient = await createPatient();
});

const inv = () => staff.ASSISTANT.token;       // quien maneja el inventario
const sales = () => staff.RECEPTIONIST.token;  // quien hace presupuestos
const stockOf = async (id) => (await prisma.inventoryItem.findUnique({ where: { id } })).stock;
const move = (body, token = inv()) => as(token).post('/api/inventory/movements', body);
const deliver = (itemId, done = true, token = sales()) => as(token).put(`/api/quotes/items/${itemId}/done`, { done });

describe('entradas y salidas', () => {
  it('crear un insumo con existencia deja el movimiento inicial', async () => {
    const r = await as(inv()).post('/api/inventory/items', { name: 'Guantes', unit: 'caja', stock: 5, minStock: 2 });
    expect(r.status).toBe(201);
    const moves = await prisma.stockMovement.findMany({ where: { itemId: r.body.id } });
    expect(moves).toHaveLength(1);
    expect(moves[0]).toMatchObject({ type: 'IN', quantity: 5 });
  });

  it('una entrada suma y una salida resta', async () => {
    const p = await createProduct({ stock: 5 });
    expect((await move({ itemId: p.id, type: 'IN', quantity: 3 })).status).toBe(201);
    expect(await stockOf(p.id)).toBe(8);
    expect((await move({ itemId: p.id, type: 'OUT', quantity: 2 })).status).toBe(201);
    expect(await stockOf(p.id)).toBe(6);
  });

  it('no deja sacar más de lo que hay y no cambia la existencia', async () => {
    const p = await createProduct({ stock: 2 });
    const r = await move({ itemId: p.id, type: 'OUT', quantity: 3 });
    expect(r.status).toBe(400);
    expect(await stockOf(p.id)).toBe(2);
    expect(await prisma.stockMovement.count()).toBe(0);
  });

  it('rechaza cantidades o tipos inválidos', async () => {
    const p = await createProduct();
    for (const body of [
      { itemId: p.id, type: 'IN', quantity: 0 },
      { itemId: p.id, type: 'IN', quantity: -4 },
      { itemId: p.id, type: 'IN', quantity: 'x' },
      { itemId: p.id, type: 'ROBO', quantity: 1 },
      { type: 'IN', quantity: 1 }
    ]) {
      expect((await move(body)).status, JSON.stringify(body)).toBe(400);
    }
    expect(await stockOf(p.id)).toBe(5);
  });

  it('dos salidas a la vez nunca dejan existencia negativa', async () => {
    const p = await createProduct({ stock: 3 });
    const res = await Promise.all([
      move({ itemId: p.id, type: 'OUT', quantity: 2 }),
      move({ itemId: p.id, type: 'OUT', quantity: 2 })
    ]);
    expect(res.map((r) => r.status).sort()).toEqual([201, 400]);
    expect(await stockOf(p.id)).toBe(1);
  });

  it('el precio de venta debe ser válido', async () => {
    const bad = await as(inv()).post('/api/inventory/items', { name: 'X', stock: 1, salePrice: -3 });
    expect(bad.status).toBe(400);
    const ok = await as(inv()).post('/api/inventory/items', { name: 'Y', stock: 1, salePrice: '' });
    expect(ok.status).toBe(201);
    expect(ok.body.salePrice).toBeNull();
  });

  it('la recepcionista no entra al inventario', async () => {
    expect((await as(sales()).get('/api/inventory/items')).status).toBe(403);
  });
});

describe('vender un producto desde un presupuesto', () => {
  it('toma el precio de venta del inventario', async () => {
    const p = await createProduct({ stock: 10, salePrice: 45 });
    const q = await createQuote(sales(), patient.id, [{ inventoryItemId: p.id, quantity: 2 }]);
    expect(q.items[0]).toMatchObject({ kind: 'PRODUCT', price: 45, quantity: 2, name: p.name });
  });

  it('no deja vender un producto sin precio de venta', async () => {
    const p = await createProduct({ salePrice: null });
    const r = await as(sales()).post('/api/quotes', { patientId: patient.id, items: [{ inventoryItemId: p.id, quantity: 1 }] });
    expect(r.status).toBe(400);
    expect(await prisma.quote.count()).toBe(0);
  });

  it('un presupuesto puede mezclar tratamiento y producto, y suma bien el total', async () => {
    const t = await createTreatment({ price: 100 });
    const p = await createProduct({ stock: 10, salePrice: 45 });
    const q = await createQuote(sales(), patient.id, [{ treatmentId: t.id }, { inventoryItemId: p.id, quantity: 2 }]);
    const detalle = await as(sales()).get(`/api/quotes/${q.id}`);
    expect(detalle.body.total).toBe(190);
  });

  it('al entregar, baja la existencia y deja el movimiento "Venta"', async () => {
    const p = await createProduct({ stock: 5 });
    const q = await createQuote(sales(), patient.id, [{ inventoryItemId: p.id, quantity: 3 }]);
    const r = await deliver(q.items[0].id);
    expect(r.status).toBe(200);
    expect(await stockOf(p.id)).toBe(2);
    const m = await prisma.stockMovement.findFirst({ where: { itemId: p.id, type: 'OUT' } });
    expect(m).toMatchObject({ quantity: 3, notes: `Venta · Presupuesto #${q.id}` });
  });

  it('entregar dos veces la misma línea no descuenta dos veces', async () => {
    const p = await createProduct({ stock: 5 });
    const q = await createQuote(sales(), patient.id, [{ inventoryItemId: p.id, quantity: 3 }]);
    await deliver(q.items[0].id);
    await deliver(q.items[0].id);
    expect(await stockOf(p.id)).toBe(2);
    expect(await prisma.stockMovement.count({ where: { type: 'OUT' } })).toBe(1);
  });

  it('desmarcar la entrega devuelve el producto al inventario', async () => {
    const p = await createProduct({ stock: 5 });
    const q = await createQuote(sales(), patient.id, [{ inventoryItemId: p.id, quantity: 3 }]);
    await deliver(q.items[0].id, true);
    await deliver(q.items[0].id, false);
    expect(await stockOf(p.id)).toBe(5);
    const m = await prisma.stockMovement.findFirst({ where: { itemId: p.id, type: 'IN', notes: { startsWith: 'Devolución' } } });
    expect(m).toBeTruthy();
  });

  it('no deja entregar si el presupuesto está rechazado', async () => {
    const p = await createProduct({ stock: 5 });
    const q = await createQuote(sales(), patient.id, [{ inventoryItemId: p.id, quantity: 1 }], 'REJECTED');
    expect((await deliver(q.items[0].id)).status).toBe(400);
    expect(await stockOf(p.id)).toBe(5);
  });

  it('dos entregas a la vez no pueden dejar el inventario negativo', async () => {
    const p = await createProduct({ stock: 3 });
    const q1 = await createQuote(sales(), patient.id, [{ inventoryItemId: p.id, quantity: 2 }]);
    const q2 = await createQuote(sales(), patient.id, [{ inventoryItemId: p.id, quantity: 2 }]);
    const res = await Promise.all([deliver(q1.items[0].id), deliver(q2.items[0].id)]);
    expect(res.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await stockOf(p.id)).toBe(1);
  });
});

describe('cuando no alcanza el inventario', () => {
  it('guardar el presupuesto avisa y deja un pedido abierto', async () => {
    const p = await createProduct({ stock: 2 });
    const r = await as(sales()).post('/api/quotes', { patientId: patient.id, items: [{ inventoryItemId: p.id, quantity: 3 }] });
    expect(r.status).toBe(201);
    expect(r.body.stockWarnings).toEqual([expect.objectContaining({ name: p.name, needed: 3, available: 2 })]);

    const pedidos = (await as(inv()).get('/api/inventory/restock')).body;
    expect(pedidos.open).toHaveLength(1);
    expect(pedidos.open[0]).toMatchObject({ quantity: 3, status: 'OPEN' });
  });

  it('entregar sin existencia se niega, no descuenta y deja el pedido', async () => {
    const p = await createProduct({ stock: 2 });
    const q = await createQuote(sales(), patient.id, [{ inventoryItemId: p.id, quantity: 3 }]);
    const r = await deliver(q.items[0].id);
    expect(r.status).toBe(409);
    expect(r.body.error).toMatch(/pedido/i);
    expect(await stockOf(p.id)).toBe(2);
    const line = await prisma.quoteItem.findUnique({ where: { id: q.items[0].id } });
    expect(line.done).toBe(false);
  });

  it('no se duplican los avisos de pedido de una misma línea', async () => {
    const p = await createProduct({ stock: 1 });
    const q = await createQuote(sales(), patient.id, [{ inventoryItemId: p.id, quantity: 3 }]);
    await deliver(q.items[0].id);
    await deliver(q.items[0].id);
    expect(await prisma.restockRequest.count()).toBe(1);
  });

  it('al llegar el producto, el pedido se cierra solo', async () => {
    const p = await createProduct({ stock: 1 });
    await createQuote(sales(), patient.id, [{ inventoryItemId: p.id, quantity: 3 }]);
    expect((await as(inv()).get('/api/inventory/restock')).body.open).toHaveLength(1);

    await move({ itemId: p.id, type: 'IN', quantity: 5 });
    const despues = (await as(inv()).get('/api/inventory/restock?all=1')).body;
    expect(despues.open).toHaveLength(0);
    expect(despues.recent[0].status).toBe('DONE');
  });

  it('se puede marcar un pedido como "ya pedido"', async () => {
    const p = await createProduct({ stock: 0 });
    await createQuote(sales(), patient.id, [{ inventoryItemId: p.id, quantity: 2 }]);
    const [pedido] = (await as(inv()).get('/api/inventory/restock')).body.open;
    const r = await as(inv()).put(`/api/inventory/restock/${pedido.id}`, { status: 'ORDERED' });
    expect(r.status).toBe(200);
    expect(r.body.status).toBe('ORDERED');
    expect((await as(inv()).put(`/api/inventory/restock/${pedido.id}`, { status: 'INVENTADO' })).status).toBe(400);
  });

  it('rechazar el presupuesto cancela sus pedidos', async () => {
    const p = await createProduct({ stock: 0 });
    const q = await createQuote(sales(), patient.id, [{ inventoryItemId: p.id, quantity: 2 }], 'DRAFT');
    await as(sales()).put(`/api/quotes/${q.id}/status`, { status: 'REJECTED' });
    const pedidos = (await as(inv()).get('/api/inventory/restock?all=1')).body;
    expect(pedidos.open).toHaveLength(0);
    expect(pedidos.recent[0].status).toBe('CANCELLED');
  });
});

describe('alertas de poco stock', () => {
  it('el producto con existencia en el mínimo se lista con sus datos', async () => {
    const p = await createProduct({ stock: 2, minStock: 2 });
    const items = (await as(inv()).get('/api/inventory/items')).body;
    const row = items.find((i) => i.id === p.id);
    expect(row.stock).toBeLessThanOrEqual(row.minStock);
  });
});
