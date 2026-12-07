import Link from "next/link";
import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Chip, Pagina, Panel } from "@/app/ui/componentes";
import { esUuid, exigirDuena } from "@/lib/acceso";
import { verFecha } from "@/lib/montos";
import { ACCIONES, detalleFirma, permisoSupervision, registrar, registroPlataforma, supervisionVigente } from "@/lib/plataforma";
import { iniciarSupervision, reactivarFirma, suspenderFirma, terminarSupervision } from "../acciones";

export const metadata = { title: "Firma · Consola de la plataforma" };

const fecha = (d: Date | null) => (d ? verFecha(d.toISOString().slice(0, 10)) : "—");
const fechaHora = (d: Date) => d.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "short", timeStyle: "short" });

// Detalle de una firma: administradores y lista de clientes (nombre y RNC), suspender o reactivar, y su registro.
// Cada vez que se abre queda en el registro, porque muestra nombres y correos de la firma.
export default async function DetalleFirma({ params }: { params: Promise<{ fid: string }> }) {
  const usuario = await exigirDuena();
  const { fid } = await params;
  if (!esUuid(fid)) notFound();
  const d = await detalleFirma(fid);
  if (!d) notFound();
  await registrar(usuario, d.firma, "ver_firma");
  const [registro, permiso, supervision] = await Promise.all([registroPlataforma(fid), permisoSupervision(fid), supervisionVigente(usuario.id, fid)]);
  const { firma } = d;
  return (
    <main className="ui-hoja">
      <Pagina
        migas={[{ texto: "Consola de la plataforma", href: "/plataforma" }, { texto: firma.nombre }]}
        titulo={firma.nombre}
        descripcion={
          <>
            {firma.rnc ? `RNC ${firma.rnc} · ` : ""}alta el {fecha(firma.creada)} · {firma.clientes} cliente{firma.clientes === 1 ? "" : "s"} · {firma.personas} persona{firma.personas === 1 ? "" : "s"}
            {" · "}verificación en dos pasos {firma.exigir_dos_pasos ? "exigida" : "no exigida"} · última entrada {fecha(firma.ultima_entrada)}
          </>
        }
        acciones={firma.suspendida_en ? <Chip tono="peligro">Suspendida</Chip> : <Chip tono="ok">Activa</Chip>}
      >
        <div className="ui-pila">
          {firma.suspendida_en ? (
            <Panel titulo={`Suspendida desde el ${fecha(firma.suspendida_en)}`}>
              <p style={{ marginTop: 0 }}>Motivo: {firma.suspendida_motivo}</p>
              <Formulario accion={reactivarFirma.bind(null, firma.id)} boton="Reactivar la firma">
                <label>Motivo de la reactivación<input name="motivo" required minLength={5} maxLength={300} /></label>
              </Formulario>
            </Panel>
          ) : (
            <Panel titulo="Suspender la firma">
              <p className="sub" style={{ marginTop: 0 }}>Nadie de la firma podrá entrar y verá un aviso con el correo de la plataforma. Sus datos no se borran y se puede reactivar.</p>
              <Formulario accion={suspenderFirma.bind(null, firma.id)} boton="Suspender la firma">
                <label>Motivo<input name="motivo" required minLength={5} maxLength={300} /></label>
              </Formulario>
            </Panel>
          )}

          <Panel titulo="Supervisión en solo lectura">
            {supervision ? (
              <>
                <p className="ui-nota ok">Supervisión abierta hasta el {fechaHora(supervision.expira)} · motivo: {supervision.motivo}. Entra al cliente desde la lista de abajo.</p>
                <form action={terminarSupervision.bind(null, firma.id)} style={{ marginTop: 10 }}><button className="ui-boton">Terminar la supervisión</button></form>
              </>
            ) : permiso ? (
              <>
                <p className="sub" style={{ marginTop: 0 }}>La firma la permite {permiso.hasta ? `hasta el ${fechaHora(permiso.hasta)}` : "hasta que la quite"}. La entrada dura una hora y la firma ve el motivo.</p>
                <Formulario accion={iniciarSupervision.bind(null, firma.id)} boton="Entrar como supervisora">
                  <label>Para qué entras<input name="motivo" required minLength={5} maxLength={300} /></label>
                </Formulario>
              </>
            ) : (
              <p className="sub" style={{ margin: 0 }}>La firma no ha permitido la supervisión. Un administrador de la firma la permite en Personas y accesos.</p>
            )}
          </Panel>

          <Panel titulo="Administradores">
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Nombre</th><th>Correo</th><th>Dos pasos</th></tr></thead>
                <tbody>
                  {d.administradores.map((a) => <tr key={a.email}><td>{a.nombre}</td><td>{a.email}</td><td>{a.dos_pasos ? <Chip tono="ok">Activa</Chip> : <Chip>No</Chip>}</td></tr>)}
                  {!d.administradores.length && <tr><td colSpan={3} className="sub">Sin administradores.</td></tr>}
                </tbody>
              </table>
            </div>
          </Panel>

          <Panel titulo="Clientes">
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Cliente</th><th>RNC</th><th>Estado</th></tr></thead>
                <tbody>
                  {d.clientes.map((c) => <tr key={c.id}><td>{supervision ? <Link href={`/e/${c.id}`}>{c.nombre}</Link> : c.nombre}</td><td>{c.rnc ?? "—"}</td><td>{c.activa ? <Chip tono="ok">Activo</Chip> : <Chip>Inactivo</Chip>}</td></tr>)}
                  {!d.clientes.length && <tr><td colSpan={3} className="sub">Sin clientes.</td></tr>}
                </tbody>
              </table>
            </div>
          </Panel>

          <Panel titulo="Registro de esta firma">
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Cuándo</th><th>Quién</th><th>Qué</th><th>Motivo</th></tr></thead>
                <tbody>
                  {registro.map((r) => <tr key={r.id}><td>{fechaHora(r.en)}</td><td>{r.usuario_nombre}</td><td>{ACCIONES[r.accion] ?? r.accion}</td><td>{r.motivo ?? ""}</td></tr>)}
                </tbody>
              </table>
            </div>
          </Panel>
        </div>
      </Pagina>
    </main>
  );
}
