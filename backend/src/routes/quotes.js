const express = require('express');
const router = express.Router();
const prisma = require('../prisma');
const auth = require('../middleware/auth');
const { syncForItem } = require('../services/followups');
const { ensureRestock } = require('../services/restock');

const include = {
  patient: true,
  appointment: { select: { id: true, date: true } },
  items: {
    include: {
      treatment: true,
      inventoryItem: { select: { id: true, name: true, unit: true, stock: true } },
      restock: { select: { id: true, status: true, quantity: true } }
    },
    orderBy: { id: 'asc' }
  }
};

// Cada linea sale con "name" y "kind" (TREATMENT o PRODUCT) para que las pantallas no adivinen
const shape = (q) => ({
  ...q,
  items: q.items.map(i => ({
    ...i,
    kind: i.inventoryItemId ? 'PRODUCT' : 'TREATMENT',
    name: i.treatment?.name || i.inventoryItem?.name || 'Producto'
  }))
});

// Quien ve lo cobrado (y puede cobrar)
const MONEY_ROLES = ['ADMIN', 'RECEPTIONIST', 'DENTIST', 'ASSISTANT'];
const PAY_FIELDS = { select: { id: true, amount: true, method: true, createdAt: true }, orderBy: { id: 'asc' } };

// Agrega total y lo cobrado. Sin permiso: paid es null y payments queda vacio.
const withMoney = (q, canMoney) => {
  const { payments = [], ...rest } = q;
  const total = q.items.reduce((s, i) => s + i.price * i.quantity, 0);
  const paid = canMoney ? payments.reduce((s, p) => s + p.amount, 0) : null;
  return { ...shape(rest), total, paid, payments: canMoney ? payments : [] };
};

const qty = (v) => {
  const n = v ? parseInt(v) : 1;
  return isNaN(n) ? 1 : Math.min(Math.max(1, n), 10000);
};

