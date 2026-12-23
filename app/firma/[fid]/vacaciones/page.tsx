import { notFound } from "next/navigation";
import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Chip, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoFirma, esUuid, exigirPermiso, soloCliente } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { clientesDeFirma } from "@/lib/firma";
import { deCentavos, hoyISO, verFecha, verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { empleadosConVacaciones, vacacionesDe, type FilaVac } from "@/lib/vacaciones";
import { guardarVacaciones } from "../../vacaciones-acciones";

export const metadata = { title: "Vacaciones · Empire Tax & Legal" };

const ESTADOS: Record<FilaVac["estado"], { texto: string; tono: "ok" | "aviso" | "info" }> = {
  toca: { texto: "Le tocan", tono: "aviso" }, pronto: { texto: "Le tocan pronto", tono: "aviso" }, anotadas: { texto: "Anotadas", tono: "ok" },
  primer_anio: { texto: "No ha cumplido el año", tono: "info" }, sin_fecha: { texto: "Falta la fecha de ingreso", tono: "info" },
};

export default async function Vacaciones({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ empresa?: string; base?: string }> }) {
  const { fid } = await params;
  const sp = await searchParams;
  const base = sp.base === "promedio" ? "promedio" : "ultimo";
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const clientes = (await clientesDeFirma(fid, usuario.id, firma.administrador)).filter((c) => c.estado_cliente !== "retirado" && c.estado_cliente !== "prospecto");
  const elegido = esUuid(sp.empresa ?? "") ? clientes.find((c) => c.id === sp.empresa) : undefined;
  let filas: FilaVac[] = [], ve = false, guarda = false, baja = false;
  if (elegido) {
    const { empresa, permisos } = await exigirPermiso(elegido.id, "ver");
    if (empresa.firma_id !== fid) notFound();
    ve = puede(permisos, "empresa");
    guarda = ve && puede(permisos, "adjuntar");
    baja = ve && puede(permisos, "exportar");
    if (ve) filas = (await conEmpresa(elegido.id, (tx) => empleadosConVacaciones(tx, base, hoyISO()))).map((e) => vacacionesDe(e, hoyISO()));
  }
  const hay = filas.some((f) => f.dias > 0);
  return (
    <Pagina migas={[{ texto: "Laboral" }, { texto: "Vacaciones" }]} titulo="Vacaciones"
      descripcion="Lo que le toca a cada empleado de un cliente según su fecha de ingreso y su sueldo (Código de Trabajo, arts. 177 a 184). El sistema avisa desde 30 días antes.">
      <form method="get" className="ui-filtros">
        <label style={{ flex: "2 1 260px" }}>Cliente
          <select name="empresa" required defaultValue={elegido?.id ?? ""}>
            <option value="" disabled>Elige el cliente</option>
            {clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        </label>
        <label>Se pagan con
          <select name="base" defaultValue={base}>
            <option value="ultimo">El último sueldo</option>
            <option value="promedio">El promedio del último año</option>
          </select>
        </label>
        <button className="ui-boton primario" type="submit">Continuar<Icono nombre="flecha" /></button>
      </form>
      {!elegido && <div className="ui-panel"><Vacio icono="usuarios" titulo="Elige un cliente" texto="Elige el cliente cuyos empleados vas a revisar." /></div>}
      {elegido && !ve && <p className="ui-nota">Tu perfil no puede ver los sueldos de este cliente.</p>}
      {elegido && ve && filas.length === 0 && <p className="ui-nota">No tiene empleados en su ficha. <Link href={`/firma/${fid}/empleados?empresa=${elegido.id}`}>Cargarlos</Link></p>}
      {elegido && filas.length > 0 && (
        <Panel titulo={elegido.nombre}>
          <div style={{ overflowX: "auto" }}>
            <table>
              <thead><tr><th>Empleado</th><th>Ingreso</th><th>Cumple el año</th><th>Días</th><th className="num">Salario de vacaciones</th><th>Estado</th></tr></thead>
              <tbody>
                {filas.map((f, i) => (
                  <tr key={i}>
                    <td>{f.nombre}</td>
                    <td>{f.ingreso ? verFecha(f.ingreso) : "—"}</td>
                    <td>{f.cumplidas ? verFecha(f.cumplidas) : f.proxima ? verFecha(f.proxima) : "—"}</td>
                    <td>{f.dias || "—"}</td>
                    <td className="num">{f.monto === null ? "—" : `RD$${verMonto(deCentavos(f.monto))}`}</td>
                    <td><Chip tono={ESTADOS[f.estado].tono}>{ESTADOS[f.estado].texto}</Chip></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="sub">Cuando las tome, anótalas en <Link href={`/firma/${fid}/empleados?empresa=${elegido.id}`}>Empleados por cliente</Link> y el aviso se quita.</p>
          {hay && baja && (
            <p className="fila">
              <a className="ui-boton" href={`/firma/${fid}/vacaciones/hoja?empresa=${elegido.id}&formato=pdf&base=${base}`}>PDF</a>
              <a className="ui-boton" href={`/firma/${fid}/vacaciones/hoja?empresa=${elegido.id}&formato=xlsx&base=${base}`}>Excel</a>
            </p>
          )}
          {hay && guarda && <Formulario accion={guardarVacaciones.bind(null, fid, elegido.id, base)} boton="Guardar en el expediente" className="fila"><span /></Formulario>}
        </Panel>
      )}
    </Pagina>
  );
}
