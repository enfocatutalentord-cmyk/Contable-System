import { puedeVer } from "./pestanas.ts";

// Ajustes del 11-dic, entrega 7a: los documentos del cliente (cédulas, estatutos y demás) solo los abre quien tiene la pantalla donde viven.
const PANTALLAS: Record<string, string[]> = {
  expediente: ["/expediente"], tramite: ["/expediente"], auditoria: ["/expediente"],
  formulario: ["/solicitudes", "/expediente"], solicitud: ["/solicitudes", "/expediente"], solicitud_adjunto: ["/solicitudes", "/expediente"],
};
export const puedeAbrirDocumento = (entidad: string, visibles: string[] | null) =>
  !PANTALLAS[entidad] || PANTALLAS[entidad].some((r) => puedeVer(visibles, r));
