import { RangoFechas } from "@/app/ui/rango-fechas";
import { hoyISO } from "@/lib/montos";
import { fechaValida, primerDiaMes, ultimoDiaMes } from "@/lib/reportes";

export function leerPeriodo(sp: { desde?: string; hasta?: string }) {
  const hoy = hoyISO();
  const desde = fechaValida(sp.desde) ? sp.desde : primerDiaMes(hoy);
  const hasta = fechaValida(sp.hasta) ? sp.hasta : ultimoDiaMes(hoy);
  return desde <= hasta ? { desde, hasta } : { desde: hasta, hasta: desde };
}

export function CamposPeriodo({ desde, hasta }: { desde: string; hasta: string }) {
  return <RangoFechas desde={desde} hasta={hasta} obligatorio />;
}
