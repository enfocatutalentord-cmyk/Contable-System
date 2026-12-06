import { db } from "./db.ts";

// Buscador global de la barra de arriba (Ctrl+K; reconstrucción, entrega 1). Busca solo entre lo que la persona ya puede ver: sus clientes
// (la lista que `clientesDeFirma` le da) y, de esos clientes, los trámites y las facturas. Las pantallas se buscan en el navegador.

export type Resultado = { grupo: "Clientes" | "Trámites" | "Facturas"; titulo: string; detalle: string; href: string };
export type ClienteBusqueda = { id: string; nombre: string; rnc: string | null; propia?: boolean };

export const MIN_CONSULTA = 2;
export const MAX_CONSULTA = 60;
const POR_GRUPO = 6;

// Sin acentos, en minúsculas y con los espacios juntos: «Rodríguez  SRL» y «rodriguez srl» son lo mismo.
export const normalizar = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

// La consulta como la escribió la persona, o null si es muy corta o muy larga.
export function leerConsulta(bruto: string | null | undefined): string | null {
  const q = (bruto ?? "").replace(/\s+/g, " ").trim();
  return q.length >= MIN_CONSULTA && q.length <= MAX_CONSULTA ? q : null;
}

// Para ILIKE: que % y _ escritos por la persona se busquen tal cual.
export const comoLike = (q: string) => "%" + q.replace(/[\\%_]/g, (c) => "\\" + c) + "%";

export function buscarClientes(clientes: ClienteBusqueda[], q: string): Resultado[] {
  const n = normalizar(q);
  const digitos = q.replace(/\D/g, "");
  return clientes
    .filter((c) => normalizar(c.nombre).includes(n) || (digitos.length >= 3 && (c.rnc ?? "").replace(/\D/g, "").includes(digitos)))
    .slice(0, POR_GRUPO)
    .map((c) => ({ grupo: "Clientes" as const, titulo: c.nombre, detalle: c.rnc ? `RNC ${c.rnc}${c.propia ? " · contabilidad" : ""}` : c.propia ? "Contabilidad" : "Sin RNC", href: `/e/${c.id}` }));
}

export async function buscar(firmaId: string, clientes: ClienteBusqueda[], consulta: string): Promise<Resultado[]> {
  const ids = clientes.map((c) => c.id);
  const nombre = new Map(clientes.map((c) => [c.id, c.nombre]));
  const resultados = buscarClientes(clientes, consulta);
  if (!ids.length) return resultados;
  const patron = comoLike(consulta);
  // Consultas con el usuario dueño de la base: se filtra siempre por las empresas que la persona ve (no hay RLS aquí).
  const [tramites, facturas] = await Promise.all([
    db()<{ id: string; empresa_id: string; tipo: string; numero: string | null; estado: string }[]>`
      SELECT id, empresa_id, tipo, numero, estado FROM tramites
       WHERE empresa_id::text = ANY(${ids}::text[]) AND (tipo ILIKE ${patron} OR numero ILIKE ${patron})
       ORDER BY (estado = 'abierto') DESC, fecha DESC LIMIT ${POR_GRUPO}`,
    db()<{ id: string; empresa_id: string; ncf: string | null; cliente: string; total: string; fecha: string }[]>`
      SELECT f.id, f.empresa_id, COALESCE(f.ncf, f.ncf_externo) AS ncf, c.nombre AS cliente, f.total::text AS total, to_char(f.fecha, 'YYYY-MM-DD') AS fecha
        FROM facturas f JOIN clientes c ON c.id = f.cliente_id
       WHERE f.empresa_id::text = ANY(${ids}::text[]) AND (f.ncf ILIKE ${patron} OR f.ncf_externo ILIKE ${patron} OR c.nombre ILIKE ${patron})
       ORDER BY f.fecha DESC LIMIT ${POR_GRUPO}`,
  ]);
  for (const t of tramites) {
    resultados.push({ grupo: "Trámites", titulo: t.tipo, detalle: `${nombre.get(t.empresa_id) ?? ""}${t.numero ? ` · ${t.numero}` : ""} · ${t.estado === "abierto" ? "abierto" : "cerrado"}`,
      href: `/firma/${firmaId}/tramites/${t.empresa_id}/${t.id}` });
  }
  for (const f of facturas) {
    resultados.push({ grupo: "Facturas", titulo: f.ncf ?? "Borrador sin comprobante", detalle: `${f.cliente} · ${nombre.get(f.empresa_id) ?? ""} · ${f.fecha}`, href: `/e/${f.empresa_id}/facturas/${f.id}` });
  }
  return resultados;
}
