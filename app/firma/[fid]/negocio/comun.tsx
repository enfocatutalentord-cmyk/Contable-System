import Link from "next/link";
import { Pagina } from "@/app/ui/componentes";
import { accesoFirma } from "@/lib/acceso";
import { TIPOS_CLIENTE } from "@/lib/ficha";
import { hoyISO, verMonto } from "@/lib/montos";
import {
  aConsulta, cambio, leerConsulta, moverPeriodo, periodoDe, SIN_TIPO, TIPOS_PERIODO, type Consulta, type Filtro, type PeriodoNegocio, type TipoPeriodo,
} from "@/lib/negocio";

// Lo que comparten las pantallas de «Reportes del negocio»: quién entra, las pestañas, el período, los filtros y las descargas.

export const REPORTES = {
  resumen: ["", "Resumen"], gastos: ["/gastos", "Ingresos y gastos"], ingresos: ["/ingresos", "Ingresos"], descuentos: ["/descuentos", "Descuentos"],
  cobros: ["/cobros", "Cobros"], clientes: ["/clientes", "Clientes"], origen: ["/origen", "Cómo llegan"],
  solicitudes: ["/solicitudes", "Solicitudes y trámites"], agenda: ["/mi-agenda", "Mi agenda"], mensajes: ["/mensajes", "Mensajes"], impuestos: ["/impuestos", "Impuestos"],
  trabajo: ["/trabajo", "Por cliente"],
} as const;
export type Reporte = keyof typeof REPORTES;

// Solo quien ve el negocio: administradora de la firma sin la marca «sin negocio».
export async function entrarAlNegocio(fid: string, q: Consulta) {
  const { firma, usuario } = await accesoFirma(fid, true, true);
  const hoy = hoyISO();
  return { usuario, hoy, propia: firma.empresa_propia_id, ...leerConsulta(q, hoy) };
}

export function SinEmpresa({ fid }: { fid: string }) {
  return (
    <Pagina migas={[{ texto: "Contabilidad" }, { texto: "Reportes", href: `/firma/${fid}/empire/reportes` }]} titulo="Reportes del negocio">
      <p className="ui-nota aviso">Primero elige la empresa que factura en <Link href={`/firma/${fid}/contabilidad`}>Contabilidad</Link>: estos reportes son los de esa empresa.</p>
    </Pagina>
  );
}

export const rd = (c: bigint) => `RD$${verMonto(c)}`;

// «+12.5 % contra el mes anterior · -3.0 % contra el mismo mes del año pasado»
export const comparado = (ahora: bigint, antes: { texto: string; monto: bigint }[]) =>
  antes.map((a) => { const c = cambio(ahora, a.monto); return c ? `${c.texto} contra ${a.texto}` : `Sin datos del ${a.texto.replace(/^el /, "")}`; }).join(" · ");

export function MarcoNegocio({ fid, actual, periodo, filtro, hoy, descripcion, opciones, children }: {
  fid: string; actual: Reporte; periodo: PeriodoNegocio; filtro: Filtro; hoy: string; descripcion: string;
  opciones?: { id: string; nombre: string }[]; // con ellas, la pantalla se puede filtrar por cliente y por tipo de cliente
  children: React.ReactNode;
}) {
  const base = `/firma/${fid}/negocio`;
  const aqui = (p: PeriodoNegocio, f: Filtro = filtro) => `${base}${REPORTES[actual][0]}?${aConsulta(p, f)}`;
  const descarga = (formato: "xlsx" | "pdf") => `${base}/archivo?r=${actual}&formato=${formato}&${aConsulta(periodo, filtro)}`;
  const filtrado = !!(filtro.clienteId || filtro.tipoCliente);
  return (
    <Pagina
      migas={[{ texto: "Contabilidad" }, { texto: "Reportes", href: `/firma/${fid}/empire/reportes` }, { texto: REPORTES[actual][1] }]}
      titulo={actual === "resumen" ? "Resumen del negocio" : REPORTES[actual][1]}
      descripcion={descripcion}
      acciones={<><a className="ui-boton chico" href={descarga("xlsx")}>Excel</a><a className="ui-boton chico" href={descarga("pdf")} target="_blank" rel="noreferrer">PDF</a></>}
    >
      <nav className="ui-pestanas" aria-label="Reportes">
        {(Object.keys(REPORTES) as Reporte[]).map((r) => (
          <Link key={r} href={`${base}${REPORTES[r][0]}?${aConsulta(periodo, filtro)}`} aria-current={r === actual ? "page" : undefined}>{REPORTES[r][1]}</Link>
        ))}
      </nav>

      <nav className="ui-filtros" aria-label="Período">
        {(Object.keys(TIPOS_PERIODO) as TipoPeriodo[]).map((t) => (
          <Link key={t} className={`ui-boton chico${periodo.tipo === t ? " primario" : ""}`} href={aqui(periodoDe(t, periodo.ancla))} aria-current={periodo.tipo === t ? "true" : undefined}>{TIPOS_PERIODO[t]}</Link>
        ))}
        <span aria-hidden="true" style={{ width: 6 }} />
        <Link className="ui-boton chico" href={aqui(moverPeriodo(periodo, -1))} aria-label="Período anterior">←</Link>
        <strong style={{ textTransform: "capitalize" }}>{periodo.nombre}</strong>
        <Link className="ui-boton chico" href={aqui(moverPeriodo(periodo, 1))} aria-label="Período siguiente">→</Link>
      </nav>

      {opciones && (
        <form method="get" className="ui-filtros">
          <input type="hidden" name="p" value={periodo.tipo} />
          <input type="hidden" name="m" value={periodo.ancla} />
          <label>Cliente
            <select name="cliente" defaultValue={filtro.clienteId ?? ""} key={`c${filtro.clienteId}`}>
              <option value="">Todos</option>
              {opciones.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
          </label>
          <label>Tipo de cliente
            <select name="tipo" defaultValue={filtro.tipoCliente ?? ""} key={`t${filtro.tipoCliente}`}>
              <option value="">Todos</option>
              {Object.entries(TIPOS_CLIENTE).map(([v, n]) => <option key={v} value={v}>{n}</option>)}
              <option value={SIN_TIPO}>Sin tipo</option>
            </select>
          </label>
          <button className="ui-boton chico" type="submit">Filtrar</button>
          {filtrado && <Link className="ui-boton chico" href={aqui(periodo, { clienteId: null, tipoCliente: null })}>Quitar filtros</Link>}
        </form>
      )}

      {periodo.desde <= hoy && hoy < periodo.hasta && <p className="sub">Este período todavía no termina: las cifras son lo que va hasta hoy y se comparan con períodos completos.</p>}

      <div className="ui-pila gf-reporte">{children}</div>
    </Pagina>
  );
}
