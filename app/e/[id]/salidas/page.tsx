import Link from "next/link";
import { Descargar } from "@/app/descargar";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoEmpresa } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { listarUnidades } from "@/lib/empresa-propia";
import { hoyISO, verFecha, verMonto } from "@/lib/montos";
import { puedeOPide } from "@/lib/permisos";
import { categoriasDe, categoriasPresupuesto, sembrarCategorias } from "@/lib/presupuesto";
import { listarDeudas, listarMetas } from "@/lib/presupuesto-metas";
import { esEmpresaPropia } from "@/lib/propia";
import { fechaValida, primerDiaMes, ultimoDiaMes } from "@/lib/reportes";
import { puedeSubirPresupuesto } from "@/lib/regla-presupuesto";
import { cuentasParaSalida, esTipoSalida, listarSalidas, TIPOS_SALIDA, totalesPorTipo, type TipoSalida } from "@/lib/salidas";
import { anularSalidaAccion, registrarSalidaAccion } from "../socia-acciones";
import { FormularioSalida } from "./formulario-salida";

export const metadata = { title: "Registrar salidas · Empire Tax & Legal" };

const siguienteDia = (f: string) => { const d = new Date(`${f}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };
const MIGAS = [{ texto: "Contabilidad" }, { texto: "Registrar salidas" }];

// Registrar salidas (bloque 7a, Documento maestro sección 3): cada pago de la empresa propia a la cuenta que le toca.
export default async function Salidas({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { empresa, permisos, conAprobacion, autorizaDescuentos } = await accesoEmpresa(id);
  if (!(await esEmpresaPropia(id))) {
    return (
      <Pagina migas={MIGAS} titulo="Registrar salidas">
        <p className="ui-nota aviso">Las salidas y la cuenta de la socia son de la empresa propia de la firma. Elígela en «Empresas Empire › Empresa propia de la firma».</p>
      </Pagina>
    );
  }
  const hoy = hoyISO();
  const desde = fechaValida(sp.desde) ? sp.desde : primerDiaMes(hoy);
  const hasta = fechaValida(sp.hasta) ? sp.hasta : ultimoDiaMes(hoy);
  const tipo = sp.tipo && esTipoSalida(sp.tipo) ? sp.tipo : null;
  const { cuentas, unidades, categorias, oficina, metas, deudas, salidas } = await conEmpresa(id, async (tx) => {
    await sembrarCategorias(tx, id);
    return {
      cuentas: await cuentasParaSalida(tx), unidades: await listarUnidades(tx), categorias: await categoriasPresupuesto(tx), oficina: await categoriasDe(tx, "oficina"),
      metas: await listarMetas(tx, hoy), deudas: await listarDeudas(tx, hoy), salidas: await listarSalidas(tx, desde, hasta, tipo),
    };
  });
  const categoriasPersonal = categorias.personal;
  const categoriasOficina = oficina.map((c) => ({ nombre: c.nombre, cuentaId: c.cuentaId }));
  const totales = totalesPorTipo(salidas);
  const conTotal = (Object.keys(TIPOS_SALIDA) as TipoSalida[]).filter((k) => totales[k] > 0n);
  const registra = puedeOPide(permisos, conAprobacion, "contabilizar");
  const anula = puedeOPide(permisos, conAprobacion, "revertir");
  const filtros = `desde=${desde}&hasta=${hasta}${tipo ? `&tipo=${tipo}` : ""}`;

  return (
    <Pagina
      migas={MIGAS}
      titulo="Registrar salidas"
      descripcion={<>Cada salida de dinero de {empresa.nombre} va a la cuenta que le toca para que la contabilidad quede cuadrada. Un gasto personal de la socia no es de Empire ni entra al presupuesto: si salió de una cuenta de Empire, va a su cuenta corriente.</>}
      acciones={<Link className="ui-boton" href={`/e/${id}/socia`}>Cuenta de la socia</Link>}
    >
      <div className="ui-pila">
        {cuentas.socias.length === 0 && (
          <p className="ui-nota aviso">No hay «Cuenta corriente – socia» en el catálogo. Registra a la socia en Ficha de la empresa › Socios y vuelve a preparar
            la empresa propia en Empresas Empire.</p>
        )}
        {registra && (
          <Panel titulo="Nueva salida">
            <FormularioSalida subir={await conEmpresa(id, (tx) => puedeSubirPresupuesto(tx, autorizaDescuentos))} accion={registrarSalidaAccion.bind(null, id)} tipos={Object.entries(TIPOS_SALIDA) as [TipoSalida, { nombre: string; efecto: string }][]}
              efectivo={cuentas.efectivo} gastos={cuentas.gastos} socias={cuentas.socias} unidades={unidades} categorias={categoriasPersonal} categoriasOficina={categoriasOficina}
              metas={metas.filter((m) => m.activa).map((m) => ({ id: m.id, nombre: m.nombre, cuentaId: m.cuentaId }))}
              deudas={deudas.filter((x) => x.activa && x.deNegocio).map((x) => ({ id: x.id, acreedor: x.acreedor, prestamo: x.cuentaPrestamo, interes: x.cuentaInteres }))}
              hoy={empresa.fecha_bloqueo && empresa.fecha_bloqueo >= hoy ? siguienteDia(empresa.fecha_bloqueo) : hoy}
              minimo={empresa.fecha_bloqueo ? siguienteDia(empresa.fecha_bloqueo) : undefined} />
          </Panel>
        )}

        <Panel titulo="Salidas registradas" total={salidas.length} abierto={!!(sp.desde || sp.hasta || sp.tipo)} acciones={<Descargar href={`/e/${id}/exportar/salidas?${filtros}`} />}>
          <form className="ui-filtros" style={{ alignItems: "flex-end" }}>
            <label>Desde<input type="date" name="desde" defaultValue={desde} /></label>
            <label>Hasta<input type="date" name="hasta" defaultValue={hasta} /></label>
            <label>Tipo
              <select name="tipo" defaultValue={tipo ?? ""}>
                <option value="">Todos</option>
                {Object.entries(TIPOS_SALIDA).map(([k, t]) => <option key={k} value={k}>{t.nombre}</option>)}
              </select>
            </label>
            <button className="ui-boton">Ver</button>
          </form>
          {conTotal.length > 0 && (
            <Cifras>
              {conTotal.map((k) => <Cifra key={k} etiqueta={TIPOS_SALIDA[k].nombre} valor={`RD$${verMonto(totales[k])}`} />)}
            </Cifras>
          )}
          {salidas.length === 0 ? (
            <Vacio icono="documento" titulo="Sin salidas en el período" texto="Cambia las fechas o el tipo para ver otras." />
          ) : (
            <div className="ui-tabla">
              <table>
                <thead><tr><th>N.º</th><th>Fecha</th><th>Tipo</th><th>Detalle</th><th>Sale de</th><th>Va a</th><th className="num">Monto</th><th>Asiento</th>{anula && <th />}</tr></thead>
                <tbody>
                  {salidas.map((s) => (
                    <tr key={s.id} style={s.anulada ? { opacity: 0.6 } : undefined}>
                      <td>{s.numero}</td>
                      <td>{verFecha(s.fecha)}</td>
                      <td>{TIPOS_SALIDA[s.tipo].nombre}</td>
                      <td>{[s.categoria, s.acreedor, s.descripcion].filter(Boolean).join(" · ")}{s.anulada && <><br /><Chip tono="peligro">Anulada</Chip> <span className="sub">{s.motivo_anulacion}</span></>}</td>
                      <td>{s.origen}</td>
                      <td>{s.destino}</td>
                      <td className="num">{verMonto(s.monto)}</td>
                      <td><Link href={`/e/${id}/asientos/${s.asiento_id}`}>{s.asiento ? `n.º ${s.asiento}` : "Ver"}</Link></td>
                      {anula && (
                        <td>
                          {!s.anulada && (
                            <details>
                              <summary>Anular</summary>
                              <Formulario accion={anularSalidaAccion.bind(null, id, s.id)} boton="Anular la salida" className="fila">
                                <label>Motivo<input name="motivo" required minLength={3} maxLength={300} /></label>
                              </Formulario>
                            </details>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </Pagina>
  );
}
