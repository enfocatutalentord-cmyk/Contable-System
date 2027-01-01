import { Descargar } from "@/app/descargar";
import { Formulario } from "@/app/formulario";
import { Cajas, Chip, Cifra, Cifras, Pagina, Panel } from "@/app/ui/componentes";
import { accesoEmpresa } from "@/lib/acceso";
import { listarCuentas } from "@/lib/cuentas";
import { conEmpresa } from "@/lib/db";
import { ACTIVIDADES, actividadSugerida, type Actividad } from "@/lib/estados-flujo";
import { A1, ASIGNABLES, B1, casillaSugerida, nombreCasilla } from "@/lib/ir2";
import { puede } from "@/lib/permisos";
import { completarCatalogoAccion, crearCuenta, editarCuenta } from "../acciones";

const CORTAS: Record<Actividad, string> = { efectivo: "Efectivo", operacion: "Operación", ajuste: "No es efectivo", inversion: "Inversión", financiamiento: "Financiamiento" };
const TIPOS: Record<string, string> = {
  activo: "Activo", pasivo: "Pasivo", patrimonio: "Patrimonio", ingreso: "Ingreso", costo: "Costo", gasto: "Gasto",
};

export const metadata = { title: "Catálogo de cuentas · Empire Tax & Legal" };

