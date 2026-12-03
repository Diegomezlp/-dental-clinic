const express = require('express');
const router = express.Router();

// Datos de la clinica para los documentos impresos.
// Se cambian en Render, en Environment: CLINIC_NAME, CLINIC_ADDRESS, CLINIC_PHONE, CLINIC_EMAIL
router.get('/', (req, res) => {
  res.json({
    name: process.env.CLINIC_NAME || 'Clínica Dental',
    address: process.env.CLINIC_ADDRESS || '',
    phone: process.env.CLINIC_PHONE || '',
    email: process.env.CLINIC_EMAIL || ''
  });
});

module.exports = router;
