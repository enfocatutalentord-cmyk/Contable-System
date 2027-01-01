import Link from "next/link";
import { Pagina } from "@/app/ui/componentes";
import { conEmpresa } from "@/lib/db";
import { hoyISO, verFecha } from "@/lib/montos";
import { calendarioDeTalleres, type FechaDeTaller } from "@/lib/talleres";
import { ESTADOS, estadoVisible } from "@/lib/talleres-calculo";
import { empireDe, SinEmpire } from "../comun";

export const metadata = { title: "Calendario de talleres · Empire Tax & Legal" };

const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const DIAS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

export default async function Calendario({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ mes?: string; ver?: string }> }) {
  const { fid } = await params;
  const sp = await searchParams;
  const empresaId = await empireDe(fid);
  const base = `/firma/${fid}/talleres`;
  const migas = [{ texto: "Laboratorio de Imperios" }, { texto: "Calendario" }];
  if (!empresaId) return <SinEmpire migas={migas} titulo="Calendario de talleres" />;
  const hoy = hoyISO();
  const mes = /^20\d{2}-(0[1-9]|1[0-2])$/.test(sp.mes ?? "") ? sp.mes! : hoy.slice(0, 7);
  const anual = sp.ver === "anio";
  const anio = Number(mes.slice(0, 4)), n = Number(mes.slice(5, 7));
  const ultimo = new Date(Date.UTC(anio, n, 0)).getUTCDate();
  const fechas = await conEmpresa(empresaId, (tx) => calendarioDeTalleres(tx, anual ? `${anio}-01-01` : `${mes}-01`, anual ? `${anio}-12-31` : `${mes}-${ultimo}`));
  const mover = (d: number) => new Date(Date.UTC(anio, n - 1 + d, 1)).toISOString().slice(0, 7);
  const enlace = (m: string, ver = anual ? "anio" : "mes") => `${base}/calendario?mes=${m}&ver=${ver}`;
  const chip = (f: FechaDeTaller) => {
    const estado = estadoVisible(f.estado, f.fechas, hoy);
    return (
      <Link key={`${f.edicion_id}-${f.fecha}`} href={`${base}/edicion/${f.edicion_id}`} className={`cal-chip cal-taller-${estado}`} title={`${f.taller} · ${ESTADOS[estado]}${f.horario ? ` · ${f.horario}` : ""}`}>
        {f.taller}<small>{f.total > 1 ? `Sesión ${f.numero} de ${f.total} · ` : ""}{ESTADOS[estado]} · cupo {f.cupo}</small>
      </Link>
    );
  };
  const inicio = (new Date(Date.UTC(anio, n - 1, 1)).getUTCDay() + 6) % 7;
  const celdas: (string | null)[] = [...Array(inicio).fill(null), ...Array.from({ length: ultimo }, (_, i) => `${mes}-${String(i + 1).padStart(2, "0")}`)];
  while (celdas.length % 7) celdas.push(null);

  return (
    <Pagina migas={migas} titulo={anual ? `Calendario de talleres · ${anio}` : `Calendario de talleres · ${MESES[n - 1]} ${anio}`}
      descripcion="Toca una fecha para ver su edición. Toca el número de un día para programar en él."
      acciones={<Link className="ui-boton primario" href={`${base}/programar`}>Programar fecha</Link>}>
      <div className="ui-filtros" role="navigation" aria-label="Fechas">
        <Link className="ui-boton chico" href={enlace(anual ? `${anio - 1}-${mes.slice(5)}` : mover(-1))}>Anterior</Link>
        <Link className="ui-boton chico" href={enlace(anual ? `${anio + 1}-${mes.slice(5)}` : mover(1))}>Siguiente</Link>
        <span className="ui-pastillas">
          <Link className="ui-pastilla" aria-current={!anual ? "true" : undefined} href={enlace(mes, "mes")}>Mes</Link>
          <Link className="ui-pastilla" aria-current={anual ? "true" : undefined} href={enlace(mes, "anio")}>Año</Link>
        </span>
      </div>
      {anual ? (
        <div className="tarjetas-banco">
          {MESES.map((nombre, i) => {
            const m = `${anio}-${String(i + 1).padStart(2, "0")}`;
            const del = fechas.filter((f) => f.fecha.startsWith(m));
            return (
              <section key={m} className="ui-panel">
                <div className="cuerpo">
                  <h2><Link href={enlace(m, "mes")}>{nombre}</Link></h2>
                  {del.length === 0 ? <p className="sub">Sin talleres</p> : del.map((f) => <div key={`${f.edicion_id}-${f.fecha}`}><span className="sub">{verFecha(f.fecha)}</span>{chip(f)}</div>)}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <>
        {fechas.length === 0 && <p className="sub">No hay talleres en este mes.</p>}
        <div className="cal-rejilla">
          {DIAS.map((d) => <div key={d} className="cal-semana">{d}</div>)}
          {celdas.map((dia, i) => {
            if (!dia) return <div key={i} className="cal-dia fuera vacio" />;
            const del = fechas.filter((f) => f.fecha === dia);
            return (
              <div key={dia} className={`cal-dia${dia === hoy ? " hoy" : ""}${del.length ? "" : " vacio"}`}>
                <Link className="cal-numero" href={`${base}/programar?fecha=${dia}`} data-nombre={DIAS[i % 7]} aria-label={`Programar el ${verFecha(dia)}`}>{Number(dia.slice(8))}</Link>
                {del.map(chip)}
              </div>
            );
          })}
        </div>
        </>
      )}
    </Pagina>
  );
}
