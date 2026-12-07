import Link from "next/link";
import { puedeVer } from "@/lib/pestanas";
import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { BotonImprimir } from "@/app/imprimir";
import { Chip, Pagina, Panel } from "@/app/ui/componentes";
import { accesoEmpresa } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { verFecha, verMonto } from "@/lib/montos";
import { FORMAS_PAGO } from "@/lib/compras";
import { puede } from "@/lib/permisos";
import { DocumentosSoporte } from "../../documentos/soporte";
import { HistorialRegistro } from "../../historial/registro";
import { anularElPago } from "../../compras-acciones";

type Pago = {
  id: string; fecha: string; moneda: string; tasa: string; forma_pago: string; referencia: string | null; notas: string | null;
  pagado: string; retencion_itbis: string; retencion_isr: string; anulado: boolean; motivo_anulacion: string | null;
  proveedor: string; rnc: string | null; cuenta: string; asiento: number | null; asiento_id: string | null; creado_por: string | null;
};

export const metadata = { title: "Comprobante de pago · Empire Tax & Legal" };

export default async function VerPago({ params, searchParams }: {
  params: Promise<{ id: string; numero: string }>;
  searchParams: Promise<{ nuevo?: string; anulado?: string }>;
}) {
  const { id, numero: n } = await params;
  const sp = await searchParams;
  const numero = Number(n);
  if (!Number.isInteger(numero) || numero < 1) notFound();
  const { empresa, permisos, pestanas } = await accesoEmpresa(id);
  const datos = await conEmpresa(id, async (tx) => {
    const [c] = await tx<Pago[]>`
      SELECT c.id, to_char(c.fecha, 'YYYY-MM-DD') AS fecha, c.moneda, c.tasa::text, c.forma_pago, c.referencia, c.notas,
             c.pagado::text, c.retencion_itbis::text, c.retencion_isr::text, c.anulado, c.motivo_anulacion,
             cl.nombre AS proveedor, cl.rnc, cu.codigo || ' · ' || cu.nombre AS cuenta, a.numero AS asiento, a.id AS asiento_id, u.nombre AS creado_por
        FROM pagos c JOIN proveedores cl ON cl.id = c.proveedor_id JOIN cuentas cu ON cu.id = c.cuenta_origen_id
        LEFT JOIN asientos a ON a.id = c.asiento_id LEFT JOIN usuarios u ON u.id = c.creado_por
       WHERE c.numero = ${numero}`;
    if (!c) return null;
    const aplicaciones = await tx<{ id: string; ncf: string; fecha: string; total: string; monto: string }[]>`
      SELECT f.id, f.ncf, to_char(f.fecha, 'YYYY-MM-DD') AS fecha, f.total::text, a.monto::text
        FROM aplicaciones_pago a JOIN compras f ON f.id = a.compra_id WHERE a.pago_id = ${c.id} ORDER BY f.ncf`;
    const retenciones = await tx<{ nombre: string; tasa: string; monto: string }[]>`
      SELECT r.nombre, rc.tasa::text, rc.monto::text FROM retenciones_pago rc JOIN retenciones r ON r.id = rc.retencion_id
       WHERE rc.pago_id = ${c.id} ORDER BY rc.impuesto DESC, r.nombre`;
    return { c, aplicaciones, retenciones };
  });
  if (!datos) notFound();
  const { c, aplicaciones, retenciones } = datos;
  const simbolo = c.moneda === "USD" ? "US$" : "RD$";
  const total = Number(c.pagado) + retenciones.reduce((s, r) => s + Number(r.monto), 0);
  const fueraDeCierre = !empresa.fecha_bloqueo || c.fecha > empresa.fecha_bloqueo;

  return (
    <Pagina
      migas={[{ texto: "Contabilidad" }, { texto: "Pagos a proveedores", href: `/e/${id}/pagos` }, { texto: `Pago n.º ${numero}` }]}
      titulo={`Comprobante de pago n.º ${numero}`}
      descripcion={<>{c.proveedor} · {verFecha(c.fecha)}</>}
      acciones={<>
        {c.anulado && <Chip>Anulado</Chip>}
        <BotonImprimir className="ui-boton" />
        {c.asiento && puedeVer(pestanas, "/asientos") && <Link className="ui-boton" href={`/e/${id}/asientos/${c.asiento_id}`}>Ver asiento n.º {c.asiento}</Link>}
      </>}
    >
      <div className="no-imprimir" style={{ display: "grid", gap: 8, marginBottom: 12 }}>
        {sp.nuevo && <p className="ui-nota ok">Pago registrado{c.asiento && <> con el asiento n.º {c.asiento}</>}.</p>}
        {sp.anulado && <p className="ui-nota ok">Pago anulado. Las compras vuelven a quedar pendientes.</p>}
        {c.anulado && <p className="ui-nota aviso">Pago anulado. Motivo: {c.motivo_anulacion}</p>}
      </div>
      <div className="ui-pila">
      <div className="documento">
        <div className="cabecera">
          <div><h2>{empresa.nombre}</h2>{empresa.rnc && <div>RNC {empresa.rnc}</div>}</div>
          <div style={{ textAlign: "right" }}><h2>Comprobante de pago n.º {numero}{c.anulado && " (ANULADO)"}</h2><div>{verFecha(c.fecha)}</div></div>
        </div>
        <div className="cabecera">
          <dl>
            <dt>Pagado a</dt><dd>{c.proveedor}</dd>
            {c.rnc && <><dt>RNC / cédula</dt><dd>{c.rnc}</dd></>}
          </dl>
          <dl>
            <dt>Forma de pago</dt><dd>{FORMAS_PAGO[c.forma_pago]}{c.referencia && ` · ${c.referencia}`}</dd>
            <dt className="no-imprimir">Salió de</dt><dd className="no-imprimir">{c.cuenta}</dd>
            {c.moneda === "USD" && <><dt>Tasa</dt><dd>{Number(c.tasa).toFixed(2)}</dd></>}
          </dl>
        </div>
        <div className="ui-tabla">
          <table>
            <thead><tr><th>Compra (NCF)</th><th>Fecha</th><th className="num">Total compra</th><th className="num">Aplicado</th></tr></thead>
            <tbody>
              {aplicaciones.map((a) => (
                <tr key={a.id}>
                  <td><Link href={`/e/${id}/compras/${a.id}`}>{a.ncf}</Link></td>
                  <td>{verFecha(a.fecha)}</td>
                  <td className="num">{verMonto(a.total)}</td>
                  <td className="num">{verMonto(a.monto)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr><td colSpan={3}>Total aplicado {simbolo}</td><td className="num">{verMonto(total)}</td></tr>
              {retenciones.map((r, i) => (
                <tr key={i}><td colSpan={3}>Menos {r.nombre}</td><td className="num">{verMonto(r.monto)}</td></tr>
              ))}
              <tr><td colSpan={3}>Pagado {simbolo}</td><td className="num">{verMonto(c.pagado)}</td></tr>
            </tfoot>
          </table>
        </div>
        {c.notas && <p>{c.notas}</p>}
      </div>
      {!c.anulado && puede(permisos, "revertir") && (
        <div className="no-imprimir">
          <Panel titulo="Anular pago">
            {fueraDeCierre ? (
              <Formulario accion={anularElPago.bind(null, id, numero)} boton="Anular pago" className="fila">
                <label style={{ flex: "1 1 320px" }}>Motivo<input name="motivo" required /></label>
              </Formulario>
            ) : <p className="sub" style={{ margin: 0 }}>Este pago está en un período cerrado y no se puede anular.</p>}
          </Panel>
        </div>
      )}
      <div className="no-imprimir" style={{ display: "grid", gap: 14 }}>
        <DocumentosSoporte empresaId={id} entidad="pago" entidadId={c.id} retirables={false} puedeAdjuntar={puede(permisos, "adjuntar") && !c.anulado} />
        {puede(permisos, "auditoria") && (
          <Panel titulo="Historial de cambios">
            <HistorialRegistro empresaId={id} registroId={c.id} />
          </Panel>
        )}
        <p className="sub" style={{ margin: 0 }}>Registrado por {c.creado_por ?? "—"}.</p>
      </div>
      </div>
    </Pagina>
  );
}
