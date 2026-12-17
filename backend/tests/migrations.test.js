import { describe, it, expect, afterAll } from 'vitest';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prisma } from './helpers.js';

const require = createRequire(import.meta.url);
const backendDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const prismaCli = require.resolve('prisma/build/index.js');

afterAll(async () => { await prisma.$disconnect(); });

describe('migraciones de Prisma', () => {
  it('la migración inicial se aplicó a la base de pruebas', async () => {
    const rows = await prisma.$queryRaw`SELECT migration_name, finished_at FROM _prisma_migrations ORDER BY started_at`;
    expect(rows.map((r) => r.migration_name)).toContain('0_init');
    expect(rows.every((r) => r.finished_at)).toBe(true);
  });

  it('las migraciones reproducen EXACTAMENTE schema.prisma (si falla, falta una migración)', () => {
    // --exit-code: sale con 0 si no hay diferencias, 2 si las hay
    let output = '';
    let code = 0;
    try {
      output = execFileSync(
        process.execPath,
        [prismaCli, 'migrate', 'diff', '--from-url', process.env.DATABASE_URL, '--to-schema-datamodel', 'prisma/schema.prisma', '--exit-code'],
        { cwd: backendDir, encoding: 'utf8', stdio: 'pipe' }
      );
    } catch (err) {
      code = err.status;
      output = String(err.stdout || '') + String(err.stderr || '');
    }
    expect(code, `Hay diferencias entre las migraciones y schema.prisma:\n${output}`).toBe(0);
  });
});
