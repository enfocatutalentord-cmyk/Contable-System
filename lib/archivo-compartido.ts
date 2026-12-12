import { pdfBienvenida } from "./bienvenida";
import { conEmpresa } from "./db";
import { aPdf } from "./exportar";
import { tablaEstadoCuenta } from "./estado-cuenta-cliente";
import { hoyISO } from "./montos";
import { pdfDiagnostico } from "./pdf-diagnostico";
import { tablaFactura, tablaPropuesta } from "./pdf-documentos";
import { unirPdfs } from "./pdf-unir";
import { reporteDelCobro } from "./reporte-del-cobro";
import { tablaReporte, type DatosReporte } from "./reporte-mensual";
import { tablaProyeccion, type Proyeccion } from "./proyeccion";

// El PDF (o archivo) que corresponde a un documento compartido: lo usan el enlace seguro y «Enviar el PDF», que manda el archivo en sí.
export type Compartible = { tipo: "factura" | "iguala" | "propuesta" | "documento" | "reporte" | "proyeccion" | "diagnostico" | "cronograma" | "bienvenida"; empresaId: string; refId: string };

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

export const nombreSeguro = (n: string) => n.normalize("NFD").replace(/[^A-Za-z0-9 ._-]/g, "").slice(0, 100) || "documento.pdf";

export async function armarArchivo(e: Compartible): Promise<{ nombre: string; tipo: string; datos: Uint8Array } | null> {
  // El reporte es de otra empresa: se arma antes de abrir la transacción de la que factura.
  const delCobro = e.tipo === "iguala" ? await reporteDelCobro(e.empresaId, e.refId) : null;
  const reporte = delCobro ? await pdfDelReporte(delCobro.empresaId, delCobro.reporteId) : null;
  const bienvenida = e.tipo === "bienvenida" ? await pdfBienvenida(e.refId) : null;
  const archivo = e.tipo === "bienvenida" ? (bienvenida && { nombre: bienvenida.nombre, tipo: "application/pdf", datos: bienvenida.datos }) : await conEmpresa(e.empresaId, async (tx) => {
    if (e.tipo === "documento") {
      const [d] = await tx<{ nombre: string; tipo: string; contenido: Buffer }[]>`
        SELECT nombre, tipo, contenido FROM documentos WHERE id = ${e.refId} AND NOT eliminado`;
      return d ? { nombre: d.nombre, tipo: d.tipo, datos: new Uint8Array(d.contenido) } : null;
    }
    if (e.tipo === "diagnostico") {
      const d = await pdfDiagnostico(tx, e.refId);
      return d ? { nombre: d.nombre, tipo: "application/pdf", datos: d.datos } : null;
    }
    const [{ nombre, rnc }] = await tx<{ nombre: string; rnc: string | null }[]>`SELECT nombre, rnc FROM empresas WHERE id = ${e.empresaId}`;
    const ahora = new Date().toLocaleString("es-DO", { timeZone: "America/Santo_Domingo" });
    const base = { empresa: nombre + (rnc ? ` · RNC ${rnc}` : ""), generado: `Descargado el ${ahora}` };
    if (e.tipo === "proyeccion") {
      const [p] = await tx<{ datos: Proyeccion; notas: string | null; periodo: string }[]>`
        SELECT datos, notas, periodo FROM proyecciones_fiscales WHERE id = ${e.refId}`;
      return p ? { nombre: `proyeccion-${p.periodo}.pdf`, tipo: "application/pdf", datos: new Uint8Array(await aPdf(tablaProyeccion(p.datos, p.notas, base))) } : null;
    }
    if (e.tipo === "reporte") {
      const [r] = await tx<{ datos: DatosReporte | null; notas: string | null; periodo: string; incluir: string[] }[]>`
        SELECT datos, notas, periodo, incluir FROM reportes_mensuales WHERE id = ${e.refId} AND estado IN ('aprobado', 'enviado')`;
      return r?.datos ? { nombre: `reporte-${r.periodo}.pdf`, tipo: "application/pdf", datos: new Uint8Array(await aPdf(tablaReporte(r.datos, r.notas, base, r.incluir))) } : null;
    }
    if (e.tipo === "iguala") {
      // El cobro de la iguala: la factura y, detrás, lo que el cliente tiene pendiente hoy.
      const factura = await tablaFactura(tx, e.refId, base);
      if (!factura) return null;
      const [{ cliente_id }] = await tx<{ cliente_id: string }[]>`SELECT cliente_id FROM facturas WHERE id = ${e.refId}`;
      const estado = await tablaEstadoCuenta(tx, cliente_id, hoyISO(), base);
      const partes = [new Uint8Array(await aPdf(factura[1]))];
      if (estado) partes.push(new Uint8Array(await aPdf(estado)));
      if (reporte) partes.push(reporte);
      return { nombre: `${factura[0]}-y-estado-de-cuenta${reporte ? "-y-reporte" : ""}.pdf`, tipo: "application/pdf", datos: new Uint8Array(await unirPdfs(partes)) };
    }
    const armado = e.tipo === "factura" ? await tablaFactura(tx, e.refId, base) : await tablaPropuesta(tx, e.refId, base);
    return armado ? { nombre: `${armado[0]}.pdf`, tipo: "application/pdf", datos: new Uint8Array(await aPdf(armado[1])) } : null;
  });
  return archivo || null;
}
