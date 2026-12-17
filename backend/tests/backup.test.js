import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  as, createStaff, createPatient, createTreatment, createProduct, createQuote, prisma, resetDb, useCleanDb
} from './helpers.js';

const require = createRequire(import.meta.url);
const { Prisma } = require('@prisma/client');
const backup = require('../scripts/backup.js');
const __dirname_ = () => path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

useCleanDb();

let dir;
beforeEach(() => { dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'dental-bk-')), 'respaldo'); });
afterEach(() => { fs.rmSync(path.dirname(dir), { recursive: true, force: true }); });

const base = () => backup.describeTarget().database;

// Deja datos reales en casi todas las tablas
async function seed() {
  const staff = await createStaff();
  const patient = await createPatient({ allergies: 'Penicilina', birthDate: new Date('1990-05-10') });
  const t = await createTreatment({ price: 120.5, followUpValue: 6, followUpUnit: 'MONTH' });
  const p = await createProduct({ stock: 10, salePrice: 45 });
  const quote = await createQuote(staff.RECEPTIONIST.token, patient.id, [{ treatmentId: t.id, quantity: 2 }, { inventoryItemId: p.id, quantity: 3 }]);
  await as(staff.RECEPTIONIST.token).post('/api/finance/payments', { patientId: patient.id, quoteId: quote.id, amount: 100, method: 'CARD' });
  await as(staff.RECEPTIONIST.token).post('/api/finance/expenses', { description: 'Luz', amount: 300 });
  await as(staff.ASSISTANT.token).post('/api/inventory/suppliers', { name: 'Dental SA' });
  // Historial de cambios de tratamientos y correcciones de inventario (tablas y columnas nuevas)
  await as(staff.ADMIN.token).put(`/api/treatments/${t.id}`, { reason: 'ajuste de precio anual', price: 130 });
  await as(staff.DENTIST.token).post(`/api/inventory/items/${p.id}/adjust`, { newStock: 12, reason: 'conteo físico del mes' });
  await as(staff.DENTIST.token).post(`/api/records/${patient.id}/notes`, { type: 'OBSERVATION', text: 'Caries en 16' });
  await prisma.toothRecord.create({ data: { patientId: patient.id, tooth: 16, condition: 'CAVITY', notes: 'x' } });
  // Un archivo con bytes de verdad (una imagen mínima), para comprobar que los bytes viajan intactos
  const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 1, 2, 3, 250, 251, 252, 253, 254, 255]);
  await prisma.patientFile.create({
    data: { patientId: patient.id, category: 'XRAY', filename: 'rx.jpg', mimeType: 'image/jpeg', size: bytes.length, data: bytes, sha256: 'abc' }
  });
  return { staff, patient, bytes };
}

