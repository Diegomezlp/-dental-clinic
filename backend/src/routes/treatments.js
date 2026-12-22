const express = require('express');
const router = express.Router();
const prisma = require('../prisma');
const auth = require('../middleware/auth');

const UNITS = ['DAY', 'WEEK', 'MONTH'];
const MAX = { DAY: 3650, WEEK: 520, MONTH: 120 };
const UNIT_TEXT = { DAY: ['día', 'días'], WEEK: ['semana', 'semanas'], MONTH: ['mes', 'meses'] };

const money = (n) => `Q ${Number(n).toFixed(2)}`;
const followText = (t) =>
  t.followUpValue
    ? `cada ${t.followUpValue} ${UNIT_TEXT[t.followUpUnit][t.followUpValue === 1 ? 0 : 1]}`
    : 'sin seguimiento';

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

// Todo cambio o eliminacion exige un motivo escrito. Queda guardado con quien lo hizo.
function readReason(body) {
  const reason = String(body?.reason ?? '').trim();
  if (reason.length < 5) throw Object.assign(new Error('Escribe el motivo (mínimo 5 letras). Queda guardado en el historial.'), { status: 400 });
  if (reason.length > 300) throw Object.assign(new Error('El motivo es muy largo (máximo 300 letras).'), { status: 400 });
  return reason;
}

const snapshotOf = (t) => JSON.stringify({
  name: t.name, price: t.price, active: t.active, followUpValue: t.followUpValue, followUpUnit: t.followUpUnit,
  supplies: (t.supplies || []).map(s => ({ itemId: s.itemId, name: s.item?.name, quantity: s.quantity }))
});

// Insumos que gasta el tratamiento (con nombre, unidad y existencia para mostrar)
const withSupplies = { supplies: { include: { item: { select: { id: true, name: true, unit: true, stock: true, active: true } } }, orderBy: { id: 'asc' } } };

// Lee la lista de insumos del cuerpo: [{ itemId, quantity }]. Devuelve undefined si no se mando.
// Lista vacia = el tratamiento no gasta insumos.
async function parseSupplies(body) {
  if (body.supplies === undefined) return undefined;
  if (!Array.isArray(body.supplies)) throw new Error('Los insumos no son v\u00e1lidos');
  if (body.supplies.length > 30) throw new Error('Son demasiados insumos (m\u00e1ximo 30)');
  const seen = new Set();
  const list = body.supplies.map((s) => {
    const itemId = parseInt(s.itemId);
    const quantity = Number(s.quantity);
    if (isNaN(itemId)) throw new Error('Elige el insumo en cada l\u00ednea');
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10000) throw new Error('La cantidad de cada insumo debe ser un n\u00famero entero de 1 a 10000');
    if (seen.has(itemId)) throw new Error('Un insumo est\u00e1 repetido');
    seen.add(itemId);
    return { itemId, quantity };
  });
  const found = await prisma.inventoryItem.findMany({ where: { id: { in: list.map(l => l.itemId) } }, select: { id: true, name: true, active: true } });
  if (found.length !== list.length) throw new Error('Alg\u00fan insumo no existe en el inventario');
  return list;
}

const suppliesText = (list) => (list.length ? list.map(s => `${s.name} x${s.quantity}`).join(', ') : 'ninguno');

const log = (tx, req, t, action, reason, details) =>
  tx.treatmentChange.create({
    data: {
      treatmentId: t.id,
      treatmentName: t.name,
      action,
      reason,
      details,
      snapshot: snapshotOf(t),
      userId: req.user.id,
      userName: req.user.name,
      role: req.user.role
    }
  });

const onlyEditors = (req, res, next) =>
  ['ADMIN', 'DENTIST'].includes(req.user.role)
    ? next()
    : res.status(403).json({ error: 'Solo el administrador y el odontólogo ven el historial de cambios' });

