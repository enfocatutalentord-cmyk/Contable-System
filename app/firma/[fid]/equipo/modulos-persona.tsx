"use client";

import { useState } from "react";
import { INICIOS, MODULOS, type Modulos, type NivelModulo } from "@/lib/modulos";

// Los módulos de una persona: «Acceso» (puede trabajar) o «Solo ver». Marcar una casilla quita la otra.
export function ModulosPersona({ nombre, inicial, crearClientes, aprobar, conAprobacion }: {
  nombre: string; inicial: Modulos; crearClientes: boolean; aprobar: boolean; conAprobacion: boolean;
}) {
  const [m, setM] = useState<Modulos>(inicial);
  const poner = (clave: keyof Modulos, nivel: NivelModulo, marcado: boolean) => setM((x) => ({ ...x, [clave]: marcado ? nivel : undefined }));
  const linea = { flexDirection: "row", alignItems: "center", gap: 6 } as const;
  return (
    <div>
      <div className="fila" style={{ margin: "8px 0", alignItems: "center" }}>
        <span className="sub">Marcar de inicio como:</span>
        {INICIOS.map((i) => <button key={i.nombre} type="button" className="boton" onClick={() => setM(i.modulos)}>{i.nombre}</button>)}
        <button type="button" className="boton" onClick={() => setM({})}>Desmarcar todo</button>
      </div>
      <div className="ui-tabla" style={{ marginBottom: 12 }}>
        <table>
          <thead><tr><th>Módulo</th><th>Acceso</th><th>Solo ver</th></tr></thead>
          <tbody>
            {MODULOS.map((x) => (
              <tr key={x.clave}>
                <td>{x.nombre}{m[x.clave] && <input type="hidden" name={`modulo|${x.clave}`} value={m[x.clave]} />}</td>
                {(["acceso", "ver"] as const).map((n) => (
                  <td key={n}><input type="checkbox" style={{ minHeight: 0 }} aria-label={`${x.nombre}: ${n === "acceso" ? "Acceso" : "Solo ver"} para ${nombre}`}
                    checked={m[x.clave] === n} onChange={(ev) => poner(x.clave, n, ev.target.checked)} /></td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <label style={linea}><input type="checkbox" name="crear_clientes" defaultChecked={crearClientes} style={{ minHeight: 0 }} /> Puede crear clientes nuevos</label>
      <label style={linea}><input type="checkbox" name="aprobar" defaultChecked={aprobar} style={{ minHeight: 0 }} /> Puede aprobar o devolver lo que otros preparan</label>
      <label style={linea}><input type="checkbox" name="con_aprobacion" defaultChecked={conAprobacion} style={{ minHeight: 0 }} /> Lo que emite, anula o cierra queda pendiente de aprobación</label>
      <p className="sub">Contabilidad y Administración son solo de las administradoras. Con «Facturación», en Empire solo factura y cobra.</p>
    </div>
  );
}
