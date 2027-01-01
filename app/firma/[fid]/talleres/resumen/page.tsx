import Link from "next/link";
import { Chip, Cifra, Cifras, Pagina, Vacio } from "@/app/ui/componentes";
import { conEmpresa } from "@/lib/db";
import { deCentavos, hoyISO, verFecha, verMonto } from "@/lib/montos";
import { ESTADOS } from "@/lib/talleres-calculo";
import { resumenDeTalleres } from "@/lib/talleres-reportes";
import { empireDe, SinEmpire } from "../comun";

export const metadata = { title: "Resumen de talleres · Empire Tax & Legal" };

export default async function Resumen({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const empresaId = await empireDe(fid);
  const titulo = "Resumen";
  const migas = [{ texto: "Laboratorio de Imperios" }, { texto: titulo }];
  if (!empresaId) return <SinEmpire migas={migas} titulo={titulo} />;
  const d = await conEmpresa(empresaId, (tx) => resumenDeTalleres(tx, hoyISO()));
  const base = `/firma/${fid}/talleres`;
  const tarjetas = (lista: typeof d.proximas, enlace: (id: string) => string) => (
    <div className="tarjetas-banco">
      {lista.map((e) => (
        <Link key={e.id} href={enlace(e.id)} className="ui-panel tarjeta-taller">
          <div className="cuerpo">
            <h2>{e.taller}</h2>
            <p><Chip tono={e.visible === "abierto" ? "ok" : e.visible === "en_curso" ? "info" : "neutro"}>{ESTADOS[e.visible]}</Chip> {e.nombre}{e.fechas[0] ? ` · ${verFecha(e.fechas[0])}` : ""}</p>
            <p className="sub">{e.ocupados} de {e.cupo} cupos</p>
          </div>
        </Link>
      ))}
    </div>
  );
  return (
    <Pagina migas={migas} titulo="Laboratorio de Imperios">
      <Cifras>
        <Cifra etiqueta="Deben los estudiantes" valor={`RD$ ${verMonto(deCentavos(d.deben))}`} nota={d.deudores ? `${d.deudores} ${d.deudores === 1 ? "persona" : "personas"}` : undefined} tono={d.deben > 0n ? "aviso" : "neutro"} href={`${base}/reportes?r=cobrar`} />
        <Cifra etiqueta="Fondo acumulado" valor={`RD$ ${verMonto(deCentavos(d.fondo))}`} tono={d.fondo > 0n ? "ok" : "neutro"} href={`${base}/reportes?r=fondo`} />
        <Cifra etiqueta="Interesados nuevos" valor={d.nuevos} href={`${base}/interesados`} />
        <Cifra etiqueta="Por cerrar" valor={d.porCerrar.length} tono={d.porCerrar.length ? "aviso" : "neutro"} href={`${base}/cierre`} />
      </Cifras>
      <h2>Próximas fechas</h2>
      {d.proximas.length ? tarjetas(d.proximas, (id) => `${base}/inscripciones?edicion=${id}`)
        : <div className="ui-panel"><Vacio titulo="No hay fechas próximas" accion={<Link className="ui-boton primario" href={`${base}/programar`}>Programar fecha</Link>} /></div>}
      {d.porCerrar.length > 0 && <><h2>Ya pasaron y falta cerrar</h2>{tarjetas(d.porCerrar, (id) => `${base}/cierre?edicion=${id}`)}</>}
    </Pagina>
  );
}
