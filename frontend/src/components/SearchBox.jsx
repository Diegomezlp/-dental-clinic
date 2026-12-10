import React from 'react';

// Cuadro de busqueda con lupa y boton para borrar
export default function SearchBox({ value, onChange, placeholder = 'Buscar...', className = '', count }) {
  return (
    <div className={className}>
      <div className="relative">
        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none">🔍</span>
        <input
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="w-full border rounded-lg pl-9 pr-9 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-dental-500"
        />
        {value && (
          <button type="button" onClick={() => onChange('')} aria-label="Borrar búsqueda"
            className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700 px-1">✕</button>
        )}
      </div>
      {value && count !== undefined && (
        <p className="text-xs text-gray-500 mt-1">
          {count === 0 ? 'Sin resultados' : `${count} resultado${count === 1 ? '' : 's'}`}
        </p>
      )}
    </div>
  );
}
