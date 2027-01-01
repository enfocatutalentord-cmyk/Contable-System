import Link from "next/link";
import { Pagina, Vacio } from "@/app/ui/componentes";
import { accesoFirma } from "@/lib/acceso";
import { actividad, clientesDeFirma } from "@/lib/firma";
import { fechaValida } from "@/lib/reportes";

export const metadata = { title: "Historial de cambios · Empire Tax & Legal" };

// Todo lo que hacen el equipo y los clientes: facturas, compras, cobros, pagos, asientos, documentos y cierres.
export default async function Actividad({ params, searchParams }: {
  params: Promise<{ fid: string }>;
  searchParams: Promise<{ cliente?: string; desde?: string }>;
}) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, false);
  const clientes = await clientesDeFirma(fid, usuario.id, firma.administrador);
  const elegidos = sp.cliente ? clientes.filter((c) => c.id === sp.cliente) : clientes;
  const desde = sp.desde && fechaValida(sp.desde) ? sp.desde : undefined;
  const eventos = await actividad(elegidos, 200, desde);
  const fmt = (d: Date) => d.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "medium", timeStyle: "short" });
  return (
    <Pagina
      migas={[{ texto: "Administración" }, { texto: "Historial de cambios" }]}
      titulo="Historial de cambios"
      descripcion="Lo que hacen tu equipo y tus clientes, lo más nuevo primero. Elige un cliente para ver el detalle de cada cambio."
    >
      <form className="ui-filtros" aria-label="Filtros">
        <label>Cliente
          <select name="cliente" defaultValue={sp.cliente ?? ""}>
            <option value="">Todos</option>
            {clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        </label>
        <label>Desde<input type="date" name="desde" defaultValue={desde} /></label>
        <button className="ui-boton">Ver</button>
      </form>
      {sp.cliente && elegidos.length > 0 && <p><Link href={`/e/${elegidos[0].id}/historial`}>Ver el detalle de cada cambio de {elegidos[0].nombre}</Link></p>}
      {eventos.length === 0 ? (
        <div className="ui-panel"><Vacio titulo="No hay movimientos" texto="Prueba con otro cliente u otra fecha." /></div>
      ) : (
        <div className="ui-tabla">
          <table>
            <thead><tr><th>Cuándo</th><th>Quién</th><th>Qué hizo</th><th>Cliente</th></tr></thead>
            <tbody>
              {eventos.map((e, i) => (
                <tr key={i}>
                  <td style={{ whiteSpace: "nowrap" }}>{fmt(e.fecha)}</td>
                  <td>{e.quien}</td>
                  <td>{e.enlace ? <Link href={e.enlace}>{e.texto}</Link> : e.texto}</td>
                  <td><Link href={`/e/${e.clienteId}`}>{e.cliente}</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Pagina>
  );
}
