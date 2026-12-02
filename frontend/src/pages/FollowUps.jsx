import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api';

const KIND = { BEFORE_7: 'Faltaban 7 días', BEFORE_1: 'Faltaba 1 día', DUE: 'Día del control' };
const CHANNEL = { APP: 'En el sistema', EMAIL: 'Correo', WHATSAPP: 'WhatsApp' };
const ALERT_STATUS = {
  QUEUED: { text: 'En cola', cls: 'bg-gray-100 text-gray-600' },
  SENDING: { text: 'Enviando', cls: 'bg-blue-100 text-blue-700' },
  SENT: { text: 'Enviado', cls: 'bg-green-100 text-green-700' },
  FAILED: { text: 'Falló', cls: 'bg-red-100 text-red-700' },
  SKIPPED: { text: 'No enviado', cls: 'bg-yellow-100 text-yellow-700' }
};
const CLOSED = {
  ATTENDED: { text: 'Atendido', cls: 'bg-green-100 text-green-700' },
  CANCELLED: { text: 'Cancelado', cls: 'bg-gray-100 text-gray-600' }
};
const BUCKETS = {
  overdue: { label: 'Vencidos', cls: 'border-red-500', badge: 'bg-red-100 text-red-700' },
  upcoming: { label: 'Próximos (7 días)', cls: 'border-orange-500', badge: 'bg-orange-100 text-orange-700' },
  pending: { label: 'Pendientes', cls: 'border-dental-500', badge: 'bg-blue-100 text-blue-700' }
};

