const express = require('express');
const router = express.Router();
const prisma = require('../prisma');
const auth = require('../middleware/auth');

// Solo se aceptan estos campos (no se puede mandar id, fechas internas, etc.)
const ALLOWED = ['firstName', 'lastName', 'email', 'phone', 'birthDate', 'address', 'allergies', 'medications', 'medicalNotes'];

// Limpia los datos: texto vacio pasa a null y la fecha se convierte
const clean = (body) => {
  const data = {};
  for (const k of ALLOWED) {
    if (body[k] === undefined) continue;
    const v = body[k];
    data[k] = typeof v === 'string' && v.trim() === '' ? null : v;
  }
  if (data.birthDate) data.birthDate = new Date(data.birthDate);
  return data;
};

const fail = (res, err) => {
  const msg = err.code === 'P2002' ? 'Ya existe un paciente con ese correo' : err.message;
  res.status(400).json({ error: msg });
};

const sum = (rows) => rows.reduce((s, r) => s + r.amount, 0);

// GET /api/patients
router.get('/', auth, async (req, res) => {
  try {
    const { search } = req.query;
    const patients = await prisma.patient.findMany({
      where: {
        deletedAt: null,
        ...(search ? {
          OR: [
            { firstName: { contains: search, mode: 'insensitive' } },
            { lastName: { contains: search, mode: 'insensitive' } },
            { phone: { contains: search } }
          ]
        } : {})
      },
      orderBy: { createdAt: 'desc' }
    });
    res.json(patients);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const canRestore = (req, res, next) =>
  ['ADMIN', 'DENTIST'].includes(req.user.role)
    ? next()
    : res.status(403).json({ error: 'Solo el administrador y el odontólogo pueden ver o recuperar pacientes eliminados' });

// GET /api/patients/deleted   (solo ADMIN y DENTIST). Va antes de "/:id".
router.get('/deleted', auth, canRestore, async (req, res) => {
  try {
    const list = await prisma.patient.findMany({
      where: { deletedAt: { not: null } },
      select: { id: true, firstName: true, lastName: true, phone: true, email: true, birthDate: true, deletedAt: true, deletedByName: true },
      orderBy: { deletedAt: 'desc' }
    });
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/patients/:id/restore   (solo ADMIN y DENTIST)
// El paciente vuelve con todo su historial. Sus seguimientos cancelados al eliminarlo se reabren.
// Las citas que se cancelaron NO vuelven: ese horario pudo ocuparse. Se agendan de nuevo.
router.post('/:id/restore', auth, canRestore, async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) return res.status(400).json({ error: 'Número no válido' });

    const out = await prisma.$transaction(async (tx) => {
      const claim = await tx.patient.updateMany({
        where: { id, deletedAt: { not: null } },
        data: { deletedAt: null, deletedByName: null }
      });
      if (claim.count === 0) return null;
      const followUps = await tx.followUp.updateMany({
        where: { patientId: id, status: 'CANCELLED', notes: 'Paciente eliminado' },
        data: { status: 'PENDING', notes: null }
      });
      return { followUps: followUps.count };
    });

    if (!out) return res.status(404).json({ error: 'Ese paciente no está eliminado' });
    res.json({ ok: true, ...out });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// GET /api/patients/:id/history
// Devuelve solo lo que el rol del usuario puede ver. Lo demas viene como null.
router.get('/:id/history', auth, async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const role = req.user.role;
    const canQuotes = ['ADMIN', 'DENTIST', 'RECEPTIONIST'].includes(role);
    const canMoney = ['ADMIN', 'RECEPTIONIST'].includes(role);
    const canTeeth = ['ADMIN', 'DENTIST', 'ASSISTANT'].includes(role);

    const patient = await prisma.patient.findUnique({ where: { id } });
    if (!patient || patient.deletedAt) return res.status(404).json({ error: 'Paciente no encontrado' });

    const [appointments, quotes, payments, teeth] = await Promise.all([
      prisma.appointment.findMany({
        where: { patientId: id },
        include: { dentist: { select: { id: true, name: true } }, doctor: { select: { id: true, name: true } } },
        orderBy: { date: 'desc' }
      }),
      canQuotes
        ? prisma.quote.findMany({
            where: { patientId: id },
            include: { items: { include: { treatment: true, inventoryItem: { select: { name: true } } } }, payments: canMoney },
            orderBy: { createdAt: 'desc' }
          })
        : null,
      canMoney
        ? prisma.payment.findMany({ where: { patientId: id }, orderBy: { createdAt: 'desc' } })
        : null,
      canTeeth
        ? prisma.toothRecord.findMany({ where: { patientId: id }, orderBy: { createdAt: 'desc' } })
        : null
    ]);

    const quotesOut = quotes
      ? quotes.map(q => {
          const total = q.items.reduce((s, i) => s + i.price * i.quantity, 0);
          const { payments: qp, ...rest } = q;
          return { ...rest, total, paid: canMoney ? sum(qp || []) : null };
        })
      : null;

    res.json({ patient, appointments: appointments.map(a => ({ ...a, dentist: a.dentist || a.doctor })), quotes: quotesOut, payments, teeth });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/patients/:id
router.get('/:id', auth, async (req, res) => {
  try {
    const patient = await prisma.patient.findUnique({
      where: { id: parseInt(req.params.id) },
      include: { appointments: { include: { dentist: { select: { id: true, name: true } } } } }
    });
    if (!patient || patient.deletedAt) return res.status(404).json({ error: 'Paciente no encontrado' });
    res.json(patient);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/patients
router.post('/', auth, async (req, res) => {
  try {
    const data = clean(req.body);
    if (!data.firstName || !data.lastName || !data.phone) {
      return res.status(400).json({ error: 'Nombre, apellido y teléfono son requeridos' });
    }
    const patient = await prisma.patient.create({ data });
    res.status(201).json(patient);
  } catch (err) {
    fail(res, err);
  }
});

// PUT /api/patients/:id
router.put('/:id', auth, async (req, res) => {
  try {
    const data = clean(req.body);
    for (const k of ['firstName', 'lastName', 'phone']) {
      if (k in data && !data[k]) {
        return res.status(400).json({ error: 'Nombre, apellido y teléfono no pueden quedar vacíos' });
      }
    }
    // No se edita un paciente eliminado
    const r = await prisma.patient.updateMany({
      where: { id: parseInt(req.params.id), deletedAt: null },
      data
    });
    if (r.count === 0) return res.status(404).json({ error: 'Paciente no encontrado' });
    res.json(await prisma.patient.findUnique({ where: { id: parseInt(req.params.id) } }));
  } catch (err) {
    fail(res, err);
  }
});

// DELETE /api/patients/:id   (solo ADMIN y DENTIST)
// No borra datos: oculta al paciente. Su historial, presupuestos y pagos se conservan.
// Se cancelan sus seguimientos pendientes y sus citas futuras para que no queden avisos ni huecos en la agenda.
router.delete('/:id', auth, async (req, res) => {
  if (!['ADMIN', 'DENTIST'].includes(req.user.role)) {
    return res.status(403).json({ error: 'Solo el administrador y el odontólogo pueden eliminar pacientes' });
  }
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) return res.status(400).json({ error: 'Número no válido' });

    const out = await prisma.$transaction(async (tx) => {
      const claim = await tx.patient.updateMany({
        where: { id, deletedAt: null },
        data: { deletedAt: new Date(), deletedByName: req.user.name }
      });
      if (claim.count === 0) return null;

      const followUps = await tx.followUp.updateMany({
        where: { patientId: id, status: 'PENDING' },
        data: { status: 'CANCELLED', notes: 'Paciente eliminado' }
      });
      const appointments = await tx.appointment.updateMany({
        where: { patientId: id, date: { gte: new Date() }, status: { in: ['SCHEDULED', 'CONFIRMED'] } },
        data: { status: 'CANCELLED' }
      });
      return { followUps: followUps.count, appointments: appointments.count };
    });

    if (!out) return res.status(404).json({ error: 'Paciente no encontrado' });
    res.json({ ok: true, ...out });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;
