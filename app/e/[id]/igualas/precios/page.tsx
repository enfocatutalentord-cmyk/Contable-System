import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Chip, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoEmpresa } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { CATEGORIAS } from "@/lib/ficha";
import { hoyISO, verFecha, verMonto } from "@/lib/montos";
import { preciosDeClientes } from "@/lib/precios-cliente";
import { ponerPrecioAccion, quitarPrecioAccion } from "./acciones";

export const metadata = { title: "Precios por cliente · Empire Tax & Legal" };

const nombre = (c: string | null) => (c ? CATEGORIAS[c as keyof typeof CATEGORIAS] : "Precio general");

// Precios por un tiempo para clientes que ya existen: otra categoría de la lista y/o un monto de iguala, hasta una fecha.
export default async function PreciosPorCliente({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { permisos, adminFirma, empire } = await accesoEmpresa(id);
  if (!empire) notFound();
  const hoy = hoyISO();
  const clientes = await conEmpresa(id, (tx) => preciosDeClientes(tx));
  const pone = adminFirma && permisos.includes("registrar");
  const vigentes = clientes.filter((c) => (c.hasta && c.hasta >= hoy) || (c.tarifa_hasta && c.tarifa_hasta >= hoy));

  return (
    <Pagina
      migas={[{ texto: "Facturación" }, { texto: "Precios por cliente" }]}
      titulo="Precios por cliente"
      descripcion="Pon a uno o varios clientes, hasta una fecha, los precios de otra categoría de la lista o un monto temporal de iguala. Al pasar la fecha vuelven solos a lo normal, y se avisa un mes antes y al volver."
    >
      <Panel titulo={`Con precio temporal`} total={vigentes.length}>
        {vigentes.length === 0 ? <p className="sub" style={{ margin: 0 }}>Ningún cliente tiene un precio temporal.</p> : (
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {vigentes.map((c) => (
              <li key={c.id} style={{ marginBottom: 8 }}>
                <strong>{c.nombre}:</strong>{" "}
                {c.hasta && c.hasta >= hoy && <>precios de {nombre(c.especial)} hasta el {verFecha(c.hasta)} (lo normal: {nombre(c.categoria)}). </>}
                {c.tarifa_hasta && c.tarifa_hasta >= hoy && <>Iguala de RD${verMonto(c.tarifa!)} hasta el {verFecha(c.tarifa_hasta)} (lo normal: RD${verMonto(c.iguala!)}).</>}
                {pone && <Formulario accion={quitarPrecioAccion.bind(null, id, c.id)} boton="Volver a lo normal hoy" className="fila boton-chico"><span /></Formulario>}
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {!pone ? <p className="ui-nota">Los precios de los clientes los ponen las administradoras.</p> : clientes.length === 0 ? (
        <div className="ui-panel"><Vacio icono="usuarios" titulo="Todavía no hay clientes" texto="Aparecen aquí al crearlos en Clientes." /></div>
      ) : (
        <Panel titulo="Asignar un precio temporal">
          <Formulario accion={ponerPrecioAccion.bind(null, id)} boton="Asignar a los marcados" className="columna">
            <div className="fila">
              <label>Precios de la categoría
                <select name="categoria" defaultValue="">
                  <option value="">No cambiar</option>
                  {Object.entries(CATEGORIAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              <label>Iguala temporal (RD$, opcional)<input name="monto" inputMode="decimal" style={{ textAlign: "right" }} /></label>
              <label>Hasta<input type="date" name="hasta" min={hoy} required /></label>
            </div>
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Marcar</th><th>Cliente</th><th>Categoría</th><th className="num">Iguala</th></tr></thead>
                <tbody>
                  {clientes.map((c) => (
                    <tr key={c.id}>
                      <td><input type="checkbox" name="cliente" value={c.id} aria-label={`Marcar a ${c.nombre}`} style={{ minHeight: 0 }} /></td>
                      <td>{c.nombre}{c.hasta && c.hasta >= hoy && <> <Chip>temporal</Chip></>}</td>
                      <td>{nombre(c.categoria)}</td>
                      <td className="num">{c.iguala ? `RD$${verMonto(c.iguala)}` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Formulario>
        </Panel>
      )}
    </Pagina>
  );
}
