import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import api from '../services/api';
import PrintShell, { money, longDate } from '../components/PrintShell';

const STATUS = { DRAFT: 'Borrador', ACCEPTED: 'Aceptado', COMPLETED: 'Terminado', REJECTED: 'Rechazado' };

export default function PrintQuote() {
  const { id } = useParams();
  const [q, setQ] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get(`/quotes/${id}`)
      .then(r => setQ(r.data))
      .catch(err => setError(err.response?.data?.error || 'No se pudo cargar el presupuesto'));
  }, [id]);

  const number = `P-${String(id).padStart(6, '0')}`;
  const name = q ? `${q.patient.firstName} ${q.patient.lastName}` : '';

  return (
    <PrintShell title="PRESUPUESTO" number={number} loading={!q} error={error}
      fileName={q ? `Presupuesto ${number} - ${name}` : ''}>
      {q && (
        <>
          <section className="grid grid-cols-2 gap-4 text-sm mb-6">
            <div>
              <p className="text-gray-500">Paciente</p>
              <p className="font-semibold">{name}</p>
              <p>{q.patient.phone}</p>
            </div>
            <div className="text-right">
              <p className="text-gray-500">Fecha</p>
              <p className="font-semibold">{longDate(q.createdAt)}</p>
              <p>Estado: {STATUS[q.status]}</p>
            </div>
          </section>

          <table className="w-full text-sm mb-4">
            <thead>
              <tr className="border-b-2 text-left text-gray-600">
                <th className="py-2">Tratamiento</th>
                <th className="py-2">Diente</th>
                <th className="py-2 text-right">Cant.</th>
                <th className="py-2 text-right">Precio</th>
                <th className="py-2 text-right">Subtotal</th>
              </tr>
            </thead>
            <tbody>
              {q.items.map(i => (
                <tr key={i.id} className="border-b">
                  <td className="py-2">{i.name}{i.kind === 'PRODUCT' ? ' (producto)' : ''}</td>
                  <td className="py-2">{i.tooth || '—'}</td>
                  <td className="py-2 text-right">{i.quantity}</td>
                  <td className="py-2 text-right">{money(i.price)}</td>
                  <td className="py-2 text-right">{money(i.price * i.quantity)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="flex justify-end mb-6">
            <div className="w-64 text-sm">
              <div className="flex justify-between border-t-2 pt-2 text-lg font-bold">
                <span>TOTAL</span><span>{money(q.total)}</span>
              </div>
              {q.paid !== null && q.paid > 0 && (
                <>
                  <div className="flex justify-between mt-1"><span>Pagado</span><span>{money(q.paid)}</span></div>
                  <div className="flex justify-between font-semibold"><span>Saldo</span><span>{money(q.total - q.paid)}</span></div>
                </>
              )}
            </div>
          </div>

          {q.notes && (
            <p className="text-sm mb-6"><b>Notas:</b> {q.notes}</p>
          )}

          <div className="grid grid-cols-2 gap-12 mt-16 text-sm text-center">
            <div className="border-t pt-1">Firma del paciente</div>
            <div className="border-t pt-1">Firma del odontólogo</div>
          </div>

          <p className="text-xs text-gray-400 mt-10 text-center">
            Este documento es un presupuesto. No es una factura.
          </p>
        </>
      )}
    </PrintShell>
  );
}
