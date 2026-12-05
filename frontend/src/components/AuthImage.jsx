import React, { useEffect, useState } from 'react';
import api from '../services/api';

// Una <img> normal no puede mandar la contraseña de sesion. Esta pide la imagen con ella
// y la muestra. Por eso las fotos de pacientes no tienen un link publico.
export default function AuthImage({ path, alt = '', className = '', fallback = null, onClick, onResult }) {
  const [src, setSrc] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let url = null;
    let dead = false;
    setSrc(null);
    setFailed(false);
    api.get(path, { responseType: 'blob' })
      .then((r) => {
        if (dead) return;
        url = URL.createObjectURL(r.data);
        setSrc(url);
        if (onResult) onResult(true);
      })
      .catch(() => {
        if (dead) return;
        setFailed(true);
        if (onResult) onResult(false);
      });
    return () => {
      dead = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [path]);

  if (failed) return fallback;
  if (!src) return <div className={`${className} bg-gray-100 animate-pulse`} />;
  return <img src={src} alt={alt} className={className} onClick={onClick} />;
}

// Abre un archivo (por ejemplo un PDF) en otra pestana, con la sesion
export async function openProtected(path) {
  const win = window.open('', '_blank'); // se abre ya, para que el celular no lo bloquee
  try {
    const r = await api.get(path, { responseType: 'blob' });
    const url = URL.createObjectURL(r.data);
    if (win) win.location.href = url;
    else window.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 5 * 60 * 1000);
  } catch (err) {
    if (win) win.close();
    alert('No se pudo abrir el archivo');
  }
}
