"use client";

import { useState } from "react";

// Firma o sello: la foto se achica y se le quita el fondo claro aquí mismo, antes de enviarla.
export function ImagenSinFondo({ nombre, etiqueta }: { nombre: string; etiqueta: string }) {
  const [vista, setVista] = useState("");
  const [error, setError] = useState("");
  return (
    <label>{etiqueta} (PNG o foto)
      <input type="file" name={nombre} accept="image/png,image/jpeg" onChange={async (e) => {
        const input = e.currentTarget;
        const a = input.files?.[0];
        setVista(""); setError("");
        if (!a || a.name.startsWith("limpia-")) return;
        try {
          const limpia = await sinFondo(a);
          const t = new DataTransfer();
          t.items.add(limpia);
          input.files = t.files;
          setVista(URL.createObjectURL(limpia));
        } catch {
          input.value = "";
          setError("No se pudo leer la imagen.");
        }
      }} />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {vista && <img src={vista} alt="Cómo quedará" style={{ maxWidth: 220, background: "#fff", borderRadius: 6, padding: 6 }} />}
      {error && <span className="error">{error}</span>}
    </label>
  );
}

async function sinFondo(a: File): Promise<File> {
  const img = await createImageBitmap(a);
  const k = Math.min(1, 700 / Math.max(img.width, img.height));
  const lienzo = document.createElement("canvas");
  lienzo.width = Math.round(img.width * k);
  lienzo.height = Math.round(img.height * k);
  const c = lienzo.getContext("2d")!;
  c.drawImage(img, 0, 0, lienzo.width, lienzo.height);
  const p = c.getImageData(0, 0, lienzo.width, lienzo.height);
  // El papel es lo más claro: su tono sale de las esquinas, así también sirve una foto con poca luz.
  const luz = (i: number) => 0.299 * p.data[i] + 0.587 * p.data[i + 1] + 0.114 * p.data[i + 2];
  const esquinas = [0, (lienzo.width - 1) * 4, (p.data.length - lienzo.width * 4), p.data.length - 4].filter((i) => p.data[i + 3] > 200).map(luz);
  const papel = esquinas.length ? esquinas.sort((x, y) => x - y)[Math.floor(esquinas.length / 2)] : 255;
  for (let i = 0; i < p.data.length; i += 4) {
    const dif = papel - luz(i);
    p.data[i + 3] = dif <= 30 ? 0 : dif >= 70 ? p.data[i + 3] : Math.round((p.data[i + 3] * (dif - 30)) / 40);
  }
  c.putImageData(p, 0, 0);
  const blob = await new Promise<Blob>((ok, mal) => lienzo.toBlob((b) => (b ? ok(b) : mal()), "image/png"));
  return new File([blob], "limpia-imagen.png", { type: "image/png" });
}