// GET /api/quotes?patientId=1&status=ACCEPTED
router.get('/', auth, async (req, res) => {
  try {
    const where = {};
    if (req.query.patientId) where.patientId = parseInt(req.query.patientId);
    if (req.query.status) where.status = req.query.status;
    const canMoney = MONEY_ROLES.includes(req.user.role);
    const quotes = await prisma.quote.findMany({
      where,
      include: { ...include, ...(canMoney ? { payments: PAY_FIELDS } : {}) },
      orderBy: { createdAt: 'desc' }
    });
    res.json(quotes.map(q => withMoney(q, canMoney)));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/quotes/products  -> productos del inventario que se pueden vender (tienen precio de venta)
router.get('/products', auth, async (req, res) => {
  try {
    const items = await prisma.inventoryItem.findMany({
      where: { active: true, salePrice: { not: null } },
      select: { id: true, name: true, unit: true, stock: true, salePrice: true },
      orderBy: { name: 'asc' }
    });
    res.json(items);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/quotes/:id  -> un presupuesto con su total (y lo pagado, solo para quien ve finanzas)
router.get('/:id', auth, async (req, res) => {
  try {
    const id = parseInt(req.params.id);
    if (isNaN(id)) return res.status(400).json({ error: 'Número no válido' });
    const canMoney = MONEY_ROLES.includes(req.user.role);

    const quote = await prisma.quote.findUnique({
      where: { id },
      include: { ...include, ...(canMoney ? { payments: PAY_FIELDS } : {}) }
    });
    if (!quote) return res.status(404).json({ error: 'Presupuesto no encontrado' });
    res.json(withMoney(quote, canMoney));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/quotes
// { patientId, appointmentId?, notes, items: [ { treatmentId, tooth, quantity } | { inventoryItemId, quantity } ] }
router.post('/', auth, async (req, res) => {
  try {
    const { notes, items } = req.body;
    const patientId = parseInt(req.body.patientId);
    if (!patientId || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Paciente y al menos un tratamiento o producto son requeridos' });
    }
    if (items.length > 100) return res.status(400).json({ error: 'Demasiadas líneas' });

    // La cita, si viene, debe ser de ese paciente
    let appointmentId = null;
    if (req.body.appointmentId) {
      const appt = await prisma.appointment.findUnique({ where: { id: parseInt(req.body.appointmentId) } });
      if (!appt || appt.patientId !== patientId) {
        return res.status(400).json({ error: 'Esa cita no es de este paciente' });
      }
      appointmentId = appt.id;
    }

    const treatmentIds = items.filter(i => i.treatmentId).map(i => parseInt(i.treatmentId));
    const productIds = items.filter(i => i.inventoryItemId).map(i => parseInt(i.inventoryItemId));
    const [treatments, products] = await Promise.all([
      prisma.treatment.findMany({ where: { id: { in: treatmentIds } } }),
      prisma.inventoryItem.findMany({ where: { id: { in: productIds } } })
    ]);
    const tById = Object.fromEntries(treatments.map(t => [t.id, t]));
    const pById = Object.fromEntries(products.map(p => [p.id, p]));

    const data = items.map(i => {
      if (i.inventoryItemId) {
        const p = pById[parseInt(i.inventoryItemId)];
        if (!p || !p.active) throw new Error('Producto no encontrado');
        if (p.salePrice === null) throw new Error(`"${p.name}" no tiene precio de venta. Ponlo en Inventario.`);
        return { inventoryItemId: p.id, quantity: qty(i.quantity), price: p.salePrice };
      }
      const t = tById[parseInt(i.treatmentId)];
      if (!t) throw new Error('Tratamiento no encontrado');
      if (!t.active) throw new Error(`"${t.name}" está oculto. Actívalo en Tratamientos para usarlo en un presupuesto.`);
      return {
        treatmentId: t.id,
        tooth: i.tooth ? parseInt(i.tooth) : null,
        quantity: qty(i.quantity),
        price: t.price // se guarda el precio del momento
      };
    });

    const { quote, warnings } = await prisma.$transaction(async (tx) => {
      const created = await tx.quote.create({
        data: { patientId, appointmentId, notes: notes ? String(notes).slice(0, 500) : null, items: { create: data } },
        include
      });

      // Si no alcanza el inventario, se deja el aviso para hacer el pedido
      const warn = [];
      for (const it of created.items) {
        if (!it.inventoryItemId) continue;
        const p = pById[it.inventoryItemId];
        const current = await tx.inventoryItem.findUnique({ where: { id: p.id }, select: { stock: true } });
        if (current.stock < it.quantity) {
          await ensureRestock(tx, {
            inventoryItemId: p.id, quoteItemId: it.id, quantity: it.quantity, userName: req.user.name
          });
          warn.push({ name: p.name, unit: p.unit, needed: it.quantity, available: current.stock });
        }
      }
      return { quote: created, warnings: warn };
    });

    // Se vuelve a leer para que cada linea traiga su aviso de pedido
    const full = await prisma.quote.findUnique({ where: { id: quote.id }, include });
    res.status(201).json({ ...shape(full), stockWarnings: warnings });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Entrega o devuelve un producto. Descuenta o regresa la existencia del inventario.
async function setDelivered(req, res, item, done) {
  if (item.done === done) return res.json({ ...item, followUp: null });
  if (done && item.quote.status === 'REJECTED') {
    return res.status(400).json({ error: 'El presupuesto está rechazado. Cámbialo antes de entregar.' });
  }
  const label = `Presupuesto #${item.quoteId}`;

  try {
    await prisma.$transaction(async (tx) => {
      // Solo una persona a la vez puede cambiar esta linea
      const claim = await tx.quoteItem.updateMany({ where: { id: item.id, done: !done }, data: { done } });
      if (claim.count === 0) throw Object.assign(new Error('Esta línea acaba de cambiar. Recarga la página.'), { code: 'CHANGED' });

      if (done) {
        // Solo descuenta si alcanza: nunca deja existencias negativas
        const dec = await tx.inventoryItem.updateMany({
          where: { id: item.inventoryItemId, stock: { gte: item.quantity } },
          data: { stock: { decrement: item.quantity } }
        });
        if (dec.count === 0) throw Object.assign(new Error('NO_STOCK'), { code: 'NO_STOCK' });
        await tx.stockMovement.create({
          data: { itemId: item.inventoryItemId, type: 'OUT', quantity: item.quantity, source: 'SALE', notes: `Venta · ${label}`, userId: req.user.id }
        });
        await tx.restockRequest.updateMany({
          where: { quoteItemId: item.id, status: { in: ['OPEN', 'ORDERED'] } },
          data: { status: 'DONE', notes: 'Se entregó' }
        });
      } else {
        await tx.inventoryItem.update({ where: { id: item.inventoryItemId }, data: { stock: { increment: item.quantity } } });
        await tx.stockMovement.create({
          data: { itemId: item.inventoryItemId, type: 'IN', quantity: item.quantity, source: 'SALE_RETURN', notes: `Devolución · ${label}`, userId: req.user.id }
        });
      }
    });
    res.json({ ...item, done, followUp: null });
  } catch (err) {
    if (err.code === 'NO_STOCK') {
      const cur = await prisma.inventoryItem.findUnique({ where: { id: item.inventoryItemId }, select: { stock: true, name: true, unit: true } });
      await ensureRestock(prisma, {
        inventoryItemId: item.inventoryItemId, quoteItemId: item.id, quantity: item.quantity, userName: req.user.name
      });
      return res.status(409).json({
        error: `No hay suficiente "${cur.name}" en inventario (hay ${cur.stock} ${cur.unit}, se necesitan ${item.quantity}). Se dejó un aviso para hacer el pedido.`
      });
    }
    if (err.code === 'CHANGED') return res.status(409).json({ error: err.message });
    throw err;
  }
}

// Marca un tratamiento como realizado (o lo desmarca) y mueve los insumos que gasta.
// Realizado: descuenta del inventario (cantidad del tratamiento x veces de la linea). Nunca deja existencias negativas:
// si falta, descuenta lo que haya y avisa. Se guarda lo descontado de verdad para devolver exactamente eso al desmarcar.
// Devuelve la lista de avisos: [{ name, unit, needed, used }].
async function setPerformed(item, done, user) {
  const label = `Presupuesto #${item.quoteId}`;
  return prisma.$transaction(async (tx) => {
    const claim = await tx.quoteItem.updateMany({ where: { id: item.id, done: !done }, data: { done } });
    if (claim.count === 0) return []; // ya estaba asi: nada que mover

    const warnings = [];
    if (done) {
      const supplies = await tx.treatmentSupply.findMany({ where: { treatmentId: item.treatmentId }, include: { item: true } });
      for (const s of supplies) {
        const needed = s.quantity * item.quantity;
        const cur = await tx.inventoryItem.findUnique({ where: { id: s.itemId }, select: { stock: true } });
        let take = Math.min(cur.stock, needed);
        if (take > 0) {
          const dec = await tx.inventoryItem.updateMany({ where: { id: s.itemId, stock: { gte: take } }, data: { stock: { decrement: take } } });
          if (dec.count === 0) take = 0;
        }
        if (take > 0) {
          await tx.stockMovement.create({
            data: { itemId: s.itemId, type: 'OUT', quantity: take, source: 'USAGE', notes: `Uso en tratamiento \u00b7 ${label}`, userId: user.id }
          });
          await tx.quoteItemUsage.create({ data: { quoteItemId: item.id, itemId: s.itemId, quantity: take } });
        }
        if (take < needed) warnings.push({ name: s.item.name, unit: s.item.unit, needed, used: take });
      }
    } else {
      const usages = await tx.quoteItemUsage.findMany({ where: { quoteItemId: item.id } });
      for (const u of usages) {
        await tx.inventoryItem.update({ where: { id: u.itemId }, data: { stock: { increment: u.quantity } } });
        await tx.stockMovement.create({
          data: { itemId: u.itemId, type: 'IN', quantity: u.quantity, source: 'USAGE_RETURN', notes: `Devoluci\u00f3n de uso \u00b7 ${label}`, userId: user.id }
        });
      }
      await tx.quoteItemUsage.deleteMany({ where: { quoteItemId: item.id } });
    }
    return warnings;
  });
}

// PUT /api/quotes/items/:itemId/done  { done }
// Tratamiento: marca "realizado" y crea el seguimiento. Producto: marca "entregado" y descuenta inventario.
router.put('/items/:itemId/done', auth, async (req, res) => {
  try {
    const id = parseInt(req.params.itemId);
    const done = Boolean(req.body.done);
    const item = await prisma.quoteItem.findUnique({ where: { id }, include: { quote: true } });
    if (!item) return res.status(404).json({ error: 'Línea no encontrada' });

    if (item.inventoryItemId) return await setDelivered(req, res, item, done);

    const supplyWarnings = await setPerformed(item, done, req.user);

    // Crea (o cancela) el seguimiento de este tratamiento. Si falla, el tratamiento queda marcado igual.
    let followUp = null;
    try {
      followUp = await syncForItem(id, done, req.user);
    } catch (e) {
      console.error('No se pudo crear el seguimiento:', e.message);
    }
    res.json({ ...item, done, followUp, supplyWarnings });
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
    const id = parseInt(req.params.id);
    const quote = await prisma.quote.update({ where: { id }, data: { status }, include });

    // Un presupuesto rechazado ya no necesita sus pedidos de producto
    if (status === 'REJECTED') {
      await prisma.restockRequest.updateMany({
        where: { quoteItem: { quoteId: id }, status: { in: ['OPEN', 'ORDERED'] } },
        data: { status: 'CANCELLED', notes: 'Presupuesto rechazado' }
      });
    }
    res.json(shape(quote));
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;
