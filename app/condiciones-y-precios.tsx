import { CamposCondiciones } from "@/app/campos-condiciones";
import { Formulario } from "@/app/formulario";
import { guardarCondicionesFichaAccion } from "@/app/firma/precios-acciones";
import { Panel } from "@/app/ui/componentes";
import { EnviarWhatsApp } from "@/app/whatsapp";
import { conEmpresa } from "@/lib/db";
import { precioDeLista } from "@/lib/condiciones-precio";
import { CATEGORIAS } from "@/lib/ficha";
import { montoEn, nombrePeriodo, periodoDe, type CambioMonto } from "@/lib/igualas";
import { aCentavos, hoyISO, verFecha, verMonto } from "@/lib/montos";

// Todas las condiciones del cliente, en su ficha (ajustes del 11-dic, entrega 4). Llevan precios: solo la administración.
export async function CondicionesYPrecios({ firmaId, propiaId, empresaId, usaAplicacion, autoriza }: {
  firmaId: string; propiaId: string; empresaId: string; usaAplicacion: boolean; autoriza: boolean;
}) {
  const hoy = hoyISO(), mes = periodoDe(hoy);
  const d = await conEmpresa(propiaId, async (tx) => {
    const [c] = await tx<{ id: string; categoria: string | null; vigente: string | null; despues: string | null; hasta: string | null }[]>`
      SELECT id, categoria, categoria_vigente(clientes) AS vigente, categoria_despues AS despues, to_char(emprendedor_hasta, 'YYYY-MM-DD') AS hasta
        FROM clientes WHERE empresa_vinculada_id = ${empresaId}`;
    if (!c) return null;
    const [a] = await tx<{ id: string; servicio_id: string; monto: string; inicio: string; dia: number; dia_pago: number; incluidos: string[]; tarifa: string | null; tarifa_hasta: string | null; cambios: CambioMonto[] }[]>`
      SELECT id, servicio_id, monto::text, to_char(inicio, 'YYYY-MM-DD') AS inicio, dia_facturacion AS dia, dia_pago, servicios_incluidos AS incluidos,
             tarifa_especial::text AS tarifa, to_char(tarifa_hasta, 'YYYY-MM-DD') AS tarifa_hasta, cambios
        FROM acuerdos_cliente WHERE cliente_id = ${c.id} AND activo`;
    const [m] = await tx<{ monto: string }[]>`SELECT monto::text FROM mensualidades_sistema WHERE cliente_id = ${c.id} AND activa`;
    const servicios = await tx<{ id: string; nombre: string; precio: string }[]>`SELECT id, nombre, precio::text FROM servicios WHERE activo ORDER BY nombre`;
    const lista = a && c.vigente ? await precioDeLista(tx, a.servicio_id, c.vigente, hoy) : null;
    return { c, a: a ?? null, sistema: m?.monto ?? null, servicios: [...servicios], lista };
  });
  if (!d) return null;
  const { c, a } = d;
  const pactado = a ? montoEn(a, mes) : null;
  const bajo = pactado !== null && d.lista !== null && aCentavos(pactado) < aCentavos(d.lista);
  const cambio = a?.cambios.filter((x) => x.periodo > mes).sort((x, y) => x.periodo.localeCompare(y.periodo))[0];
  const emprendedor = c.categoria === "emprendedor" && c.hasta;
  const vivo = a?.tarifa_hasta && a.tarifa_hasta >= hoy;
  return (
    <Panel titulo="Condiciones y precios">
      {a ? (
        <p style={{ marginTop: 0 }}>
          Precio inicial RD${verMonto(a.monto)} · hoy RD${verMonto(pactado!)}{d.lista && <> · de lista RD${verMonto(d.lista)} ({CATEGORIAS[c.vigente as keyof typeof CATEGORIAS]})</>}
          {cambio && <> · desde {nombrePeriodo(cambio.periodo)} RD${verMonto(cambio.monto)}</>}
        </p>
      ) : <p className="sub" style={{ marginTop: 0 }}>Todavía no tiene iguala. Elige el servicio y la categoría: el precio sale de la lista.</p>}
      {emprendedor && c.hasta! >= hoy && <p className="ui-nota">Emprendedor hasta el {verFecha(c.hasta!)}; después pasa a {CATEGORIAS[c.despues as keyof typeof CATEGORIAS]}.</p>}
      {bajo && <p className="ui-nota aviso">El precio pactado está por debajo del precio de su categoría. Ajústalo o borra el campo para tomar el de la lista.</p>}
      {cambio && <EnviarWhatsApp empresaId={empresaId} clave="cambio_iguala" extra={{ mes: nombrePeriodo(cambio.periodo), monto: verMonto(cambio.monto) }} etiqueta="Avisarle el cambio de precio por WhatsApp" />}
      <Formulario key={`${pactado}${c.categoria}${a?.tarifa}`} accion={guardarCondicionesFichaAccion.bind(null, firmaId, empresaId)} boton="Guardar las condiciones">
        <CamposCondiciones hayPropia servicios={d.servicios} hoy={hoy} usaAplicacion={usaAplicacion} requerida autoriza={autoriza}
          v={{ servicio: a?.servicio_id, categoria: c.categoria, despues: c.despues, monto: pactado !== null && (d.lista === null || aCentavos(pactado) !== aCentavos(d.lista)) ? pactado : null, dia: a?.dia, inicio: a?.inicio, diaPago: a?.dia_pago,
            incluidos: a?.incluidos, descuento: vivo ? a!.tarifa : null, descuentoHasta: vivo ? a!.tarifa_hasta : null, sistema: d.sistema }} />
      </Formulario>
    </Panel>
  );
}
