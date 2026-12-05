const express = require('express');
const router = express.Router();
const prisma = require('../prisma');
const { dayRange, startOfMonth } = require('../time');
const { decorate, counts, runAlerts } = require('../services/followups');
const { maybeRun, runNow } = require('../jobs/followups');

// Permisos: se controlan en index.js (todos leen; ADMIN, DENTIST y RECEPTIONIST modifican)

const include = {
  patient: { select: { id: true, firstName: true, lastName: true, phone: true, email: true } },
  treatment: { select: { id: true, name: true, followUpValue: true, followUpUnit: true } },
  dentist: { select: { id: true, name: true } },
  // De donde viene: el presupuesto y el diente
  quoteItem: { select: { quoteId: true, tooth: true } },
  // Avisos de este seguimiento (para la historia)
  alerts: {
    select: { id: true, kind: true, channel: true, status: true, createdAt: true, error: true },
    orderBy: { createdAt: 'asc' }
  }
};

// GET /api/followups/summary
router.get('/summary', async (req, res) => {
  try {
    maybeRun('panel'); // revision de respaldo si el servidor estuvo dormido
    const [c, attendedMonth] = await Promise.all([
      counts(),
      prisma.followUp.count({ where: { status: 'ATTENDED', attendedAt: { gte: startOfMonth() } } })
    ]);
    res.json({ ...c, attendedMonth });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/followups?bucket=overdue|upcoming|pending   (sin bucket = todos los pendientes)
router.get('/', async (req, res) => {
  try {
    const now = new Date();
    const list = await prisma.followUp.findMany({
      where: { status: 'PENDING' },
      include,
      orderBy: { dueDate: 'asc' }
    });
    let out = list.map(f => decorate(f, now));
    if (['overdue', 'upcoming', 'pending'].includes(req.query.bucket)) {
      out = out.filter(f => f.bucket === req.query.bucket);
    }
    res.json(out);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/followups/history  -> avisos generados/enviados y seguimientos ya cerrados
router.get('/history', async (req, res) => {
  try {
    const [alerts, closed] = await Promise.all([
      prisma.followUpAlert.findMany({
        orderBy: { createdAt: 'desc' },
        take: 200,
        include: { followUp: { include: { patient: include.patient, treatment: { select: { name: true } } } } }
      }),
      prisma.followUp.findMany({
        where: { status: { in: ['ATTENDED', 'CANCELLED'] } },
        orderBy: { updatedAt: 'desc' },
        take: 200,
        include
      })
    ]);
    res.json({ alerts, closed });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/followups/patient/:patientId  -> todos los seguimientos de un paciente (cualquier estado)
router.get('/patient/:patientId', async (req, res) => {
  try {
    const patientId = parseInt(req.params.patientId);
    if (isNaN(patientId)) return res.status(400).json({ error: 'Número no válido' });
    const now = new Date();
    const list = await prisma.followUp.findMany({
      where: { patientId },
      include,
      orderBy: { dueDate: 'desc' }
    });
    res.json(list.map(f => decorate(f, now)));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/followups/:id/date  { dueDate: 'AAAA-MM-DD' }
router.put('/:id/date', async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const range = dayRange(req.body.dueDate);
    if (!range) return res.status(400).json({ error: 'Fecha no válida' });

    const r = await prisma.followUp.updateMany({
      where: { id, status: 'PENDING' },
      data: { dueDate: range.start }
    });
    if (r.count === 0) return res.status(409).json({ error: 'Este seguimiento ya no está pendiente' });

    // Si la nueva fecha esta cerca, se generan los avisos que correspondan
    try { await runAlerts({ followUpId: id }); } catch (e) { console.error(e.message); }

    res.json(await prisma.followUp.findUnique({ where: { id }, include }));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// PUT /api/followups/:id/attend  { notes? }   -> el paciente ya programo o hizo su cita
router.put('/:id/attend', async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const r = await prisma.followUp.updateMany({
      where: { id, status: 'PENDING' },
      data: {
        status: 'ATTENDED',
        attendedAt: new Date(),
        attendedById: req.user.id,
        notes: req.body.notes ? String(req.body.notes).slice(0, 500) : null
      }
    });
    if (r.count === 0) return res.status(409).json({ error: 'Este seguimiento ya no está pendiente' });
    res.json(await prisma.followUp.findUnique({ where: { id }, include }));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// PUT /api/followups/:id/cancel   -> ya no se necesita este seguimiento
router.put('/:id/cancel', async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const r = await prisma.followUp.updateMany({
      where: { id, status: 'PENDING' },
      data: { status: 'CANCELLED', notes: req.body.notes ? String(req.body.notes).slice(0, 500) : null }
    });
    if (r.count === 0) return res.status(409).json({ error: 'Este seguimiento ya no está pendiente' });
    res.json(await prisma.followUp.findUnique({ where: { id }, include }));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// POST /api/followups/run   (solo ADMIN) -> revisar ahora
router.post('/run', async (req, res) => {
  if (req.user.role !== 'ADMIN') return res.status(403).json({ error: 'Solo el administrador puede hacer esto' });
  try {
    res.json(await runNow('manual'));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
