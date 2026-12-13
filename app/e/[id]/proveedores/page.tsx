import { BotonesLista } from "@/app/botones-lista";
import Link from "next/link";
import { CampoRnc } from "@/app/campo-rnc";
import { Formulario } from "@/app/formulario";
import { Cajas, Chip, Pagina, Vacio } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoEmpresa } from "@/lib/acceso";
import { TIPOS_GASTO } from "@/lib/compras";
import { listarCuentas } from "@/lib/cuentas";
import { conEmpresa } from "@/lib/db";
import { listarRetenciones } from "@/lib/fiscal";
import { verMonto } from "@/lib/montos";
import { puede, TIPOS_IDENTIFICACION } from "@/lib/permisos";
import { guardarProveedor } from "../compras-acciones";

type Proveedor = {
  id: string; nombre: string; rnc: string | null; tipo_identificacion: string | null; email: string | null; telefono: string | null;
  direccion: string | null; dias_credito: number; tipo_gasto: string | null; cuenta_gasto_id: string | null; retenciones: string[];
  del_exterior: boolean; activo: boolean; saldo: string;
};

export const metadata = { title: "Proveedores · Empire Tax & Legal" };

export default async function Proveedores({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ editar?: string; q?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { permisos } = await accesoEmpresa(id);
  const q = (sp.q ?? "").trim();
  const { proveedores, retenciones, cuentas } = await conEmpresa(id, async (tx) => ({
    retenciones: (await listarRetenciones(tx)).filter((r) => r.activo),
    cuentas: (await listarCuentas(tx)).filter((c) => c.de_detalle && c.activa && ["gasto", "costo", "activo"].includes(c.tipo)),
    proveedores: await tx<Proveedor[]>`
      SELECT p.*, COALESCE((SELECT sum(s.saldo * c.tasa) FROM saldos_compra s JOIN compras c ON c.id = s.compra_id
                             WHERE c.proveedor_id = p.id AND NOT c.anulada), 0)::numeric(18,2)::text AS saldo
        FROM proveedores p
       WHERE ${q} = '' OR p.nombre ILIKE ${"%" + q + "%"} OR p.rnc = ${q.replace(/-/g, "")}
       ORDER BY p.activo DESC, p.nombre`,
  }));
  const nombreRetencion = new Map(retenciones.map((r) => [r.id, r.nombre]));
  const editable = puede(permisos, "registrar");
  const enEdicion = editable ? proveedores.find((p) => p.id === sp.editar) : undefined;

  return (
    <Pagina
      migas={[{ texto: "Contabilidad" }, { texto: "Proveedores" }]}
      titulo="Proveedores"
      acciones={<BotonesLista tipo="proveedores" destino={id} importar={editable ? `/e/${id}/proveedores/importar` : null} />}
      descripcion="A quién le compras. El tipo de gasto, la cuenta y las retenciones habituales se proponen en cada compra y pago. Para crédito fiscal (B01) el proveedor necesita RNC o cédula; para el comprobante de compras (B11), cédula."
    >
      {editable && (
        <details className="ui-panel" style={{ marginBottom: 14 }} key={enEdicion?.id ?? "nuevo"} open={!!enEdicion || (proveedores.length === 0 && !q)}>
          <summary><strong>{enEdicion ? `Editar ${enEdicion.nombre}` : "Nuevo proveedor"}</strong></summary>
          <div className="cuerpo">
            <Formulario accion={guardarProveedor.bind(null, id)} boton="Guardar proveedor" className="ui-form-grilla">
            {enEdicion && <input type="hidden" name="id" value={enEdicion.id} />}
            <label>Nombre o razón social<input name="nombre" defaultValue={enEdicion?.nombre} required /></label>
            <label>Identificación
              <select name="tipo_identificacion" defaultValue={enEdicion?.tipo_identificacion ?? "rnc"}>
                {Object.entries(TIPOS_IDENTIFICACION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <CampoRnc etiqueta="Número" name="rnc" defaultValue={enEdicion?.rnc ?? ""} llena={{ nombre: "nombre" }} />
            <label>Días de crédito<input name="dias_credito" type="number" min={0} max={365} defaultValue={enEdicion?.dias_credito ?? 30} /></label>
            <label>Tipo de gasto habitual (606)
              <select name="tipo_gasto" defaultValue={enEdicion?.tipo_gasto ?? ""}>
                <option value="">Elegir en cada compra</option>
                {Object.entries(TIPOS_GASTO).map(([k, v]) => <option key={k} value={k}>{k} · {v}</option>)}
              </select>
            </label>
            <label>Cuenta habitual
              <select name="cuenta_gasto" defaultValue={enEdicion?.cuenta_gasto_id ?? ""}>
                <option value="">La de Configuración de cuentas (otros gastos)</option>
                {cuentas.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>)}
              </select>
            </label>
            <label>Correo<input name="email" type="email" defaultValue={enEdicion?.email ?? ""} /></label>
            <label>Teléfono<input name="telefono" defaultValue={enEdicion?.telefono ?? ""} /></label>
            <label>Dirección<input name="direccion" defaultValue={enEdicion?.direccion ?? ""} /></label>
            <label className="casilla"><input type="checkbox" name="del_exterior" defaultChecked={enEdicion?.del_exterior} /> Proveedor del exterior (no residente)</label>
            {retenciones.length > 0 && (
              <fieldset className="completo" style={{ border: 0, padding: 0, margin: 0 }}>
                <legend className="sub" style={{ margin: 0 }}>Retenciones que le haces habitualmente al pagarle</legend>
                <div className="casillas">
                  {retenciones.map((r) => (
                    <label key={r.id} className="casilla">
                      <input type="checkbox" name="retenciones" value={r.id} defaultChecked={enEdicion?.retenciones.includes(r.id)} /> {r.nombre}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            {enEdicion && <label className="casilla"><input type="checkbox" name="activo" defaultChecked={enEdicion.activo} /> Activo</label>}
            </Formulario>
            {enEdicion && <p style={{ marginBottom: 0 }}><Link href={`/e/${id}/proveedores`}>Cancelar</Link></p>}
          </div>
        </details>
      )}
      <form className="ui-filtros" role="search">
        <input type="search" name="q" defaultValue={q} placeholder="Nombre o RNC" aria-label="Buscar por nombre o RNC" />
        <button className="ui-boton"><Icono nombre="buscar" />Buscar</button>
        {q && <Link href={`/e/${id}/proveedores`}>Quitar la búsqueda</Link>}
      </form>
      {proveedores.length === 0 ? (
        <div className="ui-panel"><Vacio titulo={q ? "Nada cumple la búsqueda" : "No hay proveedores todavía"} texto={q ? "Prueba con otro nombre o RNC." : "Agrega el primero en «Nuevo proveedor»."} /></div>
      ) : (
        <Cajas filas={proveedores} abierto={!!q}
          grupo={(p) => !p.activo ? "Inactivos" : Number(p.saldo) > 0 ? "Con saldo por pagar" : "Al día"}
          total={(parte) => `RD$ ${verMonto(parte.reduce((a, p) => a + Number(p.saldo), 0))}`}>
          {(parte) => (
        <div className="ui-tabla">
          <table>
          <thead><tr><th>Proveedor</th><th>Identificación</th><th>Gasto 606</th><th>Le retenemos</th><th>Crédito</th><th className="num">Por pagar (DOP)</th><th /></tr></thead>
          <tbody>
            {parte.map((p) => (
              <tr key={p.id} className={p.activo ? undefined : "inactivo"}>
                <td>{p.nombre}{!p.activo && <> <Chip>Inactivo</Chip></>}{p.del_exterior && <> <Chip tono="info">Exterior</Chip></>}</td>
                <td>{p.rnc && <>{TIPOS_IDENTIFICACION[p.tipo_identificacion ?? "rnc"]} {p.rnc}</>}</td>
                <td>{p.tipo_gasto ?? "—"}</td>
                <td>{p.retenciones.map((r) => nombreRetencion.get(r)).filter(Boolean).join(", ") || "—"}</td>
                <td>{p.dias_credito ? `${p.dias_credito} días` : "Contado"}</td>
                <td className="num">{verMonto(p.saldo)}</td>
                <td className="num" style={{ whiteSpace: "nowrap" }}>
                  <Link href={`/e/${id}/cxp/estado?proveedor=${p.id}`}>Estado de cuenta</Link>
                  {editable && <> · <Link href={`/e/${id}/proveedores?editar=${p.id}`}>Editar</Link></>}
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
