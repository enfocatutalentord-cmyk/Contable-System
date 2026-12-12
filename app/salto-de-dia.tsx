"use client";

import { useRouter } from "next/navigation";

// Calendario desplegable para ir a cualquier día de una agenda sin pasar de uno en uno: al elegir la fecha se abre ese día. `base` es la
// dirección de la pantalla y `otros` lo que debe conservar (la persona, el cliente…); `campo` es el nombre del parámetro del día.
export function SaltoDeDia({ base, otros = {}, campo = "dia", valor, etiqueta = "Ir a otro día" }: {
  base: string; otros?: Record<string, string>; campo?: string; valor: string; etiqueta?: string;
}) {
  const router = useRouter();
  return (
    <label className="salto-dia">{etiqueta}
      <input type="date" value={valor} aria-label={etiqueta} onChange={(e) => {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) return;
        router.push(`${base}?${new URLSearchParams({ ...otros, [campo]: e.target.value })}`);
      }} />
    </label>
  );
}
