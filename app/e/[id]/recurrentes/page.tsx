import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoEmpresa } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { FRECUENCIAS } from "@/lib/igualas";
import { listarRecurrentes, prepararRecurrentes } from "@/lib/igualas-db";
import { hoyISO, verFecha, verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { eliminarRecurrente, guardarRecurrente, prepararAhora, prepararPendientes } from "../igualas-acciones";

export const metadata = { title: "Facturas recurrentes · Empire Tax & Legal" };

// Facturas recurrentes: cada plantilla sale de una factura («Repetir esta factura») y prepara su borrador cuando toca,
// para revisarlo antes de enviar.
export default async function Recurrentes({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { permisos, usuario } = await accesoEmpresa(id);
  const hoy = hoyISO();
  const registra = puede(permisos, "registrar");
  const plantillas = await conEmpresa(id, async (tx) => {
    if (registra) await prepararRecurrentes(tx, { empresaId: id, usuarioId: usuario.id, hoy });
    return listarRecurrentes(tx);
  });
  const activas = plantillas.filter((p) => p.activa);
  const vencen = activas.filter((p) => p.proxima && p.proxima <= hoy).length;

  return (
    <Pagina
      migas={[{ texto: "Facturación" }, { texto: "Facturas recurrentes" }]}
      titulo="Facturas recurrentes"
      descripcion="Plantillas de facturas que se repiten (mensual, quincenal, trimestral, anual) o que se preparan a solicitud. Cuando toca, cada una prepara su borrador, que se revisa en Facturas emitidas antes de emitirlo. Para crear una, abre una factura y usa «Repetir esta factura»."
      acciones={registra ? <Formulario accion={prepararPendientes.bind(null, id)} boton="Preparar lo que ya toca" className="fila"><span /></Formulario> : undefined}
    >
      <Cifras>
        <Cifra etiqueta="Plantillas activas" valor={activas.length} tono="ok" />
        <Cifra etiqueta="En pausa" valor={plantillas.length - activas.length} />
        <Cifra etiqueta="Les toca ya" valor={vencen} tono={vencen ? "aviso" : "neutro"} />
      </Cifras>

      {plantillas.length === 0 && (
        <div className="ui-panel">
          <Vacio icono="factura" titulo="Todavía no hay plantillas"
            texto="Abre una factura y elige «Repetir esta factura» para crear la primera."
            accion={<Link className="ui-boton chico" href={`/e/${id}/facturas`}>Ir a Facturas emitidas</Link>} />
        </div>
      )}

      <div style={{ display: "grid", gap: 12 }}>
        {plantillas.map((p) => (
          <Panel key={p.id} titulo={p.nombre} acciones={<>{!p.activa && <Chip>En pausa</Chip>}{p.cliente_inactivo && <Chip tono="peligro">Cliente inactivo: no se factura</Chip>}</>}>
            <p className="sub" style={{ margin: "0 0 10px" }}>
              {p.cliente} · {FRECUENCIAS[p.frecuencia]} · RD${verMonto(p.total)} sin impuestos
              {p.proxima && <> · próxima {verFecha(p.proxima)}</>}{p.hasta && <> · hasta {verFecha(p.hasta)}</>}
              {" · "}{p.lineas.length} {p.lineas.length === 1 ? "línea" : "líneas"}
            </p>
            {registra && (
              <div className="ui-fila">
                <Formulario accion={guardarRecurrente.bind(null, id, p.id)} boton="Guardar" className="fila">
                  <input name="nombre" defaultValue={p.nombre} aria-label="Nombre" required maxLength={120} />
                  <select name="frecuencia" defaultValue={p.frecuencia} aria-label="Frecuencia">
                    {Object.entries(FRECUENCIAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                  <label>Próxima<input type="date" name="proxima" defaultValue={p.proxima ?? ""} /></label>
                  <label>Hasta<input type="date" name="hasta" defaultValue={p.hasta ?? ""} /></label>
                  <label style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <input type="checkbox" name="activa" defaultChecked={p.activa} style={{ minHeight: 0 }} /> Activa
                  </label>
                </Formulario>
                {p.activa && <Formulario accion={prepararAhora.bind(null, id, p.id)} boton="Preparar ahora" className="fila"><span /></Formulario>}
                <Formulario accion={eliminarRecurrente.bind(null, id, p.id)} boton="Eliminar plantilla" className="fila"><span /></Formulario>
              </div>
            )}
          </Panel>
        ))}
      </div>
    </Pagina>
  );
}
