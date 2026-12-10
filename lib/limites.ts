// Topes de los archivos (sirve en el navegador y en el servidor). Vercel no deja pasar más de 4.5 MB en un envío, así que lo grande
// viaja por partes (app/enviar.ts → /api/subidas) y el servidor lo vuelve a armar (lib/subidas.ts).
export const MB = 1024 * 1024;
export const MAXIMO_ARCHIVO = 25 * MB;
export const MAXIMO_ENVIO = 60 * MB;
export const PARTE = 3 * MB;
export const TIPO_SUBIDA = "application/x-subida"; // la marca que reemplaza en el formulario a un archivo ya subido por partes
