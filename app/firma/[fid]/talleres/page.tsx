import Link from "next/link";
import { Chip, Pagina, Vacio } from "@/app/ui/componentes";
import { conEmpresa } from "@/lib/db";
import { hoyISO, verFecha, verMonto } from "@/lib/montos";
import { edicionesDe, talleresDe } from "@/lib/talleres";
import { ESTADOS, estadoVisible } from "@/lib/talleres-calculo";
import { empireDe, SinEmpire } from "./comun";

export const metadata = { title: "Talleres · Empire Tax & Legal" };

export default async function Talleres({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const empresaId = await empireDe(fid);
  const migas = [{ texto: "Laboratorio de Imperios" }, { texto: "Talleres" }];
  if (!empresaId) return <SinEmpire migas={migas} titulo="Talleres" />;
  const { talleres, ediciones } = await conEmpresa(empresaId, async (tx) => ({ talleres: await talleresDe(tx), ediciones: await edicionesDe(tx) }));
  const hoy = hoyISO();
  const base = `/firma/${fid}/talleres`;
  const visibles = talleres.filter((t) => t.activo || t.ediciones > 0);
  return (
    <Pagina migas={migas} titulo="Talleres" descripcion="Cada taller y las veces que se da. Los talleres se crean en Configuración de talleres."
      acciones={<><a className="ui-boton" href={`/talleres-empire/${fid}`} target="_blank">Ver la página web</a><Link className="ui-boton" href={`${base}/configuracion`}>Configuración de talleres</Link>{talleres.some((t) => t.activo) && <Link className="ui-boton primario" href={`${base}/programar`}>Programar fecha</Link>}</>}>
      {visibles.length === 0 ? (
        <div className="ui-panel"><Vacio titulo="Todavía no hay talleres" texto="Crea el primero: nombre, sesiones, cupo y precio." accion={<Link className="ui-boton primario" href={`${base}/configuracion/nuevo`}>Crear taller</Link>} /></div>
      ) : (
        <div className="tarjetas-banco">
          {visibles.map((t) => {
            const suyas = ediciones.filter((e) => e.taller_id === t.id);
            const ultima = suyas[0];
            const estado = ultima ? estadoVisible(ultima.estado, ultima.fechas, hoy) : null;
            return (
              <Link key={t.id} href={`${base}/${t.id}`} className="ui-panel tarjeta-taller">
                <div className="cuerpo">
                  <h2>{t.nombre}</h2>
                  <p className="sub">{t.sesiones} {t.sesiones === 1 ? "sesión" : "sesiones"} · cupo {t.cupo} · RD$ {verMonto(t.precio_base)}</p>
                  <p>{!t.activo && <Chip>Inactivo</Chip>} {ultima ? <><Chip tono={estado === "abierto" ? "ok" : estado === "en_curso" ? "info" : "neutro"}>{ESTADOS[estado!]}</Chip> {ultima.nombre}{ultima.fechas[0] ? ` · ${verFecha(ultima.fechas[0])}` : ""}</> : <span className="sub">Sin fechas todavía</span>}</p>
                  <p className="sub">{suyas.length} {suyas.length === 1 ? "edición" : "ediciones"}</p>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </Pagina>
  );
}
