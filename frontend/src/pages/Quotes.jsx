import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import api from '../services/api';
import SearchBox from '../components/SearchBox';
import PatientSelect from '../components/PatientSelect';
import { matches } from '../services/search';

const STATUS = {
  DRAFT:     { text: 'Borrador',  cls: 'bg-gray-100 text-gray-700' },
  ACCEPTED:  { text: 'Aceptado',  cls: 'bg-blue-100 text-blue-700' },
  COMPLETED: { text: 'Terminado', cls: 'bg-green-100 text-green-700' },
  REJECTED:  { text: 'Rechazado', cls: 'bg-red-100 text-red-700' }
};

const money = (n) => `Q ${n.toFixed(2)}`;
const total = (q) => q.items.reduce((s, i) => s + i.price * i.quantity, 0);
const newTreatment = () => ({ kind: 'T', treatmentId: '', tooth: '', quantity: 1 });
const newProduct = () => ({ kind: 'P', inventoryItemId: '', quantity: 1 });
const when = (iso) => new Date(iso).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' });

const METHODS = { CASH: 'Efectivo', CARD: 'Tarjeta', TRANSFER: 'Transferencia' };
const me = () => JSON.parse(localStorage.getItem('user') || '{}').role;

export default function Quotes() {
  // Cobran: administrador, odontologo, asistente y recepcion. El asistente solo cobra (no crea ni cambia presupuestos).
  const canCharge = ['ADMIN', 'DENTIST', 'ASSISTANT', 'RECEPTIONIST'].includes(me());
  const canWrite = ['ADMIN', 'DENTIST', 'RECEPTIONIST'].includes(me());
  const [payFor, setPayFor] = useState(null); // { q, amount, method, notes, busy, error }
  const openPay = (q) => setPayFor({ q, amount: String(Math.round((total(q) - (q.paid || 0)) * 100) / 100), method: 'CASH', notes: '', busy: false, error: '' });
  const savePay = async (e) => {
    e.preventDefault();
    setPayFor({ ...payFor, busy: true, error: '' });
    try {
      await api.post('/finance/payments', { patientId: payFor.q.patientId, quoteId: payFor.q.id, amount: payFor.amount, method: payFor.method, notes: payFor.notes });
      const id = payFor.q.id;
      setPayFor(null);
      await load();
      window.open(`/print/quote/`, '_blank');
    } catch (err) {
      setPayFor(p => ({ ...p, busy: false, error: err.response?.data?.error || err.message }));
    }
  };

  const [sp, setSp] = useSearchParams();
  const fromAppt = sp.get('new') === '1';

  const [patients, setPatients] = useState([]);
  const [treatments, setTreatments] = useState([]);
  const [products, setProducts] = useState([]);
  const [quotes, setQuotes] = useState([]);
  const [filter, setFilter] = useState(sp.get('patientId') || '');
  const [showForm, setShowForm] = useState(fromAppt);
  const [patientId, setPatientId] = useState(fromAppt ? sp.get('patientId') || '' : '');
  const [appointmentId] = useState(fromAppt ? sp.get('appointmentId') || '' : '');
  const [apptAt] = useState(fromAppt ? sp.get('at') || '' : '');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState([newTreatment()]);
  const [saving, setSaving] = useState(false);
  const [term, setTerm] = useState('');

  const load = () =>
    api.get(`/quotes${filter ? `?patientId=${filter}` : ''}`)
      .then(r => setQuotes(r.data)).catch(console.error);

  const loadProducts = () =>
    api.get('/quotes/products').then(r => setProducts(r.data)).catch(console.error);

  useEffect(() => { load(); }, [filter]);

  useEffect(() => {
    Promise.all([api.get('/patients'), api.get('/treatments')])
      .then(([p, t]) => { setPatients(p.data); setTreatments(t.data.filter(x => x.active)); })
      .catch(console.error);
    loadProducts();
  }, []);

  const setLine = (i, patch) =>
    setLines(lines.map((l, idx) => (idx === i ? { ...l, ...patch } : l)));

  const productOf = (id) => products.find(p => p.id === parseInt(id));
  const treatmentOf = (id) => treatments.find(t => t.id === parseInt(id));
  const unitPrice = (l) => (l.kind === 'P' ? productOf(l.inventoryItemId)?.salePrice : treatmentOf(l.treatmentId)?.price) || 0;
  const lineTotal = (l) => unitPrice(l) * (parseInt(l.quantity) || 0);
  const formTotal = lines.reduce((s, l) => s + lineTotal(l), 0);
  const isFilled = (l) => (l.kind === 'P' ? l.inventoryItemId : l.treatmentId);

  const closeForm = () => {
    setShowForm(false);
    if (fromAppt) setSp(filter ? { patientId: filter } : {}, { replace: true });
  };

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const items = lines.filter(isFilled).map(l => (l.kind === 'P'
        ? { inventoryItemId: l.inventoryItemId, quantity: l.quantity }
        : { treatmentId: l.treatmentId, tooth: l.tooth, quantity: l.quantity }));
      const { data } = await api.post('/quotes', {
        patientId, notes, items, appointmentId: appointmentId || undefined
      });
      setFilter(String(patientId));
      closeForm();
      setPatientId('');
      setNotes('');
      setLines([newTreatment()]);
      load();
      loadProducts();
      if (data.stockWarnings?.length) {
        alert(
          'El presupuesto se guardó, pero no alcanza el inventario de:\n\n' +
          data.stockWarnings.map(w => `• ${w.name}: hay ${w.available} ${w.unit}, se necesitan ${w.needed}`).join('\n') +
          '\n\nSe dejó un aviso en Inventario > Pedidos para hacer el pedido.'
        );
      }
    } catch (err) {
      alert('Error: ' + (err.response?.data?.error || err.message));
    } finally {
      setSaving(false);
    }
  };

  const setStatus = async (id, status) => {
    await api.put(`/quotes/${id}/status`, { status });
    load();
  };

  const toggleDone = async (item) => {
    try {
      const { data } = await api.put(`/quotes/items/${item.id}/done`, { done: !item.done });
      if (data.supplyWarnings?.length) {
        alert('Faltaron insumos en el inventario. Se descontó lo que había:\n' +
          data.supplyWarnings.map(w => `- ${w.name}: se necesitaban ${w.needed} ${w.unit}, se descontaron ${w.used}`).join('\n') +
          '\nRevisa la existencia en Inventario.');
      }
      if (!item.done && data.followUp?.status === 'PENDING') {
        const due = new Date(new Date(data.followUp.dueDate).getTime() + 6 * 3600e3)
          .toLocaleDateString('es', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' });
        alert(`Seguimiento programado: el próximo control es el ${due}.`);
      }
    } catch (err) {
      alert(err.response?.data?.error || err.message);
    }
    load();
    loadProducts();
  };

  const input = 'w-full border rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-dental-500';

  const shownQuotes = quotes.filter(x =>
    matches(term, `#${x.id}`, x.id, x.patient.firstName, x.patient.lastName, x.notes, STATUS[x.status].text,
      x.items.map(i => i.name).join(' ')));

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <h2 className="text-2xl font-bold text-gray-800">Presupuestos</h2>
        <div className="flex flex-wrap gap-3">
          <select value={filter} onChange={(e) => setFilter(e.target.value)} className="border rounded-lg px-3 py-2">
            <option value="">Todos los pacientes</option>
            {patients.map(p => <option key={p.id} value={p.id}>{p.firstName} {p.lastName}</option>)}
          </select>
          {canWrite && <button onClick={() => (showForm ? closeForm() : setShowForm(true))}
            className="bg-dental-600 text-white px-4 py-2 rounded-lg hover:bg-dental-700">
            + Nuevo presupuesto
          </button>}
        </div>
      </div>

      {showForm && (
        <form onSubmit={submit} className="bg-white rounded-xl shadow p-6 mb-6">
          <h3 className="text-lg font-semibold mb-4">Nuevo presupuesto</h3>
          {appointmentId && (
            <div className="bg-dental-50 border border-dental-100 text-dental-700 rounded-lg p-3 mb-4 text-sm">
              📅 Este presupuesto es de la cita{apptAt ? ` del ${when(apptAt)}` : ''}. Agrega lo que se vio y el tratamiento que sigue.
            </div>
          )}
          {treatments.length === 0 && (
            <p className="text-red-500 mb-3">Primero agrega tratamientos en el catálogo.</p>
          )}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Paciente</label>
              <PatientSelect required patients={patients} value={patientId} disabled={Boolean(appointmentId)}
                onChange={setPatientId} className={input} />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Notas</label>
              <input value={notes} onChange={(e) => setNotes(e.target.value)} className={input} />
            </div>
          </div>

          <div className="space-y-2 mb-4">
            {lines.map((l, i) => {
              const p = l.kind === 'P' ? productOf(l.inventoryItemId) : null;
              const short = p && (parseInt(l.quantity) || 0) > p.stock;
              return (
                <div key={i} className="border md:border-0 rounded-lg p-2 md:p-0">
                  <div className="grid grid-cols-2 md:grid-cols-12 gap-2 items-center">
                    {l.kind === 'P' ? (
                      <>
                        <select required value={l.inventoryItemId} onChange={(e) => setLine(i, { inventoryItemId: e.target.value })}
                          className={`${input} col-span-2 md:col-span-8`}>
                          <option value="">🧴 Medicamento o insumo</option>
                          {products.map(x => (
                            <option key={x.id} value={x.id}>{x.name} · Q {x.salePrice.toFixed(2)} · hay {x.stock}</option>
                          ))}
                        </select>
                      </>
                    ) : (
                      <>
                        <select required value={l.treatmentId} onChange={(e) => setLine(i, { treatmentId: e.target.value })}
                          className={`${input} col-span-2 md:col-span-6`}>
                          <option value="">💊 Tratamiento</option>
                          {treatments.map(t => <option key={t.id} value={t.id}>{t.name} - Q {t.price.toFixed(2)}</option>)}
                        </select>
                        <input type="number" min="11" max="48" placeholder="Diente" value={l.tooth}
                          onChange={(e) => setLine(i, { tooth: e.target.value })} className={`${input} col-span-1 md:col-span-2`} />
                      </>
                    )}
                    <input type="number" min="1" value={l.quantity}
                      onChange={(e) => setLine(i, { quantity: e.target.value })}
                      className={`${input} col-span-1 ${l.kind === 'P' ? 'md:col-span-2' : 'md:col-span-2'}`} />
                    <span className="col-span-1 md:col-span-1 text-sm md:text-right font-medium">{money(lineTotal(l))}</span>
                    <button type="button" disabled={lines.length === 1}
                      onClick={() => setLines(lines.filter((_, idx) => idx !== i))}
                      className="col-span-1 md:col-span-1 text-red-500 disabled:opacity-30 text-right md:text-center">✕<span className="md:hidden"> Quitar</span></button>
                  </div>
                  {short && (
                    <p className="text-xs text-orange-700 mt-1">
                      ⚠ Solo hay {p.stock} {p.unit}. Puedes guardar el presupuesto: se avisará para hacer el pedido.
                    </p>
                  )}
                </div>
              );
            })}
            <div className="flex flex-wrap gap-4">
              <button type="button" onClick={() => setLines([...lines, newTreatment()])}
                className="text-dental-600 text-sm hover:underline">+ Agregar tratamiento</button>
              <button type="button" onClick={() => setLines([...lines, newProduct()])}
                className="text-dental-600 text-sm hover:underline">+ Agregar medicamento o insumo</button>
            </div>
            {products.length === 0 && (
              <p className="text-xs text-gray-400">
                Para vender productos, ponles un precio de venta en Inventario (botón "Precio de venta").
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
            <p className="text-lg font-bold">Total: {money(formTotal)}</p>
            <div className="flex gap-3">
              <button type="submit" disabled={saving}
                className="bg-dental-600 text-white px-6 py-2 rounded-lg hover:bg-dental-700 disabled:opacity-50">
                {saving ? 'Guardando...' : 'Guardar presupuesto'}
              </button>
              <button type="button" onClick={closeForm} className="px-6 py-2 rounded-lg border hover:bg-gray-50">
                Cancelar
              </button>
            </div>
          </div>
        </form>
      )}

      <SearchBox value={term} onChange={setTerm} count={shownQuotes.length} className="mb-4 max-w-md"
        placeholder="Buscar por paciente, número, tratamiento o producto..." />

      <div className="space-y-4">
        {shownQuotes.length === 0 ? (
          <div className="bg-white rounded-xl shadow p-6 text-center text-gray-400">
            {term ? 'Ningún presupuesto coincide con la búsqueda.' : 'No hay presupuestos.'}
          </div>
        ) : shownQuotes.map(q => {
          const done = q.items.filter(i => i.done).length;
          return (
            <div key={q.id} className="bg-white rounded-xl shadow p-6">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <p className="font-semibold">{q.patient.firstName} {q.patient.lastName}</p>
                  <p className="text-xs text-gray-500">
                    #{q.id} · {new Date(q.createdAt).toLocaleDateString('es')}
                    {q.appointment ? ` · Cita del ${when(q.appointment.date)}` : ''}
                    {q.notes ? ` · ${q.notes}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  {q.paid > 0 && (
                    <a href={`/print/quote/${q.id}`} target="_blank" rel="noopener noreferrer"
                      className="px-3 py-1 rounded-lg border text-sm text-dental-700 hover:bg-dental-50">
                      Recibo PDF
                    </a>
                  )}
                  {canCharge && ['ACCEPTED', 'COMPLETED'].includes(q.status) && total(q) - (q.paid || 0) > 0.001 && (
                    <button onClick={() => openPay(q)}
                      className="px-3 py-1 rounded-lg bg-green-600 text-white text-sm hover:bg-green-700">
                      Cobrar
                    </button>
                  )}
                  <span className={`px-3 py-1 rounded-full text-xs font-medium ${STATUS[q.status].cls}`}>
                    {STATUS[q.status].text}
                  </span>
                  <select value={q.status} disabled={!canWrite} onChange={(e) => setStatus(q.id, e.target.value)}
                    className="border rounded-lg px-2 py-1 text-sm">
                    {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.text}</option>)}
                  </select>
                </div>
              </div>

              <table className="w-full text-sm">
                <tbody>
                  {q.items.map(i => {
                    const product = i.kind === 'PRODUCT';
                    const pending = i.restock && ['OPEN', 'ORDERED'].includes(i.restock.status);
                    return (
                      <tr key={i.id} className="border-b last:border-0">
                        <td className="py-1 w-8">
                          <input type="checkbox" checked={i.done} disabled={!canWrite} onChange={() => toggleDone(i)}
                            title={product ? 'Marcar como entregado (descuenta del inventario)' : 'Marcar como realizado'} />
                        </td>
                        <td className={`py-1 ${i.done ? 'line-through text-gray-400' : ''}`}>
                          {product ? '🧴 ' : ''}{i.name}{i.tooth ? ` (diente ${i.tooth})` : ''}
                          {product && i.done && <span className="text-xs text-green-700 no-underline"> · entregado</span>}
                          {product && !i.done && i.inventoryItem && (
                            <span className="block text-xs text-gray-400 no-underline">
                              En inventario: {i.inventoryItem.stock} {i.inventoryItem.unit}
                            </span>
                          )}
                          {product && !i.done && pending && (
                            <span className="block text-xs text-orange-700 no-underline">
                              ⚠ Falta producto: hay un pedido pendiente en Inventario
                            </span>
                          )}
                        </td>
                        <td className="py-1 text-right">{i.quantity} x {money(i.price)}</td>
                        <td className="py-1 text-right w-28">{money(i.price * i.quantity)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>

              <div className="flex justify-between mt-3 text-sm">
                <span className="text-gray-500">{done} de {q.items.length} realizados o entregados</span>
                <span className="font-bold text-base">Total: {money(total(q))}</span>
              </div>
            </div>
          );
        })}
      </div>
      {payFor && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50" onClick={() => setPayFor(null)}>
          <form onSubmit={savePay} className="bg-white rounded-xl shadow-xl p-6 w-full max-w-md" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-lg font-semibold mb-1">Cobrar presupuesto #{payFor.q.id}</h3>
            <p className="text-sm text-gray-600 mb-4">
              {payFor.q.patient.firstName} {payFor.q.patient.lastName}. Total {money(total(payFor.q))}, pagado {money(payFor.q.paid || 0)}, saldo {money(total(payFor.q) - (payFor.q.paid || 0))}.
            </p>
            <label className="block text-sm font-medium text-gray-700 mb-1">Monto (Q)</label>
            <input required type="number" min="0.01" step="0.01" value={payFor.amount}
              onChange={(e) => setPayFor({ ...payFor, amount: e.target.value })}
              className="w-full border rounded-lg px-3 py-2 mb-3" />
            <label className="block text-sm font-medium text-gray-700 mb-1">Forma de pago</label>
            <select value={payFor.method} onChange={(e) => setPayFor({ ...payFor, method: e.target.value })}
              className="w-full border rounded-lg px-3 py-2 mb-3">
              {Object.entries(METHODS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
            <label className="block text-sm font-medium text-gray-700 mb-1">Notas</label>
            <input value={payFor.notes} onChange={(e) => setPayFor({ ...payFor, notes: e.target.value })}
              className="w-full border rounded-lg px-3 py-2" />
            {payFor.error && <p className="text-red-600 text-sm mt-3">{payFor.error}</p>}
            <div className="flex gap-3 mt-5">
              <button disabled={payFor.busy} className="bg-green-600 text-white px-5 py-2 rounded-lg hover:bg-green-700 disabled:opacity-50">
                {payFor.busy ? 'Guardando...' : 'Cobrar y abrir recibo'}
              </button>
              <button type="button" onClick={() => setPayFor(null)} className="px-5 py-2 rounded-lg border hover:bg-gray-50">Cancelar</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
