import { COMO_LLEGO, TIPOS_CLIENTE } from "@/lib/ficha";

// Lo que se marca al crear un cliente: su tipo y por dónde llegó. Los nombres son los que lee `leerLlegada`.
export function CamposLlegada() {
  return (
    <div className="fila">
      <label>Tipo de cliente
        <select name="llegada_tipo" defaultValue="" required>
          <option value="" disabled>Elige el tipo…</option>
          {Object.entries(TIPOS_CLIENTE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <small className="sub">Solo los fijos generan la factura de la iguala cada mes.</small>
      </label>
      <label>Cómo llegó
        <select name="llegada_como" defaultValue="" required>
          <option value="" disabled>Elige por dónde…</option>
          {Object.entries(COMO_LLEGO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </label>
      <label style={{ flex: "1 1 220px" }}>Si fue referido, ¿por quién?<input name="llegada_referido" maxLength={200} /></label>
    </div>
  );
}
