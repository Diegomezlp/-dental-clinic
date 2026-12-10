import React, { useEffect, useState } from 'react';
import api from '../services/api';
import SearchBox from '../components/SearchBox';
import { matches } from '../services/search';

const UNITS = { DAY: 'días', WEEK: 'semanas', MONTH: 'meses' };
const UNIT_ONE = { DAY: 'día', WEEK: 'semana', MONTH: 'mes' };
const MAX = { DAY: 3650, WEEK: 520, MONTH: 120 };

export const followUpText = (t) =>
  t.followUpValue
    ? `Cada ${t.followUpValue} ${t.followUpValue === 1 ? UNIT_ONE[t.followUpUnit] : UNITS[t.followUpUnit]}`
    : 'Sin seguimiento';

// Ejemplo: si el tratamiento se hiciera hoy, cuando seria el control
function previewDate(value, unit) {
  const n = parseInt(value);
  if (!n || n < 1 || n > MAX[unit]) return null;
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  if (unit === 'DAY') d.setDate(d.getDate() + n);
  else if (unit === 'WEEK') d.setDate(d.getDate() + 7 * n);
  else {
    const day = d.getDate();
    d.setDate(1);
    d.setMonth(d.getMonth() + n);
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    d.setDate(Math.min(day, last));
  }
  return d.toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

const input = 'w-full border rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-dental-500';
const emptyForm = { name: '', price: '', followUpValue: '', followUpUnit: 'MONTH' };

// Cuadro para elegir cada cuanto vuelve el paciente: numero + dia/semana/mes, con ejemplo en vivo
function IntervalPicker({ value, unit, onChange }) {
  const example = previewDate(value, unit);
  const quick = [
    ['1 semana', 1, 'WEEK'], ['15 días', 15, 'DAY'], ['1 mes', 1, 'MONTH'],
    ['3 meses', 3, 'MONTH'], ['6 meses', 6, 'MONTH'], ['1 año', 12, 'MONTH']
  ];
  return (
    <div>
      <div className="flex gap-2">
        <input type="number" min="1" max={MAX[unit]} value={value} placeholder="Ej: 6"
          onChange={(e) => onChange(e.target.value, unit)} className={input} />
        <select value={unit} onChange={(e) => onChange(value, e.target.value)} className={input}>
          {Object.entries(UNITS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      <div className="flex flex-wrap gap-2 mt-2">
        {quick.map(([label, v, u]) => (
          <button key={label} type="button" onClick={() => onChange(String(v), u)}
            className={`px-3 py-1 rounded-full text-xs border hover:bg-dental-50 ${
              String(value) === String(v) && unit === u ? 'bg-dental-100 border-dental-500 text-dental-700' : 'bg-white text-gray-600'}`}>
            {label}
          </button>
        ))}
      </div>
      <p className={`text-sm mt-2 ${example ? 'text-dental-700' : 'text-gray-400'}`}>
        {example
          ? `Si se hace hoy, el control sería el ${example}.`
          : value === '' ? 'Sin número: no habrá seguimiento.' : `Escribe un número de 1 a ${MAX[unit]}.`}
      </p>
    </div>
  );
}

export default function Treatments() {
  const canEdit = ['ADMIN', 'DENTIST'].includes(JSON.parse(localStorage.getItem('user') || '{}').role);
  const [treatments, setTreatments] = useState([]);
  const [term, setTerm] = useState('');
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [editor, setEditor] = useState(null); // { t, value, unit }

  const load = () => api.get('/treatments').then(r => setTreatments(r.data)).catch(console.error);
  useEffect(() => { load(); }, []);

  const add = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.post('/treatments', form);
      setForm(emptyForm);
      load();
    } catch (err) {
      alert('Error: ' + (err.response?.data?.error || err.message));
    } finally {
      setSaving(false);
    }
  };

  const changePrice = async (t) => {
    const value = window.prompt(`Nuevo precio para "${t.name}" (Q)`, t.price);
    if (value === null) return;
    const price = parseFloat(value);
    if (isNaN(price) || price < 0) return alert('Precio no valido');
    try {
      await api.put(`/treatments/${t.id}`, { price });
      load();
    } catch (err) {
      alert('Error: ' + (err.response?.data?.error || err.message));
    }
  };

  const openEditor = (t) =>
    setEditor({ t, value: t.followUpValue ? String(t.followUpValue) : '', unit: t.followUpUnit || 'MONTH' });

  const saveEditor = async (remove = false) => {
    const { t, value, unit } = editor;
    if (!remove && value !== '' && !previewDate(value, unit)) {
      return alert(`Escribe un número de 1 a ${MAX[unit]}.`);
    }
    setSaving(true);
    try {
      await api.put(`/treatments/${t.id}`, remove || value === ''
        ? { followUpValue: '', followUpUnit: '' }
        : { followUpValue: value, followUpUnit: unit });
      setEditor(null);
      load();
    } catch (err) {
      alert('Error: ' + (err.response?.data?.error || err.message));
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (t) => {
    try {
      await api.put(`/treatments/${t.id}`, { active: !t.active });
      load();
    } catch (err) {
      alert('Error: ' + (err.response?.data?.error || err.message));
    }
  };

  const shown = treatments.filter(t => matches(term, t.name, followUpText(t)));

  return (
    <div>
      <h2 className="text-2xl font-bold text-gray-800 mb-6">Catálogo de tratamientos</h2>

      {!canEdit && (
        <p className="text-sm text-gray-500 bg-gray-50 rounded-lg p-3 mb-6">
          Puedes ver los precios. Solo el administrador y el odontólogo los cambian.
        </p>
      )}

      {canEdit && <form onSubmit={add} className="bg-white rounded-xl shadow p-6 mb-6 grid grid-cols-1 md:grid-cols-3 gap-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Nombre</label>
          <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="Ej: Limpieza dental" className={input} />
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Precio (Q)</label>
          <input required type="number" min="0" step="0.01" value={form.price}
            onChange={(e) => setForm({ ...form, price: e.target.value })} className={input} />
        </div>
        <div className="md:row-span-2">
          <label className="block text-sm font-medium text-gray-700 mb-1">Seguimiento cada (opcional)</label>
          <IntervalPicker value={form.followUpValue} unit={form.followUpUnit}
            onChange={(v, u) => setForm({ ...form, followUpValue: v, followUpUnit: u })} />
        </div>
        <div className="md:col-span-2">
          <button type="submit" disabled={saving}
            className="bg-dental-600 text-white px-6 py-2 rounded-lg hover:bg-dental-700 disabled:opacity-50">
            {saving ? 'Guardando...' : '+ Agregar tratamiento'}
          </button>
        </div>
      </form>}

      <SearchBox value={term} onChange={setTerm} count={shown.length} className="mb-4 max-w-md"
        placeholder="Buscar tratamiento..." />

      <div className="bg-white rounded-xl shadow p-6">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-gray-500 border-b">
              <th className="pb-2">Tratamiento</th>
              <th className="pb-2">Precio</th>
              <th className="pb-2">Seguimiento</th>
              <th className="pb-2">Estado</th>
              <th className="pb-2"></th>
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 ? (
              <tr><td colSpan={5} className="text-center text-gray-400 py-6">
                {term ? 'Ningún tratamiento coincide.' : 'Aún no hay tratamientos.'}
              </td></tr>
            ) : shown.map(t => (
              <tr key={t.id} className={`border-b last:border-0 ${t.active ? '' : 'opacity-50'}`}>
                <td className="py-2 font-medium">{t.name}</td>
                <td className="py-2">Q {t.price.toFixed(2)}</td>
                <td className="py-2">{followUpText(t)}</td>
                <td className="py-2">{t.active ? 'Activo' : 'Oculto'}</td>
                <td className="py-2 text-right space-x-3">
                  {canEdit && (
                    <>
                      <button onClick={() => changePrice(t)} className="text-dental-600 hover:underline">Cambiar precio</button>
                      <button onClick={() => openEditor(t)} className="text-dental-600 hover:underline">Cambiar seguimiento</button>
                      <button onClick={() => toggle(t)} className="text-gray-500 hover:underline">
                        {t.active ? 'Ocultar' : 'Activar'}
                      </button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="text-xs text-gray-400 mt-3">
          Cuando marcas este tratamiento como realizado en un presupuesto, el sistema programa el control y avisa antes de la fecha.
        </p>
      </div>

      {editor && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50"
          onClick={() => setEditor(null)}>
          <div className="bg-white rounded-xl shadow-xl p-6 w-full max-w-md" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-semibold mb-1">Seguimiento</h3>
            <p className="text-sm text-gray-500 mb-4">
              ¿Cada cuánto debe volver el paciente después de <b>{editor.t.name}</b>?
            </p>
            <IntervalPicker value={editor.value} unit={editor.unit}
              onChange={(v, u) => setEditor({ ...editor, value: v, unit: u })} />
            <div className="flex flex-wrap gap-3 mt-6">
              <button onClick={() => saveEditor(false)} disabled={saving}
                className="bg-dental-600 text-white px-5 py-2 rounded-lg hover:bg-dental-700 disabled:opacity-50">
                {saving ? 'Guardando...' : 'Guardar'}
              </button>
              <button onClick={() => setEditor(null)} className="px-5 py-2 rounded-lg border hover:bg-gray-50">
                Cancelar
              </button>
              {editor.t.followUpValue && (
                <button onClick={() => saveEditor(true)} disabled={saving}
                  className="px-5 py-2 text-red-600 hover:underline ml-auto">
                  Quitar seguimiento
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
