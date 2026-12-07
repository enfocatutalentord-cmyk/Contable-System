import Link from "next/link";
import { LimpiarMenu } from "../limpiar-menu";
import { entrar } from "../acciones-cuenta";
import { Formulario } from "../formulario";
import { Portada, Tarjeta } from "../ui/portada";

export const metadata = { title: "Entrar · Empire Tax & Legal" };

export default function Entrar() {
  return (
    <Portada>
      <LimpiarMenu />
      <Tarjeta titulo="Entrar" descripcion="Accede con el correo y la contraseña de tu usuario." pie={
        <>
          <p><Link href="/recuperar">¿Olvidaste tu contraseña?</Link></p>
          <p>¿No tienes cuenta? <Link href="/registro">Crea una</Link></p>
        </>
      }>
        <Formulario accion={entrar} boton="Entrar">
          <label>Correo<input name="email" type="email" autoComplete="email" required /></label>
          <label>Contraseña<input name="clave" type="password" autoComplete="current-password" required /></label>
        </Formulario>
      </Tarjeta>
    </Portada>
  );
}
