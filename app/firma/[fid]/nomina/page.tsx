import { notFound } from "next/navigation";
import { Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoFirma, esUuid, exigirPermiso, soloCliente } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { clientesDeFirma } from "@/lib/firma";
import { hoyISO } from "@/lib/montos";
import { nominasGuardadas, type NominaGuardada } from "@/lib/nomina";
import { puede } from "@/lib/permisos";
import { cuentasParaSalida } from "@/lib/salidas";
import { NominaForm, type EmpleadoNomina } from "./nomina-form";

export const metadata = { title: "Nómina y TSS · Empire Tax & Legal" };

// Nómina del mes y archivo de la TSS (Prioridad 3, P3h). El cliente se elige aquí; los empleados de su ficha (con sueldos) solo los ve quien puede editar la ficha,
// y el resto escribe los datos. No se guarda nada, salvo la hoja si se guarda en el expediente del cliente.
export default async function Nomina({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ empresa?: string }> }) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound(); // solo el equipo de la firma
  const clientes = (await clientesDeFirma(fid, usuario.id, firma.administrador)).filter((c) => c.estado_cliente !== "retirado" && c.estado_cliente !== "prospecto");
  const elegido = esUuid(sp.empresa ?? "") ? clientes.find((c) => c.id === sp.empresa) : undefined;

  let empleados: EmpleadoNomina[] = [];
  let rnc: string | null = null;
  let puedeGuardar = false;
  let guardadas: NominaGuardada[] = [];
  if (elegido) {
    const { empresa, permisos } = await exigirPermiso(elegido.id, "ver");
    if (empresa.firma_id !== fid) notFound();
    rnc = empresa.rnc;
    // La hoja lleva sueldos y cédulas: guardarla y ver la lista pide el permiso de la ficha (el que da ver los sueldos) y, para guardar, adjuntar.
    if (puede(permisos, "empresa")) {
      puedeGuardar = puede(permisos, "adjuntar");
      guardadas = await conEmpresa(elegido.id, (tx) => nominasGuardadas(tx, elegido.id));
      empleados = (await conEmpresa(elegido.id, (tx) => tx<{ nombre: string; cedula: string | null; sueldo: string | null }[]>`
        SELECT nombre, cedula, sueldo::text AS sueldo FROM empleados_empresa WHERE salio IS NULL ORDER BY orden`))
        .map((e) => ({ nombre: e.nombre, cedula: e.cedula ?? "", sueldo: e.sueldo ?? "" }));
    }
  }

  // La nómina de Empire se puede registrar como gasto (fase 2, entrega 10): solo quien administra y ve el negocio.
  const esEmpire = !!elegido && elegido.id === firma.empresa_propia_id && firma.administrador && !firma.sin_negocio;
  const pago = esEmpire ? { hoy: hoyISO(), cuentas: (await conEmpresa(elegido!.id, (tx) => cuentasParaSalida(tx))).efectivo.map((c) => ({ id: c.id, nombre: c.nombre })) } : undefined;

  return (
    <Pagina
      migas={[{ texto: "Laboral" }, { texto: "Nómina y archivo TSS" }]}
      titulo="Nómina y archivo de la TSS"
      descripcion="La nómina de un cliente para el mes: lo que se le descuenta a cada empleado (AFP, SFS e ISR), lo que paga el empleador (AFP, SFS, riesgos laborales e INFOTEP), el neto a pagar y el archivo de autodeterminación para cargar en el SUIR Plus de la TSS. Las tasas, topes y posiciones del archivo salen de los documentos oficiales de la TSS; la escala del ISR, de la DGII."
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
      {!elegido && <div className="ui-panel"><Vacio icono="usuarios" titulo="Elige un cliente" texto="Elige el cliente al que pertenece la nómina." /></div>}
      {elegido && (
        <>
          <h2 style={{ fontSize: "1.05rem", margin: "6px 0 10px" }}>{elegido.nombre}</h2>
          {!rnc && <p className="ui-nota aviso" role="status">Este cliente no tiene RNC en su ficha: sin él no se puede armar el archivo de la TSS.</p>}
          {empleados.length === 0 && <p className="ui-nota">No hay empleados en su ficha, o tu perfil no puede verlos: escribe los datos a mano.</p>}
          <NominaForm key={elegido.id} firmaId={fid} empresaId={elegido.id} empleados={empleados} puedeGuardar={puedeGuardar} pago={pago} />
          {guardadas.length > 0 && (
            <Panel titulo="Hojas de nómina guardadas en el expediente">
              <p className="sub" style={{ marginTop: 0 }}>En la carpeta 04 · Declaraciones de {elegido.nombre}. Llevan sueldos y cédulas: solo las ve quien puede editar la ficha.</p>
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {guardadas.map((g) => (
                  <li key={g.id}>
                    <a href={`/e/${elegido.id}/documentos/${g.id}`} target="_blank" rel="noopener noreferrer">{g.descripcion.replace("Nómina · ", "")}</a>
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
