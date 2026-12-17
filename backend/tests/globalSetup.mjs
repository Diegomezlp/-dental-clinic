// Prepara la base de datos de PRUEBAS antes de correr los tests.
//
// - Si existe TEST_DATABASE_URL (por ejemplo en GitHub Actions), usa esa base.
// - Si no existe, levanta un PostgreSQL temporal y descartable en tu computadora (embedded-postgres).
//
// Seguridad: se niega a trabajar con una base que no sea local o cuyo nombre no contenga "test".
// Asi es imposible que una prueba borre datos de produccion.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

let embedded = null;
let dataDir = null;

export function assertSafeTestUrl(urlText) {
  let u;
  try { u = new URL(urlText); } catch { throw new Error('TEST_DATABASE_URL no es una direccion valida.'); }
  const dbName = decodeURIComponent(u.pathname.replace(/^\//, ''));
  const isLocal = ['localhost', '127.0.0.1', '[::1]', '::1'].includes(u.hostname);
  if (!isLocal || !/test/i.test(dbName)) {
    throw new Error(
      `Por seguridad, las pruebas solo corren en una base LOCAL cuyo nombre contenga "test". ` +
      `Recibido: servidor "${u.hostname}", base "${dbName}".`
    );
  }
  if (process.env.DATABASE_URL && process.env.DATABASE_URL === urlText) {
    throw new Error('TEST_DATABASE_URL es igual a DATABASE_URL. Se cancela para no tocar datos reales.');
  }
}

export async function setup() {
  let url = process.env.TEST_DATABASE_URL;

  if (!url) {
    const { default: EmbeddedPostgres } = await import('embedded-postgres');
    dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dental-pg-'));
    const port = 54330 + Math.floor(Math.random() * 400);
    embedded = new EmbeddedPostgres({
      databaseDir: dataDir,
      user: 'postgres',
      password: 'test',
      port,
      persistent: false,
      // Texto en UTF-8, igual que PostgreSQL en Render y en GitHub. Sin esto, en Windows la base nace
      // en WIN1252 y no guarda simbolos como "→" (las pruebas fallaban por eso, no el sistema).
      initdbFlags: ['--encoding=UTF8', '--locale=C'],
      // Sin mensajes del servidor de pruebas (tapan los resultados). Poner VERBOSE_PG=1 para verlos.
      onLog: process.env.VERBOSE_PG ? console.log : () => {},
      onError: process.env.VERBOSE_PG ? console.error : () => {}
    });
    await embedded.initialise();
    await embedded.start();
    await embedded.createDatabase('dental_test');
    url = `postgresql://postgres:test@localhost:${port}/dental_test`;
  }

  assertSafeTestUrl(url);
  // Los tests leen esta variable. La DATABASE_URL real (si existe) queda reemplazada solo en este proceso.
  process.env.DATABASE_URL = url;

  // Las tablas se crean con las MIGRACIONES. Asi tambien se prueba que las migraciones reproducen el esquema.
  const prismaCli = require.resolve('prisma/build/index.js');
  try {
    execFileSync(process.execPath, [prismaCli, 'migrate', 'deploy'], {
      cwd: backendDir,
      env: { ...process.env, DATABASE_URL: url },
      stdio: 'pipe'
    });
  } catch (err) {
    throw new Error('No se pudieron aplicar las migraciones a la base de pruebas:\n' + (err.stdout || '') + (err.stderr || ''));
  }
}

export async function teardown() {
  if (embedded) {
    try { await embedded.stop(); } catch { /* ya estaba apagada */ }
    try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* se limpia solo despues */ }
  }
}
