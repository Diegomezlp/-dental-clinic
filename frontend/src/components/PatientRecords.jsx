import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import api from '../services/api';
import AuthImage, { openProtected } from './AuthImage';
import { prepareImage, blobToBase64, humanSize } from '../services/images';
import { localToday } from '../services/dates';

const EVIDENCE = ['ADMIN', 'DENTIST', 'ASSISTANT'];
const CLINICAL = ['ADMIN', 'DENTIST'];

const input = 'w-full border rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-dental-500';
const dt = (iso) => new Date(iso).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' });
const dayOnly = (iso) => new Date(iso).toLocaleDateString('es', { timeZone: 'UTC' });

const SECTIONS = {
  intraoral: { label: '📷 Intraorales', category: 'INTRAORAL', accept: 'image/*', max: 1600, quality: 0.82,
    help: 'Fotos de la boca del paciente. Se achican solas para que pesen poco.' },
  xray: { label: '🩻 Radiografías', category: 'XRAY', accept: 'image/*', max: 2400, quality: 0.9,
    help: 'Fotos o escaneos de radiografías. Se guardan con más detalle.' },
  document: { label: '📄 Documentos', category: 'DOCUMENT', accept: 'image/*,application/pdf', max: 2000, quality: 0.85,
    help: 'Consentimientos, informes, recetas. Acepta fotos y PDF (máximo 8 MB).' },
  evolution: { label: '📈 Evolución', note: 'EVOLUTION', title: 'Evolución del paciente',
    help: 'Cómo va el paciente visita tras visita.' },
  observation: { label: '🩺 Observaciones', note: 'OBSERVATION', title: 'Observaciones del odontólogo',
    help: 'Lo que el odontólogo ve o decide. Es la parte clínica del expediente.' },
  validation: { label: '✍️ Validación', title: 'Firma o validación del profesional' }
};

const FU_STATUS = {
  PENDING: { text: 'Pendiente', cls: 'bg-blue-100 text-blue-700' },
  ATTENDED: { text: 'Atendido', cls: 'bg-green-100 text-green-700' },
  CANCELLED: { text: 'Quitado', cls: 'bg-gray-100 text-gray-600' }
};

function Badge({ item }) {
  if (!item.validatedAt) {
    return <span className="px-2 py-0.5 rounded-full text-xs bg-yellow-100 text-yellow-700">Sin validar</span>;
  }
  const bad = item.intact === false;
  return (
    <span className={`px-2 py-0.5 rounded-full text-xs ${bad ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700'}`}>
      {bad ? '⚠ Cambió después de validarse' : `✔ Validado por ${item.validatedByName}`}
    </span>
  );
}

// Ventana para pedir la contraseña antes de validar
function ValidateModal({ target, onClose, onDone }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.post(`/records/${target.kind === 'note' ? 'notes' : 'files'}/${target.id}/validate`, { password });
      onDone();
    } catch (err) {
      setError(err.response?.data?.error || err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black/40 flex items-center justify-center p-4 z-50" onClick={onClose}>
      <form onSubmit={submit} className="bg-white rounded-xl shadow-xl p-6 w-full max-w-md" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-lg font-semibold mb-1">✍️ Validar {target.kind === 'note' ? 'nota' : 'archivo'}</h3>
        <p className="text-sm text-gray-600 mb-4">
          Quedará registrado con tu nombre, la fecha y una huella del contenido.
          <b> Después ya no se podrá cambiar ni borrar.</b> Escribe tu contraseña para confirmar que eres tú.
        </p>
        <input type="password" autoFocus required value={password} onChange={(e) => setPassword(e.target.value)}
          placeholder="Tu contraseña" className={input} autoComplete="current-password" />
        {error && <p className="text-red-600 text-sm mt-2">{error}</p>}
        <div className="flex gap-3 mt-5">
          <button type="submit" disabled={busy}
            className="bg-dental-600 text-white px-5 py-2 rounded-lg hover:bg-dental-700 disabled:opacity-50">
            {busy ? 'Validando...' : 'Validar'}
          </button>
          <button type="button" onClick={onClose} className="px-5 py-2 rounded-lg border hover:bg-gray-50">Cancelar</button>
        </div>
        <p className="text-xs text-gray-400 mt-4">
          Es un registro interno de la clínica. No es una firma digital con validez legal.
        </p>
      </form>
    </div>
  );
}

