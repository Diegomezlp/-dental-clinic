import React, { useEffect, useState } from 'react';
import { Outlet, NavLink, useLocation, useNavigate } from 'react-router-dom';

import { MODULES, ROLE_NAMES } from '../services/modules';

const MENU = MODULES.map(m => ({ to: m.to, end: m.end, roles: m.roles, label: m.name }));

export default function Layout() {
  const navigate = useNavigate();
  const location = useLocation();
  const user = JSON.parse(localStorage.getItem('user') || '{}');
  const [open, setOpen] = useState(false); // menu abierto en el celular

  // Al cambiar de pagina, el menu del celular se cierra
  useEffect(() => { setOpen(false); }, [location.pathname]);

  const logout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    navigate('/login');
  };

  const navClass = ({ isActive }) =>
    `block px-4 py-3 md:py-2 rounded-md transition-colors ${
      isActive ? 'bg-dental-50 text-dental-700 font-medium' : 'text-gray-500 hover:bg-gray-50 hover:text-gray-800'
    }`;

  return (
    <div className="flex flex-col md:flex-row h-screen bg-gray-100">
      {/* Barra de arriba: solo en el celular */}
      <header className="md:hidden flex items-center justify-between bg-white shadow px-4 py-3 shrink-0">
        <button onClick={() => setOpen(true)} aria-label="Abrir menú"
          className="text-2xl px-2 py-1 rounded-lg hover:bg-gray-100">☰</button>
        <img src="/logo-risus.png" alt="RISUS Clínica Dental Familiar" className="h-10" />
        <span className="w-10" />
      </header>

      {/* Fondo oscuro detras del menu del celular */}
      {open && <div className="md:hidden fixed inset-0 bg-black/40 z-30" onClick={() => setOpen(false)} />}

      {/* Barra lateral: fija en la computadora, cajon en el celular */}
      <aside className={`bg-white shadow-md flex flex-col w-64 shrink-0
        fixed inset-y-0 left-0 z-40 transform transition-transform duration-200
        ${open ? 'translate-x-0' : '-translate-x-full'}
        md:static md:translate-x-0 md:z-auto`}>
        <div className="p-6 border-b flex items-start justify-between">
          <div>
            <img src="/logo-risus.png" alt="RISUS Clínica Dental Familiar" className="w-36 mb-4" />
            <p className="text-sm text-gray-700 mt-1">{user.name}</p>
            <p className="text-xs text-gray-400">{ROLE_NAMES[user.role] || user.role}</p>
          </div>
          <button onClick={() => setOpen(false)} aria-label="Cerrar menú"
            className="md:hidden text-xl px-2 text-gray-500">✕</button>
        </div>
        <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
          {MENU.filter(m => m.roles.includes(user.role)).map(m => (
            <NavLink key={m.to} to={m.to} end={m.end} className={navClass}>{m.label}</NavLink>
          ))}
        </nav>
        <div className="p-4 border-t">
          <button
            onClick={logout}
            className="w-full text-left px-4 py-3 md:py-2 text-red-500 hover:bg-red-50 rounded-lg"
          >
            Cerrar sesión
          </button>
        </div>
      </aside>

      {/* Contenido principal */}
      <main className="flex-1 min-w-0 overflow-auto p-4 md:p-8">
        <Outlet />
      </main>
    </div>
  );
}
