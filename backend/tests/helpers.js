// Ayudas compartidas por las pruebas.
// El servidor usa "require" (CommonJS). Se carga con createRequire para que sea el mismo
// codigo que corre en produccion, sin que Vitest lo transforme.
import { createRequire } from 'node:module';
import { afterAll, beforeEach } from 'vitest';
import request from 'supertest';

const require = createRequire(import.meta.url);

export const app = require('../src/app');
export const prisma = require('../src/prisma');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

export const ROLES = ['ADMIN', 'DENTIST', 'RECEPTIONIST', 'ASSISTANT'];
export const PASSWORD = 'Clave-de-prueba-123';

// Vacia todas las tablas. Se niega a hacerlo si la base no es de pruebas.
export async function resetDb() {
  const [{ current_database: db }] = await prisma.$queryRaw`SELECT current_database()`;
  if (!/test/i.test(db)) throw new Error(`resetDb cancelado: la base "${db}" no parece de pruebas.`);
  const tables = await prisma.$queryRaw`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (tables.length) {
    const list = tables.map((t) => `"${t.tablename}"`).join(', ');
    await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${list} RESTART IDENTITY CASCADE`);
  }
}

// Llamar una vez arriba de cada archivo: limpia la base antes de cada prueba y cierra la conexion al final
export function useCleanDb() {
  beforeEach(resetDb);
  afterAll(async () => { await prisma.$disconnect(); });
}

export async function createUser({ role = 'ADMIN', email, password = PASSWORD, active = true, name } = {}) {
  const mail = email || `${role.toLowerCase()}@prueba.com`;
  return prisma.user.create({
    data: { email: mail, name: name || `Usuario ${role}`, role, active, password: await bcrypt.hash(password, 4) }
  });
}

export const tokenFor = (user) => jwt.sign({ id: user.id, email: user.email, role: user.role }, process.env.JWT_SECRET, { expiresIn: '1h' });

// Un usuario de cada rol, con su token: { ADMIN: { user, token }, ... }
export async function createStaff() {
  const out = {};
  for (const role of ROLES) {
    const user = await createUser({ role });
    out[role] = { user, token: tokenFor(user) };
  }
  return out;
}

// as(token).get('/api/...') -> peticion con sesion
export const as = (token) => {
  const withAuth = (req) => (token ? req.set('Authorization', `Bearer ${token}`) : req);
  return {
    get: (url) => withAuth(request(app).get(url)),
    post: (url, body) => withAuth(request(app).post(url)).send(body ?? {}),
    put: (url, body) => withAuth(request(app).put(url)).send(body ?? {}),
    delete: (url, body) => withAuth(request(app).delete(url)).send(body ?? {})
  };
};

export const anonymous = () => as(null);

export const createPatient = (data = {}) =>
  prisma.patient.create({ data: { firstName: 'Ana', lastName: 'Lopez', phone: '55550000', ...data } });

export const createTreatment = (data = {}) =>
  prisma.treatment.create({ data: { name: `Limpieza ${Math.random().toString(36).slice(2, 7)}`, price: 100, ...data } });

export const createProduct = (data = {}) =>
  prisma.inventoryItem.create({
    data: { name: `Producto ${Math.random().toString(36).slice(2, 7)}`, unit: 'unidad', stock: 5, minStock: 1, salePrice: 45, ...data }
  });

// Crea un presupuesto por la API y, si se pide, cambia su estado
export async function createQuote(token, patientId, items, status = 'ACCEPTED') {
  const res = await as(token).post('/api/quotes', { patientId, items });
  if (res.status !== 201) throw new Error(`No se pudo crear el presupuesto: ${res.status} ${JSON.stringify(res.body)}`);
  if (status !== 'DRAFT') {
    const st = await as(token).put(`/api/quotes/${res.body.id}/status`, { status });
    if (st.status !== 200) throw new Error(`No se pudo cambiar el estado: ${st.status}`);
  }
  return res.body;
}
