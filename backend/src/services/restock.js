const prisma = require('../prisma');

// Crea el aviso de pedido para una linea de presupuesto. Uno solo por linea:
// si ya existe y sigue abierto, solo se actualiza la cantidad; si estaba cerrado, se vuelve a abrir.
async function ensureRestock(db, { inventoryItemId, quoteItemId, quantity, userName }) {
  const existing = await db.restockRequest.findUnique({ where: { quoteItemId } });
  if (!existing) {
    return db.restockRequest.create({
      data: { inventoryItemId, quoteItemId, quantity, createdByName: userName || null }
    });
  }
  const stillOpen = existing.status === 'OPEN' || existing.status === 'ORDERED';
  return db.restockRequest.update({
    where: { id: existing.id },
    data: { quantity, inventoryItemId, ...(stillOpen ? {} : { status: 'OPEN', notes: null }) }
  });
}

// Si ya hay existencia suficiente (llego el pedido o se registro una entrada), el aviso se cierra solo.
async function resolveCovered() {
  const open = await prisma.restockRequest.findMany({
    where: { status: { in: ['OPEN', 'ORDERED'] } },
    include: { inventoryItem: { select: { stock: true } } }
  });
  const ids = open.filter(r => r.inventoryItem.stock >= r.quantity).map(r => r.id);
  if (ids.length) {
    await prisma.restockRequest.updateMany({
      where: { id: { in: ids }, status: { in: ['OPEN', 'ORDERED'] } },
      data: { status: 'DONE', notes: 'Ya hay existencia' }
    });
  }
  return ids.length;
}

module.exports = { ensureRestock, resolveCovered };
