import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, Pagina, Vacio } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoEmpresa } from "@/lib/acceso";
import { listarCuentas } from "@/lib/cuentas";
import { conEmpresa } from "@/lib/db";
import { CODIGOS_606, CONCEPTOS_IR17, listarRetenciones, verPorcentaje, vigenciaTexto } from "@/lib/fiscal";
import { hoyISO, verFecha } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { llevaContabilidad } from "@/lib/reportes";
import { guardarRetencion } from "../../fiscal-acciones";
import { CamposRetencion } from "../campos";

export default async function Retenciones({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { permisos } = await accesoEmpresa(id);
  const { retenciones, cuentas, contable } = await conEmpresa(id, async (tx) => ({
    retenciones: await listarRetenciones(tx), cuentas: await listarCuentas(tx), contable: await llevaContabilidad(tx),
  }));
  const nombreCuenta = new Map(cuentas.map((c) => [c.id, `${c.codigo} · ${c.nombre}`]));
  const editable = puede(permisos, "impuestos");
  const hoy = hoyISO();

  const vigentes = retenciones.filter((r) => r.activo && r.vigente_desde <= hoy && (!r.vigente_hasta || r.vigente_hasta >= hoy)).length;
  const sinIr17 = retenciones.filter((r) => r.impuesto === "isr" && !r.codigo_ir17).length;

  return (
    <Pagina
      migas={[{ texto: "Impuestos" }, { texto: "Retenciones" }]}
      titulo="Retenciones"
      descripcion="Las de ITBIS se calculan sobre el ITBIS facturado; las de ISR, sobre el monto sin impuestos. Cada una sirve en los dos sentidos: cuando un cliente nos retiene y cuando retenemos a un proveedor."
    >
      <Cifras>
        <Cifra etiqueta="Vigentes" valor={vigentes} tono="ok" />
        <Cifra etiqueta="Otras (cerradas, futuras o inactivas)" valor={retenciones.length - vigentes} />
        <Cifra etiqueta="ISR sin concepto del IR-17" valor={sinIr17} tono={sinIr17 ? "peligro" : "neutro"} />
      </Cifras>
      <p className="ui-nota aviso" style={{ marginBottom: 14 }}>
        Las tasas cambian con las normas (por ejemplo, la Ley 30-26 subió desde julio de 2026 la retención por honorarios a personas
        físicas). Confirma con el contador de la firma las que aplican a este cliente antes de usarlas.
      </p>
      {sp.guardado && <p className="ui-nota ok" style={{ marginBottom: 14 }}>Retención actualizada.</p>}
      <div className="ui-tabla">
        <table>
          <thead><tr><th>Nombre</th><th>Impuesto</th><th className="num">Tasa</th><th>606</th><th>IR-17</th>{contable && <><th>Cuando nos retienen</th><th>Cuando retenemos</th></>}<th>Vigencia</th><th>Estado</th>{editable && <th />}</tr></thead>
          <tbody>
            {retenciones.map((r) => {
              const vigente = r.activo && r.vigente_desde <= hoy && (!r.vigente_hasta || r.vigente_hasta >= hoy);
              return (
                <tr key={r.id} className={vigente ? undefined : "inactivo"}>
                  <td>{r.nombre}{r.nota && <div className="sub" style={{ margin: 0 }}>{r.nota}</div>}</td>
                  <td>{r.impuesto.toUpperCase()}</td>
                  <td className="num">{verPorcentaje(r.tasa)}</td>
                  <td title={r.codigo_606 ? CODIGOS_606[r.codigo_606] : undefined}>{r.codigo_606 ?? "—"}</td>
                  <td title={r.codigo_ir17 ? CONCEPTOS_IR17[r.codigo_ir17 - 1][0] : undefined}
                    className={r.impuesto === "isr" && !r.codigo_ir17 ? "error" : undefined}>{r.impuesto === "isr" ? r.codigo_ir17 ?? "Falta" : "—"}</td>
                  {contable && <>
                    <td>{nombreCuenta.get(r.cuenta_por_terceros_id)}</td>
                    <td>{nombreCuenta.get(r.cuenta_a_terceros_id)}</td>
                  </>}
                  <td>{vigenciaTexto(r.vigente_desde, r.vigente_hasta, verFecha)}</td>
                  <td><Chip tono={vigente ? "ok" : r.vigente_desde > hoy && r.activo ? "info" : "neutro"}>{!r.activo ? "Inactiva" : vigente ? "Vigente" : r.vigente_desde > hoy ? "Futura" : "Vencida"}</Chip></td>
                  {editable && <td className="num"><Link href={`/e/${id}/fiscal/retenciones/${r.id}`}>Editar</Link></td>}
                </tr>
              );
            })}
            {retenciones.length === 0 && <tr><td colSpan={(contable ? 9 : 7) + (editable ? 1 : 0)}><Vacio icono="documento" titulo="No hay retenciones configuradas" /></td></tr>}
          </tbody>
        </table>
      </div>
      {editable && (
        <details className="ui-panel" style={{ marginTop: 14 }}>
          <summary><strong><Icono nombre="mas" /> Agregar retención</strong></summary>
          <div className="cuerpo">
            <Formulario accion={guardarRetencion.bind(null, id, null)} boton="Agregar retención" className="">
              <CamposRetencion cuentas={cuentas.filter((c) => c.de_detalle && c.activa)} sinCuentas={!contable} />
            </Formulario>
          </div>
        </details>
      )}
    </Pagina>
  );
}
