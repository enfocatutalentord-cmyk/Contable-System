import Link from "next/link";
import { Pagina } from "@/app/ui/componentes";
import { CampoRnc } from "@/app/campo-rnc";
import { Formulario } from "@/app/formulario";
import { exigirPermiso, misFirmas } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { deudaPorCliente } from "@/lib/cxc";
import { hoyISO, verMonto } from "@/lib/montos";
import { puedeVer } from "@/lib/pestanas";
import { puede } from "@/lib/permisos";
import { crearClienteParaFacturar, guardarFactura } from "../../ventas-acciones";
import { PestanasFacturacion } from "../../facturacion-pestanas";
import { datosFormulario } from "../datos-formulario";
import { FormularioFactura, type InicialFactura } from "./formulario-factura";

export default async function NuevaFactura({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ cliente?: string }> }) {
  const { id } = await params;
  const { cliente: elegido } = await searchParams;
  const { empresa, permisos, usuario, empire, autorizaDescuentos, pestanas } = await exigirPermiso(id, "registrar");
  const hoy = hoyISO();
  const { datos, emisor, saldos } = await conEmpresa(id, async (tx) => ({
    datos: await datosFormulario(tx, hoy),
    emisor: (await tx<{ nombre: string; rnc: string | null; direccion: string | null }[]>`SELECT nombre, rnc, direccion FROM empresas WHERE id = ${id}`)[0],
    saldos: Object.fromEntries((await deudaPorCliente(tx, hoy)).map((d) => [d.clienteId, verMonto(d.saldo)])) as Record<string, string>,
  }));
  // En Empire se puede crear al cliente en el momento (3c), con el permiso «Crear clientes».
  const crea = !!empire && !!(await misFirmas(usuario.id)).find((f) => f.id === empresa.firma_id)?.crear_clientes;
  // Recién creado: el formulario llega con él elegido y con sus valores.
  const c = datos.clientes.find((x) => x.id === elegido);
  const vence = new Date(`${hoy}T00:00:00Z`);
  vence.setUTCDate(vence.getUTCDate() + (c?.dias_credito ?? 0));
  const inicial: InicialFactura | undefined = c ? {
    cliente: c.id, tipo: c.ncf_predeterminado ?? "SC", fecha: hoy, vence: vence.toISOString().slice(0, 10),
    moneda: "DOP", tasa: "", notas: "", lineas: [], tipoIngreso: c.tipo_ingreso,
  } : undefined;
  return (
    <Pagina
      migas={[{ texto: "Facturación" }, { texto: "Facturas emitidas", href: `/e/${id}/facturas` }, { texto: "Nueva factura" }]}
      titulo="Nueva factura"
      descripcion={<>
        Los impuestos salen de la configuración de este cliente, según la fecha de la factura.
        {empresa.requiere_aprobacion && <> En esta empresa las facturas las emite otra persona: guárdala como borrador.</>}
        {datos.clientes.length === 0 && !crea && <> Primero <Link href={`/e/${id}/clientes`}>crea un cliente</Link>.</>}
      </>}
    >
      {empire && <PestanasFacturacion id={id} actual="nueva" pestanas={pestanas} />}
      {crea && (
        <details className="ui-panel" style={{ marginBottom: 14 }}>
          <summary><strong>El cliente no está en la lista</strong> · crearlo ahora</summary>
          <div className="cuerpo">
            <Formulario accion={crearClienteParaFacturar.bind(null, id)} boton="Crear y facturarle" className="fila">
              <label style={{ flex: "2 1 220px" }}>Nombre del cliente<input name="cliente_nombre" required maxLength={200} /></label>
              <CampoRnc etiqueta="RNC o cédula (si lo tiene)" name="cliente_rnc" llena={{ nombre: "cliente_nombre" }} estilo={{ flex: "1 1 220px" }} />
            </Formulario>
          </div>
        </details>
      )}
      <FormularioFactura key={inicial?.cliente ?? "nueva"} accion={guardarFactura.bind(null, id, null)} {...datos} hoy={hoy} inicial={inicial}
        empire={!!empire} autoriza={!!autorizaDescuentos} emisor={emisor} saldos={saldos} empresaId={id}
        cobra={puede(permisos, "contabilizar") && puedeVer(pestanas, "/cobros") && puedeVer(pestanas, "/cxc")}
        puedeEmitir={puede(permisos, "contabilizar") && !empresa.requiere_aprobacion} />
    </Pagina>
  );
}
