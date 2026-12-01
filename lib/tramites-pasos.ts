// Los pasos de un trámite escritos a mano (Prioridad 1.5; rediseño por menú, entrega D). Aquí no se toca la base: lo usa también el
// formulario en el navegador.

export type PasoPlantilla = { texto: string; dia: number | null; espera?: number | null };

// «Pasos» escritos uno por línea: «texto | día laborable desde el inicio | días de espera antes del siguiente» (los dos últimos, opcionales).
export function leerPasos(texto: string): PasoPlantilla[] {
  const numero = (v: string | undefined) => (v && /^\d{1,3}$/.test(v) ? Math.min(Number(v), 365) : null);
  return texto.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).slice(0, 30).map((l) => {
    const [t, d, e] = l.split("|").map((x) => x.trim());
    const espera = numero(e);
    return { texto: (t ?? "").slice(0, 300), dia: numero(d), ...(espera ? { espera } : {}) };
  }).filter((p) => p.texto);
}

export const pasosATexto = (pasos: PasoPlantilla[]) =>
  pasos.map((p) => (p.espera ? `${p.texto} | ${p.dia ?? ""} | ${p.espera}` : p.dia === null ? p.texto : `${p.texto} | ${p.dia}`)).join("\n");
