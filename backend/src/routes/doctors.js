const express = require('express');
const router = express.Router();
const prisma = require('../prisma');

// Doctores que atienden pero NO tienen usuario (no entran al sistema).
// Ven la lista: todos. Crean y editan: ADMIN y DENTIST (se controla en index.js).
// No se borran: se desactivan, para no perder el historial de sus citas.

function clean(body, partial) {
  const data = {};
  if (!partial || body.name !== undefined) {
    const name = String(body.name ?? '').trim();
    if (name.length < 3 || name.length > 120) throw new Error('El nombre debe tener de 3 a 120 letras');
    data.name = name;
  }
  for (const k of ['specialty', 'phone']) {
    if (body[k] !== undefined) {
      const v = String(body[k] ?? '').trim();
      if (v.length > 120) throw new Error('Un dato es muy largo');
      data[k] = v || null;
    }
  }
  if (body.active !== undefined) data.active = Boolean(body.active);
  return data;
}

const fail = (res, err) =>
  res.status(err.code === 'P2002' ? 409 : 400).json({ error: err.code === 'P2002' ? 'Ya existe un doctor con ese nombre' : err.message });

// GET /api/doctors
router.get('/', async (req, res) => {
  try {
    res.json(await prisma.doctor.findMany({ orderBy: { name: 'asc' } }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/doctors  { name, specialty?, phone? }
router.post('/', async (req, res) => {
  try {
    res.status(201).json(await prisma.doctor.create({ data: clean(req.body, false) }));
  } catch (err) {
    fail(res, err);
  }
});

// PUT /api/doctors/:id  { name?, specialty?, phone?, active? }
router.put('/:id', async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) return res.status(400).json({ error: 'Numero no valido' });
    const data = clean(req.body, true);
    if (Object.keys(data).length === 0) return res.status(400).json({ error: 'No hay cambios que guardar' });
    res.json(await prisma.doctor.update({ where: { id }, data }));
  } catch (err) {
    if (err.code === 'P2025') return res.status(404).json({ error: 'Doctor no encontrado' });
    fail(res, err);
  }
});

module.exports = router;
