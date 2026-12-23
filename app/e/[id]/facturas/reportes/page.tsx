import Link from "next/link";
import { Cifra, Cifras, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { ColumnasPorMes } from "@/app/ui/graficas";
import { RangoFechas } from "@/app/ui/rango-fechas";
import { CATEGORIAS, TIPOS_CLIENTE } from "@/lib/ficha";
import { puede } from "@/lib/permisos";
import { puedeVer } from "@/lib/pestanas";
import { REPORTES_FACTURACION } from "@/lib/reportes-facturacion";
import { PestanasFacturacion } from "../../facturacion-pestanas";
import { consultaReporte } from "./consulta";

export const metadata = { title: "Reportes de facturación · Empire Tax & Legal" };

// Sin fechas que elegir: son lo que hay hoy.
const DE_HOY = ["anticipos", "promesas"];

export default async function ReportesFacturacion({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { id } = await params;
  const r = await consultaReporte(id, await searchParams);
  const base = `/e/${id}/facturas/reportes`;
  const ve = (p: string) => puedeVer(r.pestanas, p);
  // Los que ya tenían su pantalla se abren desde aquí.
  const otros: [string, string, string, string, string][] = [
    ["Ventas", "Facturas emitidas", "Todas, con su estado y su cobro", `/e/${id}/facturas`, "/facturas"],
    ["Cobros", "Cuentas por cobrar por antigüedad", "0–30, 31–60, 61–90 y más", `/e/${id}/cxc`, "/cxc"],
    ["Cobros", "Estado de cuenta del cliente", "Facturas, pagos y saldo, en PDF", `/e/${id}/cxc/estado`, "/cxc"],
    ["Cobros", "Pagos recibidos", "Un pago por línea, con su recibo", `/e/${id}/cobros`, "/cobros"],
    ["Igualas", "Igualas del mes", "Lo que toca facturar y cobrar", `/e/${id}/igualas`, "/igualas"],
    ["Propuestas", "Propuestas y cotizaciones", "Enviadas, aceptadas y vencidas", `/e/${id}/propuestas`, "/propuestas"],
  ];
  const tarjetas = (grupo: string) => [
    ...otros.filter(([g, , , , p]) => g === grupo && ve(p)).map(([, nombre, nota, href]) => ({ nombre, nota, href })),
    ...REPORTES_FACTURACION.filter((x) => x.grupo === grupo).map((x) => ({ nombre: x.nombre, nota: x.nota, href: `${base}?ver=${x.clave}` })),
  ];
  const { reporte, resultado, filtro } = r;
  const consulta = reporte ? new URLSearchParams({ ver: reporte.clave, ...filtro }).toString() : "";

  return (
    <Pagina
      migas={[{ texto: "Facturación" }, { texto: "Reportes", href: base }, ...(reporte ? [{ texto: reporte.nombre }] : [])]}
      titulo={reporte ? reporte.nombre : "Reportes de facturación"}
      acciones={reporte && puede(r.permisos, "exportar") ? <>
        <a className="ui-boton" href={`${base}/archivo?${consulta}&formato=excel`}>Excel</a>
        <a className="ui-boton" href={`${base}/archivo?${consulta}&formato=pdf`} target="_blank" rel="noreferrer">PDF</a>
      </> : undefined}
    >
      <PestanasFacturacion id={id} actual="reportes" pestanas={r.pestanas} />
      {!reporte || !resultado ? (
        ["Ventas", "Cobros", "Igualas", "Propuestas"].map((grupo) => tarjetas(grupo).length > 0 && (
          <section key={grupo} style={{ marginBottom: 16 }}>
            <h2 style={{ margin: "0 0 8px", fontSize: "1.05rem" }}>{grupo}</h2>
            <div className="ui-tarjetas">
              {tarjetas(grupo).map((t) => <Link key={t.href} className="ui-tarjeta" href={t.href}><strong>{t.nombre}</strong><span className="sub">{t.nota}</span></Link>)}
            </div>
          </section>
        ))
      ) : (
        <>
          <form className="ui-filtros" aria-label="Filtros" style={{ alignItems: "flex-end" }}>
            <input type="hidden" name="ver" value={reporte.clave} />
            {!DE_HOY.includes(reporte.clave) && <RangoFechas desde={filtro.desde} hasta={filtro.hasta} />}
            <label>Cliente
              <select name="cliente" defaultValue={filtro.cliente}><option value="">Todos</option>{r.clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select>
            </label>
            {!DE_HOY.includes(reporte.clave) && (
              <>
                <label>Tipo
                  <select name="tipo" defaultValue={filtro.tipo}><option value="">Todos</option>{Object.entries(TIPOS_CLIENTE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                </label>
                <label>Categoría
                  <select name="categoria" defaultValue={filtro.categoria}><option value="">Todas</option>{Object.entries(CATEGORIAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                </label>
              </>
            )}
            <button className="ui-boton">Ver</button>
          </form>
          <Cifras>{resultado.totales.map((t) => <Cifra key={t.etiqueta} etiqueta={t.etiqueta} valor={t.valor} />)}</Cifras>
          {resultado.meses && resultado.meses.length > 1 && (
            <Panel titulo="Mes a mes">
              <ColumnasPorMes nombres={["Vendido", "Año anterior", "Cambio"]} puntos={resultado.meses.map((m) => ({
                clave: m.mes, corto: m.mes.slice(5), largo: m.mes, ingresos: m.actual > 0n ? m.actual : 0n, gastos: m.anterior > 0n ? m.anterior : 0n,
                marcado: false, href: `${base}?${new URLSearchParams({ ...filtro, ver: "clientes", desde: `${m.mes}-01`, hasta: `${m.mes}-31` > r.hoy ? r.hoy : `${m.mes}-28` })}`,
              }))} />
            </Panel>
          )}
          {resultado.filas.length === 0 ? <div className="ui-panel"><Vacio icono="documento" titulo="No hay nada en este reporte" /></div> : (
            <div className="ui-tabla">
              <table>
                <thead><tr>{resultado.columnas.map((c) => <th key={c.titulo} className={c.num ? "num" : undefined}>{c.titulo}</th>)}</tr></thead>
                <tbody>{resultado.filas.map((f, i) => <tr key={i}>{f.map((v, j) => <td key={j} className={resultado.columnas[j].num ? "num" : undefined}>{v || "—"}</td>)}</tr>)}</tbody>
              </table>
            </div>
          )}
        </>
      )}
    </Pagina>
  );
}
