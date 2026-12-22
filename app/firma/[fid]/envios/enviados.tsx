import Link from "next/link";
import { Cifra, Cifras, Chip, Pagina, Vacio } from "@/app/ui/componentes";
import { accesoEmpresa } from "@/lib/acceso";
import { enviadosDe, LIMITE_ENVIADOS, type Enviado, type FiltrosEnviados } from "@/lib/bandeja";
import { conEmpresa } from "@/lib/db";
import { clientesDeFirma } from "@/lib/firma";
import { verFecha } from "@/lib/montos";
import { puede } from "@/lib/permisos";

const fecha = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) ? v : null);
const plano = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// La pestaña «Enviados»: el comprobante de cada envío (día, hora, quién, medio, destino y lo que dijo). Los inactivos también salen.
export async function Enviados({ fid, usuarioId, administrador, sp }: {
  fid: string; usuarioId: string; administrador: boolean; sp: { cliente?: string; medio?: string; desde?: string; hasta?: string };
}) {
  const filtros: FiltrosEnviados = { desde: fecha(sp.desde), hasta: fecha(sp.hasta), medio: sp.medio === "correo" || sp.medio === "whatsapp" ? sp.medio : "" };
  const buscar = (sp.cliente ?? "").trim().slice(0, 80);
  const todos: Enviado[] = [];
  for (const c of await clientesDeFirma(fid, usuarioId, administrador)) {
    if (!puede((await accesoEmpresa(c.id)).permisos, "exportar")) continue;
    todos.push(...await conEmpresa(c.id, (tx) => enviadosDe(tx, c.id, filtros)));
  }
  const lista = todos.filter((e) => !buscar || plano(e.cliente).includes(plano(buscar))).sort((a, b) => b.orden.localeCompare(a.orden));
  const visibles = lista.slice(0, LIMITE_ENVIADOS);
  const base = `/firma/${fid}/envios`;
  const filtrando = buscar || filtros.desde || filtros.hasta || filtros.medio;

  return (
    <Pagina
      migas={[{ texto: "Firma", href: `/firma/${fid}` }, { texto: "Bandeja de envíos" }]}
      titulo="Bandeja de envíos"
      descripcion="Todo lo que se le ha mandado a un cliente por WhatsApp o correo, con su día, hora y quién lo envió."
    >
      <nav className="ui-pastillas" aria-label="Bandeja" style={{ marginBottom: 12 }}>
        <Link className="ui-pastilla" href={base}>Pendientes de envío</Link>
        <Link className="ui-pastilla" href={`${base}?vista=enviados`} aria-current="true">Enviados</Link>
      </nav>
      <form className="ui-filtros" style={{ alignItems: "flex-end" }}>
        <input type="hidden" name="vista" value="enviados" />
        <label>Cliente<input name="cliente" defaultValue={buscar} placeholder="Nombre" /></label>
        <label>Medio
          <select name="medio" defaultValue={filtros.medio}><option value="">Todos</option><option value="whatsapp">WhatsApp</option><option value="correo">Correo</option></select>
        </label>
        <label>Desde<input type="date" name="desde" defaultValue={filtros.desde ?? ""} /></label>
        <label>Hasta<input type="date" name="hasta" defaultValue={filtros.hasta ?? ""} /></label>
        <button className="ui-boton">Ver</button>
        {filtrando && <Link href={`${base}?vista=enviados`}>Quitar filtros</Link>}
      </form>

      <Cifras>
        <Cifra etiqueta="Envíos" valor={lista.length} />
        <Cifra etiqueta="Correos que no salieron" valor={lista.filter((e) => !e.salio).length} tono={lista.some((e) => !e.salio) ? "peligro" : "neutro"} />
      </Cifras>

      {visibles.length === 0 ? (
        <Vacio icono="check" titulo="No hay envíos" texto={filtrando ? "Con esos filtros no aparece ninguno." : "Lo que se mande a un cliente quedará aquí."} />
      ) : (
        <div className="ui-tabla">
          <table>
            <thead><tr><th>Cuándo</th><th>Cliente</th><th>Qué se envió</th><th>Medio</th><th>Quién</th></tr></thead>
            <tbody>
              {visibles.map((e) => (
                <tr key={`${e.medio}-${e.id}`}>
                  <td>{verFecha(e.fecha)}<div className="sub" style={{ margin: 0 }}>{e.hora}</div></td>
                  <td>{e.cliente}</td>
                  <td>
                    <details>
                      <summary>{e.que}{!e.salio && <> <Chip tono="peligro">No salió</Chip></>}</summary>
                      <p className="sub" style={{ margin: "6px 0" }}>Para: {e.destino || "sin dato"}{e.error && ` · ${e.error}`}</p>
                      <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{e.texto}</p>
                    </details>
                  </td>
                  <td>{e.medio === "correo" ? "Correo" : "WhatsApp"}</td>
                  <td>{e.quien}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {lista.length > visibles.length && <p className="sub">Se muestran los {visibles.length} más recientes. Usa las fechas para ver los anteriores.</p>}
    </Pagina>
  );
}
