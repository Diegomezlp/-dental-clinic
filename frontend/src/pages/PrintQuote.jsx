import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import api from '../services/api';
import PrintShell, { money, longDate } from '../components/PrintShell';

const METHODS = { CASH: 'Efectivo', CARD: 'Tarjeta', TRANSFER: 'Transferencia' };

// El presupuesto cobrado funciona como RECIBO. Si todavia no se ha cobrado nada, no se genera.
export default function PrintQuote() {
  const { id } = useParams();
  const [q, setQ] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get(`/quotes/${id}`)
      .then(r => {
        if (!r.data.paid || r.data.paid <= 0) {
          setError('Este presupuesto todavía no tiene cobros. El recibo se genera cuando se cobra.');
        } else {
          setQ(r.data);
        }
      })
      .catch(err => setError(err.response?.data?.error || 'No se pudo cargar el recibo'));
  }, [id]);

  const number = `RP-${String(id).padStart(6, '0')}`;
  const name = q ? `${q.patient.firstName} ${q.patient.lastName}` : '';
  const balance = q ? Math.round((q.total - q.paid) * 100) / 100 : 0;

  return (
    <PrintShell title="RECIBO" number={number} loading={!q && !error} error={error}
      fileName={q ? `Recibo ${number} - ${name}` : ''}>
      {q && (
        <>
          <section className="grid grid-cols-2 gap-4 text-sm mb-6">
            <div>
              <p className="text-gray-500">Recibimos de</p>
              <p className="font-semibold">{name}</p>
              <p>{q.patient.phone}</p>
            </div>
            <div className="text-right">
              <p className="text-gray-500">Fecha</p>
              <p className="font-semibold">{longDate(new Date())}</p>
              <p>Presupuesto #{q.id}</p>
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
                  <td className="py-2">{i.tooth || '-'}</td>
                  <td className="py-2 text-right">{i.quantity}</td>
                  <td className="py-2 text-right">{money(i.price)}</td>
                  <td className="py-2 text-right">{money(i.price * i.quantity)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <p className="text-sm font-semibold mb-1">Pagos recibidos</p>
          <table className="w-full text-sm mb-4">
            <tbody>
              {q.payments.map(p => (
                <tr key={p.id} className="border-b">
                  <td className="py-1">{longDate(p.createdAt)}</td>
                  <td className="py-1">{METHODS[p.method] || p.method}</td>
                  <td className="py-1 text-right">{money(p.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="flex justify-end mb-6">
            <div className="w-64 text-sm space-y-1">
              <div className="flex justify-between"><span>Total</span><span>{money(q.total)}</span></div>
              <div className="flex justify-between"><span>Pagado</span><span>{money(q.paid)}</span></div>
              <div className="flex justify-between border-t-2 pt-1 text-lg font-bold">
                <span>{balance > 0 ? 'Saldo' : 'Saldo'}</span><span>{money(balance)}</span>
              </div>
              {balance <= 0 && <p className="text-right font-semibold text-green-700">PAGADO COMPLETO</p>}
            </div>
          </div>

          {q.notes && (
            <p className="text-sm mb-6"><b>Notas:</b> {q.notes}</p>
          )}

          <div className="grid grid-cols-2 gap-12 mt-16 text-sm text-center">
            <div className="border-t pt-1">Recibido por</div>
            <div className="border-t pt-1">Firma del paciente</div>
          </div>

          <p className="text-xs text-gray-400 mt-10 text-center">
            Este recibo es un comprobante de pago. No sustituye una factura.
          </p>
        </>
      )}
    </PrintShell>
  );
}
