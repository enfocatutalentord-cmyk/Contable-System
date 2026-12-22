import Link from "next/link";
import { verHora } from "@/lib/agenda";
import { estadoDe, fechaEnCalendario } from "@/lib/agenda-estado";
import type { Entrada } from "@/lib/mi-agenda";

// El calendario de la agenda: un mes o una semana. Tocar un día (o «y N más») abre su vista del día.
const SEMANA = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const DIA_LARGO = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const COLOR = { atrasado: "cal-atrasado", pendiente: "cal-declaracion", espera: "cal-espera", realizado: "cal-cita-realizada" } as const;

export const sumarDias = (f: string, n: number) => { const d = new Date(`${f}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const lunesDe = (f: string) => sumarDias(f, -((new Date(`${f}T00:00:00Z`).getUTCDay() + 6) % 7));

export function celdasDelMes(mes: string): (string | null)[] {
  const primero = new Date(`${mes}-01T00:00:00Z`);
  const total = new Date(Date.UTC(primero.getUTCFullYear(), primero.getUTCMonth() + 1, 0)).getUTCDate();
  const celdas = [...Array<null>((primero.getUTCDay() + 6) % 7).fill(null), ...Array.from({ length: total }, (_, i) => `${mes}-${String(i + 1).padStart(2, "0")}`)];
  while (celdas.length % 7) celdas.push(null);
  return celdas;
}

export function Calendario({ celdas, entradas, reprogramados = [], hoy, enlaceDia, maximo, conPersona }: {
  celdas: (string | null)[]; entradas: Entrada[]; reprogramados?: { id: string; de: string; a: string; titulo: string }[]; hoy: string;
  enlaceDia: (dia: string) => string; maximo: number; conPersona?: boolean;
}) {
  return (
    <div className="cal-rejilla">
      {SEMANA.map((d) => <div key={d} className="cal-semana">{d}</div>)}
      {celdas.map((f, n) => {
        if (!f) return <div key={n} className="cal-dia fuera vacio" />;
        const del = entradas.filter((x) => fechaEnCalendario(x, hoy) === f).sort((a, b) => (a.hora ?? "99").localeCompare(b.hora ?? "99"));
        const movidos = reprogramados.filter((r) => r.de === f);
        return (
          <div key={f} className={`cal-dia${f === hoy ? " hoy" : ""}${del.length || movidos.length ? "" : " vacio"}`}>
            <Link href={enlaceDia(f)} className="cal-numero" data-nombre={DIA_LARGO[new Date(`${f}T00:00:00Z`).getUTCDay()]}>{Number(f.slice(8))}</Link>
            {del.slice(0, maximo).map((x) => {
              const estado = estadoDe(x, hoy);
              const titulo = `${x.hora ? `${verHora(x.hora)} · ` : ""}${x.titulo}`;
              const abajo = [x.cliente, conPersona && x.persona].filter(Boolean).join(" · ");
              return (
                <Link key={x.id} href={enlaceDia(f)} title={`${titulo}${abajo ? ` · ${abajo}` : ""}`}
                  className={`cal-chip ${x.clase === "cita" && estado === "pendiente" ? "cal-renovacion" : COLOR[estado]}`}>{titulo}<small>{abajo}</small></Link>
              );
            })}
            {del.length > maximo && <Link href={enlaceDia(f)} className="cal-chip">y {del.length - maximo} más</Link>}
            {movidos.map((r) => <Link key={r.id} href={enlaceDia(f)} className="cal-chip cal-movido" title={`${r.titulo}: reprogramado para el ${r.a}`}>Reprogramado<small>{r.titulo}</small></Link>)}
          </div>
        );
      })}
    </div>
  );
}
