import { describe, it, expect, beforeEach } from 'vitest';
import { as, createStaff, createPatient, createTreatment, createQuote, prisma, useCleanDb } from './helpers.js';

useCleanDb();

let staff, patient, treatment;

beforeEach(async () => {
  staff = await createStaff();
  patient = await createPatient();
  treatment = await createTreatment({ price: 100 });
});

const rec = () => staff.RECEPTIONIST.token;
const quoteOf = (items, status) => createQuote(rec(), patient.id, items, status);
const pay = (body, token = rec()) => as(token).post('/api/finance/payments', { method: 'CASH', ...body });

describe('cobros', () => {
  it('un presupuesto aceptado aparece por cobrar con su saldo completo', async () => {
    const q = await quoteOf([{ treatmentId: treatment.id, quantity: 2 }]);
    const res = await as(rec()).get('/api/finance/receivables');
    expect(res.status).toBe(200);
    const row = res.body.find((r) => r.quoteId === q.id);
    expect(row).toMatchObject({ total: 200, paid: 0, balance: 200 });
  });

  it('un borrador o rechazado NO aparece por cobrar', async () => {
    await quoteOf([{ treatmentId: treatment.id }], 'DRAFT');
    await quoteOf([{ treatmentId: treatment.id }], 'REJECTED');
    const res = await as(rec()).get('/api/finance/receivables');
    expect(res.body).toEqual([]);
  });

  it('un abono baja el saldo y suma a los ingresos de hoy', async () => {
    const q = await quoteOf([{ treatmentId: treatment.id, quantity: 2 }]);
    const r = await pay({ patientId: patient.id, quoteId: q.id, amount: 50 });
    expect(r.status).toBe(201);

    const rows = (await as(rec()).get('/api/finance/receivables')).body;
    expect(rows.find((x) => x.quoteId === q.id)).toMatchObject({ paid: 50, balance: 150 });

    const sum = (await as(rec()).get('/api/finance/summary')).body;
    expect(sum.incomeToday).toBe(50);
    expect(sum.incomeMonth).toBe(50);
    expect(sum.receivableTotal).toBe(150);
  });

  it('al pagar todo, ya no sale por cobrar', async () => {
    const q = await quoteOf([{ treatmentId: treatment.id, quantity: 2 }]);
    expect((await pay({ patientId: patient.id, quoteId: q.id, amount: 200 })).status).toBe(201);
    expect((await as(rec()).get('/api/finance/receivables')).body).toEqual([]);
  });

  it('no deja pagar más que el saldo', async () => {
    const q = await quoteOf([{ treatmentId: treatment.id, quantity: 1 }]);
    const r = await pay({ patientId: patient.id, quoteId: q.id, amount: 100.01 });
    expect(r.status).toBe(400);
    expect(r.body.error).toMatch(/supera el saldo/i);
    expect(await prisma.payment.count()).toBe(0);
  });

  it('no deja pagar dos veces lo mismo', async () => {
    const q = await quoteOf([{ treatmentId: treatment.id, quantity: 1 }]);
    expect((await pay({ patientId: patient.id, quoteId: q.id, amount: 100 })).status).toBe(201);
    expect((await pay({ patientId: patient.id, quoteId: q.id, amount: 1 })).status).toBe(400);
    expect(await prisma.payment.count()).toBe(1);
  });

  it('rechaza montos inválidos', async () => {
    for (const amount of [0, -5, 'abc', null, undefined]) {
      const r = await pay({ patientId: patient.id, amount });
      expect(r.status, `monto ${String(amount)}`).toBe(400);
    }
    expect(await prisma.payment.count()).toBe(0);
  });

  it('rechaza una forma de pago que no existe', async () => {
    const r = await as(rec()).post('/api/finance/payments', { patientId: patient.id, amount: 10, method: 'BITCOIN' });
    expect(r.status).toBe(400);
  });

  it('no deja ligar el pago al presupuesto de otro paciente', async () => {
    const otro = await createPatient({ firstName: 'Otro', phone: '55551111' });
    const q = await quoteOf([{ treatmentId: treatment.id }]);
    const r = await pay({ patientId: otro.id, quoteId: q.id, amount: 10 });
    expect(r.status).toBe(400);
  });

  it('acepta un pago sin presupuesto', async () => {
    const r = await pay({ patientId: patient.id, amount: 25.5 });
    expect(r.status).toBe(201);
    expect((await as(rec()).get('/api/finance/summary')).body.incomeToday).toBe(25.5);
  });

  it('los centavos cuadran: tres pagos de 0.10 saldan un presupuesto de 0.30', async () => {
    const barato = await createTreatment({ price: 0.1 });
    const q = await quoteOf([{ treatmentId: barato.id, quantity: 3 }]);
    for (let i = 0; i < 3; i++) {
      const r = await pay({ patientId: patient.id, quoteId: q.id, amount: 0.1 });
      expect(r.status, `pago ${i + 1}`).toBe(201);
    }
    expect((await as(rec()).get('/api/finance/receivables')).body).toEqual([]);
  });

  it('guarda quién registró el cobro', async () => {
    const r = await pay({ patientId: patient.id, amount: 10 });
    const saved = await prisma.payment.findUnique({ where: { id: r.body.id } });
    expect(saved.userId).toBe(staff.RECEPTIONIST.user.id);
  });
});

describe('recibos', () => {
  it('el saldo del recibo es el de ese momento, aunque haya pagos después', async () => {
    const q = await quoteOf([{ treatmentId: treatment.id, quantity: 2 }]);
    const p1 = await pay({ patientId: patient.id, quoteId: q.id, amount: 50 });
    await pay({ patientId: patient.id, quoteId: q.id, amount: 70 });

    const recibo = await as(rec()).get(`/api/finance/payments/${p1.body.id}`);
    expect(recibo.status).toBe(200);
    expect(recibo.body.amount).toBe(50);
    expect(recibo.body.quote).toMatchObject({ total: 200, paidUntil: 50, balance: 150 });
    expect(recibo.body.quote.items[0]).toMatchObject({ name: treatment.name, quantity: 2 });
  });

  it('un recibo que no existe da 404', async () => {
    expect((await as(rec()).get('/api/finance/payments/99999')).status).toBe(404);
  });
});

describe('quién puede cobrar', () => {
  it('administrador y recepción sí; odontólogo y asistente no', async () => {
    const body = { patientId: patient.id, amount: 10 };
    expect((await pay(body, staff.ADMIN.token)).status).toBe(201);
    expect((await pay(body, staff.RECEPTIONIST.token)).status).toBe(201);
    expect((await pay(body, staff.DENTIST.token)).status).toBe(403);
    expect((await pay(body, staff.ASSISTANT.token)).status).toBe(403);
    expect(await prisma.payment.count()).toBe(2);
  });

  it('egresos: valida descripción y monto', async () => {
    const ok = await as(rec()).post('/api/finance/expenses', { description: 'Guantes', category: 'Insumos', amount: 80 });
    expect(ok.status).toBe(201);
    expect((await as(rec()).post('/api/finance/expenses', { description: '', amount: 5 })).status).toBe(400);
    expect((await as(rec()).post('/api/finance/expenses', { description: 'Algo', amount: -1 })).status).toBe(400);
    const sum = (await as(rec()).get('/api/finance/summary')).body;
    expect(sum.expensesMonth).toBe(80);
  });
});
