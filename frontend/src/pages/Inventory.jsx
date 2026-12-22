import React, { useEffect, useState } from 'react';
import api from '../services/api';
import SearchBox from '../components/SearchBox';
import ReasonModal from '../components/ReasonModal';
import { matches } from '../services/search';

const input = 'w-full border rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-dental-500';
const emptyItem = { name: '', unit: 'unidad', stock: 0, minStock: 5, supplierId: '', salePrice: '' };
const money = (n) => `Q ${Number(n).toFixed(2)}`;
const ORDER_STATUS = {
  OPEN: { text: 'Falta pedir', cls: 'bg-red-100 text-red-700' },
  ORDERED: { text: 'Ya se pidió', cls: 'bg-yellow-100 text-yellow-700' },
  DONE: { text: 'Resuelto', cls: 'bg-green-100 text-green-700' },
  CANCELLED: { text: 'Cancelado', cls: 'bg-gray-100 text-gray-600' }
};
const emptyMove = { itemId: '', type: 'IN', quantity: '', notes: '' };
const emptySupplier = { name: '', phone: '', email: '' };

export default function Inventory() {
  const [tab, setTab] = useState('stock');
  const [items, setItems] = useState([]);
  const [suppliers, setSuppliers] = useState([]);
  const [movements, setMovements] = useState([]);
  const [orders, setOrders] = useState({ open: [], recent: [] });
  // Solo administrador y odontologo corrigen existencias (el servidor tambien lo exige)
  const canCorrect = ['ADMIN', 'DENTIST'].includes(JSON.parse(localStorage.getItem('user') || '{}').role);
  const [reverseFor, setReverseFor] = useState(null); // movimiento que se va a anular
  const [adjustFor, setAdjustFor] = useState(null);   // { item, value } insumo que se va a ajustar
  const [renameFor, setRenameFor] = useState(null); // { item, name } insumo al que se le cambia el nombre
  const [notice, setNotice] = useState('');
  const [term, setTerm] = useState('');
  useEffect(() => { setTerm(''); }, [tab]); // al cambiar de pestaña se limpia la búsqueda
  const [showItemForm, setShowItemForm] = useState(false);
  const [item, setItem] = useState(emptyItem);
  const [move, setMove] = useState(emptyMove);
  const [supplier, setSupplier] = useState(emptySupplier);
  const [saving, setSaving] = useState(false);

  const loadAll = () =>
    Promise.all([
      api.get('/inventory/items'),
      api.get('/inventory/suppliers'),
      api.get('/inventory/movements'),
      api.get('/inventory/restock?all=1')
    ]).then(([i, s, m, o]) => { setItems(i.data); setSuppliers(s.data); setMovements(m.data); setOrders(o.data); })
      .catch(console.error);

  useEffect(() => { loadAll(); }, []);

  const run = async (fn) => {
    setSaving(true);
    try { await fn(); await loadAll(); }
    catch (err) { alert('Error: ' + (err.response?.data?.error || err.message)); }
    finally { setSaving(false); }
  };

  const saveItem = (e) => {
    e.preventDefault();
    run(async () => {
      await api.post('/inventory/items', item);
      setItem(emptyItem);
      setShowItemForm(false);
    });
  };

  const saveMove = (e) => {
    e.preventDefault();
    run(async () => {
      await api.post('/inventory/movements', move);
      setMove(emptyMove);
    });
  };

  const saveSupplier = (e) => {
    e.preventDefault();
    run(async () => {
      await api.post('/inventory/suppliers', supplier);
      setSupplier(emptySupplier);
    });
  };

  const changeMin = (it) => {
    const v = window.prompt(`Stock mínimo para "${it.name}"`, it.minStock);
    if (v === null) return;
    const n = parseInt(v);
    if (isNaN(n) || n < 0) return alert('Número no válido');
    run(() => api.put(`/inventory/items/${it.id}`, { minStock: n }));
  };

  const changeSale = (it) => {
    const v = window.prompt(
      `Precio de venta de "${it.name}" (Q).\nEs lo que paga el paciente. Déjalo vacío si no se vende.`,
      it.salePrice ?? ''
    );
    if (v === null) return;
    if (v.trim() !== '' && (isNaN(parseFloat(v)) || parseFloat(v) < 0)) return alert('Precio no válido');
    run(() => api.put(`/inventory/items/${it.id}`, { salePrice: v.trim() }));
  };

  // Un movimiento se puede anular si lo hizo una persona (no una venta ni una correccion) y nadie lo anuló antes
  const fromQuote = (m) => m.source === 'SALE' || m.source === 'SALE_RETURN' || /^(Venta|Devoluci)/.test(m.notes || '');
  const canReverse = (m) => canCorrect && !m.reversal && !m.reversesId && m.source === 'MANUAL' && !fromQuote(m);

  const doReverse = async (reason) => {
    const m = reverseFor;
    await api.post(`/inventory/movements/${m.id}/reverse`, { reason });
    setReverseFor(null);
    setNotice(`Listo: se anuló la ${m.type === 'IN' ? 'entrada' : 'salida'} de ${m.quantity} de "${m.item.name}". La existencia volvió a como estaba.`);
    await loadAll();
  };

  const doAdjust = async (reason) => {
    const { item: it, value } = adjustFor;
    const { data } = await api.post(`/inventory/items/${it.id}/adjust`, { newStock: parseInt(value), reason });
    setAdjustFor(null);
    setNotice(`Listo: "${it.name}" pasó de ${data.before} a ${data.after} ${it.unit}. Quedó registrado como corrección.`);
    await loadAll();
  };

  const doRename = async (reason) => {
    const { item: it, name } = renameFor;
    await api.put(`/inventory/items/${it.id}`, { name: name.trim(), reason });
    setRenameFor(null);
    setNotice(`Listo: "${it.name}" ahora se llama "${name.trim()}". Quedo en el historial con tu motivo.`);
    await loadAll();
  };

  const adjustDiff = adjustFor && adjustFor.value !== '' ? parseInt(adjustFor.value) - adjustFor.item.stock : null;

  const setOrder = (o, status) => run(() => api.put(`/inventory/restock/${o.id}`, { status }));

  const toggleActive = (it) => run(() => api.put(`/inventory/items/${it.id}`, { active: !it.active }));

  const active = items.filter(i => i.active);
  const low = active.filter(i => i.stock <= i.minStock);
  const tabCls = (t) =>
    `px-4 py-2 rounded-lg ${tab === t ? 'bg-dental-600 text-white' : 'bg-white text-gray-600 hover:bg-dental-50'}`;

  const shownItems = items.filter(i => matches(term, i.name, i.unit, i.supplier?.name));
  const shownOrders = orders.open.filter(o => {
    const p = o.quoteItem?.quote?.patient;
    return matches(term, o.inventoryItem.name, p?.firstName, p?.lastName, o.inventoryItem.supplier?.name);
  });
  const shownMoves = movements.filter(m => matches(term, m.item.name, m.notes, m.type === 'IN' ? 'entrada' : 'salida'));
  const shownSuppliers = suppliers.filter(s => matches(term, s.name, s.phone, s.email));
  const shownCount = { stock: shownItems, orders: shownOrders, moves: shownMoves, suppliers: shownSuppliers }[tab].length;

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-2xl font-bold text-gray-800">Inventario</h2>
        {tab === 'stock' && (
          <button onClick={() => setShowItemForm(!showItemForm)}
            className="bg-dental-600 text-white px-4 py-2 rounded-lg hover:bg-dental-700">
            + Nuevo insumo
          </button>
        )}
      </div>

      {notice && (
        <div className="bg-green-50 border border-green-200 text-green-800 rounded-xl p-4 mb-6 flex justify-between gap-3">
          <span>{notice}</span>
          <button onClick={() => setNotice('')} className="text-green-700">✕</button>
        </div>
      )}

      {low.length > 0 && (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-xl p-4 mb-6">
          <p className="font-semibold mb-1">⚠️ Hay que comprar: {low.length} insumo(s) con poco stock</p>
          <p className="text-sm">
            {low.map(i => `${i.name} (${i.stock} ${i.unit})`).join(' · ')}
          </p>
        </div>
      )}

      {orders.open.length > 0 && (
        <div className="bg-orange-50 border border-orange-200 text-orange-800 rounded-xl p-4 mb-6">
          <p className="font-semibold mb-1">🛒 Hay que hacer pedidos: {orders.open.length} producto(s) pedido(s) por pacientes</p>
          <p className="text-sm">
            {orders.open.map(o => `${o.inventoryItem.name} (faltan ${Math.max(0, o.quantity - o.inventoryItem.stock)})`).join(' · ')}
          </p>
          <button onClick={() => setTab('orders')} className="text-sm underline mt-1">Ver pedidos</button>
        </div>
      )}

      <div className="flex gap-2 mb-6 overflow-x-auto">
        <button className={tabCls('stock')} onClick={() => setTab('stock')}>Existencias</button>
        <button className={tabCls('orders')} onClick={() => setTab('orders')}>
          Pedidos{orders.open.length ? ` (${orders.open.length})` : ''}
        </button>
        <button className={tabCls('moves')} onClick={() => setTab('moves')}>Entradas y salidas</button>
        <button className={tabCls('suppliers')} onClick={() => setTab('suppliers')}>Proveedores</button>
      </div>

      <SearchBox value={term} onChange={setTerm} count={shownCount} className="mb-6 max-w-md"
        placeholder={{
          stock: 'Buscar insumo o proveedor...',
          orders: 'Buscar pedido por producto, paciente o proveedor...',
          moves: 'Buscar movimiento por insumo o nota...',
          suppliers: 'Buscar proveedor...'
        }[tab]} />

      {tab === 'stock' && (
        <>
          {showItemForm && (
            <form onSubmit={saveItem} className="bg-white rounded-xl shadow p-6 mb-6 grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-3">
                <label className="block text-sm font-medium text-gray-700 mb-1">Nombre</label>
                <input required value={item.name} onChange={(e) => setItem({ ...item, name: e.target.value })}
                  placeholder="Ej: Guantes de látex" className={input} />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Unidad</label>
                <input value={item.unit} onChange={(e) => setItem({ ...item, unit: e.target.value })}
                  placeholder="caja, bolsa, frasco" className={input} />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Existencia inicial</label>
                <input type="number" min="0" value={item.stock}
                  onChange={(e) => setItem({ ...item, stock: e.target.value })} className={input} />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-1">Stock mínimo (alerta)</label>
                <input type="number" min="0" value={item.minStock}
                  onChange={(e) => setItem({ ...item, minStock: e.target.value })} className={input} />
              </div>
              <div className="md:col-span-3">
                <label className="block text-sm font-medium text-gray-700 mb-1">Precio de venta al paciente, Q (opcional)</label>
                <input type="number" min="0" step="0.01" value={item.salePrice}
                  onChange={(e) => setItem({ ...item, salePrice: e.target.value })}
                  placeholder="Solo si se lo vendes al paciente. Ej: 45" className={input} />
                <p className="text-xs text-gray-400 mt-1">Con precio, el producto sale en Presupuestos y se descuenta del inventario al entregarlo.</p>
              </div>
              <div className="md:col-span-3">
                <label className="block text-sm font-medium text-gray-700 mb-1">Proveedor</label>
                <select value={item.supplierId} onChange={(e) => setItem({ ...item, supplierId: e.target.value })} className={input}>
                  <option value="">Sin proveedor</option>
                  {suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </div>
              <div className="md:col-span-3 flex gap-3">
                <button type="submit" disabled={saving}
                  className="bg-dental-600 text-white px-6 py-2 rounded-lg hover:bg-dental-700 disabled:opacity-50">
                  {saving ? 'Guardando...' : 'Guardar insumo'}
                </button>
                <button type="button" onClick={() => setShowItemForm(false)} className="px-6 py-2 rounded-lg border hover:bg-gray-50">
                  Cancelar
                </button>
              </div>
            </form>
          )}

          <div className="bg-white rounded-xl shadow p-6">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-gray-500 border-b">
                  <th className="pb-2">Insumo</th><th className="pb-2">Proveedor</th>
                  <th className="pb-2 text-right">Existencia</th><th className="pb-2 text-right">Mínimo</th>
                  <th className="pb-2 text-right">Precio de venta</th>
                  <th className="pb-2">Estado</th><th className="pb-2"></th>
                </tr>
              </thead>
              <tbody>
                {shownItems.length === 0 ? (
                  <tr><td colSpan={7} className="text-center text-gray-400 py-6">{term ? 'Ningún insumo coincide.' : 'Aún no hay insumos.'}</td></tr>
                ) : shownItems.map(it => {
                  const isLow = it.stock <= it.minStock;
                  return (
                    <tr key={it.id} className={`border-b last:border-0 ${it.active ? '' : 'opacity-50'}`}>
                      <td className="py-2 font-medium">{it.name}</td>
                      <td className="py-2">{it.supplier?.name || '—'}</td>
                      <td className="py-2 text-right font-bold">{it.stock} {it.unit}</td>
                      <td className="py-2 text-right">{it.minStock}</td>
                      <td className="py-2 text-right">{it.salePrice != null ? money(it.salePrice) : <span className="text-gray-400">No se vende</span>}</td>
                      <td className="py-2">
                        <span className={`px-2 py-1 rounded-full text-xs font-medium ${
                          isLow ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'}`}>
                          {isLow ? 'Poco stock' : 'Bien'}
                        </span>
                      </td>
                      <td className="py-2 text-right space-x-3">
                        {canCorrect && (
                          <button onClick={() => setRenameFor({ item: it, name: it.name })}
                            className="text-dental-600 hover:underline">Cambiar nombre</button>
                        )}
                        {canCorrect && (
                          <button onClick={() => setAdjustFor({ item: it, value: String(it.stock) })}
                            className="text-orange-700 hover:underline">Corregir existencia</button>
                        )}
                        <button onClick={() => changeMin(it)} className="text-dental-600 hover:underline">Cambiar mínimo</button>
                        <button onClick={() => changeSale(it)} className="text-dental-600 hover:underline">Precio de venta</button>
                        <button onClick={() => toggleActive(it)} className="text-gray-500 hover:underline">
                          {it.active ? 'Ocultar' : 'Activar'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === 'orders' && (
        <div className="space-y-6">
          <p className="text-sm text-gray-500">
            Aquí salen los productos que un paciente pidió y no alcanzan en el inventario.
            Cuando registras la entrada del producto, el aviso se cierra solo.
          </p>

          <div className="bg-white rounded-xl shadow p-6 overflow-x-auto">
            <h3 className="font-semibold mb-3">Por pedir</h3>
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-gray-500 border-b">
                  <th className="pb-2">Producto</th><th className="pb-2 text-right">Hay</th>
                  <th className="pb-2 text-right">Se necesitan</th><th className="pb-2">Para</th>
                  <th className="pb-2">Proveedor</th><th className="pb-2">Estado</th><th className="pb-2"></th>
                </tr>
              </thead>
              <tbody>
                {shownOrders.length === 0 ? (
                  <tr><td colSpan={7} className="text-center text-gray-400 py-6">{term ? 'Ningún pedido coincide.' : 'No hay pedidos pendientes. 🎉'}</td></tr>
                ) : shownOrders.map(o => {
                  const s = ORDER_STATUS[o.status];
                  const patient = o.quoteItem?.quote?.patient;
                  return (
                    <tr key={o.id} className="border-b last:border-0 align-top">
                      <td className="py-2 font-medium">{o.inventoryItem.name}</td>
                      <td className="py-2 text-right">{o.inventoryItem.stock} {o.inventoryItem.unit}</td>
                      <td className="py-2 text-right font-bold">{o.quantity}</td>
                      <td className="py-2">
                        {patient ? `${patient.firstName} ${patient.lastName}` : '—'}
                        {o.quoteItem && <span className="text-xs text-gray-400"> · Presupuesto #{o.quoteItem.quoteId}</span>}
                      </td>
                      <td className="py-2">
                        {o.inventoryItem.supplier?.name || '—'}
                        {o.inventoryItem.supplier?.phone && <span className="block text-xs text-gray-400">{o.inventoryItem.supplier.phone}</span>}
                      </td>
                      <td className="py-2"><span className={`px-2 py-1 rounded-full text-xs font-medium ${s.cls}`}>{s.text}</span></td>
                      <td className="py-2 text-right space-x-3 whitespace-nowrap">
                        {o.status === 'OPEN' && (
                          <button onClick={() => setOrder(o, 'ORDERED')} className="text-dental-600 hover:underline">Ya lo pedí</button>
                        )}
                        <button onClick={() => setOrder(o, 'CANCELLED')} className="text-gray-500 hover:underline">Ya no se necesita</button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {orders.recent.length > 0 && (
            <div className="bg-white rounded-xl shadow p-6 overflow-x-auto">
              <h3 className="font-semibold mb-3">Últimos cerrados</h3>
              <table className="w-full text-sm">
                <tbody>
                  {orders.recent.map(o => {
                    const s = ORDER_STATUS[o.status];
                    return (
                      <tr key={o.id} className="border-b last:border-0">
                        <td className="py-2">{new Date(o.updatedAt).toLocaleDateString('es')}</td>
                        <td className="py-2 font-medium">{o.inventoryItem.name}</td>
                        <td className="py-2 text-right">{o.quantity}</td>
                        <td className="py-2"><span className={`px-2 py-1 rounded-full text-xs font-medium ${s.cls}`}>{s.text}</span></td>
                        <td className="py-2 text-gray-500">{o.notes}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'moves' && (
        <>
          <form onSubmit={saveMove} className="bg-white rounded-xl shadow p-6 mb-6 grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
            <div className="md:col-span-2">
              <label className="block text-sm font-medium text-gray-700 mb-1">Insumo</label>
              <select required value={move.itemId} onChange={(e) => setMove({ ...move, itemId: e.target.value })} className={input}>
                <option value="">Elige un insumo</option>
                {active.map(i => <option key={i.id} value={i.id}>{i.name} ({i.stock} {i.unit})</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Tipo</label>
              <select value={move.type} onChange={(e) => setMove({ ...move, type: e.target.value })} className={input}>
                <option value="IN">Entrada (compra)</option>
                <option value="OUT">Salida (uso)</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Cantidad</label>
              <input required type="number" min="1" value={move.quantity}
                onChange={(e) => setMove({ ...move, quantity: e.target.value })} className={input} />
            </div>
            <div className="md:col-span-3">
              <label className="block text-sm font-medium text-gray-700 mb-1">Notas</label>
              <input value={move.notes} onChange={(e) => setMove({ ...move, notes: e.target.value })} className={input} />
            </div>
            <button type="submit" disabled={saving}
              className="bg-dental-600 text-white px-6 py-2 rounded-lg hover:bg-dental-700 disabled:opacity-50">
              {saving ? 'Guardando...' : 'Registrar'}
            </button>
          </form>

          <div className="bg-white rounded-xl shadow p-6">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-gray-500 border-b">
                  <th className="pb-2">Fecha</th><th className="pb-2">Insumo</th>
                  <th className="pb-2">Tipo</th><th className="pb-2 text-right">Cantidad</th><th className="pb-2">Notas</th>
                  <th className="pb-2"></th>
                </tr>
              </thead>
              <tbody>
                {shownMoves.length === 0 ? (
                  <tr><td colSpan={6} className="text-center text-gray-400 py-6">{term ? 'Ningún movimiento coincide.' : 'Sin movimientos.'}</td></tr>
                ) : shownMoves.map(m => (
                  <tr key={m.id} className={`border-b last:border-0 align-top ${m.reversal ? 'text-gray-400' : ''}`}>
                    <td className="py-2">{new Date(m.createdAt).toLocaleString('es')}</td>
                    <td className="py-2">{m.item.name}</td>
                    <td className="py-2">
                      <span className={`px-2 py-1 rounded-full text-xs font-medium ${
                        m.type === 'IN' ? 'bg-green-100 text-green-700' : 'bg-orange-100 text-orange-700'}`}>
                        {m.type === 'IN' ? 'Entrada' : 'Salida'}
                      </span>
                    </td>
                    <td className={`py-2 text-right font-medium ${m.reversal ? 'line-through' : ''}`}>{m.type === 'IN' ? '+' : '-'}{m.quantity}</td>
                    <td className="py-2">
                      {m.notes}
                      {m.reversal && <span className="ml-2 px-2 py-0.5 rounded-full text-xs bg-gray-100 text-gray-600">Anulado</span>}
                      {m.source === 'CORRECTION' && <span className="ml-2 px-2 py-0.5 rounded-full text-xs bg-yellow-100 text-yellow-800">Corrección</span>}
                      {m.reason && <span className="block text-xs text-gray-500">Motivo: {m.reason}</span>}
                    </td>
                    <td className="py-2 text-right whitespace-nowrap">
                      {canReverse(m) && (
                        <button onClick={() => setReverseFor(m)} className="text-orange-700 hover:underline">Anular</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {reverseFor && (
        <ReasonModal
          title={`Anular ${reverseFor.type === 'IN' ? 'entrada' : 'salida'} de ${reverseFor.quantity}`}
          confirmLabel="Anular movimiento"
          description={
            <>
              <b>{reverseFor.item.name}</b>, registrada el {new Date(reverseFor.createdAt).toLocaleString('es')}.
              <br />
              Se hará el movimiento contrario ({reverseFor.type === 'IN' ? 'sale' : 'vuelve'} {reverseFor.quantity}). El registro original <b>no se borra</b>: queda marcado como anulado.
            </>
          }
          onConfirm={doReverse}
          onClose={() => setReverseFor(null)}
        />
      )}

      {renameFor && (
        <ReasonModal
          title="Cambiar nombre del insumo"
          confirmLabel="Guardar nombre"
          canConfirm={renameFor.name.trim().length >= 2 && renameFor.name.trim() !== renameFor.item.name}
          description={<>Nombre actual: <b>{renameFor.item.name}</b>. Solo cambia el nombre: la existencia y los movimientos quedan igual.</>}
          onConfirm={doRename}
          onClose={() => setRenameFor(null)}
        >
          <label className="block text-sm font-medium text-gray-700 mb-1">Nombre nuevo</label>
          <input value={renameFor.name} maxLength={120}
            onChange={(e) => setRenameFor({ ...renameFor, name: e.target.value })} className={input} />
        </ReasonModal>
      )}

      {adjustFor && (
        <ReasonModal
          title="Corregir existencia"
          confirmLabel="Guardar corrección"
          canConfirm={adjustFor.value !== '' && adjustDiff !== 0 && adjustDiff !== null && !isNaN(adjustDiff)}
          description={
            <>
              <b>{adjustFor.item.name}</b>. El sistema dice que hay <b>{adjustFor.item.stock} {adjustFor.item.unit}</b>.
              Escribe cuánto hay <b>de verdad</b> (cuéntalo). Se guarda la diferencia como una corrección.
            </>
          }
          onConfirm={doAdjust}
          onClose={() => setAdjustFor(null)}
        >
          <label className="block text-sm font-medium text-gray-700 mb-1">Existencia real</label>
          <input type="number" min="0" step="1" value={adjustFor.value}
            onChange={(e) => setAdjustFor({ ...adjustFor, value: e.target.value })} className={input} />
          <p className={`text-sm mt-2 ${adjustDiff === 0 || adjustDiff === null || isNaN(adjustDiff) ? 'text-gray-400' : adjustDiff > 0 ? 'text-green-700' : 'text-orange-700'}`}>
            {adjustDiff === null || isNaN(adjustDiff)
              ? 'Escribe un número entero.'
              : adjustDiff === 0
                ? 'Es la misma existencia: no hay nada que corregir.'
                : adjustDiff > 0
                  ? `Se registrará una entrada de corrección de ${adjustDiff}.`
                  : `Se registrará una salida de corrección de ${-adjustDiff}.`}
          </p>
        </ReasonModal>
      )}

      {tab === 'suppliers' && (
        <>
          <form onSubmit={saveSupplier} className="bg-white rounded-xl shadow p-6 mb-6 grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Nombre</label>
              <input required value={supplier.name} onChange={(e) => setSupplier({ ...supplier, name: e.target.value })} className={input} />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Teléfono</label>
              <input value={supplier.phone} onChange={(e) => setSupplier({ ...supplier, phone: e.target.value })} className={input} />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Correo</label>
              <input type="email" value={supplier.email} onChange={(e) => setSupplier({ ...supplier, email: e.target.value })} className={input} />
            </div>
            <button type="submit" disabled={saving}
              className="bg-dental-600 text-white px-6 py-2 rounded-lg hover:bg-dental-700 disabled:opacity-50">
              + Agregar
            </button>
          </form>

          <div className="bg-white rounded-xl shadow p-6">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-gray-500 border-b">
                  <th className="pb-2">Proveedor</th><th className="pb-2">Teléfono</th><th className="pb-2">Correo</th>
                </tr>
              </thead>
              <tbody>
                {shownSuppliers.length === 0 ? (
                  <tr><td colSpan={3} className="text-center text-gray-400 py-6">{term ? 'Ningún proveedor coincide.' : 'Sin proveedores.'}</td></tr>
                ) : shownSuppliers.map(s => (
                  <tr key={s.id} className="border-b last:border-0">
                    <td className="py-2 font-medium">{s.name}</td>
                    <td className="py-2">{s.phone || '—'}</td>
                    <td className="py-2">{s.email || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
