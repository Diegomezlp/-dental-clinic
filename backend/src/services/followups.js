const prisma = require('../prisma');
const { startOfDay, HOUR, OFFSET } = require('../time');
const notifiers = require('../notifiers');

const DAY = 24 * HOUR;

// Fecha del proximo control: dias, semanas o meses despues (a medianoche, hora local)
function addInterval(from, value, unit) {
  const base = startOfDay(from);
  if (unit === 'DAY') return new Date(base.getTime() + value * DAY);
  if (unit === 'WEEK') return new Date(base.getTime() + value * 7 * DAY);

  // MONTH: se usa el calendario local. 31 de enero + 1 mes = 28 (o 29) de febrero.
  const local = new Date(base.getTime() + OFFSET * HOUR);
  const day = local.getUTCDate();
  local.setUTCDate(1);
  local.setUTCMonth(local.getUTCMonth() + value);
  const lastDay = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 0)).getUTCDate();
  local.setUTCDate(Math.min(day, lastDay));
  return new Date(local.getTime() - OFFSET * HOUR);
}

// Dias que faltan (negativo = vencido)
function daysLeft(due, now = new Date()) {
  return Math.round((due.getTime() - startOfDay(now).getTime()) / DAY);
}

const bucketOf = (d) => (d < 0 ? 'overdue' : d <= 7 ? 'upcoming' : 'pending');

function decorate(f, now = new Date()) {
  const d = daysLeft(f.dueDate, now);
  return { ...f, daysLeft: d, bucket: bucketOf(d) };
}

// Odontologo responsable: quien marca el tratamiento si es odontologo;
// si no, el de la ultima cita del paciente.
async function resolveDentistId(tx, patientId, user) {
  if (user && user.role === 'DENTIST') return user.id;
  const last = await tx.appointment.findFirst({
    where: { patientId, status: { not: 'CANCELLED' }, date: { lte: new Date() } },
    orderBy: { date: 'desc' }
  });
  if (last) return last.dentistId;
  return user && user.role === 'ADMIN' ? user.id : null;
}

// Se llama al marcar o desmarcar un tratamiento como realizado.
// Crea (una sola vez) el seguimiento, o lo cancela si se desmarca.
async function syncForItem(itemId, done, user) {
  return prisma.$transaction(async (tx) => {
    const item = await tx.quoteItem.findUnique({
      where: { id: itemId },
      include: { treatment: true, quote: true, followUp: true }
    });
    if (!item) return null;

    if (!done) {
      if (item.followUp && item.followUp.status === 'PENDING') {
        return tx.followUp.update({ where: { id: item.followUp.id }, data: { status: 'CANCELLED' } });
      }
      return item.followUp;
    }

    const t = item.treatment;
    if (!t || !t.followUpValue || !t.followUpUnit) return null; // un producto, o un tratamiento sin seguimiento

    const now = new Date();
    const due = addInterval(now, t.followUpValue, t.followUpUnit);

    if (!item.followUp) {
      return tx.followUp.create({
        data: {
          patientId: item.quote.patientId,
          treatmentId: t.id,
          quoteItemId: item.id,
          dentistId: await resolveDentistId(tx, item.quote.patientId, user),
          performedAt: now,
          dueDate: due,
          originalDueDate: due
        }
      });
    }
    if (item.followUp.status === 'CANCELLED') {
      return tx.followUp.update({
        where: { id: item.followUp.id },
        data: { status: 'PENDING', performedAt: now, dueDate: due, originalDueDate: due, attendedAt: null, attendedById: null }
      });
    }
    return item.followUp; // ya existe: no se duplica
  });
}

// Envia los avisos en cola de correo y WhatsApp
async function dispatchQueued() {
  const queued = await prisma.followUpAlert.findMany({
    where: { status: 'QUEUED', channel: { in: ['EMAIL', 'WHATSAPP'] } },
    include: { followUp: { include: { patient: true, treatment: true } } }
  });
  let sent = 0, failed = 0, skipped = 0;

  for (const a of queued) {
    // Se "reserva" el aviso para que dos procesos no lo envien dos veces
    const claim = await prisma.followUpAlert.updateMany({
      where: { id: a.id, status: 'QUEUED' },
      data: { status: 'SENDING' }
    });
    if (claim.count === 0) continue;

    const provider = notifiers.get(a.channel);
    if (!provider || !provider.isConfigured()) {
      await prisma.followUpAlert.update({ where: { id: a.id }, data: { status: 'SKIPPED', error: 'Canal no configurado' } });
      skipped++;
      continue;
    }
    try {
      await provider.send(notifiers.buildMessage(a.followUp, a.kind, a.channel));
      await prisma.followUpAlert.update({ where: { id: a.id }, data: { status: 'SENT', sentAt: new Date(), error: null } });
      sent++;
    } catch (err) {
      await prisma.followUpAlert.update({ where: { id: a.id }, data: { status: 'FAILED', error: String(err.message).slice(0, 300) } });
      failed++;
    }
  }
  return { sent, failed, skipped };
}

