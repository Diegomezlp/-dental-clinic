// Lista unica de modulos: la usan el menu y la pantalla de Ayuda.
// Los roles deben coincidir con los permisos del servidor (backend/src/index.js).
export const ALL = ['ADMIN', 'DENTIST', 'RECEPTIONIST', 'ASSISTANT'];

export const ROLE_NAMES = {
  ADMIN: 'Administrador',
  DENTIST: 'Odontólogo',
  RECEPTIONIST: 'Recepcionista',
  ASSISTANT: 'Asistente'
};

export const MODULES = [
  { key: 'dashboard', to: '/', end: true, icon: '📊', name: 'Dashboard', roles: ALL,
    what: 'Resumen del día: citas, atendidos, pacientes y seguimientos vencidos.' },
  { key: 'patients', to: '/patients', icon: '👥', name: 'Pacientes', roles: ALL,
    what: 'Datos, alergias y antecedentes. Su ficha junta todo lo del paciente.' },
  { key: 'appointments', to: '/appointments', icon: '📅', name: 'Citas', roles: ALL,
    what: 'Agenda por día, semana o mes. No deja dos citas a la misma hora.' },
  { key: 'followups', to: '/followups', icon: '🔔', name: 'Seguimientos', roles: ALL,
    what: 'Pacientes que deben volver a un control, con avisos antes de la fecha.' },
  { key: 'odontogram', to: '/odontogram', icon: '🦷', name: 'Odontograma',
    roles: ['ADMIN', 'DENTIST', 'ASSISTANT'],
    what: 'La boca del paciente: estado de cada diente y su historial.' },
  { key: 'treatments', to: '/treatments', icon: '💊', name: 'Tratamientos',
    roles: ['ADMIN', 'DENTIST', 'RECEPTIONIST'],
    what: 'Lista de precios y cada cuánto vuelve el paciente.' },
  { key: 'quotes', to: '/quotes', icon: '🧾', name: 'Presupuestos',
    roles: ['ADMIN', 'DENTIST', 'RECEPTIONIST', 'ASSISTANT'],
    what: 'Qué se le hará al paciente y cuánto cuesta. Aquí se marca lo realizado.' },
  { key: 'finance', to: '/finance', icon: '💰', name: 'Finanzas', roles: ['ADMIN', 'RECEPTIONIST'],
    what: 'Cobros, abonos, lo que se debe y los gastos de la clínica.' },
  { key: 'inventory', to: '/inventory', icon: '📦', name: 'Inventario',
    roles: ['ADMIN', 'DENTIST', 'ASSISTANT'],
    what: 'Insumos, entradas y salidas, proveedores y aviso de poco stock.' },
  { key: 'doctors', to: '/doctors', icon: '\u{1FA7A}', name: 'Doctores', roles: ['ADMIN', 'DENTIST'],
    what: 'Doctores que atienden pero no tienen usuario.' },
  { key: 'users', to: '/users', icon: '🔐', name: 'Usuarios', roles: ['ADMIN'],
    what: 'Quién entra al sistema, qué puede hacer y qué cambió cada quien.' },
  { key: 'help', to: '/help', icon: '❓', name: 'Ayuda', roles: ALL,
    what: 'Este mapa: cómo se conectan los módulos.' }
];

export const moduleByKey = Object.fromEntries(MODULES.map(m => [m.key, m]));
