const express = require('express');
const router = express.Router();
const prisma = require('../prisma');
const auth = require('../middleware/auth');

const UNITS = ['DAY', 'WEEK', 'MONTH'];
const MAX = { DAY: 3650, WEEK: 520, MONTH: 120 };

// Lee el seguimiento del cuerpo. Devuelve {} si no se mando nada.
// Valor vacio = sin seguimiento.
function parseFollowUp(body) {
  if (!('followUpValue' in body) && !('followUpUnit' in body)) return {};
  const v = body.followUpValue;
  if (v === null || v === undefined || v === '') {
    return { followUpValue: null, followUpUnit: null };
  }
  const n = parseInt(v);
  if (!UNITS.includes(body.followUpUnit)) throw new Error('La unidad de seguimiento no es válida');
  if (isNaN(n) || n < 1 || n > MAX[body.followUpUnit]) {
    throw new Error('El número de seguimiento no es válido');
  }
  return { followUpValue: n, followUpUnit: body.followUpUnit };
}

// GET /api/treatments
router.get('/', auth, async (req, res) => {
  try {
    const treatments = await prisma.treatment.findMany({ orderBy: { name: 'asc' } });
    res.json(treatments);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/treatments  { name, price, followUpValue?, followUpUnit? }
router.post('/', auth, async (req, res) => {
  try {
    const name = String(req.body.name || '').trim();
    const price = parseFloat(req.body.price);
    if (!name || isNaN(price) || price < 0) {
      return res.status(400).json({ error: 'Nombre y precio validos son requeridos' });
    }
    const treatment = await prisma.treatment.create({
      data: { name, price, ...parseFollowUp(req.body) }
    });
    res.status(201).json(treatment);
  } catch (err) {
    res.status(400).json({ error: err.code === 'P2002' ? 'Ya existe un tratamiento con ese nombre' : err.message });
  }
});

// PUT /api/treatments/:id  { name?, price?, active?, followUpValue?, followUpUnit? }
router.put('/:id', auth, async (req, res) => {
  try {
    const data = { ...parseFollowUp(req.body) };
    if (req.body.name !== undefined) data.name = String(req.body.name).trim();
    if (req.body.price !== undefined) data.price = parseFloat(req.body.price);
    if (req.body.active !== undefined) data.active = Boolean(req.body.active);
    const treatment = await prisma.treatment.update({
      where: { id: parseInt(req.params.id) },
      data
    });
    res.json(treatment);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;
