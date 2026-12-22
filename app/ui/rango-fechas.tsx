"use client";

import { ATAJOS, rangoDe, type Atajo } from "@/lib/rangos-fecha";

// «Desde – Hasta» con atajos, para los formularios de filtro: un atajo llena las dos fechas y aplica el filtro.
export function RangoFechas({ desde, hasta, obligatorio }: { desde?: string | null; hasta?: string | null; obligatorio?: boolean }) {
  function poner(atajo: Atajo, boton: HTMLButtonElement) {
    const form = boton.closest("form");
    if (!form) return;
    const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(new Date());
    const rango = rangoDe(atajo, hoy);
    (form.elements.namedItem("desde") as HTMLInputElement).value = rango.desde;
    (form.elements.namedItem("hasta") as HTMLInputElement).value = rango.hasta;
    form.requestSubmit();
  }
  return (
    <>
      <label>Desde<input type="date" name="desde" defaultValue={desde ?? ""} required={obligatorio} /></label>
      <label>Hasta<input type="date" name="hasta" defaultValue={hasta ?? ""} required={obligatorio} /></label>
      <span className="ui-pastillas ui-atajos" role="group" aria-label="Atajos de fechas">
        {ATAJOS.map(([atajo, texto]) => <button key={atajo} type="button" className="ui-pastilla" onClick={(e) => poner(atajo, e.currentTarget)}>{texto}</button>)}
      </span>
    </>
  );
}
