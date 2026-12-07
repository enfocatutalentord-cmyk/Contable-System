import Link from "next/link";
import { redirect } from "next/navigation";
import { misFirmas } from "@/lib/acceso";
import { exigirUsuario } from "@/lib/auth";
import { conEmpresa, db } from "@/lib/db";
import { verFecha } from "@/lib/montos";
import { REGIMENES } from "@/lib/permisos";
import { salir } from "../acciones-cuenta";
import { Chip, Pagina, Panel, Vacio } from "../ui/componentes";
import { Icono } from "../ui/icono";

export const metadata = { title: "Panel de la firma · Empire Tax & Legal" };

// Lo que hay dentro de cada cliente (mismo orden que el menú de app/e/[id]/menu.tsx).
const MODULOS = ["Ventas y cobros", "Cuentas por cobrar", "Compras y pagos", "Cuentas por pagar", "Contabilidad", "Libros", "Impuestos", "Historial de cambios"];

type Cliente = {
  id: string; nombre: string; rnc: string | null; regimen: string; activa: boolean; fecha_bloqueo: string | null; perfil: string | null;
};

export default async function PanelDeFirmas({ searchParams }: { searchParams: Promise<{ q?: string; sin_permiso?: string; inactivos?: string; bienvenida?: string }> }) {
  const usuario = await exigirUsuario();
  const sp = await searchParams;
  const q = (sp.q ?? "").trim().toLowerCase();
  const todas = await misFirmas(usuario.id);
  // Las firmas suspendidas desde la Consola de la plataforma no se muestran; si solo tiene esas, ve el aviso.
  const firmas = todas.filter((f) => !f.suspendida);
  if (!firmas.length && todas.length) redirect("/suspendida");
  // Con una sola firma (lo normal) se entra directo a «Inicio de la firma».
  if (firmas.length === 1) {
    const aviso = sp.bienvenida ? "?bienvenida=1" : sp.sin_permiso ? "?sin_permiso=1" : "";
    redirect(`/firma/${firmas[0].id}${aviso}`);
  }

  const porFirma = await Promise.all(firmas.map(async (f) => {
    // El administrador ve todos los clientes de la firma; el resto, los que tiene asignados.
    const clientes = await db()<Cliente[]>`
      SELECT e.id, e.nombre, e.rnc, e.regimen, e.activa, to_char(e.fecha_bloqueo, 'YYYY-MM-DD') AS fecha_bloqueo, p.nombre AS perfil
        FROM empresas e
        LEFT JOIN miembros m ON m.empresa_id = e.id AND m.usuario_id = ${usuario.id}
        LEFT JOIN perfiles p ON p.id = m.perfil_id
       WHERE e.firma_id = ${f.id} AND (${f.administrador} OR m.usuario_id IS NOT NULL)
       ORDER BY e.activa DESC, e.nombre`;
    const visibles = clientes
      .filter((c) => sp.inactivos === "1" || c.activa)
      .filter((c) => !q || c.nombre.toLowerCase().includes(q) || (c.rnc ?? "").includes(q.replace(/-/g, "")));
    const estados = await Promise.all(visibles.map((c) => conEmpresa(c.id, async (tx) => {
      const [r] = await tx<{ borradores: number; ultimo: string | null; mes: number }[]>`
        SELECT count(*) FILTER (WHERE estado = 'borrador')::int AS borradores,
               to_char(max(fecha) FILTER (WHERE estado = 'contabilizado'), 'YYYY-MM-DD') AS ultimo,
               count(*) FILTER (WHERE estado = 'contabilizado' AND fecha >= date_trunc('month', current_date))::int AS mes
          FROM asientos`;
      return r;
    })));
    return { firma: f, clientes: visibles.map((c, i) => ({ ...c, ...estados[i] })), total: clientes.length };
  }));

  return (
    <main className="ui-hoja">
      <Pagina
        migas={[{ texto: "Inicio" }]}
        titulo="Panel de la firma"
        descripcion={`Hola, ${usuario.nombre}.`}
        acciones={
          <>
            <Link className="ui-boton" href="/cuenta"><Icono nombre="usuario" />Mi cuenta</Link>
            <form action={salir}><button className="ui-boton">Salir</button></form>
          </>
        }
      >
        <div className="ui-avisos">
          {sp.bienvenida && <p className="ui-nota ok" role="status">Listo, tu contraseña quedó guardada. Desde ahora entras con tu correo y esa contraseña.</p>}
          {sp.sin_permiso && <p className="ui-nota aviso">Esa sección es solo para administradores de la firma.</p>}
        </div>
        <div className="ui-pila">
          {firmas.length === 0 ? (
            <Panel>
              <Vacio icono="usuarios" titulo="Tu usuario todavía no pertenece a ninguna firma."
                texto="Pide a un administrador de la firma que te agregue en «Equipo». Cuando lo haga, aquí verás los clientes que te asignó y, dentro de cada uno, todos sus módulos." />
            </Panel>
          ) : (
            <div className="ui-nota">
              <strong>Cómo se usa:</strong> aquí están los clientes de tu firma. <strong>Los módulos están dentro de cada cliente:</strong>{" "}
              toca el nombre de un cliente para abrir su menú.
              <div className="modulos-guia" aria-label="Módulos de cada cliente">
                {MODULOS.map((m) => <Chip key={m}>{m}</Chip>)}
              </div>
            </div>
          )}

          {porFirma.map(({ firma, clientes, total }) => (
            <Panel key={firma.id} titulo={`${firma.nombre}${firma.rnc ? ` · RNC ${firma.rnc}` : ""}`} acciones={firma.administrador && (
              <>
                <Link className="ui-boton chico" href={`/firma/${firma.id}`}>Abrir</Link>
                <Link className="ui-boton chico" href={`/firma/${firma.id}/equipo`}>Equipo</Link>
                <Link className="ui-boton chico" href={`/firma/${firma.id}/perfiles`}>Perfiles y permisos</Link>
                <Link className="ui-boton chico primario" href={`/firma/${firma.id}/clientes/nuevo`}><Icono nombre="mas" />Nuevo cliente</Link>
              </>
            )}>
              {total > 6 || q ? (
                <form className="ui-filtros">
                  <label style={{ flex: "1 1 260px" }}>Buscar cliente<input name="q" defaultValue={sp.q} placeholder="Nombre o RNC" /></label>
                  <label className="ui-casilla">
                    <input type="checkbox" name="inactivos" value="1" defaultChecked={sp.inactivos === "1"} /> Incluir inactivos
                  </label>
                  <button className="ui-boton">Buscar</button>
                </form>
              ) : null}
              {clientes.length === 0 ? (
                total > 0 ? <Vacio icono="buscar" titulo="Ningún cliente coincide con la búsqueda." /> : firma.administrador ? (
                  <Vacio icono="usuarios" titulo="Esta firma todavía no tiene clientes"
                    texto="Por eso no ves módulos. Al guardar el primero se le carga el catálogo de cuentas y la configuración de impuestos, y al abrirlo aparece el menú con todos los módulos."
                    accion={<Link className="ui-boton primario" href={`/firma/${firma.id}/clientes/nuevo`}><Icono nombre="mas" />Nuevo cliente</Link>} />
                ) : (
                  <Vacio icono="usuarios" titulo="Todavía no tienes clientes asignados"
                    texto="Por eso no ves módulos. Pide a un administrador de la firma que te asigne clientes en «Equipo»." />
                )
              ) : (
                <div className="ui-tabla">
                  <table>
                    <thead><tr><th>Cliente</th><th>Régimen</th><th className="num">Borradores</th><th className="num">Asientos del mes</th><th>Último asiento</th><th>Cerrado hasta</th><th>Tu acceso</th></tr></thead>
                    <tbody>
                      {clientes.map((c) => (
                        <tr key={c.id} style={c.activa ? undefined : { opacity: 0.55 }}>
                          <td>
                            <Link href={`/e/${c.id}`}><strong>{c.nombre}</strong></Link>
                            {c.rnc && <div className="sub" style={{ margin: 0 }}>{c.rnc}</div>}
                          </td>
                          <td>{REGIMENES[c.regimen]?.replace(/ \(.*\)/, "") ?? c.regimen}</td>
                          <td className="num">{c.borradores ? <Link href={`/e/${c.id}/asientos?estado=borrador`}>{c.borradores}</Link> : "—"}</td>
                          <td className="num">{c.mes}</td>
                          <td>{c.ultimo ? verFecha(c.ultimo) : "—"}</td>
                          <td>{c.fecha_bloqueo ? verFecha(c.fecha_bloqueo) : "—"}</td>
                          <td><Chip>{firma.administrador ? "Administrador" : c.perfil}</Chip></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          ))}
        </div>
      </Pagina>
    </main>
  );
}
