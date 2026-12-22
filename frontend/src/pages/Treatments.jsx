import React, { useEffect, useState } from 'react';
import api from '../services/api';
import SearchBox from '../components/SearchBox';
import ReasonModal from '../components/ReasonModal';
import { matches } from '../services/search';
import SuppliesEditor, { suppliesBody, suppliesValid, fromTreatment, suppliesText } from '../components/SuppliesEditor';

const UNITS = { DAY: 'días', WEEK: 'semanas', MONTH: 'meses' };
const UNIT_ONE = { DAY: 'día', WEEK: 'semana', MONTH: 'mes' };
const MAX = { DAY: 3650, WEEK: 520, MONTH: 120 };

export const followUpText = (t) =>
  t.followUpValue
    ? `Cada ${t.followUpValue} ${t.followUpValue === 1 ? UNIT_ONE[t.followUpUnit] : UNITS[t.followUpUnit]}`
    : 'Sin seguimiento';

const ACTION = {
  UPDATE: { text: 'Cambio', cls: 'bg-blue-100 text-blue-700' },
  ACTIVATE: { text: 'Activado', cls: 'bg-green-100 text-green-700' },
  DEACTIVATE: { text: 'Ocultado', cls: 'bg-yellow-100 text-yellow-800' },
  DELETE: { text: 'Eliminado', cls: 'bg-red-100 text-red-700' }
};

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
const emptyForm = { name: '', price: '', followUpValue: '', followUpUnit: 'MONTH', supplies: [] };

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
        {value !== '' && (
          <button type="button" onClick={() => onChange('', unit)} className="px-3 py-1 rounded-full text-xs border text-red-600 hover:bg-red-50">
            Sin seguimiento
          </button>
        )}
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
  const [tab, setTab] = useState('catalog');
  const [treatments, setTreatments] = useState([]);
  const [changes, setChanges] = useState([]);
  const [term, setTerm] = useState('');
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');

  const [editFor, setEditFor] = useState(null);       // { t, name, price, value, unit }
  const [hideFor, setHideFor] = useState(null);       // tratamiento a ocultar o activar
  const [deleteFor, setDeleteFor] = useState(null);   // tratamiento a eliminar
  const [cannotDelete, setCannotDelete] = useState(null); // { t, message } cuando ya se uso

  const load = () => api.get('/treatments').then(r => setTreatments(r.data)).catch(console.error);
  const loadChanges = () => canEdit && api.get('/treatments/changes').then(r => setChanges(r.data)).catch(console.error);
  const [invItems, setInvItems] = useState([]); // insumos del inventario (solo quien edita)
  useEffect(() => {
    load(); loadChanges();
    if (canEdit) api.get('/inventory/items').then(r => setInvItems(r.data)).catch(() => {});
  }, []);
  useEffect(() => { setTerm(''); }, [tab]);

  const add = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      if (!suppliesValid(form.supplies)) { alert('Revisa los insumos: cada uno con cantidad entera y sin repetir.'); setSaving(false); return; }
      await api.post('/treatments', { ...form, supplies: suppliesBody(form.supplies) });
      setForm(emptyForm);
      load();
    } catch (err) {
      alert('Error: ' + (err.response?.data?.error || err.message));
    } finally {
      setSaving(false);
    }
  };

  // ----- Editar -----
  const openEdit = (t) => setEditFor({
    t,
    name: t.name,
    price: String(t.price),
    value: t.followUpValue ? String(t.followUpValue) : '',
    unit: t.followUpUnit || 'MONTH',
    supplies: fromTreatment(t)
  });

  // Que cambia de verdad (solo se manda eso)
  const editDiff = (() => {
    if (!editFor) return { body: {}, lines: [] };
    const { t } = editFor;
    const body = {};
    const lines = [];
    const name = editFor.name.trim();
    const price = parseFloat(editFor.price);
    if (name !== t.name) { body.name = name; lines.push(`Nombre: "${t.name}" → "${name}"`); }
    if (!isNaN(price) && Math.abs(price - t.price) > 0.001) { body.price = price; lines.push(`Precio: Q ${t.price.toFixed(2)} → Q ${price.toFixed(2)}`); }
    const origValue = t.followUpValue ? String(t.followUpValue) : '';
    const changedFollow = editFor.value !== origValue || (editFor.value !== '' && editFor.unit !== t.followUpUnit);
    if (changedFollow) {
      body.followUpValue = editFor.value;
      body.followUpUnit = editFor.value === '' ? '' : editFor.unit;
      const after = editFor.value === '' ? 'Sin seguimiento'
        : `Cada ${editFor.value} ${Number(editFor.value) === 1 ? UNIT_ONE[editFor.unit] : UNITS[editFor.unit]}`;
      lines.push(`Seguimiento: ${followUpText(t)} → ${after}`);
    }
    const key = (l) => l.map(s => `${s.itemId}:${Number(s.quantity)}`).sort().join('|');
    const before = fromTreatment(t);
    const after = editFor.supplies.filter(l => l.itemId !== '');
    if (key(before) !== key(after)) {
      body.supplies = suppliesBody(editFor.supplies);
      lines.push(`Insumos: ${suppliesText(before, invItems.length ? invItems : (t.supplies || []).map(s => ({ id: s.itemId, name: s.item.name })))} → ${suppliesText(after, invItems)}`);
    }
    return { body, lines };
  })();

  const editValid = editFor && editFor.name.trim() !== '' && !isNaN(parseFloat(editFor.price)) && parseFloat(editFor.price) >= 0
    && (editFor.value === '' || previewDate(editFor.value, editFor.unit))
    && suppliesValid(editFor.supplies);

  const doEdit = async (reason) => {
    await api.put(`/treatments/${editFor.t.id}`, { ...editDiff.body, reason });
    setEditFor(null);
    setNotice(`Listo: se guardó el cambio en "${editFor.t.name}". Quedó en el historial con tu motivo.`);
    load(); loadChanges();
  };

  // ----- Ocultar / activar -----
  const doHide = async (reason) => {
    const t = hideFor;
    await api.put(`/treatments/${t.id}`, { active: !t.active, reason });
    setHideFor(null);
    setNotice(t.active
      ? `"${t.name}" quedó oculto: ya no sale al hacer presupuestos nuevos. Los presupuestos que ya lo tienen no cambian.`
      : `"${t.name}" volvió a estar activo.`);
    load(); loadChanges();
  };

  // ----- Eliminar -----
  const doDelete = async (reason) => {
    const t = deleteFor;
    try {
      await api.delete(`/treatments/${t.id}`, { data: { reason } });
    } catch (err) {
      // Ya se uso en presupuestos: no se puede eliminar, se ofrece ocultarlo
      if (err.response?.status === 409 && err.response.data?.canHide) {
        setDeleteFor(null);
        setCannotDelete({ t, message: err.response.data.error });
        return;
      }
      throw err;
    }
    setDeleteFor(null);
    setNotice(`"${t.name}" se eliminó. El motivo quedó en el historial.`);
    load(); loadChanges();
  };

  const shown = treatments.filter(t => matches(term, t.name, followUpText(t), t.active ? 'activo' : 'oculto'));
  const shownChanges = changes.filter(c => matches(term, c.treatmentName, c.reason, c.details, c.userName, ACTION[c.action]?.text));

  const tabCls = (t) =>
    `px-4 py-2 rounded-lg ${tab === t ? 'bg-dental-600 text-white' : 'bg-white text-gray-600 hover:bg-dental-50'}`;

  return (
    <div>
      <h2 className="text-2xl font-bold text-gray-800 mb-6">Catálogo de tratamientos</h2>

      {notice && (
        <div className="bg-green-50 border border-green-200 text-green-800 rounded-xl p-4 mb-6 flex justify-between gap-3">
          <span>{notice}</span>
          <button onClick={() => setNotice('')} className="text-green-700">✕</button>
        </div>
      )}

      {!canEdit && (
        <p className="text-sm text-gray-500 bg-gray-50 rounded-lg p-3 mb-6">
          Puedes ver los precios. Solo el administrador y el odontólogo los cambian.
        </p>
      )}

      {canEdit && (
        <div className="flex gap-2 mb-6">
          <button className={tabCls('catalog')} onClick={() => setTab('catalog')}>Catálogo</button>
          <button className={tabCls('history')} onClick={() => { setTab('history'); loadChanges(); }}>
            Historial de cambios ({changes.length})
          </button>
        </div>
      )}

      {tab === 'catalog' && (
        <>
          {canEdit && (
            <form onSubmit={add} className="bg-white rounded-xl shadow p-6 mb-6 grid grid-cols-1 md:grid-cols-3 gap-4">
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
                <label className="block text-sm font-medium text-gray-700 mb-1">Insumos que gasta (opcional)</label>
                <SuppliesEditor value={form.supplies} items={invItems}
                  onChange={(supplies) => setForm({ ...form, supplies })} />
              </div>
              <div className="md:col-span-2">
                <button type="submit" disabled={saving}
                  className="bg-dental-600 text-white px-6 py-2 rounded-lg hover:bg-dental-700 disabled:opacity-50">
                  {saving ? 'Guardando...' : '+ Agregar tratamiento'}
                </button>
              </div>
            </form>
          )}

          <SearchBox value={term} onChange={setTerm} count={shown.length} className="mb-4 max-w-md"
            placeholder="Buscar tratamiento..." />

          <div className="bg-white rounded-xl shadow p-6 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-gray-500 border-b">
                  <th className="pb-2">Tratamiento</th>
                  <th className="pb-2">Precio</th>
                  <th className="pb-2">Seguimiento</th>
                  <th className="pb-2">Insumos</th>
                  <th className="pb-2">Estado</th>
                  <th className="pb-2"></th>
                </tr>
              </thead>
              <tbody>
                {shown.length === 0 ? (
                  <tr><td colSpan={6} className="text-center text-gray-400 py-6">
                    {term ? 'Ningún tratamiento coincide.' : 'Aún no hay tratamientos.'}
                  </td></tr>
                ) : shown.map(t => (
                  <tr key={t.id} className={`border-b last:border-0 ${t.active ? '' : 'opacity-60'}`}>
                    <td className="py-2 font-medium">{t.name}</td>
                    <td className="py-2">Q {t.price.toFixed(2)}</td>
                    <td className="py-2">{followUpText(t)}</td>
                    <td className="py-2 text-gray-600">
                      {(t.supplies || []).length === 0 ? '-' : t.supplies.map(s => `${s.item.name} x${s.quantity}`).join(', ')}
                    </td>
                    <td className="py-2">{t.active ? 'Activo' : 'Oculto'}</td>
                    <td className="py-2 text-right space-x-3 whitespace-nowrap">
                      {canEdit && (
                        <>
                          <button onClick={() => openEdit(t)} className="text-dental-600 hover:underline">Editar</button>
                          <button onClick={() => setHideFor(t)} className="text-gray-500 hover:underline">
                            {t.active ? 'Ocultar' : 'Activar'}
                          </button>
                          <button onClick={() => setDeleteFor(t)} className="text-red-600 hover:underline">Eliminar</button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-xs text-gray-400 mt-3">
              Cambiar un precio no modifica los presupuestos ya hechos: guardan el precio del momento.
              {canEdit && ' Cada cambio, ocultar o eliminar pide un motivo y queda en el historial.'}
            </p>
          </div>
        </>
      )}

      {tab === 'history' && canEdit && (
        <>
          <SearchBox value={term} onChange={setTerm} count={shownChanges.length} className="mb-4 max-w-md"
            placeholder="Buscar por tratamiento, persona o motivo..." />
          <div className="bg-white rounded-xl shadow p-6 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-gray-500 border-b">
                  <th className="pb-2">Fecha</th><th className="pb-2">Quién</th><th className="pb-2">Qué</th>
                  <th className="pb-2">Tratamiento</th><th className="pb-2">Detalle</th><th className="pb-2">Motivo</th>
                </tr>
              </thead>
              <tbody>
                {shownChanges.length === 0 ? (
                  <tr><td colSpan={6} className="text-center text-gray-400 py-6">
                    {term ? 'Nada coincide.' : 'Aún no hay cambios registrados.'}
                  </td></tr>
                ) : shownChanges.map(c => {
                  const a = ACTION[c.action];
                  return (
                    <tr key={c.id} className="border-b last:border-0 align-top">
                      <td className="py-2 whitespace-nowrap">{new Date(c.createdAt).toLocaleString('es')}</td>
                      <td className="py-2">{c.userName}<span className="block text-xs text-gray-400">{c.role === 'ADMIN' ? 'Administrador' : 'Odontólogo'}</span></td>
                      <td className="py-2"><span className={`px-2 py-1 rounded-full text-xs font-medium ${a.cls}`}>{a.text}</span></td>
                      <td className="py-2 font-medium">{c.treatmentName}</td>
                      <td className="py-2 whitespace-pre-line text-gray-600">{c.details}</td>
                      <td className="py-2">{c.reason}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {editFor && (
        <ReasonModal
          title={`Editar "${editFor.t.name}"`}
          confirmLabel="Guardar cambios"
          canConfirm={Boolean(editValid) && editDiff.lines.length > 0}
          description="Los presupuestos que ya existen no cambian."
          onConfirm={doEdit}
          onClose={() => setEditFor(null)}
        >
          <div className="space-y-3 max-h-[50vh] overflow-y-auto pr-1">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Nombre</label>
              <input value={editFor.name} onChange={(e) => setEditFor({ ...editFor, name: e.target.value })} className={input} />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Precio (Q)</label>
              <input type="number" min="0" step="0.01" value={editFor.price}
                onChange={(e) => setEditFor({ ...editFor, price: e.target.value })} className={input} />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Seguimiento cada</label>
              <IntervalPicker value={editFor.value} unit={editFor.unit}
                onChange={(v, u) => setEditFor({ ...editFor, value: v, unit: u })} />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Insumos que gasta</label>
              <SuppliesEditor value={editFor.supplies} items={invItems}
                onChange={(supplies) => setEditFor({ ...editFor, supplies })} />
            </div>
          </div>
          <div className={`text-sm mt-3 rounded-lg p-3 ${editDiff.lines.length ? 'bg-dental-50 text-dental-700' : 'bg-gray-50 text-gray-500'}`}>
            {editDiff.lines.length === 0
              ? 'Todavía no cambiaste nada.'
              : <><b>Se va a cambiar:</b><br />{editDiff.lines.map((l, i) => <span key={i} className="block">• {l}</span>)}</>}
          </div>
        </ReasonModal>
      )}

      {hideFor && (
        <ReasonModal
          title={hideFor.active ? `Ocultar "${hideFor.name}"` : `Activar "${hideFor.name}"`}
          confirmLabel={hideFor.active ? 'Ocultar' : 'Activar'}
          description={hideFor.active
            ? 'Ya no saldrá al hacer presupuestos nuevos. Los presupuestos que ya lo tienen no cambian, y lo puedes activar de nuevo.'
            : 'Volverá a salir al hacer presupuestos nuevos.'}
          onConfirm={doHide}
          onClose={() => setHideFor(null)}
        />
      )}

      {deleteFor && (
        <ReasonModal
          danger
          title={`Eliminar "${deleteFor.name}"`}
          confirmLabel="Eliminar para siempre"
          description="Solo se puede eliminar si nunca se usó en un presupuesto. Si ya se usó, te ofreceremos ocultarlo. El motivo queda en el historial."
          onConfirm={doDelete}
          onClose={() => setDeleteFor(null)}
        />
      )}

      {cannotDelete && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50" onClick={() => setCannotDelete(null)}>
          <div className="bg-white rounded-xl shadow-xl p-6 w-full max-w-md" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-semibold mb-2">No se puede eliminar "{cannotDelete.t.name}"</h3>
            <p className="text-sm text-gray-600">{cannotDelete.message}</p>
            <div className="flex gap-3 mt-5">
              <button onClick={() => { setHideFor(cannotDelete.t); setCannotDelete(null); }}
                className="bg-dental-600 text-white px-5 py-2 rounded-lg hover:bg-dental-700">Ocultarlo en su lugar</button>
              <button onClick={() => setCannotDelete(null)} className="px-5 py-2 rounded-lg border hover:bg-gray-50">Cerrar</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
