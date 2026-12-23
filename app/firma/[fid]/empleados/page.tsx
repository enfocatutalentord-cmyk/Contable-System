import { BotonesLista } from "@/app/botones-lista";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Chip, Cifra, Cifras, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { Formulario } from "@/app/formulario";
import { accesoFirma, esUuid, exigirPermiso, soloCliente } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { historialDeSueldos, periodosDe, type Periodo } from "@/lib/desglose-sueldo";
import { cronologiaDe, fraseDeEvento, listarEmpleados, TIPOS_EVENTO, type Empleado, type Evento } from "@/lib/empleados-gestion";
import { clientesDeFirma } from "@/lib/firma";
import { aCentavos, deCentavos, hoyISO, verFecha, verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { agregarEmpleadoAccion, anotarAccion, cambiarEmpleadoAccion, reingresoAccion, salidaAccion } from "../../empleados-acciones";

export const metadata = { title: "Empleados por cliente · Empire Tax & Legal" };

// Reconstrucción · entrega 8a: los empleados de cada cliente y la historia de cada uno. Llevan sueldos: solo los ve quien puede editar la ficha del cliente.
export default async function Empleados({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ empresa?: string; ver?: string; salieron?: string }> }) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound(); // solo el equipo de la firma
  const clientes = (await clientesDeFirma(fid, usuario.id, firma.administrador)).filter((c) => c.estado_cliente !== "retirado" && c.estado_cliente !== "prospecto");
  const elegido = esUuid(sp.empresa ?? "") ? clientes.find((c) => c.id === sp.empresa) : undefined;

  let puedeVer = false;
  let lista: Empleado[] = [];
  if (elegido) {
    const { empresa, permisos } = await exigirPermiso(elegido.id, "ver");
    if (empresa.firma_id !== fid) notFound();
    puedeVer = puede(permisos, "empresa");
    if (puedeVer) lista = await conEmpresa(elegido.id, (tx) => listarEmpleados(tx));
  }
  const activos = lista.filter((e) => !e.salio);
  const salieron = lista.filter((e) => e.salio);
  const mostrarSalieron = sp.salieron === "1";
  const abierto = esUuid(sp.ver ?? "") ? lista.find((e) => e.id === sp.ver) : undefined;
  const eventos = abierto && elegido ? await conEmpresa(elegido.id, (tx) => cronologiaDe(tx, abierto.id)) : [];
  const sueldos = abierto && elegido ? periodosDe((await conEmpresa(elegido.id, historialDeSueldos)).get(abierto.id) ?? []) : [];
  const nomina = activos.reduce((s, e) => s + (e.sueldo ? aCentavos(e.sueldo) : 0n), 0n);
  const base = elegido ? `/firma/${fid}/empleados?empresa=${elegido.id}` : "";

  return (
    <Pagina
      migas={[{ texto: "Laboral" }, { texto: "Empleados por cliente" }]}
      titulo="Empleados por cliente"
      descripcion="Los empleados que tiene cada cliente, con sus datos, su sueldo y su historia: cuándo entraron, cuándo cambiaron de cargo o de sueldo, sus vacaciones y cuándo salieron. Con esta lista, las cartas, la nómina y las prestaciones no vuelven a pedir la cédula. Nadie se borra: quien se va queda como «salió»."
    >
      {elegido && puedeVer && (
        <div className="ui-filtros"><BotonesLista tipo="empleados" destino={elegido.id} importar={`/firma/${fid}/empleados/importar?cliente=${elegido.id}`} /></div>
      )}
      <form method="get" className="ui-filtros">
        <label style={{ flex: "2 1 260px" }}>Cliente
          <select name="empresa" required defaultValue={elegido?.id ?? ""}>
            <option value="" disabled>Elige el cliente</option>
            {clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        </label>
        <button className="ui-boton primario" type="submit">Continuar<Icono nombre="flecha" /></button>
      </form>

      {!elegido && <div className="ui-panel"><Vacio icono="usuarios" titulo="Elige un cliente" texto="Elige el cliente para ver sus empleados." /></div>}
      {elegido && !puedeVer && (
        <div className="ui-panel"><Vacio icono="info" titulo="Tu perfil no ve los empleados de este cliente" texto="Los empleados llevan sueldos: solo los ve quien puede editar la ficha del cliente." /></div>
      )}

      {elegido && puedeVer && (
        <>
          <h2 style={{ fontSize: "1.05rem", margin: "6px 0 10px" }}>{elegido.nombre}</h2>
          <Cifras>
            <Cifra etiqueta="Empleados hoy" valor={activos.length} />
            <Cifra etiqueta="Salieron" valor={salieron.length} href={mostrarSalieron ? base : `${base}&salieron=1`} activa={mostrarSalieron} nota={mostrarSalieron ? "Ocultar" : "Mostrar"} />
            <Cifra etiqueta="Sueldos al mes" valor={`RD$${verMonto(deCentavos(nomina))}`} nota="De los empleados de hoy" />
          </Cifras>

          {abierto ? (
            <Detalle fid={fid} empresaId={elegido.id} empleado={abierto} eventos={eventos} sueldos={sueldos} volver={`${base}${mostrarSalieron ? "&salieron=1" : ""}`} />
          ) : (
            <>
              <Panel titulo="Empleados de hoy">
                {activos.length === 0 ? (
                  <Vacio icono="usuarios" titulo="Todavía no hay empleados" texto="Agrégalos abajo: con su cédula, las cartas y la nómina los encuentran solos." />
                ) : <TablaEmpleados filas={activos} base={base} />}
              </Panel>
              {mostrarSalieron && (
                <Panel titulo="Los que salieron">
                  {salieron.length === 0 ? <p className="sub" style={{ margin: 0 }}>Nadie ha salido.</p> : <TablaEmpleados filas={salieron} base={base} />}
                </Panel>
              )}
              <Panel titulo="Agregar un empleado">
                <Formulario accion={agregarEmpleadoAccion.bind(null, fid, elegido.id)} boton="Agregar el empleado">
                  <CamposEmpleado />
                </Formulario>
              </Panel>
            </>
          )}
        </>
      )}
    </Pagina>
  );
}

