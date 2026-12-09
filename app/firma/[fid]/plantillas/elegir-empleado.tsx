"use client";

import { useState } from "react";
import { buscarPorCedula } from "@/lib/empleados";

// En una carta: se escribe la cédula del empleado (o se elige de la lista) y el sistema usa sus datos. La cédula no viaja en la dirección.
export function ElegirEmpleado({ empleados, elegido, empresa, plantilla, solicitud, tramite }: {
  empleados: { id: string; nombre: string; cedula: string | null }[]; elegido: string; empresa: string; plantilla: string; solicitud?: string; tramite?: { id: string; paso: string };
}) {
  const [id, setId] = useState(elegido);
  const [cedula, setCedula] = useState("");
  const [aviso, setAviso] = useState<string | null>(null);
  const escribir = (v: string) => {
    setCedula(v);
    const r = buscarPorCedula(empleados, v);
    setAviso(r.empleado ? `Es ${r.empleado.nombre}.` : r.aviso);
    if (r.empleado) setId(r.empleado.id);
    else if (v) setId("");
  };
  return (
    <form method="get" className="ui-panel fila" style={{ marginBottom: 14, padding: "14px 16px", alignItems: "flex-end" }}>
      <input type="hidden" name="empresa" value={empresa} />
      <input type="hidden" name="plantilla" value={plantilla} />
      {solicitud && <input type="hidden" name="solicitud" value={solicitud} />}
      {tramite && <><input type="hidden" name="tramite" value={tramite.id} /><input type="hidden" name="paso" value={tramite.paso} /></>}
      <label style={{ flex: "1 1 200px" }}>Cédula del empleado
        <input value={cedula} onChange={(e) => escribir(e.target.value)} inputMode="numeric" placeholder="402-1234567-8" autoComplete="off" />
      </label>
      <label style={{ flex: "2 1 260px" }}>Empleado de la ficha del cliente
        <select name="empleado" value={id} onChange={(e) => { setId(e.target.value); setCedula(""); setAviso(null); }}>
          <option value="">Escribir los datos a mano</option>
          {empleados.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}
        </select>
      </label>
      <button className="ui-boton" type="submit">Usar sus datos</button>
      {aviso && <p className="sub" role="status" style={{ flex: "1 1 100%", margin: 0 }}>{aviso}</p>}
    </form>
  );
}
