"use client";

import { useState } from "react";

// La línea «Ver asiento»: lo que va a quedar en la contabilidad según lo elegido en el formulario. «debe» y «haber» son el nombre del
// campo que trae la cuenta, o un texto fijo.
export function VerAsiento({ debe, haber, monto = "monto" }: { debe: string | { texto: string }; haber: string | { texto: string }; monto?: string }) {
  const [texto, setTexto] = useState("");
  const mirar = (d: HTMLDetailsElement) => {
    const f = d.closest("form");
    if (!d.open || !f) return;
    const de = (c: string | { texto: string }) => {
      if (typeof c !== "string") return c.texto;
      const s = f.elements.namedItem(c);
      return s instanceof HTMLSelectElement && s.value ? s.options[s.selectedIndex].text : "(sin elegir)";
    };
    const m = f.elements.namedItem(monto);
    setTexto(`Debe ${de(debe)} · Haber ${de(haber)} · RD$ ${m instanceof HTMLInputElement && m.value ? m.value : "0"}`);
  };
  return (
    <details style={{ flex: "1 1 100%" }} onToggle={(e) => mirar(e.currentTarget)}>
      <summary className="sub">Ver asiento</summary>
      <p className="sub" style={{ margin: "6px 0 0" }}>{texto}</p>
    </details>
  );
}
