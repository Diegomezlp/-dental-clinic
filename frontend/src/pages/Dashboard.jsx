import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api from '../services/api';
import { localToday, toStr, fromStr, addDays, weekStart, monthBounds, addMonths } from '../services/dates';

const DAY_NAMES = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const hhmm = (iso) => new Date(iso).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });

const STATUS = {
  SCHEDULED: { text: 'Programada', cls: 'bg-blue-100 text-blue-700' },
  CONFIRMED: { text: 'Confirmada', cls: 'bg-dental-100 text-dental-700' },
  COMPLETED: { text: 'Completada', cls: 'bg-green-100 text-green-700' },
  CANCELLED: { text: 'Cancelada', cls: 'bg-red-100 text-red-700' }
};

// Tarjeta que lleva al módulo al hacer clic
const StatCard = ({ to, icon, label, value, color }) => (
  <Link to={to} className={`block bg-white rounded-xl shadow p-6 border-l-4 hover:shadow-md hover:bg-dental-50 transition ${color}`}>
    <div className="flex items-center justify-between">
      <div>
        <p className="text-sm text-gray-500">{label}</p>
        <p className="text-3xl font-bold text-gray-800 mt-1">{value}</p>
      </div>
      <span className="text-4xl">{icon}</span>
    </div>
  </Link>
);

