import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, Pagina, Vacio } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoEmpresa } from "@/lib/acceso";
import { listarCuentas } from "@/lib/cuentas";
import { conEmpresa } from "@/lib/db";
import { listarImpuestos, TIPOS_IMPUESTO, verPorcentaje, vigenciaTexto } from "@/lib/fiscal";
import { hoyISO, verFecha } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { llevaContabilidad } from "@/lib/reportes";
import { guardarImpuesto } from "../../fiscal-acciones";
import { CamposImpuesto } from "../campos";

export default async function Impuestos({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { permisos } = await accesoEmpresa(id);
  const { impuestos: todos, cuentas, contable } = await conEmpresa(id, async (tx) => ({
    impuestos: await listarImpuestos(tx), cuentas: await listarCuentas(tx), contable: await llevaContabilidad(tx),
  }));
  // A un cliente no se le llevan cuentas (entrega F) y los que maneja la firma no tienen selectivo al consumo.
  const impuestos = contable ? todos : todos.filter((i) => i.tipo !== "isc");
  const columnas = (contable ? 7 : 5) + (puede(permisos, "impuestos") ? 1 : 0);
  const nombreCuenta = new Map(cuentas.map((c) => [c.id, `${c.codigo} · ${c.nombre}`]));
  const editable = puede(permisos, "impuestos");
  const hoy = hoyISO();

  const vigentes = impuestos.filter((i) => i.activo && i.vigente_desde <= hoy && (!i.vigente_hasta || i.vigente_hasta >= hoy)).length;

  return (
    <Pagina
      migas={[{ texto: "Impuestos" }, { texto: contable ? "Impuestos" : "Tasas" }]}
      titulo={contable ? "Impuestos" : "Tasas de impuestos"}
      descripcion={`${contable ? "Las tasas que se usan en ventas y compras, cada una con sus cuentas contables." : "Qué impuesto lleva este cliente en sus ventas y compras: ITBIS 18 %, ITBIS 16 %, exento…"} Las facturas guardan la tasa que aplicaron, así que cambiar o cerrar una tasa no altera lo ya registrado.`}
    >
      <Cifras>
        <Cifra etiqueta="Vigentes" valor={vigentes} tono="ok" />
        <Cifra etiqueta="Otros (cerrados, futuros o inactivos)" valor={impuestos.length - vigentes} />
      </Cifras>
      {sp.guardado && <p className="ui-nota ok" style={{ marginBottom: 14 }}>Impuesto actualizado.</p>}
      <div className="ui-tabla">
        <table>
          <thead><tr><th>Nombre</th><th>Tipo</th><th className="num">Tasa</th>{contable && <><th>Cuenta en ventas</th><th>Cuenta en compras</th></>}<th>Vigencia</th><th>Estado</th>{editable && <th />}</tr></thead>
          <tbody>
            {impuestos.map((i) => {
              const vigente = i.activo && i.vigente_desde <= hoy && (!i.vigente_hasta || i.vigente_hasta >= hoy);
              return (
                <tr key={i.id} className={vigente ? undefined : "inactivo"}>
                  <td>{i.nombre}{i.nota && <div className="sub" style={{ margin: 0 }}>{i.nota}</div>}</td>
                  <td>{TIPOS_IMPUESTO[i.tipo]}</td>
                  <td className="num">{verPorcentaje(i.tasa)}</td>
                  {contable && <>
                    <td>{i.cuenta_ventas_id ? nombreCuenta.get(i.cuenta_ventas_id) : "—"}</td>
                    <td>{i.cuenta_compras_id ? nombreCuenta.get(i.cuenta_compras_id) : "—"}</td>
                  </>}
                  <td>{vigenciaTexto(i.vigente_desde, i.vigente_hasta, verFecha)}</td>
                  <td><Chip tono={vigente ? "ok" : i.vigente_desde > hoy && i.activo ? "info" : "neutro"}>{!i.activo ? "Inactivo" : vigente ? "Vigente" : i.vigente_desde > hoy ? "Futuro" : "Vencido"}</Chip></td>
                  {editable && <td className="num"><Link href={`/e/${id}/fiscal/impuestos/${i.id}`}>Editar</Link></td>}
                </tr>
              );
            })}
            {impuestos.length === 0 && <tr><td colSpan={columnas}><Vacio icono="documento" titulo="No hay impuestos configurados" /></td></tr>}
          </tbody>
        </table>
      </div>
      {editable && (
        <details className="ui-panel" style={{ marginTop: 14 }}>
          <summary><strong><Icono nombre="mas" /> Agregar impuesto</strong></summary>
          <div className="cuerpo">
            <Formulario accion={guardarImpuesto.bind(null, id, null)} boton="Agregar impuesto" className="">
              <CamposImpuesto cuentas={cuentas.filter((c) => c.de_detalle && c.activa)} sinCuentas={!contable} />
            </Formulario>
          </div>
        </details>
      )}
    </Pagina>
  );
}
