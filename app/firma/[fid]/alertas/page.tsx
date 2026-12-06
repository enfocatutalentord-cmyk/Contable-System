import Link from "next/link";
import { accesoFirma } from "@/lib/acceso";
import { grupoDeAlerta, TIPOS_ALERTA } from "@/lib/alertas";
import { alertasDeFirma, clientesDeFirma } from "@/lib/firma";
import { hoyISO } from "@/lib/montos";
import { avisosNormasDeFirma } from "@/lib/normas";
import { EnviarWhatsApp } from "@/app/whatsapp";

export const metadata = { title: "Alertas · Empire Tax & Legal" };

// Alertas de todos los clientes (bloque 3b, Documento maestro, sección 9): primero lo urgente. Se calculan con lo registrado y
// desaparecen solas cuando se resuelve lo que avisan.
export default async function Alertas({ params, searchParams }: {
  params: Promise<{ fid: string }>; searchParams: Promise<{ tipo?: string; grupo?: string }>;
}) {
  const { fid } = await params;
  const { tipo, grupo } = await searchParams;
  // Las alertas las ven las administradoras y la auxiliar (documento de Patricia, 3-dic-2026); cada quien, las de los clientes que ve. Los
  // usuarios de clientes no llegan aquí: el menú de la firma los lleva a su empresa.
  const { firma, usuario } = await accesoFirma(fid, false);
  const clientes = (await clientesDeFirma(fid, usuario.id, firma.administrador)).filter((c) => !c.propia);
  const [todas, normas] = await Promise.all([alertasDeFirma(clientes, hoyISO()), avisosNormasDeFirma(fid, hoyISO(), usuario.id, firma.administrador)]);
  // «Pendientes» e «Impuestos del mes» son las dos campanas de la barra de arriba; cada una abre su parte.
  const grupoElegido = grupo === "impuestos" || grupo === "pendientes" ? grupo : "";
  const deGrupo = grupoElegido ? todas.filter((a) => grupoDeAlerta(a.tipo) === grupoElegido) : todas;
  const filtro = tipo && tipo in TIPOS_ALERTA ? tipo : "";
  const visibles = filtro ? deGrupo.filter((a) => a.tipo === filtro) : deGrupo;
  const urgentes = todas.filter((a) => a.nivel === "urgente").length;
  const cuenta = (t: string) => deGrupo.filter((a) => a.tipo === t).length;
  const g = grupoElegido ? `grupo=${grupoElegido}&` : "";

  return (
    <>
      <h1>{grupoElegido === "impuestos" ? "Alertas · Impuestos del mes" : grupoElegido === "pendientes" ? "Alertas · Pendientes" : "Alertas"}</h1>
      <p className="sub">
        Lo que vence o falta en cada cliente: comprobantes, declaraciones, notificaciones de pago, documentos, formalización, registro
        mercantil y ONAPI, contratos e igualas y fechas de fidelidad. Desaparecen solas cuando se resuelve lo que avisan.
        {" "}{todas.length ? `${todas.length} alerta${todas.length > 1 ? "s" : ""}${urgentes ? `, ${urgentes} urgente${urgentes > 1 ? "s" : ""}` : ""}.` : "No hay alertas."}
      </p>
      <nav className="fila" style={{ marginBottom: 12 }} aria-label="Tipo">
        <Link className={`boton${!grupoElegido && !filtro ? " primario" : ""}`} href={`/firma/${fid}/alertas`}>Todas ({todas.length})</Link>
        <Link className={`boton${grupoElegido === "pendientes" && !filtro ? " primario" : ""}`} href={`/firma/${fid}/alertas?grupo=pendientes`}>Pendientes ({todas.filter((a) => grupoDeAlerta(a.tipo) === "pendientes").length})</Link>
        <Link className={`boton${grupoElegido === "impuestos" && !filtro ? " primario" : ""}`} href={`/firma/${fid}/alertas?grupo=impuestos`}>Impuestos del mes ({todas.filter((a) => grupoDeAlerta(a.tipo) === "impuestos").length})</Link>
        {Object.entries(TIPOS_ALERTA).filter(([k]) => cuenta(k)).map(([k, v]) => (
          <Link key={k} className={`boton${filtro === k ? " primario" : ""}`} href={`/firma/${fid}/alertas?${g}tipo=${k}`}>{v} ({cuenta(k)})</Link>
        ))}
      </nav>
      {normas.length > 0 && (
        <div className="tarjeta" style={{ marginBottom: 16 }}>
          <div className="entre">
            <h2 style={{ margin: 0 }}>Normas y tasas</h2>
            <Link href={`/firma/${fid}/normas`}>Abrir</Link>
          </div>
          <ul style={{ margin: "8px 0 0", paddingLeft: 18 }}>
            {normas.map((a, i) => <li key={i} style={a.nivel === "urgente" ? { color: "var(--peligro)" } : undefined}><Link href={a.enlace}>{a.texto}</Link></li>)}
          </ul>
        </div>
      )}
      <div className="tabla-envoltura">
        <table>
          <thead><tr><th>Cliente</th><th>Qué</th><th>Alerta</th><th>Mensaje</th></tr></thead>
          <tbody>
            {visibles.map((a, i) => (
              <tr key={i}>
                <td><strong>{a.cliente.nombre}</strong></td>
                <td>{TIPOS_ALERTA[a.tipo]}</td>
                <td style={a.nivel === "urgente" ? { color: "var(--peligro)", fontWeight: 600 } : undefined}><Link href={a.enlace}>{a.texto}</Link></td>
                <td>{a.mensaje && <EnviarWhatsApp empresaId={a.cliente.id} clave={a.mensaje.clave} docRef={a.mensaje.ref ?? null} extra={a.mensaje.extra} etiqueta="WhatsApp" />}</td>
              </tr>
            ))}
            {visibles.length === 0 && <tr><td colSpan={4}>No hay alertas{filtro ? " de este tipo" : ""}.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