// Ver un archivo en grande
function Viewer({ file, canWrite, canClinical, onClose, onChanged, onValidate }) {
  const [note, setNote] = useState(file.note || '');
  const [saving, setSaving] = useState(false);
  const isPdf = file.mimeType === 'application/pdf';

  const saveNote = async () => {
    setSaving(true);
    try {
      await api.put(`/records/files/${file.id}`, { note });
      onChanged();
    } catch (err) { alert(err.response?.data?.error || err.message); }
    finally { setSaving(false); }
  };

  const remove = async () => {
    if (!window.confirm('¿Quitar este archivo? Dejará de verse en el expediente.')) return;
    try {
      await api.delete(`/records/files/${file.id}`);
      onClose();
      onChanged();
    } catch (err) { alert(err.response?.data?.error || err.message); }
  };

  return (
    <div className="fixed inset-0 bg-black/70 flex items-center justify-center p-3 z-50" onClick={onClose}>
      <div className="bg-white rounded-xl shadow-xl w-full max-w-3xl max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
        <div className="flex justify-between items-center p-4 border-b">
          <div>
            <p className="font-semibold">{file.filename}</p>
            <p className="text-xs text-gray-500">
              {file.takenAt ? `Fecha: ${dayOnly(file.takenAt)} · ` : ''}Subido por {file.uploadedByName || '—'} el {dt(file.createdAt)} · {humanSize(file.size)}
            </p>
          </div>
          <button onClick={onClose} className="text-2xl px-2 text-gray-500">✕</button>
        </div>

        <div className="p-4">
          {isPdf ? (
            <button onClick={() => openProtected(`/records/files/${file.id}`)}
              className="w-full border-2 border-dashed rounded-xl p-10 text-center hover:bg-gray-50">
              <span className="text-5xl block mb-2">📄</span>
              <span className="text-dental-700 font-medium">Abrir el PDF</span>
            </button>
          ) : (
            <AuthImage path={`/records/files/${file.id}`} alt={file.filename} className="w-full rounded-lg bg-gray-100" />
          )}

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <Badge item={file} />
            {file.validatedAt && <span className="text-xs text-gray-400">{dt(file.validatedAt)}</span>}
          </div>
          <p className="text-xs text-gray-400 mt-2 break-all">Huella SHA-256: {file.sha256}</p>

          <label className="block text-sm font-medium text-gray-700 mt-4 mb-1">Nota</label>
          <textarea rows={2} value={note} disabled={Boolean(file.validatedAt) || !canWrite}
            onChange={(e) => setNote(e.target.value)} className={`${input} disabled:bg-gray-50`} />

          <div className="flex flex-wrap gap-3 mt-4">
            {canWrite && !file.validatedAt && (
              <button onClick={saveNote} disabled={saving || note === (file.note || '')}
                className="px-4 py-2 rounded-lg border hover:bg-gray-50 disabled:opacity-50">Guardar nota</button>
            )}
            {canClinical && !file.validatedAt && (
              <>
                <button onClick={() => onValidate({ kind: 'file', id: file.id })}
                  className="bg-dental-600 text-white px-4 py-2 rounded-lg hover:bg-dental-700">✍️ Validar</button>
                <button onClick={remove} className="px-4 py-2 text-red-600 hover:underline">Quitar</button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function PatientRecords({ patientId, role }) {
  const me = JSON.parse(localStorage.getItem('user') || '{}');
  const canEvidence = EVIDENCE.includes(role);
  const canClinical = CLINICAL.includes(role);

  const [followUps, setFollowUps] = useState([]);
  const [data, setData] = useState({ files: [], notes: [] });
  const [storage, setStorage] = useState(null);
  const [tab, setTab] = useState('intraoral');
  const [viewer, setViewer] = useState(null);
  const [validating, setValidating] = useState(null);
  const [upload, setUpload] = useState({ day: localToday(), note: '' });
  const [progress, setProgress] = useState(null);
  const [newNote, setNewNote] = useState('');
  const [editing, setEditing] = useState(null); // { id, text }
  const [busy, setBusy] = useState(false);

  const load = () => {
    api.get(`/followups/patient/${patientId}`).then(r => setFollowUps(r.data)).catch(console.error);
    if (canEvidence) {
      api.get(`/records/${patientId}`).then(r => setData(r.data)).catch(console.error);
    }
    if (role === 'ADMIN') api.get('/records/storage').then(r => setStorage(r.data)).catch(() => {});
  };

  useEffect(() => { load(); }, [patientId]);

  // Si el archivo abierto cambio, se actualiza su vista
  useEffect(() => {
    if (viewer) setViewer(data.files.find(f => f.id === viewer.id) || null);
  }, [data]);

  const section = SECTIONS[tab];
  const files = data.files.filter(f => f.category === section.category);
  const notes = data.notes.filter(n => n.type === section.note);

  const onFiles = async (e) => {
    const list = Array.from(e.target.files || []);
    e.target.value = '';
    if (!list.length) return;
    let done = 0;
    const errors = [];
    for (const file of list) {
      setProgress(`Subiendo ${done + 1} de ${list.length}...`);
      try {
        const isPdf = file.type === 'application/pdf';
        if (isPdf && file.size > 8 * 1024 * 1024) throw new Error('El PDF pesa más de 8 MB');
        let body;
        if (isPdf) {
          body = { data: await blobToBase64(file) };
        } else {
          const p = await prepareImage(file, { maxSide: section.max, quality: section.quality });
          body = { data: p.data, thumb: p.thumb };
        }
        await api.post(`/records/${patientId}/files`, {
          ...body, category: section.category, filename: file.name,
          takenAt: upload.day, note: upload.note
        });
      } catch (err) {
        errors.push(`${file.name}: ${err.response?.data?.error || err.message}`);
      }
      done++;
    }
    setProgress(null);
    setUpload({ ...upload, note: '' });
    if (errors.length) alert('No se pudo subir:\n' + errors.join('\n'));
    load();
  };

  const addNote = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post(`/records/${patientId}/notes`, { type: section.note, text: newNote });
      setNewNote('');
      load();
    } catch (err) { alert(err.response?.data?.error || err.message); }
    finally { setBusy(false); }
  };

  const saveEdit = async () => {
    try {
      await api.put(`/records/notes/${editing.id}`, { text: editing.text });
      setEditing(null);
      load();
    } catch (err) { alert(err.response?.data?.error || err.message); }
  };

  const removeNote = async (n) => {
    if (!window.confirm('¿Borrar esta nota?')) return;
    try { await api.delete(`/records/notes/${n.id}`); load(); }
    catch (err) { alert(err.response?.data?.error || err.message); }
  };

  const mayEditNote = (n) => canClinical && !n.validatedAt && (n.authorId === me.id || role === 'ADMIN');

  const count = (k) => {
    const s = SECTIONS[k];
    if (s.category) return data.files.filter(f => f.category === s.category).length;
    if (s.note) return data.notes.filter(n => n.type === s.note).length;
    return null;
  };

  const tabCls = (k) =>
    `px-3 py-2 rounded-lg whitespace-nowrap text-sm ${tab === k ? 'bg-dental-600 text-white' : 'bg-white text-gray-600 hover:bg-dental-50 border'}`;

  const pendingValidation = [
    ...data.files.map(f => ({ kind: 'file', id: f.id, when: f.createdAt, title: `${SECTIONS[f.category === 'INTRAORAL' ? 'intraoral' : f.category === 'XRAY' ? 'xray' : 'document'].label} · ${f.filename}`, validatedAt: f.validatedAt, by: f.validatedByName })),
    ...data.notes.map(n => ({ kind: 'note', id: n.id, when: n.createdAt, title: `${n.type === 'EVOLUTION' ? '📈 Evolución' : '🩺 Observación'} · ${n.text.slice(0, 60)}${n.text.length > 60 ? '…' : ''}`, validatedAt: n.validatedAt, by: n.validatedByName }))
  ].sort((a, b) => new Date(b.when) - new Date(a.when));

  const NoteCard = ({ n }) => (
    <div className="bg-white rounded-xl shadow p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <p className="text-xs text-gray-500">{n.authorName} · {dt(n.createdAt)}</p>
        <Badge item={n} />
      </div>
      {editing?.id === n.id ? (
        <>
          <textarea rows={4} value={editing.text} onChange={(e) => setEditing({ id: n.id, text: e.target.value })} className={input} />
          <div className="flex gap-3 mt-2">
            <button onClick={saveEdit} className="bg-dental-600 text-white px-4 py-1.5 rounded-lg">Guardar</button>
            <button onClick={() => setEditing(null)} className="text-gray-500 hover:underline">Cancelar</button>
          </div>
        </>
      ) : (
        <p className="whitespace-pre-wrap text-gray-800">{n.text}</p>
      )}
      {n.validatedAt && <p className="text-xs text-gray-400 mt-2">Validado el {dt(n.validatedAt)}</p>}
      {canClinical && !n.validatedAt && editing?.id !== n.id && (
        <div className="flex flex-wrap gap-3 mt-3 text-sm">
          <button onClick={() => setValidating({ kind: 'note', id: n.id })} className="text-dental-700 hover:underline">✍️ Validar</button>
          {mayEditNote(n) && (
            <>
              <button onClick={() => setEditing({ id: n.id, text: n.text })} className="text-gray-600 hover:underline">Editar</button>
              <button onClick={() => removeNote(n)} className="text-red-600 hover:underline">Borrar</button>
            </>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      {/* Seguimientos del paciente: todos los roles */}
      <section className="bg-white rounded-xl shadow p-5">
        <div className="flex flex-wrap justify-between items-center gap-2 mb-3">
          <h3 className="font-semibold text-lg">🔔 Seguimiento</h3>
          <Link to="/followups" className="text-sm text-dental-600 hover:underline">Ver todos los seguimientos →</Link>
        </div>
        {followUps.length === 0 ? (
          <p className="text-gray-400 text-sm">Este paciente no tiene seguimientos. Se crean al marcar un tratamiento como realizado en Presupuestos.</p>
        ) : (
          <ul className="divide-y">
            {followUps.map(f => {
              const s = FU_STATUS[f.status];
              return (
                <li key={f.id} className="py-2 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="font-medium">{f.treatment.name}</span>
                  <span className="text-gray-500">
                    Control: {new Date(new Date(f.dueDate).getTime() + 6 * 3600e3).toLocaleDateString('es', { timeZone: 'UTC' })}
                  </span>
                  <span className={`px-2 py-0.5 rounded-full text-xs ${s.cls}`}>
                    {f.status === 'PENDING' && f.daysLeft < 0 ? `Vencido hace ${-f.daysLeft} d` : s.text}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {!canEvidence ? (
        <div className="bg-yellow-50 border border-yellow-200 text-yellow-800 rounded-xl p-4 text-sm">
          🔒 Las evidencias clínicas (fotos, radiografías, documentos y notas) las ven el administrador, el odontólogo y el asistente.
        </div>
      ) : (
        <section>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h3 className="font-semibold text-lg">🗂️ Evidencias del paciente</h3>
            {storage && (
              <span className="text-xs text-gray-500">
                Espacio usado: {humanSize(storage.usedBytes)} de {humanSize(storage.limitBytes)} ({storage.files} archivos)
              </span>
            )}
          </div>

          <div className="flex gap-2 mb-4 overflow-x-auto pb-1">
            {Object.entries(SECTIONS).map(([k, s]) => (
              <button key={k} className={tabCls(k)} onClick={() => setTab(k)}>
                {s.label}{count(k) !== null ? ` (${count(k)})` : ''}
              </button>
            ))}
          </div>

          <p className="text-sm text-gray-500 mb-4">{section.help || 'Aquí ves qué está validado y qué falta validar.'}</p>

          {/* Fotos, radiografias y documentos */}
          {section.category && (
            <>
              <div className="bg-white rounded-xl shadow p-4 mb-4 grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Fecha</label>
                  <input type="date" value={upload.day} onChange={(e) => setUpload({ ...upload, day: e.target.value })} className={input} />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-1">Nota (opcional)</label>
                  <input value={upload.note} onChange={(e) => setUpload({ ...upload, note: e.target.value })}
                    placeholder="Ej: antes de la limpieza" className={input} />
                </div>
                <label className={`text-center bg-dental-600 text-white px-4 py-2 rounded-lg cursor-pointer hover:bg-dental-700 ${progress ? 'opacity-50 pointer-events-none' : ''}`}>
                  {progress || '+ Agregar archivos'}
                  <input type="file" multiple accept={section.accept} onChange={onFiles} className="hidden" />
                </label>
              </div>

              {files.length === 0 ? (
                <div className="bg-white rounded-xl shadow p-8 text-center text-gray-400">Aún no hay archivos aquí.</div>
              ) : (
                <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                  {files.map(f => (
                    <button key={f.id} onClick={() => setViewer(f)}
                      className="bg-white rounded-xl shadow overflow-hidden text-left hover:ring-2 hover:ring-dental-500">
                      {f.mimeType === 'application/pdf' ? (
                        <div className="h-32 flex items-center justify-center bg-gray-50 text-5xl">📄</div>
                      ) : (
                        <AuthImage path={`/records/files/${f.id}?thumb=1`} alt={f.filename} className="h-32 w-full object-cover"
                          fallback={<div className="h-32 flex items-center justify-center bg-gray-50">🖼️</div>} />
                      )}
                      <div className="p-2">
                        <p className="text-xs font-medium truncate">{f.takenAt ? dayOnly(f.takenAt) : dt(f.createdAt)}</p>
                        {f.note && <p className="text-xs text-gray-500 truncate">{f.note}</p>}
                        <p className="text-xs mt-1">{f.validatedAt ? '✔ Validado' : <span className="text-yellow-700">Sin validar</span>}</p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}

          {/* Evolucion y observaciones */}
          {section.note && (
            <div className="space-y-3">
              {canClinical ? (
                <form onSubmit={addNote} className="bg-white rounded-xl shadow p-4">
                  <label className="block text-sm font-medium text-gray-700 mb-1">Nueva nota: {section.title}</label>
                  <textarea required rows={3} value={newNote} onChange={(e) => setNewNote(e.target.value)} className={input} />
                  <button type="submit" disabled={busy}
                    className="mt-3 bg-dental-600 text-white px-5 py-2 rounded-lg hover:bg-dental-700 disabled:opacity-50">
                    {busy ? 'Guardando...' : 'Guardar nota'}
                  </button>
                </form>
              ) : (
                <p className="text-sm text-gray-500 bg-gray-50 rounded-lg p-3">Solo el odontólogo y el administrador escriben notas. Tú puedes leerlas.</p>
              )}
              {notes.length === 0
                ? <div className="bg-white rounded-xl shadow p-8 text-center text-gray-400">Aún no hay notas.</div>
                : notes.map(n => <NoteCard key={n.id} n={n} />)}
            </div>
          )}

          {/* Validacion */}
          {tab === 'validation' && (
            <div className="bg-white rounded-xl shadow p-4">
              {pendingValidation.length === 0 ? (
                <p className="text-gray-400 text-center py-4">Aún no hay nada que validar.</p>
              ) : (
                <ul className="divide-y">
                  {pendingValidation.map(it => (
                    <li key={`${it.kind}-${it.id}`} className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
                      <div>
                        <p className="font-medium">{it.title}</p>
                        <p className="text-xs text-gray-500">{dt(it.when)}</p>
                      </div>
                      {it.validatedAt ? (
                        <span className="text-green-700 text-xs">✔ {it.by} · {dt(it.validatedAt)}</span>
                      ) : canClinical ? (
                        <button onClick={() => setValidating({ kind: it.kind, id: it.id })}
                          className="bg-dental-600 text-white px-3 py-1.5 rounded-lg hover:bg-dental-700">✍️ Validar</button>
                      ) : (
                        <span className="text-yellow-700 text-xs">Falta validar</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {!canClinical && <p className="text-xs text-gray-400 mt-3">Solo el odontólogo y el administrador validan.</p>}
            </div>
          )}
        </section>
      )}

      {viewer && (
        <Viewer file={viewer} canWrite={canEvidence} canClinical={canClinical}
          onClose={() => setViewer(null)} onChanged={load} onValidate={setValidating} />
      )}
      {validating && (
        <ValidateModal target={validating} onClose={() => setValidating(null)}
          onDone={() => { setValidating(null); load(); }} />
      )}
    </div>
  );
}
