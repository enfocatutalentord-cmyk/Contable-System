"use client";

import { startTransition, type FormEvent } from "react";
import { MAXIMO_ARCHIVO, MAXIMO_ENVIO, PARTE, TIPO_SUBIDA } from "@/lib/limites";

// Envía el formulario a su server action sin que React lo vacíe al terminar: si vuelve un error o un aviso,
// lo que la persona escribió se conserva. Incluye el botón que lo envió (por ejemplo, «Contabilizar»).
// Antes de enviar: los archivos marcados con data-grande que no caben en un envío suben por partes, y el logo (data-logo) se achica solo.
export function alEnviar(enviar: (fd: FormData) => void) {
  return (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const fd = new FormData(form, submitter);
    const campos = (marca: string) => [...form.querySelectorAll<HTMLInputElement>(`input[type=file][${marca}]`)].filter((i) => i.name && i.files?.length);
    const grandes = campos("data-grande");
    const logos = campos("data-logo");
    const peso = grandes.flatMap((i) => [...i.files!]).reduce((s, a) => s + a.size, 0);
    if (!logos.length && peso <= PARTE) return startTransition(() => enviar(fd));
    if (form.dataset.subiendo) return;
    form.dataset.subiendo = "si";
    void preparar(form, fd, logos, peso > PARTE ? grandes : [])
      .then((listo) => { if (listo) startTransition(() => enviar(fd)); })
      .finally(() => { delete form.dataset.subiendo; });
  };
}

async function preparar(form: HTMLFormElement, fd: FormData, logos: HTMLInputElement[], grandes: HTMLInputElement[]): Promise<boolean> {
  form.querySelector(".aviso-subida")?.remove();
  const aviso = document.createElement("p");
  aviso.className = "aviso-subida sub";
  aviso.setAttribute("role", "status");
  form.append(aviso);
  try {
    for (const i of logos) fd.set(i.name, await achicar(i.files![0]));
    const archivos = grandes.flatMap((i) => [...i.files!]);
    const pesado = archivos.find((a) => a.size > MAXIMO_ARCHIVO);
    if (pesado) throw new Error(`«${pesado.name}» pasa de 25 MB.`);
    const total = archivos.reduce((s, a) => s + a.size, 0);
    if (total > MAXIMO_ENVIO) throw new Error("Entre todos pasan de 60 MB: súbelos en varias veces.");
    let enviado = 0;
    for (const campo of grandes) {
      fd.delete(campo.name);
      for (const a of campo.files!) {
        const id = crypto.randomUUID();
        for (let n = 0; n * PARTE < a.size; n++) {
          aviso.textContent = `Subiendo… ${Math.round((enviado / total) * 100)} %`;
          const parte = a.slice(n * PARTE, (n + 1) * PARTE);
          const r = await fetch(`/api/subidas?id=${id}&n=${n}`, { method: "POST", body: parte });
          if (r.status !== 204) throw new Error("No se pudo subir el archivo. Revisa tu conexión e inténtalo otra vez.");
          enviado += parte.size;
        }
        fd.append(campo.name, new File([id], a.name, { type: TIPO_SUBIDA }));
      }
    }
    aviso.remove();
    return true;
  } catch (e) {
    aviso.className = "aviso-subida error";
    aviso.setAttribute("role", "alert");
    aviso.textContent = e instanceof Error ? e.message : "No se pudo preparar el archivo.";
    return false;
  }
}

// El logo se guarda a 800 puntos de lado como mucho: así cualquier imagen sirve, sin importar cuánto pese.
async function achicar(archivo: File): Promise<File> {
  let imagen: ImageBitmap;
  try { imagen = await createImageBitmap(archivo); } catch { return archivo; } // si no es una imagen, el servidor lo dice
  if (Math.max(imagen.width, imagen.height) <= 800 && archivo.size <= 1024 * 1024) return archivo;
  const tipo = archivo.type === "image/jpeg" ? "image/jpeg" : "image/png";
  // Si todavía pesa más de 1 MB (una foto con mucho detalle), se achica un poco más.
  for (const lado of [800, 600, 450, 300]) {
    const k = Math.min(1, lado / Math.max(imagen.width, imagen.height));
    const lienzo = document.createElement("canvas");
    lienzo.width = Math.max(1, Math.round(imagen.width * k));
    lienzo.height = Math.max(1, Math.round(imagen.height * k));
    lienzo.getContext("2d")!.drawImage(imagen, 0, 0, lienzo.width, lienzo.height);
    const blob = await new Promise<Blob | null>((listo) => lienzo.toBlob(listo, tipo, 0.9));
    if (blob && blob.size <= 1024 * 1024) return new File([blob], archivo.name, { type: tipo });
  }
  return archivo;
}
