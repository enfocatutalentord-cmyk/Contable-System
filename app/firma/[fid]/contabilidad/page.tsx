import Link from "next/link";
import { CampoRnc } from "@/app/campo-rnc";
import { Formulario } from "@/app/formulario";
import { Chip, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoFirma } from "@/lib/acceso";
import { clientesDeFirma } from "@/lib/firma";
import { agregarEmpresaPropia, devolverAClientes, elegirQueFactura } from "../../contabilidad-acciones";

export const metadata = { title: "Contabilidad · Empire Tax & Legal" };

// Prioridad 1.1 del prompt de Patricia (20-nov-2026): sus empresas llevan contabilidad completa y no son clientes. Se agregan aquí,
// directo, o se pasan desde la lista de clientes sin perder nada. Solo para administradores de la firma.
export default async function Contabilidad({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const { firma, usuario } = await accesoFirma(fid, true, true);
  const todas = await clientesDeFirma(fid, usuario.id, true, true);
  const propias = todas.filter((c) => c.propia);
  const clientes = todas.filter((c) => !c.propia);

  return (
    <Pagina
      migas={[{ texto: "Contabilidad" }, { texto: "Agregar o quitar empresas" }]}
      titulo="Contabilidad"
      descripcion="Tus empresas llevan contabilidad completa: catálogo, asientos, facturación electrónica, cobros, cuentas por cobrar y por pagar, bancos, estados financieros y su propio 606, 607, 608 e IT-1. No salen en la lista de clientes. Se abren desde «Contabilidad» en el menú."
    >
      <div className="ui-pila">
        {propias.length === 0 ? (
          <div className="ui-panel"><Vacio titulo="Todavía no hay empresas en Contabilidad" texto="Agrégalas abajo." /></div>
        ) : (
          <div className="ui-tabla">
            <table>
              <thead><tr><th>Empresa</th><th>RNC</th><th>Factura a los clientes de la firma</th><th></th></tr></thead>
              <tbody>
            {propias.map((p) => (
              <tr key={p.id}>
                <td><Link href={`/e/${p.id}`}>{p.nombre}</Link>{!p.activa && <> <Chip>Inactiva</Chip></>}</td>
                <td>{p.rnc ?? "—"}</td>
                <td>
                  {p.empire ? <><Chip tono="ok">Sí</Chip> <span className="sub">igualas, propuestas, cuentas por cobrar y presupuesto</span></> : (
                    <Formulario accion={elegirQueFactura.bind(null, fid, p.id)} boton="Que facture esta" className="fila"><></></Formulario>
                  )}
                </td>
                <td>
                  {!p.empire && (
                    <Formulario accion={devolverAClientes.bind(null, fid, p.id)} boton="Devolver a clientes" className="fila"><></></Formulario>
                  )}
                </td>
              </tr>
            ))}
              </tbody>
            </table>
          </div>
        )}

        <Panel titulo="Agregar una empresa nueva">
          <div style={{ maxWidth: 640 }}>
        <p className="sub" style={{ marginTop: 0 }}>Se crea con el catálogo de cuentas dominicano y la configuración tributaria sugerida.{!firma.empresa_propia_id && " La primera que agregues es la que factura a los clientes de la firma."}</p>
        <Formulario accion={agregarEmpresaPropia.bind(null, fid)} boton="Agregar a Contabilidad" className="formulario">
          <input type="hidden" name="modo" value="nueva" />
          <label>Razón social<input name="nombre" required placeholder="Ej.: Rojas Investment Group GR SRL" /></label>
          <CampoRnc etiqueta="RNC" name="rnc" requerido placeholder="9 dígitos" llena={{ nombre: "nombre" }} />
          {firma.empresa_propia_id && <label className="casilla"><input type="checkbox" name="factura" /> Es la que factura a los clientes de la firma</label>}
        </Formulario>
          </div>
        </Panel>

        {clientes.length > 0 && (
          <Panel titulo="Estaba como cliente">
            <div style={{ maxWidth: 640 }}>
              <p className="sub" style={{ marginTop: 0 }}>Si una de tus empresas está hoy en la lista de clientes, pásala aquí: conserva su ficha, sus documentos y todo lo registrado.</p>
          <Formulario accion={agregarEmpresaPropia.bind(null, fid)} boton="Pasar a Contabilidad" className="fila">
            <input type="hidden" name="modo" value="existente" />
            <select name="empresa" required aria-label="Empresa" defaultValue="" style={{ flex: "2 1 260px" }}>
              <option value="" disabled>Elige la empresa</option>
              {clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}{c.rnc ? ` · ${c.rnc}` : ""}{c.activa ? "" : " (inactiva)"}</option>)}
            </select>
          </Formulario>
            </div>
          </Panel>
        )}
      </div>
    </Pagina>
  );
}
