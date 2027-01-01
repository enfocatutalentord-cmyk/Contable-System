import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Pagina, Panel } from "@/app/ui/componentes";
import { accesoFirma } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { hoyISO, verMonto } from "@/lib/montos";
import { cuentasPersonales, sueldoDelMes } from "@/lib/personal";
import { listarMetas } from "@/lib/presupuesto-metas";
import { reglaPresupuesto } from "@/lib/regla-presupuesto";
import { cuentasParaSalida } from "@/lib/salidas";
import { cuentaDeAhorro } from "@/lib/uso-banco";
import { fijarSueldoAccion, transferirAccion } from "../../../personal-acciones";
import { Transferir } from "./formulario";

export const metadata = { title: "Transferir · Empire Tax & Legal" };

export default async function PaginaTransferir({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ tipo?: string }> }) {
  const { fid } = await params;
  const { tipo } = await searchParams;
  const { firma } = await accesoFirma(fid, true, true);
  const empresaId = firma.empresa_propia_id;
  const migas = [{ texto: "Contabilidad" }, { texto: "Bancos" }, { texto: "Transferir" }];
  if (!empresaId) {
    return (
      <Pagina migas={migas} titulo="Transferir">
        <p className="ui-nota aviso">Primero elige la empresa que factura en <Link href={`/firma/${fid}/contabilidad`}>Contabilidad</Link>.</p>
      </Pagina>
    );
  }
  const hoy = hoyISO(), anio = Number(hoy.slice(0, 4)), mes = Number(hoy.slice(5, 7));
  const d = await conEmpresa(empresaId, async (tx) => ({
    empresa: (await cuentasParaSalida(tx)).efectivo, personal: await cuentasPersonales(tx), sueldo: await sueldoDelMes(tx, anio, mes),
    metas: (await listarMetas(tx, hoy)).filter((m) => m.activa), regla: await reglaPresupuesto(tx),
  }));
  const ahorro = cuentaDeAhorro(d.empresa);
  const cuentas = [
    ...d.empresa.map((c) => ({ valor: `e:${c.id}`, nombre: c.nombre, lado: "empresa" as const, ahorro: c.id === ahorro })),
    ...d.personal.map((c) => ({ valor: `p:${c.id}`, nombre: c.nombre, lado: "personal" as const })),
  ];
  const falta = d.sueldo.fijo > d.sueldo.pagado ? d.sueldo.fijo - d.sueldo.pagado : 0n;
  return (
    <Pagina migas={migas} titulo="Transferir entre cuentas" acciones={<Link className="ui-boton" href={`/e/${empresaId}/bancos`}>← Volver a Mis cuentas</Link>}>
      <div className="ui-pila">
        <Panel titulo="Nueva transferencia">
          <Transferir accion={transferirAccion.bind(null, fid)} cuentas={cuentas} metas={d.metas.map((m) => ({ id: m.id, nombre: m.nombre }))} hoy={hoy}
            subir={d.regla !== null} faltaSueldo={falta > 0n ? verMonto(falta) : ""} inicial={tipo === "sueldo" || tipo === "ahorro" ? tipo : "cuentas"} />
        </Panel>
        <Panel titulo="Mi sueldo de este mes">
          <div className="ui-tabla"><table><tbody>
            <tr><td>Sueldo fijo del mes</td><td className="num">{verMonto(d.sueldo.fijo)}</td></tr>
            <tr><td>Pagado este mes</td><td className="num">{verMonto(d.sueldo.pagado)}</td></tr>
            <tr style={{ fontWeight: 700 }}><td>Falta por pagar</td><td className="num">{verMonto(falta)}</td></tr>
          </tbody></table></div>
          <Formulario accion={fijarSueldoAccion.bind(null, fid, anio, mes)} boton="Guardar el sueldo fijo" className="fila">
            <label style={{ width: 200 }}>Sueldo fijo al mes (RD$)<input name="monto" inputMode="decimal" required defaultValue={d.sueldo.fijo > 0n ? verMonto(d.sueldo.fijo) : ""} /></label>
          </Formulario>
        </Panel>
        <Panel titulo="Cómo se registra">
          <ul>
            <li><strong>Entre mis cuentas:</strong> no es gasto ni ingreso; baja una cuenta y sube la otra.</li>
            <li><strong>Pago de mi sueldo:</strong> en la empresa es el gasto «Sueldo de la dueña», con su asiento; en lo personal es un ingreso.</li>
            <li><strong>Enviar a ahorro:</strong> va a la cuenta de ahorro y suma a la meta que elijas.</li>
            <li>Lo personal no entra al 606, ni a los estados financieros, ni al IR-2.</li>
          </ul>
        </Panel>
      </div>
    </Pagina>
  );
}
