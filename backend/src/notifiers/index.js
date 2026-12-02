// Canales para avisar al paciente.
//
// Para conectar un canal real:
//   1. Pon la variable en Render (EMAIL_ENABLED=true o WHATSAPP_ENABLED=true) mas sus claves.
//   2. Escribe el envio real dentro de send() del canal.
// Mientras no este conectado, los avisos de ese canal quedan como "No enviado" en el historial.

const CLINIC = () => process.env.CLINIC_NAME || 'Clínica Dental';

const channels = {
  EMAIL: {
    isConfigured: () => process.env.EMAIL_ENABLED === 'true' && Boolean(process.env.SMTP_HOST),
    target: (patient) => patient.email,
    // message = { to, subject, text }
    async send(message) {
      // PENDIENTE: conectar aqui el proveedor de correo (por ejemplo nodemailer con SMTP).
      throw new Error('El envío por correo todavía no está conectado');
    }
  },
  WHATSAPP: {
    isConfigured: () => process.env.WHATSAPP_ENABLED === 'true' && Boolean(process.env.WHATSAPP_TOKEN),
    target: (patient) => patient.phone,
    // message = { to, text }
    async send(message) {
      // PENDIENTE: conectar aqui WhatsApp Business API (Meta Cloud API, Twilio, etc.).
      throw new Error('El envío por WhatsApp todavía no está conectado');
    }
  }
};

const dateText = (d) =>
  new Date(d).toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

// Texto del aviso segun el momento
function buildMessage(followUp, kind, channel) {
  const p = followUp.patient;
  const t = followUp.treatment.name;
  const when = dateText(new Date(followUp.dueDate.getTime() + 12 * 3600e3));
  let line;
  if (kind === 'BEFORE_7') line = `le recordamos que dentro de 7 días (${when}) toca su control de ${t}.`;
  else if (kind === 'BEFORE_1') line = `le recordamos que mañana (${when}) toca su control de ${t}.`;
  else line = `hoy (${when}) toca su control de ${t}.`;
  const text = `Hola ${p.firstName}, ${line} Escríbanos para agendar su cita. ${CLINIC()}`;

  if (channel === 'EMAIL') {
    return { to: p.email, subject: `Control de ${t} - ${CLINIC()}`, text };
  }
  return { to: p.phone, text };
}

module.exports = {
  get: (channel) => channels[channel],
  buildMessage
};
