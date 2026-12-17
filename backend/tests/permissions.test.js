import { describe, it, expect, beforeEach } from 'vitest';
import { as, anonymous, createStaff, createPatient, ROLES, useCleanDb } from './helpers.js';

useCleanDb();

const [A, D, R, S] = ROLES; // ADMIN, DENTIST, RECEPTIONIST, ASSISTANT
const ALL = ROLES;

// [método, ruta, roles que SÍ pueden, cuerpo (si hace falta)]
// Esta tabla es la regla oficial de permisos. Si cambias un permiso a propósito, cámbialo aquí también.
const MATRIX = [
  ['GET', '/api/patients', ALL],
  ['GET', '/api/appointments', ALL],
  ['GET', '/api/dashboard/stats', ALL],
  ['GET', '/api/followups', ALL],
  ['GET', '/api/followups/summary', ALL],
  ['GET', '/api/clinic', ALL],
  ['GET', '/api/odontogram/1', [A, D, S]],
  ['GET', '/api/treatments', [A, D, R]],
  ['POST', '/api/treatments', [A, D], { name: 'Prueba', price: 10 }],
  ['PUT', '/api/treatments/999999', [A, D], { reason: 'motivo de prueba', name: 'X' }],
  ['DELETE', '/api/treatments/999999', [A, D], { reason: 'motivo de prueba' }],
  ['GET', '/api/treatments/changes', [A, D]],
  ['POST', '/api/inventory/movements/999999/reverse', [A, D], { reason: 'motivo de prueba' }],
  ['POST', '/api/inventory/items/999999/adjust', [A, D], { newStock: 1, reason: 'motivo de prueba' }],
  ['GET', '/api/quotes', [A, D, R]],
  ['GET', '/api/quotes/products', [A, D, R]],
  ['GET', '/api/finance/summary', [A, R]],
  ['GET', '/api/finance/receivables', [A, R]],
  ['GET', '/api/inventory/items', [A, D, S]],
  ['GET', '/api/inventory/restock', [A, D, S]],
  ['GET', '/api/users', [A]],
  ['GET', '/api/users/audit', [A]],
  ['GET', '/api/records/1', [A, D, S]],
  ['GET', '/api/records/storage', [A]],
  ['POST', '/api/followups/run', [A]],
  ['GET', '/api/patients/deleted', [A, D]],
  ['DELETE', '/api/patients/999999', [A, D]]
];

let staff;
beforeEach(async () => { staff = await createStaff(); });

const send = (token, method, url, body) => {
  const c = as(token);
  if (method === 'GET') return c.get(url);
  if (method === 'DELETE') return c.delete(url, body);
  if (method === 'PUT') return c.put(url, body);
  return c.post(url, body);
};

describe('sin sesión, todo está cerrado', () => {
  for (const [method, url, , body] of MATRIX) {
    it(`${method} ${url} responde 401`, async () => {
      expect((await send(null, method, url, body)).status).toBe(401);
    });
  }
});

describe('permisos por rol', () => {
  for (const [method, url, allowed, body] of MATRIX) {
    for (const role of ROLES) {
      const ok = allowed.includes(role);
      it(`${role} ${ok ? 'SÍ' : 'NO'} puede ${method} ${url}`, async () => {
        const res = await send(staff[role].token, method, url, body);
        if (ok) {
          // Permitido: puede dar 200, 201 o 404 (no hay datos), pero nunca 401 ni 403
          expect([401, 403]).not.toContain(res.status);
          expect(res.status).toBeLessThan(500);
        } else {
          expect(res.status).toBe(403);
        }
      });
    }
  }
});

