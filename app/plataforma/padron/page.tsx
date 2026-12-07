import { exigirDuena } from "@/lib/acceso";
import { estadoPadron, ultimasCargas } from "@/lib/padron-db";
import { verFecha } from "@/lib/montos";
import { CargaPadron } from "./carga";
import { Chip, Pagina, Panel } from "@/app/ui/componentes";

export const metadata = { title: "Padrón de la DGII · Empire Tax & Legal" };

const dia = (d: Date | null) => (d ? verFecha(d.toISOString().slice(0, 10)) : "—");
const ESTADOS = { en_curso: "En curso", completa: "Completa", fallida: "Cortada" } as const;

// Padrón de contribuyentes de la DGII (P2c.3): se sube cada mes y el sistema lo usa para completar el nombre al escribir un RNC o una cédula.
export default async function Padron() {
  await exigirDuena();
  const [estado, cargas] = await Promise.all([estadoPadron(), ultimasCargas(10)]);
  return (
    <main className="ui-hoja">
      <Pagina
        migas={[{ texto: "Consola de la plataforma", href: "/plataforma" }, { texto: "Padrón de la DGII" }]}
        titulo="Padrón de contribuyentes de la DGII"
        descripcion={
          <>
            {estado.al
              ? <>Cargado el {dia(estado.al)} ({estado.dias === 0 ? "hoy" : `hace ${estado.dias} día${estado.dias === 1 ? "" : "s"}`}) · {estado.filas.toLocaleString("es-DO")} contribuyentes.</>
              : "Todavía no se ha cargado. Mientras tanto, al escribir un RNC el sistema no puede completar el nombre."}
          </>
        }
      >
        <div className="ui-pila">
          {estado.dias !== null && estado.dias > 40 && <p className="ui-nota aviso">Ya pasó más de un mes: conviene cargar el archivo nuevo.</p>}
          <Panel titulo="Cargar el archivo de este mes">
            <ol style={{ margin: "0 0 12px", paddingLeft: 20 }}>
              <li>Baja el archivo del RNC desde la página de la DGII (<a href="https://www.dgii.gov.do/app/WebApps/Consultas/RNC/DGII_RNC.zip" target="_blank" rel="noreferrer">DGII_RNC.zip</a>). No hace falta abrirlo.</li>
              <li>Elígelo abajo. Verás cómo se leen las primeras líneas.</li>
              <li>Si se ve bien, toca «Cargar». Son unos cientos de miles de líneas y tarda unos minutos; no cierres la página.</li>
            </ol>
            <CargaPadron />
          </Panel>
          {cargas.length > 0 && (
            <Panel titulo="Últimas cargas">
              <div className="ui-tabla">
                <table>
                  <thead><tr><th>Cuándo</th><th>Archivo</th><th>Quién</th><th>Estado</th><th className="num">Contribuyentes</th><th>Nota</th></tr></thead>
                  <tbody>
                    {cargas.map((c) => (
                      <tr key={c.id}>
                        <td>{dia(c.iniciada)}</td><td>{c.archivo}</td><td>{c.usuario_nombre}</td>
                        <td><Chip tono={c.estado === "completa" ? "ok" : c.estado === "fallida" ? "peligro" : "aviso"}>{ESTADOS[c.estado]}</Chip></td>
                        <td className="num">{c.filas.toLocaleString("es-DO")}</td><td>{c.nota ?? (c.rechazadas ? `${c.rechazadas.toLocaleString("es-DO")} líneas sin leer` : "")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          )}
        </div>
      </Pagina>
    </main>
  );
}
