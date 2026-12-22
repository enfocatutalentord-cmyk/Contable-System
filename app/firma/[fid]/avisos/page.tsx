import Link from "next/link";
import { notFound } from "next/navigation";
import { Chip, ListaEstado, Pagina, Vacio } from "@/app/ui/componentes";
import { accesoFirma, soloCliente } from "@/lib/acceso";
import { ultimosAvisos } from "@/lib/avisos";

export const metadata = { title: "Mis avisos · Empire Tax & Legal" };

const fechaHora = (d: Date) => d.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "short", timeStyle: "short" });

export default async function MisAvisos({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const { usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const avisos = await ultimosAvisos(fid, usuario.id);
  return (
    <Pagina migas={[{ texto: "Firma", href: `/firma/${fid}` }, { texto: "Mis avisos" }]} titulo="Mis avisos"
      descripcion="Lo que te asignaron, te escribieron, aprobaron o devolvieron, y los recordatorios. Se muestran los 60 más recientes.">
      {avisos.length === 0 ? <Vacio icono="campana" titulo="No tienes avisos" /> : (
        <ListaEstado>
          {avisos.map((a) => (
            <li key={a.id} className={`t-${a.nuevo ? "info" : "neutro"}`}>
              <Link className="ui-linea" href={a.enlace}>
                <span className="nombre">{a.titulo}</span><span className="que">{a.texto}</span>
                {a.nuevo && <Chip tono="info">Nuevo</Chip>}
                <span className="fin">{fechaHora(a.creado)}</span>
              </Link>
            </li>
          ))}
        </ListaEstado>
      )}
    </Pagina>
  );
}
