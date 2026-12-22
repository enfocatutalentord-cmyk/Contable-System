import Link from "next/link";
import { notFound } from "next/navigation";
import { CamposCondiciones } from "@/app/campos-condiciones";
import { Formulario } from "@/app/formulario";
import { Pagina, Panel } from "@/app/ui/componentes";
import { accesoFirma, esUuid } from "@/lib/acceso";
import { tieneIgualaActiva } from "@/lib/condiciones";
import { conEmpresa, db } from "@/lib/db";
import { TIPOS_CLIENTE } from "@/lib/ficha";
import { hoyISO } from "@/lib/montos";
import { pasarAFijoAccion } from "../../../../fijo-acciones";

export const metadata = { title: "Pasar a fijo · Empire Tax & Legal" };

export default async function PasarAFijo({ params }: { params: Promise<{ fid: string; eid: string }> }) {
  const { fid, eid } = await params;
  const { firma } = await accesoFirma(fid);
  if (!esUuid(eid)) notFound();
  const [c] = await db()<{ nombre: string; tipo_cliente: string | null; usa_aplicacion: boolean }[]>`
    SELECT nombre, tipo_cliente, usa_aplicacion FROM empresas WHERE id = ${eid} AND firma_id = ${fid} AND NOT contabilidad_propia`;
  if (!c) notFound();
  const propia = firma.empresa_propia_id;
  const yaTieneIguala = await tieneIgualaActiva(propia, eid);
  const servicios = propia && !yaTieneIguala ? await conEmpresa(propia, (tx) => tx<{ id: string; nombre: string; precio: string }[]>`
    SELECT id, nombre, precio::text FROM servicios WHERE activo AND NOT pago_sistema ORDER BY nombre`) : [];
  const volver = `/e/${eid}/empresa?seccion=relacion`;
  return (
    <Pagina
      migas={[{ texto: "Clientes", href: `/firma/${fid}/clientes` }, { texto: "Pasar a fijo" }]}
      titulo={`Pasar a fijo: ${c.nombre}`}
      aLaVista
      descripcion={`Hoy está como «${c.tipo_cliente ? TIPOS_CLIENTE[c.tipo_cliente] : "sin tipo"}». Solo los clientes fijos generan la factura de la iguala cada mes.`}
    >
      <div style={{ maxWidth: 900 }}>
        <Panel>
          {!propia ? (
            <p>Primero elige la empresa que factura, en <Link href={`/firma/${fid}/contabilidad`}>Contabilidad</Link>.</p>
          ) : yaTieneIguala && c.tipo_cliente === "iguala" ? (
            <p>Ya es cliente fijo y tiene su iguala. Se ve y se cambia en <Link href={`/e/${propia}/igualas`}>Igualas</Link>.</p>
          ) : (
            <Formulario accion={pasarAFijoAccion.bind(null, fid, eid)} boton="Pasar a fijo" className="">
              {yaTieneIguala
                ? <p style={{ marginTop: 0 }}>Ya tiene una iguala activa, pero no se le factura porque no está como fijo. Al pasarlo a fijo vuelve a facturarse con las mismas condiciones.</p>
                : <CamposCondiciones hayPropia servicios={servicios} hoy={hoyISO()} usaAplicacion={c.usa_aplicacion} requerida />}
            </Formulario>
          )}
          <p style={{ marginBottom: 0 }}><Link href={volver}>Volver al cliente</Link></p>
        </Panel>
      </div>
    </Pagina>
  );
}
