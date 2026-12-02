import { getUrl, uploadData } from 'aws-amplify/storage';

/**
 * Sube una foto de cierre de la captura (formato de inventario firmado o vehículo)
 * a `capturas/{detectionId}/...` y devuelve la ruta en Storage.
 */
export async function uploadClosingPhoto(detectionId: string, uri: string, index: number): Promise<string> {
  const blob = await (await fetch(uri)).blob();
  const name = index === 0 ? 'formato' : `vehiculo-${index}`;
  const path = `capturas/${detectionId}/${Date.now()}-${name}.jpg`;
  await uploadData({ path, data: blob, options: { contentType: 'image/jpeg' } }).result;
  return path;
}

/** URL temporal para abrir un archivo (ej. el PDF del oficio) */
export async function fileUrl(path: string): Promise<string> {
  const { url } = await getUrl({ path, options: { expiresIn: 3600 } });
  return url.toString();
}
