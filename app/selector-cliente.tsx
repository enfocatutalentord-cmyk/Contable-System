"use client";

import { usePathname, useRouter } from "next/navigation";

// El cliente de la pestaña abierta: al cambiarlo se queda en la misma pestaña (rediseño por menú, entrega C; antes era «Viendo», arriba).
// Las empresas de la dueña no son clientes (rediseño R2): no salen en la lista.
export function SelectorCliente({ firmaId, clientes, actual, etiqueta = "Cliente" }: {
  firmaId: string; clientes: { id: string; nombre: string; propia?: boolean }[]; actual: string | null; etiqueta?: string;
}) {
  const router = useRouter();
  const ruta = usePathname();
  const ir = (id: string) => {
    if (!id) return router.push(`/firma/${firmaId}`);
    // Pestaña actual sin lo que es de un documento en particular (/facturas/<id> → /facturas).
    const pestana = ruta.match(/^\/e\/[^/]+(\/.*)?$/)?.[1]?.split("/")
      .filter((p) => p && !/^[0-9a-f-]{36}$|^\d+$/.test(p) && p !== "editar" && p !== "nuevo" && p !== "nueva").join("/") ?? "";
    router.push(`/e/${id}${pestana ? `/${pestana}` : ""}`);
  };
  return (
    <label className="selector-cliente">
      <span>{etiqueta}</span>
      <select value={actual ?? ""} onChange={(e) => ir(e.target.value)} aria-label={etiqueta}>
        {clientes.filter((c) => !c.propia).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
      </select>
    </label>
  );
}
