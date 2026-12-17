#!/usr/bin/env node
/*
 * Respaldo y restauracion de DentalSys SIN instalar PostgreSQL.
 *
 *   node scripts/backup.js counts                          Cuenta filas y suma montos (solo lee)
 *   node scripts/backup.js export <carpeta>                Guarda toda la base en archivos (solo lee)
 *   node scripts/backup.js import <carpeta> --confirm=<base>   Carga un respaldo en una base VACIA
 *
 * Usa la variable DATABASE_URL (o el archivo .env). Nunca muestra la contrasena.
 *
 * Seguridad:
 *  - "counts" y "export" corren en una transaccion de SOLO LECTURA: no pueden cambiar nada.
 *  - "import" se niega si la base de destino tiene datos, y pide escribir el nombre de la base.
 *  - Cada archivo del respaldo lleva una huella (sha256) que se revisa al restaurar.
 *
 * El respaldo contiene datos de pacientes. Guardalo en un lugar privado. No lo subas a GitHub.
 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const FORMAT = 1;
const PAGE = 200;               // filas por lectura
const MAX_BATCH_BYTES = 12e6;   // maximo aproximado por insercion al restaurar

const lowerFirst = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const q = (s) => `"${String(s).replace(/"/g, '""')}"`;

// ---------- Modelo de datos (sale del propio esquema de Prisma) ----------

function getModels(Prisma) {
  const models = Prisma.dmmf.datamodel.models;
  const byName = Object.fromEntries(models.map((m) => [m.name, m]));
  return { models, byName };
}

// Las tablas se cargan en orden: primero las que no dependen de otras
function loadOrder(models, byName) {
  const deps = new Map(models.map((m) => [
    m.name,
    new Set(m.fields.filter((f) => f.kind === 'object' && f.relationFromFields?.length && f.type !== m.name).map((f) => f.type))
  ]));
  const done = new Set();
  const out = [];
  while (out.length < models.length) {
    const ready = models.filter((m) => !done.has(m.name) && [...deps.get(m.name)].every((d) => done.has(d)));
    if (ready.length === 0) throw new Error('Hay una dependencia circular entre tablas; no se puede ordenar la carga.');
    for (const m of ready) { done.add(m.name); out.push(m); }
  }
  return out.map((m) => byName[m.name]);
}

const tableOf = (model) => model.dbName || model.name;
const scalarFields = (model) => model.fields.filter((f) => f.kind === 'scalar' || f.kind === 'enum');

// Fila de la base -> texto seguro (JSON)
function encodeRow(model, row) {
  const out = {};
  for (const f of scalarFields(model)) {
    const v = row[f.name];
    if (v === null || v === undefined) out[f.name] = null;
    else if (f.type === 'Bytes') out[f.name] = Buffer.from(v).toString('base64');
    else if (f.type === 'DateTime') out[f.name] = v.toISOString();
    else if (f.type === 'BigInt') out[f.name] = v.toString();
    else if (f.type === 'Decimal') out[f.name] = v.toString();
    else out[f.name] = v;
  }
  return out;
}

// Texto (JSON) -> fila lista para Prisma
function decodeRow(model, obj) {
  const out = {};
  for (const f of scalarFields(model)) {
    const v = obj[f.name];
    if (v === null || v === undefined) out[f.name] = null;
    else if (f.type === 'Bytes') out[f.name] = Buffer.from(v, 'base64');
    else if (f.type === 'DateTime') out[f.name] = new Date(v);
    else if (f.type === 'BigInt') out[f.name] = BigInt(v);
    else out[f.name] = v;
  }
  return out;
}

const sha256File = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

// Nombre de la base y servidor, sin usuario ni contrasena
function describeTarget(urlText = process.env.DATABASE_URL) {
  try {
    const u = new URL(urlText);
    return { host: u.hostname, database: decodeURIComponent(u.pathname.replace(/^\//, '')) };
  } catch {
    return { host: '?', database: '?' };
  }
}

// ---------- counts ----------

async function countAll(prisma, Prisma) {
  const { models } = getModels(Prisma);
  const result = { tables: {}, sums: {} };
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    for (const m of models) {
      const [{ n }] = await tx.$queryRawUnsafe(`SELECT COUNT(*)::int AS n FROM ${q(tableOf(m))}`);
      result.tables[m.name] = n;
      // Suma de los campos de dinero y de existencias: sirve para comparar antes y despues de restaurar
      for (const f of m.fields.filter((x) => x.type === 'Float' || x.type === 'Decimal')) {
        const [{ s }] = await tx.$queryRawUnsafe(`SELECT COALESCE(SUM(${q(f.name)}), 0)::float8 AS s FROM ${q(tableOf(m))}`);
        result.sums[`${m.name}.${f.name}`] = Math.round(s * 100) / 100;
      }
      if (m.name === 'InventoryItem') {
        const [{ s }] = await tx.$queryRawUnsafe(`SELECT COALESCE(SUM("stock"), 0)::int AS s FROM ${q(tableOf(m))}`);
        result.sums['InventoryItem.stock'] = s;
      }
    }
  }, { timeout: 120000 });
  return result;
}

// ---------- export ----------

async function exportAll(prisma, Prisma, dir) {
  const { models } = getModels(Prisma);
  if (fs.existsSync(dir) && fs.readdirSync(dir).length) {
    throw new Error(`La carpeta "${dir}" ya tiene archivos. Usa una carpeta nueva para no mezclar respaldos.`);
  }
  fs.mkdirSync(dir, { recursive: true });

  const manifest = { format: FORMAT, createdAt: new Date().toISOString(), source: describeTarget(), tables: {} };

  await prisma.$transaction(async (tx) => {
    // Una sola "foto" consistente de toda la base, y sin poder escribir
    await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
    for (const m of models) {
      const file = path.join(dir, `${m.name}.ndjson`);
      fs.writeFileSync(file, '');
      const delegate = tx[lowerFirst(m.name)];
      let cursor = 0;
      let count = 0;
      for (;;) {
        const rows = await delegate.findMany({ where: { id: { gt: cursor } }, orderBy: { id: 'asc' }, take: PAGE });
        if (rows.length === 0) break;
        fs.appendFileSync(file, rows.map((r) => JSON.stringify(encodeRow(m, r))).join('\n') + '\n');
        count += rows.length;
        cursor = rows[rows.length - 1].id;
      }
      manifest.tables[m.name] = { rows: count, sha256: sha256File(file) };
    }
  }, { timeout: 30 * 60 * 1000, maxWait: 15000 });

  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
  return manifest;
}

// ---------- import ----------

async function importAll(prisma, Prisma, dir, confirm) {
  const manifestPath = path.join(dir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) throw new Error(`No encuentro manifest.json en "${dir}". ¿Es una carpeta de respaldo?`);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (manifest.format !== FORMAT) throw new Error(`Formato de respaldo ${manifest.format} no compatible.`);

  const target = describeTarget();
  if (confirm !== target.database) {
    throw new Error(
      `Por seguridad escribe el nombre de la base de destino: --confirm=${target.database}\n` +
      `Destino actual: servidor "${target.host}", base "${target.database}".`
    );
  }

  const { models, byName } = getModels(Prisma);
  const order = loadOrder(models, byName);

  // 1) Los archivos deben estar completos y sin cambios
  for (const m of order) {
    const info = manifest.tables[m.name];
    if (!info) throw new Error(`El respaldo no trae la tabla ${m.name}.`);
    const file = path.join(dir, `${m.name}.ndjson`);
    if (!fs.existsSync(file)) throw new Error(`Falta el archivo ${m.name}.ndjson.`);
    if (sha256File(file) !== info.sha256) throw new Error(`El archivo ${m.name}.ndjson cambió o está dañado (la huella no coincide).`);
  }

  // 2) La base de destino debe estar vacia
  for (const m of order) {
    const [{ n }] = await prisma.$queryRawUnsafe(`SELECT COUNT(*)::int AS n FROM ${q(tableOf(m))}`);
    if (n > 0) throw new Error(`La base de destino NO está vacía (${m.name} tiene ${n} filas). Se cancela sin tocar nada.`);
  }

  // 3) Todo en una sola transaccion: o se carga todo, o no se carga nada
  await prisma.$transaction(async (tx) => {
    for (const m of order) {
      const file = path.join(dir, `${m.name}.ndjson`);
      const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
      let batch = [];
      let bytes = 0;
      const flush = async () => {
        if (batch.length) await tx[lowerFirst(m.name)].createMany({ data: batch });
        batch = [];
        bytes = 0;
      };
      for (const line of lines) {
        batch.push(decodeRow(m, JSON.parse(line)));
        bytes += line.length;
        if (bytes >= MAX_BATCH_BYTES || batch.length >= 500) await flush();
      }
      await flush();

      // Los numeros automaticos (id) siguen despues del ultimo que habia
      const idField = m.fields.find((f) => f.name === 'id' && f.hasDefaultValue);
      if (idField) {
        await tx.$executeRawUnsafe(
          // El nombre va entre comillas dobles porque las tablas empiezan con mayuscula ("User")
          `SELECT setval(pg_get_serial_sequence('${q(tableOf(m)).replace(/'/g, "''")}'::text, 'id'), ` +
          `GREATEST(COALESCE((SELECT MAX("id") FROM ${q(tableOf(m))}), 0), 1), ` +
          `(SELECT COUNT(*) > 0 FROM ${q(tableOf(m))}))`
        );
      }
    }
  }, { timeout: 60 * 60 * 1000, maxWait: 15000 });

  // 4) Comprobacion final
  const after = await countAll(prisma, Prisma);
  const problems = order
    .filter((m) => after.tables[m.name] !== manifest.tables[m.name].rows)
    .map((m) => `${m.name}: respaldo ${manifest.tables[m.name].rows}, base ${after.tables[m.name]}`);
  if (problems.length) throw new Error('Los conteos no coinciden después de restaurar:\n' + problems.join('\n'));
  return after;
}

module.exports = { countAll, exportAll, importAll, describeTarget, loadOrder, getModels };

// ---------- linea de comandos ----------

async function main() {
  require('dotenv').config({ path: path.resolve(__dirname, '..', '.env') });
  if (!process.env.DATABASE_URL) throw new Error('Falta DATABASE_URL (en el entorno o en backend/.env).');

  const [cmd, arg, ...rest] = process.argv.slice(2);
  const flags = Object.fromEntries(
    [arg, ...rest].filter((x) => x && x.startsWith('--')).map((x) => { const [k, v] = x.replace(/^--/, '').split('='); return [k, v ?? true]; })
  );
  const { Prisma } = require('@prisma/client');
  const prisma = require('../src/prisma');
  const target = describeTarget();
  console.log(`Base: servidor "${target.host}", nombre "${target.database}"`);

  try {
    if (cmd === 'counts') {
      const r = await countAll(prisma, Prisma);
      console.log('\nFilas por tabla:');
      for (const [t, n] of Object.entries(r.tables)) console.log(`  ${t.padEnd(16)} ${n}`);
      console.log('\nSumas (para comparar antes y después de restaurar):');
      for (const [k, v] of Object.entries(r.sums)) console.log(`  ${k.padEnd(28)} ${v}`);
    } else if (cmd === 'export' && arg && !arg.startsWith('--')) {
      const m = await exportAll(prisma, Prisma, path.resolve(arg));
      const total = Object.values(m.tables).reduce((s, t) => s + t.rows, 0);
      console.log(`\nRespaldo listo en ${path.resolve(arg)}\n  ${Object.keys(m.tables).length} tablas, ${total} filas.`);
      console.log('Guárdalo en un lugar privado: trae datos de pacientes.');
    } else if (cmd === 'import' && arg && !arg.startsWith('--')) {
      const after = await importAll(prisma, Prisma, path.resolve(arg), flags.confirm);
      const total = Object.values(after.tables).reduce((s, n) => s + n, 0);
      console.log(`\nRestauración lista y verificada: ${total} filas.`);
    } else {
      console.log('Uso:\n  node scripts/backup.js counts\n  node scripts/backup.js export <carpeta-nueva>\n  node scripts/backup.js import <carpeta> --confirm=<nombre-de-la-base>');
      process.exitCode = 1;
    }
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error('\nERROR: ' + err.message);
    process.exit(1);
  });
}