export default function Dashboard() {
  const navigate = useNavigate();
  const [stats, setStats] = useState(null);
  const [appointments, setAppointments] = useState([]); // las del rango del calendario
  const [month, setMonth] = useState(localToday());     // cualquier día del mes que se ve
  const [selected, setSelected] = useState(localToday());
  const today = localToday();

  // Rango de 6 semanas que cubre el calendario
  const gridStart = weekStart(monthBounds(month)[0]);
  const gridEnd = addDays(gridStart, 41);

  useEffect(() => { api.get('/dashboard/stats').then(r => setStats(r.data)).catch(console.error); }, []);
  useEffect(() => {
    api.get(`/appointments?from=${gridStart}&to=${gridEnd}`)
      .then(r => setAppointments(r.data)).catch(console.error);
  }, [gridStart, gridEnd]);

  const byDay = {};
  appointments.forEach(a => {
    const k = toStr(new Date(a.date));
    (byDay[k] = byDay[k] || []).push(a);
  });

  const selectedList = byDay[selected] || [];
  const monthNum = fromStr(month).getMonth();
  const stock = stats?.stock;
  const alerts = stock ? stock.out.length + stock.low.length : 0;

  return (
    <div>
      <h2 className="text-2xl font-bold text-gray-800 mb-6">Panel principal</h2>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-8">
        <StatCard to={`/appointments?day=${today}`} icon="📅" label="Citas hoy" value={stats?.todayAppointments ?? '—'} color="border-dental-500" />
        <StatCard to={`/appointments?day=${today}`} icon="✅" label="Atendidos hoy" value={stats?.completedToday ?? '—'} color="border-green-500" />
        <StatCard to="/patients" icon="👥" label="Total pacientes" value={stats?.totalPatients ?? '—'} color="border-purple-500" />
        <StatCard to="/followups" icon="🔔" label="Seguimientos vencidos" value={stats?.followUpsOverdue ?? '—'} color="border-red-500" />
      </div>

      {stock && (
        <div className={`rounded-xl shadow p-6 mb-8 border-l-4 ${alerts ? 'bg-red-50 border-red-500' : 'bg-white border-green-500'}`}>
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-lg font-semibold text-gray-700">Alertas de inventario</h3>
            <Link to="/inventory" className="text-sm text-dental-600 hover:underline">Ir a Inventario →</Link>
          </div>
          {alerts === 0 ? (
            <p className="text-green-700 text-sm">Todos los insumos tienen existencia suficiente.</p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <p className="text-sm font-semibold text-red-700 mb-2">Sin existencia ({stock.out.length})</p>
                {stock.out.length === 0 ? <p className="text-sm text-gray-400">Ninguno.</p> : (
                  <ul className="text-sm space-y-1">
                    {stock.out.map(i => (
                      <li key={i.id}>
                        <Link to="/inventory" className="flex justify-between bg-white rounded-lg px-3 py-1 border border-red-200 hover:bg-red-100">
                          <span>{i.name}</span><b className="text-red-700">0 {i.unit}</b>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <p className="text-sm font-semibold text-orange-700 mb-2">Por agotarse ({stock.low.length})</p>
                {stock.low.length === 0 ? <p className="text-sm text-gray-400">Ninguno.</p> : (
                  <ul className="text-sm space-y-1">
                    {stock.low.map(i => (
                      <li key={i.id}>
                        <Link to="/inventory" className="flex justify-between bg-white rounded-lg px-3 py-1 border border-orange-200 hover:bg-orange-50">
                          <span>{i.name}</span>
                          <span><b className="text-orange-700">{i.stock} {i.unit}</b> <span className="text-gray-400">(mínimo {i.minStock})</span></span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl shadow p-4">
          <div className="flex items-center justify-between mb-3">
            <button onClick={() => setMonth(addMonths(month, -1))} className="px-3 py-1 border rounded-lg hover:bg-gray-50">←</button>
            <h3 className="font-semibold text-gray-700 capitalize">
              {fromStr(month).toLocaleDateString('es', { month: 'long', year: 'numeric' })}
            </h3>
            <button onClick={() => setMonth(addMonths(month, 1))} className="px-3 py-1 border rounded-lg hover:bg-gray-50">→</button>
          </div>
          <div className="grid grid-cols-7 text-center text-xs text-gray-500 mb-1">
            {DAY_NAMES.map(n => <div key={n} className="py-1">{n}</div>)}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {Array.from({ length: 42 }, (_, i) => {
              const d = addDays(gridStart, i);
              const dd = fromStr(d);
              const count = (byDay[d] || []).filter(a => a.status !== 'CANCELLED').length;
              const other = dd.getMonth() !== monthNum;
              return (
                <button key={d} onClick={() => setSelected(d)}
                  className={`border rounded-lg py-2 text-sm hover:bg-dental-50 ${other ? 'bg-gray-50 text-gray-300' : ''} ${d === today ? 'ring-2 ring-dental-500' : ''} ${d === selected ? 'bg-dental-100 font-bold' : ''}`}>
                  <div>{dd.getDate()}</div>
                  <div className={`text-[10px] ${count ? 'text-dental-700 font-semibold' : 'text-transparent'}`}>{count || 0} cita{count === 1 ? '' : 's'}</div>
                </button>
              );
            })}
          </div>
          <div className="flex justify-between mt-3 text-sm">
            <button onClick={() => { setMonth(today); setSelected(today); }} className="text-dental-600 hover:underline">Hoy</button>
            <Link to={`/appointments?day=${selected}`} className="text-dental-600 hover:underline">Abrir en Citas →</Link>
          </div>
        </div>

        <div className="bg-white rounded-xl shadow p-6">
          <h3 className="text-lg font-semibold text-gray-700 mb-4 capitalize">
            {selected === today ? 'Citas de hoy' : `Citas del ${fromStr(selected).toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' })}`}
          </h3>
          {selectedList.length === 0 ? (
            <p className="text-gray-400">No hay citas para este día.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-gray-500 border-b">
                  <th className="pb-2">Hora</th>
                  <th className="pb-2">Paciente</th>
                  <th className="pb-2">Doctor</th>
                  <th className="pb-2">Estado</th>
                </tr>
              </thead>
              <tbody>
                {selectedList.map((a) => (
                  <tr key={a.id} onClick={() => navigate(`/appointments?day=${selected}`)}
                    className={`border-b last:border-0 cursor-pointer hover:bg-dental-50 ${a.status === 'CANCELLED' ? 'opacity-50' : ''}`}>
                    <td className="py-2">{hhmm(a.date)}</td>
                    <td className="py-2">
                      <Link to={`/patients/${a.patientId}`} onClick={(e) => e.stopPropagation()} className="text-dental-700 hover:underline">
                        {a.patient.firstName} {a.patient.lastName}
                      </Link>
                    </td>
                    <td className="py-2">{a.dentist?.name}</td>
                    <td className="py-2">
                      <span className={`px-2 py-1 rounded-full text-xs font-medium ${STATUS[a.status].cls}`}>{STATUS[a.status].text}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