// GET /api/treatments
router.get('/', auth, async (req, res) => {
  try {
    const treatments = await prisma.treatment.findMany({ include: withSupplies, orderBy: { name: 'asc' } });
    res.json(treatments);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/treatments/changes?treatmentId=1   -> historial de cambios (incluye tratamientos ya eliminados)
router.get('/changes', auth, onlyEditors, async (req, res) => {
  try {
    const where = req.query.treatmentId ? { treatmentId: parseInt(req.query.treatmentId) } : {};
    const rows = await prisma.treatmentChange.findMany({ where, orderBy: { createdAt: 'desc' }, take: 300 });
    res.json(rows);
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
    const supplies = (await parseSupplies(req.body)) || [];
    const treatment = await prisma.treatment.create({
      data: { name, price, ...parseFollowUp(req.body), supplies: { create: supplies } },
      include: withSupplies
    });
    res.status(201).json(treatment);
  } catch (err) {
    res.status(400).json({ error: err.code === 'P2002' ? 'Ya existe un tratamiento con ese nombre' : err.message });
  }
});

// PUT /api/treatments/:id  { reason, name?, price?, active?, followUpValue?, followUpUnit? }
// Los presupuestos ya hechos NO cambian: guardan el precio del momento.
router.put('/:id', auth, async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) return res.status(400).json({ error: 'Número no válido' });
    const reason = readReason(req.body);

    const current = await prisma.treatment.findUnique({ where: { id }, include: withSupplies });
    if (!current) return res.status(404).json({ error: 'Tratamiento no encontrado' });

    // Que cambia de verdad
    const data = {};
    const lines = [];

    if (req.body.name !== undefined) {
      const name = String(req.body.name).trim();
      if (!name) return res.status(400).json({ error: 'El nombre no puede quedar vacío' });
      if (name.length > 120) return res.status(400).json({ error: 'El nombre es muy largo' });
      if (name !== current.name) { data.name = name; lines.push(`Nombre: "${current.name}" → "${name}"`); }
    }
    if (req.body.price !== undefined) {
      const price = Math.round(parseFloat(req.body.price) * 100) / 100;
      if (!Number.isFinite(price) || price < 0 || price > 10000000) {
        return res.status(400).json({ error: 'El precio no es válido' });
      }
      if (Math.abs(price - current.price) > 0.001) { data.price = price; lines.push(`Precio: ${money(current.price)} → ${money(price)}`); }
    }
    const fu = parseFollowUp(req.body);
    if ('followUpValue' in fu && (fu.followUpValue !== current.followUpValue || fu.followUpUnit !== current.followUpUnit)) {
      Object.assign(data, fu);
      lines.push(`Seguimiento: ${followText(current)} → ${followText({ ...current, ...fu })}`);
    }
    if (req.body.active !== undefined && Boolean(req.body.active) !== current.active) {
      data.active = Boolean(req.body.active);
      lines.push(`Estado: ${current.active ? 'Activo' : 'Oculto'} → ${data.active ? 'Activo' : 'Oculto'}`);
    }

    // Insumos: se compara con lo que hay y solo se cambia si es distinto
    let newSupplies;
    const sent = await parseSupplies(req.body);
    if (sent !== undefined) {
      const key = (l) => l.map(s => `${s.itemId}:${s.quantity}`).sort().join('|');
      if (key(sent) !== key(current.supplies)) {
        const names = new Map((await prisma.inventoryItem.findMany({ where: { id: { in: sent.map(s => s.itemId) } }, select: { id: true, name: true } })).map(i => [i.id, i.name]));
        newSupplies = sent;
        lines.push(`Insumos: ${suppliesText(current.supplies.map(s => ({ name: s.item.name, quantity: s.quantity })))} \u2192 ${suppliesText(sent.map(s => ({ name: names.get(s.itemId), quantity: s.quantity })))}`);
      }
    }

    if (lines.length === 0) return res.status(400).json({ error: 'No hay cambios que guardar' });

    const onlyActive = Object.keys(data).length === 1 && 'active' in data && !newSupplies;
    const action = onlyActive ? (data.active ? 'ACTIVATE' : 'DEACTIVATE') : 'UPDATE';

    const updated = await prisma.$transaction(async (tx) => {
      if (newSupplies) {
        await tx.treatmentSupply.deleteMany({ where: { treatmentId: id } });
        await tx.treatmentSupply.createMany({ data: newSupplies.map(s => ({ treatmentId: id, ...s })) });
      }
      const t = await tx.treatment.update({ where: { id }, data, include: withSupplies });
      await log(tx, req, current, action, reason, lines.join('\n'));
      return t;
    });
    res.json(updated);
  } catch (err) {
    const status = err.status || 400;
    res.status(status).json({ error: err.code === 'P2002' ? 'Ya existe un tratamiento con ese nombre' : err.message });
  }
});

// DELETE /api/treatments/:id  { reason }
// Solo se puede eliminar si nunca se uso en un presupuesto. Si ya se uso, se oculta (PUT active=false):
// asi no se daña el historial de pacientes ni de cobros.
router.delete('/:id', auth, async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) return res.status(400).json({ error: 'Número no válido' });
    const reason = readReason(req.body);

    const t = await prisma.treatment.findUnique({
      where: { id },
      include: { _count: { select: { items: true, followUps: true } } }
    });
    if (!t) return res.status(404).json({ error: 'Tratamiento no encontrado' });

    if (t._count.items > 0 || t._count.followUps > 0) {
      return res.status(409).json({
        error: `Este tratamiento ya se usó en ${t._count.items} línea(s) de presupuestos. ` +
          'No se puede eliminar para no dañar el historial de los pacientes. Puedes ocultarlo: ya no saldrá al hacer presupuestos nuevos.',
        used: t._count.items,
        canHide: true
      });
    }

    await prisma.$transaction(async (tx) => {
      await tx.treatment.delete({ where: { id } });
      await log(tx, req, t, 'DELETE', reason, `Se eliminó "${t.name}" (${money(t.price)}, ${followText(t)})`);
    });
    res.json({ ok: true });
  } catch (err) {
    // Si alguien lo uso justo ahora, la base lo impide y se explica igual
    if (err.code === 'P2003') return res.status(409).json({ error: 'El tratamiento se acaba de usar en un presupuesto. Ocúltalo en su lugar.', canHide: true });
    res.status(err.status || 400).json({ error: err.message });
  }
});

module.exports = router;
