// Fecha de hoy en la hora de la computadora, como 'AAAA-MM-DD'.
// (toISOString usa hora UTC y en la tarde da el dia siguiente)
export function localToday() {
  return toStr(new Date());
}

const pad = (n) => String(n).padStart(2, '0');

// Date -> 'AAAA-MM-DD' en hora de la computadora
export function toStr(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// 'AAAA-MM-DD' -> Date a medianoche local
export function fromStr(s) {
  const [y, m, d] = s.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(s, n) {
  const d = fromStr(s);
  d.setDate(d.getDate() + n);
  return toStr(d);
}

// Lunes de la semana de esa fecha
export function weekStart(s) {
  const d = fromStr(s);
  const diff = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - diff);
  return toStr(d);
}

// Primer y ultimo dia del mes
export function monthBounds(s) {
  const d = fromStr(s);
  return [toStr(new Date(d.getFullYear(), d.getMonth(), 1)), toStr(new Date(d.getFullYear(), d.getMonth() + 1, 0))];
}

export function addMonths(s, n) {
  const d = fromStr(s);
  return toStr(new Date(d.getFullYear(), d.getMonth() + n, 1));
}
