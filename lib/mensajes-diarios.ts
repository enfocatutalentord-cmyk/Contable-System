import { conEmpresa, db } from "./db.ts";
import { enviarConDetalle } from "./correo.ts";
import { leerDirecciones, parrafosDe, pdfFactura, plantillaCorreo, prepararCorreo, registrarCorreo } from "./correo-facturas.ts";
import { clientesDelMensaje, enviarAutomaticos, programacionesDe, programar } from "./mensajes-programados.ts";

// La tarea de cada mañana (rediseño, entrega 8): anota lo que toca hoy, manda por correo lo automático y, si «Envío de factura» está en
// automático, las facturas recién emitidas de la empresa que factura.

async function facturasAutomaticas(firmaId: string, hoy: string): Promise<number> {
  const p = (await programacionesDe(firmaId)).find((x) => x.activo && x.cuando === "al_emitir" && x.modo === "automatico" && x.medio === "correo");
  if (!p) return 0;
  const [f] = await db()<{ propia: string | null; usuario: string | null }[]>`
    SELECT f.empresa_propia_id AS propia, (SELECT usuario_id FROM miembros_firma WHERE firma_id = f.id AND administrador ORDER BY creado LIMIT 1) AS usuario
      FROM firmas f WHERE f.id = ${firmaId}`;
  if (!f?.propia || !f.usuario) return 0;
  const propia = f.propia;
  const grupo = p.grupo === "todos" ? null : new Set((await clientesDelMensaje(p)).filter((c) => c.enGrupo).map((c) => c.id));
  const excluidos = new Set((await db()<{ id: string }[]>`SELECT empresa_id AS id FROM mensaje_clientes WHERE plantilla_id = ${p.id} AND NOT incluido`).map((x) => x.id));
  // Solo las de los últimos tres días y desde que se activó: nunca el historial.
  const facturas = await db()<{ id: string; vinculada: string | null }[]>`
    SELECT x.id, c.empresa_vinculada_id AS vinculada FROM facturas x JOIN clientes c ON c.id = x.cliente_id AND c.empresa_id = x.empresa_id
     WHERE x.empresa_id = ${propia} AND x.estado = 'emitida' AND NOT x.anulada AND x.tipo_ncf NOT IN ('B04', 'E34')
       AND x.fecha BETWEEN greatest(${p.desde_fecha ?? hoy}::date, ${hoy}::date - 3) AND ${hoy}::date
       AND NOT EXISTS (SELECT 1 FROM correos_enviados e WHERE e.ref_id = x.id)
       AND NOT EXISTS (SELECT 1 FROM mensajes_enviados m WHERE m.ref_tipo = 'factura' AND m.ref_id = x.id)`;
  const plantilla = await plantillaCorreo(firmaId);
  let n = 0;
  for (const x of facturas) {
    if (x.vinculada && (excluidos.has(x.vinculada) || (grupo && !grupo.has(x.vinculada)))) continue;
    if (!x.vinculada && grupo) continue;
    try {
      await conEmpresa(propia, async (tx) => {
        const c = await prepararCorreo(tx, propia, x.id, plantilla); // una iguala sin verificar se detiene aquí
        const para = leerDirecciones(c.para);
        if (!Array.isArray(para)) return; // sin correo en la ficha: queda en pendientes de envío
        const pdf = await pdfFactura(tx, x.id, c.emisor, true);
        if (!pdf) return;
        const r = await enviarConDetalle({ para: para.join(", "), asunto: c.asunto, titulo: c.titulo, parrafos: parrafosDe(c.texto), remitente: "Empire Tax & Legal",
          responderA: c.emisor.correo, adjuntos: [pdf] });
        await registrarCorreo(tx, { empresaId: propia, facturaId: x.id, para: para.join(", "), responderA: c.emisor.correo, asunto: c.asunto, texto: c.texto,
          usuarioId: f.usuario!, error: r.ok ? null : r.error });
        if (r.ok) n++;
      });
    } catch (e) {
      console.error("No salió la factura automática", x.id, (e as Error).message);
    }
  }
  return n;
}

export async function mensajesDelDia(hoy: string) {
  const total = { programados: 0, enviados: 0, fallos: 0, facturas: 0 };
  for (const f of await db()<{ id: string }[]>`SELECT id FROM firmas WHERE suspendida_en IS NULL`) {
    try {
      total.programados += await programar(f.id, hoy);
      const r = await enviarAutomaticos(f.id, hoy, enviarConDetalle);
      total.enviados += r.enviados;
      total.fallos += r.fallos;
      total.facturas += await facturasAutomaticas(f.id, hoy);
    } catch (e) {
      console.error("Mensajes del día de la firma", f.id, e);
    }
  }
  return total;
}
