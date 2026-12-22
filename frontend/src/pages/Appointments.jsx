import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api from '../services/api';
import SearchBox from '../components/SearchBox';
import PatientSelect from '../components/PatientSelect';
import { matches } from '../services/search';
import { localToday, toStr, fromStr, addDays, weekStart, monthBounds, addMonths } from '../services/dates';

const today = localToday;
// Quien puede hacer presupuestos (igual que en el servidor)
const canQuoteNow = () => ['ADMIN', 'DENTIST', 'RECEPTIONIST'].includes(JSON.parse(localStorage.getItem('user') || '{}').role);
const emptyForm = { patientId: '', dentistId: '', day: today(), time: '09:00', duration: 30, notes: '' };

const STATUS = {
  SCHEDULED: { text: 'Programada', cls: 'bg-blue-100 text-blue-700' },
  CONFIRMED: { text: 'Confirmada', cls: 'bg-dental-100 text-dental-700' },
  COMPLETED: { text: 'Completada', cls: 'bg-green-100 text-green-700' },
  CANCELLED: { text: 'Cancelada', cls: 'bg-red-100 text-red-700' }
};

const DAY_NAMES = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
const hhmm = (iso) => new Date(iso).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
const input = 'w-full border rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-dental-500';

// Rango de dias que se pide al servidor segun la vista
function rangeFor(view, date) {
  if (view === 'day') return [date, date];
  if (view === 'week') {
    const s = weekStart(date);
    return [s, addDays(s, 6)];
  }
  const [first] = monthBounds(date);
  const s = weekStart(first);
  return [s, addDays(s, 41)]; // 6 semanas
}