describe('eliminar y recuperar pacientes', () => {
  it('el odontólogo elimina y recupera; la recepcionista no', async () => {
    const patient = await createPatient();

    const denegado = await as(staff[R].token).delete(`/api/patients/${patient.id}`);
    expect(denegado.status).toBe(403);

    const borrado = await as(staff[D].token).delete(`/api/patients/${patient.id}`);
    expect(borrado.status).toBe(200);

    // Ya no sale en la lista ni se puede abrir
    const lista = await as(staff[R].token).get('/api/patients');
    expect(lista.body.find((p) => p.id === patient.id)).toBeUndefined();
    expect((await as(staff[R].token).get(`/api/patients/${patient.id}/history`)).status).toBe(404);

    // La recepcionista no puede recuperarlo
    expect((await as(staff[R].token).post(`/api/patients/${patient.id}/restore`)).status).toBe(403);

    const vuelto = await as(staff[A].token).post(`/api/patients/${patient.id}/restore`);
    expect(vuelto.status).toBe(200);
    const lista2 = await as(staff[R].token).get('/api/patients');
    expect(lista2.body.find((p) => p.id === patient.id)).toBeDefined();
  });

  it('eliminar dos veces no falla feo: la segunda da 404', async () => {
    const patient = await createPatient();
    expect((await as(staff[A].token).delete(`/api/patients/${patient.id}`)).status).toBe(200);
    expect((await as(staff[A].token).delete(`/api/patients/${patient.id}`)).status).toBe(404);
  });
});

describe('evidencias clínicas y fotos', () => {
  it('todos ven la foto del paciente, pero solo algunos roles ven las evidencias', async () => {
    const patient = await createPatient();
    // Sin foto: 404 (existe la ruta, no hay foto). Nunca 403.
    for (const role of ROLES) {
      expect((await as(staff[role].token).get(`/api/records/${patient.id}/photo`)).status).toBe(404);
    }
    expect((await as(staff[R].token).get(`/api/records/${patient.id}`)).status).toBe(403);
    expect((await as(staff[S].token).get(`/api/records/${patient.id}`)).status).toBe(200);
  });

  it('el asistente puede leer pero no escribir notas ni validar', async () => {
    const patient = await createPatient();
    const nota = await as(staff[D].token).post(`/api/records/${patient.id}/notes`, { type: 'OBSERVATION', text: 'Revisar muela 16' });
    expect(nota.status).toBe(201);
    expect((await as(staff[S].token).post(`/api/records/${patient.id}/notes`, { type: 'OBSERVATION', text: 'x' })).status).toBe(403);
    expect((await as(staff[S].token).post(`/api/records/notes/${nota.body.id}/validate`, { password: 'x' })).status).toBe(403);
  });

  it('una nota validada ya no se puede cambiar ni borrar', async () => {
    const patient = await createPatient();
    const nota = await as(staff[D].token).post(`/api/records/${patient.id}/notes`, { type: 'EVOLUTION', text: 'Evolución normal' });
    const mal = await as(staff[D].token).post(`/api/records/notes/${nota.body.id}/validate`, { password: 'clave-equivocada' });
    expect(mal.status).toBe(400);

    const ok = await as(staff[D].token).post(`/api/records/notes/${nota.body.id}/validate`, { password: 'Clave-de-prueba-123' });
    expect(ok.status).toBe(200);
    expect(ok.body.intact).toBe(true);

    expect((await as(staff[D].token).put(`/api/records/notes/${nota.body.id}`, { text: 'cambio' })).status).toBe(409);
    expect((await as(staff[D].token).delete(`/api/records/notes/${nota.body.id}`)).status).toBe(409);
  });
});

describe('auditoría', () => {
  it('registra quién creó algo, sin guardar el contenido', async () => {
    await as(staff[A].token).post('/api/treatments', { name: 'Auditada', price: 50 });
    await new Promise((r) => setTimeout(r, 300)); // la auditoría se guarda justo después de responder
    const res = await as(staff[A].token).get('/api/users/audit');
    expect(res.status).toBe(200);
    const fila = res.body.find((l) => l.entity === 'treatments' && l.action === 'CREAR');
    expect(fila).toBeDefined();
    expect(fila.role).toBe('ADMIN');
    expect(JSON.stringify(fila)).not.toContain('Auditada'); // el contenido no se guarda
  });
});
