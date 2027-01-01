import Link from "next/link";
import { notFound } from "next/navigation";
import { Chip, Pagina, Vacio } from "@/app/ui/componentes";
import { conEmpresa } from "@/lib/db";
import { hoyISO, verFecha, verMonto } from "@/lib/montos";
import { edicionesDe, MODALIDADES, talleresDe } from "@/lib/talleres";
import { ESTADOS, estadoVisible, TONO_ESTADO } from "@/lib/talleres-calculo";
import { empireDe, SinEmpire } from "../comun";

export const metadata = { title: "Taller · Empire Tax & Legal" };

export default async function Taller({ params }: { params: Promise<{ fid: string; tid: string }> }) {
  const { fid, tid } = await params;
  const empresaId = await empireDe(fid, tid);
  const base = `/firma/${fid}/talleres`;
  if (!empresaId) return <SinEmpire migas={[{ texto: "Laboratorio de Imperios" }]} titulo="Taller" />;
  const { t, ediciones } = await conEmpresa(empresaId, async (tx) => ({ t: (await talleresDe(tx, tid))[0], ediciones: await edicionesDe(tx, { tallerId: tid }) }));
  if (!t) notFound();
  const hoy = hoyISO();
  return (
    <Pagina migas={[{ texto: "Laboratorio de Imperios" }, { texto: "Talleres", href: base }, { texto: t.nombre }]} titulo={t.nombre} aLaVista
      descripcion={[`${t.sesiones} ${t.sesiones === 1 ? "sesión" : "sesiones"}`, t.duracion, t.horario, t.modalidades.map((m) => MODALIDADES[m as keyof typeof MODALIDADES]).join(", "), `cupo ${t.cupo}`, `precio base RD$ ${verMonto(t.precio_base)}`].filter(Boolean).join(" · ")}
      acciones={<><Link className="ui-boton" href={`${base}/configuracion/${t.id}`}>Cambiar el taller</Link>{t.activo && <Link className="ui-boton primario" href={`${base}/programar?taller=${t.id}`}>Programar fecha</Link>}</>}>
      {t.descripcion && <p>{t.descripcion}</p>}
      {ediciones.length === 0 ? (
        <div className="ui-panel"><Vacio titulo="Todavía no se ha programado" texto="Programa la primera fecha para preparar sus costos y su precio." /></div>
      ) : (
        <div className="tarjetas-banco">
          {ediciones.map((e) => {
            const estado = estadoVisible(e.estado, e.fechas, hoy);
            return (
              <Link key={e.id} href={`${base}/edicion/${e.id}`} className="ui-panel tarjeta-taller">
                <div className="cuerpo">
                  <h2>{e.nombre}</h2>
                  <p><Chip tono={TONO_ESTADO[estado]}>{ESTADOS[estado]}</Chip></p>
                  <p className="sub">{e.fechas.map(verFecha).join(", ")}</p>
                  <p className="sub">Cupo {e.cupo} · RD$ {verMonto(e.precio)} {e.cobro === "grupo" ? "por grupo" : "por persona"}</p>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </Pagina>
  );
}
