// Los pasos de un trámite (Prioridad 1.5; rediseño por menú, entrega D; reconstrucción 6a). Aquí no se toca la base: lo usa también el
// formulario en el navegador.

// «documento»: si el paso no se cierra sin su documento (lo normal; solo se guarda cuando NO lo pide). «formato»: el Word con que se prepara.
export type PasoPlantilla = { texto: string; dia: number | null; espera?: number | null; documento?: boolean; formato?: string | null };

export const pideDocumento = (p: PasoPlantilla) => p.documento !== false;
const SIN_DOCUMENTO = /\s*\(sin documento\)/i;

// «Pasos» escritos uno por línea: «texto | día laborable desde el inicio | días de espera antes del siguiente» (los dos últimos, opcionales).
// «(sin documento)» marca un paso que no lleva papel, como una llamada o una visita.
export function leerPasos(texto: string): PasoPlantilla[] {
  const numero = (v: string | undefined) => (v && /^\d{1,3}$/.test(v) ? Math.min(Number(v), 365) : null);
  return texto.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 30).map((l) => {
    const sin = SIN_DOCUMENTO.test(l);
    const [t, d, e] = l.replace(SIN_DOCUMENTO, "").split("|").map((x) => x.trim());
    const espera = numero(e);
    return { texto: (t ?? "").slice(0, 300), dia: numero(d), ...(espera ? { espera } : {}), ...(sin ? { documento: false } : {}) };
  }).filter((p) => p.texto);
}

export const pasosATexto = (pasos: PasoPlantilla[]) =>
  pasos.map((p) => {
    const linea = p.espera ? `${p.texto} | ${p.dia ?? ""} | ${p.espera}` : p.dia === null ? p.texto : `${p.texto} | ${p.dia}`;
    return p.documento === false ? `${linea} (sin documento)` : linea;
  }).join("\n");
