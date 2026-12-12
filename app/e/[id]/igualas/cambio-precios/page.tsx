import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { aplicarPrecioAccion } from "@/app/firma/precios-acciones";
import { Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { EnviarWhatsApp } from "@/app/whatsapp";
import { accesoEmpresa, esUuid } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { afectadosPorPrecio } from "@/lib/condiciones-precio";
import { CATEGORIAS } from "@/lib/ficha";
import { montoEn, nombrePeriodo, periodoDe, sumarMeses, type CambioMonto } from "@/lib/igualas";
import { hoyISO, verMonto } from "@/lib/montos";
import { esQuienAutoriza } from "@/lib/suspensiones";

export const metadata = { title: "Cambio de precios · Empire Tax & Legal" };

// Al cambiar un precio de la lista (ajustes del 11-dic): a quién se le aplica, desde qué mes, y el aviso listo para cada uno.
export default async function CambioDePrecios({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ servicio?: string }> }) {
  const { id } = await params;
  const { servicio = "" } = await searchParams;
  const { usuario, empresa, propia } = await accesoEmpresa(id);
  if (!propia || !esUuid(servicio) || !(await esQuienAutoriza(empresa.firma_id, usuario.id))) notFound();
  const hoy = hoyISO(), mes = periodoDe(hoy), siguiente = sumarMeses(mes, 1);
  const d = await conEmpresa(id, async (tx) => {
    const [s] = await tx<{ nombre: string }[]>`SELECT nombre FROM servicios WHERE id = ${servicio}`;
    if (!s) return null;
    const afectados = await afectadosPorPrecio(tx, servicio, hoy);
    const cambios = new Map((await tx<{ id: string; monto: string; cambios: CambioMonto[] }[]>`
      SELECT id, monto::text, cambios FROM acuerdos_cliente WHERE activo AND servicio_id = ${servicio}`).map((a) => [a.id, a]));
    return { s, afectados, cambios };
  });
  if (!d) notFound();
  // Los que ya tienen un cambio puesto por venir: su aviso.
  const porVenir = d.afectados.flatMap((a) => {
    const x = d.cambios.get(a.acuerdoId);
    const c = x?.cambios.filter((c) => c.periodo > mes || (c.periodo === mes && montoEn(x, mes) === a.nuevo)).at(0);
    return c && a.empresaId ? [{ ...a, periodo: c.periodo, monto: c.monto }] : [];
  });
  return (
    <Pagina migas={[{ texto: "Facturación" }, { texto: "Igualas", href: `/e/${id}/igualas` }, { texto: "Cambio de precios" }]} titulo={`Cambio de precios · ${d.s.nombre}`}
      descripcion="Elige a quién se le aplica el precio nuevo de la lista y desde qué mes. A quien no marques le sigue su precio pactado.">
      <div className="ui-pila">
        {d.afectados.length === 0 ? <Vacio icono="check" titulo="Ningún cliente con iguala de este servicio" texto="No hay nada que aplicar." /> : (
          <Panel titulo="Clientes con este servicio">
            <Formulario accion={aplicarPrecioAccion.bind(null, id, servicio)} boton="Aplicar el precio nuevo">
              <label>Desde el mes<input type="month" name="desde" min={`${mes.slice(0, 4)}-${mes.slice(4)}`} defaultValue={`${siguiente.slice(0, 4)}-${siguiente.slice(4)}`} required /></label>
              <div className="casillas" style={{ display: "grid", gap: 6 }}>
                {d.afectados.map((a) => (
                  <label key={a.acuerdoId} className="casilla">
                    <input type="checkbox" name="acuerdo" value={a.acuerdoId} defaultChecked={a.actual !== a.nuevo} />
                    {" "}{a.cliente} · {a.categoria ? CATEGORIAS[a.categoria as keyof typeof CATEGORIAS] : "sin categoría"} · paga RD${verMonto(a.actual)} · lista RD${verMonto(a.nuevo)}
                  </label>
                ))}
              </div>
            </Formulario>
          </Panel>
        )}
        {porVenir.length > 0 && (
          <Panel titulo="Avisar al cliente">
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {porVenir.map((a) => (
                <li key={a.acuerdoId}>
                  {a.cliente}: desde {nombrePeriodo(a.periodo)} RD${verMonto(a.monto)}{" "}
                  <EnviarWhatsApp empresaId={a.empresaId!} clave="cambio_iguala" extra={{ mes: nombrePeriodo(a.periodo), monto: verMonto(a.monto) }} etiqueta="Avisarle por WhatsApp" />
                </li>
              ))}
            </ul>
          </Panel>
        )}
      </div>
    </Pagina>
  );
}
