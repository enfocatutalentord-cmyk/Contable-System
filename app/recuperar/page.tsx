import Link from "next/link";
import { pedirRecuperacion } from "../acciones-cuenta";
import { Formulario } from "../formulario";
import { Portada, Tarjeta } from "../ui/portada";

export const metadata = { title: "Olvidé mi contraseña · Empire Tax & Legal" };

export default function Recuperar() {
  return (
    <Portada>
      <Tarjeta titulo="¿Olvidaste tu contraseña?" descripcion="Escribe tu correo y te enviamos un enlace para crear una nueva."
        pie={<p><Link href="/entrar">← Volver a entrar</Link></p>}>
        <Formulario accion={pedirRecuperacion} boton="Enviar enlace">
          <label>Correo<input name="email" type="email" autoComplete="email" required /></label>
        </Formulario>
      </Tarjeta>
    </Portada>
  );
}
