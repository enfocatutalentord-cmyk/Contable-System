import Link from "next/link";
import { Descargar } from "@/app/descargar";
import { Cajas, Chip, Cifra, Cifras, Pagina, Vacio, type Tono } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoEmpresa } from "@/lib/acceso";
import { buscarAsientos, consultaFiltros, ESTADOS, estadoTexto, leerFiltros, ORIGENES } from "@/lib/busqueda-asientos";
import { listarCuentas } from "@/lib/cuentas";
import { conEmpresa } from "@/lib/db";
import { verFecha, verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";

const POR_PAGINA = 50;
export const metadata = { title: "Asientos · Empire Tax & Legal" };
const TONO: Record<string, Tono> = { borrador: "aviso", contabilizado: "ok", anulado: "peligro" };

export default async function Asientos({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { permisos } = await accesoEmpresa(id);
  const f = leerFiltros(sp);
  const { desde, hasta, estado, origen, q, cuenta, usuario } = f;
  const pagina = Math.max(1, Number(sp.pagina) || 1);
  const { filas, cuentas, usuarios, total } = await conEmpresa(id, async (tx) => ({
    ...(await buscarAsientos(tx, f, POR_PAGINA, (pagina - 1) * POR_PAGINA)),
    cuentas: await listarCuentas(tx),
    usuarios: await tx<{ id: string; nombre: string }[]>`SELECT DISTINCT u.id, u.nombre FROM asientos a JOIN usuarios u ON u.id = a.creado_por ORDER BY u.nombre`,
  }));
  const consulta = (extra: Record<string, string>) => consultaFiltros(f, extra);
  const paginas = Math.ceil(total / POR_PAGINA);

  const filtrando = !!(desde || hasta || origen || q || cuenta || usuario || sp.min || sp.max || (estado && estado !== "todos"));
  const borradores = filas.filter((a) => a.estado === "borrador").length;

  return (
    <Pagina
      migas={[{ texto: "Contabilidad" }, { texto: "Asientos" }]}
      titulo="Asientos"
      descripcion="Los borradores no cuentan en los libros hasta contabilizarse. Lo contabilizado se corrige con una reversión."
      acciones={
        <>
          {puede(permisos, "exportar") && <Descargar href={`/e/${id}/exportar/asientos?${consulta({})}`} />}
          {puede(permisos, "registrar") && <Link className="ui-boton primario" href={`/e/${id}/asientos/nuevo`}><Icono nombre="mas" />Nuevo asiento</Link>}
        </>
      }
    >
      {sp.descartado && <p className="ui-nota ok" role="status">Borrador descartado. Queda constancia en el historial de cambios.</p>}
      <Cifras>
        <Cifra etiqueta={filtrando ? "Encontrados" : "Asientos"} valor={total} nota={paginas > 1 ? `Página ${pagina} de ${paginas}` : undefined} />
        <Cifra etiqueta="Borradores en esta página" valor={borradores} tono={borradores ? "aviso" : "neutro"} nota="No cuentan en los libros" />
      </Cifras>

      <details className="ui-panel" style={{ marginBottom: 14 }} open={filtrando || undefined}>
        <summary><strong><Icono nombre="buscar" /> Filtros</strong></summary>
        <div className="cuerpo">
          <form className="filtros">
            <label>Desde<input type="date" name="desde" defaultValue={desde} /></label>
            <label>Hasta<input type="date" name="hasta" defaultValue={hasta} /></label>
            <label>Estado
              <select name="estado" defaultValue={estado}>{Object.entries(ESTADOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            </label>
            <label>Origen
              <select name="origen" defaultValue={origen}>
                <option value="">Todos</option>
                {Object.entries(ORIGENES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label className="ancho">Cuenta (incluye subcuentas)
              <select name="cuenta" defaultValue={cuenta}>
                <option value="">Todas</option>
                {cuentas.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>)}
              </select>
            </label>
            <label>Registró
              <select name="usuario" defaultValue={usuario}>
                <option value="">Cualquiera</option>
                {usuarios.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
              </select>
            </label>
            <label>Monto desde<input name="min" inputMode="decimal" defaultValue={sp.min} placeholder="0.00" /></label>
            <label>Monto hasta<input name="max" inputMode="decimal" defaultValue={sp.max} placeholder="0.00" /></label>
            <label className="ancho">Texto<input name="q" defaultValue={q} placeholder="Concepto, referencia o n.º" /></label>
            <div className="fila" style={{ alignSelf: "end" }}>
              <button className="ui-boton primario"><Icono nombre="buscar" />Buscar</button>
              <Link className="ui-boton" href={`/e/${id}/asientos`}>Limpiar</Link>
            </div>
          </form>
        </div>
      </details>

      {filas.length === 0 ? (
        <div className="ui-panel">
          <Vacio icono="documento" titulo={filtrando ? "Ningún asiento cumple los filtros" : "Todavía no hay asientos"}
            texto={filtrando ? "Prueba con otras fechas o quita la búsqueda." : "Los asientos que registres, y los que hacen solos los documentos, aparecen aquí."}
            accion={filtrando ? <Link className="ui-boton chico" href={`/e/${id}/asientos`}>Quitar filtros</Link>
              : puede(permisos, "registrar") ? <Link className="ui-boton chico primario" href={`/e/${id}/asientos/nuevo`}>Nuevo asiento</Link> : undefined} />
        </div>
      ) : (
        <Cajas filas={filas} grupo={estadoTexto} total={(parte) => `RD$ ${verMonto(String(parte.reduce((a, x) => a + Number(x.total ?? 0), 0).toFixed(2)))}`} abierto={!!(sp.q || sp.desde || sp.hasta || sp.origen || sp.cuenta || sp.usuario || sp.min || sp.max || sp.pagina || (sp.estado && sp.estado !== "todos"))}>{(parte) => (
<div className="ui-tabla">
          <table>
            <thead><tr><th>N.º</th><th>Fecha</th><th>Concepto</th><th>Referencia</th><th>Registró</th><th>Estado</th><th className="num">Total</th></tr></thead>
            <tbody>
              {parte.map((a) => (
                <tr key={a.id} className={a.estado === "anulado" ? "anulado" : undefined}>
                  <td><Link href={`/e/${id}/asientos/${a.id}`}><strong>{a.numero ?? "Borrador"}</strong></Link></td>
                  <td>{verFecha(a.fecha)}</td>
                  <td>{a.concepto}{a.adjuntos > 0 && <span className="sub" title="Documentos adjuntos"> · <Icono nombre="clip" /> {a.adjuntos}<span className="solo-lector"> adjuntos</span></span>}</td>
                  <td>{a.referencia}</td>
                  <td>{a.creado_por}</td>
                  <td><Chip tono={TONO[a.estado] ?? "neutro"}>{estadoTexto(a)}</Chip></td>
                  <td className="num">{verMonto(a.total ?? "0")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
)}</Cajas>
      )}
      {paginas > 1 && (
        <div className="ui-acciones" style={{ marginTop: 12, alignItems: "center" }}>
          {pagina > 1 && <Link className="ui-boton" href={`/e/${id}/asientos?${consulta({ pagina: String(pagina - 1) })}`}>← Anteriores</Link>}
          <span className="sub">Página {pagina} de {paginas}</span>
          {pagina < paginas && <Link className="ui-boton" href={`/e/${id}/asientos?${consulta({ pagina: String(pagina + 1) })}`}>Siguientes →</Link>}
        </div>
      )}
    </Pagina>
  );
}
