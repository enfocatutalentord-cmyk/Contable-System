import { Formulario } from "@/app/formulario";
import { Chip, Pagina, Panel } from "@/app/ui/componentes";
import { accesoFirma } from "@/lib/acceso";
import { db } from "@/lib/db";
import Link from "next/link";
import { SupervisionFirma } from "./supervision";
import { ModulosPersona } from "./modulos-persona";
import { MODULOS, type Modulos } from "@/lib/modulos";
import { ResponsableDe } from "./responsable-de";
import { auxiliarDe, responsabilidadesDe, responsableEntregas } from "@/lib/responsables";
import { leerNiveles } from "@/lib/permisos";
import { ROLES_ESCONDIDOS } from "@/lib/pestanas";
import { agregarPersona, enviarAcceso, guardarAccesos, guardarModulos, quitarDeFirma, reiniciarDosPasos } from "../../acciones";

export const metadata = { title: "Personas y accesos · Empire Tax & Legal" };

export default async function Equipo({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const { firma, usuario } = await accesoFirma(fid);
  const [responsabilidades, entregas, auxiliar] = await Promise.all([responsabilidadesDe(fid), responsableEntregas(fid), auxiliarDe(fid)]);
  const [personas, empresas, perfiles, accesos] = await Promise.all([
    db()<{ id: string; nombre: string; email: string; administrador: boolean; verificado: boolean; dos_pasos: boolean;
           permisos_clientes: string[] | null; pestanas_clientes: string[] | null; alcance: string; clientes: string[];
           permisos_empire: string[] | null; pestanas_empire: string[] | null; crear_clientes: boolean; plantillas: string[];
           permisos_por: string | null; permisos_en: Date | null; sin_negocio: boolean; modulos: Modulos | null }[]>`
      SELECT u.id, u.nombre, u.email, mf.administrador, u.correo_verificado IS NOT NULL AS verificado,
             u.dos_pasos_desde IS NOT NULL AS dos_pasos, mf.permisos_clientes, mf.pestanas_clientes, mf.alcance, mf.clientes::text[] AS clientes,
             mf.permisos_empire, mf.pestanas_empire, mf.crear_clientes, mf.plantillas, mf.permisos_por, mf.permisos_en, mf.sin_negocio, mf.modulos
        FROM miembros_firma mf JOIN usuarios u ON u.id = mf.usuario_id
       WHERE mf.firma_id = ${fid} ORDER BY mf.administrador DESC, u.nombre`,
    db()<{ id: string; nombre: string }[]>`SELECT id, nombre FROM empresas WHERE firma_id = ${fid} AND activa ORDER BY nombre`,
    db()<{ id: string; nombre: string; para_clientes: boolean; permisos: string[]; pestanas: string[] | null }[]>`
      SELECT id, nombre, para_clientes, permisos, pestanas FROM perfiles WHERE firma_id = ${fid} ORDER BY sistema DESC, nombre`.then((ps) => ps.filter((p) => !ROLES_ESCONDIDOS.includes(p.nombre))),
    db()<{ usuario_id: string; empresa_id: string; perfil_id: string }[]>`
      SELECT m.usuario_id, m.empresa_id, m.perfil_id FROM miembros m JOIN empresas e ON e.id = m.empresa_id WHERE e.firma_id = ${fid}`,
  ]);
  const acceso = (u: string, e: string) => accesos.find((a) => a.usuario_id === u && a.empresa_id === e)?.perfil_id ?? "";
  // Usuarios de clientes: no administran y todos sus roles son roles para clientes.
  const deCliente = new Set(perfiles.filter((p) => p.para_clientes).map((p) => p.id));
  const esDeCliente = (p: (typeof personas)[number]) => {
    const suyos = accesos.filter((a) => a.usuario_id === p.id);
    return !p.administrador && !p.permisos_clientes && !p.permisos_empire && suyos.length > 0 && suyos.every((a) => deCliente.has(a.perfil_id));
  };
  const sinDosPasos = personas.filter((p) => !esDeCliente(p) && !p.dos_pasos);
  const opcionesRol = (
    <>
      <optgroup label="Roles del equipo">{perfiles.filter((p) => !p.para_clientes).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</optgroup>
      <optgroup label="Roles para clientes">{perfiles.filter((p) => p.para_clientes).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</optgroup>
    </>
  );

  return (
    <Pagina
      migas={[{ texto: "Administración" }, { texto: "Personas y accesos" }]}
      titulo="Personas y accesos"
      descripcion={<>
        Las administradoras ven todo. A las demás personas del equipo se les marcan los módulos que trabajan, con «Acceso» o «Solo ver»;
        dentro de un módulo marcado ven todos los clientes. Los usuarios de un cliente solo ven su empresa. En «Responsable de» se elige qué
        trabajo le cae a cada persona.
      </>}
    >
      {!firma.exigir_dos_pasos && sinDosPasos.length > 0 && (
        <p className="ui-nota aviso" style={{ marginBottom: 14 }}>
          {sinDosPasos.length === 1 ? "1 persona del equipo no tiene" : `${sinDosPasos.length} personas del equipo no tienen`} la verificación en dos pasos
          ({sinDosPasos.map((p) => p.nombre).join(", ")}). <Link href={`/firma/${fid}/clientes/configuracion#datos-firma`}>Exigirla a todo el equipo en Datos de la firma</Link>:
          quien no la tenga la activa al entrar.
        </p>
      )}
      <div style={{ marginBottom: 20 }}>
      <Panel titulo="Agregar a una persona">
        <p className="sub" style={{ marginTop: 0 }}>Le llega un correo con un enlace para verificar su correo y crear su propia contraseña (vale 72 horas).</p>
        <Formulario accion={agregarPersona.bind(null, fid)} boton="Agregar" className="fila">
          <label style={{ flex: "1 1 220px" }}>Correo<input name="email" type="email" required /></label>
          <label style={{ flex: "1 1 200px" }}>Nombre (si es nueva)<input name="nombre" /></label>
          <label style={{ flex: "1 1 200px" }}>Cliente (solo si es usuario de un cliente)
            <select name="empresa" defaultValue="">
              <option value="">Ninguno por ahora</option>
              {empresas.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}
            </select>
          </label>
          <label style={{ flex: "1 1 200px" }}>Rol en ese cliente
            <select name="perfil" defaultValue="">
              <option value="">Elige…</option>
              {perfiles.filter((p) => p.para_clientes).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </select>
          </label>
          <label style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <input type="checkbox" name="administrador" style={{ minHeight: 0 }} /> Administrador de la firma (ve todo)
          </label>
        </Formulario>
      </Panel>
      </div>

      {[["Equipo de la firma", personas.filter((p) => !esDeCliente(p))], ["Usuarios de clientes", personas.filter(esDeCliente)]].map(([titulo, lista]) => (
        <section key={titulo as string}>
          <h2>{titulo as string}</h2>
          {(lista as typeof personas).length === 0 && <p className="sub">Nadie todavía.</p>}
      {(lista as typeof personas).map((p) => (
        <div key={p.id} className="tarjeta" style={{ marginBottom: 14, minWidth: 0 }}>
          <div className="entre">
            <div>
              <strong>{p.nombre}</strong>{p.id === usuario.id && " (tú)"}{p.administrador && <> <Chip tono="dorado">Administradora</Chip></>}{p.sin_negocio && <> <Chip>Sin negocio</Chip></>}
              <div className="sub" style={{ margin: 0 }}>
                {p.email} · {p.verificado ? "correo verificado" : <span className="error">correo sin verificar</span>}
                {" · "}{p.dos_pasos ? "verificación en dos pasos activa" : firma.exigir_dos_pasos ? <span className="error">sin verificación en dos pasos</span> : "sin verificación en dos pasos"}
              </div>
            </div>
            {p.id !== usuario.id && (
              <div className="fila" style={{ alignItems: "flex-start" }}>
                <Formulario accion={enviarAcceso.bind(null, fid, p.id)} boton={p.verificado ? "Enviar enlace para nueva contraseña" : "Reenviar invitación"} className="fila"><span /></Formulario>
                {p.dos_pasos && <Formulario accion={reiniciarDosPasos.bind(null, fid, p.id)} boton="Quitar verificación en dos pasos" className="fila"><span /></Formulario>}
                <Formulario accion={quitarDeFirma.bind(null, fid, p.id)} boton="Quitar de la firma" className="fila"><span /></Formulario>
              </div>
            )}
          </div>
          {titulo === "Equipo de la firma" && <ResponsableDe fid={fid} personaId={p.id} nombre={p.nombre.split(" ")[0]} lista={responsabilidades} entregas={entregas} auxiliar={auxiliar} />}
          {titulo === "Equipo de la firma" && !p.administrador && (
            <details style={{ margin: "12px 0" }}>
              <summary>
                <strong>Módulos</strong>
                <span className="sub"> · {p.modulos ? `${MODULOS.filter((x) => p.modulos![x.clave]).length} marcados${p.permisos_por ? ` · por ${p.permisos_por}` : ""}` : "sin marcar (sigue con el acceso anterior)"}</span>
              </summary>
              {!p.modulos && <p className="sub">Mientras no se guarden sus módulos, {p.nombre.split(" ")[0]} ve y hace lo mismo que hasta ahora.</p>}
              <Formulario accion={guardarModulos.bind(null, fid, p.id)} boton="Guardar módulos" className="">
                <ModulosPersona nombre={p.nombre.split(" ")[0]} inicial={p.modulos ?? {}} crearClientes={p.crear_clientes}
                  aprobar={leerNiveles(p.permisos_clientes ?? []).permisos.includes("aprobar")} conAprobacion={leerNiveles(p.permisos_clientes ?? []).conAprobacion.length > 0} />
              </Formulario>
            </details>
          )}
          <Formulario accion={guardarAccesos.bind(null, fid, p.id)} boton="Guardar accesos" className="">
            <label style={{ flexDirection: "row", alignItems: "center", gap: 6, margin: "12px 0" }}>
              <input type="checkbox" name="administrador" defaultChecked={p.administrador} style={{ minHeight: 0 }} /> Administrador de la firma (todos los clientes, todos los permisos)
            </label>
            <label style={{ flexDirection: "row", alignItems: "center", gap: 6, margin: "0 0 12px" }}>
              <input type="checkbox" name="sin_negocio" defaultChecked={p.sin_negocio} style={{ minHeight: 0 }} /> Sin Contabilidad Empire, presupuesto ni reportes del negocio (no los ve ni los abre)
            </label>
            {empresas.length > 0 && (titulo !== "Equipo de la firma" || (!p.modulos && !p.administrador)) && (
              <div className="ui-tabla" style={{ marginBottom: 12 }}>
                <table>
                  <thead><tr><th>Cliente</th><th>{titulo === "Equipo de la firma" ? "Acceso anterior (rol)" : "Rol"}</th></tr></thead>
                  <tbody>
                    {empresas.map((e) => (
                      <tr key={e.id}>
                        <td>{e.nombre}</td>
                        <td>
                          <select name={`acceso_${e.id}`} defaultValue={acceso(p.id, e.id)} aria-label={`Acceso de ${p.nombre} a ${e.nombre}`}>
                            <option value="">Sin acceso</option>
                            {opcionesRol}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Formulario>
        </div>
      ))}
        </section>
      ))}
      <SupervisionFirma fid={fid} />
    </Pagina>
  );
}
