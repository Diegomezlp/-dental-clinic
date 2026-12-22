import React from 'react';

const input = 'w-full border rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-dental-500';

// Lista de insumos que gasta un tratamiento cada vez que se realiza.
// value = [{ itemId: '5', quantity: '2' }]. items = insumos del inventario.
export default function SuppliesEditor({ value, items, onChange }) {
  const usable = items.filter(i => i.active);
  const set = (idx, patch) => onChange(value.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  const taken = new Set(value.map(l => String(l.itemId)));

  return (
    <div>
      {value.length === 0 && (
        <p className="text-sm text-gray-400 mb-2">Este tratamiento no gasta insumos.</p>
      )}
      <div className="space-y-2">
        {value.map((l, idx) => {
          const it = items.find(i => String(i.id) === String(l.itemId));
          return (
            <div key={idx} className="grid grid-cols-12 gap-2 items-center">
              <select value={l.itemId} onChange={(e) => set(idx, { itemId: e.target.value })} className={`${input} col-span-7`}>
                <option value="">Elige un insumo</option>
                {usable.concat(it && !it.active ? [it] : []).map(i => (
                  <option key={i.id} value={i.id} disabled={taken.has(String(i.id)) && String(i.id) !== String(l.itemId)}>
                    {i.name} ({i.stock} {i.unit})
                  </option>
                ))}
              </select>
              <input type="number" min="1" max="10000" step="1" value={l.quantity}
                onChange={(e) => set(idx, { quantity: e.target.value })} className={`${input} col-span-3`} />
              <span className="col-span-1 text-xs text-gray-500 truncate">{it?.unit || ''}</span>
              <button type="button" onClick={() => onChange(value.filter((_, i) => i !== idx))}
                className="col-span-1 text-red-500" title="Quitar">✕</button>
            </div>
          );
        })}
      </div>
      <button type="button" onClick={() => onChange([...value, { itemId: '', quantity: '1' }])}
        className="text-sm text-dental-600 hover:underline mt-2">+ Agregar insumo</button>
      <p className="text-xs text-gray-400 mt-1">Cantidad que se gasta cada vez que se realiza el tratamiento. Se descuenta del inventario al marcarlo como realizado.</p>
    </div>
  );
}

// Lista del formulario -> lo que recibe el servidor. Quita lineas vacias.
export const suppliesBody = (list) =>
  list.filter(l => l.itemId !== '').map(l => ({ itemId: parseInt(l.itemId), quantity: parseInt(l.quantity) }));

// Lista valida: cada linea con insumo y cantidad entera positiva, sin repetidos
export const suppliesValid = (list) => {
  const filled = list.filter(l => l.itemId !== '');
  if (filled.some(l => !Number.isInteger(Number(l.quantity)) || Number(l.quantity) < 1)) return false;
  return new Set(filled.map(l => String(l.itemId))).size === filled.length;
};

export const fromTreatment = (t) => (t.supplies || []).map(s => ({ itemId: String(s.itemId), quantity: String(s.quantity) }));

export const suppliesText = (list, items) => {
  const filled = list.filter(l => l.itemId !== '');
  if (filled.length === 0) return 'ninguno';
  return filled.map(l => `${items.find(i => String(i.id) === String(l.itemId))?.name || '?'} x${l.quantity}`).join(', ');
};
