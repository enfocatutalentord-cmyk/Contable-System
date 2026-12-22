import Link from "next/link";
import { CobrosYFacturas, ResponsableYEstado } from "./partes";
import { CobrosDelCliente } from "@/app/cobros-del-cliente";
import { BienvenidaCliente } from "@/app/bienvenida-cliente";
import { CamposFicha } from "@/app/campos-ficha";
import { CondicionesYPrecios } from "@/app/condiciones-y-precios";
import { esQuienAutoriza } from "@/lib/suspensiones";
import { Formulario } from "@/app/formulario";
import { Chip, Pagina, Panel } from "@/app/ui/componentes";
import { accesoEmpresa, misFirmas } from "@/lib/acceso";
import { ESTADOS_CITA, listarCitas, MODALIDADES as MODALIDADES_CITA, verHora } from "@/lib/agenda";
import { montoEn, nombrePeriodo, periodoDe, SERVICIOS_INCLUIDOS, TIPOS_ACUERDO, type CambioMonto } from "@/lib/igualas";
import { conEmpresa, db } from "@/lib/db";
import {
  CATEGORIAS, COMO_LLEGO, ESTADOS_CLIENTE, leerFicha, MAX_SOCIOS, MODALIDADES, ROLES_CONTACTO, TIPOS_CLIENTE,
} from "@/lib/ficha";
import { hoyISO, verFecha, verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { archivosDelExpediente, AVISO_DIAS, estadoDe, faltanDias, listarVencimientos, SUGERIDOS } from "@/lib/vencimientos";
import { actualizarFicha } from "../acciones";
import { guardarVencimiento, quitarVencimiento } from "../vencimientos-acciones";
import {
  guardarFichaContactos, guardarFichaOperaciones, guardarFichaRelacion, guardarFichaSocios, guardarFichaSociedad, subirLogo,
} from "../ficha-acciones";

export const metadata = { title: "Ficha del cliente · Empire Tax & Legal" };

const SECCIONES: Record<string, string> = {
  general: "Datos generales", sociedad: "Sociedad", socios: "Socios", contactos: "Contactos", operaciones: "Operaciones",
  empleados: "Empleados", vencimientos: "Documentos que vencen", relacion: "Relación con la firma", citas: "Citas", cobros: "Cobros y facturación",
};
// Estas dos son pestañas de la ficha, no partes de los datos.
const APARTE = ["citas", "cobros"];
const FILAS_EXTRA = 3;
const v = (x: unknown) => (x === null || x === undefined ? "" : String(x));

// Ficha única del cliente (Documento maestro «Sistema Empire», sección 5): de aquí salen los datos de facturas, documentos,
// mensajes y alertas. Ver la ficha pide «ver»; cambiarla, «empresa»; los empleados (llevan sueldos), «empresa» para verlos.
export default async function Ficha({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ seccion?: string; editar?: string; modo?: string; nuevo?: string; fijo?: string }> }) {
  const { id } = await params;
  const { seccion: s, editar, modo, nuevo, fijo } = await searchParams;
  const { permisos, usuario, empresa, propia: deLaDuena, adminFirma } = await accesoEmpresa(id);
  const propiaId = (await misFirmas(usuario.id)).find((x) => x.id === empresa.firma_id)?.empresa_propia_id ?? null;
  const esPropia = !!deLaDuena; // una de las empresas de la dueña (Contabilidad): no es cliente
  const puedeEditar = puede(permisos, "empresa");
  const verEmpleados = puedeEditar;
  const seccion = s && s in SECCIONES && (s !== "empleados" || verEmpleados) ? s : "general";
  // Los datos se abren para leer; se cambian con «Editar». Los documentos que vencen tienen sus propios botones.
  const editable = puedeEditar && (modo === "editar" || seccion === "vencimientos");
  const conEditar = puedeEditar && !APARTE.includes(seccion) && seccion !== "vencimientos" && seccion !== "empleados";
  const aqui = `/e/${id}/empresa?seccion=${seccion}`;
  const [d] = await db()<{
    nombre: string; nombre_comercial: string | null; tipo_identificacion: string; rnc: string | null; actividad_economica: string | null;
    regimen: string; direccion: string | null; telefono: string | null; correo: string | null; mes_cierre: number;
    inicio_operaciones: string | null; requiere_aprobacion: boolean; activa: boolean; creada: Date; lleva_contabilidad: boolean; nombre_provisional: boolean;
  }[]>`
    SELECT nombre, nombre_comercial, tipo_identificacion, rnc, actividad_economica, regimen, direccion, telefono, correo, mes_cierre,
           to_char(inicio_operaciones, 'YYYY-MM-DD') AS inicio_operaciones, requiere_aprobacion, activa, creada, lleva_contabilidad, nombre_provisional
      FROM empresas WHERE id = ${id}`;
  // La iguala del cliente sale de su acuerdo en Contabilidad Empire (rediseño R3, n.º 14). Se lee con la conexión de la firma
  // fijando la empresa propia, como el resto de la cuenta con la firma.
  const [iguala] = propiaId && !esPropia ? await db().begin(async (tx) => {
    await tx`SELECT set_config('app.empresa_id', ${propiaId}, true)`;
    return tx<{ tipo: string; monto: string; servicio: string; inicio: string; dia: number; incluidos: string[]; tarifa: string | null; hasta: string | null; dia_pago: number; cambios: CambioMonto[] }[]>`
      SELECT a.tipo, a.monto::text, s.nombre AS servicio, to_char(a.inicio, 'YYYY-MM-DD') AS inicio, a.dia_facturacion AS dia,
             a.servicios_incluidos AS incluidos, a.tarifa_especial::text AS tarifa, to_char(a.tarifa_hasta, 'YYYY-MM-DD') AS hasta, a.dia_pago, a.cambios
        FROM acuerdos_cliente a JOIN clientes c ON c.id = a.cliente_id JOIN servicios s ON s.id = a.servicio_id
       WHERE c.empresa_vinculada_id = ${id} AND a.activo ORDER BY a.creado DESC LIMIT 1`;
  }) : [];
  // La mensualidad del sistema (Vendario), si la paga.
  const [sistema] = propiaId && !esPropia ? await db().begin(async (tx) => {
    await tx`SELECT set_config('app.empresa_id', ${propiaId}, true)`;
    return tx<{ monto: string }[]>`
      SELECT m.monto::text FROM mensualidades_sistema m JOIN clientes c ON c.id = m.cliente_id
       WHERE m.empresa_id = ${propiaId} AND c.empresa_vinculada_id = ${id} AND m.activa`;
  }) : [];
  const incluidos = new Map(SERVICIOS_INCLUIDOS);
  const { ficha: f, socios, contactos, empleados, sugerida, formalizado } = await conEmpresa(id, (tx) => leerFicha(tx, id, verEmpleados));
  const [logo] = await conEmpresa(id, (tx) => tx<{ id: string }[]>`
    SELECT id FROM documentos WHERE entidad = 'empresa' AND entidad_id = ${id} AND descripcion = 'logo' AND NOT eliminado ORDER BY subido_en DESC LIMIT 1`);
  // Documentos que vencen (P2c.4): los tres de la sociedad y los demás que se agreguen, con su estado y su archivo del expediente.
  const hoy = hoyISO();
  const { vencimientos, archivos } = seccion === "vencimientos"
    ? await conEmpresa(id, async (tx) => ({ vencimientos: await listarVencimientos(tx), archivos: await archivosDelExpediente(tx, id) }))
    : { vencimientos: [], archivos: [] };
  // Citas del cliente (P3c): las próximas primero y, abajo, las que ya pasaron.
  const citas = seccion === "citas" ? await conEmpresa(id, (tx) => listarCitas(tx, null, null)) : [];
  const enEdicion = vencimientos.find((x) => x.id === editar);
  const delaSociedad = ([["Registro mercantil", f.vence_registro_mercantil, 60], ["Nombre comercial (ONAPI)", f.vence_nombre_comercial, 60], ["Próxima asamblea ordinaria", f.fecha_asamblea, 30]] as const)
    .filter(([, fecha]) => fecha) as unknown as [string, string, number][];
  const etiquetaEstado = (vence: string, aviso: number) => {
    const e = estadoDe(vence, aviso, hoy), n = faltanDias(vence, hoy);
    return e === "vencido" ? <Chip tono="peligro">Venció hace {-n} día{n === -1 ? "" : "s"}</Chip>
      : e === "por_vencer" ? <Chip tono="aviso">{n === 0 ? "Vence hoy" : `Vence en ${n} día${n === 1 ? "" : "s"}`}</Chip> : <Chip tono="ok">Vigente</Chip>;
  };
  const boton = (t: string) => (editable ? t : "");
  // Logo del cliente (lo usan cartas, actas y estados financieros): arriba, en Datos generales, para que se encuentre (n.º 14).
  const Logo = () => (
    <div style={{ marginTop: 20, paddingTop: 16, borderTop: "1px solid var(--borde)" }}>
      <h3 style={{ marginTop: 0 }}>Logo del cliente</h3>
      {logo ? <p><img src={`/e/${id}/documentos/${logo.id}`} alt="Logo del cliente" style={{ maxHeight: 80, maxWidth: 240 }} /></p>
        : <p className="sub">Sin logo todavía. Lo usan las cartas, las actas y los estados financieros del cliente.</p>}
      {editable && (
        <Formulario accion={subirLogo.bind(null, id)} boton={logo ? "Cambiar el logo" : "Subir logo"} className="fila">
          <label>Imagen PNG o JPG<input name="logo" type="file" data-logo accept="image/png,image/jpeg" required /></label>
        </Formulario>
      )}
    </div>
  );
  const campos = (hijos: React.ReactNode) => <fieldset disabled={!editable} style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 14 }}>{hijos}</fieldset>;
  const seleccion = (nombre: string, valor: unknown, opciones: Record<string, string>, vacio = "—") => (
    <select name={nombre} defaultValue={v(valor)}>
      <option value="">{vacio}</option>
      {Object.entries(opciones).map(([k, t]) => <option key={k} value={k}>{t}</option>)}
    </select>
  );
  const siNo = (nombre: string, valor: unknown) => (
    <select name={nombre} defaultValue={valor === true ? "si" : valor === false ? "no" : ""}>
      <option value="">—</option><option value="si">Sí</option><option value="no">No</option>
    </select>
  );

  return (
    <Pagina
      migas={[{ texto: "Clientes" }, { texto: APARTE.includes(seccion) ? SECCIONES[seccion] : "Datos" }]}
      titulo={APARTE.includes(seccion) ? SECCIONES[seccion] : "Datos del cliente"}
      aLaVista
      descripcion={APARTE.includes(seccion) ? undefined : `Cliente desde el ${d.creada.toLocaleDateString("es-DO")}. ${formalizado ? "Formalizado (ficha, hoja de acuerdo y contrato firmados)." : "Sin formalizar del todo."}`}
      acciones={conEditar && (modo === "editar"
        ? <Link className="ui-boton" href={aqui}>Terminar de editar</Link>
        : <Link className="ui-boton primario" href={`${aqui}&modo=editar`}>Editar</Link>)}
    >
      {nuevo && <p className="exito" role="status">Cliente creado. Completa los pasos que quieras ahora; cada uno se guarda aparte y el resto puede quedar para después.</p>}
      {fijo && <p className="exito" role="status">Listo: quedó como cliente fijo y su iguala se prepara sola desde su día de facturación.</p>}
      {d.nombre_provisional && (
        <p className="ui-nota aviso" style={{ marginBottom: 14 }}>
          Empresa en constitución: el nombre es provisional y todavía no tiene RNC. El nombre aprobado por ONAPI se carga en el trámite de creación de la empresa
          (Documentos y trámites › Trámites abiertos); el RNC se escribe aquí en Datos generales cuando la DGII lo dé. El avance está en <Link href={`/e/${id}/expediente`}>Expediente</Link>.
        </p>
      )}
      {!APARTE.includes(seccion) && (
        <nav className="ui-filtros ui-pastillas" aria-label="Partes de los datos">
          {Object.entries(SECCIONES).filter(([k]) => !APARTE.includes(k) && (k !== "empleados" || verEmpleados)).map(([k, t]) => (
            <Link key={k} className="ui-pastilla" aria-current={k === seccion ? "true" : undefined} href={`/e/${id}/empresa?seccion=${k}${modo === "editar" ? "&modo=editar" : ""}`}>{t}</Link>
          ))}
        </nav>
      )}

      <div className="ui-pila">
      <Panel titulo={SECCIONES[seccion]}>
        {seccion === "general" && (editable ? (
          <Formulario accion={actualizarFicha.bind(null, id)} boton="Guardar cambios" className=""><CamposFicha d={d} edicion /></Formulario>
        ) : <CamposFicha d={d} edicion deshabilitado />)}
        {seccion === "general" && <Logo />}
        {seccion === "general" && !esPropia && <BienvenidaCliente firmaId={empresa.firma_id} empresaId={id} editable={puedeEditar} />}

        {seccion === "sociedad" && (
          <>
            <Formulario accion={guardarFichaSociedad.bind(null, id)} boton={boton("Guardar")} className="">
              {campos(<>
                <div className="fila">
                  <label style={{ flex: "1 1 220px" }}>Tipo de sociedad<input name="tipo_sociedad" defaultValue={v(f.tipo_sociedad)} placeholder="Ej.: SRL, SAS, persona física" /></label>
                  <label>Fecha de constitución<input name="fecha_constitucion" type="date" defaultValue={v(f.fecha_constitucion)} /></label>
                  <label>Capital social RD$<input name="capital_social" inputMode="decimal" defaultValue={v(f.capital_social)} /></label>
                </div>
                <div className="fila">
                  <label style={{ flex: "1 1 200px" }}>Municipio<input name="municipio" defaultValue={v(f.municipio)} /></label>
                  <label style={{ flex: "1 1 200px" }}>Provincia<input name="provincia" defaultValue={v(f.provincia)} /></label>
                </div>
                <div className="fila">
                  <label>Vence el registro mercantil<input name="vence_registro_mercantil" type="date" defaultValue={v(f.vence_registro_mercantil)} /></label>
                  <label>Vence el nombre comercial (ONAPI)<input name="vence_nombre_comercial" type="date" defaultValue={v(f.vence_nombre_comercial)} /></label>
                  <label>Próxima asamblea ordinaria<input name="fecha_asamblea" type="date" defaultValue={v(f.fecha_asamblea)} /></label>
                </div>
              </>)}
            </Formulario>
          </>
        )}

        {seccion === "socios" && (
          <Formulario accion={guardarFichaSocios.bind(null, id)} boton={boton("Guardar socios")} className="">
            <p className="sub">Las cuotas deben sumar 100 %. Los anexos H-1 y H-2 del IR-2 toman los socios de aquí.</p>
            {campos(
              <div className="ui-tabla">
                <table>
                  <thead><tr><th>N.º</th><th>Nombre</th><th>Cédula</th><th>Teléfono</th><th>% de cuotas</th></tr></thead>
                  <tbody>
                    {Array.from({ length: Math.min(MAX_SOCIOS, socios.length + (editable ? FILAS_EXTRA : 0)) }, (_, i) => (
                      <tr key={i}>
                        <td>{i + 1}</td>
                        <td><input name={`s${i}_nombre`} defaultValue={v(socios[i]?.nombre)} aria-label={`Socio ${i + 1}, nombre`} /></td>
                        <td><input name={`s${i}_cedula`} defaultValue={v(socios[i]?.cedula)} aria-label={`Socio ${i + 1}, cédula`} /></td>
                        <td><input name={`s${i}_telefono`} defaultValue={v(socios[i]?.telefono)} aria-label={`Socio ${i + 1}, teléfono`} /></td>
                        <td><input name={`s${i}_porcentaje`} inputMode="decimal" defaultValue={v(socios[i]?.porcentaje)} aria-label={`Socio ${i + 1}, %`} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>,
            )}
          </Formulario>
        )}

        {seccion === "contactos" && (
          <Formulario accion={guardarFichaContactos.bind(null, id)} boton={boton("Guardar contactos")} className="">
            <p className="sub">El representante legal y el gerente firman las cartas del cliente. La fecha de nacimiento sirve para las felicitaciones.</p>
            {campos(<>
              {ROLES_CONTACTO.map(([rol, titulo]) => {
                const c = contactos.find((x) => x.rol === rol);
                const k = (x: string) => `c_${rol}_${x}`;
                return (
                  <fieldset key={rol} style={{ border: "1px solid var(--borde)", borderRadius: 8, padding: 12 }}>
                    <legend>{titulo}</legend>
                    <div className="fila">
                      <label style={{ flex: "2 1 220px" }}>Nombre<input name={k("nombre")} defaultValue={v(c?.nombre)} /></label>
                      <label>Cédula<input name={k("cedula")} defaultValue={v(c?.cedula)} /></label>
                      <label>Cargo<input name={k("cargo")} defaultValue={v(c?.cargo)} /></label>
                    </div>
                    <div className="fila">
                      <label>Teléfono<input name={k("telefono")} defaultValue={v(c?.telefono)} /></label>
                      <label>WhatsApp<input name={k("whatsapp")} defaultValue={v(c?.whatsapp)} /></label>
                      <label style={{ flex: "1 1 220px" }}>Correo<input name={k("correo")} type="email" defaultValue={v(c?.correo)} /></label>
                      <label>Fecha de nacimiento<input name={k("nacimiento")} type="date" defaultValue={v(c?.nacimiento)} /></label>
                    </div>
                  </fieldset>
                );
              })}
              <label>Nombre del grupo de WhatsApp de contabilidad<input name="grupo_whatsapp" defaultValue={v(f.grupo_whatsapp)} /></label>
            </>)}
          </Formulario>
        )}

        {seccion === "operaciones" && (
          <Formulario accion={guardarFichaOperaciones.bind(null, id)} boton={boton("Guardar")} className="">
            <p className="sub">Ventas, facturas y empleados al mes definen la categoría del cliente (regla de dos de tres criterios).</p>
            {campos(<>
              <div className="fila">
                <label>Ventas al mes RD$<input name="ventas_mes" inputMode="decimal" defaultValue={v(f.ventas_mes)} /></label>
                <label>Facturas al mes (compras + ventas)<input name="facturas_mes" inputMode="numeric" defaultValue={v(f.facturas_mes)} /></label>
                <label>Empleados<input name="empleados_mes" inputMode="numeric" defaultValue={v(f.empleados_mes)} /></label>
              </div>
              <div className="fila">
                <label>Tiene TSS{siNo("tiene_tss", f.tiene_tss)}</label>
                <label>Emite e-CF{siNo("emite_ecf", f.emite_ecf)}</label>
                <label style={{ flex: "1 1 220px" }}>Sistema que usa<input name="sistema_usa" defaultValue={v(f.sistema_usa)} /></label>
              </div>
            </>)}
          </Formulario>
        )}

        {seccion === "empleados" && verEmpleados && (
          <>
            <p className="sub">
              Hoy hay {empleados.length} {empleados.length === 1 ? "empleado registrado" : "empleados registrados"}. La lista, los sueldos y la historia de cada uno (ingreso, cambios de cargo y de sueldo,
              vacaciones y salida) se llevan en <Link href={`/firma/${empresa.firma_id}/empleados?empresa=${id}`}>Laboral › Empleados por cliente</Link>.
            </p>
            {empleados.length > 0 && (
              <div className="ui-tabla">
                <table>
                  <thead><tr><th>Nombre</th><th>Cédula</th><th>Cargo</th><th>Ingreso</th></tr></thead>
                  <tbody>
                    {empleados.map((e) => <tr key={e.cedula ?? e.nombre}><td>{e.nombre}</td><td>{e.cedula ?? "—"}</td><td>{e.cargo ?? "—"}</td><td>{e.fecha_ingreso ? e.fecha_ingreso.split("-").reverse().join("/") : "—"}</td></tr>)}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}

        {seccion === "cobros" && <CobrosYFacturas id={id} propiaId={esPropia ? null : propiaId} />}

        {seccion === "citas" && (
          <>
            <p className="sub">
              Las reuniones con este cliente. <Link href={`/firma/${empresa.firma_id}/mi-agenda/asignar?tipo=cita&cliente=${id}`}>+ Nueva cita</Link> · <Link href={`/firma/${empresa.firma_id}/agenda?cliente=${id}`}>Abrir en la agenda</Link> (ahí se mueven, se cancelan y se envía el recordatorio).
            </p>
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Cuándo</th><th>Asunto</th><th>Dónde</th><th>Estado</th><th>Recordatorio</th></tr></thead>
                <tbody>
                  {[...citas.filter((c) => c.fecha >= hoy).sort((a, b) => a.fecha.localeCompare(b.fecha) || a.hora.localeCompare(b.hora)),
                    ...citas.filter((c) => c.fecha < hoy).sort((a, b) => b.fecha.localeCompare(a.fecha))].map((c) => (
                    <tr key={c.id}>
                      <td style={{ whiteSpace: "nowrap" }}>{verFecha(c.fecha)} · {verHora(c.hora)}</td>
                      <td>{c.titulo}{c.notas && <div className="sub" style={{ margin: 0, whiteSpace: "pre-wrap" }}>{c.notas}</div>}</td>
                      <td>{MODALIDADES_CITA[c.modalidad]}{c.lugar && ` · ${c.lugar}`}</td>
                      <td>{ESTADOS_CITA[c.estado]}</td>
                      <td>{c.estado !== "programada" ? "—" : c.recordatorio_enviado ?? "Pendiente"}</td>
                    </tr>
                  ))}
                  {citas.length === 0 && <tr><td colSpan={5}>Todavía no hay citas con este cliente.</td></tr>}
                </tbody>
              </table>
            </div>
          </>
        )}

        {seccion === "vencimientos" && (
          <>
            <p className="sub">Lo que vence en la vida de este cliente. El sistema lo avisa antes (en Alertas y en su resumen) y deja de avisar cuando pones la fecha nueva.</p>
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Documento</th><th>Vence</th><th>Estado</th><th>Archivo</th><th /></tr></thead>
                <tbody>
                  {delaSociedad.map(([nombre, fecha, aviso]) => (
                    <tr key={nombre}>
                      <td>{nombre}<div className="sub" style={{ margin: 0 }}>Se cambia en <Link href={`/e/${id}/empresa?seccion=sociedad`}>Sociedad</Link></div></td>
                      <td>{verFecha(fecha)}</td><td>{etiquetaEstado(fecha, aviso)}</td><td>—</td><td />
                    </tr>
                  ))}
                  {vencimientos.map((x) => (
                    <tr key={x.id}>
                      <td>{x.nombre}{x.nota && <div className="sub" style={{ margin: 0 }}>{x.nota}</div>}</td>
                      <td>{verFecha(x.vence)}<div className="sub" style={{ margin: 0 }}>aviso {x.avisar_dias} días antes</div></td>
                      <td>{etiquetaEstado(x.vence, x.avisar_dias)}</td>
                      <td>{x.documento_id && x.documento ? <a href={`/e/${id}/documentos/${x.documento_id}`} target="_blank" rel="noreferrer">{x.documento}</a> : "—"}</td>
                      <td className="num" style={{ whiteSpace: "nowrap" }}>
                        {editable && <Link href={`/e/${id}/empresa?seccion=vencimientos&editar=${x.id}`}>Renovar o cambiar</Link>}
                        {editable && <Formulario accion={quitarVencimiento.bind(null, id, x.id)} boton="Quitar" className="fila boton-chico"><span /></Formulario>}
                      </td>
                    </tr>
                  ))}
                  {delaSociedad.length === 0 && vencimientos.length === 0 && <tr><td colSpan={5}>Todavía no hay documentos con vencimiento.</td></tr>}
                </tbody>
              </table>
            </div>
          </>
        )}

        {seccion === "relacion" && (
          <Formulario accion={guardarFichaRelacion.bind(null, id)} boton={boton("Guardar")} className="">
            {campos(<>
              <div className="fila">
                <label>Categoría{seleccion("categoria", f.categoria, CATEGORIAS)}
                  <small className="sub">{sugerida ? `Sugerida por sus operaciones: ${CATEGORIAS[sugerida]}` : "Llena Operaciones para sugerirla"}</small>
                </label>
                <label>Tipo de cliente{seleccion("tipo_cliente", f.tipo_cliente, TIPOS_CLIENTE)}</label>
                <label>Estado{seleccion("estado_cliente", f.estado_cliente, ESTADOS_CLIENTE, "Activo")}</label>
              </div>
              {!esPropia && (
                <div className="fila">
                  <label>Cómo llegó{seleccion("como_llego", f.como_llego, COMO_LLEGO, "Sin registrar")}</label>
                  <label style={{ flex: "1 1 260px" }}>Si fue referido, ¿por quién?<input name="referido_por" defaultValue={v(f.referido_por)} maxLength={200} /></label>
                </div>
              )}
              <div className="fila">
                <label>Inicio del contrato<input name="fecha_inicio_contrato" type="date" defaultValue={v(f.fecha_inicio_contrato)} /></label>
                <label>Día de facturación<input name="dia_facturacion" inputMode="numeric" defaultValue={v(f.dia_facturacion)} placeholder="Ej.: 25" /></label>
                <label style={{ flex: "1 1 300px" }}>Modalidad{seleccion("modalidad", f.modalidad, MODALIDADES)}</label>
              </div>
              <div className="fila">
                <label>Ficha de registro firmada el<input name="ficha_firmada" type="date" defaultValue={v(f.ficha_firmada)} /></label>
                <label>Hoja de acuerdo firmada el<input name="hoja_firmada" type="date" defaultValue={v(f.hoja_firmada)} /></label>
                <label>Contrato firmado el<input name="contrato_firmado" type="date" defaultValue={v(f.contrato_firmado)} /></label>
              </div>
              {!esPropia && (
                <label>
                  <input type="checkbox" name="usa_aplicacion" defaultChecked={!!f.usa_aplicacion} style={{ minHeight: 0 }} /> Usa la aplicación
                  <small className="sub" style={{ display: "block" }}>
                    Se le suma el cargo por la aplicación al precio de sus servicios y de su iguala (el porcentaje se pone en Contabilidad Empire › Cargo por la aplicación). La factura no lo muestra separado.
                  </small>
                </label>
              )}
              <label>Quién custodia los accesos de DGII y TSS (nunca se guardan las claves)<input name="custodio_accesos" defaultValue={v(f.custodio_accesos)} /></label>
              {/* La casilla «Lleva contabilidad completa» se quitó (Prioridad 1.3): a los clientes no se les lleva contabilidad. */}
              {!esPropia && (
                <div>
                  <strong>Iguala y servicios incluidos</strong>
                  {iguala ? (
                    <p style={{ margin: "4px 0 0" }}>
                      {TIPOS_ACUERDO[iguala.tipo] ?? iguala.tipo} · {iguala.servicio} · RD${verMonto(montoEn(iguala, periodoDe(hoy)))} al mes, se factura el día {iguala.dia} y paga hasta el día {iguala.dia_pago}, desde el {verFecha(iguala.inicio)}
                      {iguala.cambios.filter((c) => c.periodo > periodoDe(hoy)).map((c) => <span key={c.periodo}> · pasa a RD${verMonto(c.monto)} desde {nombrePeriodo(c.periodo)}</span>)}
                      {iguala.tarifa && <> · tarifa especial RD${verMonto(iguala.tarifa)}{iguala.hasta && ` hasta el ${verFecha(iguala.hasta)}`}</>}
                      {iguala.incluidos.length > 0 && <><br />Incluye: {iguala.incluidos.map((k) => incluidos.get(k) ?? k).join(", ")}.</>}
                      {propiaId && <> <Link href={`/e/${propiaId}/igualas`}>Ver o cambiar en Igualas</Link></>}
                      {f.tipo_cliente && f.tipo_cliente !== "iguala" && (
                        <><br /><strong>No está como cliente fijo: la iguala no se le factura.</strong>{adminFirma && <> <Link href={`/firma/${empresa.firma_id}/clientes/${id}/fijo`}>Pasar a fijo</Link></>}</>
                      )}
                    </p>
                  ) : (
                    <p className="sub" style={{ margin: "4px 0 0" }}>
                      Sin acuerdo de iguala.{propiaId && (adminFirma
                        ? <> <Link href={`/firma/${empresa.firma_id}/clientes/${id}/fijo`}>{f.tipo_cliente === "iguala" ? "Poner la iguala" : "Pasar a fijo"}</Link></>
                        : <> La pone una administradora.</>)}
                    </p>
                  )}
                </div>
              )}
              {!esPropia && propiaId && (
                <div>
                  <strong>Mensualidad del sistema</strong>
                  <p style={{ margin: "4px 0 0" }}>
                    {sistema ? <>RD${verMonto(sistema.monto)} al mes (sin ITBIS).</> : "No paga el sistema."}
                    {adminFirma && <> <Link href={`/e/${propiaId}/igualas`}>{sistema ? "Ver o cambiar en Igualas" : "Ponerla en Igualas"}</Link></>}
                  </p>
                </div>
              )}
              {f.fecha_inicio_contrato && <p className="sub" style={{ margin: 0 }}>Contrato desde el {verFecha(String(f.fecha_inicio_contrato))}.</p>}
            </>)}
          </Formulario>
        )}
      </Panel>
      {seccion === "relacion" && !esPropia && adminFirma && propiaId && (
        <CondicionesYPrecios firmaId={empresa.firma_id} propiaId={propiaId} empresaId={id} usaAplicacion={!!f.usa_aplicacion} autoriza={await esQuienAutoriza(empresa.firma_id, usuario.id)} />
      )}
      {seccion === "cobros" && !esPropia && <CobrosDelCliente firmaId={empresa.firma_id} empresaId={id} usuarioId={usuario.id} administrador={adminFirma} />}
      {seccion === "relacion" && !esPropia && adminFirma && <ResponsableYEstado firmaId={empresa.firma_id} id={id} nombre={d.nombre} activa={d.activa && f.estado_cliente !== "retirado"} />}
      {seccion === "vencimientos" && editable && (
        <Panel titulo={enEdicion ? `Renovar o cambiar: ${enEdicion.nombre}` : "Agregar un documento que vence"}>
                <Formulario key={enEdicion?.id ?? "nuevo"} accion={guardarVencimiento.bind(null, id)} boton={enEdicion ? "Guardar" : "Agregar"} className="fila">
                  {enEdicion && <input type="hidden" name="id" value={enEdicion.id} />}
                  <label style={{ flex: "2 1 260px" }}>Documento<input name="nombre" list="vencimientos-sugeridos" defaultValue={enEdicion?.nombre} required maxLength={200} /></label>
                  <datalist id="vencimientos-sugeridos">{SUGERIDOS.map((n) => <option key={n} value={n} />)}</datalist>
                  <label>Vence el<input name="vence" type="date" defaultValue={enEdicion?.vence} required /></label>
                  <label style={{ width: 150 }}>Avisar (días antes)<input name="avisar_dias" type="number" min={0} max={365} defaultValue={enEdicion?.avisar_dias ?? AVISO_DIAS} /></label>
                  <label style={{ flex: "1 1 240px" }}>Archivo del expediente (opcional)
                    <select name="documento_id" defaultValue={enEdicion?.documento_id ?? ""}>
                      <option value="">—</option>
                      {archivos.map((a) => <option key={a.id} value={a.id}>{a.carpeta ? `${a.carpeta} · ` : ""}{a.nombre}</option>)}
                    </select>
                  </label>
                  <label style={{ flex: "1 1 100%" }}>Nota<input name="nota" maxLength={500} defaultValue={enEdicion?.nota ?? ""} /></label>
                </Formulario>
                {enEdicion && <p><Link href={`/e/${id}/empresa?seccion=vencimientos`}>Cancelar</Link></p>}
        </Panel>
      )}
      </div>
    </Pagina>
  );
}
