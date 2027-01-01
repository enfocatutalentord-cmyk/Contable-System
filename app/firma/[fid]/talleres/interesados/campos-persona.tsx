export function CamposPersona({ p }: { p?: { nombre?: string; telefono?: string | null; email?: string | null; cedula?: string | null } }) {
  return (
    <>
      <label>Nombre y apellido<input name="nombre" required maxLength={120} defaultValue={p?.nombre} /></label>
      <label>Teléfono<input name="telefono" inputMode="tel" maxLength={30} defaultValue={p?.telefono ?? ""} /></label>
      <label>Correo<input name="email" type="email" maxLength={160} defaultValue={p?.email ?? ""} /></label>
      <label>Cédula o RNC<input name="cedula" inputMode="numeric" maxLength={15} defaultValue={p?.cedula ?? ""} /></label>
    </>
  );
}
