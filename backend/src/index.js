const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
require('dotenv').config();

const auth = require('./middleware/auth');
const audit = require('./middleware/audit');
const { apiLimiter } = require('./middleware/rateLimit');
const crypto = require('crypto');
const followUpJob = require('./jobs/followups');

// Sin esta clave los logins fallan. Mejor avisar al arrancar.
if (!process.env.JWT_SECRET) {
  console.error('FALTA la variable JWT_SECRET. El servidor no puede arrancar.');
  process.exit(1);
}
if (process.env.JWT_SECRET.length < 32) {
  console.warn('AVISO: JWT_SECRET es corta. Usa 32 caracteres o mas.');
}

const app = express();

// Render pone un proxy delante: asi se ve la IP real de cada persona
app.set('trust proxy', 1);

app.use(helmet());

// FRONTEND_URL = direccion de tu pagina (sin "/" al final). Varias, separadas por coma.
// Si no esta definida, se acepta cualquier origen.
const allowed = (process.env.FRONTEND_URL || '')
  .split(',')
  .map((s) => s.trim().replace(/\/$/, ''))
  .filter(Boolean);
app.use(cors({ origin: allowed.length ? allowed : true }));

// Las fotos y documentos (/api/records) traen datos grandes. Esa ruta lee su cuerpo mas abajo,
// y solo despues de comprobar quien es. Todo lo demas se limita a 100 KB.
const smallJson = express.json({ limit: '100kb' });
app.use((req, res, next) => (req.path.startsWith('/api/records') ? next() : smallJson(req, res, next)));
app.use('/api', apiLimiter);
app.use(audit);

const ALL = ['ADMIN', 'DENTIST', 'RECEPTIONIST', 'ASSISTANT'];

// Quien puede entrar a cada modulo
app.use('/api/auth', require('./routes/auth'));
app.use('/api/patients', auth, auth.access(ALL), require('./routes/patients'));
app.use('/api/appointments', auth, auth.access(ALL), require('./routes/appointments'));
// Doctores sin usuario: todos ven; solo administrador y odontologo crean o editan.
app.use('/api/doctors', auth, auth.access(ALL, ['ADMIN', 'DENTIST']), require('./routes/doctors'));
app.use('/api/dashboard', auth, auth.access(ALL), require('./routes/dashboard'));
app.use('/api/odontogram', auth, auth.access(['ADMIN', 'DENTIST', 'ASSISTANT']), require('./routes/odontogram'));
// Ven: administrador, odontologo y recepcion. Editan precios y seguimientos: administrador y odontologo.
app.use('/api/treatments', auth, auth.access(['ADMIN', 'DENTIST', 'RECEPTIONIST'], ['ADMIN', 'DENTIST']), require('./routes/treatments'));
// Ven: administrador, odontologo, recepcion y asistente (el asistente solo para cobrar). Crean y cambian: sin el asistente.
app.use('/api/quotes', auth, auth.access(['ADMIN', 'DENTIST', 'RECEPTIONIST', 'ASSISTANT'], ['ADMIN', 'DENTIST', 'RECEPTIONIST']), require('./routes/quotes'));
// Finanzas completas: administrador y recepcion. Cobrar (registrar un pago): tambien odontologo y asistente.
const financeFull = auth.access(['ADMIN', 'RECEPTIONIST']);
const chargeOnly = auth.access(['ADMIN', 'DENTIST', 'ASSISTANT', 'RECEPTIONIST']);
app.use('/api/finance', auth, (req, res, next) => (req.method === 'POST' && req.path === '/payments' ? chargeOnly : financeFull)(req, res, next), require('./routes/finance'));
app.use('/api/inventory', auth, auth.access(['ADMIN', 'DENTIST', 'ASSISTANT']), require('./routes/inventory'));
app.use('/api/users', auth, auth.access(['ADMIN']), require('./routes/users'));
app.use('/api/clinic', auth, auth.access(ALL), require('./routes/clinic'));
// Cada ruta de adentro revisa el rol (foto de perfil: todos; evidencias: ADMIN, DENTIST, ASSISTANT)
app.use('/api/records', auth, auth.access(ALL), express.json({ limit: '15mb' }), require('./routes/records'));
app.use('/api/followups', auth, auth.access(ALL, ['ADMIN', 'DENTIST', 'RECEPTIONIST']), require('./routes/followups'));

// Para un servicio externo que "despierte" la revision diaria (opcional).
// Necesita la variable CRON_SECRET en Render y el encabezado x-cron-secret.
const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
app.post('/api/jobs/followups', async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (!secret || !crypto.timingSafeEqual(sha(req.headers['x-cron-secret'] || ''), sha(secret))) {
    return res.status(401).json({ error: 'No autorizado' });
  }
  try {
    res.json(await followUpJob.runNow('externa'));
  } catch (err) {
    res.status(500).json({ error: 'La revisión falló' });
  }
});

// Health check para Render
app.get('/health', (req, res) => {
  res.json({ status: 'ok', message: 'Clinica Dental API funcionando' });
});

// Ruta que no existe
app.use((req, res) => {
  res.status(404).json({ error: 'Ruta no encontrada' });
});

// Errores generales (por ejemplo, un JSON mal escrito)
app.use((err, req, res, next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'El JSON enviado no es válido' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Los datos enviados son demasiado grandes' });
  }
  console.error(err);
  res.status(500).json({ error: 'Error interno del servidor' });
});

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`Servidor corriendo en puerto ${PORT}`);
  followUpJob.start();
});
