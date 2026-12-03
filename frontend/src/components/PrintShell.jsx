import React, { useEffect, useState } from 'react';
import api from '../services/api';

export const money = (n) =>
  `Q ${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const longDate = (d) =>
  new Date(d).toLocaleDateString('es', { day: 'numeric', month: 'long', year: 'numeric' });

// Marco de los documentos para imprimir: encabezado de la clinica y botones.
// Los botones no salen en el papel. El nombre del archivo PDF sale de "fileName".
export default function PrintShell({ title, number, fileName, loading, error, children }) {
  const [clinic, setClinic] = useState({ name: 'Clínica Dental', address: '', phone: '', email: '' });

  useEffect(() => {
    api.get('/clinic').then(r => setClinic(r.data)).catch(() => {});
  }, []);

  useEffect(() => {
    if (fileName) document.title = fileName;
    return () => { document.title = 'Clínica Dental'; };
  }, [fileName]);

  return (
    <div className="min-h-screen bg-gray-100 print:bg-white">
      <div className="print:hidden bg-white shadow px-6 py-3 flex flex-wrap items-center gap-3">
        <button onClick={() => window.print()} disabled={loading || Boolean(error)}
          className="bg-dental-600 text-white px-5 py-2 rounded-lg hover:bg-dental-700 disabled:opacity-50">
          🖨️ Imprimir o guardar PDF
        </button>
        <button onClick={() => window.close()} className="px-4 py-2 rounded-lg border hover:bg-gray-50">Cerrar</button>
        <p className="text-sm text-gray-500">
          En la ventana que se abre, elige <b>Guardar como PDF</b> en "Destino".
        </p>
      </div>

      <div className="max-w-3xl mx-auto bg-white shadow my-6 p-10 print:shadow-none print:my-0 print:p-0">
        {error ? (
          <p className="text-red-600">{error}</p>
        ) : loading ? (
          <p className="text-gray-400">Cargando...</p>
        ) : (
          <>
            <header className="flex justify-between items-start border-b-2 border-dental-600 pb-4 mb-6">
              <div>
                <h1 className="text-2xl font-bold text-dental-700">🦷 {clinic.name}</h1>
                {clinic.address && <p className="text-sm text-gray-600">{clinic.address}</p>}
                <p className="text-sm text-gray-600">
                  {[clinic.phone && `Tel. ${clinic.phone}`, clinic.email].filter(Boolean).join(' · ')}
                </p>
              </div>
              <div className="text-right">
                <p className="text-xl font-bold tracking-wide">{title}</p>
                <p className="text-gray-600">No. {number}</p>
              </div>
            </header>
            {children}
          </>
        )}
      </div>
    </div>
  );
}
