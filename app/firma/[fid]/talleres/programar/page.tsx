import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Pagina, Vacio } from "@/app/ui/componentes";
import { conEmpresa } from "@/lib/db";
import { reglasDe, talleresDe } from "@/lib/talleres";
import { fechaValida } from "@/lib/reportes";
import { crearEdicionAccion } from "../../../talleres-acciones";
import { CamposEdicion } from "../campos-edicion";
import { empireDe, SinEmpire } from "../comun";

export const metadata = { title: "Programar fecha · Empire Tax & Legal" };

export default async function Programar({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ taller?: string; fecha?: string }> }) {
  const { fid } = await params;
  const sp = await searchParams;
  const empresaId = await empireDe(fid);
  const base = `/firma/${fid}/talleres`;
  const migas = [{ texto: "Laboratorio de Imperios" }, { texto: "Talleres", href: base }, { texto: "Programar fecha" }];
  if (!empresaId) return <SinEmpire migas={migas} titulo="Programar fecha" />;
  const { talleres, reglas } = await conEmpresa(empresaId, async (tx) => ({ talleres: (await talleresDe(tx)).filter((t) => t.activo), reglas: await reglasDe(tx) }));
  const t = talleres.find((x) => x.id === sp.taller) ?? null;
  const fecha = fechaValida(sp.fecha) ? sp.fecha : null;
  return (
    <Pagina migas={migas} titulo="Programar fecha" descripcion={t ? t.nombre : "Elige el taller que se va a dar."} aLaVista>
      {talleres.length === 0 ? (
        <div className="ui-panel"><Vacio titulo="No hay talleres activos" accion={<Link className="ui-boton primario" href={`${base}/configuracion/nuevo`}>Crear taller</Link>} /></div>
      ) : !t ? (
        <div className="tarjetas-banco">
          {talleres.map((x) => (
            <Link key={x.id} className="ui-panel tarjeta-taller" href={`${base}/programar?taller=${x.id}${fecha ? `&fecha=${fecha}` : ""}`}>
              <div className="cuerpo"><h2>{x.nombre}</h2><p className="sub">{x.sesiones} {x.sesiones === 1 ? "sesión" : "sesiones"}</p></div>
            </Link>
          ))}
        </div>
      ) : (
        <div className="ui-panel"><div className="cuerpo">
          <Formulario key={t.id} accion={crearEdicionAccion.bind(null, fid)} boton="Programar">
            <input type="hidden" name="taller" value={t.id} />
            <CamposEdicion sesiones={t.sesiones} e={{ horario: t.horario, cupo: t.cupo, reserva: reglas.reserva, modalidad: t.modalidades.length === 1 ? t.modalidades[0] : null, fechas: fecha ? Array.from({ length: t.sesiones }, (_, i) => new Date(Date.parse(`${fecha}T00:00:00Z`) + i * 7 * 86400000).toISOString().slice(0, 10)) : [] }} />
            <label className="casilla"><input type="checkbox" name="estado" value="abierto" style={{ width: "auto" }} /> Abrir inscripciones ya</label>
          </Formulario>
        </div></div>
      )}
    </Pagina>
  );
}
