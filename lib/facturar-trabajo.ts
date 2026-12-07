import { cargoDelCliente, conCargo } from "./cargo-aplicacion.ts";
import type { Tx } from "./db.ts";
import { aCentavos, deCentavos } from "./montos.ts";
import { precioPara, preciosVigentes } from "./precios.ts";
import { ErrorTrabajo } from "./trabajos.ts";
import { guardarBorradorFactura, type TipoFactura } from "./ventas.ts";

// La factura de un trabajo (la solicitud de un cliente): un borrador en la empresa propia, que después se revisa, se emite y se cobra en
// Contabilidad. La crea el botón «Crear la factura» y, sola, el momento en que el trabajo se marca entregado (pendiente del plan «Rediseño por
// menú»). Todo corre en una transacción de dos empresas (conEmpresas): `en` cambia la empresa activa.

type En = (empresaId: string) => Promise<unknown>;
export type DatosFactura = { empresaId: string; propiaId: string; solicitudId: string; usuarioId: string; hoy: string };

type Trabajo = {
  estado: string; servicio_id: string | null; servicio: string | null; descripcion: string; precio: string | null; factura_id: string | null;
  propuesta_id: string | null;
};
type Cliente = { id: string; categoria: string | null; rnc: string | null; ncf_predeterminado: TipoFactura | null; dias_credito: number; tipo_ingreso: string };
type Servicio = { id: string; nombre: string; precio: string; impuesto_id: string | null; impuesto_adicional_id: string | null; unidad_id: string | null };

// El trabajo queda bloqueado hasta el final de la transacción, para que dos clics no hagan dos facturas.
async function trabajoDe(tx: Tx, en: En, d: DatosFactura): Promise<Trabajo> {
  await en(d.empresaId);
  const [s] = await tx<Trabajo[]>`
    SELECT estado, servicio_id, servicio, descripcion, precio::text, factura_id, propuesta_id FROM solicitudes WHERE id = ${d.solicitudId} FOR UPDATE`;
  if (!s) throw new ErrorTrabajo("Ese trabajo no existe.");
  return s;
}

// Un borrador descartado ya no existe: ese trabajo se puede volver a facturar.
async function sigueLaFactura(tx: Tx, en: En, propiaId: string, facturaId: string) {
  await en(propiaId);
  return (await tx`SELECT 1 FROM facturas WHERE id = ${facturaId}`).length > 0;
}

async function precioDelTrabajo(tx: Tx, en: En, d: DatosFactura, s: Trabajo) {
  await en(d.propiaId);
  const [cliente] = await tx<Cliente[]>`
    SELECT id, categoria, rnc, ncf_predeterminado, dias_credito, tipo_ingreso FROM clientes WHERE empresa_vinculada_id = ${d.empresaId}`;
  if (!cliente) return null;
  const [servicio] = s.servicio_id ? await tx<Servicio[]>`
    SELECT id, nombre, precio::text, impuesto_id, impuesto_adicional_id, unidad_id FROM servicios WHERE id = ${s.servicio_id}` : [];
  // El precio de la lista lleva el cargo por la aplicación si el cliente la usa; el precio acordado se respeta tal cual.
  const deLista = s.precio === null && !!servicio;
  const base = s.precio ?? (servicio ? precioPara(servicio.precio, (await preciosVigentes(tx, d.hoy)).get(servicio.id), cliente.categoria).precio : "0.00");
  return { cliente, servicio: servicio as Servicio | undefined, deLista, base };
}

async function crearBorrador(tx: Tx, en: En, d: DatosFactura, s: Trabajo, p: NonNullable<Awaited<ReturnType<typeof precioDelTrabajo>>>): Promise<string> {
  const { cliente: c, servicio: sv, deLista, base } = p;
  if (aCentavos(base) <= 0n) throw new ErrorTrabajo("Escribe el precio del trabajo: el servicio no tiene precio en la lista.");
  await en(d.propiaId);
  const [itbis] = await tx<{ id: string }[]>`SELECT id FROM impuestos WHERE tipo = 'itbis' AND activo ORDER BY tasa DESC LIMIT 1`;
  const impuestoId = sv?.impuesto_id ?? itbis?.id;
  if (!impuestoId) throw new ErrorTrabajo("La empresa propia no tiene configurado el ITBIS.");
  const cargo = deLista ? await cargoDelCliente(tx, c.id) : null;
  const precio = cargo ? deCentavos(conCargo(aCentavos(base), cargo)) : base;
  const vence = new Date(Date.parse(`${d.hoy}T00:00:00Z`) + c.dias_credito * 86400000).toISOString().slice(0, 10);
  const facturaId = await guardarBorradorFactura(tx, {
    empresaId: d.propiaId, usuarioId: d.usuarioId, clienteId: c.id, tipo: c.ncf_predeterminado ?? (c.rnc ? "B01" : "B02"), fecha: d.hoy, vence,
    moneda: "DOP", tasa: 10000n, notas: `Trabajo: ${s.descripcion}`.slice(0, 500), tipoIngreso: c.tipo_ingreso, cargoAppPct: cargo,
    lineas: [{ servicioId: sv?.id ?? null, cantidad: 10000n, precio: aCentavos(precio), unidadId: sv?.unidad_id ?? null,
      impuestoIds: [impuestoId, ...(sv?.impuesto_adicional_id ? [sv.impuesto_adicional_id] : [])], descripcion: sv?.nombre ?? s.servicio ?? s.descripcion.slice(0, 200) }],
  });
  await en(d.empresaId);
  await tx`UPDATE solicitudes SET factura_id = ${facturaId}, facturado_en = now(), precio = COALESCE(precio, ${precio}) WHERE id = ${d.solicitudId}`;
  return facturaId;
}

