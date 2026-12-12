import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { esUuid, exigirPermiso, type Firma } from "@/lib/acceso";
import type { Usuario } from "@/lib/auth";
import { esCartaDeTrabajo, valoresDeEmpleado, type EmpleadoFicha } from "@/lib/cartas-trabajo";
import { conEmpresa } from "@/lib/db";
import { CARPETAS } from "@/lib/expediente";
import { clientesDeFirma } from "@/lib/firma";
import { membreteDe } from "@/lib/membrete";
import { hoyISO } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { plantillaDe, valoresDeCliente } from "@/lib/plantillas-documento";
import { ESPACIOS } from "@/lib/plantillas-word";
import { generarDocumentoAccion } from "../../plantillas-acciones";
import { ElegirEmpleado } from "./elegir-empleado";

const NOMBRE = new Map(ESPACIOS.map((e) => [e.clave, e.nombre]));

// Los datos de un documento (P3d): cada espacio de la plantilla viene lleno con lo que el sistema sabe del cliente. Se revisa, se corrige lo que
// haga falta y se escribe a mano lo que no se sabe; al generar, sale el Word con su número de referencia y queda en el expediente. Lo usan
// «Generar un documento» y «Cartas de trabajo», cada una en su propia pantalla (rediseño por menú, entrega C): volver dice a cuál regresar.
export async function FormularioDocumento({ firma, usuario, empresaId, plantillaId, empleadoId, volver, solicitudId, tramite }: {
  firma: Firma; usuario: Usuario; empresaId: string; plantillaId: string; empleadoId?: string; volver: "plantillas" | "cartas" | "documentos-empresa" | "cartas-empresa" | "documentos-empire" | "solicitud" | "tramite"; solicitudId?: string; tramite?: { id: string; paso: string };
}) {
  if (!esUuid(empresaId) || !esUuid(plantillaId)) notFound();
  const cliente = (await clientesDeFirma(firma.id, usuario.id, firma.administrador)).find((c) => c.id === empresaId);
  const plantilla = await plantillaDe(firma.id, plantillaId);
  if (!cliente || !plantilla) notFound();
  const hoy = hoyISO();
  const { permisos } = await exigirPermiso(cliente.id, "ver");
  // Cartas de trabajo (P3i): si la plantilla usa espacios del empleado, se elige al empleado de la ficha (con sueldos: solo quien puede editar la ficha los ve).
  const conEmpleado = esCartaDeTrabajo(plantilla.campos), puedeVerEmpleados = puede(permisos, "empresa");
  const { sabidosCliente, empleados, membrete } = await conEmpresa(cliente.id, async (tx) => ({
    membrete: await membreteDe(tx, cliente.id),
    sabidosCliente: await valoresDeCliente(tx, cliente.id, { firmaNombre: firma.nombre, firmaRnc: firma.rnc, usuarioNombre: usuario.nombre, hoy }),
    empleados: conEmpleado && puedeVerEmpleados
      ? await tx<(EmpleadoFicha & { id: string })[]>`SELECT id, nombre, cedula, cargo, to_char(fecha_ingreso, 'YYYY-MM-DD') AS fecha_ingreso, sueldo::text AS sueldo FROM empleados_empresa ORDER BY orden`
      : [],
  }));
  const elegido = esUuid(empleadoId ?? "") ? empleados.find((e) => e.id === empleadoId) : undefined;
  const sabidos = { ...sabidosCliente, ...(elegido ? valoresDeEmpleado(elegido, hoy) : {}) };
  const campos = plantilla.campos.filter((c) => c !== "referencia");
  const vacios = campos.filter((c) => !sabidos[c]);

  return (
    <>
      <p className="sub">
        <strong>{plantilla.nombre}</strong> para <strong>{cliente.nombre}</strong>. Revisa lo que el sistema llenó con sus datos y corrige o escribe lo que haga falta. Al generar, el documento
        sale en Word con su número <strong>ETL-{plantilla.codigo}-{hoy.slice(0, 4)}-NNNN</strong>{plantilla.campos.includes("referencia") ? "" : " (esta plantilla no lo muestra en el texto)"} y
        se guarda en la carpeta {plantilla.carpeta} · {CARPETAS[plantilla.carpeta]?.nombre} de su expediente.
      </p>
      {conEmpleado && (
        empleados.length > 0 ? (
          <ElegirEmpleado key={`${cliente.id}:${plantilla.id}:${elegido?.id ?? ""}`} empresa={cliente.id} plantilla={plantilla.id} elegido={elegido?.id ?? ""} solicitud={solicitudId} tramite={tramite}
            empleados={empleados.map((e) => ({ id: e.id, nombre: e.nombre, cedula: e.cedula }))} />
        ) : (
          <p className="sub">
            {puedeVerEmpleados ? "Este cliente no tiene empleados en su ficha: escribe los datos del empleado abajo." : "Tu perfil no puede ver los empleados de la ficha: escribe sus datos abajo."}
          </p>
        )
      )}
      {vacios.length > 0 && (
        <p className="aviso">
          Falta escribir: {vacios.map((c) => NOMBRE.get(c) ?? c).join(", ")}. Lo que dejes vacío queda en el Word con sus llaves, por ejemplo <code>{`{{${vacios[0]}}}`}</code>, para llenarlo allá.
        </p>
      )}
      <Formulario key={`${cliente.id}:${plantilla.id}:${elegido?.id ?? "manual"}`} accion={generarDocumentoAccion.bind(null, firma.id, cliente.id, plantilla.id)} boton="Generar el Word" className="">
        <input type="hidden" name="volver" value={volver} />
        {solicitudId && <input type="hidden" name="solicitud" value={solicitudId} />}
        {tramite && <><input type="hidden" name="tramite" value={tramite.id} /><input type="hidden" name="paso" value={tramite.paso} /></>}
        <label className="casilla">
          <input type="checkbox" name="membrete" value="si" defaultChecked={conEmpleado || volver === "cartas-empresa"} />
          Poner arriba el logo y los datos de contacto del cliente
        </label>
        {!membrete.logo && (
          <p className="sub">
            Este cliente no tiene logo en su ficha. <a href={`/e/${cliente.id}/empresa`}>Subirlo</a>
          </p>
        )}
        <div className="fila">
          {campos.map((c) => {
            const largo = c === "socios" || (sabidos[c] ?? "").length > 90;
            return (
              <label key={c} style={{ flex: largo ? "1 1 100%" : "1 1 280px" }}>
                {NOMBRE.get(c) ?? <>Escribe: <code>{c}</code></>}
                {largo
                  ? <textarea name={`v_${c}`} rows={Math.min(8, Math.max(2, (sabidos[c] ?? "").split("\n").length))} defaultValue={sabidos[c] ?? ""} maxLength={4000} />
                  : <input name={`v_${c}`} defaultValue={sabidos[c] ?? ""} maxLength={4000} />}
              </label>
            );
          })}
        </div>
      </Formulario>
    </>
  );
}
