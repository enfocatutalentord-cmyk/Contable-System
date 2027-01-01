import { ESPACIOS } from "./plantillas-word.ts";

// Fase 2, entrega 12: los datos de un documento se piden con nombres normales («Mes del acto», «Socio 1»), nunca con el código del Word.
const CONOCIDOS = new Map(ESPACIOS.map((e) => [e.clave, e.nombre]));
const ACENTOS: Record<string, string> = {
  anio: "año", ano: "año", dia: "día", dias: "días", cedula: "cédula", numero: "número", direccion: "dirección", telefono: "teléfono", camara: "cámara",
  razon: "razón", articulo: "artículo", ultimo: "último", termino: "término", aplicacion: "aplicación", facturacion: "facturación",
  negociacion: "negociación", relacion: "relación", periodo: "período", constitucion: "constitución", credito: "crédito", inscripcion: "inscripción",
};

export function nombreDeCampo(clave: string): string {
  const conocido = CONOCIDOS.get(clave);
  if (conocido) return conocido;
  const texto = clave.split("_").filter(Boolean).map((p) => ACENTOS[p] ?? p).join(" ");
  return texto ? texto[0].toUpperCase() + texto.slice(1) : clave;
}
