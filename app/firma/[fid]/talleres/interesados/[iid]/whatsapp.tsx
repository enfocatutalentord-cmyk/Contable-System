"use client";

// Abre el chat con la información del taller y deja a la persona como «Contactado».
export function EnviarInfo({ url, alEnviar }: { url: string; alEnviar: () => Promise<void> }) {
  return <a className="ui-boton primario" href={url} target="_blank" rel="noreferrer" onClick={() => void alEnviar()}>Enviar información del taller</a>;
}
