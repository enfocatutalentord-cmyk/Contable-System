import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, Pagina, Panel } from "@/app/ui/componentes";
import { accesoEmpresa } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { casosDelSet } from "@/lib/ecf-set-db";
import { GRUPOS, grupoDe, grupoPendiente } from "@/lib/ecf-set-envio";
import { puede } from "@/lib/permisos";
import { consultarSetPruebas, enviarAprobacionesComerciales, enviarGrupoSet, prepararSimulacionAccion, subirSetPruebas } from "../../../ecf-set-acciones";

export const maxDuration = 300;   // enviar un grupo a la DGII toma un rato

export const metadata = { title: "Set de pruebas e-CF · Empire Tax & Legal" };

const ESTADOS: Record<string, { texto: string; tono: "neutro" | "ok" | "aviso" | "peligro" | "info" }> = {
  generado: { texto: "Firmado, sin enviar", tono: "info" }, enviado: { texto: "Enviado", tono: "aviso" },
  aceptado: { texto: "Aceptado", tono: "ok" }, rechazado: { texto: "Rechazado", tono: "peligro" }, error: { texto: "Error", tono: "peligro" },
};

// Certificación con la DGII (portal CerteCF, Paso 2): el Excel con el set de pruebas se convierte en un XML firmado por caso.
export default async function SetPruebas({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ paso?: string }> }) {
  const { id } = await params;
  const paso: 2 | 4 = (await searchParams).paso === "4" ? 4 : 2;
  const { permisos } = await accesoEmpresa(id);
  const editable = puede(permisos, "empresa");
  const casos = editable ? await conEmpresa(id, (tx) => casosDelSet(tx, paso)) : [];
  const ecf = casos.filter((c) => c.clase === "ecf");
  const rfce = casos.filter((c) => c.clase === "rfce");
  const consumo = ecf.filter((c) => c.tipo === "32" && Number(c.monto_total ?? 0) < 250000);
  const conAvisos = casos.filter((c) => c.avisos.length).length;
  const base = `/e/${id}/fiscal/ecf/pruebas/archivo`;
  const q = paso === 4 ? "paso=4&" : "";
  const aqui = `/e/${id}/fiscal/ecf/pruebas`;
  const toca = casos.length ? grupoPendiente(casos as never) : null;
  const enProceso = casos.filter((c) => c.estado === "enviado").length;

  return (
    <Pagina
      migas={[{ texto: "Impuestos" }, { texto: "Perfil fiscal", href: `/e/${id}/fiscal` }, { texto: "Factura electrónica", href: `/e/${id}/fiscal/ecf` }, { texto: "Set de pruebas" }]}
      titulo="Set de pruebas de la certificación"
      descripcion="Paso 2 del portal de la DGII: sube el Excel que descargaste en «Descargar comprobantes». El sistema arma el XML de cada caso con sus datos, lo valida contra el formato oficial y lo firma con tu certificado."
    >
      <div className="ui-pila">
        {!editable && <p className="ui-nota aviso">Solo quien tiene el permiso «empresa» ve y carga el set de pruebas.</p>}
        {editable && (
          <p className="fila">
            <Link className={paso === 2 ? "boton primario" : "boton"} href={aqui}>Pasos 2 y 3 · Datos y aprobaciones</Link>
            <Link className={paso === 4 ? "boton primario" : "boton"} href={`${aqui}?paso=4`}>Paso 4 · Simulación</Link>
          </p>
        )}
        {editable && paso === 4 && (
          <Panel titulo="Armar la simulación">
            <Formulario accion={prepararSimulacionAccion.bind(null, id)} boton={casos.length ? "Volver a armar la simulación" : "Armar y firmar la simulación"} className="fila"><span /></Formulario>
            <p className="sub">El portal pide los mismos tipos y cantidades del Paso 2, con números e-NCF nuevos. Se copia cada caso con su número nuevo (+100), las notas apuntan a los números nuevos y todo se firma con tu certificado. Solo se puede volver a armar mientras no se haya enviado ninguno. Aquí no se envía nada.</p>
          </Panel>
        )}
        {editable && paso === 2 && (
          <Panel titulo="Cargar el Excel">
            <Formulario accion={subirSetPruebas.bind(null, id)} boton="Armar y firmar los casos" className="fila">
              <label style={{ flex: "2 1 320px" }}>Excel del set de pruebas (.xlsx)
                <input type="file" name="set" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required />
              </label>
            </Formulario>
            <p className="sub">Se firma con tu certificado (el tuyo, o el principal de la empresa). Si ya cargaste uno, se reemplaza mientras no se haya enviado ningún caso. Este paso no envía nada a la DGII.</p>
          </Panel>
        )}
        {editable && paso === 2 && (
          <Panel titulo="Paso 3 · Aprobaciones comerciales">
            <Formulario accion={enviarAprobacionesComerciales.bind(null, id)} boton="Firmar y enviar las aprobaciones" className="fila">
              <label style={{ flex: "2 1 320px" }}>Excel de Aprobaciones Comerciales (.xlsx)
                <input type="file" name="aprobaciones" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required />
              </label>
            </Formulario>
            <p className="sub">Es el que baja el botón «Descargar aprobaciones comerciales» del Paso 3. Cada fila se firma con tu certificado y se manda a la DGII (certificación).</p>
          </Panel>
        )}
        {editable && casos.length > 0 && (
          <>
            <Cifras>
              <Cifra etiqueta="Comprobantes" valor={String(ecf.length)} nota="hoja ECF" />
              <Cifra etiqueta="Resúmenes de consumo" valor={String(rfce.length)} nota="hoja RFCE, menores a RD$250,000" />
              <Cifra etiqueta="Con avisos" valor={String(conAvisos)} tono={conAvisos ? "aviso" : "ok"} />
            </Cifras>
            <Panel titulo="Enviar a la DGII (CerteCF)">
              <p className="sub" style={{ marginTop: 0 }}>
                La DGII pide un orden: primero los comprobantes, después las notas y por último los resúmenes de consumo; cada grupo se envía cuando el anterior está aceptado.
                Se firma con tu certificado y se usan los servicios de certificación, no los de producción.
              </p>
              <div className="ui-tabla">
                <table>
                  <thead><tr><th>Orden</th><th>Qué</th><th>Casos</th><th>Aceptados</th></tr></thead>
                  <tbody>
                    {GRUPOS.map((g) => {
                      const del = casos.filter((c) => grupoDe(c) === g.n);
                      const ok = del.filter((c) => c.estado === "aceptado").length;
                      return (
                        <tr key={g.n}>
                          <td>{g.n}{toca?.n === g.n && <> <Chip tono="info">Sigue</Chip></>}</td>
                          <td>{g.nombre} <span className="sub">· {g.tipos}</span></td>
                          <td>{del.length}</td>
                          <td>{ok} de {del.length}</td>
                        </tr>
                      );
                    })}
                    <tr><td>4</td><td>Facturas de consumo íntegras <span className="sub">· 32 menores a RD$250,000: se cargan en el portal de la DGII cuando los resúmenes estén aceptados</span></td><td>{consumo.length}</td><td>en el portal</td></tr>
                  </tbody>
                </table>
              </div>
              <div className="fila" style={{ marginTop: 12 }}>
                {toca && <Formulario accion={enviarGrupoSet.bind(null, id, paso)} boton={`Enviar el grupo ${toca.n} a la DGII`} className="fila"><span /></Formulario>}
                {enProceso > 0 && <Formulario accion={consultarSetPruebas.bind(null, id, paso)} boton={`Consultar resultados (${enProceso} en proceso)`} className="fila"><span /></Formulario>}
              </div>
              {!toca && <p className="sub">Los tres grupos están aceptados. Falta cargar en el portal las facturas de consumo íntegras (botón «Facturas de consumo íntegras (.zip)» abajo).</p>}
            </Panel>
            <Panel titulo="Casos" total={`${casos.length}`} acciones={
              <span className="fila">
                <Link className="boton" href={`${base}?${q}`}>Todos (.zip)</Link>
                {rfce.length > 0 && <Link className="boton" href={`${base}?${q}grupo=rfce`}>Resúmenes (.zip)</Link>}
                {consumo.length > 0 && <Link className="boton" href={`${base}?${q}grupo=consumo`}>Facturas de consumo íntegras (.zip)</Link>}
                {paso === 4 && ecf.length > 0 && <Link className="boton" href={`${base}?paso=4&grupo=impresas`}>Representaciones impresas (.zip)</Link>}
              </span>
            }>
              <div className="ui-tabla">
                <table>
                  <thead><tr><th>Tipo</th><th>e-NCF</th><th>Qué es</th><th>Monto total</th><th>Código de seguridad</th><th>Estado</th><th>Avisos y respuesta de la DGII</th><th /></tr></thead>
                  <tbody>
                    {casos.map((c) => (
                      <tr key={c.id}>
                        <td>E{c.tipo}</td>
                        <td><code>{c.encf}</code></td>
                        <td>{c.clase === "rfce" ? "Resumen de consumo" : consumo.some((x) => x.id === c.id) ? "Factura de consumo íntegra" : "Comprobante"}</td>
                        <td>{c.monto_total ?? "—"}</td>
                        <td><code>{c.codigo_seguridad}</code></td>
                        <td><Chip tono={ESTADOS[c.estado]?.tono ?? "neutro"}>{ESTADOS[c.estado]?.texto ?? c.estado}</Chip></td>
                        <td>{[...c.avisos, ...(c.mensaje ? [c.mensaje] : [])].join("; ") || "—"}</td>
                        <td><Link href={`${base}?${q}caso=${c.id}`}>XML</Link></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="sub">Los XML se bajan tal como se firmaron: si les cambias algo, la firma deja de valer. </p>
            </Panel>
          </>
        )}
      </div>
    </Pagina>
  );
}
