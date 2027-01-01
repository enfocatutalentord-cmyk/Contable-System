import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Pagina, Panel } from "@/app/ui/componentes";
import { accesoFirma } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { categoriasDe, sembrarCategorias } from "@/lib/presupuesto";
import { cuentasDePresupuesto } from "@/lib/presupuesto-metas";
import { cuentasParaSalida } from "@/lib/salidas";
import { agregarTipoMetaAccion, cambiarCategoriaAccion, crearCuentasAccion, eliminarCategoriaAccion, quitarCategoriaAccion, reanudarCategoriaAccion } from "../../../../presupuesto-acciones";
import { Partidas } from "../formularios";

export const metadata = { title: "Configuración del presupuesto · Empire Tax & Legal" };

// Fase 2, entrega 3: las listas que se crean una vez y después se eligen en las demás pantallas: tipos de gasto, proveedores y tipos de meta.
export default async function ConfiguracionPresupuesto({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const { firma } = await accesoFirma(fid, true, true);
  const empresaId = firma.empresa_propia_id;
  const migas = [{ texto: "Contabilidad" }, { texto: "Presupuesto", href: `/firma/${fid}/empire/presupuesto` }, { texto: "Configuración del presupuesto" }];
  if (!empresaId) {
    return (
      <Pagina migas={migas} titulo="Configuración del presupuesto">
        <p className="ui-nota aviso">Primero elige la empresa que factura en <Link href={`/firma/${fid}/contabilidad`}>Contabilidad</Link>: el presupuesto es el de esa empresa.</p>
      </Pagina>
    );
  }
  const d = await conEmpresa(empresaId, async (tx) => {
    await sembrarCategorias(tx, empresaId);
    return {
      gastos: await categoriasDe(tx, "oficina", false), metas: await categoriasDe(tx, "meta", false),
      opciones: await cuentasParaSalida(tx), suplidores: (await cuentasDePresupuesto(tx)).suplidores,
    };
  });
  const sinCuenta = d.gastos.filter((c) => c.activa && !c.cuentaId);
  const tiposActivos = d.metas.filter((c) => c.activa);

  return (
    <Pagina migas={migas} titulo="Configuración del presupuesto"
      descripcion="Las listas que se crean una vez y después se eligen en las demás pantallas. Toca un cuadrito para verlo.">
      <div className="ui-pila">
        <Panel id="gastos" titulo="Tipos de gasto" total={d.gastos.filter((c) => c.activa).length}>
          <p className="sub">Alquiler, luz, nómina, combustible… Cada tipo dice a qué cuenta va, si es fijo, variable o anual, si lleva comprobante, si va al 606 y sus proveedores de siempre.</p>
          {sinCuenta.length > 0 && (
            <div style={{ marginBottom: 18 }}>
              <Formulario accion={crearCuentasAccion.bind(null, fid)} boton={sinCuenta.length === 1 ? "Crearle su cuenta" : "Crearles su cuenta"} className="fila">
                <p className="ui-nota aviso" style={{ flex: "1 1 100%", margin: 0 }}>
                  {sinCuenta.length === 1 ? "Este gasto todavía no tiene" : "Estos gastos todavía no tienen"} cuenta contable: {sinCuenta.map((c) => c.nombre).join(", ")}.
                </p>
              </Formulario>
            </div>
          )}
          <Partidas fid={fid} tipo="oficina" partidas={d.gastos} cuentas={d.opciones.gastos} suplidores={d.suplidores} ejemplo="Ej.: Agua y café" />
        </Panel>

        <Panel titulo="Proveedores" total={d.suplidores.length}>
          <p className="sub">A quién le compra y le paga Empire. Se crean una vez y se eligen al registrar una factura o un gasto fijo.</p>
          <p><Link className="ui-boton primario" href={`/e/${empresaId}/proveedores`}>Crear o cambiar proveedores</Link></p>
          <ul className="ui-partidas">{d.suplidores.map((s) => <li key={s.id} className="ui-partida-fija"><span>{s.nombre}</span></li>)}</ul>
        </Panel>

        <Panel id="tipos-meta" titulo="Tipos de meta" total={tiposActivos.length}>
          <p className="sub">Para clasificar las metas de ahorro. Las metas se crean en «Ahorro y metas».</p>
          <Formulario accion={agregarTipoMetaAccion.bind(null, fid)} boton="Agregar tipo" className="fila">
            <label style={{ flex: "1 1 240px" }}>Nombre del tipo nuevo<input name="nombre" required maxLength={40} /></label>
          </Formulario>
          <ul className="ui-partidas">
            {d.metas.map((m) => (
              <li key={m.id}>
                <details>
                  <summary><span><strong>{m.nombre}</strong></span>{!m.activa && <span className="sub">Pausado</span>}</summary>
                  <div className="fila" style={{ alignItems: "flex-end" }}>
                    <Formulario accion={cambiarCategoriaAccion.bind(null, fid, m.id)} boton="Guardar" className="fila">
                      <label>Nombre<input name="nombre" defaultValue={m.nombre} required maxLength={40} /></label>
                    </Formulario>
                    <Formulario accion={(m.activa ? quitarCategoriaAccion : reanudarCategoriaAccion).bind(null, fid, m.id)} boton={m.activa ? "Pausar" : "Reanudar"} className="fila boton-chico"><></></Formulario>
                    <Formulario accion={eliminarCategoriaAccion.bind(null, fid, m.id)} boton="Eliminar" className="fila boton-chico"><></></Formulario>
                  </div>
                </details>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </Pagina>
  );
}