function TablaEmpleados({ filas, base }: { filas: Empleado[]; base: string }) {
  return (
    <div className="ui-tabla">
      <table>
        <thead><tr><th>Nombre</th><th>Cédula</th><th>Cargo</th><th>Ingreso</th><th className="num">Sueldo RD$</th><th>Estado</th><th><span className="solo-lector">Abrir</span></th></tr></thead>
        <tbody>
          {filas.map((e) => (
            <tr key={e.id}>
              <td><Link href={`${base}&ver=${e.id}${e.salio ? "&salieron=1" : ""}`}>{e.nombre}</Link></td>
              <td>{e.cedula ?? "—"}</td>
              <td>{e.cargo ?? "—"}</td>
              <td>{e.fecha_ingreso ? verFecha(e.fecha_ingreso) : "—"}</td>
              <td className="num">{e.sueldo ? verMonto(e.sueldo) : "—"}</td>
              <td>{e.salio ? <Chip tono="neutro">Salió el {verFecha(e.salio)}</Chip> : <Chip tono="ok">Activo</Chip>}</td>
              <td><Link href={`${base}&ver=${e.id}${e.salio ? "&salieron=1" : ""}`}>Ver su historia</Link></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CamposEmpleado({ e }: { e?: Empleado }) {
  return (
    <div className="ui-filtros" style={{ alignItems: "flex-end" }}>
      <label style={{ flex: "2 1 220px" }}>Nombre completo<input name="nombre" required defaultValue={e?.nombre ?? ""} /></label>
      <label style={{ flex: "1 1 150px" }}>Cédula<input name="cedula" inputMode="numeric" placeholder="000-0000000-0" defaultValue={e?.cedula ?? ""} /></label>
      <label style={{ flex: "1 1 160px" }}>Cargo<input name="cargo" defaultValue={e?.cargo ?? ""} /></label>
      <label style={{ flex: "1 1 140px" }}>Fecha de ingreso<input name="fecha_ingreso" type="date" max={hoyISO()} defaultValue={e?.fecha_ingreso ?? ""} /></label>
      <label style={{ flex: "1 1 130px" }}>Sueldo RD$<input name="sueldo" inputMode="decimal" defaultValue={e?.sueldo ?? ""} /></label>
      {e && <label style={{ flex: "1 1 150px" }}>Cambios vigentes desde<input name="desde" type="date" max={hoyISO()} defaultValue={hoyISO()} /></label>}
      {e && <label style={{ flex: "2 1 220px" }}>Motivo del cambio de sueldo<input name="motivo" maxLength={200} placeholder="Aumento, ascenso, ajuste…" /></label>}
    </div>
  );
}

function Detalle({ fid, empresaId, empleado: e, eventos, sueldos, volver }: { fid: string; empresaId: string; empleado: Empleado; eventos: Evento[]; sueldos: Periodo[]; volver: string }) {
  return (
    <>
      <p><Link href={volver}>← Volver a la lista</Link></p>
      <Panel titulo={e.nombre} acciones={e.salio ? <Chip>Salió el {verFecha(e.salio)}{e.motivo_salida ? ` · ${e.motivo_salida}` : ""}</Chip> : <Chip tono="ok">Activo</Chip>}>
        <Formulario accion={cambiarEmpleadoAccion.bind(null, fid, empresaId, e.id)} boton="Guardar los cambios">
          <CamposEmpleado e={e} />
          <p className="sub" style={{ margin: "0 0 8px" }}>Si cambias el cargo o el sueldo, queda anotado en su cronología con la fecha de «Cambios vigentes desde».</p>
        </Formulario>
      </Panel>

      <Panel titulo="Historial de sueldo">
        {sueldos.length === 0 ? <p className="sub" style={{ margin: 0 }}>Todavía no tiene sueldo registrado.</p> : (
          <div className="ui-tabla">
            <table>
              <thead><tr><th>Desde</th><th>Hasta</th><th className="num">Sueldo mensual RD$</th><th>Motivo</th></tr></thead>
              <tbody>
                {[...sueldos].reverse().map((s) => (
                  <tr key={s.desde}>
                    <td>{verFecha(s.desde)}</td>
                    <td>{s.hasta ? verFecha(s.hasta) : "Hoy"}</td>
                    <td className="num">{verMonto(s.sueldo)}</td>
                    <td>{s.motivo ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="sub" style={{ marginBottom: 0 }}>La Navidad, las vacaciones y las prestaciones toman estos sueldos. Para anotar un sueldo anterior, guarda ese monto con su fecha en «Cambios vigentes desde» y después vuelve a guardar el actual con la suya.</p>
      </Panel>

      <Panel titulo="Su cronología">
        {eventos.length === 0 ? <p className="sub" style={{ margin: 0 }}>Todavía no hay nada anotado.</p> : (
          <div className="ui-tabla">
            <table>
              <thead><tr><th>Fecha</th><th>Qué pasó</th><th>Tipo</th><th>Lo anotó</th></tr></thead>
              <tbody>
                {eventos.map((ev) => (
                  <tr key={ev.id}>
                    <td>{verFecha(ev.fecha)}</td>
                    <td>{fraseDeEvento(ev, true)}</td>
                    <td>{TIPOS_EVENTO[ev.tipo] ?? ev.tipo}</td>
                    <td>{ev.quien ?? "El sistema"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel titulo="Anotar vacaciones o una nota">
        <Formulario accion={anotarAccion.bind(null, fid, empresaId, e.id)} boton="Anotar">
          <div className="ui-filtros" style={{ alignItems: "flex-end" }}>
            <label style={{ flex: "1 1 150px" }}>Qué
              <select name="tipo" defaultValue="vacaciones"><option value="vacaciones">Vacaciones</option><option value="nota">Nota</option></select>
            </label>
            <label style={{ flex: "1 1 140px" }}>Fecha (o desde)<input name="fecha" type="date" required defaultValue={hoyISO()} /></label>
            <label style={{ flex: "1 1 140px" }}>Hasta (vacaciones)<input name="hasta" type="date" /></label>
            <label style={{ flex: "3 1 260px" }}>Detalle<input name="detalle" maxLength={400} /></label>
          </div>
        </Formulario>
      </Panel>

      {e.salio ? (
        <Panel titulo="Volver a ingresar">
          <p className="sub" style={{ marginTop: 0 }}>Su fecha de ingreso pasa a ser la nueva (cuenta para sus prestaciones); la anterior queda en su cronología.</p>
          <Formulario accion={reingresoAccion.bind(null, fid, empresaId, e.id)} boton="Volver a ingresar">
            <label>Fecha en que vuelve a ingresar<input name="ingreso" type="date" required max={hoyISO()} defaultValue={hoyISO()} /></label>
          </Formulario>
        </Panel>
      ) : (
        <Panel titulo="Anotar su salida">
          <p className="sub" style={{ marginTop: 0 }}>No se borra: queda como «salió» con su fecha y su historia. Para las prestaciones, ábrelas en <Link href={`/firma/${fid}/laboral?empresa=${empresaId}`}>Prestaciones laborales</Link>.</p>
          <Formulario accion={salidaAccion.bind(null, fid, empresaId, e.id)} boton="Anotar la salida">
            <div className="ui-filtros" style={{ alignItems: "flex-end" }}>
              <label style={{ flex: "1 1 150px" }}>Fecha de salida<input name="salio" type="date" required max={hoyISO()} defaultValue={hoyISO()} /></label>
              <label style={{ flex: "3 1 260px" }}>Motivo (opcional)<input name="motivo" maxLength={200} placeholder="Renuncia, despido, desahucio, fin del contrato…" /></label>
            </div>
          </Formulario>
        </Panel>
      )}
    </>
  );
}