describe('respaldo y restauración', () => {
  it('exporta, restaura en una base vacía y los datos quedan idénticos', async () => {
    const { patient, bytes } = await seed();
    const antes = await backup.countAll(prisma, Prisma);
    expect(antes.tables.Patient).toBe(1);
    expect(antes.tables.Payment).toBe(1);

    const manifest = await backup.exportAll(prisma, Prisma, dir);
    expect(manifest.tables.Patient.rows).toBe(1);
    expect(fs.existsSync(path.join(dir, 'manifest.json'))).toBe(true);

    await resetDb(); // simula una base nueva y vacía
    expect((await backup.countAll(prisma, Prisma)).tables.Patient).toBe(0);

    const despues = await backup.importAll(prisma, Prisma, dir, base());
    expect(despues.tables).toEqual(antes.tables);
    expect(despues.sums).toEqual(antes.sums); // mismos totales de dinero y de existencias

    // Los datos puntuales
    const p = await prisma.patient.findUnique({ where: { id: patient.id } });
    expect(p).toMatchObject({ firstName: 'Ana', allergies: 'Penicilina' });
    expect(p.birthDate.toISOString()).toBe(new Date('1990-05-10').toISOString());
    const file = await prisma.patientFile.findFirst();
    expect(Buffer.from(file.data).equals(bytes)).toBe(true);
    const pay = await prisma.payment.findFirst();
    expect(pay).toMatchObject({ amount: 100, method: 'CARD' });
  });

  it('después de restaurar, los números automáticos siguen donde quedaron', async () => {
    const { patient } = await seed();
    await backup.exportAll(prisma, Prisma, dir);
    await resetDb();
    await backup.importAll(prisma, Prisma, dir, base());
    const nuevo = await createPatient({ firstName: 'Nuevo', phone: '5555' });
    expect(nuevo.id).toBeGreaterThan(patient.id);
  });

  it('se niega a restaurar sobre una base que ya tiene datos', async () => {
    await seed();
    await backup.exportAll(prisma, Prisma, dir);
    await expect(backup.importAll(prisma, Prisma, dir, base())).rejects.toThrow(/NO está vacía/);
  });

  it('pide escribir el nombre de la base para restaurar', async () => {
    await seed();
    await backup.exportAll(prisma, Prisma, dir);
    await resetDb();
    await expect(backup.importAll(prisma, Prisma, dir, undefined)).rejects.toThrow(/--confirm=/);
    await expect(backup.importAll(prisma, Prisma, dir, 'otra_base')).rejects.toThrow(/--confirm=/);
    expect((await backup.countAll(prisma, Prisma)).tables.Patient).toBe(0);
  });

  it('detecta un archivo del respaldo que fue modificado', async () => {
    await seed();
    await backup.exportAll(prisma, Prisma, dir);
    fs.appendFileSync(path.join(dir, 'Patient.ndjson'), '{"id":999}\n');
    await resetDb();
    await expect(backup.importAll(prisma, Prisma, dir, base())).rejects.toThrow(/huella/);
    expect((await backup.countAll(prisma, Prisma)).tables.Patient).toBe(0);
  });

  it('si algo falla a la mitad, no queda nada cargado a medias', async () => {
    await seed();
    await backup.exportAll(prisma, Prisma, dir);
    // Se daña una fila Y se recalcula la huella, para que pase la revisión y falle al insertar
    const file = path.join(dir, 'Payment.ndjson');
    const row = JSON.parse(fs.readFileSync(file, 'utf8').trim());
    row.patientId = 987654; // paciente que no existe
    fs.writeFileSync(file, JSON.stringify(row) + '\n');
    const manifestPath = path.join(dir, 'manifest.json');
    const m = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    m.tables.Payment.sha256 = require('node:crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    fs.writeFileSync(manifestPath, JSON.stringify(m));

    await resetDb();
    await expect(backup.importAll(prisma, Prisma, dir, base())).rejects.toThrow();
    const c = await backup.countAll(prisma, Prisma);
    expect(Object.values(c.tables).every((n) => n === 0)).toBe(true);
  });

  it('exportar no cambia nada en la base', async () => {
    await seed();
    const antes = await backup.countAll(prisma, Prisma);
    await backup.exportAll(prisma, Prisma, dir);
    expect(await backup.countAll(prisma, Prisma)).toEqual(antes);
  });

  it('no mezcla respaldos: se niega a exportar en una carpeta con archivos', async () => {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'algo.txt'), 'x');
    await expect(backup.exportAll(prisma, Prisma, dir)).rejects.toThrow(/ya tiene archivos/);
  });

  it('la línea de comandos funciona completa: counts, export e import', async () => {
    const { execFileSync } = require('node:child_process');
    const script = path.resolve(__dirname_(), '../scripts/backup.js');
    const run = (...args) => execFileSync(process.execPath, [script, ...args], { env: process.env, encoding: 'utf8' });

    await seed();
    expect(run('counts')).toMatch(/Patient\s+1/);
    expect(run('counts')).not.toMatch(/postgres:test/); // no muestra la contraseña

    expect(run('export', dir)).toMatch(/Respaldo listo/);
    await resetDb();
    expect(() => run('import', dir)).toThrow(/--confirm/);                // sin confirmar, se niega
    expect(run('import', dir, `--confirm=${base()}`)).toMatch(/Restauración lista y verificada/);
    expect(await prisma.patient.count()).toBe(1);
  });

  it('las tablas se ordenan de forma que cada una va después de las que necesita', () => {
    const { models, byName } = backup.getModels(Prisma);
    const order = backup.loadOrder(models, byName).map((m) => m.name);
    expect(order.indexOf('Patient')).toBeLessThan(order.indexOf('Quote'));
    expect(order.indexOf('Quote')).toBeLessThan(order.indexOf('QuoteItem'));
    expect(order.indexOf('QuoteItem')).toBeLessThan(order.indexOf('RestockRequest'));
    expect(order.indexOf('QuoteItem')).toBeLessThan(order.indexOf('FollowUp'));
    expect(order).toHaveLength(models.length);
  });
});
