import { accesoFirma } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { aPdf, aXlsx, type Tabla } from "@/lib/exportar";
import { clientesDeFirma } from "@/lib/firma";
import { hoyISO, verFecha } from "@/lib/montos";
import { clientesDeLaFacturacion, leerConsulta, nombreTipoCliente, SIN_TIPO } from "@/lib/negocio";
import { ingresosConRentabilidad, reporteDescuentos, reporteGastos, reporteResumen, tablaDescuentos, tablaGastos, tablaIngresos, tablaResumen } from "@/lib/negocio-reportes";
import { reporteClientes, reporteCobros, reporteOrigen, tablaClientes, tablaCobros, tablaOrigen } from "@/lib/negocio-clientes";
import { esReporteEquipo, reporteEquipo, REPORTES_EQUIPO, tablaEquipo } from "@/lib/negocio-equipo";
import { empresasSuspendidas } from "@/lib/suspensiones";

// Los reportes del negocio en Excel o PDF, con el mismo período y filtros de la pantalla. Solo quien ve el negocio.
export async function GET(req: Request, { params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const { firma, usuario } = await accesoFirma(fid, true, true);
  const propia = firma.empresa_propia_id;
  if (!propia) return new Response("Primero elige la empresa que factura en Contabilidad.", { status: 409 });
  const reporte = (["resumen", "gastos", "ingresos", "descuentos", "cobros", "clientes", "origen"] as const).find((r) => r === sp.r)
    ?? (esReporteEquipo(sp.r ?? "") ? (sp.r as keyof typeof REPORTES_EQUIPO) : null);
  if (!reporte) return new Response("Ese reporte no existe.", { status: 404 });
  const hoy = hoyISO();
  const { periodo, filtro } = leerConsulta(sp, hoy);
  const conFiltro = reporte !== "resumen" && reporte !== "gastos";

  const { empresa, cliente } = await conEmpresa(propia, async (tx) => {
    const [e] = await tx<{ nombre: string; rnc: string | null }[]>`SELECT nombre, rnc FROM empresas WHERE id = ${propia}`;
    return {
      empresa: e.nombre + (e.rnc ? ` · RNC ${e.rnc}` : ""),
      cliente: conFiltro && filtro.clienteId ? (await clientesDeLaFacturacion(tx)).find((c) => c.id === filtro.clienteId)?.nombre : undefined,
    };
  });
  const filtros = conFiltro ? [cliente, filtro.tipoCliente ? `Clientes: ${nombreTipoCliente(filtro.tipoCliente === SIN_TIPO ? null : filtro.tipoCliente)}` : null].filter(Boolean) : [];
  const encabezado = {
    empresa,
    detalle: [`Del ${verFecha(periodo.desde)} al ${verFecha(periodo.hasta)}`, ...filtros].join(" · "),
    generado: `Generado por ${usuario.nombre} el ${new Date().toLocaleString("es-DO", { timeZone: "America/Santo_Domingo" })}`,
  };

  let tabla: Tabla;
  if (esReporteEquipo(reporte)) {
    const facturacion = await conEmpresa(propia, async (tx) => [...await clientesDeLaFacturacion(tx)]);
    const v = await reporteEquipo(reporte, { firmaId: fid, propiaId: propia, periodo, filtro, hoy, facturacion, empresas: await clientesDeFirma(fid, usuario.id, true, true) });
    tabla = tablaEquipo(reporte, v, encabezado);
  } else if (reporte === "ingresos") {
    const r = await ingresosConRentabilidad({ firmaId: fid, propiaId: propia, periodo, filtro, empresas: await clientesDeFirma(fid, usuario.id, true, true) });
    tabla = tablaIngresos(r, encabezado, r.rentabilidad);
  } else if (reporte === "cobros" || reporte === "clientes" || reporte === "origen") {
    const empresas = await clientesDeFirma(fid, usuario.id, true, true);
    if (reporte === "clientes") {
      const facturacion = await conEmpresa(propia, async (tx) => [...await clientesDeLaFacturacion(tx)]);
      tabla = tablaClientes(await reporteClientes({ periodo, filtro, empresas, suspendidas: await empresasSuspendidas(fid), facturacion }), encabezado);
    } else {
      const activas = new Set(empresas.filter((c) => !c.propia && c.activa && c.estado_cliente !== "retirado" && c.estado_cliente !== "prospecto").map((c) => c.id));
      tabla = await conEmpresa(propia, async (tx) =>
        reporte === "cobros" ? tablaCobros(await reporteCobros(tx, periodo, filtro, hoy, activas), encabezado)
          : tablaOrigen(await reporteOrigen(tx, periodo, filtro, empresas), encabezado));
    }
  } else {
    tabla = await conEmpresa(propia, async (tx) =>
      reporte === "resumen" ? tablaResumen(await reporteResumen(tx, periodo), encabezado)
        : reporte === "gastos" ? tablaGastos(await reporteGastos(tx, periodo, hoy), encabezado)
          : tablaDescuentos(await reporteDescuentos(tx, periodo, filtro), encabezado));
  }

  const pdf = sp.formato === "pdf";
  const datos = new Uint8Array(pdf ? await aPdf(tabla) : await aXlsx(tabla));
  return new Response(datos, {
    headers: {
      "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store",
      "Content-Type": pdf ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `${pdf ? "inline" : "attachment"}; filename="negocio-${reporte}-${periodo.tipo}-${periodo.desde.slice(0, 7)}.${pdf ? "pdf" : "xlsx"}"`,
    },
  });
}
