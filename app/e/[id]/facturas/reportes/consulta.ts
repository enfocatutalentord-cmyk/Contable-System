import { notFound } from "next/navigation";
import { accesoEmpresa } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { CATEGORIAS, TIPOS_CLIENTE } from "@/lib/ficha";
import { hoyISO } from "@/lib/montos";
import { REPORTES_FACTURACION, reporteFacturacion, type FiltroReporte } from "@/lib/reportes-facturacion";

const esDia = (s: string | undefined) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

// El reporte pedido en la dirección, con sus filtros leídos con cuidado.
export async function consultaReporte(id: string, sp: Record<string, string | undefined>) {
  const acceso = await accesoEmpresa(id);
  if (!acceso.empire) notFound();
  const hoy = hoyISO();
  const reporte = REPORTES_FACTURACION.find((r) => r.clave === sp.ver) ?? null;
  const filtro: FiltroReporte = {
    desde: esDia(sp.desde) ? sp.desde! : `${hoy.slice(0, 4)}-01-01`, hasta: esDia(sp.hasta) ? sp.hasta! : hoy,
    cliente: /^[0-9a-f-]{36}$/i.test(sp.cliente ?? "") ? sp.cliente! : "",
    tipo: sp.tipo && sp.tipo in TIPOS_CLIENTE ? sp.tipo : "", categoria: sp.categoria && sp.categoria in CATEGORIAS ? sp.categoria : "",
  };
  const { resultado, clientes } = await conEmpresa(id, async (tx) => ({
    resultado: reporte ? await reporteFacturacion(tx, reporte.clave, filtro, hoy) : null,
    clientes: await tx<{ id: string; nombre: string }[]>`SELECT id, nombre FROM clientes WHERE empresa_id = empresa_actual() ORDER BY nombre`,
  }));
  return { ...acceso, hoy, reporte, filtro, resultado, clientes };
}
