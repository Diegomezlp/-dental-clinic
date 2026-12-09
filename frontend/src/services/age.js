// Edad y grupo (niño, adolescente, adulto) a partir de la fecha de nacimiento.
// Acepta 'AAAA-MM-DD' o una fecha completa. Usa solo el dia, sin horas, para no correrse de dia.

export const GROUPS = {
  CHILD: { label: 'Niño', icon: '🧒', cls: 'bg-yellow-100 text-yellow-800' },
  TEEN: { label: 'Adolescente', icon: '🧑', cls: 'bg-purple-100 text-purple-800' },
  ADULT: { label: 'Adulto', icon: '👤', cls: 'bg-blue-100 text-blue-800' }
};

// Años cumplidos hoy. null si no hay fecha o no es valida.
export function ageOf(birth) {
  if (!birth) return null;
  const m = String(birth).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const now = new Date();
  let years = now.getFullYear() - y;
  if (now.getMonth() + 1 < mo || (now.getMonth() + 1 === mo && now.getDate() < d)) years--;
  return years < 0 || years > 130 ? null : years;
}

// 0 a 11 años: niño. 12 a 17: adolescente. 18 o mas: adulto.
export function groupOf(years) {
  if (years === null || years === undefined) return null;
  if (years < 12) return 'CHILD';
  if (years < 18) return 'TEEN';
  return 'ADULT';
}

// Para mostrar: { years, text: '8 años', key, ...grupo } o null
export function ageInfo(birth) {
  const years = ageOf(birth);
  if (years === null) return null;
  const key = groupOf(years);
  return { years, key, text: years === 1 ? '1 año' : years === 0 ? 'Menos de 1 año' : `${years} años`, ...GROUPS[key] };
}
