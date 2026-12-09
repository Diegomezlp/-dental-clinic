import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { MODULES, ROLE_NAMES, moduleByKey } from '../services/modules';

const me = () => JSON.parse(localStorage.getItem('user') || '{}');

// Cuadro de un modulo. Si tu rol no entra, se ve apagado con un candado.
function Node({ k, role, small }) {
  const m = moduleByKey[k];
  const allowed = m.roles.includes(role);
  const base = `rounded-xl border-2 px-3 py-2 text-center ${small ? 'text-sm' : ''}`;
  if (!allowed) {
    return (
      <div className={`${base} border-dashed border-gray-300 text-gray-400 bg-gray-50`} title="Tu rol no entra aquí">
        <span className="mr-1">{m.icon}</span>{m.name} 🔒
      </div>
    );
  }
  return (
    <Link to={m.to} className={`${base} border-dental-500 bg-white text-gray-800 hover:bg-dental-50 block`}>
      <span className="mr-1">{m.icon}</span>{m.name}
    </Link>
  );
}

const Arrow = ({ label }) => (
  <div className="flex flex-col items-center text-gray-400 text-xs px-1">
    <span className="text-xl leading-none">→</span>
    {label && <span className="max-w-[90px] text-center">{label}</span>}
  </div>
);

// Cada conexion: de donde sale, a donde llega y que pasa en medio
const LINKS = [
  { from: 'treatments', to: 'quotes', title: 'El precio viaja al presupuesto',
    text: 'Cuando eliges un tratamiento en un presupuesto, se copia su precio. Si el precio cambia después, los presupuestos viejos no cambian.' },
  { from: 'quotes', to: 'followups', title: 'Marcar "realizado" crea el seguimiento',
    text: 'En un presupuesto, marca la casilla de un tratamiento ya hecho. Si ese tratamiento tiene seguimiento, el sistema calcula la fecha del próximo control.' },
  { from: 'followups', to: 'appointments', title: 'Agendar la cita cierra el seguimiento',
    text: 'El botón "Agendar cita" abre Citas con el paciente ya elegido. Al guardar la cita, el seguimiento se cierra solo. Si cancelas la cita, vuelve a abrirse.' },
  { from: 'appointments', to: 'quotes', title: 'De la cita al presupuesto',
    text: 'En una cita, el botón "Hacer presupuesto" abre un presupuesto ya ligado a esa cita y a ese paciente. Ahí agregas lo que se vio, el tratamiento y los productos que se le venden.' },
  { from: 'quotes', to: 'inventory', title: 'Vender un producto baja el inventario',
    text: 'Al marcar un producto como entregado, se descuenta del inventario. Si no alcanza, no se descuenta y queda un aviso en Inventario, pestaña Pedidos.' },
  { from: 'quotes', to: 'finance', title: 'Lo aceptado se puede cobrar',
    text: 'Los presupuestos en estado Aceptado o Terminado aparecen en "Por cobrar". Cada cobro baja el saldo. Un borrador no se cobra.' },
  { from: 'patients', to: 'appointments', title: 'La ficha del paciente junta todo',
    text: 'En la ficha ves sus citas, presupuestos, pagos y dientes. Cada rol ve solo lo que le toca.' },
  { from: 'appointments', to: 'dashboard', title: 'El Dashboard cuenta lo del día',
    text: 'Muestra las citas de hoy, las atendidas y los seguimientos vencidos.' },
  { from: 'users', to: 'dashboard', title: 'El rol decide qué ves',
    text: 'Cada persona entra solo a los módulos de su rol. La Auditoría guarda quién cambió qué y cuándo.' }
];

const NOT_LINKED = [
  ['odontogram', 'quotes', 'El odontograma y los presupuestos no se llenan solos entre sí. Escribe el mismo número de diente en ambos.'],
  ['inventory', 'treatments', 'Los insumos que se gastan dentro de un tratamiento no se descuentan solos. Registra la salida a mano. Solo los productos que se venden al paciente se descuentan solos.'],
  ['followups', 'followups', 'WhatsApp y correo todavía no se envían solos. Usa el botón "WhatsApp" de cada seguimiento.']
];

const FAQ = [
  ['¿Por qué no salió un seguimiento al marcar un tratamiento?',
    'Revisa dos cosas. Primero, que el tratamiento tenga seguimiento en Tratamientos (columna "Seguimiento"). Segundo, que hayas marcado la casilla en el presupuesto.'],
  ['¿Por qué no aparece un presupuesto en "Por cobrar"?',
    'Porque está en Borrador o Rechazado. Cámbialo a Aceptado en Presupuestos.'],
  ['¿Por qué se cerró un seguimiento solo?',
    'Porque agendaste una cita para ese paciente cerca de la fecha del control. Lo ves en Seguimientos, pestaña Historial. Si cancelas esa cita, el seguimiento vuelve.'],
  ['¿Por qué no puedo entrar a un módulo?',
    'Tu rol no lo permite. Pídele al administrador que cambie tu rol en Usuarios.'],
  ['¿Qué hace "Atendido" si ya se cerró solo?',
    'Nada. Un seguimiento cerrado ya no sale en la lista. El botón "Ya fue atendido" sirve cuando el paciente vino sin cita agendada.'],
  ['¿Por qué dos citas no se pueden guardar a la misma hora?',
    'El sistema no deja dos citas al mismo odontólogo ni al mismo paciente a la vez. El aviso dice la hora que choca.']
];

