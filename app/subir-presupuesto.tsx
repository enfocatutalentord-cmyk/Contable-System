// Reconstrucción 4a: la casilla con la que quien autoriza sube el presupuesto al registrar un pago que no alcanza. Solo se muestra con la
// regla encendida.
export function SubirPresupuesto() {
  return (
    <label style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: "1 1 100%", margin: "8px 0" }}>
      <input type="checkbox" name="subir_presupuesto" value="1" style={{ minHeight: 0, width: "auto" }} /> Si no alcanza el presupuesto, subirlo y registrar
    </label>
  );
}
