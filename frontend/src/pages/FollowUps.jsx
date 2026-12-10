import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api';
import { localToday } from '../services/dates';
import SearchBox from '../components/SearchBox';
import { matches } from '../services/search';

const KIND = { BEFORE_7: 'Aviso 7 días antes', BEFORE_1: 'Aviso 1 día antes', DUE: 'Aviso del día del control' };
const CHANNEL = { APP: 'Sistema', EMAIL: 'Correo', WHATSAPP: 'WhatsApp' };
const ALERT_STATUS = {
  QUEUED: { text: 'en cola', cls: 'bg-gray-100 text-gray-600' },
  SENDING: { text: 'enviando', cls: 'bg-blue-100 text-blue-700' },
  SENT: { text: 'listo', cls: 'bg-green-100 text-green-700' },
  FAILED: { text: 'falló', cls: 'bg-red-100 text-red-700' },
  SKIPPED: { text: 'no enviado', cls: 'bg-yellow-100 text-yellow-700' }
};
const BUCKETS = {
  overdue: { label: 'Vencidos', bar: 'border-red-500', badge: 'bg-red-100 text-red-700' },
  upcoming: { label: 'Próximos (7 días)', bar: 'border-orange-500', badge: 'bg-orange-100 text-orange-700' },
  pending: { label: 'Pendientes', bar: 'border-dental-500', badge: 'bg-blue-100 text-blue-700' }
};

