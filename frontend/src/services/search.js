// Busqueda sin importar mayusculas ni tildes: "jose" encuentra "José".
export const norm = (s) =>
  String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// true si TODAS las palabras buscadas estan en alguno de los campos.
// matches('diego cor', 'Diego', 'Cortez') -> true. Sin texto buscado, todo coincide.
export function matches(query, ...fields) {
  const terms = norm(query).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  const hay = norm(fields.filter((f) => f !== null && f !== undefined).join(' '));
  return terms.every((t) => hay.includes(t));
}