export default function Appointments() {
  const [view, setView] = useState('day');
  const [q, setQ] = useState('');
  // Si vienes desde Seguimientos, el formulario llega abierto y con el paciente elegido
  const [sp, setSp] = useSearchParams();
  const [forText] = useState(sp.get('for'));
  const [date, setDate] = useState(sp.get('day') || today());
  const [appointments, setAppointments] = useState([]);
  const [showForm, setShowForm] = useState(sp.has('patientId'));
  const [patients, setPatients] = useState([]);
  const [dentists, setDentists] = useState([]);
  const [form, setForm] = useState(() => ({
    ...emptyForm,
    patientId: sp.get('patientId') || '',
    dentistId: sp.get('dentistId') ? (/^\d+$/.test(sp.get('dentistId')) ? `u:${sp.get('dentistId')}` : sp.get('dentistId')) : '',
    day: sp.get('day') || emptyForm.day
  }));
  const [saving, setSaving] = useState(false);

  const [from, to] = rangeFor(view, date);

  const load = () =>
    api.get(`/appointments?from=${from}&to=${to}`)
      .then(r => setAppointments(r.data))
      .catch(console.error);

  useEffect(() => { load(); }, [view, date]);

  useEffect(() => {
    Promise.all([api.get('/patients'), api.get('/appointments/dentists')])
      .then(([p, d]) => { setPatients(p.data); setDentists(d.data); })
      .catch(console.error);
  }, []);

  // Citas agrupadas por dia (hora de la computadora)
  const byDay = {};
  const visible = appointments.filter(a => matches(q, a.patient.firstName, a.patient.lastName, a.dentist.name, a.notes, STATUS[a.status]?.text));
  visible.forEach(a => {
    const k = toStr(new Date(a.date));
    (byDay[k] = byDay[k] || []).push(a);
  });

  const move = (dir) => {
    if (view === 'day') setDate(addDays(date, dir));
    else if (view === 'week') setDate(addDays(date, 7 * dir));
    else setDate(addMonths(date, dir));
  };

  const openDay = (d) => { setDate(d); setView('day'); };

  const title = () => {
    if (view === 'day') {
      return fromStr(date).toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    }
    if (view === 'week') {
      const a = fromStr(from), b = fromStr(to);
      return `${a.toLocaleDateString('es', { day: 'numeric', month: 'short' })} - ${b.toLocaleDateString('es', { day: 'numeric', month: 'short', year: 'numeric' })}`;
    }
    return fromStr(date).toLocaleDateString('es', { month: 'long', year: 'numeric' });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { data } = await api.post('/appointments', {
        patientId: form.patientId,
        dentistId: form.dentistId,
        date: new Date(`${form.day}T${form.time}`).toISOString(),
        duration: form.duration,
        notes: form.notes
      });
      if (data.followUpsClosed?.length) {
        alert(`Cita guardada.\nSe cerró el seguimiento de: ${data.followUpsClosed.join(', ')}.`);
      }
      setShowForm(false);
      setDate(form.day);
      setForm(emptyForm);
      setSp({}, { replace: true });
      load();
    } catch (err) {
      alert('Error al guardar: ' + (err.response?.data?.error || err.message));
    } finally {
      setSaving(false);
    }
  };

  const setStatus = async (id, status) => {
    try {
      const { data } = await api.put(`/appointments/${id}`, { status });
      if (data.followUpsClosed?.length) {
        alert(`Se cerró el seguimiento de: ${data.followUpsClosed.join(', ')}.`);
      }
      if (data.followUpsReopened) {
        alert(`Se volvió a abrir ${data.followUpsReopened} seguimiento(s) porque la cita se canceló.`);
      }
    } catch (err) {
      alert(err.response?.data?.error || err.message);
    }
    load();
  };

  const chipCls = (a) =>
    a.status === 'CANCELLED' ? 'bg-gray-100 text-gray-400 line-through' : STATUS[a.status].cls;

  const viewBtn = (v, label) => (
    <button onClick={() => setView(v)}
      className={`px-4 py-2 ${view === v ? 'bg-dental-600 text-white' : 'bg-white text-gray-600 hover:bg-dental-50'}`}>
      {label}
    </button>
  );

  // ----- Vista de dia -----
  const dayView = () => {
    const list = byDay[date] || [];
    return (
      <div className="bg-white rounded-xl shadow p-6">
        {list.length === 0 ? (
          <p className="text-gray-400 text-center py-6">No hay citas para esta fecha.</p>
        ) : (
          <div className="space-y-3">
            {list.map((a) => {
              const s = STATUS[a.status] || { text: a.status, cls: 'bg-gray-100 text-gray-700' };
              return (
                <div key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4 border rounded-lg hover:bg-gray-50">
                  <div className="text-dental-600 font-bold w-16 text-center">{hhmm(a.date)}</div>
                  <div className="flex-1">
                    <p className="font-medium">{a.patient.firstName} {a.patient.lastName}</p>
                    <p className="text-sm text-gray-500">Dr. {a.dentist.name} · {a.duration} min{a.notes ? ` · ${a.notes}` : ''}</p>
                  </div>
                  {canQuoteNow() && a.status !== 'CANCELLED' && (
                    <Link
                      to={`/quotes?${new URLSearchParams({ new: '1', patientId: a.patient.id, appointmentId: a.id, at: a.date })}`}
                      className="px-3 py-1 rounded-lg border text-sm text-dental-700 hover:bg-dental-50">
                      🧾 Hacer presupuesto
                    </Link>
                  )}
                  <span className={`px-3 py-1 rounded-full text-xs font-medium ${s.cls}`}>{s.text}</span>
                  <select value={a.status} onChange={(e) => setStatus(a.id, e.target.value)}
                    className="border rounded-lg px-2 py-1 text-sm">
                    {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.text}</option>)}
                  </select>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  // ----- Vista de semana -----
  const weekView = () => (
    <div className="grid grid-cols-1 md:grid-cols-7 gap-2">
      {Array.from({ length: 7 }, (_, i) => {
        const d = addDays(from, i);
        const list = byDay[d] || [];
        const isToday = d === today();
        return (
          <div key={d} className={`bg-white rounded-xl shadow p-2 min-h-[160px] ${isToday ? 'ring-2 ring-dental-500' : ''}`}>
            <button onClick={() => openDay(d)} className="w-full text-left mb-2 hover:underline">
              <span className="text-xs text-gray-500">{DAY_NAMES[i]}</span>{' '}
              <span className={`font-bold ${isToday ? 'text-dental-600' : 'text-gray-800'}`}>{fromStr(d).getDate()}</span>
            </button>
            <div className="space-y-1">
              {list.length === 0 && <p className="text-xs text-gray-300">—</p>}
              {list.map(a => (
                <button key={a.id} onClick={() => openDay(d)}
                  title={`${a.patient.firstName} ${a.patient.lastName} · Dr. ${a.dentist.name}`}
                  className={`w-full text-left text-xs rounded px-2 py-1 ${chipCls(a)}`}>
                  <span className="font-bold">{hhmm(a.date)}</span> {a.patient.firstName} {a.patient.lastName}
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );

  // ----- Vista de mes -----
  const monthView = () => {
    const month = fromStr(date).getMonth();
    return (
      <div className="bg-white rounded-xl shadow p-2">
        <div className="grid grid-cols-7 text-center text-xs text-gray-500 mb-1">
          {DAY_NAMES.map(n => <div key={n} className="py-1">{n}</div>)}
        </div>
        <div className="grid grid-cols-7 gap-1">
          {Array.from({ length: 42 }, (_, i) => {
            const d = addDays(from, i);
            const dd = fromStr(d);
            const list = (byDay[d] || []).filter(a => a.status !== 'CANCELLED');
            const isToday = d === today();
            const other = dd.getMonth() !== month;
            return (
              <button key={d} onClick={() => openDay(d)}
                className={`text-left border rounded-lg p-1 min-h-[84px] hover:bg-dental-50 ${other ? 'bg-gray-50 text-gray-300' : ''} ${isToday ? 'ring-2 ring-dental-500' : ''}`}>
                <div className={`text-xs font-bold ${isToday ? 'text-dental-600' : ''}`}>{dd.getDate()}</div>
                {list.slice(0, 2).map(a => (
                  <div key={a.id} className={`text-[10px] truncate rounded px-1 mt-0.5 ${STATUS[a.status].cls}`}>
                    {hhmm(a.date)} {a.patient.firstName}
                  </div>
                ))}
                {list.length > 2 && <div className="text-[10px] text-gray-500 mt-0.5">+{list.length - 2} más</div>}
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h2 className="text-2xl font-bold text-gray-800">Citas</h2>
        <button onClick={() => setShowForm(!showForm)}
          className="bg-dental-600 text-white px-4 py-2 rounded-lg hover:bg-dental-700">
          + Nueva cita
        </button>
      </div>

      <div className="flex flex-wrap items-center gap-3 mb-6">
        <div className="flex rounded-lg overflow-hidden border">
          {viewBtn('day', 'Día')}
          {viewBtn('week', 'Semana')}
          {viewBtn('month', 'Mes')}
        </div>
        <div className="flex items-center gap-1">
          <button onClick={() => move(-1)} className="px-3 py-2 bg-white border rounded-lg hover:bg-gray-50">←</button>
          <button onClick={() => setDate(today())} className="px-3 py-2 bg-white border rounded-lg hover:bg-gray-50">Hoy</button>
          <button onClick={() => move(1)} className="px-3 py-2 bg-white border rounded-lg hover:bg-gray-50">→</button>
        </div>
        <input type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)}
          className="border rounded-lg px-3 py-2" />
        <p className="font-semibold text-gray-700 capitalize">{title()}</p>
      </div>

      <SearchBox value={q} onChange={setQ} count={visible.length} className="mb-6 max-w-md"
        placeholder="Buscar cita por paciente, odontólogo o nota..." />

      {showForm && (
        <div className="bg-white rounded-xl shadow p-6 mb-6">
          <h3 className="text-lg font-semibold mb-4">Agendar cita</h3>
          {forText && (
            <div className="bg-dental-50 border border-dental-100 text-dental-700 rounded-lg p-3 mb-4 text-sm">
              🔔 Esta cita es para el control de <b>{forText}</b>. Al guardarla, el seguimiento se cierra solo.
            </div>
          )}
          {patients.length === 0 && (
            <p className="text-red-500 mb-3">Primero registra un paciente.</p>
          )}
          <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Paciente</label>
              <PatientSelect required patients={patients} value={form.patientId}
                onChange={(v) => setForm({ ...form, patientId: v })} className={input} />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Odontólogo</label>
              <select required value={form.dentistId} onChange={(e) => setForm({ ...form, dentistId: e.target.value })} className={input}>
                <option value="">Elige un odontólogo</option>
                {dentists.map(d => <option key={d.key} value={d.key}>{d.name}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Día</label>
              <input type="date" required value={form.day} onChange={(e) => setForm({ ...form, day: e.target.value })} className={input} />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Hora</label>
              <input type="time" required value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} className={input} />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Duración (minutos)</label>
              <select value={form.duration} onChange={(e) => setForm({ ...form, duration: e.target.value })} className={input}>
                {[15, 30, 45, 60, 90, 120].map(m => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Notas</label>
              <input type="text" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className={input} />
            </div>
            <div className="md:col-span-2 flex gap-3">
              <button type="submit" disabled={saving}
                className="bg-dental-600 text-white px-6 py-2 rounded-lg hover:bg-dental-700 disabled:opacity-50">
                {saving ? 'Guardando...' : 'Guardar cita'}
              </button>
              <button type="button" onClick={() => setShowForm(false)} className="px-6 py-2 rounded-lg border hover:bg-gray-50">
                Cancelar
              </button>
            </div>
          </form>
        </div>
      )}

      {view === 'day' && dayView()}
      {view === 'week' && weekView()}
      {view === 'month' && monthView()}

      {view !== 'day' && (
        <p className="text-xs text-gray-400 mt-3">Toca un día o una cita para verla completa y cambiar su estado.</p>
      )}
    </div>
  );
}
