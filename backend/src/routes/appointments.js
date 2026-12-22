const express = require('express');
const router = express.Router();
const prisma = require('../prisma');
const auth = require('../middleware/auth');
const { dayRange, localTime, HOUR } = require('../time');
const { syncForAppointment } = require('../services/followups');

// Cierra o reabre seguimientos segun la cita. Si falla, la cita igual se guarda.
async function syncFollowUps(appointment) {
  try {
    return await syncForAppointment(appointment);
  } catch (e) {
    console.error('No se pudo actualizar los seguimientos:', e.message);
    return { closed: [], reopened: 0 };
  }
}

const STATUSES = ['SCHEDULED', 'CONFIRMED', 'COMPLETED', 'CANCELLED'];
const include = { patient: true, dentist: true, doctor: true };

// Quien atiende: un odontologo con usuario ("u:5" o solo 5) o un doctor sin usuario ("d:3").
// Devuelve { dentistId, doctorId } con solo uno lleno, o lanza error si no existe o esta inactivo.
async function parseAttendant(v) {
  const m = /^([ud])?:?(\d+)$/.exec(String(v ?? '').trim());
  if (!m) throw new Error('Elige quien atiende');
  const id = parseInt(m[2]);
  if (m[1] === 'd') {
    const d = await prisma.doctor.findFirst({ where: { id, active: true }, select: { id: true } });
    if (!d) throw new Error('Doctor no encontrado o inactivo');
    return { dentistId: null, doctorId: d.id };
  }
  const u = await prisma.user.findFirst({ where: { id, active: true, role: { in: ['DENTIST', 'ADMIN'] } }, select: { id: true } });
  if (!u) throw new Error('Odontologo no encontrado o inactivo');
  return { dentistId: u.id, doctorId: null };
}

// La pantalla siempre lee "dentist": si no hay usuario, se muestra el doctor.
const present = (a) => ({ ...a, dentist: a.dentist || a.doctor || null, attendantKey: a.doctorId ? `d:${a.doctorId}` : `u:${a.dentistId}` });

// Busca una cita que choque con el horario pedido.
// Choca si es el mismo odontologo o el mismo paciente, y los horarios se traslapan.
async function findConflict({ date, duration, dentistId = null, doctorId = null, patientId, excludeId }) {
  const start = date;
  const end = new Date(date.getTime() + duration * 60000);

  const candidates = await prisma.appointment.findMany({
    where: {
      status: { not: 'CANCELLED' },
      id: excludeId ? { not: excludeId } : undefined,
      OR: [dentistId ? { dentistId } : { doctorId }, { patientId }],
      // Ventana amplia; el calculo exacto se hace abajo
      date: { gte: new Date(start.getTime() - 24 * HOUR), lt: end }
    },
    include
  });

  for (const a of candidates) {
    const aEnd = new Date(a.date.getTime() + a.duration * 60000);
    if (a.date < end && aEnd > start) {
      const who = (dentistId ? a.dentistId === dentistId : a.doctorId === doctorId)
        ? `El odontólogo ya tiene una cita de ${localTime(a.date)} a ${localTime(aEnd)}`
        : `El paciente ya tiene una cita de ${localTime(a.date)} a ${localTime(aEnd)}`;
      return who;
    }
  }
  return null;
}