// dueDate es medianoche de Guatemala (06:00 UTC): sumando 6 horas cae en el dia correcto
const plus6 = (iso) => new Date(new Date(iso).getTime() + 6 * 3600e3);
const dueDay = (iso) => plus6(iso).toLocaleDateString('es', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' });
const dueInput = (iso) => plus6(iso).toISOString().slice(0, 10);
const when = (iso) => new Date(iso).toLocaleDateString('es');

const daysText = (d) => {
  if (d < 0) return `Vencido hace ${-d} ${d === -1 ? 'día' : 'días'}`;
  if (d === 0) return 'Es hoy';
  if (d === 1) return 'Es mañana';
  return `Faltan ${d} días`;
};

function whatsappLink(f) {
  let digits = (f.patient.phone || '').replace(/\D/g, '');
  if (digits.length === 8) digits = '502' + digits; // Guatemala
  const text = `Hola ${f.patient.firstName}, le recordamos su control de ${f.treatment.name}. Escríbanos para agendar su cita.`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}

// Enlace a Citas con el paciente, el odontologo y el dia ya elegidos
function scheduleLink(f) {
  const due = dueInput(f.dueDate);
  const t = localToday();
  const p = new URLSearchParams({
    patientId: f.patient.id,
    day: due > t ? due : t,
    for: f.treatment.name
  });
  if (f.dentist) p.set('dentistId', f.dentist.id);
  return `/appointments?${p}`;
}

// La historia de un seguimiento: que paso y cuando
function Timeline({ f }) {
  const steps = [];
  steps.push({
    icon: '✅',
    title: 'Tratamiento realizado',
    text: [when(f.performedAt), f.quoteItem && `Presupuesto #${f.quoteItem.quoteId}`, f.dentist && f.dentist.name]
      .filter(Boolean).join(' · ')
  });
  steps.push({ icon: '🗓️', title: 'Control programado', text: dueDay(f.originalDueDate) });
  if (f.dueDate !== f.originalDueDate) {
    steps.push({ icon: '✏️', title: 'Fecha cambiada', text: `${dueDay(f.originalDueDate)} → ${dueDay(f.dueDate)}` });
  }
  ['BEFORE_7', 'BEFORE_1', 'DUE'].forEach(k => {
    const rows = (f.alerts || []).filter(a => a.kind === k);
    if (rows.length === 0) return;
    steps.push({
      icon: '🔔',
      title: KIND[k],
      text: `${when(rows[0].createdAt)} · ` + rows.map(r => `${CHANNEL[r.channel]}: ${ALERT_STATUS[r.status].text}`).join(' · ')
    });
  });
  if (f.status === 'PENDING') {
    steps.push({ icon: '⏳', title: 'Falta atenderlo', text: `Control: ${dueDay(f.dueDate)}`, last: true });
  } else if (f.status === 'ATTENDED') {
    steps.push({
      icon: '🏁',
      title: f.closedByAppointmentId ? 'Se cerró solo al agendar una cita' : 'Marcado como atendido',
      text: [f.attendedAt && when(f.attendedAt), f.notes].filter(Boolean).join(' · '),
      last: true
    });
  } else {
    steps.push({ icon: '🚫', title: 'Quitado', text: f.notes || '', last: true });
  }

  return (
    <ol className="mt-4 border-l-2 border-gray-200 ml-2 space-y-3">
      {steps.map((s, i) => (
        <li key={i} className="ml-4 relative">
          <span className="absolute -left-[26px] top-0 bg-white">{s.icon}</span>
          <p className="text-sm font-medium text-gray-800">{s.title}</p>
          {s.text && <p className="text-xs text-gray-500">{s.text}</p>}
        </li>
      ))}
    </ol>
  );
}

function FollowUpCard({ f, canWrite, readOnly, editing, setEditing, onSaveDate, onAttend, onCancel }) {
  const [open, setOpen] = useState(false);
  const bucket = BUCKETS[f.bucket];
  const bar = readOnly ? (f.status === 'ATTENDED' ? 'border-green-500' : 'border-gray-300') : bucket.bar;
  const isEditing = editing?.id === f.id;

  return (
    <div className={`bg-white rounded-xl shadow p-5 border-l-4 ${bar}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <Link to={`/patients/${f.patient.id}`} className="font-semibold text-dental-700 hover:underline">
            {f.patient.firstName} {f.patient.lastName}
          </Link>
          <p className="text-gray-800">
            {f.treatment.name}{f.quoteItem?.tooth ? ` (diente ${f.quoteItem.tooth})` : ''}
          </p>
        </div>
        {readOnly ? (
          <span className={`px-3 py-1 rounded-full text-xs font-medium ${
            f.status === 'ATTENDED' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-600'}`}>
            {f.status === 'ATTENDED' ? (f.closedByAppointmentId ? 'Cerrado al agendar cita' : 'Atendido') : 'Quitado'}
          </span>
        ) : (
          <span className={`px-3 py-1 rounded-full text-xs font-medium ${bucket.badge}`}>{daysText(f.daysLeft)}</span>
        )}
      </div>

      <p className="text-sm text-gray-500 mt-2">
        Realizado el {when(f.performedAt)}
        {f.quoteItem && (
          <> · <Link to={`/quotes?patientId=${f.patient.id}`} className="text-dental-600 hover:underline">
            Presupuesto #{f.quoteItem.quoteId}
          </Link></>
        )}
        {f.dentist && <> · {f.dentist.name}</>}
      </p>

      <div className="mt-2 text-sm">
        {isEditing ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-gray-600">Nuevo control:</span>
            <input type="date" value={editing.date} onChange={(e) => setEditing({ id: f.id, date: e.target.value })}
              className="border rounded px-2 py-1" />
            {[['+1 semana', 7], ['+1 mes', 30], ['+3 meses', 90]].map(([label, n]) => (
              <button key={label} type="button" className="px-2 py-1 border rounded-full text-xs hover:bg-dental-50"
                onClick={() => {
                  const d = new Date(editing.date + 'T00:00:00');
                  d.setDate(d.getDate() + n);
                  const p = (x) => String(x).padStart(2, '0');
                  setEditing({ id: f.id, date: `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}` });
                }}>{label}</button>
            ))}
            <button onClick={() => onSaveDate(f)} className="bg-dental-600 text-white px-3 py-1 rounded-lg hover:bg-dental-700">Guardar</button>
            <button onClick={() => setEditing(null)} className="text-gray-500 hover:underline">Cancelar</button>
          </div>
        ) : (
          <p>
            <span className="text-gray-600">Próximo control:</span> <b>{dueDay(f.dueDate)}</b>
            {f.dueDate !== f.originalDueDate && (
              <span className="text-xs text-gray-400"> · reprogramado (era {dueDay(f.originalDueDate)})</span>
            )}
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2 mt-4">
        {!readOnly && canWrite && (
          <Link to={scheduleLink(f)} className="bg-dental-600 text-white px-4 py-2 rounded-lg hover:bg-dental-700 text-sm">
            📅 Agendar cita
          </Link>
        )}
        {!readOnly && f.patient.phone && (
          <a href={whatsappLink(f)} target="_blank" rel="noopener noreferrer"
            className="px-3 py-2 rounded-lg border text-green-700 hover:bg-green-50 text-sm">
            💬 WhatsApp ({f.patient.phone})
          </a>
        )}
        {!readOnly && canWrite && !isEditing && (
          <>
            <button onClick={() => setEditing({ id: f.id, date: dueInput(f.dueDate) })}
              className="px-3 py-2 rounded-lg border hover:bg-gray-50 text-sm">✏️ Cambiar fecha</button>
            <button onClick={() => onAttend(f)}
              className="px-3 py-2 rounded-lg border hover:bg-gray-50 text-sm">✔ Ya fue atendido</button>
            <button onClick={() => onCancel(f)}
              className="px-3 py-2 text-gray-500 hover:underline text-sm">Quitar</button>
          </>
        )}
        <button onClick={() => setOpen(!open)} className="ml-auto text-sm text-dental-600 hover:underline">
          {open ? 'Ocultar historia ▲' : 'Ver historia ▼'}
        </button>
      </div>

      {open && <Timeline f={f} />}
    </div>
  );
}

export default function FollowUps() {
  const me = JSON.parse(localStorage.getItem('user') || '{}');
  const canWrite = ['ADMIN', 'DENTIST', 'RECEPTIONIST'].includes(me.role);

  const [tab, setTab] = useState('overdue');
  const [summary, setSummary] = useState(null);
  const [list, setList] = useState([]);
  const [history, setHistory] = useState(null);
  const [editing, setEditing] = useState(null); // { id, date }
  const [attendFor, setAttendFor] = useState(null); // { f, notes }
  const [notice, setNotice] = useState(null);
  const [running, setRunning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [term, setTerm] = useState('');

  const say = (text) => {
    setNotice(text);
    setTimeout(() => setNotice(null), 8000);
  };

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

  const fail = (err) => alert('Error: ' + (err.response?.data?.error || err.message));

  const saveDate = async (f) => {
    try {
      const { data } = await api.put(`/followups/${f.id}/date`, { dueDate: editing.date });
      setEditing(null);
      const near = data.alerts?.length > (f.alerts?.length || 0);
      say(`Listo: el control de ${f.patient.firstName} (${f.treatment.name}) ahora es el ${dueDay(data.dueDate)}. ` +
        (near ? 'Como queda muy cerca, ya se generó su aviso.' : 'Los avisos se generan solos 7 días y 1 día antes.'));
      load();
    } catch (err) { fail(err); }
  };

  const confirmAttend = async () => {
    setBusy(true);
    try {
      const { f, notes } = attendFor;
      await api.put(`/followups/${f.id}/attend`, { notes });
      setAttendFor(null);
      say(`Listo: ${f.patient.firstName} ${f.patient.lastName} ya fue atendido por "${f.treatment.name}". Quedó guardado en Historial.`);
      load();
    } catch (err) { fail(err); }
    finally { setBusy(false); }
  };

  const cancel = async (f) => {
    if (!window.confirm(`¿Quitar el seguimiento de ${f.treatment.name} para ${f.patient.firstName}?\nQueda guardado en Historial.`)) return;
    try {
      await api.put(`/followups/${f.id}/cancel`, {});
      say('Seguimiento quitado. Lo puedes ver en Historial.');
      load();
    } catch (err) { fail(err); }
  };

  const checkNow = async () => {
    setRunning(true);
    try {
      const r = await api.post('/followups/run');
      say(`Revisión lista. Seguimientos revisados: ${r.data.checked ?? 0}. Avisos nuevos: ${r.data.created ?? 0}.`);
      load();
    } catch (err) { fail(err); }
    finally { setRunning(false); }
  };

  const Card = ({ k, value }) => (
    <button onClick={() => setTab(k)}
      className={`bg-white rounded-xl shadow p-5 border-l-4 text-left hover:bg-gray-50 ${BUCKETS[k].bar} ${tab === k ? 'ring-2 ring-dental-500' : ''}`}>
      <p className="text-sm text-gray-500">{BUCKETS[k].label}</p>
      <p className="text-3xl font-bold text-gray-800 mt-1">{value ?? '—'}</p>
    </button>
  );

  const tabCls = (t) =>
    `px-4 py-2 rounded-lg whitespace-nowrap ${tab === t ? 'bg-dental-600 text-white' : 'bg-white text-gray-600 hover:bg-dental-50'}`;

  const empty = {
    overdue: 'Nadie tiene el control vencido. 🎉',
    upcoming: 'No hay controles en los próximos 7 días.',
    pending: 'No hay controles pendientes lejanos.',
    all: 'Aún no hay seguimientos. Se crean al marcar un tratamiento como realizado en Presupuestos.'
  };

  const fuMatch = (f) => matches(term, f.patient.firstName, f.patient.lastName, f.patient.phone, f.treatment.name, f.dentist?.name);
  const shownList = list.filter(fuMatch);
  const shownClosed = history ? history.closed.filter(fuMatch) : [];
  const shownAlerts = history
    ? history.alerts.filter(a => matches(term, a.followUp.patient.firstName, a.followUp.patient.lastName, a.followUp.treatment.name, KIND[a.kind], CHANNEL[a.channel]))
    : [];

  const cardProps = { canWrite, editing, setEditing, onSaveDate: saveDate, onAttend: (f) => setAttendFor({ f, notes: '' }), onCancel: cancel };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
        <h2 className="text-2xl font-bold text-gray-800">Seguimientos</h2>
        {me.role === 'ADMIN' && (
          <button onClick={checkNow} disabled={running}
            className="px-4 py-2 rounded-lg border bg-white hover:bg-gray-50 disabled:opacity-50">
            {running ? 'Revisando...' : 'Revisar avisos ahora'}
          </button>
        )}
      </div>
      <p className="text-sm text-gray-500 mb-6">
        Aquí están los pacientes que deben volver. Nacen al marcar un tratamiento como <b>realizado</b> en Presupuestos,
        y se cierran solos cuando agendas su cita.
      </p>

      {notice && (
        <div className="bg-green-50 border border-green-200 text-green-800 rounded-xl p-4 mb-6 flex justify-between gap-3">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} className="text-green-700">✕</button>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <Card k="overdue" value={summary?.overdue} />
        <Card k="upcoming" value={summary?.upcoming} />
        <Card k="pending" value={summary?.pending} />
        <div className="bg-white rounded-xl shadow p-5 border-l-4 border-green-500">
          <p className="text-sm text-gray-500">Atendidos este mes</p>
          <p className="text-3xl font-bold text-gray-800 mt-1">{summary?.attendedMonth ?? '—'}</p>
        </div>
      </div>

      <SearchBox value={term} onChange={setTerm} className="mb-4 max-w-md"
        count={tab === 'history' ? shownClosed.length : shownList.length}
        placeholder="Buscar por paciente, tratamiento u odontólogo..." />

      <div className="flex gap-2 mb-6 overflow-x-auto">
        <button className={tabCls('overdue')} onClick={() => setTab('overdue')}>Vencidos</button>
        <button className={tabCls('upcoming')} onClick={() => setTab('upcoming')}>Próximos</button>
        <button className={tabCls('pending')} onClick={() => setTab('pending')}>Pendientes</button>
        <button className={tabCls('all')} onClick={() => setTab('all')}>Todos</button>
        <button className={tabCls('history')} onClick={() => setTab('history')}>Historial</button>
      </div>

      {tab !== 'history' && (
        <div className="space-y-4">
          {shownList.length === 0
            ? <div className="bg-white rounded-xl shadow p-8 text-center text-gray-400">{term ? 'Ningún seguimiento coincide.' : empty[tab]}</div>
            : shownList.map(f => <FollowUpCard key={f.id} f={f} {...cardProps} />)}
        </div>
      )}

      {tab === 'history' && history && (
        <div className="space-y-8">
          <div>
            <h3 className="font-semibold mb-3">Seguimientos cerrados</h3>
            <div className="space-y-4">
              {shownClosed.length === 0
                ? <div className="bg-white rounded-xl shadow p-8 text-center text-gray-400">{term ? 'Ninguno coincide.' : 'Aún no hay seguimientos cerrados.'}</div>
                : shownClosed.map(f => <FollowUpCard key={f.id} f={f} readOnly {...cardProps} />)}
            </div>
          </div>

          <div className="bg-white rounded-xl shadow p-6 overflow-x-auto">
            <h3 className="font-semibold mb-3">Todos los avisos</h3>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-gray-500 border-b">
                  <th className="pb-2">Fecha</th><th className="pb-2">Paciente</th><th className="pb-2">Tratamiento</th>
                  <th className="pb-2">Aviso</th><th className="pb-2">Canal</th><th className="pb-2">Estado</th><th className="pb-2">Detalle</th>
                </tr>
              </thead>
              <tbody>
                {shownAlerts.length === 0 ? (
                  <tr><td colSpan={7} className="text-center text-gray-400 py-6">{term ? 'Ningún aviso coincide.' : 'Aún no hay avisos.'}</td></tr>
                ) : shownAlerts.map(a => {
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
        </div>
      )}

      {attendFor && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50" onClick={() => setAttendFor(null)}>
          <div className="bg-white rounded-xl shadow-xl p-6 w-full max-w-md" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-semibold mb-1">¿Ya fue atendido?</h3>
            <p className="text-sm text-gray-600 mb-4">
              <b>{attendFor.f.patient.firstName} {attendFor.f.patient.lastName}</b> · {attendFor.f.treatment.name}.<br />
              Úsalo cuando el paciente ya vino o ya tiene su cita. El seguimiento sale de la lista y queda en Historial.
            </p>
            <label className="block text-sm font-medium text-gray-700 mb-1">Nota (opcional)</label>
            <input value={attendFor.notes} onChange={(e) => setAttendFor({ ...attendFor, notes: e.target.value })}
              placeholder="Ej: Vino el 05/12, todo bien"
              className="w-full border rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-dental-500" />
            <div className="flex gap-3 mt-5">
              <button onClick={confirmAttend} disabled={busy}
                className="bg-dental-600 text-white px-5 py-2 rounded-lg hover:bg-dental-700 disabled:opacity-50">
                {busy ? 'Guardando...' : 'Sí, ya fue atendido'}
              </button>
              <button onClick={() => setAttendFor(null)} className="px-5 py-2 rounded-lg border hover:bg-gray-50">Cancelar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
