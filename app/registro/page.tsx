import Link from "next/link";
import { registrarse } from "../acciones-cuenta";
import { Formulario } from "../formulario";
import { Portada, Tarjeta } from "../ui/portada";

export const metadata = { title: "Crear cuenta · Empire Tax & Legal" };

export default function Registro() {
  return (
    <Portada ancho={460}>
      <Tarjeta titulo="Crear cuenta de la firma" descripcion="Registra tu firma contable. Después agregas a tus clientes y a tu equipo."
        pie={<p>¿Ya tienes cuenta? <Link href="/entrar">Entra</Link></p>}>
        <Formulario accion={registrarse} boton="Crear cuenta">
          <label>Tu nombre<input name="nombre" autoComplete="name" required /></label>
          <label>Correo<input name="email" type="email" autoComplete="email" required /></label>
          <label>Contraseña (mínimo 10 caracteres)<input name="clave" type="password" autoComplete="new-password" minLength={10} required /></label>
          <label>Nombre de la firma<input name="firma" required placeholder="Ej.: Empire Tax & Legal" /></label>
          <label>RNC de la firma (opcional)<input name="rnc" inputMode="numeric" placeholder="9 dígitos" /></label>
        </Formulario>
      </Tarjeta>
    </Portada>
  );
}
