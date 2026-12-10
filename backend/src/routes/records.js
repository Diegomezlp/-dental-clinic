const express = require('express');
const router = express.Router();
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const prisma = require('../prisma');
const { dayRange } = require('../time');
const { validateLimiter } = require('../middleware/rateLimit');

// Quien puede hacer que (el rol de cada persona viene de auth)
const EVIDENCE = ['ADMIN', 'DENTIST', 'ASSISTANT']; // ven y suben fotos, radiografias y documentos
const CLINICAL = ['ADMIN', 'DENTIST'];              // escriben notas, validan y borran

const only = (roles) => (req, res, next) =>
  roles.includes(req.user.role) ? next() : res.status(403).json({ error: 'No tienes permiso para esta acción' });

const CATEGORIES = ['INTRAORAL', 'XRAY', 'DOCUMENT'];
const NOTE_TYPES = ['EVOLUTION', 'OBSERVATION'];
const MAX_IMAGE = 6 * 1024 * 1024;
const MAX_PDF = 8 * 1024 * 1024;
const MAX_THUMB = 200 * 1024;
const LIMIT_BYTES = (parseInt(process.env.STORAGE_LIMIT_MB) || 1024) * 1024 * 1024;

// Se mira el contenido real del archivo, no lo que diga el navegador
function detectType(buf) {
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length > 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  if (buf.length > 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-') return 'application/pdf';
  return null;
}

function decode(value) {
  if (typeof value !== 'string' || value.length === 0) return null;
  const b64 = value.includes(',') ? value.split(',')[1] : value;
  const buf = Buffer.from(b64, 'base64');
  return buf.length ? buf : null;
}

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const id = (req, name = 'id') => parseInt(req.params[name]);
const cleanText = (v, max) => (v === undefined || v === null || String(v).trim() === '' ? null : String(v).trim().slice(0, max));

// Lo que se devuelve de un archivo: nunca el contenido
const fileMeta = {
  id: true, patientId: true, category: true, filename: true, mimeType: true, size: true,
  note: true, takenAt: true, uploadedByName: true, sha256: true,
  validatedAt: true, validatedByName: true, createdAt: true
};

// Huella del contenido de una nota
const noteHash = (n) =>
  sha(Buffer.from(`${n.id}|${n.patientId}|${n.type}|${n.createdAt.toISOString()}|${n.text}`));

const noteOut = (n) => ({
  ...n,
  // Si alguien cambio el texto despues de validarlo (por ejemplo directo en la base), se nota
  intact: n.validatedAt ? n.sha256 === noteHash(n) : null
});

// Pide la contraseña de quien esta usando el sistema para validar
async function passwordOk(req, res) {
  const pw = String(req.body.password || '');
  const u = await prisma.user.findUnique({ where: { id: req.user.id }, select: { password: true } });
  if (!u || !pw || !(await bcrypt.compare(pw, u.password))) {
    res.status(400).json({ error: 'Contraseña incorrecta' });
    return false;
  }
  return true;
}

async function patientExists(patientId) {
  if (isNaN(patientId)) return false;
  const p = await prisma.patient.findUnique({ where: { id: patientId }, select: { id: true, deletedAt: true } });
  return Boolean(p && !p.deletedAt);
}

// ---------- Espacio usado (solo ADMIN) ----------

// GET /api/records/storage
router.get('/storage', only(['ADMIN']), async (req, res) => {
  try {
    const r = await prisma.patientFile.aggregate({ _sum: { size: true }, _count: true });
    res.json({ usedBytes: r._sum.size || 0, files: r._count, limitBytes: LIMIT_BYTES });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---------- Foto del paciente (todos los roles) ----------

// GET /api/records/:patientId/photo?thumb=1
router.get('/:patientId/photo', async (req, res) => {
  try {
    const f = await prisma.patientFile.findFirst({
      where: { patientId: id(req, 'patientId'), category: 'PROFILE', deletedAt: null },
      orderBy: { createdAt: 'desc' }
    });
    if (!f) return res.status(404).json({ error: 'Sin foto' });
    const body = req.query.thumb && f.thumb ? f.thumb : f.data;
    res.set({ 'Content-Type': f.mimeType, 'Cache-Control': 'private, no-store' });
    res.send(Buffer.from(body));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/records/:patientId/photo  { data, thumb }   (base64)
router.put('/:patientId/photo', async (req, res) => {
  try {
    const patientId = id(req, 'patientId');
    if (!(await patientExists(patientId))) return res.status(404).json({ error: 'Paciente no encontrado' });

    const data = decode(req.body.data);
    const thumb = decode(req.body.thumb);
    if (!data || !detectType(data)?.startsWith('image/')) return res.status(400).json({ error: 'La foto no es una imagen válida' });
    if (data.length > MAX_IMAGE) return res.status(400).json({ error: 'La foto es muy pesada (máximo 6 MB)' });
    if (thumb && (!detectType(thumb)?.startsWith('image/') || thumb.length > MAX_THUMB)) {
      return res.status(400).json({ error: 'La miniatura no es válida' });
    }

    // La foto de perfil no es evidencia clinica: la nueva reemplaza a la anterior
    await prisma.$transaction([
      prisma.patientFile.deleteMany({ where: { patientId, category: 'PROFILE' } }),
      prisma.patientFile.create({
        data: {
          patientId, category: 'PROFILE', filename: 'foto-perfil', mimeType: detectType(data),
          size: data.length, data, thumb, sha256: sha(data),
          uploadedById: req.user.id, uploadedByName: req.user.name
        }
      })
    ]);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// DELETE /api/records/:patientId/photo
router.delete('/:patientId/photo', async (req, res) => {
  try {
    await prisma.patientFile.deleteMany({ where: { patientId: id(req, 'patientId'), category: 'PROFILE' } });
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ---------- Archivos (ADMIN, DENTIST, ASSISTANT) ----------

// GET /api/records/files/:id?thumb=1
router.get('/files/:id', only(EVIDENCE), async (req, res) => {
  try {
    const f = await prisma.patientFile.findFirst({
      where: { id: id(req), deletedAt: null, category: { in: CATEGORIES } }
    });
    if (!f) return res.status(404).json({ error: 'Archivo no encontrado' });
    const useThumb = req.query.thumb && f.thumb;
    res.set({
      'Content-Type': useThumb ? 'image/jpeg' : f.mimeType,
      'Content-Disposition': `inline; filename="${encodeURIComponent(f.filename)}"`,
      'Cache-Control': 'private, no-store'
    });
    res.send(Buffer.from(useThumb ? f.thumb : f.data));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/records/files/:id  { note?, takenAt? }  (solo si no esta validado)
router.put('/files/:id', only(EVIDENCE), async (req, res) => {
  try {
    const f = await prisma.patientFile.findFirst({ where: { id: id(req), deletedAt: null }, select: { validatedAt: true } });
    if (!f) return res.status(404).json({ error: 'Archivo no encontrado' });
    if (f.validatedAt) return res.status(409).json({ error: 'Este archivo ya está validado y no se puede cambiar' });

    const data = {};
    if (req.body.note !== undefined) data.note = cleanText(req.body.note, 500);
    if (req.body.takenAt !== undefined) {
      const r = req.body.takenAt ? dayRange(req.body.takenAt) : null;
      if (req.body.takenAt && !r) return res.status(400).json({ error: 'Fecha no válida' });
      data.takenAt = r ? r.start : null;
    }
    res.json(await prisma.patientFile.update({ where: { id: id(req) }, data, select: fileMeta }));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// POST /api/records/files/:id/validate  { password }
router.post('/files/:id/validate', only(CLINICAL), validateLimiter, async (req, res) => {
  try {
    if (!(await passwordOk(req, res))) return;
    const r = await prisma.patientFile.updateMany({
      where: { id: id(req), deletedAt: null, validatedAt: null },
      data: { validatedAt: new Date(), validatedById: req.user.id, validatedByName: req.user.name }
    });
    if (r.count === 0) return res.status(409).json({ error: 'Este archivo ya estaba validado o no existe' });
    res.json(await prisma.patientFile.findUnique({ where: { id: id(req) }, select: fileMeta }));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// DELETE /api/records/files/:id   (se oculta; no se borra del todo. Un archivo validado no se puede quitar)
router.delete('/files/:id', only(CLINICAL), async (req, res) => {
  try {
    const r = await prisma.patientFile.updateMany({
      where: { id: id(req), deletedAt: null, validatedAt: null, category: { in: CATEGORIES } },
      data: { deletedAt: new Date(), deletedByName: req.user.name }
    });
    if (r.count === 0) return res.status(409).json({ error: 'No se puede quitar: ya está validado o no existe' });
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ---------- Notas (ver: EVIDENCE; escribir y validar: CLINICAL) ----------

// PUT /api/records/notes/:id  { text }   (solo si no esta validada; la escribio esa persona o es ADMIN)
router.put('/notes/:id', only(CLINICAL), async (req, res) => {
  try {
    const n = await prisma.clinicalNote.findUnique({ where: { id: id(req) } });
    if (!n) return res.status(404).json({ error: 'Nota no encontrada' });
    if (n.validatedAt) return res.status(409).json({ error: 'Esta nota ya está validada. Escribe una nota nueva.' });
    if (n.authorId !== req.user.id && req.user.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Solo quien la escribió puede cambiarla' });
    }
    const text = cleanText(req.body.text, 5000);
    if (!text) return res.status(400).json({ error: 'El texto es requerido' });
    res.json(noteOut(await prisma.clinicalNote.update({ where: { id: n.id }, data: { text } })));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// DELETE /api/records/notes/:id   (solo si no esta validada)
router.delete('/notes/:id', only(CLINICAL), async (req, res) => {
  try {
    const n = await prisma.clinicalNote.findUnique({ where: { id: id(req) } });
    if (!n) return res.status(404).json({ error: 'Nota no encontrada' });
    if (n.validatedAt) return res.status(409).json({ error: 'Esta nota ya está validada y no se puede borrar' });
    if (n.authorId !== req.user.id && req.user.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Solo quien la escribió puede borrarla' });
    }
    await prisma.clinicalNote.delete({ where: { id: n.id } });
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// POST /api/records/notes/:id/validate  { password }
router.post('/notes/:id/validate', only(CLINICAL), validateLimiter, async (req, res) => {
  try {
    if (!(await passwordOk(req, res))) return;
    const n = await prisma.clinicalNote.findUnique({ where: { id: id(req) } });
    if (!n) return res.status(404).json({ error: 'Nota no encontrada' });
    const r = await prisma.clinicalNote.updateMany({
      where: { id: n.id, validatedAt: null },
      data: { validatedAt: new Date(), validatedById: req.user.id, validatedByName: req.user.name, sha256: noteHash(n) }
    });
    if (r.count === 0) return res.status(409).json({ error: 'Esta nota ya estaba validada' });
    res.json(noteOut(await prisma.clinicalNote.findUnique({ where: { id: n.id } })));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ---------- Por paciente ----------

// GET /api/records/:patientId  -> archivos (sin contenido) y notas
router.get('/:patientId', only(EVIDENCE), async (req, res) => {
  try {
    const patientId = id(req, 'patientId');
    if (isNaN(patientId)) return res.status(400).json({ error: 'Número no válido' });
    const [files, notes] = await Promise.all([
      prisma.patientFile.findMany({
        where: { patientId, deletedAt: null, category: { in: CATEGORIES } },
        select: fileMeta,
        orderBy: [{ takenAt: 'desc' }, { createdAt: 'desc' }]
      }),
      prisma.clinicalNote.findMany({ where: { patientId }, orderBy: { createdAt: 'desc' } })
    ]);
    res.json({ files, notes: notes.map(noteOut) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/records/:patientId/files  { category, data, thumb?, filename?, note?, takenAt? }   (base64)
router.post('/:patientId/files', only(EVIDENCE), async (req, res) => {
  try {
    const patientId = id(req, 'patientId');
    if (!(await patientExists(patientId))) return res.status(404).json({ error: 'Paciente no encontrado' });
    if (!CATEGORIES.includes(req.body.category)) return res.status(400).json({ error: 'Tipo de archivo no válido' });

    const data = decode(req.body.data);
    const type = data && detectType(data);
    if (!type) return res.status(400).json({ error: 'El archivo debe ser una foto (JPG, PNG, WEBP) o un PDF' });
    if (type === 'application/pdf' && req.body.category !== 'DOCUMENT') {
      return res.status(400).json({ error: 'Los PDF solo van en Documentos clínicos' });
    }
    if (data.length > (type === 'application/pdf' ? MAX_PDF : MAX_IMAGE)) {
      return res.status(400).json({ error: `El archivo es muy pesado (máximo ${type === 'application/pdf' ? 8 : 6} MB)` });
    }

    let thumb = decode(req.body.thumb);
    if (thumb && (!detectType(thumb)?.startsWith('image/') || thumb.length > MAX_THUMB)) thumb = null;

    // Si la base de datos se llena, falla todo el sistema: se frena antes
    const used = await prisma.patientFile.aggregate({ _sum: { size: true } });
    if ((used._sum.size || 0) + data.length > LIMIT_BYTES * 0.9) {
      return res.status(409).json({ error: 'El almacenamiento está casi lleno. Avisa al administrador.' });
    }

    let takenAt = null;
    if (req.body.takenAt) {
      const r = dayRange(req.body.takenAt);
      if (!r) return res.status(400).json({ error: 'Fecha no válida' });
      takenAt = r.start;
    }

    const file = await prisma.patientFile.create({
      data: {
        patientId,
        category: req.body.category,
        filename: cleanText(req.body.filename, 150) || 'archivo',
        mimeType: type,
        size: data.length,
        data,
        thumb: type === 'application/pdf' ? null : thumb,
        sha256: sha(data),
        note: cleanText(req.body.note, 500),
        takenAt,
        uploadedById: req.user.id,
        uploadedByName: req.user.name
      },
      select: fileMeta
    });
    res.status(201).json(file);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// POST /api/records/:patientId/notes  { type, text }
router.post('/:patientId/notes', only(CLINICAL), async (req, res) => {
  try {
    const patientId = id(req, 'patientId');
    if (!(await patientExists(patientId))) return res.status(404).json({ error: 'Paciente no encontrado' });
    if (!NOTE_TYPES.includes(req.body.type)) return res.status(400).json({ error: 'Tipo de nota no válido' });
    const text = cleanText(req.body.text, 5000);
    if (!text) return res.status(400).json({ error: 'El texto es requerido' });

    const note = await prisma.clinicalNote.create({
      data: { patientId, type: req.body.type, text, authorId: req.user.id, authorName: req.user.name }
    });
    res.status(201).json(noteOut(note));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;