// Revisa los seguimientos pendientes y genera los avisos que toquen:
// 7 dias antes, 1 dia antes y el dia del control (o despues).
// Se puede correr muchas veces: la clave unica de la tabla evita duplicados.
async function runAlerts(opts = {}) {
  const now = new Date();
  const list = await prisma.followUp.findMany({
    where: { status: 'PENDING', ...(opts.followUpId ? { id: opts.followUpId } : {}) },
    include: { patient: true, treatment: true }
  });

  const rows = [];
  for (const f of list) {
    const d = daysLeft(f.dueDate, now);
    const kinds = [];
    if (d <= 7) kinds.push('BEFORE_7');
    if (d <= 1) kinds.push('BEFORE_1');
    if (d <= 0) kinds.push('DUE');
    if (kinds.length === 0) continue;

    // Solo el aviso mas reciente se envia; los anteriores quedan en el historial como reemplazados
    const active = kinds[kinds.length - 1];
    const chans = ['APP'];
    if (f.patient.email) chans.push('EMAIL');
    if (f.patient.phone) chans.push('WHATSAPP');

    for (const kind of kinds) {
      for (const channel of chans) {
        const isApp = channel === 'APP';
        const isActive = kind === active;
        rows.push({
          followUpId: f.id,
          kind,
          channel,
          forDueDate: f.dueDate,
          status: isApp ? 'SENT' : isActive ? 'QUEUED' : 'SKIPPED',
          error: !isApp && !isActive ? 'Reemplazado por un aviso más reciente' : null,
          sentAt: isApp ? now : null
        });
      }
    }
  }

  const created = rows.length
    ? (await prisma.followUpAlert.createMany({ data: rows, skipDuplicates: true })).count
    : 0;
  const dispatched = await dispatchQueued();
  return { checked: list.length, created, ...dispatched };
}

// Una cita cuenta para un seguimiento si cae desde 30 dias antes del control en adelante.
// Asi, una cita de rutina muy temprana no cierra un control que esta lejos.
const WINDOW_DAYS = 30;

const pad = (n) => String(n).padStart(2, '0');
function dayText(date) {
  const l = new Date(date.getTime() + OFFSET * HOUR);
  return `${pad(l.getUTCDate())}/${pad(l.getUTCMonth() + 1)}/${l.getUTCFullYear()}`;
}

// Se llama al crear o cambiar una cita.
// - Cita activa: cierra los seguimientos pendientes del paciente que le correspondan.
// - Cita cancelada o movida lejos: vuelve a abrir los que ella habia cerrado.
// Devuelve { closed: [nombres de tratamientos], reopened: numero }
async function syncForAppointment(appt) {
  const out = { closed: [], reopened: 0 };
  const reach = new Date(appt.date.getTime() + WINDOW_DAYS * DAY);

  // 1) Reabrir los que esta cita habia cerrado y ya no le corresponden
  const linked = await prisma.followUp.findMany({
    where: { closedByAppointmentId: appt.id, status: 'ATTENDED' }
  });
  const toReopen = linked
    .filter(f => appt.status === 'CANCELLED' || f.dueDate > reach)
    .map(f => f.id);
  if (toReopen.length) {
    const r = await prisma.followUp.updateMany({
      where: { id: { in: toReopen }, status: 'ATTENDED' },
      data: { status: 'PENDING', attendedAt: null, attendedById: null, closedByAppointmentId: null, notes: null }
    });
    out.reopened = r.count;
  }
  if (appt.status === 'CANCELLED') return out;

  // 2) Cerrar los pendientes que correspondan
  const pending = await prisma.followUp.findMany({
    where: { patientId: appt.patientId, status: 'PENDING', dueDate: { lte: reach } },
    include: { treatment: { select: { name: true } } }
  });
  if (pending.length) {
    const r = await prisma.followUp.updateMany({
      where: { id: { in: pending.map(f => f.id) }, status: 'PENDING' },
      data: {
        status: 'ATTENDED',
        attendedAt: new Date(),
        closedByAppointmentId: appt.id,
        notes: `Cerrado solo al agendar la cita del ${dayText(appt.date)}`
      }
    });
    if (r.count > 0) out.closed = pending.map(f => f.treatment.name);
  }
  return out;
}

// Numeros para el panel y el Dashboard
async function counts() {
  const now = new Date();
  const rows = await prisma.followUp.findMany({ where: { status: 'PENDING' }, select: { dueDate: true } });
  const out = { overdue: 0, upcoming: 0, pending: 0 };
  for (const r of rows) out[bucketOf(daysLeft(r.dueDate, now))]++;
  return out;
}

module.exports = { addInterval, daysLeft, decorate, bucketOf, syncForItem, syncForAppointment, runAlerts, counts };
