import { describe, it, expect } from 'vitest';
import { as, anonymous, createUser, createStaff, tokenFor, prisma, useCleanDb, PASSWORD } from './helpers.js';

useCleanDb();

describe('estado del servidor', () => {
  it('/health responde', async () => {
    const res = await anonymous().get('/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it('una ruta que no existe responde 404 en JSON', async () => {
    const res = await anonymous().get('/api/no-existe');
    expect(res.status).toBe(404);
    expect(res.body.error).toBeTruthy();
  });
});

describe('login', () => {
  it('entra con correo y contraseña correctos y no devuelve la contraseña', async () => {
    await createUser({ role: 'DENTIST', email: 'doc@clinica.com' });
    const res = await anonymous().post('/api/auth/login', { email: 'doc@clinica.com', password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.user).toMatchObject({ role: 'DENTIST' });
    expect(JSON.stringify(res.body)).not.toContain('password');
  });

  it('acepta el correo con mayúsculas y espacios', async () => {
    await createUser({ email: 'admin@clinica.com' });
    const res = await anonymous().post('/api/auth/login', { email: '  ADMIN@Clinica.com ', password: PASSWORD });
    expect(res.status).toBe(200);
  });

  it('rechaza una contraseña incorrecta', async () => {
    await createUser({ email: 'a@clinica.com' });
    const res = await anonymous().post('/api/auth/login', { email: 'a@clinica.com', password: 'otra-clave' });
    expect(res.status).toBe(401);
    expect(res.body.token).toBeUndefined();
  });

  it('da el mismo mensaje si el correo no existe (no revela quién tiene cuenta)', async () => {
    await createUser({ email: 'existe@clinica.com' });
    const mal = await anonymous().post('/api/auth/login', { email: 'existe@clinica.com', password: 'x' });
    const noExiste = await anonymous().post('/api/auth/login', { email: 'nadie@clinica.com', password: 'x' });
    expect(noExiste.status).toBe(401);
    expect(noExiste.body.error).toBe(mal.body.error);
  });

  it('no deja entrar a un usuario desactivado', async () => {
    await createUser({ email: 'baja@clinica.com', active: false });
    const res = await anonymous().post('/api/auth/login', { email: 'baja@clinica.com', password: PASSWORD });
    expect(res.status).toBe(401);
  });

  it('no se rompe si faltan los datos', async () => {
    const res = await anonymous().post('/api/auth/login', {});
    expect(res.status).toBe(401);
  });

  it('bloquea después de 5 intentos fallidos del mismo correo (429)', async () => {
    await createUser({ email: 'fuerza@clinica.com' });
    const statuses = [];
    for (let i = 0; i < 6; i++) {
      const r = await anonymous().post('/api/auth/login', { email: 'fuerza@clinica.com', password: `mal-${i}` });
      statuses.push(r.status);
    }
    expect(statuses.slice(0, 5)).toEqual([401, 401, 401, 401, 401]);
    expect(statuses[5]).toBe(429);
  });
});

describe('sesión', () => {
  it('sin token responde 401', async () => {
    expect((await anonymous().get('/api/patients')).status).toBe(401);
  });

  it('con un token inventado responde 401', async () => {
    expect((await as('esto.no.es.un.token').get('/api/patients')).status).toBe(401);
  });

  it('un token firmado con otra clave responde 401', async () => {
    const jwt = (await import('node:module')).createRequire(import.meta.url)('jsonwebtoken');
    const user = await createUser();
    const falso = jwt.sign({ id: user.id, role: 'ADMIN' }, 'otra-clave-distinta-0123456789');
    expect((await as(falso).get('/api/patients')).status).toBe(401);
  });

  it('desactivar a un usuario corta su sesión al instante', async () => {
    const user = await createUser({ role: 'RECEPTIONIST' });
    const token = tokenFor(user);
    expect((await as(token).get('/api/patients')).status).toBe(200);
    await prisma.user.update({ where: { id: user.id }, data: { active: false } });
    expect((await as(token).get('/api/patients')).status).toBe(401);
  });

  it('cambiar el rol de un usuario se aplica al instante, sin volver a entrar', async () => {
    const user = await createUser({ role: 'ADMIN' });
    const token = tokenFor(user); // el token sigue diciendo ADMIN
    expect((await as(token).get('/api/users')).status).toBe(200);
    await prisma.user.update({ where: { id: user.id }, data: { role: 'ASSISTANT' } });
    expect((await as(token).get('/api/users')).status).toBe(403);
  });
});

describe('registro del primer administrador', () => {
  it('con la base vacía crea un ADMIN, aunque pidan otro rol', async () => {
    const res = await anonymous().post('/api/auth/register', {
      name: 'Primera', email: 'primera@clinica.com', password: 'una-clave-larga', role: 'ASSISTANT'
    });
    expect(res.status).toBe(200);
    expect(res.body.role).toBe('ADMIN');
    expect(res.body.password).toBeUndefined();
  });

  it('se cierra cuando ya existe un usuario', async () => {
    await createUser({ email: 'ya@clinica.com' });
    const res = await anonymous().post('/api/auth/register', {
      name: 'Intruso', email: 'intruso@clinica.com', password: 'una-clave-larga'
    });
    expect(res.status).toBe(403);
    expect(await prisma.user.count()).toBe(1);
  });

  it('exige contraseña de 8 caracteres o más', async () => {
    const res = await anonymous().post('/api/auth/register', { name: 'X', email: 'x@clinica.com', password: '123' });
    expect(res.status).toBe(400);
    expect(await prisma.user.count()).toBe(0);
  });
});

describe('usuarios (solo administrador)', () => {
  it('crea un usuario con contraseña guardada cifrada', async () => {
    const staff = await createStaff();
    const res = await as(staff.ADMIN.token).post('/api/users', {
      name: 'Nueva', email: 'Nueva@Clinica.com', password: 'otra-clave-larga', role: 'RECEPTIONIST'
    });
    expect(res.status).toBe(201);
    expect(res.body.password).toBeUndefined();
    const saved = await prisma.user.findUnique({ where: { email: 'nueva@clinica.com' } });
    expect(saved.password).not.toBe('otra-clave-larga');
    expect(saved.password.startsWith('$2')).toBe(true);
  });

  it('no deja crear dos usuarios con el mismo correo', async () => {
    const staff = await createStaff();
    const body = { name: 'Dup', email: 'dup@clinica.com', password: 'otra-clave-larga', role: 'ASSISTANT' };
    expect((await as(staff.ADMIN.token).post('/api/users', body)).status).toBe(201);
    expect((await as(staff.ADMIN.token).post('/api/users', body)).status).toBe(400);
  });

  it('el administrador no puede quitarse su propio acceso', async () => {
    const staff = await createStaff();
    const id = staff.ADMIN.user.id;
    expect((await as(staff.ADMIN.token).put(`/api/users/${id}`, { active: false })).status).toBe(400);
    expect((await as(staff.ADMIN.token).put(`/api/users/${id}`, { role: 'ASSISTANT' })).status).toBe(400);
  });
});