// El botón «Crear la factura (borrador)».
export async function facturarSolicitud(tx: Tx, en: En, d: DatosFactura): Promise<string> {
  const s = await trabajoDe(tx, en, d);
  if (s.estado === "descartada") throw new ErrorTrabajo("Un trabajo descartado no se factura.");
  if (s.factura_id && (await sigueLaFactura(tx, en, d.propiaId, s.factura_id))) throw new ErrorTrabajo("Este trabajo ya tiene factura.");
  const p = await precioDelTrabajo(tx, en, d, s);
  if (!p) throw new ErrorTrabajo("Este cliente todavía no está en la facturación de la empresa propia.");
  return crearBorrador(tx, en, d, s, p);
}

// Lo que pasó con la factura al marcar el trabajo entregado, en palabras para quien lo entregó.
export const AL_ENTREGAR = {
  creada: "La factura quedó en borrador en Contabilidad: revísala y emítela.",
  ya: "Este trabajo ya tenía su factura.",
  propuesta_facturada: "Ya se facturó desde su propuesta: no se creó otra.",
  propuesta: "Viene de una propuesta: conviértela en factura desde Propuestas, para que salga al precio cotizado.",
  iguala: "El cliente tiene iguala, así que no se creó sola (puede ir incluido). Si se cobra aparte, pulsa «Crear la factura».",
  precio: "No se creó la factura porque falta el precio: escríbelo y pulsa «Crear la factura».",
  cliente: "No se creó la factura: el cliente todavía no está en la facturación de la empresa propia.",
  error: "El trabajo quedó entregado, pero la factura no se pudo crear. Inténtalo con «Crear la factura».",
} as const;
export type AlEntregar = keyof typeof AL_ENTREGAR;

// Sola, al entregar. Ante cualquier duda de que ya esté cobrado (iguala o propuesta) no crea nada y dice qué hacer.
export async function facturarAlEntregar(tx: Tx, en: En, d: DatosFactura): Promise<AlEntregar> {
  const s = await trabajoDe(tx, en, d);
  if (s.estado !== "entregada") throw new ErrorTrabajo("El trabajo no está entregado.");
  if (s.factura_id && (await sigueLaFactura(tx, en, d.propiaId, s.factura_id))) return "ya";
  if (s.propuesta_id) {
    await en(d.propiaId);
    const [pr] = await tx<{ factura_id: string | null; acuerdo_id: string | null }[]>`SELECT factura_id, acuerdo_id FROM propuestas WHERE id = ${s.propuesta_id}`;
    if (pr?.factura_id) {
      await en(d.empresaId);
      await tx`UPDATE solicitudes SET factura_id = ${pr.factura_id}, facturado_en = now() WHERE id = ${d.solicitudId}`;
      return "propuesta_facturada";
    }
    if (pr) return pr.acuerdo_id ? "iguala" : "propuesta";
  }
  const p = await precioDelTrabajo(tx, en, d, s);
  if (!p) return "cliente";
  await en(d.propiaId);
  // Solo cuenta la iguala de un cliente que sigue como fijo: al esporádico o por trabajo se le factura cada trabajo.
  if ((await tx`SELECT 1 FROM acuerdos_cliente a JOIN clientes c ON c.id = a.cliente_id
                 WHERE a.cliente_id = ${p.cliente.id} AND a.activo AND NOT COALESCE(c.tipo_cliente IN ('esporadico', 'por_trabajo'), false)`).length) return "iguala";
  if (aCentavos(p.base) <= 0n) return "precio";
  await crearBorrador(tx, en, d, s, p);
  return "creada";
}
