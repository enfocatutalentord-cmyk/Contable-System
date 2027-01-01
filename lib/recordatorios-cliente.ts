import { DIAS_RECORDATORIO } from "./alertas.ts";
import { enviarConDetalle, type Envio, type Resultado } from "./correo.ts";
import { conEmpresa, db } from "./db.ts";
import { sumarLaborables } from "./dias-laborables.ts";
import { armarTexto, correoDe, datosDe, registrarEnvio, type Ref } from "./mensajes-db.ts";

// Fase 2, entrega 13d: correo al cliente cuando le falta mandar información o documentos. Solo si la firma lo enciende.
export const MAXIMO_RECORDATORIOS = 3; // además del primer pedido
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

// Lo que ya se le pidió: se repite a los 3 días laborables del último mensaje, hasta 3 veces.
export const tocaRepetir = (d: { enviados: number; ultimo: string; hoy: string; feriados: Set<string> }) =>
  d.enviados > 0 && d.enviados <= MAXIMO_RECORDATORIOS && sumarLaborables(d.ultimo, DIAS_RECORDATORIO, d.feriados) <= d.hoy;

type Pedido = { ref: Ref; clave: string; enviados: number; ultimo: string };

export async function recordatoriosDelDia(firmaId: string, hoy: string, enviar: (d: Envio) => Promise<Resultado> = enviarConDetalle): Promise<{ enviados: number; fallos: number }> {
  const total = { enviados: 0, fallos: 0 };
  const [f] = await db()<{ activo: boolean; propia: string | null; usuario: string | null }[]>`
    SELECT recordar_pendientes AS activo, empresa_propia_id AS propia,
           (SELECT usuario_id FROM miembros_firma WHERE firma_id = f.id AND administrador ORDER BY creado LIMIT 1) AS usuario
      FROM firmas f WHERE f.id = ${firmaId}`;
  if (!f?.activo || !f.usuario) return total;
  const usuarioId = f.usuario;
  const feriados = new Set((await db()<{ f: string }[]>`SELECT to_char(fecha, 'YYYY-MM-DD') AS f FROM feriados WHERE firma_id = ${firmaId}`).map((r) => r.f));
  const plantillas = new Map((await db()<{ clave: string; nombre: string; texto: string }[]>`
    SELECT clave, nombre, texto FROM plantillas_mensaje WHERE firma_id = ${firmaId} AND clave IN ('requisitos_servicio', 'facturas_606')`).map((p) => [p.clave, p]));
  // Clientes fijos con 606 en su iguala: desde el día 10 y hasta que vence el 606 (día 15) se les piden las facturas del mes, una vez.
  const dia = Number(hoy.slice(8));
  const con606 = new Set(!f.propia || dia < 10 || dia > 15 ? [] : (await conEmpresa(f.propia, (tx) => tx<{ id: string }[]>`
    SELECT c.empresa_vinculada_id AS id FROM acuerdos_cliente a JOIN clientes c ON c.id = a.cliente_id
     WHERE a.activo AND c.empresa_vinculada_id IS NOT NULL AND '606_607_608' = ANY (a.servicios_incluidos)`)).map((r) => r.id));
  const clientes = await db()<{ id: string; fijo: boolean }[]>`
    SELECT id, tipo_cliente = 'iguala' AND estado_cliente <> 'prospecto' AS fijo FROM empresas
     WHERE firma_id = ${firmaId} AND activa AND NOT contabilidad_propia AND estado_cliente <> 'retirado'`;
  const mes = new Date(Date.UTC(Number(hoy.slice(0, 4)), Number(hoy.slice(5, 7)) - 2, 1));
  const mesDeclarado = `${MESES[mes.getUTCMonth()]} ${mes.getUTCFullYear()}`;

  for (const c of clientes) {
    const pedidos = await conEmpresa(c.id, async (tx) => {
      const filas = await tx<{ tipo: "pedido" | "pedido_tramite"; id: string; enviados: number; ultimo: string }[]>`
        SELECT m.ref_tipo AS tipo, m.ref_id AS id, count(*)::int AS enviados, to_char(max(m.enviado_en) AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM-DD') AS ultimo
          FROM mensajes_enviados m
         WHERE (m.ref_tipo = 'pedido_tramite'
                  AND EXISTS (SELECT 1 FROM tramites t WHERE t.id = m.ref_id AND t.estado = 'abierto')
                  AND EXISTS (SELECT 1 FROM requisitos_tramite r WHERE r.tramite_id = m.ref_id AND r.obligatorio AND r.estado = 'pendiente'))
            OR (m.ref_tipo = 'pedido'
                  AND EXISTS (SELECT 1 FROM solicitudes s WHERE s.id = m.ref_id AND s.estado NOT IN ('completada', 'entregada', 'descartada', 'cancelada'))
                  AND EXISTS (SELECT 1 FROM requisitos_solicitud r WHERE r.solicitud_id = m.ref_id AND r.obligatorio AND r.estado = 'pendiente'))
         GROUP BY m.ref_tipo, m.ref_id`;
      const lista: (Pedido | { ref: null; clave: string })[] = filas
        .filter((x) => tocaRepetir({ ...x, hoy, feriados }))
        .map((x) => ({ ref: { tipo: x.tipo, id: x.id }, clave: "requisitos_servicio", enviados: x.enviados, ultimo: x.ultimo }));
      if (c.fijo && con606.has(c.id)) {
        const [{ hay }] = await tx<{ hay: boolean }[]>`
          SELECT EXISTS (SELECT 1 FROM recepciones WHERE subido_en >= date_trunc('month', ${hoy}::date))
              OR EXISTS (SELECT 1 FROM facturas_subidas WHERE subido_en >= date_trunc('month', ${hoy}::date))
              OR EXISTS (SELECT 1 FROM mensajes_enviados WHERE clave = 'facturas_606' AND enviado_en >= date_trunc('month', ${hoy}::date)) AS hay`;
        if (!hay) lista.push({ ref: null, clave: "facturas_606" });
      }
      return lista;
    });
    for (const p of pedidos) {
      const plantilla = plantillas.get(p.clave);
      if (!plantilla) continue;
      try {
        const enviado = await conEmpresa(c.id, async (tx) => {
          const correo = await correoDe(tx, c.id, p.ref);
          if (!correo) return false; // sin correo en la ficha: queda el aviso en pantalla
          const preparado = await datosDe(tx, c.id, p.ref);
          const texto = armarTexto(plantilla.texto, preparado, null, p.ref ? {} : { mes: mesDeclarado });
          await registrarEnvio(tx, { empresaId: c.id, usuarioId, clave: p.clave, nombre: plantilla.nombre, texto, destino: "correo", telefono: null, correo, ref: p.ref, enlace: null, token: null });
          // Dentro de la misma operación: si el correo no sale, no queda como enviado y mañana se intenta otra vez.
          const r = await enviar({ para: correo, asunto: `${plantilla.nombre} · Empire Tax & Legal`, titulo: plantilla.nombre, parrafos: texto.split(/\n+/), remitente: "Empire Tax & Legal" });
          if (!r.ok) throw new Error(r.error);
          return true;
        });
        if (enviado) total.enviados++;
      } catch (e) {
        total.fallos++;
        console.error("No salió el recordatorio", c.id, p.clave, (e as Error).message);
      }
    }
  }
  return total;
}