export default async function Catalogo({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ editar?: string }>;
}) {
  const { id } = await params;
  const { editar } = await searchParams;
  const { permisos, propia } = await accesoEmpresa(id);
  const cuentas = await conEmpresa(id, listarCuentas);
  const editable = puede(permisos, "catalogo");
  const enEdicion = editable ? cuentas.find((c) => c.id === editar) : undefined;

  return (
    <Pagina
      migas={[{ texto: "Contabilidad" }, { texto: "Catálogo de cuentas" }]}
      titulo="Catálogo de cuentas"
      descripcion="Catálogo por niveles: clase, grupo, subgrupo y cuenta de detalle. Solo las cuentas de detalle reciben asientos; las de grupo suman a sus subcuentas."
      acciones={puede(permisos, "exportar") ? <Descargar href={`/e/${id}/exportar/catalogo`} /> : undefined}
    >
      <Cifras>
        <Cifra etiqueta="Cuentas" valor={cuentas.length} />
        <Cifra etiqueta="De detalle" valor={cuentas.filter((c) => c.de_detalle).length} nota="Reciben asientos" />
        <Cifra etiqueta="Inactivas" valor={cuentas.filter((c) => !c.activa).length} />
      </Cifras>

      {editable && propia && (
        <Formulario accion={completarCatalogoAccion.bind(null, id)} boton="Completar el catálogo" className="fila">
          <p className="sub" style={{ margin: 0, flex: "1 1 320px" }}>Agrega las cuentas que faltan del catálogo completo. No cambia ni borra las que ya tienes.</p>
        </Formulario>
      )}

      {editable && (
        <div style={{ marginBottom: 14 }}>
          {enEdicion ? (
            <Panel titulo={`Editar ${enEdicion.codigo}`}>
              <Formulario accion={editarCuenta.bind(null, id)} boton="Guardar" className="fila">
                <input type="hidden" name="cuenta" value={enEdicion.id} />
                <label style={{ flex: "1 1 280px" }}>Nombre<input name="nombre" defaultValue={enEdicion.nombre} required /></label>
                <label style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <input type="checkbox" name="activa" defaultChecked={enEdicion.activa} style={{ minHeight: 0 }} /> Activa
                </label>
                {enEdicion.de_detalle && (
                  <label style={{ flex: "1 1 320px" }}>Casilla en el IR-2
                    <select name="casilla_ir2" defaultValue={enEdicion.casilla_ir2 ?? ""}>
                      <option value="">{casillaSugerida(enEdicion.codigo, enEdicion.tipo, enEdicion.nombre) ? `Sugerida: ${nombreCasilla(casillaSugerida(enEdicion.codigo, enEdicion.tipo, enEdicion.nombre)!)}` : "Sin casilla (no va en el A-1 ni en el B-1)"}</option>
                      {(["A1", "B1"] as const).map((an) => (
                        <optgroup key={an} label={an === "A1" ? "Anexo A-1 · Balance general" : "Anexo B-1 · Estado de resultados"}>
                          {ASIGNABLES[an].map((c) => <option key={c} value={`${an}:${c}`}>{c} {(an === "A1" ? A1 : B1).find((k) => k.c === c)!.texto}</option>)}
                        </optgroup>
                      ))}
                    </select>
                  </label>
                )}
                {enEdicion.de_detalle && actividadSugerida(enEdicion.codigo, enEdicion.tipo, enEdicion.nombre) && (
                  <label style={{ flex: "1 1 300px" }}>En el flujo de efectivo
                    <select name="actividad_flujo" defaultValue={enEdicion.actividad_flujo ?? ""}>
                      <option value="">Sugerida: {ACTIVIDADES[actividadSugerida(enEdicion.codigo, enEdicion.tipo, enEdicion.nombre)!]}</option>
                      {Object.entries(ACTIVIDADES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  </label>
                )}
              </Formulario>
              <p style={{ marginBottom: 0 }}><a href={`/e/${id}/catalogo`}>Cancelar</a></p>
            </Panel>
          ) : (
            <Panel titulo="Nueva subcuenta">
              <Formulario accion={crearCuenta.bind(null, id)} boton="Crear cuenta" className="fila">
                <label style={{ flex: "1 1 260px" }}>Cuenta madre
                  <select name="padre" required defaultValue="">
                    <option value="" disabled>Elige…</option>
                    {cuentas.filter((c) => c.nivel >= 2 && c.codigo.length <= 8).map((c) => (
                      <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>
                    ))}
                  </select>
                </label>
                <label style={{ width: 110 }}>Código (+2)<input name="sufijo" inputMode="numeric" maxLength={2} placeholder="05" required /></label>
                <label style={{ flex: "1 1 220px" }}>Nombre<input name="nombre" required /></label>
              </Formulario>
            </Panel>
          )}
        </div>
      )}

      <Cajas filas={cuentas} grupo={(c) => TIPOS[c.tipo]} abierto={!!enEdicion}>{(parte) => (
<div className="ui-tabla">
        <table>
          <thead><tr><th>Código</th><th>Cuenta</th><th>Tipo</th><th>Uso</th><th>Flujo de efectivo</th><th>IR-2</th>{editable && <th />}</tr></thead>
          <tbody>
            {parte.map((c) => (
              <tr key={c.id} className={c.de_detalle ? undefined : "grupo"} style={c.activa ? undefined : { opacity: 0.55 }}>
                <td style={{ fontVariantNumeric: "tabular-nums" }}>{c.codigo}</td>
                <td style={{ paddingLeft: 12 + (c.nivel - 1) * 18 }}>{c.de_detalle ? c.nombre : <strong>{c.nombre}</strong>}{!c.activa && <> <Chip>Inactiva</Chip></>}</td>
                <td><Chip tono={c.tipo === "activo" || c.tipo === "ingreso" ? "ok" : c.tipo === "pasivo" || c.tipo === "gasto" || c.tipo === "costo" ? "aviso" : "info"}>{TIPOS[c.tipo]}</Chip></td>
                <td>{c.de_detalle ? "Detalle" : "Grupo"}</td>
                <td>{c.de_detalle && actividadSugerida(c.codigo, c.tipo, c.nombre) ? CORTAS[(c.actividad_flujo as Actividad | null) ?? actividadSugerida(c.codigo, c.tipo, c.nombre)!] + (c.actividad_flujo ? "" : " (sugerida)") : ""}</td>
                <td>{c.de_detalle ? (() => { const k = c.casilla_ir2 ?? casillaSugerida(c.codigo, c.tipo, c.nombre); return k ? `${k.replace("A1:", "A-1 ").replace("B1:", "B-1 ")}${c.casilla_ir2 ? "" : " (sugerida)"}` : ""; })() : ""}</td>
                {editable && <td className="num"><a href={`/e/${id}/catalogo?editar=${c.id}`}>Editar</a></td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
)}</Cajas>
    </Pagina>
  );
}
