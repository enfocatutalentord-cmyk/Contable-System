"use client";

import { useEffect, useRef, useState } from "react";
import { Icono } from "@/app/ui/icono";
import { SelectorFormato } from "@/app/selector-formato";
import type { PasoPlantilla } from "@/lib/tramites-pasos";

type Fila = { clave: number; texto: string; dia: string; espera: string; documento: boolean; formato: string };

const filasDe = (pasos: PasoPlantilla[]): Fila[] =>
  (pasos.length ? pasos : [{ texto: "", dia: null }]).map((p: PasoPlantilla, i) => ({
    clave: i, texto: p.texto, dia: p.dia === null || p.dia === undefined ? "" : String(p.dia), espera: p.espera ? String(p.espera) : "",
    documento: p.documento !== false, formato: p.formato ?? "",
  }));

// Los pasos de un tipo de trámite, uno por fila: qué se hace, cuándo toca, cuánto se espera, si pide documento y con qué formato.
// Viajan juntos en el campo «pasos».
export function PasosDelTipo({ pasos, formatos, tiposDeFormato }: { pasos: PasoPlantilla[]; formatos: { id: string; nombre: string; tipoId: string | null }[]; tiposDeFormato: { id: string; nombre: string }[] }) {
  const [filas, setFilas] = useState<Fila[]>(() => filasDe(pasos));
  const caja = useRef<HTMLFieldSetElement>(null);
  const iniciales = useRef(pasos);
  iniciales.current = pasos;

  // Al guardar bien, el formulario se reinicia: las filas vuelven a lo guardado (o quedan vacías si es un tipo nuevo).
  useEffect(() => {
    const form = caja.current?.closest("form");
    const reiniciar = () => setFilas(filasDe(iniciales.current));
    form?.addEventListener("reset", reiniciar);
    return () => form?.removeEventListener("reset", reiniciar);
  }, []);

  const cambiar = (i: number, d: Partial<Fila>) => setFilas((f) => f.map((x, n) => (n === i ? { ...x, ...d } : x)));
  const mover = (i: number, a: number) => setFilas((f) => {
    const copia = [...f];
    [copia[i], copia[a]] = [copia[a], copia[i]];
    return copia;
  });
  const agregar = () => setFilas((f) => [...f, { clave: Math.max(0, ...f.map((x) => x.clave)) + 1, texto: "", dia: "", espera: "", documento: true, formato: "" }]);

  return (
    <fieldset ref={caja} style={{ flex: "1 1 100%", border: 0, padding: 0, margin: 0, display: "grid", gap: 8 }}>
      <legend className="sub" style={{ padding: 0 }}>Pasos, en el orden en que se hacen. El día se cuenta en días laborables desde que empieza el trámite.</legend>
      <input type="hidden" name="pasos" value={JSON.stringify(filas.map(({ clave: _, ...p }) => p))} />
      <ol style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 8 }}>
        {filas.map((x, i) => (
          <li key={x.clave} style={{ border: "1px solid var(--borde)", borderRadius: "var(--radio)", padding: "10px 12px" }}>
            <div className="fila">
              <label style={{ flex: "3 1 260px" }}>Paso {i + 1}
                <input value={x.texto} maxLength={300} onChange={(e) => cambiar(i, { texto: e.target.value })} placeholder="Ej.: depositar la solicitud" />
              </label>
              <label style={{ width: 100 }}>Día
                <input type="number" min={0} max={365} value={x.dia} onChange={(e) => cambiar(i, { dia: e.target.value })} />
              </label>
              <label style={{ width: 150 }}>Espera después (días)
                <input type="number" min={1} max={365} value={x.espera} onChange={(e) => cambiar(i, { espera: e.target.value })} />
              </label>
              <label style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 38 }}>
                <input type="checkbox" checked={x.documento} onChange={(e) => cambiar(i, { documento: e.target.checked })} style={{ minHeight: 0 }} /> Pide documento
              </label>
              {formatos.length > 0 && (
                <label style={{ flex: "1 1 220px" }}>Se prepara con el formato
                  <SelectorFormato formatos={formatos} tipos={tiposDeFormato} inicial={x.formato} opcional alCambiar={(id) => cambiar(i, { formato: id })} />
                </label>
              )}
              <div className="fila boton-chico" style={{ gap: 4 }}>
                <button type="button" onClick={() => mover(i, i - 1)} disabled={i === 0} aria-label={`Subir el paso ${i + 1}`}>Subir</button>
                <button type="button" onClick={() => mover(i, i + 1)} disabled={i === filas.length - 1} aria-label={`Bajar el paso ${i + 1}`}>Bajar</button>
                <button type="button" onClick={() => setFilas((f) => f.filter((_, n) => n !== i))} disabled={filas.length === 1} aria-label={`Quitar el paso ${i + 1}`}><Icono nombre="equis" />Quitar</button>
              </div>
            </div>
          </li>
        ))}
      </ol>
      <div><button type="button" onClick={agregar} disabled={filas.length >= 30}><Icono nombre="mas" />Agregar paso</button></div>
    </fieldset>
  );
}
