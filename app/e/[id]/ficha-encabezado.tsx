import Link from "next/link";
import { Chip, type Tono } from "@/app/ui/componentes";
import { conEmpresa, db } from "@/lib/db";
import { CATEGORIAS, ESTADOS_CLIENTE, TIPOS_CLIENTE } from "@/lib/ficha";
import { textoRnc } from "@/lib/firma";
import { puedeVer } from "@/lib/pestanas";
import { FichaPestanas, type PestanaFicha } from "./ficha-pestanas";

const TONO_ESTADO: Record<string, Tono> = { activo: "ok", prospecto: "dorado", en_cero: "aviso", sin_operaciones: "aviso", retirado: "peligro" };

// Encabezado fijo de la ficha: nombre, RNC, tipo, categoría, estado y responsable, con los botones rápidos (rediseño, entrega 9).
export async function FichaEncabezado({ id, firmaId, propiaId, pestanas, pestanasPropia, suspendido }: {
  id: string; firmaId: string; propiaId: string | null; pestanas: string[] | null; pestanasPropia: string[] | null | false; suspendido: boolean;
}) {
  const [c] = await db()<{
    nombre: string; rnc: string | null; nombre_provisional: boolean; en_constitucion: boolean; tipo_cliente: string | null; categoria: string | null;
    estado_cliente: string; activa: boolean; responsable: string | null; formalizado: boolean;
  }[]>`
    SELECT e.nombre, e.rnc, e.nombre_provisional, e.en_constitucion, e.tipo_cliente, e.categoria, e.estado_cliente, e.activa, u.nombre AS responsable,
           (e.ficha_firmada IS NOT NULL AND e.hoja_firmada IS NOT NULL AND e.contrato_firmado IS NOT NULL) AS formalizado
      FROM empresas e LEFT JOIN usuarios u ON u.id = e.responsable_id WHERE e.id = ${id} AND e.firma_id = ${firmaId}`;
  if (!c) return null;
  const ve = (r: string) => puedeVer(pestanas, r);
  // Facturar es de Empire: hace falta ver sus facturas y que el cliente esté en su facturación.
  const factura = propiaId && pestanasPropia !== false && puedeVer(pestanasPropia, "/facturas")
    ? (await conEmpresa(propiaId, (tx) => tx<{ id: string }[]>`SELECT id FROM clientes WHERE empresa_vinculada_id = ${id} AND empresa_id = ${propiaId} LIMIT 1`))[0]?.id
    : undefined;
  const base = `/e/${id}`;
  const lista: (PestanaFicha | false)[] = [
    ve("") && { clave: "resumen", nombre: "Resumen", href: base },
    ve("/empresa") && { clave: "datos", nombre: "Datos", href: `${base}/empresa` },
    ve("/expediente") && { clave: "documentos", nombre: "Documentos", href: `${base}/expediente` },
    ve("/bitacora") && { clave: "actividad", nombre: "Actividad", href: `${base}/bitacora/actividad` },
    ve("/solicitudes") && { clave: "solicitudes", nombre: "Solicitudes y trámites", href: `${base}/solicitudes` },
    ve("/empresa") && { clave: "cobros", nombre: "Cobros y facturación", href: `${base}/empresa?seccion=cobros` },
    (ve("/dgii") || ve("/notificaciones")) && { clave: "impuestos", nombre: "Impuestos", href: `${base}${ve("/dgii") ? "/dgii" : "/notificaciones"}` },
    ve("/empresa") && { clave: "citas", nombre: "Citas", href: `${base}/empresa?seccion=citas` },
    ve("/bitacora") && { clave: "reportes", nombre: "Reportes", href: `${base}/bitacora/reporte` },
  ];
  const estado = c.activa ? c.estado_cliente : "retirado";
  return (
    <FichaPestanas pestanas={lista.filter((x): x is PestanaFicha => !!x)}>
      <div className="ficha-cabecera">
        <div>
          <p className="ficha-nombre">{c.nombre}</p>
          <div className="ui-fila" style={{ gap: 6 }}>
            <span className="sub" style={{ margin: 0 }}>{textoRnc(c)}</span>
            <Chip tono={c.tipo_cliente ? "info" : "aviso"}>{c.tipo_cliente ? TIPOS_CLIENTE[c.tipo_cliente] : "Sin tipo"}</Chip>
            {c.categoria && <Chip>{CATEGORIAS[c.categoria]}</Chip>}
            <Chip tono={TONO_ESTADO[estado] ?? "neutro"}>{c.activa ? ESTADOS_CLIENTE[c.estado_cliente] : "Inactivo"}</Chip>
            {suspendido && <Chip tono="peligro">Suspendido</Chip>}
            {!c.formalizado && <Chip tono="aviso">Sin formalizar</Chip>}
            <span className="sub" style={{ margin: 0 }}>{c.responsable ? `Responsable: ${c.responsable}` : "Sin responsable"}</span>
          </div>
        </div>
        <div className="ui-acciones">
          <Link className="ui-boton chico" href={`/firma/${firmaId}/solicitudes/nueva?cliente=${id}`}>+ Solicitud</Link>
          <Link className="ui-boton chico" href={`/firma/${firmaId}/tramites/nuevo?cliente=${id}`}>+ Trámite</Link>
          {ve("") && <Link className="ui-boton chico" href={`${base}#nota`}>Agendar nota</Link>}
          {ve("/bitacora") && <Link className="ui-boton chico" href={`${base}/bitacora#mensaje`}>Enviar mensaje</Link>}
          {factura && <Link className="ui-boton chico primario" href={`/e/${propiaId}/facturas/nueva?cliente=${factura}`}>Facturar</Link>}
        </div>
      </div>
    </FichaPestanas>
  );
}
