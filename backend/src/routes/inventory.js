const express = require('express');
const router = express.Router();
const { PrismaClient } = require('@prisma/client');
const auth = require('../middleware/auth');
const prisma = new PrismaClient();

const { resolveCovered } = require('../services/restock');

// Precio de venta al paciente: vacio = no se vende
function parsePrice(v) {
  if (v === undefined) return undefined;
  if (v === null || String(v).trim() === '') return null;
  const n = parseFloat(v);
  if (isNaN(n) || n < 0) throw new Error('El precio de venta no es válido');
  return n;
}

const toInt = (v, def = 0) => {
  const n = parseInt(v);
  return isNaN(n) ? def : n;
};

// ---------- Proveedores ----------

// GET /api/inventory/suppliers
router.get('/suppliers', auth, async (req, res) => {
  try {
    res.json(await prisma.supplier.findMany({ orderBy: { name: 'asc' } }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/inventory/suppliers  { name, phone, email }
router.post('/suppliers', auth, async (req, res) => {
  try {
    const name = String(req.body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'El nombre es requerido' });
    const supplier = await prisma.supplier.create({
      data: { name, phone: req.body.phone || null, email: req.body.email || null }
    });
    res.status(201).json(supplier);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ---------- Insumos ----------

// GET /api/inventory/items
router.get('/items', auth, async (req, res) => {
  try {
    const items = await prisma.inventoryItem.findMany({
      include: { supplier: true },
      orderBy: { name: 'asc' }
    });
    res.json(items);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/inventory/items  { name, unit, minStock, supplierId, stock }
router.post('/items', auth, async (req, res) => {
  try {
    const name = String(req.body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'El nombre es requerido' });
    const stock = Math.max(0, toInt(req.body.stock));
    const salePrice = parsePrice(req.body.salePrice);

    const item = await prisma.$transaction(async (tx) => {
      const created = await tx.inventoryItem.create({
        data: {
          name,
          unit: req.body.unit || 'unidad',
          minStock: Math.max(0, toInt(req.body.minStock)),
          supplierId: req.body.supplierId ? toInt(req.body.supplierId) : null,
          salePrice: salePrice ?? null,
          stock
        },
        include: { supplier: true }
      });
      if (stock > 0) {
        await tx.stockMovement.create({
          data: { itemId: created.id, type: 'IN', quantity: stock, notes: 'Existencia inicial', userId: req.user.id }
        });
      }
      return created;
    });
    res.status(201).json(item);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// PUT /api/inventory/items/:id  { name?, unit?, minStock?, supplierId?, active? }
router.put('/items/:id', auth, async (req, res) => {
  try {
    const id = toInt(req.params.id);
    const data = {};
    let rename = null;
    if (req.body.name !== undefined) {
      const name = String(req.body.name).trim();
      const current = await prisma.inventoryItem.findUnique({ where: { id }, select: { name: true } });
      if (!current) return res.status(404).json({ error: 'Insumo no encontrado' });
      if (name !== current.name) {
        // Cambiar el nombre: solo ADMIN y DENTIST, con motivo. Queda en el historial.
        if (!['ADMIN', 'DENTIST'].includes(req.user.role)) {
          return res.status(403).json({ error: 'Solo el administrador y el odontologo pueden cambiar el nombre' });
        }
        if (name.length < 2 || name.length > 120) return res.status(400).json({ error: 'El nombre debe tener de 2 a 120 letras' });
        const reason = String(req.body.reason ?? '').trim();
        if (reason.length < 5 || reason.length > 300) {
          return res.status(400).json({ error: 'Escribe el motivo (de 5 a 300 letras). Queda guardado en el historial.' });
        }
        data.name = name;
        rename = { itemId: id, oldName: current.name, newName: name, reason, userId: req.user.id, userName: req.user.name, role: req.user.role };
      }
    }
    if (req.body.unit !== undefined) data.unit = req.body.unit;
    if (req.body.minStock !== undefined) data.minStock = Math.max(0, toInt(req.body.minStock));
    if (req.body.supplierId !== undefined) data.supplierId = req.body.supplierId ? toInt(req.body.supplierId) : null;
    if (req.body.active !== undefined) data.active = Boolean(req.body.active);
    const salePrice = parsePrice(req.body.salePrice);
    if (salePrice !== undefined) data.salePrice = salePrice;
    const item = await prisma.$transaction(async (tx) => {
      const updated = await tx.inventoryItem.update({ where: { id }, data, include: { supplier: true } });
      if (rename) await tx.inventoryChange.create({ data: rename });
      return updated;
    });
    res.json(item);
  } catch (err) {
    res.status(400).json({ error: err.code === 'P2002' ? 'Ya existe un insumo con ese nombre' : err.message });
  }
});

// GET /api/inventory/items/changes   -> historial de cambios de nombre (solo ADMIN y DENTIST)
router.get('/items/changes', auth, async (req, res) => {
  if (!['ADMIN', 'DENTIST'].includes(req.user.role)) return res.status(403).json({ error: 'No tienes permiso para esta accion' });
  try {
    const where = req.query.itemId ? { itemId: toInt(req.query.itemId) } : {};
    res.json(await prisma.inventoryChange.findMany({ where, orderBy: { createdAt: 'desc' }, take: 300 }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---------- Movimientos ----------

// GET /api/inventory/movements
router.get('/movements', auth, async (req, res) => {
  try {
    const movements = await prisma.stockMovement.findMany({
      // reversal: si ya fue anulado, trae la anulacion
      include: { item: true, reversal: { select: { id: true, createdAt: true } } },
      orderBy: { createdAt: 'desc' },
      take: 150
    });
    res.json(movements);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST /api/inventory/movements  { itemId, type: IN|OUT, quantity, notes }
router.post('/movements', auth, async (req, res) => {
  try {
    const itemId = toInt(req.body.itemId);
    const quantity = toInt(req.body.quantity);
    const { type, notes } = req.body;

    if (!itemId || quantity <= 0 || !['IN', 'OUT'].includes(type)) {
      return res.status(400).json({ error: 'Insumo, tipo y cantidad mayor a 0 son requeridos' });
    }

    const movement = await prisma.$transaction(async (tx) => {
      if (type === 'IN') {
        await tx.inventoryItem.update({
          where: { id: itemId },
          data: { stock: { increment: quantity } }
        });
      } else {
        // Solo descuenta si alcanza; evita existencias negativas
        const r = await tx.inventoryItem.updateMany({
          where: { id: itemId, stock: { gte: quantity } },
          data: { stock: { decrement: quantity } }
        });
        if (r.count === 0) throw new Error('No hay suficientes existencias');
      }
      return tx.stockMovement.create({
        data: { itemId, type, quantity, notes: notes || null, userId: req.user.id },
        include: { item: true }
      });
    });
    res.status(201).json(movement);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ---------- Correcciones (solo administrador y odontologo, siempre con motivo) ----------
// El historial NO se borra ni se edita. Un error se corrige con un movimiento nuevo que lo anula,
// o con un ajuste al conteo real. Asi siempre se sabe que paso, quien lo hizo y por que.

const mayCorrect = (req, res, next) =>
  ['ADMIN', 'DENTIST'].includes(req.user.role)
    ? next()
    : res.status(403).json({ error: 'Solo el administrador y el odontólogo pueden corregir existencias' });

function readReason(body) {
  const reason = String(body?.reason ?? '').trim();
  if (reason.length < 5) throw Object.assign(new Error('Escribe el motivo (mínimo 5 letras). Queda guardado en el historial.'), { status: 400 });
  if (reason.length > 300) throw Object.assign(new Error('El motivo es muy largo (máximo 300 letras).'), { status: 400 });
  return reason;
}

// POST /api/inventory/movements/:id/reverse  { reason }
// Anula un movimiento hecho por error: crea el movimiento contrario y deja el original marcado como anulado.
router.post('/movements/:id/reverse', auth, mayCorrect, async (req, res) => {
  try {
    const id = toInt(req.params.id);
    const reason = readReason(req.body);

    const result = await prisma.$transaction(async (tx) => {
      const m = await tx.stockMovement.findUnique({ where: { id }, include: { reversal: true, item: true } });
      if (!m) throw Object.assign(new Error('Movimiento no encontrado'), { status: 404 });
      if (m.reversesId) throw Object.assign(new Error('Este movimiento ya es una anulación. Si te equivocaste, haz un ajuste de existencia.'), { status: 409 });
      if (m.reversal) throw Object.assign(new Error('Este movimiento ya fue anulado.'), { status: 409 });
      const fromQuote = ['SALE', 'SALE_RETURN', 'USAGE', 'USAGE_RETURN'].includes(m.source) || /^(Venta|Devoluci|Uso en)/.test(m.notes || '');
      if (fromQuote) {
        throw Object.assign(new Error('Este movimiento viene de un presupuesto. Corrígelo desmarcando "entregado" en el presupuesto.'), { status: 409 });
      }
      if (m.source === 'CORRECTION') {
        throw Object.assign(new Error('Una corrección no se anula. Haz otro ajuste de existencia con el conteo real.'), { status: 409 });
      }

      const opposite = m.type === 'IN' ? 'OUT' : 'IN';
      if (opposite === 'OUT') {
        // Anular una entrada = sacar lo que entró. Solo si todavia esta en el inventario.
        const dec = await tx.inventoryItem.updateMany({
          where: { id: m.itemId, stock: { gte: m.quantity } },
          data: { stock: { decrement: m.quantity } }
        });
        if (dec.count === 0) {
          throw Object.assign(new Error(
            `No se puede anular: esa entrada fue de ${m.quantity} y hoy solo hay ${m.item.stock} de "${m.item.name}". ` +
            'Parte ya se usó. Haz un ajuste de existencia con el conteo real.'
          ), { status: 400 });
        }
      } else {
        await tx.inventoryItem.update({ where: { id: m.itemId }, data: { stock: { increment: m.quantity } } });
      }

      return tx.stockMovement.create({
        data: {
          itemId: m.itemId,
          type: opposite,
          quantity: m.quantity,
          notes: `Anulación del movimiento #${m.id}`,
          reason,
          source: 'CORRECTION',
          reversesId: m.id,
          userId: req.user.id
        },
        include: { item: true }
      });
    });
    res.status(201).json(result);
  } catch (err) {
    // Dos personas anulando a la vez: la base permite solo una anulacion
    if (err.code === 'P2002') return res.status(409).json({ error: 'Este movimiento ya fue anulado.' });
    res.status(err.status || 400).json({ error: err.message });
  }
});

// POST /api/inventory/items/:id/adjust  { newStock, reason }
// Ajusta la existencia al conteo real. Guarda la diferencia como un movimiento de correccion.
router.post('/items/:id/adjust', auth, mayCorrect, async (req, res) => {
  try {
    const id = toInt(req.params.id);
    const reason = readReason(req.body);
    const raw = req.body.newStock;
    const newStock = typeof raw === 'number' ? raw : parseInt(raw);
    if (!Number.isInteger(newStock) || newStock < 0 || newStock > 1000000) {
      return res.status(400).json({ error: 'La existencia real debe ser un número entero de 0 en adelante' });
    }

    const out = await prisma.$transaction(async (tx) => {
      const item = await tx.inventoryItem.findUnique({ where: { id } });
      if (!item) throw Object.assign(new Error('Insumo no encontrado'), { status: 404 });
      const diff = newStock - item.stock;
      if (diff === 0) throw Object.assign(new Error('La existencia ya es esa. No hay nada que corregir.'), { status: 400 });

      // Solo se cambia si nadie la movio mientras tanto
      const claim = await tx.inventoryItem.updateMany({ where: { id, stock: item.stock }, data: { stock: newStock } });
      if (claim.count === 0) {
        throw Object.assign(new Error('La existencia cambió mientras corregías. Revisa el número actual e intenta de nuevo.'), { status: 409 });
      }
      const movement = await tx.stockMovement.create({
        data: {
          itemId: id,
          type: diff > 0 ? 'IN' : 'OUT',
          quantity: Math.abs(diff),
          notes: `Ajuste de existencia: de ${item.stock} a ${newStock}`,
          reason,
          source: 'CORRECTION',
          userId: req.user.id
        },
        include: { item: true }
      });
      return { movement, before: item.stock, after: newStock };
    });
    res.status(201).json(out);
  } catch (err) {
    res.status(err.status || 400).json({ error: err.message });
  }
});

// ---------- Pedidos (avisos de productos que faltan para una venta) ----------

const restockInclude = {
  inventoryItem: { select: { id: true, name: true, unit: true, stock: true, supplier: { select: { name: true, phone: true } } } },
  quoteItem: {
    select: { quoteId: true, quote: { select: { patient: { select: { firstName: true, lastName: true } } } } }
  }
};

// GET /api/inventory/restock?all=1
router.get('/restock', auth, async (req, res) => {
  try {
    await resolveCovered(); // los que ya tienen existencia se cierran solos
    const open = await prisma.restockRequest.findMany({
      where: { status: { in: ['OPEN', 'ORDERED'] } },
      include: restockInclude,
      orderBy: { createdAt: 'asc' }
    });
    const recent = req.query.all
      ? await prisma.restockRequest.findMany({
          where: { status: { in: ['DONE', 'CANCELLED'] } },
          include: restockInclude,
          orderBy: { updatedAt: 'desc' },
          take: 30
        })
      : [];
    res.json({ open, recent });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/inventory/restock/:id  { status: OPEN | ORDERED | DONE | CANCELLED }
router.put('/restock/:id', auth, async (req, res) => {
  try {
    if (!['OPEN', 'ORDERED', 'DONE', 'CANCELLED'].includes(req.body.status)) {
      return res.status(400).json({ error: 'Estado no válido' });
    }
    const r = await prisma.restockRequest.update({
      where: { id: toInt(req.params.id) },
      data: { status: req.body.status },
      include: restockInclude
    });
    res.json(r);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

module.exports = router;
