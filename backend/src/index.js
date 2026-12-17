// Arranque del servidor: lee la configuracion, abre el puerto e inicia la tarea diaria.
// La aplicacion en si esta en app.js (asi se puede probar sin abrir un puerto).
require('dotenv').config();

// Sin esta clave los logins fallan. Mejor avisar al arrancar.
if (!process.env.JWT_SECRET) {
  console.error('FALTA la variable JWT_SECRET. El servidor no puede arrancar.');
  process.exit(1);
}
if (process.env.JWT_SECRET.length < 32) {
  console.warn('AVISO: JWT_SECRET es corta. Usa 32 caracteres o mas.');
}

const app = require('./app');
const followUpJob = require('./jobs/followups');

const PORT = process.env.PORT || 3001;
app.listen(PORT, () => {
  console.log(`Servidor corriendo en puerto ${PORT}`);
  followUpJob.start();
});
