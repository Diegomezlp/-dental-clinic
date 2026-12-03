import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import api from '../services/api';
import PrintShell, { money, longDate } from '../components/PrintShell';

const METHODS = { CASH: 'Efectivo', CARD: 'Tarjeta', TRANSFER: 'Transferencia' };

export default function PrintReceipt() {
  const { id } = useParams();
  const [p, setP] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get(`/finance/payments/${id}`)
      .then(r => setP(r.data))
      .catch(err => setError(err.response?.data?.error || 'No se pudo cargar el recibo'));
  }, [id]);

  const number = `R-${String(id).padStart(6, '0')}`;
  const name = p ? `${p.patient.firstName} ${p.patient.lastName}` : '';

  return (
    <PrintShell title="RECIBO DE PAGO" number={number} loading={!p} error={error}
      fileName={p ? `Recibo ${number} - ${name}` : ''}>
      {p && (
        <>
          <section className="grid grid-cols-2 gap-4 text-sm mb-6">
            <div>
              <p className="text-gray-500">Recibimos de</p>
              <p className="font-semibold">{name}</p>
              <p>{p.patient.phone}</p>
            </div>
            <div className="text-right">
              <p className="text-gray-500">Fecha</p>
              <p className="font-semibold">{longDate(p.createdAt)}</p>
              <p>{new Date(p.createdAt).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })}</p>
            </div>
          </section>

          <div className="bg-gray-50 print:bg-white border-2 rounded-lg p-5 mb-6 flex items-center justify-between">
            <div>
              <p className="text-gray-500 text-sm">La cantidad de</p>
              <p className="text-3xl font-bold">{money(p.amount)}</p>
            </div>
            <div className="text-right text-sm">
              <p className="text-gray-500">Forma de pago</p>
              <p className="font-semibold">{METHODS[p.method]}</p>
            </div>
          </div>

          {p.quote ? (
            <>
              <p className="text-sm font-semibold mb-2">Por concepto de: Presupuesto P-{String(p.quote.id).padStart(6, '0')}</p>
              <table className="w-full text-sm mb-4">
                <thead>
                  <tr className="border-b-2 text-left text-gray-600">
                    <th className="py-2">Tratamiento</th>
                    <th className="py-2">Diente</th>
                    <th className="py-2 text-right">Cant.</th>
                    <th className="py-2 text-right">Subtotal</th>
                  </tr>
                </thead>
                <tbody>
                  {p.quote.items.map((i, idx) => (
                    <tr key={idx} className="border-b">
                      <td className="py-1">{i.name}</td>
                      <td className="py-1">{i.tooth || '—'}</td>
                      <td className="py-1 text-right">{i.quantity}</td>
                      <td className="py-1 text-right">{money(i.price * i.quantity)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <div className="flex justify-end mb-6">
                <div className="w-72 text-sm space-y-1">
                  <div className="flex justify-between"><span>Total del presupuesto</span><span>{money(p.quote.total)}</span></div>
                  <div className="flex justify-between"><span>Pagado hasta este recibo</span><span>{money(p.quote.paidUntil)}</span></div>
                  <div className="flex justify-between border-t-2 pt-1 font-bold text-base">
                    <span>Saldo pendiente</span><span>{money(p.quote.balance)}</span>
                  </div>
                </div>
              </div>
            </>
          ) : (
            <p className="text-sm mb-6">Por concepto de: pago sin presupuesto.</p>
          )}

          {p.notes && <p className="text-sm mb-6"><b>Notas:</b> {p.notes}</p>}

          <div className="grid grid-cols-2 gap-12 mt-16 text-sm text-center">
            <div className="border-t pt-1">Recibido por{p.receivedBy ? `: ${p.receivedBy}` : ''}</div>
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
