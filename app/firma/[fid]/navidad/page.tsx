import { notFound } from "next/navigation";
import { Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoFirma, esUuid, exigirPermiso, soloCliente } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { historialDeSueldos, resumenDe, textoTramos, tramosDe } from "@/lib/desglose-sueldo";
import { clientesDeFirma } from "@/lib/firma";
import { deCentavos, hoyISO } from "@/lib/montos";
import { navidadesGuardadas, type NavidadGuardada } from "@/lib/navidad";
import { puede } from "@/lib/permisos";
import { NavidadForm, type EmpleadoNavidad } from "./navidad-form";

export const metadata = { title: "Salario de Navidad · Empire Tax & Legal" };

// El salario de Navidad de todos los empleados de un cliente. Como en la nómina, los empleados de la ficha (con sueldos) solo los ve quien
// puede editarla; los demás escriben los datos. No se guarda nada, salvo la hoja en el expediente.
export default async function Navidad({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ empresa?: string; anio?: string }> }) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const clientes = (await clientesDeFirma(fid, usuario.id, firma.administrador)).filter((c) => c.estado_cliente !== "retirado" && c.estado_cliente !== "prospecto");
  const elegido = esUuid(sp.empresa ?? "") ? clientes.find((c) => c.id === sp.empresa) : undefined;
  const actual = Number(hoyISO().slice(0, 4));
  const anio = /^20\d\d$/.test(sp.anio ?? "") ? Number(sp.anio) : actual;

  let empleados: EmpleadoNavidad[] = [];
  let puedeGuardar = false;
  let guardadas: NavidadGuardada[] = [];
  if (elegido) {
    const { empresa, permisos } = await exigirPermiso(elegido.id, "ver");
    if (empresa.firma_id !== fid) notFound();
    if (puede(permisos, "empresa")) {
      puedeGuardar = puede(permisos, "adjuntar");
      guardadas = await conEmpresa(elegido.id, (tx) => navidadesGuardadas(tx, elegido.id));
      // Los que trabajan y los que salieron en ese año: a ellos también les toca su parte.
      const sueldos = await conEmpresa(elegido.id, historialDeSueldos);
      const filas = [...await conEmpresa(elegido.id, (tx) => tx<(EmpleadoNavidad & { id: string })[]>`
        SELECT id, nombre, coalesce(cedula, '') AS cedula, coalesce(to_char(fecha_ingreso, 'YYYY-MM-DD'), '') AS ingreso,
               coalesce(to_char(salio, 'YYYY-MM-DD'), '') AS salida, coalesce(sueldo::text, '') AS sueldo
          FROM empleados_empresa
         WHERE (salio IS NULL OR salio >= ${`${anio}-01-01`}::date) AND (fecha_ingreso IS NULL OR fecha_ingreso <= ${`${anio}-12-31`}::date)
         ORDER BY (salio IS NOT NULL), orden`)];
      // Con más de un sueldo en el año, lo devengado sale de su historial; con uno solo se sigue estimando con el sueldo.
      empleados = filas.map(({ id, ...e }) => {
        const desde = e.ingreso > `${anio}-01-01` ? e.ingreso : `${anio}-01-01`;
        const hasta = e.salida && e.salida < `${anio}-12-31` ? e.salida : `${anio}-12-31`;
        const tramos = tramosDe(sueldos.get(id) ?? [], desde, hasta);
        return tramos.length > 1 ? { ...e, devengado: deCentavos(resumenDe(tramos).total), historial: textoTramos(tramos) } : e;
      });
    }
  }

  return (
    <Pagina
      migas={[{ texto: "Laboral" }, { texto: "Salario de Navidad" }]}
      titulo="Salario de Navidad"
      descripcion="Lo que le toca a cada empleado de un cliente en el año: la duodécima parte del salario ordinario devengado (Código de Trabajo, arts. 219 a 222). Sale en Excel o PDF, con la columna de firma de recibido."
    >
      <form method="get" className="ui-filtros">
        <label style={{ flex: "2 1 260px" }}>Cliente
          <select name="empresa" required defaultValue={elegido?.id ?? ""}>
            <option value="" disabled>Elige el cliente</option>
            {clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        </label>
        <label>Año
          <select name="anio" defaultValue={anio}>{[actual + 1, actual, actual - 1, actual - 2].map((a) => <option key={a} value={a}>{a}</option>)}</select>
        </label>
        <button className="ui-boton primario" type="submit">Continuar<Icono nombre="flecha" /></button>
      </form>
      {!elegido && <div className="ui-panel"><Vacio icono="usuarios" titulo="Elige un cliente" texto="Elige el cliente cuyos empleados vas a calcular." /></div>}
      {elegido && (
        <>
          <h2 style={{ fontSize: "1.05rem", margin: "6px 0 10px" }}>{elegido.nombre} · {anio}</h2>
          {empleados.length === 0 && <p className="ui-nota">No hay empleados de {anio} en su ficha, o tu perfil no puede verlos: escribe los datos a mano.</p>}
          <NavidadForm key={`${elegido.id}-${anio}`} firmaId={fid} empresaId={elegido.id} anio={anio} empleados={empleados} puedeGuardar={puedeGuardar} />
          {guardadas.length > 0 && (
            <Panel titulo="Hojas guardadas en el expediente">
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {guardadas.map((g) => (
                  <li key={g.id}>
                    <a href={`/e/${elegido.id}/documentos/${g.id}`} target="_blank" rel="noopener noreferrer">{g.descripcion}</a>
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
