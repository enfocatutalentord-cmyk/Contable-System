import { accesoEmpresa, misFirmas, pestanasDePropia, soloCliente } from "@/lib/acceso";
import { sinLeer } from "@/lib/chat";
import { clientesDeFirma } from "@/lib/firma";
import { puede } from "@/lib/permisos";
import { verFecha } from "@/lib/montos";
import { empresasSuspendidas } from "@/lib/suspensiones";
import { terminarSupervision } from "@/app/plataforma/acciones";
import { nombreCorto } from "@/lib/nombre-corto";
import { Marco } from "../../marco";
import { FichaEncabezado } from "./ficha-encabezado";
import { SelectorCliente } from "../../selector-cliente";

export default async function LayoutEmpresa({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { empresa, usuario, perfil, permisos, adminFirma, pestanas, supervision } = await accesoEmpresa(id);
  const [clientes, cliente, firmas] = await Promise.all([
    clientesDeFirma(empresa.firma_id, usuario.id, adminFirma || !!supervision, !empresa.activa), supervision ? true : soloCliente(empresa.firma_id, usuario.id),
    misFirmas(usuario.id),
  ]);
  const propiaId = firmas.find((f) => f.id === empresa.firma_id)?.empresa_propia_id ?? null;
  const pestanasPropia = supervision || cliente ? false : propiaId === id ? pestanas : await pestanasDePropia(propiaId, usuario.id, adminFirma);
  const chatSinLeer = supervision || cliente ? 0 : await sinLeer(empresa.firma_id, usuario.id, clientes.map((c) => c.id));
  const abierta = clientes.find((c) => c.id === id);
  // 3b: el equipo ve en todas las pantallas del cliente que está suspendido (el cliente no).
  const suspendido = cliente || abierta?.propia ? undefined : (await empresasSuspendidas(empresa.firma_id)).get(id);
  return (
    <Marco firma={{ id: empresa.firma_id, nombre: empresa.firma }} clientes={clientes} actual={id} usuario={usuario} perfil={perfil}
      admin={adminFirma} crearClientes={!supervision && !!firmas.find((f) => f.id === empresa.firma_id)?.crear_clientes}
      auditoria={puede(permisos, "auditoria")} pestanas={pestanas} pestanasPropia={pestanasPropia} soloCliente={cliente} chatSinLeer={chatSinLeer} sinNegocio={!!firmas.find((f) => f.id === empresa.firma_id)?.sin_negocio}
      modulos={supervision || cliente ? null : firmas.find((f) => f.id === empresa.firma_id)?.modulos}
      franja={supervision && (
        <div className="franja-supervision" role="status">
          <span>Supervisión de la plataforma · <b>solo lectura</b> · termina a las {supervision.expira.toLocaleTimeString("es-DO", { timeZone: "America/Santo_Domingo", timeStyle: "short" })} · motivo: {supervision.motivo}</span>
          <form action={terminarSupervision.bind(null, empresa.firma_id)}><button>Terminar</button></form>
        </div>
      )}>
      {/* El cliente se elige dentro de la pestaña (rediseño por menú, entrega C). En una empresa de la dueña solo se dice cuál es. */}
      {!cliente && (id === propiaId ? null : abierta?.propia
        ? <p className="cliente-pestana sub no-imprimir">Contabilidad · {nombreCorto(abierta.nombre)}</p>
        : <div className="cliente-pestana no-imprimir"><SelectorCliente firmaId={empresa.firma_id} clientes={clientes} actual={id} /></div>)}
      {/* La ficha única del cliente: encabezado y pestañas sobre sus pantallas (rediseño, entrega 9). */}
      {!cliente && !supervision && abierta && !abierta.propia && (
        <FichaEncabezado id={id} firmaId={empresa.firma_id} propiaId={propiaId} pestanas={pestanas} pestanasPropia={pestanasPropia} suspendido={!!suspendido} />
      )}
      {!empresa.activa && <p className="aviso">Este cliente está inactivo.</p>}
      {suspendido && <p className="aviso">Cliente suspendido por falta de pago desde el {verFecha(suspendido)}: no se le abren trabajos nuevos.</p>}
      {children}
    </Marco>
  );
}
