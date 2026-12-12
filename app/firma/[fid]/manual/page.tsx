import { notFound } from "next/navigation";
import { Pagina, Panel } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoFirma, soloCliente } from "@/lib/acceso";
import { MANUAL } from "@/lib/manual";

export const metadata = { title: "Manual de uso · Empire Tax & Legal" };

// Manual de la secretaria, pantalla por pantalla. Solo para el equipo.
export default async function Manual({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const { usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  return (
    <Pagina
      migas={[{ texto: "Administración" }, { texto: "Manual de uso" }]}
      titulo="Manual de uso"
      descripcion="Para la secretaria, pantalla por pantalla. Las imágenes son de ejemplo, con datos inventados."
      acciones={<a className="ui-boton" href={`/firma/${fid}/manual/pdf`}><Icono nombre="documento" />Descargar PDF</a>}
    >
      <div className="ui-pila">
        <Panel titulo="Contenido">
          <ul>
            {MANUAL.map((c) => (
              <li key={c.titulo}>
                <strong>{c.titulo}:</strong>{" "}
                {c.pantallas.map((p, i) => <span key={p.imagen}>{i > 0 && " · "}<a href={`#${p.imagen}`}>{p.titulo}</a></span>)}
              </li>
            ))}
          </ul>
        </Panel>
        {MANUAL.flatMap((c) => c.pantallas).map((p) => (
          <Panel key={p.imagen} id={p.imagen} titulo={p.titulo}>
            <p className="sub" style={{ marginTop: 0 }}>{p.para} Dónde está: {p.donde}.</p>
            <ol>{p.pasos.map((t) => <li key={t}>{t}</li>)}</ol>
            <a href={`/manual/${p.imagen}.jpg`} target="_blank" rel="noreferrer">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/manual/${p.imagen}.jpg`} alt={`Pantalla: ${p.titulo}`} loading="lazy" width={1280} height={800}
                style={{ width: "100%", maxWidth: 820, height: "auto", border: "1px solid var(--borde)", borderRadius: "var(--radio)" }} />
            </a>
          </Panel>
        ))}
      </div>
    </Pagina>
  );
}
