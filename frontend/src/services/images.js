// Prepara fotos antes de subirlas: las achica y las guarda como JPG.
// Asi pesan menos, suben mas rapido y se borran los datos ocultos de la foto (lugar, telefono).

async function loadBitmap(file) {
  if (window.createImageBitmap) {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch { /* se intenta de otra forma */ }
  }
  const url = URL.createObjectURL(file);
  try {
    return await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('No se pudo leer la foto'));
      img.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Devuelve un Blob JPG cuyo lado mas largo no pasa de maxSide
export async function resizeToJpeg(file, maxSide, quality = 0.82) {
  const bmp = await loadBitmap(file);
  const w = bmp.width || bmp.naturalWidth;
  const h = bmp.height || bmp.naturalHeight;
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#ffffff'; // fondo blanco para fotos con transparencia
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  if (bmp.close) bmp.close();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  if (!blob) throw new Error('No se pudo preparar la foto');
  return blob;
}

// Blob -> texto base64 (sin el encabezado "data:...")
export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = () => reject(new Error('No se pudo leer el archivo'));
    reader.readAsDataURL(blob);
  });
}

// Prepara una foto: version principal + miniatura
export async function prepareImage(file, { maxSide = 1600, quality = 0.82, thumbSide = 360 } = {}) {
  const main = await resizeToJpeg(file, maxSide, quality);
  const thumb = await resizeToJpeg(file, thumbSide, 0.7);
  return { data: await blobToBase64(main), thumb: await blobToBase64(thumb), size: main.size };
}

export const humanSize = (bytes) =>
  bytes >= 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
