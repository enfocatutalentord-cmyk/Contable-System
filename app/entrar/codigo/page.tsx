import Link from "next/link";
import { redirect } from "next/navigation";
import { entradaPendiente } from "@/lib/auth";
import { verificarEntrada } from "../../acciones-cuenta";
import { Formulario } from "../../formulario";
import { Portada, Tarjeta } from "../../ui/portada";

export const metadata = { title: "Código de verificación · Empire Tax & Legal" };

export default async function Codigo() {
  const p = await entradaPendiente();
  if (!p) redirect("/entrar");
  return (
    <Portada>
      <Tarjeta titulo="Verificación en dos pasos" descripcion={<>Hola, {p.nombre}. Abre tu app de autenticación y escribe el código de 6 dígitos de Empire Tax & Legal.</>} pie={
        <>
          <p>
            ¿No tienes el celular? Escribe uno de tus códigos de recuperación (por ejemplo, abcde-23456).
            Si tampoco los tienes, pide al administrador de tu firma que te quite la verificación desde Personas y accesos.
          </p>
          <p><Link href="/entrar">← Entrar con otra cuenta</Link></p>
        </>
      }>
        <Formulario accion={verificarEntrada} boton="Verificar">
          <label>Código<input name="codigo" inputMode="numeric" autoComplete="one-time-code" maxLength={11} autoFocus required /></label>
        </Formulario>
      </Tarjeta>
    </Portada>
  );
}