// GET /api/appointments?date=2026-11-17
router.get('/', auth, async (req, res) => {
  try {
    const where = {};
    if (req.query.date) {
      const range = dayRange(req.query.date);
      if (!range) return res.status(400).json({ error: 'Fecha no válida' });
      where.date = { gte: range.start, lt: range.end };
    } else if (req.query.from && req.query.to) {
      // Rango de dias (ambos incluidos), maximo 62 dias
      const a = dayRange(req.query.from);
      const b = dayRange(req.query.to);
      if (!a || !b || b.end <= a.start) return res.status(400).json({ error: 'Rango de fechas no válido' });
      if ((b.end - a.start) / (24 * HOUR) > 62) return res.status(400).json({ error: 'El rango es muy largo (máximo 62 días)' });
      where.date = { gte: a.start, lt: b.end };
    }
    where.patient = { deletedAt: null }; // no se muestran citas de pacientes eliminados
    const appointments = await prisma.appointment.findMany({
      where,
      include,
      orderBy: { date: 'asc' }
    });
    res.json(appointments.map(present));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/appointments/dentists  (lista de odontologos para el formulario)
router.get('/dentists', auth, async (req, res) => {
  try {
    const [users, doctors] = await Promise.all([
      prisma.user.findMany({
        where: { role: { in: ['DENTIST', 'ADMIN'] }, active: true },
        select: { id: true, name: true, role: true }
      }),
      prisma.doctor.findMany({ where: { active: true }, select: { id: true, name: true } })
    ]);
    // key: u:ID (con usuario) o d:ID (sin usuario)
    const list = [
      ...users.map(u => ({ ...u, key: `u:${u.id}`, hasUser: true })),
      ...doctors.map(d => ({ ...d, key: `d:${d.id}`, hasUser: false, role: 'DOCTOR' }))
    ].sort((a, b) => a.name.localeCompare(b.name, 'es'));
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/appointments
router.post('/', auth, async (req, res) => {
  try {
    const patientId = parseInt(req.body.patientId);
    const date = new Date(req.body.date);
    const duration = req.body.duration ? parseInt(req.body.duration) : 30;

    if (!patientId || !req.body.dentistId || isNaN(date.getTime())) {
      return res.status(400).json({ error: 'Paciente, odontólogo y fecha son requeridos' });
    }
    if (isNaN(duration) || duration < 5 || duration > 480) {
      return res.status(400).json({ error: 'La duración debe ser de 5 a 480 minutos' });
    }

    const patient = await prisma.patient.findFirst({ where: { id: patientId, deletedAt: null }, select: { id: true } });
    if (!patient) return res.status(400).json({ error: 'Paciente no encontrado' });

    const who = await parseAttendant(req.body.dentistId);
    const conflict = await findConflict({ date, duration, ...who, patientId });
    if (conflict) return res.status(409).json({ error: conflict });

    const appointment = await prisma.appointment.create({
      data: { patientId, ...who, date, duration, notes: req.body.notes || null },
      include
    });
    const followUps = await syncFollowUps(appointment);
    res.status(201).json({ ...present(appointment), followUpsClosed: followUps.closed });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// PUT /api/appointments/:id  { status?, notes?, date?, duration?, dentistId?, patientId? }
router.put('/:id', auth, async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    const current = await prisma.appointment.findUnique({ where: { id } });
    if (!current) return res.status(404).json({ error: 'Cita no encontrada' });

    const data = {};
    if (req.body.status !== undefined) {
      if (!STATUSES.includes(req.body.status)) return res.status(400).json({ error: 'Estado no válido' });
      data.status = req.body.status;
    }
    if (req.body.notes !== undefined) data.notes = req.body.notes || null;
    if (req.body.date !== undefined) {
      data.date = new Date(req.body.date);
      if (isNaN(data.date.getTime())) return res.status(400).json({ error: 'Fecha no válida' });
    }
    if (req.body.duration !== undefined) {
      data.duration = parseInt(req.body.duration);
      if (isNaN(data.duration) || data.duration < 5 || data.duration > 480) {
        return res.status(400).json({ error: 'La duración debe ser de 5 a 480 minutos' });
      }
    }
    if (req.body.dentistId !== undefined) Object.assign(data, await parseAttendant(req.body.dentistId));
    if (req.body.patientId !== undefined) data.patientId = parseInt(req.body.patientId);

    // Revisar choques con el resultado final, si la cita no queda cancelada
    const final = { ...current, ...data };
    if (final.status !== 'CANCELLED') {
      const conflict = await findConflict({
        date: final.date,
        duration: final.duration,
        dentistId: final.dentistId,
        doctorId: final.doctorId,
        patientId: final.patientId,
        excludeId: id
      });
      if (conflict) return res.status(409).json({ error: conflict });
    }

    const appointment = await prisma.appointment.update({ where: { id }, data, include });
    const followUps = await syncFollowUps(appointment);
    res.json({ ...present(appointment), followUpsClosed: followUps.closed, followUpsReopened: followUps.reopened });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;
