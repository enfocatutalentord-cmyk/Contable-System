import { BotonesLista } from "@/app/botones-lista";
import Link from "next/link";
import { CampoRnc } from "@/app/campo-rnc";
import { Formulario } from "@/app/formulario";
import { Cajas, Chip, Pagina, Vacio } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoEmpresa } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { CATEGORIAS } from "@/lib/ficha";
import { verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { listarRetenciones, TIPOS_INGRESO } from "@/lib/fiscal";
import { usaRetenciones } from "@/lib/uso-retenciones";
import { TIPOS_IDENTIFICACION } from "@/lib/permisos";
import { NOMBRE_NCF, TIPOS_FACTURA } from "@/lib/ventas";
import { guardarCliente } from "../ventas-acciones";

type Cliente = { id: string; nombre: string; rnc: string | null; tipo_identificacion: string | null; ncf_predeterminado: string | null; tipo_ingreso: string; retenciones: string[]; email: string | null; telefono: string | null; direccion: string | null; dias_credito: number; activo: boolean; saldo: string; categoria: string | null; empresa_vinculada_id: string | null };

export const metadata = { title: "Clientes y contactos · Empire Tax & Legal" };

export default async function Clientes({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ editar?: string; q?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { permisos, empire } = await accesoEmpresa(id);
  const q = (sp.q ?? "").trim();
  const { clientes, retenciones, retiene } = await conEmpresa(id, async (tx) => ({
    retiene: await usaRetenciones(tx, id, !!empire),
    retenciones: (await listarRetenciones(tx)).filter((r) => r.activo),
    clientes: await tx<Cliente[]>`
    SELECT c.*, COALESCE((SELECT sum(s.saldo * f.tasa) FROM saldos_factura s JOIN facturas f ON f.id = s.factura_id
                           WHERE f.cliente_id = c.id AND NOT f.anulada), 0)::numeric(18,2)::text AS saldo
      FROM clientes c
     WHERE ${q} = '' OR c.nombre ILIKE ${"%" + q + "%"} OR c.rnc = ${q.replace(/-/g, "")}
     ORDER BY c.activo DESC, c.nombre`,
  }));
  const nombreRetencion = new Map(retenciones.map((r) => [r.id, r.nombre]));
  const editable = puede(permisos, "registrar");
  const enEdicion = editable ? clientes.find((c) => c.id === sp.editar) : undefined;

  return (
    <Pagina
      migas={[{ texto: "Facturación" }, { texto: "Clientes y contactos" }]}
      titulo="Clientes y contactos"
      acciones={<BotonesLista tipo="clientes" destino={id} importar={editable ? `/e/${id}/clientes/importar` : null} />}
      descripcion={"Personas y empresas a las que les facturas. Para crédito fiscal (B01), régimen especial (B14) y gubernamental (B15) el cliente necesita RNC o cédula." + (retiene ? " Las retenciones habituales se sugieren al registrar sus cobros." : "")}
    >
      {editable && (
        <details className="ui-panel" style={{ marginBottom: 14 }} key={enEdicion?.id ?? "nuevo"} open={!!enEdicion || (clientes.length === 0 && !q)}>
          <summary><strong>{enEdicion ? `Editar ${enEdicion.nombre}` : "Nuevo cliente"}</strong></summary>
          <div className="cuerpo">
            <Formulario accion={guardarCliente.bind(null, id)} boton="Guardar cliente" className="ui-form-grilla">
            {enEdicion && <input type="hidden" name="id" value={enEdicion.id} />}
            <label>Nombre o razón social<input name="nombre" defaultValue={enEdicion?.nombre} required /></label>
            <label>Identificación
              <select name="tipo_identificacion" defaultValue={enEdicion?.tipo_identificacion ?? "rnc"}>
                {Object.entries(TIPOS_IDENTIFICACION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <CampoRnc etiqueta="Número" name="rnc" defaultValue={enEdicion?.rnc ?? ""} placeholder="Opcional para consumo (B02)" llena={{ nombre: "nombre" }} />
            <label>Comprobante habitual
              <select name="ncf_predeterminado" defaultValue={enEdicion?.ncf_predeterminado ?? ""}>
                <option value="">Sin comprobante fiscal (lo habitual)</option>
                {TIPOS_FACTURA.filter((t) => t !== "SC").map((t) => <option key={t} value={t}>{t} · {NOMBRE_NCF[t]}</option>)}
              </select>
            </label>
            <label>Tipo de ingreso (607)
              <select name="tipo_ingreso" defaultValue={enEdicion?.tipo_ingreso ?? "01"}>
                {Object.entries(TIPOS_INGRESO).map(([k, v]) => <option key={k} value={k}>{k} · {v}</option>)}
              </select>
            </label>
            <label>Categoría (lista de precios)
              <select name="categoria" defaultValue={enEdicion?.categoria ?? ""} disabled={!!enEdicion?.empresa_vinculada_id}
                title={enEdicion?.empresa_vinculada_id ? "Sale de la ficha de la empresa del cliente" : undefined}>
                <option value="">Sin categoría (precio general)</option>
                {Object.entries(CATEGORIAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label>Días de crédito<input name="dias_credito" type="number" min={0} max={365} defaultValue={enEdicion?.dias_credito ?? 30} /></label>
            <label>Correo<input name="email" type="email" defaultValue={enEdicion?.email ?? ""} /></label>
            <label>Teléfono<input name="telefono" defaultValue={enEdicion?.telefono ?? ""} /></label>
            <label>Dirección<input name="direccion" defaultValue={enEdicion?.direccion ?? ""} /></label>
            {/* Con las retenciones apagadas, las que el cliente ya tenía se conservan. */}
            {!retiene && enEdicion?.retenciones.map((r) => <input key={r} type="hidden" name="retenciones" value={r} />)}
            {retiene && retenciones.length > 0 && (
              <fieldset className="completo" style={{ border: 0, padding: 0, margin: 0 }}>
                <legend className="sub" style={{ margin: 0 }}>Retenciones que este cliente suele hacerte al pagar</legend>
                <div className="casillas">
                  {retenciones.map((r) => (
                    <label key={r.id} className="casilla">
                      <input type="checkbox" name="retenciones" value={r.id} defaultChecked={enEdicion?.retenciones.includes(r.id)} /> {r.nombre}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            {enEdicion && (
              <label style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <input type="checkbox" name="activo" defaultChecked={enEdicion.activo} style={{ minHeight: 0 }} /> Activo
              </label>
            )}
            </Formulario>
            {enEdicion && <p style={{ marginBottom: 0 }}><Link href={`/e/${id}/clientes`}>Cancelar</Link></p>}
          </div>
        </details>
      )}
      <form className="ui-filtros" role="search">
        <input type="search" name="q" defaultValue={q} placeholder="Nombre o RNC" aria-label="Buscar por nombre o RNC" />
        <button className="ui-boton"><Icono nombre="buscar" />Buscar</button>
        {q && <Link href={`/e/${id}/clientes`}>Quitar la búsqueda</Link>}
      </form>
      {clientes.length === 0 ? (
        <div className="ui-panel"><Vacio titulo={q ? "Nada cumple la búsqueda" : "No hay clientes todavía"} texto={q ? "Prueba con otro nombre o RNC." : "Agrega el primero en «Nuevo cliente»."} /></div>
      ) : (
        <Cajas filas={clientes} abierto={!!q}
          grupo={(c) => !c.activo ? "Inactivos" : Number(c.saldo) > 0 ? "Con saldo por cobrar" : "Al día"}
          total={(parte) => `RD$ ${verMonto(parte.reduce((a, c) => a + Number(c.saldo), 0))}`}>
          {(parte) => (
        <div className="ui-tabla">
          <table>
          <thead><tr><th>Cliente</th><th>Identificación</th><th>Comprobante</th><th>Categoría</th>{retiene && <th>Retiene</th>}<th>Crédito</th><th className="num">Saldo (DOP)</th><th /></tr></thead>
          <tbody>
            {parte.map((c) => (
              <tr key={c.id} className={c.activo ? undefined : "inactivo"}>
                <td>{c.nombre}{!c.activo && <> <Chip>Inactivo</Chip></>}{c.email && <div className="sub" style={{ margin: 0 }}>{c.email}</div>}</td>
                <td>{c.rnc && <>{TIPOS_IDENTIFICACION[c.tipo_identificacion ?? "rnc"]} {c.rnc}</>}</td>
                <td>{c.ncf_predeterminado && c.ncf_predeterminado !== "SC" ? c.ncf_predeterminado : "Sin comprobante"}</td>
                <td>{c.categoria ? CATEGORIAS[c.categoria] : "—"}{c.empresa_vinculada_id && <div className="sub" style={{ margin: 0 }}>de la ficha</div>}</td>
                {retiene && <td>{c.retenciones.map((r) => nombreRetencion.get(r)).filter(Boolean).join(", ") || "—"}</td>}
                <td>{c.dias_credito ? `${c.dias_credito} días` : "Contado"}</td>
                <td className="num">{verMonto(c.saldo)}</td>
                <td className="num" style={{ whiteSpace: "nowrap" }}>
                  <Link href={`/e/${id}/cxc/estado?cliente=${c.id}`}>Estado de cuenta</Link>
                  {editable && <> · <Link href={`/e/${id}/clientes?editar=${c.id}`}>Editar</Link></>}
                </td>
              </tr>
            ))}
          </tbody>
          </table>
        </div>
          )}
        </Cajas>
      )}
    </Pagina>
  );
}
