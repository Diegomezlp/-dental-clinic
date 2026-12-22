import React, { useEffect, useState } from 'react';
import api from '../services/api';
import SearchBox from '../components/SearchBox';
import { matches } from '../services/search';

const input = 'w-full border rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-dental-500';
const empty = { name: '', specialty: '', phone: '' };

// Doctores que atienden pero NO entran al sistema (sin usuario ni contraseña).
// Esta pantalla solo la ven el administrador y el odontólogo.
export default function Doctors() {
  const [doctors, setDoctors] = useState([]);
  const [form, setForm] = useState(empty);
  const [editing, setEditing] = useState(null); // id del doctor que se edita
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [term, setTerm] = useState('');
  const [error, setError] = useState('');

  const load = () => api.get('/doctors').then(r => setDoctors(r.data)).catch(console.error);
  useEffect(() => { load(); }, []);

  const openNew = () => { setForm(empty); setEditing(null); setError(''); setShowForm(true); };
  const openEdit = (d) => {
    setForm({ name: d.name, specialty: d.specialty || '', phone: d.phone || '' });
    setEditing(d.id); setError(''); setShowForm(true);
  };

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      if (editing) await api.put(`/doctors/${editing}`, form);
      else await api.post('/doctors', form);
      setShowForm(false);
      await load();
    } catch (err) {
      setError(err.response?.data?.error || err.message);
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (d) => {
    try { await api.put(`/doctors/${d.id}`, { active: !d.active }); await load(); }
    catch (err) { alert('Error: ' + (err.response?.data?.error || err.message)); }
  };

  const shown = doctors.filter(d => matches(term, d.name, d.specialty, d.phone));

  return (
    <div>
      <div className="flex justify-between items-center mb-2">
        <h2 className="text-2xl font-bold">Doctores</h2>
        <button onClick={openNew} className="bg-dental-600 text-white px-4 py-2 rounded-lg hover:bg-dental-700">
          + Nuevo doctor
        </button>
      </div>
      <p className="text-gray-500 mb-6">
        Doctores que atienden pero <b>no entran al sistema</b>. Aparecen en la lista de la agenda al crear una cita.
        Si ya no atiende, desactívalo: sus citas viejas se conservan.
      </p>

      {showForm && (
        <form onSubmit={save} className="bg-white rounded-xl shadow p-6 mb-6 grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Nombre *</label>
            <input required minLength={3} maxLength={120} value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })} className={input} />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Especialidad</label>
            <input maxLength={120} value={form.specialty}
              onChange={(e) => setForm({ ...form, specialty: e.target.value })} className={input} placeholder="Ej: Ortodoncia" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Teléfono</label>
            <input maxLength={120} value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })} className={input} />
          </div>
          {error && <p className="text-red-600 text-sm md:col-span-3">{error}</p>}
          <div className="md:col-span-3 flex gap-3">
            <button disabled={saving} className="bg-dental-600 text-white px-5 py-2 rounded-lg hover:bg-dental-700 disabled:opacity-50">
              {saving ? 'Guardando...' : editing ? 'Guardar cambios' : 'Agregar doctor'}
            </button>
            <button type="button" onClick={() => setShowForm(false)} className="px-5 py-2 rounded-lg border hover:bg-gray-50">Cancelar</button>
          </div>
        </form>
      )}

      <SearchBox value={term} onChange={setTerm} placeholder="Buscar doctor..." />

      <div className="bg-white rounded-xl shadow p-4 overflow-x-auto mt-4">
        <table className="w-full text-left">
          <thead>
            <tr className="text-sm text-gray-500 border-b">
              <th className="pb-2">Nombre</th><th className="pb-2">Especialidad</th>
              <th className="pb-2">Teléfono</th><th className="pb-2">Estado</th><th className="pb-2"></th>
            </tr>
          </thead>
          <tbody>
            {shown.map(d => (
              <tr key={d.id} className="border-b last:border-0">
                <td className="py-2 font-medium">Dr. {d.name}</td>
                <td className="py-2">{d.specialty || '-'}</td>
                <td className="py-2">{d.phone || '-'}</td>
                <td className="py-2">
                  <span className={`px-2 py-1 rounded-full text-xs font-medium ${d.active ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-500'}`}>
                    {d.active ? 'Activo' : 'Inactivo'}
                  </span>
                </td>
                <td className="py-2 text-right space-x-3">
                  <button onClick={() => openEdit(d)} className="text-dental-600 hover:underline">Editar</button>
                  <button onClick={() => toggle(d)} className="text-gray-500 hover:underline">{d.active ? 'Desactivar' : 'Activar'}</button>
                </td>
              </tr>
            ))}
            {shown.length === 0 && (
              <tr><td colSpan="5" className="py-6 text-center text-gray-400">No hay doctores</td></tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
