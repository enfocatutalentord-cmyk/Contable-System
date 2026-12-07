import Link from "next/link";
import { exigirDuena } from "@/lib/acceso";
import { firmasPlataforma } from "@/lib/plataforma";
import { verFecha } from "@/lib/montos";
import { Chip, Cifra, Cifras, Pagina } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";

export const metadata = { title: "Consola de la plataforma · Empire Tax & Legal" };

const fecha = (d: Date | null) => (d ? verFecha(d.toISOString().slice(0, 10)) : "—");

// Consola de la plataforma: todas las firmas con conteos (sin montos ni datos de sus clientes).
export default async function Consola() {
  await exigirDuena();
  const firmas = await firmasPlataforma();
  const suspendidas = firmas.filter((f) => f.suspendida_en).length;
  return (
    <main className="ui-hoja">
      <Pagina
        migas={[{ texto: "Sistema", href: "/empresas" }, { texto: "Consola de la plataforma" }]}
        titulo="Consola de la plataforma"
        descripcion="Aquí solo se ven conteos; los datos de cada firma son suyos."
        acciones={
          <>
            <Link className="ui-boton" href="/empresas"><Icono nombre="atras" />Volver al sistema</Link>
            <Link className="ui-boton" href="/plataforma/registro">Registro de la consola</Link>
            <Link className="ui-boton" href="/plataforma/padron">Padrón de la DGII</Link>
          </>
        }
      >
        <Cifras>
          <Cifra etiqueta="Firmas" valor={firmas.length} />
          <Cifra etiqueta="Suspendidas" valor={suspendidas} tono={suspendidas ? "peligro" : "neutro"} />
        </Cifras>
        <div className="ui-tabla">
          <table>
            <thead>
              <tr><th>Firma</th><th>RNC</th><th>Alta</th><th className="num">Clientes</th><th className="num">Personas</th><th>Última entrada</th><th>Estado</th></tr>
            </thead>
            <tbody>
              {firmas.map((f) => (
                <tr key={f.id}>
                  <td><Link href={`/plataforma/${f.id}`}>{f.nombre}</Link></td>
                  <td>{f.rnc ?? "—"}</td>
                  <td>{fecha(f.creada)}</td>
                  <td className="num">{f.clientes}</td>
                  <td className="num">{f.personas}</td>
                  <td>{fecha(f.ultima_entrada)}</td>
                  <td>{f.suspendida_en ? <Chip tono="peligro">Suspendida</Chip> : <Chip tono="ok">Activa</Chip>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Pagina>
    </main>
  );
}
