import { notFound } from "next/navigation";
import { Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoFirma, esUuid, exigirPermiso, soloCliente } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { historialDeSueldos } from "@/lib/desglose-sueldo";
import { clientesDeFirma } from "@/lib/firma";
import { prestacionesGuardadas, type PrestacionesGuardada } from "@/lib/pdf-prestaciones";
import { puede } from "@/lib/permisos";
import { Calculadora, type EmpleadoFicha } from "./calculadora";

export const metadata = { title: "Prestaciones laborales · Empire Tax & Legal" };

// Prestaciones laborales (Prioridad 3, P3g): preaviso, cesantía, vacaciones y salario de Navidad de un empleado, con el artículo del Código de Trabajo de cada
// concepto. El cliente se elige aquí; los empleados de su ficha (que llevan sueldos) solo los ve quien puede editar la ficha, y el resto escribe los datos.
export default async function Prestaciones({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ empresa?: string }> }) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound(); // solo el equipo de la firma
  const clientes = (await clientesDeFirma(fid, usuario.id, firma.administrador)).filter((c) => c.estado_cliente !== "retirado" && c.estado_cliente !== "prospecto");
  const elegido = esUuid(sp.empresa ?? "") ? clientes.find((c) => c.id === sp.empresa) : undefined;

  let empleados: EmpleadoFicha[] = [];
  let puedeGuardar = false;
  let guardadas: PrestacionesGuardada[] = [];
  if (elegido) {
    const { empresa, permisos } = await exigirPermiso(elegido.id, "ver");
    if (empresa.firma_id !== fid) notFound();
    // Las hojas llevan sueldos: guardarlas y verlas en la lista pide el permiso de la ficha (el que da ver los sueldos) y, para guardar, adjuntar.
    if (puede(permisos, "empresa")) {
      puedeGuardar = puede(permisos, "adjuntar");
      guardadas = await conEmpresa(elegido.id, (tx) => prestacionesGuardadas(tx, elegido.id));
      const sueldos = await conEmpresa(elegido.id, historialDeSueldos);
      empleados = (await conEmpresa(elegido.id, (tx) => tx<{ id: string; nombre: string; cedula: string | null; ingreso: string | null; sueldo: string | null }[]>`
        SELECT id, nombre, cedula, to_char(fecha_ingreso, 'YYYY-MM-DD') AS ingreso, sueldo::text AS sueldo FROM empleados_empresa ORDER BY orden`))
        .map((e) => ({ nombre: e.nombre, cedula: e.cedula, ingreso: e.ingreso ?? "", sueldo: e.sueldo ?? "", cambios: sueldos.get(e.id) ?? [] }));
    }
  }

  return (
    <Pagina
      migas={[{ texto: "Laboral" }, { texto: "Prestaciones laborales" }]}
      titulo="Prestaciones laborales"
      descripcion="Lo que se le debe a un empleado cuando termina su contrato: preaviso, cesantía, vacaciones y salario de Navidad. Cada concepto dice su artículo del Código de Trabajo (Ley 16-92) y de su Reglamento. Es un cálculo para que la firma lo revise antes de entregarlo: no se guarda nada, salvo que guardes la hoja en el expediente del cliente."
    >
      <form method="get" className="ui-filtros">
        <label style={{ flex: "2 1 260px" }}>Cliente
          <select name="empresa" required defaultValue={elegido?.id ?? ""}>
            <option value="" disabled>Elige el cliente</option>
            {clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        </label>
        <button className="ui-boton primario" type="submit">Continuar<Icono nombre="flecha" /></button>
      </form>
      {!elegido && <div className="ui-panel"><Vacio icono="usuarios" titulo="Elige un cliente" texto="Elige el cliente al que pertenece el empleado." /></div>}
      {elegido && (
        <>
          <h2 style={{ fontSize: "1.05rem", margin: "6px 0 10px" }}>{elegido.nombre}</h2>
          {empleados.length === 0 && <p className="ui-nota">No hay empleados en su ficha, o tu perfil no puede verlos: escribe los datos a mano.</p>}
          <Calculadora key={elegido.id} firmaId={fid} empresaId={elegido.id} empleados={empleados} puedeGuardar={puedeGuardar} />
          {guardadas.length > 0 && (
            <Panel titulo="Hojas guardadas en el expediente">
              <p className="sub" style={{ marginTop: 0 }}>En la carpeta 05 · Reportes de {elegido.nombre}. Llevan sueldos: solo las ve quien puede editar la ficha.</p>
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {guardadas.map((g) => (
                  <li key={g.id}>
                    <a href={`/e/${elegido.id}/documentos/${g.id}`} target="_blank" rel="noopener noreferrer">{g.descripcion.replace("Prestaciones laborales · ", "")}</a>
                    <span className="sub"> · guardada por {g.quien}, {g.subido_en.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "short", timeStyle: "short" })}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </>
      )}
    </Pagina>
  );
}
