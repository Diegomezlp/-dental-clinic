const express = require('express');
const router = express.Router();
const prisma = require('../prisma');
const auth = require('../middleware/auth');
const { syncForItem } = require('../services/followups');

const include = {
  patient: true,
  items: { include: { treatment: true }, orderBy: { id: 'asc' } }
};

// GET /api/quotes?patientId=1&status=ACCEPTED
router.get('/', auth, async (req, res) => {
  try {
    const where = {};
    if (req.query.patientId) where.patientId = parseInt(req.query.patientId);
    if (req.query.status) where.status = req.query.status;
    const quotes = await prisma.quote.findMany({
      where,
      include,
      orderBy: { createdAt: 'desc' }
    });
    res.json(quotes);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/quotes/:id  -> un presupuesto con su total (y lo pagado, solo para quien ve finanzas)
router.get('/:id', auth, async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) return res.status(400).json({ error: 'Número no válido' });
    const canMoney = ['ADMIN', 'RECEPTIONIST'].includes(req.user.role);

    const quote = await prisma.quote.findUnique({
      where: { id },
      include: { ...include, payments: canMoney }
    });
    if (!quote) return res.status(404).json({ error: 'Presupuesto no encontrado' });

    const { payments, ...rest } = quote;
    const total = quote.items.reduce((s, i) => s + i.price * i.quantity, 0);
    const paid = canMoney ? payments.reduce((s, p) => s + p.amount, 0) : null;
    res.json({ ...rest, total, paid });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/quotes  { patientId, notes, items: [{ treatmentId, tooth, quantity }] }
router.post('/', auth, async (req, res) => {
  try {
    const { patientId, notes, items } = req.body;
    if (!patientId || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Paciente y al menos un tratamiento son requeridos' });
    }
    const ids = items.map(i => parseInt(i.treatmentId));
    const treatments = await prisma.treatment.findMany({ where: { id: { in: ids } } });
    const byId = Object.fromEntries(treatments.map(t => [t.id, t]));

    const data = items.map(i => {
      const t = byId[parseInt(i.treatmentId)];
      if (!t) throw new Error('Tratamiento no encontrado');
      return {
        treatmentId: t.id,
        tooth: i.tooth ? parseInt(i.tooth) : null,
        quantity: i.quantity ? Math.max(1, parseInt(i.quantity)) : 1,
        price: t.price // se guarda el precio del momento
      };
    });

    const quote = await prisma.quote.create({
      data: {
        patientId: parseInt(patientId),
        notes: notes || null,
        items: { create: data }
      },
      include
    });
    res.status(201).json(quote);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// PUT /api/quotes/items/:itemId/done  { done }
router.put('/items/:itemId/done', auth, async (req, res) => {
  try {
    const id = parseInt(req.params.itemId);
    const done = Boolean(req.body.done);
    const item = await prisma.quoteItem.update({ where: { id }, data: { done } });

    // Crea (o cancela) el seguimiento de este tratamiento. Si falla, el tratamiento queda marcado igual.
    let followUp = null;
    try {
      followUp = await syncForItem(id, done, req.user);
    } catch (e) {
      console.error('No se pudo crear el seguimiento:', e.message);
    }
    res.json({ ...item, followUp });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// PUT /api/quotes/:id/status  { status }
router.put('/:id/status', auth, async (req, res) => {
  try {
    const { status } = req.body;
    if (!['DRAFT', 'ACCEPTED', 'COMPLETED', 'REJECTED'].includes(status)) {
      return res.status(400).json({ error: 'Estado no valido' });
    }
    const quote = await prisma.quote.update({
      where: { id: parseInt(req.params.id) },
      data: { status },
      include
    });
    res.json(quote);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;
