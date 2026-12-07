"use client";

export function BotonImprimir({ texto = "Imprimir o guardar PDF", className }: { texto?: string; className?: string }) {
  return <button type="button" className={className} onClick={() => window.print()}>{texto}</button>;
}
