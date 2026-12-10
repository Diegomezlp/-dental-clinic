import React, { useState } from 'react';
import { matches } from '../services/search';

// Lista de pacientes con buscador arriba. Para clinicas con muchos pacientes.
// onChange recibe el id (texto). El paciente elegido siempre se queda en la lista.
export default function PatientSelect({ patients, value, onChange, required, disabled, className = '', emptyLabel = 'Elige un paciente' }) {
  const [q, setQ] = useState('');
  const list = patients.filter(
    (p) => String(p.id) === String(value) || matches(q, p.firstName, p.lastName, p.phone, p.email)
  );

  return (
    <div>
      {!disabled && (
        <input
          type="text"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="🔍 Escribe para buscar al paciente"
          className={`${className} mb-1`}
        />
      )}
      <select required={required} disabled={disabled} value={value} onChange={(e) => onChange(e.target.value)}
        className={`${className} disabled:bg-gray-50`}>
        <option value="">{emptyLabel}</option>
        {list.map((p) => (
          <option key={p.id} value={p.id}>{p.firstName} {p.lastName}{p.phone ? ` · ${p.phone}` : ''}</option>
        ))}
      </select>
      {q && list.length === 0 && <p className="text-xs text-red-500 mt-1">Ningún paciente coincide.</p>}
    </div>
  );
}
