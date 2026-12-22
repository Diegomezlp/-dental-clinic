const express = require('express');
const router = express.Router();
const prisma = require('../prisma');
const auth = require('../middleware/auth');
const { startOfDay, HOUR } = require('../time');
const { counts } = require('../services/followups');

// GET /api/dashboard/stats
router.get('/stats', auth, async (req, res) => {
  try {
    const today = startOfDay();
    const tomorrow = new Date(today.getTime() + 24 * HOUR);

    const [todayAppointments, totalPatients, completedToday, followUps] = await Promise.all([
      prisma.appointment.count({
        where: { date: { gte: today, lt: tomorrow }, status: { not: 'CANCELLED' }, patient: { deletedAt: null } }
      }),
      prisma.patient.count({ where: { deletedAt: null } }),
      prisma.appointment.count({
        where: { date: { gte: today, lt: tomorrow }, status: 'COMPLETED', patient: { deletedAt: null } }
      }),
      counts()
    ]);

    // Alertas de inventario: solo para quien ve Inventario
    let stock = null;
    if (['ADMIN', 'DENTIST', 'ASSISTANT'].includes(req.user.role)) {
      const items = await prisma.inventoryItem.findMany({
        where: { active: true },
        select: { id: true, name: true, unit: true, stock: true, minStock: true },
        orderBy: { name: 'asc' }
      });
      stock = {
        out: items.filter(i => i.stock <= 0),
        low: items.filter(i => i.stock > 0 && i.stock <= i.minStock)
      };
    }

    res.json({
      stock,
      todayAppointments,
      totalPatients,
      completedToday,
      followUpsOverdue: followUps.overdue,
      followUpsUpcoming: followUps.upcoming
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