const day = (iso) => new Date(iso).toLocaleDateString('es', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' });
// dueDate es medianoche de Guatemala (06:00 UTC). A mediodia UTC cae en el dia correcto.
const dueDay = (iso) => new Date(new Date(iso).getTime() + 6 * 3600e3).toLocaleDateString('es', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' });
const dueInput = (iso) => new Date(new Date(iso).getTime() + 6 * 3600e3).toISOString().slice(0, 10);

const daysText = (d) => {
  if (d < 0) return `Vencido hace ${-d} ${d === -1 ? 'día' : 'días'}`;
  if (d === 0) return 'Hoy';
  if (d === 1) return 'Mañana';
  return `En ${d} días`;
};

function whatsappLink(f) {
  let digits = (f.patient.phone || '').replace(/\D/g, '');
  if (digits.length === 8) digits = '502' + digits; // Guatemala
  const text = `Hola ${f.patient.firstName}, le recordamos su control de ${f.treatment.name}. Escríbanos para agendar su cita.`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

export default function FollowUps() {
  const me = JSON.parse(localStorage.getItem('user') || '{}');
  const canWrite = ['ADMIN', 'DENTIST', 'RECEPTIONIST'].includes(me.role);

  const [tab, setTab] = useState('overdue');
  const [summary, setSummary] = useState(null);
  const [list, setList] = useState([]);
  const [history, setHistory] = useState(null);
  const [editing, setEditing] = useState(null); // { id, date }
  const [running, setRunning] = useState(false);

  const loadSummary = () => api.get('/followups/summary').then(r => setSummary(r.data)).catch(console.error);

  const load = () => {
    loadSummary();
    if (tab === 'history') {
      api.get('/followups/history').then(r => setHistory(r.data)).catch(console.error);
    } else {
      api.get('/followups' + (tab === 'all' ? '' : `?bucket=${tab}`)).then(r => setList(r.data)).catch(console.error);
    }
  };

  useEffect(() => { load(); }, [tab]);

  const run = async (fn) => {
    try { await fn(); load(); }
    catch (err) { alert('Error: ' + (err.response?.data?.error || err.message)); }
  };

  const saveDate = (f) => run(async () => {
    await api.put(`/followups/${f.id}/date`, { dueDate: editing.date });
    setEditing(null);
  });

  const attend = (f) => {
    const notes = window.prompt(`Marcar como atendido a ${f.patient.firstName} ${f.patient.lastName}.\n\nNota (opcional):`, '');
    if (notes === null) return;
    run(() => api.put(`/followups/${f.id}/attend`, { notes }));
  };

  const cancel = (f) => {
    if (!window.confirm('¿Ya no se necesita este seguimiento?')) return;
    run(() => api.put(`/followups/${f.id}/cancel`, {}));
  };

  const checkNow = async () => {
    setRunning(true);
    try {
      const r = await api.post('/followups/run');
      alert(`Revisión lista.\nSeguimientos revisados: ${r.data.checked ?? 0}\nAvisos nuevos: ${r.data.created ?? 0}`);
      load();
    } catch (err) {
      alert('Error: ' + (err.response?.data?.error || err.message));
    } finally {
      setRunning(false);
    }
  };

  const Card = ({ k, value }) => (
    <button onClick={() => setTab(k)}
      className={`bg-white rounded-xl shadow p-5 border-l-4 text-left hover:bg-gray-50 ${BUCKETS[k].cls} ${tab === k ? 'ring-2 ring-dental-500' : ''}`}>
      <p className="text-sm text-gray-500">{BUCKETS[k].label}</p>
      <p className="text-3xl font-bold text-gray-800 mt-1">{value ?? '—'}</p>
    </button>
  );

  const tabCls = (t) =>
    `px-4 py-2 rounded-lg whitespace-nowrap ${tab === t ? 'bg-dental-600 text-white' : 'bg-white text-gray-600 hover:bg-dental-50'}`;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <h2 className="text-2xl font-bold text-gray-800">Seguimientos</h2>
        {me.role === 'ADMIN' && (
          <button onClick={checkNow} disabled={running}
            className="px-4 py-2 rounded-lg border bg-white hover:bg-gray-50 disabled:opacity-50">
            {running ? 'Revisando...' : 'Revisar avisos ahora'}
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <Card k="overdue" value={summary?.overdue} />
        <Card k="upcoming" value={summary?.upcoming} />
        <Card k="pending" value={summary?.pending} />
        <div className="bg-white rounded-xl shadow p-5 border-l-4 border-green-500">
          <p className="text-sm text-gray-500">Atendidos este mes</p>
          <p className="text-3xl font-bold text-gray-800 mt-1">{summary?.attendedMonth ?? '—'}</p>
        </div>
      </div>

      <div className="flex gap-2 mb-6 overflow-x-auto">
        <button className={tabCls('overdue')} onClick={() => setTab('overdue')}>Vencidos</button>
        <button className={tabCls('upcoming')} onClick={() => setTab('upcoming')}>Próximos</button>
        <button className={tabCls('pending')} onClick={() => setTab('pending')}>Pendientes</button>
        <button className={tabCls('all')} onClick={() => setTab('all')}>Todos</button>
        <button className={tabCls('history')} onClick={() => setTab('history')}>Historial</button>
      </div>

      {tab !== 'history' && (
        <div className="bg-white rounded-xl shadow p-6 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-gray-500 border-b">
                <th className="pb-2">Paciente</th><th className="pb-2">Tratamiento</th>
                <th className="pb-2">Odontólogo</th><th className="pb-2">Realizado</th>
                <th className="pb-2">Próximo control</th><th className="pb-2">Contacto</th><th className="pb-2"></th>
              </tr>
            </thead>
            <tbody>
              {list.length === 0 ? (
                <tr><td colSpan={7} className="text-center text-gray-400 py-6">No hay seguimientos aquí.</td></tr>
              ) : list.map(f => (
                <tr key={f.id} className="border-b last:border-0 align-top">
                  <td className="py-2 font-medium">
                    <Link to={`/patients/${f.patient.id}`} className="text-dental-700 hover:underline">
                      {f.patient.firstName} {f.patient.lastName}
                    </Link>
                  </td>
                  <td className="py-2">{f.treatment.name}</td>
                  <td className="py-2">{f.dentist?.name || '—'}</td>
                  <td className="py-2">{new Date(f.performedAt).toLocaleDateString('es')}</td>
                  <td className="py-2">
                    {editing?.id === f.id ? (
                      <div className="flex gap-1">
                        <input type="date" value={editing.date} onChange={(e) => setEditing({ id: f.id, date: e.target.value })}
                          className="border rounded px-2 py-1" />
                        <button onClick={() => saveDate(f)} className="text-green-700 hover:underline">Guardar</button>
                        <button onClick={() => setEditing(null)} className="text-gray-500 hover:underline">X</button>
                      </div>
                    ) : (
                      <>
                        <p className="font-medium">{dueDay(f.dueDate)}</p>
                        <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${BUCKETS[f.bucket].badge}`}>
                          {daysText(f.daysLeft)}
                        </span>
                        {f.dueDate !== f.originalDueDate && (
                          <p className="text-xs text-gray-400 mt-1">Reprogramado (era {dueDay(f.originalDueDate)})</p>
                        )}
                      </>
                    )}
                  </td>
                  <td className="py-2">
                    <p>{f.patient.phone}</p>
                    <a href={whatsappLink(f)} target="_blank" rel="noopener noreferrer"
                      className="text-green-700 hover:underline text-xs">Abrir WhatsApp</a>
                  </td>
                  <td className="py-2 text-right space-x-3 whitespace-nowrap">
                    {canWrite && editing?.id !== f.id && (
                      <>
                        <button onClick={() => setEditing({ id: f.id, date: dueInput(f.dueDate) })}
                          className="text-dental-600 hover:underline">Cambiar fecha</button>
                        <button onClick={() => attend(f)} className="text-green-700 hover:underline">Atendido</button>
                        <button onClick={() => cancel(f)} className="text-gray-500 hover:underline">Quitar</button>
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'history' && history && (
        <div className="space-y-6">
          <div className="bg-white rounded-xl shadow p-6 overflow-x-auto">
            <h3 className="font-semibold mb-3">Avisos generados y enviados</h3>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-gray-500 border-b">
                  <th className="pb-2">Fecha</th><th className="pb-2">Paciente</th><th className="pb-2">Tratamiento</th>
                  <th className="pb-2">Aviso</th><th className="pb-2">Canal</th><th className="pb-2">Estado</th><th className="pb-2">Detalle</th>
                </tr>
              </thead>
              <tbody>
                {history.alerts.length === 0 ? (
                  <tr><td colSpan={7} className="text-center text-gray-400 py-6">Aún no hay avisos.</td></tr>
                ) : history.alerts.map(a => {
                  const s = ALERT_STATUS[a.status];
                  return (
                    <tr key={a.id} className="border-b last:border-0">
                      <td className="py-2">{new Date(a.createdAt).toLocaleString('es')}</td>
                      <td className="py-2">{a.followUp.patient.firstName} {a.followUp.patient.lastName}</td>
                      <td className="py-2">{a.followUp.treatment.name}</td>
                      <td className="py-2">{KIND[a.kind]}</td>
                      <td className="py-2">{CHANNEL[a.channel]}</td>
                      <td className="py-2"><span className={`px-2 py-1 rounded-full text-xs font-medium ${s.cls}`}>{s.text}</span></td>
                      <td className="py-2 text-gray-500">{a.error}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="bg-white rounded-xl shadow p-6 overflow-x-auto">
            <h3 className="font-semibold mb-3">Seguimientos cerrados</h3>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-gray-500 border-b">
                  <th className="pb-2">Paciente</th><th className="pb-2">Tratamiento</th>
                  <th className="pb-2">Control era</th><th className="pb-2">Estado</th>
                  <th className="pb-2">Cerrado</th><th className="pb-2">Nota</th>
                </tr>
              </thead>
              <tbody>
                {history.closed.length === 0 ? (
                  <tr><td colSpan={6} className="text-center text-gray-400 py-6">Aún no hay seguimientos cerrados.</td></tr>
                ) : history.closed.map(f => (
                  <tr key={f.id} className="border-b last:border-0">
                    <td className="py-2">{f.patient.firstName} {f.patient.lastName}</td>
                    <td className="py-2">{f.treatment.name}</td>
                    <td className="py-2">{dueDay(f.dueDate)}</td>
                    <td className="py-2">
                      <span className={`px-2 py-1 rounded-full text-xs font-medium ${CLOSED[f.status].cls}`}>{CLOSED[f.status].text}</span>
                    </td>
                    <td className="py-2">{new Date(f.attendedAt || f.updatedAt).toLocaleDateString('es')}</td>
                    <td className="py-2 text-gray-500">{f.notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
