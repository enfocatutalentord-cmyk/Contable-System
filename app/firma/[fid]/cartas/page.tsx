import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Pagina, Panel } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoFirma, soloCliente } from "@/lib/acceso";
import { asegurarFormatos } from "@/lib/formatos-de-inicio";
import { esCartaDeTrabajo } from "@/lib/cartas-trabajo";
import { clientesDeFirma } from "@/lib/firma";
import { plantillasDeFirma } from "@/lib/plantillas-documento";
import { agregarCartasAccion } from "../../plantillas-acciones";
import { DocumentoHecho } from "../plantillas/documento-hecho";
import { FormularioDocumento } from "../plantillas/formulario-documento";

export const metadata = { title: "Cartas de trabajo · Empire Tax & Legal" };

// Cartas de trabajo (Prioridad 3, P3i): constancias, comunicaciones y avisos para los empleados de un cliente, hechos con las plantillas de Word de la P3d. Al elegir al
// empleado de la ficha, el sistema llena su nombre, cédula, cargo, fecha de ingreso, tiempo de servicio y salario (también en letras).
export default async function Cartas({ params, searchParams }: {
  params: Promise<{ fid: string }>; searchParams: Promise<{ empresa?: string; plantilla?: string; empleado?: string; hecho?: string; e?: string; ref?: string; f?: string }>;
}) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound(); // solo el equipo de la firma
  await asegurarFormatos(fid, usuario.id);
  const clientes = (await clientesDeFirma(fid, usuario.id, firma.administrador)).filter((c) => c.estado_cliente !== "retirado" && c.estado_cliente !== "prospecto");
  const cartas = (await plantillasDeFirma(fid)).filter((p) => esCartaDeTrabajo(p.campos));
  const cliente = clientes.find((c) => c.id === sp.empresa);
  const carta = cartas.find((p) => p.id === sp.plantilla);

  return (
    <Pagina
      migas={[{ texto: "Laboral" }, { texto: "Cartas de trabajo" }]}
      titulo="Cartas de trabajo"
      descripcion="Constancias de trabajo, comunicaciones y avisos para los empleados de un cliente. Eliges al cliente, la carta y al empleado de su ficha, y el sistema llena sus datos (nombre, cédula, cargo, fecha de ingreso, tiempo de servicio y salario, también en letras). El documento sale en Word, con su número de referencia, y queda en el expediente del cliente."
    >

      <DocumentoHecho firmaId={fid} hecho={sp.hecho} empresa={sp.e} referencia={sp.ref} formato={sp.f} />

      {/* Todo en la misma pestaña: se elige el cliente y la carta, y abajo se llena y se genera. */}
      <Panel titulo="Hacer una carta">
        <form key={`${sp.empresa ?? ""}:${sp.plantilla ?? ""}`} method="get" className="ui-filtros" style={{ margin: 0 }}>
          <label style={{ flex: "2 1 260px" }}>Cliente
            <select name="empresa" required defaultValue={cliente?.id ?? ""}>
              <option value="" disabled>Elige el cliente</option>
              {clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
          </label>
          <label style={{ flex: "2 1 260px" }}>Carta
            <select name="plantilla" required defaultValue={carta?.id ?? ""} disabled={cartas.length === 0}>
              <option value="" disabled>{cartas.length ? "Elige la carta" : "Todavía no hay cartas"}</option>
              {cartas.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </select>
          </label>
          <button className="ui-boton primario" type="submit" disabled={cartas.length === 0}>Continuar<Icono nombre="flecha" /></button>
        </form>
        {cartas.length === 0 && (
          <p className="ui-nota aviso" style={{ marginBottom: 0 }}>
            Todavía no hay cartas de trabajo. {firma.administrador ? "Agrega las de ejemplo aquí abajo o sube la tuya en Documentos › Plantillas." : "Pídele a una administradora que las agregue."}
          </p>
        )}
        {clientes.length === 0 && <p className="ui-nota aviso" style={{ marginBottom: 0 }}>No tienes clientes activos para hacerles una carta.</p>}
      </Panel>

      {cliente && carta && (
        <section style={{ marginBottom: 24 }}>
          <FormularioDocumento firma={firma} usuario={usuario} empresaId={cliente.id} plantillaId={carta.id} empleadoId={sp.empleado} volver="cartas" />
        </section>
      )}

      {firma.administrador && (
        <Panel titulo="Cartas de ejemplo">
          <p className="sub" style={{ marginTop: 0 }}>
            Tres borradores para empezar: <strong>constancia de trabajo</strong>, <strong>comunicación de desahucio</strong> (artículos 75 a 80 y 86 del Código de Trabajo) y <strong>aviso de vacaciones</strong>{" "}
            (artículos 177 a 182). Son textos de ejemplo: revísalos y ajústalos antes de usarlos con un cliente. Se agregan a Documentos › Plantillas, donde puedes bajarlos, cambiarles el texto en Word y
            volver a subirlos, o subir las tuyas con los mismos espacios.
          </p>
          <Formulario accion={agregarCartasAccion.bind(null, fid)} boton="Agregar las cartas de ejemplo" className="fila"><span /></Formulario>
        </Panel>
      )}

      <Panel titulo="Espacios del empleado">
      <p className="sub" style={{ marginTop: 0 }}>
        Úsalos en cualquier plantilla de Word. Se llenan al elegir al empleado de la ficha del cliente (solo quien puede editar la ficha ve a los empleados; los demás los escriben a mano).
      </p>
      <div className="ui-tabla">
        <table>
          <tbody>
            {[
              ["{{empleado}}", "Nombre"], ["{{empleado_cedula}}", "Cédula, con guiones"], ["{{empleado_cargo}}", "Cargo"], ["{{empleado_fecha_ingreso}}", "Fecha de ingreso, en palabras"],
              ["{{empleado_fecha_ingreso_corta}}", "Fecha de ingreso, 05/03/2020"], ["{{empleado_antiguedad}}", "Tiempo de servicio hasta hoy"], ["{{empleado_sueldo}}", "Salario mensual, RD$50,000.00"],
              ["{{empleado_sueldo_letras}}", "Salario mensual en letras"],
            ].map(([c, d]) => <tr key={c}><td><code>{c}</code></td><td>{d}</td></tr>)}
          </tbody>
        </table>
      </div>
      </Panel>
    </Pagina>
  );
}
