import Link from "next/link";
import { redirect } from "next/navigation";
import { Chip, Cifra, Cifras, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoFirma } from "@/lib/acceso";
import { grupoDeAlerta, TIPOS_ALERTA } from "@/lib/alertas";
import { veAlertas } from "@/lib/alertas-resumen";
import { avisosDeCobro, avisosDeDeudas, avisosDeFacturacion, avisosDeMiAgenda } from "@/lib/cobranza-acceso";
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
  // Las alertas son solo de la dueña (lista de pendientes del 10-dic-2026). El equipo trabaja con su agenda y la bandeja de envíos.
  const { firma, usuario } = await accesoFirma(fid, false);
  if (!veAlertas(firma)) redirect(`/firma/${fid}?sin_permiso=1`);
  const clientes = (await clientesDeFirma(fid, usuario.id, firma.administrador)).filter((c) => !c.propia);
  const [deClientes, normas, cobros, facturacion, deudas, mia] = await Promise.all([alertasDeFirma(clientes, hoyISO()), avisosNormasDeFirma(fid, hoyISO(), usuario.id, firma.administrador),
    avisosDeCobro(fid, usuario.id, firma.administrador, hoyISO()), avisosDeFacturacion(fid, usuario.id, firma.administrador, hoyISO()), avisosDeDeudas(fid, usuario.id, hoyISO()), avisosDeMiAgenda(fid, usuario.id, hoyISO())]);
  // Los seguimientos de cobro y la facturación mensual son de la empresa que factura: los primeros se muestran con el nombre del cliente al
  // que hay que llamar.
  const todas = [...deClientes, ...[...cobros, ...facturacion, ...deudas, ...mia].map((a) => ({ ...a, mensaje: undefined, cliente: { id: a.clienteId, nombre: a.cliente } }))]
    .sort((x, y) => Number(y.nivel === "urgente") - Number(x.nivel === "urgente"));
  // «Pendientes» e «Impuestos del mes» son las dos campanas de la barra de arriba; cada una abre su parte.
  const grupoElegido = grupo === "impuestos" || grupo === "pendientes" ? grupo : "";
  const deGrupo = grupoElegido ? todas.filter((a) => grupoDeAlerta(a.tipo) === grupoElegido) : todas;
  const filtro = tipo && tipo in TIPOS_ALERTA ? tipo : "";
  const visibles = filtro ? deGrupo.filter((a) => a.tipo === filtro) : deGrupo;
  const urgentes = todas.filter((a) => a.nivel === "urgente").length;
  const cuenta = (t: string) => deGrupo.filter((a) => a.tipo === t).length;
  const g = grupoElegido ? `grupo=${grupoElegido}&` : "";

  const titulo = grupoElegido === "impuestos" ? "Alertas · Impuestos del mes" : grupoElegido === "pendientes" ? "Alertas · Pendientes" : "Alertas";
  const deUnGrupo = (x: "impuestos" | "pendientes") => todas.filter((a) => grupoDeAlerta(a.tipo) === x).length;
  const tipos = Object.entries(TIPOS_ALERTA).filter(([k]) => cuenta(k));

  return (
    <Pagina
      migas={[{ texto: "Firma", href: `/firma/${fid}` }, { texto: titulo }]}
      titulo={titulo}
      descripcion="Lo que vence o falta en cada cliente: comprobantes, declaraciones, notificaciones de pago, documentos, formalización, registro mercantil y ONAPI, contratos e igualas y fechas de fidelidad. Desaparecen solas cuando se resuelve lo que avisan."
    >
      <Cifras>
        <Cifra etiqueta="Todas" valor={todas.length} href={`/firma/${fid}/alertas`} activa={!grupoElegido && !filtro} />
        <Cifra etiqueta="Pendientes" valor={deUnGrupo("pendientes")} href={`/firma/${fid}/alertas?grupo=pendientes`} activa={grupoElegido === "pendientes" && !filtro} />
        <Cifra etiqueta="Impuestos del mes" valor={deUnGrupo("impuestos")} href={`/firma/${fid}/alertas?grupo=impuestos`} activa={grupoElegido === "impuestos" && !filtro} />
        <Cifra etiqueta="Urgentes" valor={urgentes} tono={urgentes ? "peligro" : "neutro"} />
      </Cifras>
      {tipos.length > 0 && (
        <nav className="ui-pastillas" style={{ marginBottom: 14 }} aria-label="Tipo">
          {tipos.map(([k, v]) => (
            <Link key={k} className="ui-pastilla" aria-current={filtro === k ? "true" : undefined} href={`/firma/${fid}/alertas?${g}tipo=${k}`}>{v} ({cuenta(k)})</Link>
          ))}
        </nav>
      )}
      <div className="ui-pila">
        {normas.length > 0 && (
          <Panel titulo="Normas y tasas" acciones={<Link className="ui-boton chico" href={`/firma/${fid}/normas`}>Abrir</Link>}>
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {normas.map((a, i) => <li key={i} style={a.nivel === "urgente" ? { color: "var(--peligro)" } : undefined}><Link href={a.enlace}>{a.texto}</Link></li>)}
            </ul>
          </Panel>
        )}
        {visibles.length === 0 ? (
          <div className="ui-panel"><Vacio icono="check" titulo={filtro ? "No hay alertas de este tipo" : "No hay alertas"} texto="Aquí aparece lo que vence o falta en cada cliente." /></div>
        ) : (
          <div className="ui-tabla">
            <table>
              <thead><tr><th>Cliente</th><th>Qué</th><th>Alerta</th><th>Mensaje</th></tr></thead>
              <tbody>
                {visibles.map((a, i) => (
                  <tr key={i}>
                    <td><strong>{a.cliente.nombre}</strong></td>
                    <td>{TIPOS_ALERTA[a.tipo]}</td>
                    <td>{a.nivel === "urgente" && <><Chip tono="peligro">Urgente</Chip>{" "}</>}<Link href={a.enlace}>{a.texto}</Link></td>
                    <td>{a.mensaje && <EnviarWhatsApp empresaId={a.cliente.id} clave={a.mensaje.clave} docRef={a.mensaje.ref ?? null} extra={a.mensaje.extra} etiqueta="WhatsApp" />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Pagina>
  );
}
