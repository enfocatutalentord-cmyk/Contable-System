import { pdfBienvenida } from "@/lib/bienvenida";
import { enPartes } from "@/lib/descarga";
import { conEmpresa } from "@/lib/db";
import { aPdf } from "@/lib/exportar";
import { tablaEstadoCuenta } from "@/lib/estado-cuenta-cliente";
import { enlaceVigente } from "@/lib/mensajes-db";
import { hoyISO } from "@/lib/montos";
import { pdfDiagnostico } from "@/lib/pdf-diagnostico";
import { tablaFactura, tablaPropuesta } from "@/lib/pdf-documentos";
import { unirPdfs } from "@/lib/pdf-unir";
import { reporteDelCobro } from "@/lib/reporte-del-cobro";
import { tablaReporte, type DatosReporte } from "@/lib/reporte-mensual";
import { tablaProyeccion, type Proyeccion } from "@/lib/proyeccion";

// Descarga sin sesión desde el enlace seguro de WhatsApp (bloque 3c). El enlace vale 30 días y se puede retirar antes; solo se
// guarda su hash. Entrega un único documento: la factura, la propuesta o el PDF subido (como la notificación de pago).

const CABECERAS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };

function aviso(estado: number, texto: string) {
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Documento</title><style>body{font-family:system-ui,sans-serif;background:#F6F3EC;color:#1d1d1b;margin:0;padding:48px 16px}
main{max-width:480px;margin:auto;background:#fff;border-top:4px solid #B88A40;border-radius:8px;padding:24px}h1{color:#003D19;font-size:1.3rem;margin-top:0}</style>
</head><body><main><h1>No se puede abrir este documento</h1><p>${texto}</p></main></body></html>`;
  return new Response(html, { status: estado, headers: { ...CABECERAS, "Content-Type": "text/html; charset=utf-8" } });
}

// El reporte aprobado del mes que acompaña el cobro de la iguala (5c): se arma con los datos de la empresa del cliente.
async function pdfDelReporte(empresaId: string, reporteId: string) {
  return conEmpresa(empresaId, async (tx) => {
    const [r] = await tx<{ datos: DatosReporte | null; notas: string | null; incluir: string[] }[]>`
      SELECT datos, notas, incluir FROM reportes_mensuales WHERE id = ${reporteId} AND estado IN ('aprobado', 'enviado')`;
    if (!r?.datos) return null;
    const [{ nombre, rnc }] = await tx<{ nombre: string; rnc: string | null }[]>`SELECT nombre, rnc FROM empresas WHERE id = ${empresaId}`;
    const base = { empresa: nombre + (rnc ? ` · RNC ${rnc}` : ""), generado: `Descargado el ${new Date().toLocaleString("es-DO", { timeZone: "America/Santo_Domingo" })}` };
    return new Uint8Array(await aPdf(tablaReporte(r.datos, r.notas, base, r.incluir)));
  });
}

const nombreSeguro = (n: string) => n.normalize("NFD").replace(/[^A-Za-z0-9 ._-]/g, "").slice(0, 100) || "documento.pdf";

export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const e = await enlaceVigente(token);
  if (!e) return aviso(404, "El enlace venció, fue retirado o no existe. Pida que se lo envíen de nuevo.");
  if (e.tipo === "cronograma") return aviso(404, "Este enlace es del cronograma de un trámite: ábralo desde el mensaje que recibió.");
  // El reporte es de otra empresa: se arma antes de abrir la transacción de la que factura.
  const delCobro = e.tipo === "iguala" ? await reporteDelCobro(e.empresa_id, e.ref_id) : null;
  const reporte = delCobro ? await pdfDelReporte(delCobro.empresaId, delCobro.reporteId) : null;
  const bienvenida = e.tipo === "bienvenida" ? await pdfBienvenida(e.ref_id) : null;
  const archivo = e.tipo === "bienvenida" ? (bienvenida && { nombre: bienvenida.nombre, tipo: "application/pdf", datos: bienvenida.datos }) : await conEmpresa(e.empresa_id, async (tx) => {
    if (e.tipo === "documento") {
      const [d] = await tx<{ nombre: string; tipo: string; contenido: Buffer }[]>`
        SELECT nombre, tipo, contenido FROM documentos WHERE id = ${e.ref_id} AND NOT eliminado`;
      return d ? { nombre: d.nombre, tipo: d.tipo, datos: new Uint8Array(d.contenido) } : null;
    }
    if (e.tipo === "diagnostico") {
      const d = await pdfDiagnostico(tx, e.ref_id);
      return d ? { nombre: d.nombre, tipo: "application/pdf", datos: d.datos } : null;
    }
    const [{ nombre, rnc }] = await tx<{ nombre: string; rnc: string | null }[]>`SELECT nombre, rnc FROM empresas WHERE id = ${e.empresa_id}`;
    const ahora = new Date().toLocaleString("es-DO", { timeZone: "America/Santo_Domingo" });
    const base = { empresa: nombre + (rnc ? ` · RNC ${rnc}` : ""), generado: `Descargado el ${ahora}` };
    if (e.tipo === "proyeccion") {
      const [p] = await tx<{ datos: Proyeccion; notas: string | null; periodo: string }[]>`
        SELECT datos, notas, periodo FROM proyecciones_fiscales WHERE id = ${e.ref_id}`;
      return p ? { nombre: `proyeccion-${p.periodo}.pdf`, tipo: "application/pdf", datos: new Uint8Array(await aPdf(tablaProyeccion(p.datos, p.notas, base))) } : null;
    }
    if (e.tipo === "reporte") {
      const [r] = await tx<{ datos: DatosReporte | null; notas: string | null; periodo: string; incluir: string[] }[]>`
        SELECT datos, notas, periodo, incluir FROM reportes_mensuales WHERE id = ${e.ref_id} AND estado IN ('aprobado', 'enviado')`;
      return r?.datos ? { nombre: `reporte-${r.periodo}.pdf`, tipo: "application/pdf", datos: new Uint8Array(await aPdf(tablaReporte(r.datos, r.notas, base, r.incluir))) } : null;
    }
    if (e.tipo === "iguala") {
      // El cobro de la iguala: la factura y, detrás, lo que el cliente tiene pendiente hoy.
      const factura = await tablaFactura(tx, e.ref_id, base);
      if (!factura) return null;
      const [{ cliente_id }] = await tx<{ cliente_id: string }[]>`SELECT cliente_id FROM facturas WHERE id = ${e.ref_id}`;
      const estado = await tablaEstadoCuenta(tx, cliente_id, hoyISO(), base);
      const partes = [new Uint8Array(await aPdf(factura[1]))];
      if (estado) partes.push(new Uint8Array(await aPdf(estado)));
      if (reporte) partes.push(reporte);
      return { nombre: `${factura[0]}-y-estado-de-cuenta${reporte ? "-y-reporte" : ""}.pdf`, tipo: "application/pdf", datos: new Uint8Array(await unirPdfs(partes)) };
    }
    const armado = e.tipo === "factura" ? await tablaFactura(tx, e.ref_id, base) : await tablaPropuesta(tx, e.ref_id, base);
    return armado ? { nombre: `${armado[0]}.pdf`, tipo: "application/pdf", datos: new Uint8Array(await aPdf(armado[1])) } : null;
  });
  if (!archivo) return aviso(404, "El documento ya no está disponible. Pida que se lo envíen de nuevo.");
  return new Response(enPartes(new Uint8Array(archivo.datos)), {
    headers: { ...CABECERAS, "Content-Type": archivo.tipo, "Content-Disposition": `inline; filename="${nombreSeguro(archivo.nombre)}"` },
  });
}
