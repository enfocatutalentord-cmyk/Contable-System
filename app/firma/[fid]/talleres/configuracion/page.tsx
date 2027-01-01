import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Chip, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { conEmpresa } from "@/lib/db";
import { verMonto } from "@/lib/montos";
import { COBRA, personasDe, reglasDe, rolesDe, talleresDe, type Rol } from "@/lib/talleres";
import { agregarPersonaAccion, eliminarRolAccion, guardarReglasAccion, guardarRolAccion, quitarPersonaAccion, reactivarPersonaAccion } from "../../../talleres-acciones";
import { empireDe, SinEmpire } from "../comun";

export const metadata = { title: "Configuración de talleres · Empire Tax & Legal" };

const VISTAS = { talleres: "Talleres", reglas: "Reglas", equipo: "Equipo y roles" } as const;

function CamposRol({ r }: { r?: Rol }) {
  return (
    <>
      <label>Nombre del rol<input name="nombre" defaultValue={r?.nombre} maxLength={80} placeholder="Facilitadora, logística, publicidad…" /></label>
      <label>Qué hace<textarea name="funciones" defaultValue={r?.funciones ?? ""} maxLength={500} rows={2} /></label>
      <label>Cuánto cobra
        <select name="cobra" key={r?.cobra} defaultValue={r?.cobra ?? "taller"}>{Object.entries(COBRA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      </label>
      <label>Monto o porcentaje<input name="monto" inputMode="decimal" defaultValue={r?.monto ?? ""} /></label>
    </>
  );
}
const loQueCobra = (r: Rol) => r.cobra === "reparto" ? "Por el reparto" : r.cobra === "porcentaje" ? `${Number(r.monto)} % del ingreso` : `RD$ ${verMonto(r.monto)} ${r.cobra === "sesion" ? "por sesión" : "por taller"}`;

export default async function Configuracion({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ ver?: string; creado?: string }> }) {
  const { fid } = await params;
  const sp = await searchParams;
  const ver = sp.ver && sp.ver in VISTAS ? (sp.ver as keyof typeof VISTAS) : "talleres";
  const empresaId = await empireDe(fid);
  const base = `/firma/${fid}/talleres`;
  const migas = [{ texto: "Laboratorio de Imperios" }, { texto: "Configuración de talleres" }];
  if (!empresaId) return <SinEmpire migas={migas} titulo="Configuración de talleres" />;
  const d = await conEmpresa(empresaId, async (tx) => ({ talleres: await talleresDe(tx), reglas: await reglasDe(tx), roles: await rolesDe(tx), personas: await personasDe(tx) }));
  const g = d.reglas;
  return (
    <Pagina migas={migas} titulo="Configuración de talleres" acciones={ver === "talleres" ? <Link className="ui-boton primario" href={`${base}/configuracion/nuevo`}>Crear taller</Link> : undefined}>
      <nav className="ui-pastillas" aria-label="Partes" style={{ marginBottom: 14 }}>
        {Object.entries(VISTAS).map(([k, v]) => <Link key={k} className="ui-pastilla" aria-current={ver === k ? "true" : undefined} href={`${base}/configuracion?ver=${k}`}>{v}</Link>)}
      </nav>
      <p className="fila acciones-secundarias" style={{ marginBottom: 14 }}>
        <Link className="ui-boton" href={`${base}/configuracion/certificado`}>Certificado, firma y sello</Link>
        <Link className="ui-boton" href={`${base}/configuracion/tareas`}>Tareas de cada taller</Link>
        <Link className="ui-boton" href={`${base}/configuracion/encuestas`}>Encuestas</Link>
      </p>
      {sp.creado && <p className="exito" role="status">Taller creado.</p>}

      {ver === "talleres" && (d.talleres.length === 0 ? (
        <div className="ui-panel"><Vacio titulo="Todavía no hay talleres" texto="No viene ninguno cargado: crea los tuyos." /></div>
      ) : (
        <div className="tarjetas-banco">
          {d.talleres.map((t) => (
            <Link key={t.id} href={`${base}/configuracion/${t.id}`} className="ui-panel tarjeta-taller">
              <div className="cuerpo">
                <h2>{t.nombre}</h2>
                <p>{t.activo ? <Chip tono="ok">Activo</Chip> : <Chip>Inactivo</Chip>} {t.publicar_web && <Chip tono="info">Para la web</Chip>}</p>
                <p className="sub">RD$ {verMonto(t.precio_base)} · cupo {t.cupo}</p>
              </div>
            </Link>
          ))}
        </div>
      ))}

      {ver === "reglas" && (
        <div className="ui-panel"><div className="cuerpo">
          <p className="sub">Estas reglas se usan en las ediciones y en el cierre y reparto, que llega en una próxima entrega.</p>
          <Formulario accion={guardarReglasAccion.bind(null, fid)} boton="Guardar reglas">
            <label>Reserva por defecto<input name="reserva" inputMode="decimal" defaultValue={g.reserva} /></label>
            <label className="casilla"><input type="checkbox" name="reserva_devuelve" value="si" defaultChecked={g.reserva_devuelve} style={{ width: "auto" }} /> La reserva se devuelve al cancelar</label>
            <label>Fondo de talleres (%)<input name="fondo_pct" inputMode="decimal" defaultValue={g.fondo_pct} /></label>
            <label>El fondo se calcula sobre
              <select name="fondo_base" key={g.fondo_base} defaultValue={g.fondo_base}><option value="ganancia">La ganancia</option><option value="cobrado">Lo cobrado</option></select>
            </label>
            <label>Parte de Patricia en el reparto (%). La socia recibe el resto<input name="reparto_pct" inputMode="decimal" defaultValue={g.reparto_pct} /></label>
            <label>Facilitación<input name="facilitacion" inputMode="decimal" defaultValue={g.facilitacion} /></label>
            <label>Factura a empresas
              <select name="factura_empresas" key={g.factura_empresas} defaultValue={g.factura_empresas}><option value="consumo">De consumo</option><option value="credito">Crédito fiscal</option></select>
            </label>
            <label>ITBIS de los talleres
              <select name="itbis" key={g.itbis} defaultValue={g.itbis}><option value="incluido">El precio ya trae el ITBIS</option><option value="exento">Exentos de ITBIS</option></select>
            </label>
            <p className="sub">Confirma con la contadora si los talleres pagan ITBIS.</p>
            <label>Retención a la socia (%)<input name="retencion_pct" inputMode="decimal" defaultValue={g.retencion_pct} /></label>
            <p className="sub">El diseño dice 10 %, pero la retención de honorarios subió a 15 % desde julio de 2026. Confírmalo con la contadora.</p>
          </Formulario>
        </div></div>
      )}

      {ver === "equipo" && (
        <div className="ui-pila">
          {d.roles.map((r) => (
            <Panel key={r.id} titulo={r.nombre} total={loQueCobra(r)}>
              <Formulario accion={guardarRolAccion.bind(null, fid, r.id)} boton="Guardar"><CamposRol r={r} /></Formulario>
              {r.personas === 0 && <Formulario accion={eliminarRolAccion.bind(null, fid, r.id)} boton="Eliminar el rol" className="fila acciones-secundarias"><span /></Formulario>}
            </Panel>
          ))}
          <Panel titulo="Nuevo rol" total="+">
            <Formulario accion={guardarRolAccion.bind(null, fid, null)} boton="Crear rol"><CamposRol /></Formulario>
          </Panel>
          <Panel titulo="Personas" total={d.personas.filter((p) => p.activa).length}>
            {d.personas.map((p) => (
              <div key={p.id} className="fila acciones-secundarias" style={{ justifyContent: "space-between", marginBottom: 8 }}>
                <span><strong>{p.nombre}</strong> · {p.rol} {!p.activa && <Chip>Inactiva</Chip>}</span>
                <Formulario accion={(p.activa ? quitarPersonaAccion : reactivarPersonaAccion).bind(null, fid, p.id)} boton={p.activa ? "Quitar" : "Activar"} className="fila"><span /></Formulario>
              </div>
            ))}
            {d.roles.length === 0 ? <p className="sub">Primero crea un rol.</p> : (
              <Formulario accion={agregarPersonaAccion.bind(null, fid)} boton="Agregar persona">
                <label>Nombre<input name="nombre" maxLength={120} /></label>
                <label>Rol<select name="rol" defaultValue="">
                  <option value="">Elige…</option>
                  {d.roles.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
                </select></label>
              </Formulario>
            )}
          </Panel>
        </div>
      )}
    </Pagina>
  );
}
