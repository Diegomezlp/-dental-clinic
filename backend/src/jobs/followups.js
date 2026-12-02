const cron = require('node-cron');
const { runAlerts } = require('../services/followups');

let running = false;
let lastRun = 0;

// Corre la revision una sola vez a la vez
async function runNow(reason = 'manual') {
  if (running) return { skipped: true, reason: 'Ya hay una revisión en curso' };
  running = true;
  try {
    const result = await runAlerts();
    lastRun = Date.now();
    console.log(`[seguimientos] revisión (${reason}):`, JSON.stringify(result));
    return result;
  } catch (err) {
    console.error(`[seguimientos] revisión falló (${reason}):`, err.message);
    throw err;
  } finally {
    running = false;
  }
}

// Revisa si pasaron mas de 10 minutos desde la ultima vez. No espera el resultado.
function maybeRun(reason = 'panel') {
  if (running || Date.now() - lastRun < 10 * 60 * 1000) return;
  runNow(reason).catch(() => {});
}

// Todos los dias a las 8:00 (hora de Guatemala) y una vez al arrancar el servidor.
// En Render gratis el servidor se duerme: al despertar se hace la revision pendiente.
function start() {
  cron.schedule('0 8 * * *', () => runNow('diaria').catch(() => {}), {
    timezone: process.env.CRON_TZ || 'America/Guatemala'
  });
  setTimeout(() => runNow('arranque').catch(() => {}), 15000);
}

module.exports = { start, runNow, maybeRun };
