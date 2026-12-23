import Link from "next/link";
import { Descargar } from "@/app/descargar";
import { Cajas, Chip, Cifra, Cifras, Pagina, Vacio, type Tono } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoEmpresa } from "@/lib/acceso";
import { PestanasFacturacion } from "../facturacion-pestanas";
import { conEmpresa } from "@/lib/db";
import { consultaFiltros, estadoFactura, ESTADOS_FACTURA as ESTADOS, leerFiltrosDocumentos, listarFacturas, type FilaFactura } from "@/lib/listas";
import { verFecha, verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";

export const metadata = { title: "Facturas emitidas · Empire Tax & Legal" };

const TONO: Record<string, Tono> = { Borrador: "aviso", Abonada: "info", "Abonada y vencida": "peligro", Pagada: "ok", Vencida: "peligro", Pendiente: "info", Anulada: "neutro" };
const esNota = (f: FilaFactura) => f.tipo_ncf === "B04" || f.tipo_ncf === "E34";
const suma = (filas: FilaFactura[], campo: "total" | "saldo") => filas.reduce((s, f) => s + Number(f[campo] ?? 0), 0);

// Facturas emitidas: las cifras del mes arriba, filtros por estado y la lista. El borrador no tiene NCF; al emitirse lo toma.
export default async function Facturas({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ mes?: string; estado?: string; q?: string; servicio?: string; descartada?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { permisos, pestanas, empire } = await accesoEmpresa(id);
  const filtros = leerFiltrosDocumentos(sp, ESTADOS);
  const { mes, estado, q, hoy, servicio = "" } = filtros;
  const filtrando = estado !== "todas" || !!q || !!servicio;
  // Las cifras son del mes completo, con cualquier filtro de estado o búsqueda que haya puesto la persona.
  const [filas, delMes] = await conEmpresa(id, async (tx) => {
    const todas = await listarFacturas(tx, { ...filtros, estado: "todas", q: "", servicio: "" });
    return [filtrando ? await listarFacturas(tx, filtros) : todas, todas] as const;
  });
  // Para filtrar por servicio: los que alguna factura ha usado.
  const servicios = await conEmpresa(id, (tx) => tx<{ id: string; nombre: string }[]>`
    SELECT id, nombre FROM servicios s WHERE EXISTS (SELECT 1 FROM lineas_factura l WHERE l.servicio_id = s.id) ORDER BY nombre`);
  const vigentes = delMes.filter((f) => f.estado === "emitida" && !f.anulada && !esNota(f) && f.moneda === "DOP");
  const vencidas = vigentes.filter((f) => Number(f.saldo ?? 0) > 0 && f.vence < hoy);
  const borradores = delMes.filter((f) => f.estado === "borrador");
  const base = `/e/${id}/facturas`;
  const enlace = (cambios: Record<string, string>) => `${base}?${new URLSearchParams({ mes, estado, q, servicio, ...cambios })}`;

  return (
    <Pagina
      migas={[{ texto: "Facturación" }, { texto: "Reportes", href: `/e/${id}/facturas/reportes` }, { texto: "Facturas emitidas" }]}
      titulo="Facturas emitidas"
      descripcion="Facturas y notas de crédito. El borrador no tiene NCF: lo toma al emitirse."
      acciones={
        <>
          {puede(permisos, "exportar") && <Descargar href={`/e/${id}/exportar/facturas?${consultaFiltros(filtros)}`} />}
          {puede(permisos, "registrar") && <Link className="ui-boton primario" href={`/e/${id}/facturas/nueva`}><Icono nombre="mas" />Nueva factura</Link>}
        </>
      }
    >
      {empire && <PestanasFacturacion id={id} actual="reportes" pestanas={pestanas} />}
      {sp.descartada && <p className="exito" role="status">Borrador descartado. Queda constancia en el historial de cambios.</p>}

      <Cifras>
        <Cifra etiqueta="Facturado" valor={`RD$ ${verMonto(suma(vigentes, "total"))}`} nota={`${vigentes.length} ${vigentes.length === 1 ? "factura vigente" : "facturas vigentes"} en pesos`} tono="ok" />
        <Cifra etiqueta="Por cobrar" valor={`RD$ ${verMonto(suma(vigentes, "saldo"))}`} nota="Saldo de las vigentes" href={enlace({ estado: "pendientes" })} activa={estado === "pendientes"} />
        <Cifra etiqueta="Vencidas" valor={vencidas.length} nota={vencidas.length ? `RD$ ${verMonto(suma(vencidas, "saldo"))} sin cobrar` : "Nada vencido"} tono={vencidas.length ? "peligro" : "neutro"}
          href={enlace({ estado: "vencidas" })} activa={estado === "vencidas"} />
        <Cifra etiqueta="Borradores" valor={borradores.length} nota="Sin NCF todavía" tono={borradores.length ? "aviso" : "neutro"} href={enlace({ estado: "borradores" })} activa={estado === "borradores"} />
      </Cifras>

      <form className="ui-filtros" aria-label="Filtros">
        <label style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>Mes<input type="month" name="mes" defaultValue={mes} /></label>
        <input type="search" name="q" defaultValue={q} placeholder="Buscar por NCF o cliente" aria-label="Buscar por NCF o cliente" />
        {servicios.length > 0 && (
          <select name="servicio" defaultValue={servicio} aria-label="Servicio">
            <option value="">Todos los servicios</option>
            {servicios.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
          </select>
        )}
        <input type="hidden" name="estado" value={estado} />
        <button className="ui-boton"><Icono nombre="buscar" />Ver</button>
        <nav className="ui-pastillas" aria-label="Estado">
          {Object.entries(ESTADOS).map(([k, v]) => (
            <Link key={k} className="ui-pastilla" href={enlace({ estado: k })} aria-current={estado === k ? "true" : undefined}>{v}</Link>
          ))}
        </nav>
        <Link href={`${base}?mes=&estado=pendientes`}>Todas las pendientes de cualquier mes</Link>
      </form>

      {filas.length === 0 ? (
        <div className="ui-panel">
          <Vacio icono="factura" titulo={filtrando ? "Ningún comprobante cumple los filtros" : "No hay comprobantes en este mes"}
            texto={filtrando ? "Prueba con otro estado, otro mes o quita la búsqueda." : "Las facturas y notas que emitas aparecen aquí."}
            accion={filtrando ? <Link className="ui-boton chico" href={`${base}?mes=${mes}`}>Quitar filtros</Link>
              : puede(permisos, "registrar") ? <Link className="ui-boton chico primario" href={`/e/${id}/facturas/nueva`}>Nueva factura</Link> : undefined} />
        </div>
      ) : (
        <Cajas filas={filas} abierto={filtrando}
          grupo={(f) => f.estado === "borrador" ? "Borradores" : f.anulada ? "Anuladas" : esNota(f) ? "Notas de crédito" : Number(f.saldo ?? 0) > 0 ? "Por cobrar" : "Pagadas"}
          total={(parte) => `RD$ ${verMonto(parte.filter((f) => f.moneda === "DOP").reduce((a, f) => a + Number(f.total), 0))}`}>
          {(parte) => (
        <div className="ui-tabla">
          <table>
            <thead><tr><th>NCF</th><th>Fecha</th><th>Cliente</th><th>Vence</th><th className="num">Total</th><th className="num">Saldo</th><th>Estado</th></tr></thead>
            <tbody>
              {parte.map((f) => {
                const nota = esNota(f);
                const borrador = f.estado === "borrador";
                const texto = estadoFactura(f, hoy);
                const clave = texto.startsWith("Nota") ? "Nota" : texto;
                return (
                  <tr key={f.id} className={f.anulada ? "anulado" : undefined}>
                    <td><Link href={`/e/${id}/facturas/${f.id}`}><strong>{f.ncf ?? (f.tipo_ncf === "SC" ? "Borrador" : `Borrador ${f.tipo_ncf}`)}</strong></Link></td>
                    <td>{verFecha(f.fecha)}</td>
                    <td>{f.cliente}{f.rnc && <div className="sub" style={{ margin: 0, fontSize: "0.8rem" }}>{f.rnc}</div>}</td>
                    <td>{nota ? "" : verFecha(f.vence)}</td>
                    <td className="num">{f.moneda === "USD" && "US$ "}{verMonto(nota ? -Number(f.total) : f.total)}</td>
                    <td className="num">{nota || f.anulada || borrador ? "" : verMonto(f.saldo)}</td>
                    <td><Chip tono={TONO[clave] ?? "neutro"}>{texto}</Chip></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
          )}
        </Cajas>
      )}
    </Pagina>
  );
}