const ROLE_ORDER = ['ADMIN', 'DENTIST', 'RECEPTIONIST', 'ASSISTANT'];

export default function Help() {
  const user = me();
  const role = user.role;
  const [open, setOpen] = useState(null);

  return (
    <div className="max-w-5xl">
      <h2 className="text-2xl font-bold text-gray-800 mb-1">Ayuda y mapa del sistema</h2>
      <p className="text-sm text-gray-500 mb-6">
        Toca cualquier cuadro para ir a ese módulo. Los cuadros con 🔒 son de otros roles.
        Tu rol: <b>{ROLE_NAMES[role] || role}</b>.
      </p>

      {/* 1. El recorrido */}
      <section className="bg-white rounded-xl shadow p-6 mb-6">
        <h3 className="font-semibold text-lg mb-1">El recorrido de un paciente</h3>
        <p className="text-sm text-gray-500 mb-4">Así pasa un paciente por el sistema, de la primera visita al control siguiente.</p>

        <div className="flex flex-wrap items-center gap-y-3 justify-center">
          <Node k="patients" role={role} />
          <Arrow label="agenda" />
          <Node k="appointments" role={role} />
          <Arrow label="revisa" />
          <Node k="odontogram" role={role} />
          <Arrow label="propone" />
          <Node k="quotes" role={role} />
        </div>

        <div className="flex flex-wrap items-start justify-center gap-6 mt-5">
          <div className="text-center">
            <p className="text-xs text-gray-400 mb-1">si lo aceptan</p>
            <Node k="finance" role={role} />
            <p className="text-xs text-gray-400 mt-1">cobros y saldo</p>
          </div>
          <div className="text-center">
            <p className="text-xs text-gray-400 mb-1">al marcar "realizado"</p>
            <Node k="followups" role={role} />
            <p className="text-xs text-gray-400 mt-1">aviso antes del control</p>
          </div>
          <div className="text-center">
            <p className="text-xs text-gray-400 mb-1">el paciente vuelve</p>
            <Node k="appointments" role={role} />
            <p className="text-xs text-gray-400 mt-1">y el seguimiento se cierra solo ↺</p>
          </div>
        </div>

        <p className="text-xs text-gray-400 mt-4 text-center">
          Aparte: <b>Tratamientos</b> alimenta los presupuestos con precios. <b>Inventario</b> y <b>Usuarios</b> trabajan por su lado.
        </p>
      </section>

      {/* 2. Conexiones */}
      <section className="mb-6">
        <h3 className="font-semibold text-lg mb-3">Cómo se conectan los módulos</h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {LINKS.map(l => (
            <div key={l.title} className="bg-white rounded-xl shadow p-4">
              <div className="flex items-center gap-2 mb-2">
                <Node k={l.from} role={role} small />
                <span className="text-gray-400">→</span>
                <Node k={l.to} role={role} small />
              </div>
              <p className="font-medium text-gray-800">{l.title}</p>
              <p className="text-sm text-gray-600 mt-1">{l.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* 3. Lo que NO se conecta solo */}
      <section className="bg-yellow-50 border border-yellow-200 rounded-xl p-5 mb-6">
        <h3 className="font-semibold text-yellow-800 mb-2">Lo que todavía se hace a mano</h3>
        <ul className="space-y-1 text-sm text-yellow-900 list-disc ml-5">
          {NOT_LINKED.map(([, , text]) => <li key={text}>{text}</li>)}
        </ul>
      </section>

      {/* 4. Modulos */}
      <section className="bg-white rounded-xl shadow p-6 mb-6">
        <h3 className="font-semibold text-lg mb-3">Para qué sirve cada módulo</h3>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-gray-500 border-b">
              <th className="pb-2">Módulo</th><th className="pb-2">Para qué sirve</th><th className="pb-2">Quién entra</th>
            </tr>
          </thead>
          <tbody>
            {MODULES.map(m => {
              const ok = m.roles.includes(role);
              return (
                <tr key={m.key} className={`border-b last:border-0 align-top ${ok ? '' : 'text-gray-400'}`}>
                  <td className="py-2 font-medium whitespace-nowrap">
                    {ok ? <Link to={m.to} className="text-dental-700 hover:underline">{m.icon} {m.name}</Link> : <>{m.icon} {m.name} 🔒</>}
                  </td>
                  <td className="py-2">{m.what}</td>
                  <td className="py-2">
                    {m.roles.length === ROLE_ORDER.length ? 'Todos' : ROLE_ORDER.filter(r => m.roles.includes(r)).map(r => ROLE_NAMES[r]).join(', ')}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      {/* 5. Preguntas */}
      <section className="bg-white rounded-xl shadow p-6">
        <h3 className="font-semibold text-lg mb-3">Preguntas frecuentes</h3>
        <div className="divide-y">
          {FAQ.map(([q, a], i) => (
            <div key={q} className="py-3">
              <button onClick={() => setOpen(open === i ? null : i)}
                className="w-full text-left flex justify-between gap-3 font-medium text-gray-800">
                <span>{q}</span>
                <span className="text-gray-400">{open === i ? '▲' : '▼'}</span>
              </button>
              {open === i && <p className="text-sm text-gray-600 mt-2">{a}</p>}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
