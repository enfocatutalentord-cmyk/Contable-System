import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoEmpresa } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { DIA_DE_PAGO, esPeriodo, igualaDelMes, MAX_CAMBIOS, montoEn, nombrePeriodo, periodoDe, SERVICIOS_INCLUIDOS, TIPOS_ACUERDO } from "@/lib/igualas";
import { avisosDe, igualasDelPeriodo, listarAcuerdos, prepararIgualas } from "@/lib/igualas-db";
import { hoyISO, verFecha, verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { puedeVer } from "@/lib/pestanas";
import { confirmarAumentoIguala, emitirMes, guardarAcuerdo, prepararMes, verificarIgualaAccion } from "../igualas-acciones";
import { EnviarWhatsApp } from "@/app/whatsapp";
import { enviarIgualasPorCorreo } from "../correo-acciones";
import { estadoCorreos } from "@/lib/correo-facturas";
import { TIPOS_CLIENTE } from "@/lib/ficha";

export const metadata = { title: "Igualas · Empire Tax & Legal" };

// Igualas: el acuerdo de cada cliente y las facturas del mes. Desde el día de facturación de cada cliente su iguala se prepara sola
// como borrador al abrir esta pantalla; se revisa y se emite con un clic.
const mover = (periodo: string, n: number) => {
  const t = Number(periodo.slice(0, 4)) * 12 + Number(periodo.slice(4)) - 1 + n;
  return `${Math.floor(t / 12)}${String((t % 12) + 1).padStart(2, "0")}`;
};

export default async function Igualas({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ periodo?: string; editar?: string; nuevo?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { permisos, usuario, paraClientes, pestanas, adminFirma } = await accesoEmpresa(id);
  const hoy = hoyISO();
  const actual = periodoDe(hoy);
  const periodo = sp.periodo && esPeriodo(sp.periodo) ? sp.periodo : actual;
  const registra = puede(permisos, "registrar");
  const datos = await conEmpresa(id, async (tx) => {
    // Lo que ya toca este mes se prepara solo (borradores, sin NCF).
    if (registra && periodo === actual) await prepararIgualas(tx, { empresaId: id, usuarioId: usuario.id, periodo, hoy, soloHastaHoy: true });
    return {
      acuerdos: await listarAcuerdos(tx),
      mes: await igualasDelPeriodo(tx, periodo),
      clientes: await tx<{ id: string; nombre: string; tipo_cliente: string | null }[]>`SELECT id, nombre, tipo_cliente FROM clientes WHERE activo ORDER BY (tipo_cliente = 'iguala') DESC NULLS LAST, nombre`,
      servicios: await tx<{ id: string; nombre: string; precio: string }[]>`SELECT id, nombre, precio::text FROM servicios WHERE activo ORDER BY nombre`,
    };
  });
  // Correo de las igualas emitidas: cuál ya salió y cuál no.
  const correos = await conEmpresa(id, (tx) => estadoCorreos(tx, datos.mes.filter((f) => f.estado === "emitida" && f.factura_id).map((f) => f.factura_id!)));
  const envia = puede(permisos, "exportar") && !paraClientes;
  const avisos = avisosDe(datos.acuerdos, hoy);
  // Las condiciones (montos) las ponen las administradoras; el equipo verifica, envía y registra pagos.
  const pone = registra && adminFirma;
  const enEdicion = pone ? datos.acuerdos.find((a) => a.id === sp.editar) : undefined;
  const mostrarFormulario = pone && (enEdicion || sp.nuevo || datos.acuerdos.length === 0);
  const porAcuerdo = new Map(datos.acuerdos.map((a) => [a.id, a]));
  const borradores = datos.mes.filter((f) => f.estado === "borrador");
  const emitidas = datos.mes.filter((f) => f.estado === "emitida");
  const verificadas = emitidas.filter((f) => f.verificada_por).length;
  const cobrosEnviados = emitidas.filter((f) => f.cobro_enviado).length;
  const cobra = puede(permisos, "contabilizar") && puedeVer(pestanas, "/cobros");
  const porEnviar = emitidas.filter((f) => f.factura_id && correos.get(f.factura_id) !== "enviado").length;
  const suma = (fs: typeof datos.mes) => fs.reduce((s, f) => s + Number(f.total ?? 0), 0);
  const base = `/e/${id}/igualas`;

  return (
    <Pagina
      migas={[{ texto: "Facturación" }, { texto: "Igualas" }]}
      titulo="Igualas"
      descripcion="Se facturan del 25 al 30: desde el día de cada cliente la iguala se prepara sola como borrador (sin NCF) y se emite con un clic. Después se verifica, el día 30 se envía el cobro por WhatsApp con el estado de cuenta, y cada cliente paga hasta su día de pago (si no se dice otro, el 5); el pago se registra con su voucher. Solo los clientes fijos generan iguala."
      acciones={pone && !mostrarFormulario ? <Link className="ui-boton primario" href={`${base}?nuevo=1`}><Icono nombre="mas" />Nuevo acuerdo</Link> : undefined}
    >
      {avisos.length > 0 && (
        <Panel titulo={`Avisos · ${avisos.length}`}>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {avisos.map((a, i) => (
              <li key={i} style={{ marginBottom: 8 }}>
                <strong>{a.acuerdo.cliente}:</strong> {a.texto}
                {a.clave === "aumento" && puede(permisos, "empresa") && (
                  <Formulario accion={confirmarAumentoIguala.bind(null, id, a.acuerdo.id)} boton="Confirmar el aumento" className="fila"><span /></Formulario>
                )}
                {a.clave === "aumento" && !puede(permisos, "empresa") && <span className="sub"> Lo confirma quien administra la ficha (Patricia).</span>}
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <nav className="ui-filtros" style={{ marginTop: avisos.length ? 16 : 0 }} aria-label="Mes">
        <Link className="ui-boton" href={`${base}?periodo=${mover(periodo, -1)}`}><Icono nombre="atras" />{nombrePeriodo(mover(periodo, -1))}</Link>
        <strong style={{ textTransform: "capitalize", minWidth: 130, textAlign: "center" }}>{nombrePeriodo(periodo)}</strong>
        <Link className="ui-boton" href={`${base}?periodo=${mover(periodo, 1)}`}>{nombrePeriodo(mover(periodo, 1))}<Icono nombre="flecha" /></Link>
        {periodo !== actual && <Link href={base}>Ir al mes actual</Link>}
      </nav>

      <Cifras>
        <Cifra etiqueta="Acuerdos activos" valor={datos.acuerdos.filter((a) => a.activo).length} />
        <Cifra etiqueta="Borradores por emitir" valor={borradores.length} tono={borradores.length ? "aviso" : "neutro"} />
        <Cifra etiqueta="Emitidas" valor={emitidas.length} tono="ok" />
        <Cifra etiqueta="Verificadas" valor={`${verificadas} de ${emitidas.length}`} tono={verificadas < emitidas.length ? "aviso" : "ok"} />
        <Cifra etiqueta="Cobros enviados" valor={`${cobrosEnviados} de ${emitidas.length}`} />
        <Cifra etiqueta="Total del mes con ITBIS" valor={`RD$ ${verMonto(suma(datos.mes))}`} />
      </Cifras>

      <div className="ui-fila" style={{ marginBottom: 14 }}>
        {registra && <Formulario accion={prepararMes.bind(null, id, periodo)} boton="Preparar todas las del mes" className="fila"><span /></Formulario>}
        {puede(permisos, "contabilizar") && (
          <Formulario accion={emitirMes.bind(null, id, periodo)} boton={borradores.length ? `Emitir ${borradores.length === 1 ? "el borrador" : `los ${borradores.length} borradores`}` : "Emitir los borradores del mes"} className="fila"><span /></Formulario>
        )}
        {envia && emitidas.length > 0 && (
          <Formulario accion={enviarIgualasPorCorreo.bind(null, id, periodo)}
            boton={porEnviar ? `Enviar por correo ${porEnviar === 1 ? "la emitida" : `las ${porEnviar} emitidas`}` : "Enviar por correo las emitidas"} className="fila"><span /></Formulario>
        )}
      </div>

      {datos.mes.length === 0 ? (
        <div className="ui-panel"><Vacio icono="calendario" titulo="Todavía no hay acuerdos de iguala" texto="Crea el primer acuerdo y cada mes se prepara su factura sola." /></div>
      ) : (
        <div className="ui-tabla" style={{ marginBottom: 24 }}>
          <table>
            <thead><tr><th>Cliente</th><th>Acuerdo</th><th>Le toca</th><th>Estado</th><th>Verificación</th><th>Cobro y pago</th><th>Correo</th><th className="num">Total</th></tr></thead>
            <tbody>
              {datos.mes.map((f) => {
                const a = porAcuerdo.get(f.acuerdo_id)!;
                const calculo = a ? igualaDelMes(a, periodo) : null;
                const estadoCorreo = f.factura_id ? correos.get(f.factura_id) : undefined;
                return (
                  <tr key={f.acuerdo_id}>
                    <td><strong>{f.cliente}</strong></td>
                    <td>{TIPOS_ACUERDO[f.tipo]}</td>
                    <td>
                      {a?.cliente_inactivo && !f.factura_id ? <Chip tono="peligro">Cliente inactivo: no se factura</Chip>
                        : a?.cliente_no_fijo && !f.factura_id ? <Chip tono="aviso">No está como cliente fijo: no se factura</Chip>
                        : calculo ? <>{verFecha(calculo.fecha)} · RD${verMonto(calculo.total, false)}{calculo.nota && <div className="sub" style={{ margin: 0 }}>{calculo.nota}</div>}
                        {f.cargo_app_pct && <div className="sub" style={{ margin: 0 }}>La factura suma el cargo por la aplicación ({Number(f.cargo_app_pct)} %)</div>}</> : "Antes del inicio del contrato"}
                    </td>
                    <td>
                      {f.factura_id
                        ? <><Link href={`/e/${id}/facturas/${f.factura_id}`}>{f.estado === "emitida" ? <Chip tono="ok">Emitida · {f.ncf}</Chip> : <Chip tono="aviso">Borrador</Chip>}</Link>
                          {a?.cliente_inactivo && f.estado === "borrador" && <div><Chip tono="peligro">Cliente inactivo</Chip></div>}</>
                        : a?.cliente_inactivo || a?.cliente_no_fijo ? "—" : calculo && calculo.total === 0n ? <Chip tono="info">Mes gratis</Chip> : <Chip>Sin preparar</Chip>}
                    </td>
                    <td>
                      {!f.factura_id ? "—" : f.verificada_por ? <Chip tono="ok" titulo={`Verificada por ${f.verificada_por}`}>Verificada · {f.verificada_por}</Chip>
                        : registra ? <Formulario accion={verificarIgualaAccion.bind(null, id, f.factura_id)} boton="Verificar" className="fila boton-chico"><span /></Formulario>
                          : <Chip tono="aviso">Sin verificar</Chip>}
                    </td>
                    <td>
                      {f.estado !== "emitida" || !f.factura_id ? "—" : Number(f.saldo) <= 0 ? <Chip tono="ok">Pagada</Chip> : (
                        <div className="ui-fila">
                          {f.cobro_enviado && <Chip tono="info">Cobro enviado el {verFecha(f.cobro_enviado)}</Chip>}
                          {envia && f.verificada_por && <EnviarWhatsApp empresaId={id} clave="cobro_iguala" docRef={{ tipo: "factura", id: f.factura_id }} etiqueta={f.cobro_enviado ? "Reenviar" : "Enviar cobro"} />}
                          {cobra && <Link href={`/e/${id}/cxc/pagar?cliente=${f.cliente_id}&factura=${f.factura_id}`}>Registrar pago</Link>}
                        </div>
                      )}
                    </td>
                    <td>
                      {f.estado !== "emitida" || !f.factura_id ? "—" : estadoCorreo === "enviado" ? <Chip tono="ok">Enviado</Chip> : estadoCorreo === "no_salio" ? <Chip tono="peligro">No salió</Chip> : <Chip>Por enviar</Chip>}
                    </td>
                    <td className="num">{f.total ? verMonto(f.total) : "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <h2>Acuerdos</h2>
      {mostrarFormulario && (
        <Panel titulo={enEdicion ? `Acuerdo de ${enEdicion.cliente}` : "Nuevo acuerdo (Hoja de Acuerdo)"}>
          <Formulario key={enEdicion?.id ?? "nuevo"} accion={guardarAcuerdo.bind(null, id)} boton="Guardar acuerdo" className="ui-form-grilla">
            {enEdicion && <input type="hidden" name="id" value={enEdicion.id} />}
            <label className="completo">Cliente
              <select name="cliente" defaultValue={enEdicion?.cliente_id ?? ""} required>
                <option value="" disabled>Elige el cliente…</option>
                {datos.clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}{c.tipo_cliente === "iguala" ? "" : c.tipo_cliente ? ` (${TIPOS_CLIENTE[c.tipo_cliente]})` : " (sin tipo)"}</option>)}
              </select>
            </label>
            <label>Tipo de acuerdo
              <select name="tipo" defaultValue={enEdicion?.tipo ?? "normal"}>
                {Object.entries(TIPOS_ACUERDO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label>Servicio que se factura
              <select name="servicio" defaultValue={enEdicion?.servicio_id ?? ""} required>
                <option value="" disabled>Elige de la lista de precios…</option>
                {datos.servicios.map((s) => <option key={s.id} value={s.id}>{s.nombre} · RD${verMonto(s.precio)}</option>)}
              </select>
            </label>
            <label>Iguala mensual al empezar (sin ITBIS)<input name="monto" inputMode="decimal" defaultValue={enEdicion?.monto ?? ""} required /></label>
            <label>Inicio del contrato<input type="date" name="inicio" defaultValue={enEdicion?.inicio ?? hoy} required /></label>
            <label>Día de facturación (25 a 30)<input type="number" name="dia_facturacion" min={25} max={30} defaultValue={enEdicion?.dia_facturacion ?? 25} /></label>
            <label>Paga hasta el día (del mes siguiente)<input type="number" name="dia_pago" min={1} max={30} defaultValue={enEdicion?.dia_pago ?? DIA_DE_PAGO} /></label>
            <fieldset className="completo" style={{ border: 0, padding: 0, margin: 0 }}>
              <legend className="sub" style={{ margin: "0 0 8px" }}>
                Cambios de monto programados: desde qué mes rige cada monto nuevo. El sistema lo aplica solo. Para quitar uno, deja sus dos casillas vacías.
              </legend>
              <div className="ui-form-grilla">
                {Array.from({ length: Math.min(MAX_CAMBIOS, (enEdicion?.cambios.length ?? 0) + 2) }, (_, i) => {
                  const c = enEdicion?.cambios[i];
                  return (
                    <div key={i} className="ui-fila">
                      <label>Desde el mes<input type="month" name={`cambio${i}_mes`} defaultValue={c ? `${c.periodo.slice(0, 4)}-${c.periodo.slice(4)}` : ""} /></label>
                      <label>Monto (sin ITBIS)<input name={`cambio${i}_monto`} inputMode="decimal" defaultValue={c?.monto ?? ""} /></label>
                    </div>
                  );
                })}
              </div>
            </fieldset>
            <fieldset className="completo" style={{ border: 0, padding: 0, margin: 0 }}>
              <legend className="sub" style={{ margin: "0 0 8px" }}>
                Plan de Arranque o ajuste gradual: la tarifa especial (0 = mes gratis) rige hasta la fecha; después, la iguala de arriba.
              </legend>
              <div className="ui-form-grilla">
                <label>Tarifa especial<input name="tarifa_especial" inputMode="decimal" defaultValue={enEdicion?.tarifa_especial ?? ""} /></label>
                <label>Hasta<input type="date" name="tarifa_hasta" defaultValue={enEdicion?.tarifa_hasta ?? ""} /></label>
              </div>
            </fieldset>
            <fieldset className="completo" style={{ border: 0, padding: 0, margin: 0 }}>
              <legend className="sub" style={{ margin: "0 0 8px" }}>Acuerdo especial: la cuota se suma a la iguala hasta la fecha de término.</legend>
              <div className="ui-form-grilla">
                <label>Deuda total<input name="deuda" inputMode="decimal" defaultValue={enEdicion?.deuda ?? ""} /></label>
                <label>Cuota mensual<input name="cuota" inputMode="decimal" defaultValue={enEdicion?.cuota ?? ""} /></label>
                <label>Termina<input type="date" name="deuda_hasta" defaultValue={enEdicion?.deuda_hasta ?? ""} /></label>
              </div>
            </fieldset>
            <fieldset className="completo" style={{ border: 0, padding: 0, margin: 0 }}>
              <legend className="sub" style={{ margin: "0 0 8px" }}>Servicios incluidos en la iguala (lo demás es servicio adicional y se cotiza aparte)</legend>
              <div className="casillas">
                {SERVICIOS_INCLUIDOS.map(([k, v]) => (
                  <label key={k} className="casilla">
                    <input type="checkbox" name="incluidos" value={k} defaultChecked={enEdicion ? enEdicion.servicios_incluidos.includes(k) : true} /> {v}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="completo">Notas<input name="notas" defaultValue={enEdicion?.notas ?? ""} /></label>
            {enEdicion && (
              <label className="completo" style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <input type="checkbox" name="activo" defaultChecked={enEdicion.activo} style={{ minHeight: 0 }} /> Activo
              </label>
            )}
          </Formulario>
          {(enEdicion || sp.nuevo) && <div className="ui-fila ui-aparte"><Link className="ui-boton chico" href={`${base}?periodo=${periodo}`}>Cancelar</Link></div>}
        </Panel>
      )}
      <div className="ui-tabla" style={{ marginTop: mostrarFormulario ? 16 : 0 }}>
        <table>
          <thead><tr><th>Cliente</th><th>Tipo</th><th>Servicio</th><th className="num">Iguala</th><th>Especial</th><th>Inicio</th><th>Se factura</th><th>Paga hasta</th>{pone && <th />}</tr></thead>
          <tbody>
            {datos.acuerdos.map((a) => (
              <tr key={a.id} style={a.activo ? undefined : { opacity: 0.55 }}>
                <td><strong>{a.cliente}</strong>{!a.activo ? <> <Chip>Inactivo</Chip></> : a.cliente_inactivo ? <> <Chip tono="peligro">Cliente inactivo: no se factura</Chip></>
                  : a.cliente_no_fijo ? <> <Chip tono="aviso">No está como fijo: no se factura</Chip></> : ""}</td>
                <td>{TIPOS_ACUERDO[a.tipo]}</td>
                <td>{a.servicio}</td>
                <td className="num">
                  {verMonto(montoEn(a, actual))}
                  {a.cambios.filter((c) => c.periodo > actual).map((c) => <div key={c.periodo} className="sub" style={{ margin: 0 }}>{verMonto(c.monto)} desde {nombrePeriodo(c.periodo)}</div>)}
                </td>
                <td>
                  {a.tarifa_hasta ? <>RD${verMonto(a.tarifa_especial!)} hasta {verFecha(a.tarifa_hasta)}</> : ""}
                  {a.deuda_hasta ? <>Cuota RD${verMonto(a.cuota!)} hasta {verFecha(a.deuda_hasta)}</> : ""}
                  {!a.tarifa_hasta && !a.deuda_hasta && "—"}
                </td>
                <td>{verFecha(a.inicio)}</td>
                <td>Día {a.dia_facturacion}</td>
                <td>Día {a.dia_pago}</td>
                {pone && <td className="num"><Link className="ui-boton chico" href={`${base}?editar=${a.id}&periodo=${periodo}`}><Icono nombre="editar" />Editar</Link></td>}
              </tr>
            ))}
            {datos.acuerdos.length === 0 && <tr><td colSpan={9}>{pone ? "Todavía no hay acuerdos. Crea el primero con el formulario de arriba." : "Todavía no hay acuerdos. Los crean las administradoras."}</td></tr>}
          </tbody>
        </table>
      </div>
    </Pagina>
  );
}
