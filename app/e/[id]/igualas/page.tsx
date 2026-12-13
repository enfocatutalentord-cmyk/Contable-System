import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoEmpresa } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { DIA_DE_PAGO, esPeriodo, igualaDelMes, MAX_CAMBIOS, montoEn, nombrePeriodo, periodoDe, SERVICIOS_INCLUIDOS, sumarMeses, TIPOS_ACUERDO } from "@/lib/igualas";
import { avisosDe, igualasDelPeriodo, ir2PorCobrar, listarAcuerdos, listarMensualidades, prepararIgualas, SERVICIO_SISTEMA } from "@/lib/igualas-db";
import { arranqueDeEmpresa } from "@/lib/arranque";
import { hoyISO, verFecha, verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { puedeVer } from "@/lib/pestanas";
import { guardarAcuerdo, guardarMensualidadAccion, marcarIr2Accion, prepararMes, revisarYEmitirMes, verificarIgualaAccion } from "../igualas-acciones";
import { EnviarWhatsApp } from "@/app/whatsapp";
import { enviarIgualasPorCorreo } from "../correo-acciones";
import { estadoCorreos } from "@/lib/correo-facturas";
import { TIPOS_CLIENTE } from "@/lib/ficha";
import { dondeEmiteEcf, emisorEcf, tocaEcf } from "@/lib/ventas";
import { listarSuspensiones, queFalta } from "@/lib/suspensiones";

export const metadata = { title: "Igualas · Empire Tax & Legal" };

// Igualas: el acuerdo de cada cliente, la mensualidad del sistema y las facturas del mes. Desde el día de facturación de cada cliente su
// factura se prepara sola como borrador (cada madrugada, y también al abrir esta pantalla); con un clic se revisa y se emite. Si la empresa se
// marca como emisora de factura electrónica, desde esa fecha el borrador se emite fuera y se registra con su e-NCF.

export default async function Igualas({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ periodo?: string; editar?: string; nuevo?: string; sistema?: string }>;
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
    const acuerdos = await listarAcuerdos(tx);
    const arranque = await arranqueDeEmpresa(tx);
    return {
      acuerdos, arranque,
      mensualidades: await listarMensualidades(tx),
      ir2: await ir2PorCobrar(tx, acuerdos, hoy, arranque),
      ultima: (await tx<{ fecha: string; creadas: number; errores: string[] }[]>`
        SELECT to_char(fecha, 'YYYY-MM-DD') AS fecha, creadas, errores FROM generaciones_igualas ORDER BY fecha DESC LIMIT 1`)[0],
      precioSistema: (await tx<{ precio: string }[]>`SELECT precio::text FROM servicios WHERE pago_sistema`)[0]?.precio,
      mes: await igualasDelPeriodo(tx, periodo),
      suspendidos: await listarSuspensiones(tx, { abiertas: true }),
      ecf: await emisorEcf(tx, id),
      clientes: await tx<{ id: string; nombre: string; tipo_cliente: string | null }[]>`SELECT id, nombre, tipo_cliente FROM clientes WHERE activo ORDER BY (tipo_cliente = 'iguala') DESC NULLS LAST, nombre`,
      servicios: await tx<{ id: string; nombre: string; precio: string }[]>`SELECT id, nombre, precio::text FROM servicios WHERE activo AND NOT pago_sistema ORDER BY nombre`,
    };
  });
  // Correo de las igualas emitidas: cuál ya salió y cuál no.
  const correos = await conEmpresa(id, (tx) => estadoCorreos(tx, datos.mes.filter((f) => f.estado === "emitida" && f.factura_id).map((f) => f.factura_id!)));
  const envia = puede(permisos, "exportar") && !paraClientes;
  const avisos = avisosDe(datos.acuerdos, hoy, datos.arranque);
  // Las condiciones (montos) las ponen las administradoras; el equipo verifica, envía y registra pagos.
  const pone = registra && adminFirma;
  const enEdicion = pone ? datos.acuerdos.find((a) => a.id === sp.editar) : undefined;
  const mostrarFormulario = pone && (enEdicion || sp.nuevo || datos.acuerdos.length === 0);
  const porAcuerdo = new Map(datos.acuerdos.map((a) => [a.id, a]));
  const borradores = datos.mes.filter((f) => f.estado === "borrador");
  // Factura electrónica: los borradores que ya le tocan como e-CF no se emiten aquí; se registran con su e-NCF.
  const esElectronico = (f: (typeof datos.mes)[number]) => f.estado === "borrador" && !!f.fecha && !!f.tipo_ncf && tocaEcf(datos.ecf, f.fecha, f.tipo_ncf);
  const electronicos = borradores.filter(esElectronico).length;
  const conComprobanteB = borradores.length - electronicos;
  const emitidas = datos.mes.filter((f) => f.estado === "emitida");
  const verificadas = emitidas.filter((f) => f.verificada_por).length;
  const cobrosEnviados = emitidas.filter((f) => f.cobro_enviado).length;
  const cobra = puede(permisos, "contabilizar") && puedeVer(pestanas, "/cobros");
  const porEnviar = emitidas.filter((f) => f.factura_id && correos.get(f.factura_id) !== "enviado").length;
  const suma = (fs: typeof datos.mes) => fs.reduce((s, f) => s + Number(f.total ?? 0), 0);
  const base = `/e/${id}/igualas`;
  const sistemaDe = new Map(datos.mensualidades.filter((m) => m.activa && periodoDe(m.desde) <= periodo).map((m) => [m.cliente_id, m]));
  const enSistema = pone ? datos.mensualidades.find((m) => m.id === sp.sistema) : undefined;
  const formularioSistema = pone && (!!enSistema || sp.sistema === "nuevo");

  return (
    <Pagina
      migas={[{ texto: "Facturación" }, { texto: "Igualas" }]}
      titulo="Igualas"
      descripcion="Se facturan del 25 al 30: desde el día de cada cliente su factura se prepara sola como borrador (sin NCF); con un clic la revisas y la emites. El día 30 se envía el cobro por WhatsApp con el estado de cuenta, y cada cliente paga hasta su día de pago (si no se dice otro, el 5); el pago se registra con su voucher. Solo los clientes fijos generan iguala."
      acciones={pone && !mostrarFormulario ? <Link className="ui-boton primario" href={`${base}?nuevo=1`}><Icono nombre="mas" />Nuevo acuerdo</Link> : undefined}
    >
      {avisos.length > 0 && (
        <Panel titulo={`Avisos`} total={avisos.length}>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {avisos.map((a, i) => (
              <li key={i} style={{ marginBottom: 8 }}><strong>{a.acuerdo.cliente}:</strong> {a.texto}</li>
            ))}
          </ul>
        </Panel>
      )}

      {datos.ir2.length > 0 && (
        <Panel titulo={`IR-2 por cobrar aparte`} total={datos.ir2.length}>
          <p className="sub" style={{ marginTop: 0 }}>La declaración anual no va en la iguala: se cobra aparte, como mínimo una iguala extra. Cuando la factures, márcalo para que no se recuerde más este año.</p>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {datos.ir2.map((x) => (
              <li key={x.clienteId} style={{ marginBottom: 8 }}>
                <strong>{x.cliente}:</strong> ejercicio cerrado el {verFecha(x.cierre)} (el IR-2 vence el {verFecha(x.vence)}). Mínimo RD${verMonto(x.iguala)}.
                <div className="ui-fila">
                  {puedeVer(pestanas, "/facturas") && <Link className="ui-boton chico" href={`/e/${id}/facturas/nueva`}>Facturar</Link>}
                  {registra && <Formulario accion={marcarIr2Accion.bind(null, id, x.clienteId, x.ejercicio)} boton="Ya se cobró" className="fila boton-chico"><span /></Formulario>}
                </div>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {datos.suspendidos.length > 0 && (
        <Panel titulo={`Suspendidos por falta de pago`} total={datos.suspendidos.length}>
          <p className="sub" style={{ marginTop: 0 }}>Mientras sigan así no se les prepara iguala ni se les abren trabajos nuevos.</p>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {datos.suspendidos.map((s) => (
              <li key={s.id} style={{ marginBottom: 8 }}>
                <strong>{s.cliente}:</strong> desde el {verFecha(s.desde)}; {queFalta(s)}.
                {puedeVer(pestanas, "/cxc") && <> <Link href={`/e/${id}/cxc/lista?cliente=${s.cliente_id}`}>Abrir</Link></>}
              </li>
            ))}
          </ul>
        </Panel>
      )}

      <nav className="ui-filtros" style={{ marginTop: avisos.length ? 16 : 0 }} aria-label="Mes">
        <Link className="ui-boton" href={`${base}?periodo=${sumarMeses(periodo, -1)}`}><Icono nombre="atras" />{nombrePeriodo(sumarMeses(periodo, -1))}</Link>
        <strong style={{ textTransform: "capitalize", minWidth: 130, textAlign: "center" }}>{nombrePeriodo(periodo)}</strong>
        <Link className="ui-boton" href={`${base}?periodo=${sumarMeses(periodo, 1)}`}>{nombrePeriodo(sumarMeses(periodo, 1))}<Icono nombre="flecha" /></Link>
        {periodo !== actual && <Link href={base}>Ir al mes actual</Link>}
      </nav>

      <Cifras>
        <Cifra etiqueta="Acuerdos activos" valor={datos.acuerdos.filter((a) => a.activo).length} />
        <Cifra etiqueta="Borradores por revisar" valor={borradores.length} tono={borradores.length ? "aviso" : "neutro"} />
        <Cifra etiqueta="Emitidas" valor={emitidas.length} tono="ok" />
        <Cifra etiqueta="Verificadas" valor={`${verificadas} de ${emitidas.length}`} tono={verificadas < emitidas.length ? "aviso" : "ok"} />
        <Cifra etiqueta="Cobros enviados" valor={`${cobrosEnviados} de ${emitidas.length}`} />
        <Cifra etiqueta="Total del mes con ITBIS" valor={`RD$ ${verMonto(suma(datos.mes))}`} />
      </Cifras>

      <div className="ui-fila" style={{ marginBottom: 14 }}>
        {registra && <Formulario accion={prepararMes.bind(null, id, periodo)} boton="Preparar todas las del mes" className="fila"><span /></Formulario>}
        {puede(permisos, "contabilizar") && conComprobanteB > 0 && (
          <Formulario accion={revisarYEmitirMes.bind(null, id, periodo, null)} boton={`Revisar y emitir ${conComprobanteB === 1 ? "el borrador" : `los ${conComprobanteB} borradores`}`} className="fila"><span /></Formulario>
        )}
        {envia && emitidas.length > 0 && (
          <Formulario accion={enviarIgualasPorCorreo.bind(null, id, periodo)}
            boton={porEnviar ? `Enviar por correo ${porEnviar === 1 ? "la emitida" : `las ${porEnviar} emitidas`}` : "Enviar por correo las emitidas"} className="fila"><span /></Formulario>
        )}
      </div>

      {electronicos > 0 && (
        <p className="ui-nota aviso">
          Ya se emite factura electrónica{datos.ecf.ecf_desde ? ` desde el ${verFecha(datos.ecf.ecf_desde)}` : ""}: {electronicos === 1 ? "emite el borrador" : `emite cada uno de los ${electronicos} borradores`} en {dondeEmiteEcf(datos.ecf)} y
          después usa «Registrar e-CF» para anotar su e-NCF. Al registrarla queda verificada y lista para enviar.
        </p>
      )}

      {datos.ultima && (
        <p className="sub" style={{ marginTop: 0 }}>
          Última preparación automática: {verFecha(datos.ultima.fecha)}, {datos.ultima.creadas === 1 ? "1 borrador nuevo" : `${datos.ultima.creadas} borradores nuevos`}.
          {datos.ultima.errores.length > 0 && <> <strong>No se pudieron preparar: {datos.ultima.errores.join("; ")}.</strong></>}
        </p>
      )}

      {datos.mes.length === 0 ? (
        <div className="ui-panel"><Vacio icono="calendario" titulo="Todavía no hay acuerdos de iguala" texto="Crea el primer acuerdo y cada mes se prepara su factura sola." /></div>
      ) : (
        <div className="ui-tabla" style={{ marginBottom: 24 }}>
          <table>
            <thead><tr><th>Cliente</th><th>Acuerdo</th><th>Le toca</th><th>Estado</th><th>Verificación</th><th>Cobro y pago</th><th>Correo</th><th className="num">Total</th></tr></thead>
            <tbody>
              {datos.mes.map((f) => {
                const a = f.acuerdo_id ? porAcuerdo.get(f.acuerdo_id) : undefined;
                const calculo = a ? igualaDelMes(a, periodo) : null;
                const sistema = sistemaDe.get(f.cliente_id);
                const subio = !!a?.confirmados.some((x) => sumarMeses(periodoDe(x), 1) === periodo);
                const estadoCorreo = f.factura_id ? correos.get(f.factura_id) : undefined;
                return (
                  <tr key={f.acuerdo_id ?? f.mensualidad_id}>
                    <td><strong>{f.cliente}</strong></td>
                    <td>{f.tipo ? TIPOS_ACUERDO[f.tipo] : "Solo el sistema"}</td>
                    <td>
                      {!f.acuerdo_id ? (sistema ? <>{SERVICIO_SISTEMA} · RD${verMonto(sistema.monto)}</> : "—")
                        : a?.cliente_inactivo && !f.factura_id ? <Chip tono="peligro">Cliente inactivo: no se factura</Chip>
                        : a?.cliente_no_fijo && !f.factura_id ? <Chip tono="aviso">No está como cliente fijo: no se factura</Chip>
                        : a?.cliente_suspendido && !f.factura_id ? <Chip tono="peligro">Suspendido: no se factura</Chip>
                        : calculo ? <>{verFecha(calculo.fecha)} · RD${verMonto(calculo.total, false)}{calculo.nota && <div className="sub" style={{ margin: 0 }}>{calculo.nota}</div>}
                        {subio && <div className="sub" style={{ margin: 0 }}>Desde este mes con el aumento anual de 10 %</div>}
                        {sistema && <div className="sub" style={{ margin: 0 }}>Más el sistema: RD${verMonto(sistema.monto)}</div>}
                        {f.cargo_app_pct && <div className="sub" style={{ margin: 0 }}>La factura suma el cargo por la aplicación ({Number(f.cargo_app_pct)} %)</div>}</> : "Antes del inicio del contrato"}
                    </td>
                    <td>
                      {f.factura_id
                        ? <><Link href={`/e/${id}/facturas/${f.factura_id}`}>{f.estado === "emitida" ? <Chip tono="ok">Emitida · {f.ncf}</Chip> : <Chip tono="aviso">Borrador</Chip>}</Link>
                          {f.estado === "borrador" && f.detalle && <div className="sub" style={{ margin: 0 }}>{f.detalle}</div>}
                          {a?.cliente_inactivo && f.estado === "borrador" && <div><Chip tono="peligro">Cliente inactivo</Chip></div>}
                          {a?.cliente_suspendido && f.estado === "borrador" && <div><Chip tono="peligro">Cliente suspendido</Chip></div>}
                          {f.estado === "borrador" && puede(permisos, "contabilizar") && (esElectronico(f)
                            ? puedeVer(pestanas, "/facturas") && <div><Link className="ui-boton chico" href={`/e/${id}/facturas/${f.factura_id}`}>Registrar e-CF</Link></div>
                            : <Formulario accion={revisarYEmitirMes.bind(null, id, periodo, f.factura_id)} boton="Revisar y emitir" className="fila boton-chico"><span /></Formulario>)}</>
                        : a?.cliente_inactivo || a?.cliente_no_fijo || a?.cliente_suspendido ? "—" : calculo && calculo.total === 0n ? <Chip tono="info">Mes gratis</Chip> : <Chip>Sin preparar</Chip>}
                    </td>
                    <td>
                      {!f.factura_id || f.estado !== "emitida" ? "—" : f.verificada_por ? <Chip tono="ok" titulo={`Verificada por ${f.verificada_por}`}>Verificada · {f.verificada_por}</Chip>
                        : registra ? <Formulario accion={verificarIgualaAccion.bind(null, id, f.factura_id)} boton="Verificar" className="fila boton-chico"><span /></Formulario>
                          : <Chip tono="aviso">Sin verificar</Chip>}
                    </td>
                    <td>
                      {f.estado !== "emitida" || !f.factura_id ? "—" : Number(f.saldo) <= 0 ? <Chip tono="ok">Pagada</Chip> : (
                        <div className="ui-fila">
                          {f.cobro_enviado && <Chip tono="info">Cobro enviado el {verFecha(f.cobro_enviado)}</Chip>}
                          {envia && f.verificada_por && <EnviarWhatsApp empresaId={id} clave={f.acuerdo_id ? "cobro_iguala" : "envio_factura"} docRef={{ tipo: "factura", id: f.factura_id }} etiqueta={f.cobro_enviado ? "Reenviar" : "Enviar cobro"} />}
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

      <h2>Mensualidad del sistema</h2>
      <p className="sub" style={{ marginTop: 0 }}>
        Los clientes que usan el sistema (Vendario) pagan su mensualidad. Con iguala sale como segunda línea de la misma factura; sin iguala, en su propia factura.
        {datos.precioSistema !== undefined && Number(datos.precioSistema) > 0 && <> Precio del catálogo: RD${verMonto(datos.precioSistema)}.</>}
      </p>
      {pone && !formularioSistema && <p><Link className="ui-boton" href={`${base}?sistema=nuevo&periodo=${periodo}`}><Icono nombre="mas" />Poner mensualidad a un cliente</Link></p>}
      {formularioSistema && (
        <Panel titulo={enSistema ? `Mensualidad de ${enSistema.cliente}` : "Nueva mensualidad del sistema"}>
          <Formulario key={enSistema?.id ?? "nueva"} accion={guardarMensualidadAccion.bind(null, id)} boton="Guardar mensualidad" className="ui-form-grilla">
            {enSistema ? <input type="hidden" name="cliente" value={enSistema.cliente_id} /> : (
              <>
                <input type="hidden" name="nuevo" value="1" />
                <label className="completo">Cliente
                  <select name="cliente" defaultValue="" required>
                    <option value="" disabled>Elige el cliente…</option>
                    {datos.clientes.filter((c) => !datos.mensualidades.some((m) => m.cliente_id === c.id)).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                  </select>
                </label>
              </>
            )}
            <label>Cargo mensual (sin ITBIS)<input name="monto" inputMode="decimal" required defaultValue={enSistema?.monto ?? (Number(datos.precioSistema) > 0 ? datos.precioSistema : "")} /></label>
            <label>Se cobra desde<input type="date" name="desde" defaultValue={enSistema?.desde ?? hoy} required /></label>
            <label>Día de facturación si no tiene iguala<input type="number" name="dia_facturacion" min={25} max={30} defaultValue={enSistema?.dia_facturacion ?? 25} /></label>
            <label>Paga hasta el día si no tiene iguala<input type="number" name="dia_pago" min={1} max={30} defaultValue={enSistema?.dia_pago ?? DIA_DE_PAGO} /></label>
            {enSistema && (
              <label className="completo" style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <input type="checkbox" name="activa" defaultChecked={enSistema.activa} style={{ minHeight: 0 }} /> Activa
              </label>
            )}
          </Formulario>
          <div className="ui-fila ui-aparte"><Link className="ui-boton chico" href={`${base}?periodo=${periodo}`}>Cancelar</Link></div>
        </Panel>
      )}
      {datos.mensualidades.length > 0 && (
        <div className="ui-tabla" style={{ margin: "12px 0 24px" }}>
          <table>
            <thead><tr><th>Cliente</th><th className="num">Mensualidad</th><th>Se cobra desde</th><th>Estado</th>{pone && <th />}</tr></thead>
            <tbody>
              {datos.mensualidades.map((m) => (
                <tr key={m.id} style={m.activa ? undefined : { opacity: 0.55 }}>
                  <td><strong>{m.cliente}</strong></td>
                  <td className="num">{verMonto(m.monto)}</td>
                  <td>{verFecha(m.desde)}</td>
                  <td>{!m.activa ? <Chip>Inactiva</Chip> : m.cliente_inactivo ? <Chip tono="peligro">Cliente inactivo: no se factura</Chip> : m.cliente_suspendido ? <Chip tono="peligro">Suspendido: no se factura</Chip> : <Chip tono="ok">Activa</Chip>}</td>
                  {pone && <td className="num"><Link className="ui-boton chico" href={`${base}?sistema=${m.id}&periodo=${periodo}`}><Icono nombre="editar" />Editar</Link></td>}
                </tr>
              ))}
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
                  : a.cliente_no_fijo ? <> <Chip tono="aviso">No está como fijo: no se factura</Chip></> : a.cliente_suspendido ? <> <Chip tono="peligro">Suspendido: no se factura</Chip></> : ""}</td>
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
