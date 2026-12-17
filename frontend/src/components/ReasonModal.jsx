import React, { useState } from 'react';

// Ventana para confirmar un cambio que exige escribir el motivo. El motivo queda guardado en el historial.
// children = campos extra que van arriba del motivo. onConfirm(motivo) puede lanzar un error: se muestra aqui.
export default function ReasonModal({ title, description, confirmLabel = 'Confirmar', danger = false, canConfirm = true, onConfirm, onClose, children }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const valid = reason.trim().length >= 5 && canConfirm;

  const submit = async (e) => {
    e.preventDefault();
    if (!valid) return;
    setBusy(true);
    setError('');
    try {
      await onConfirm(reason.trim());
    } catch (err) {
      setError(err.response?.data?.error || err.message);
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50" onClick={onClose}>
      <form onSubmit={submit} className="bg-white rounded-xl shadow-xl p-6 w-full max-w-md" onClick={(e) => e.stopPropagation()}>
        <h3 className={`text-lg font-semibold mb-1 ${danger ? 'text-red-700' : ''}`}>{title}</h3>
        {description && <div className="text-sm text-gray-600 mb-4">{description}</div>}

        {children}

        <label className="block text-sm font-medium text-gray-700 mt-4 mb-1">
          Motivo <span className="text-gray-400 font-normal">(obligatorio, queda en el historial)</span>
        </label>
        <textarea rows={3} autoFocus value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300}
          placeholder="Ej: Me equivoqué al escribir la cantidad"
          className="w-full border rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-dental-500" />
        <p className="text-xs text-gray-400 mt-1">
          {reason.trim().length < 5 ? `Escribe al menos 5 letras (${reason.trim().length}/5)` : `${reason.trim().length}/300`}
        </p>

        {error && <p className="text-red-600 text-sm mt-3">{error}</p>}

        <div className="flex gap-3 mt-5">
          <button type="submit" disabled={!valid || busy}
            className={`text-white px-5 py-2 rounded-lg disabled:opacity-40 ${danger ? 'bg-red-600 hover:bg-red-700' : 'bg-dental-600 hover:bg-dental-700'}`}>
            {busy ? 'Guardando...' : confirmLabel}
          </button>
          <button type="button" onClick={onClose} className="px-5 py-2 rounded-lg border hover:bg-gray-50">Cancelar</button>
        </div>
      </form>
    </div>
  );
}
