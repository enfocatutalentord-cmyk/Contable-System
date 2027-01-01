import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { SubirPresupuesto } from "@/app/subir-presupuesto";
import { Chip, Cifra, Cifras, Pagina, Vacio } from "@/app/ui/componentes";
import { accesoEmpresa } from "@/lib/acceso";
import { listarCuentasBancarias } from "@/lib/bancos";
import { listarCuentas } from "@/lib/cuentas";
import { conEmpresa } from "@/lib/db";
import { hoyISO, verFecha, verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { saldosDeBancos } from "@/lib/presupuesto-metas";
import { puedeSubirPresupuesto } from "@/lib/regla-presupuesto";
import { USOS_BANCO } from "@/lib/uso-banco";
import { ajustarSaldoAccion } from "../bancos-acciones";
import { cuentasPersonales, movimientosPersonales } from "@/lib/personal";
import { Personales } from "./personales";

export const metadata = { title: "Bancos · Empire Tax & Legal" };

// Bancos simplificado (rediseño de la firma, entrega 12): el total disponible y una tarjeta por cuenta con su saldo en el sistema. Agregar
// cuentas y las reglas están en «Configurar»; subir el estado de cuenta y conciliar es opcional.
export default async function Bancos({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { permisos, autorizaDescuentos, empire, propia } = await accesoEmpresa(id);
  // Lo personal solo en la empresa que factura y solo para quien administra y ve el negocio.
  const vePersonal = empire && autorizaDescuentos;
  const { bancos, saldos, contra, subir, personales, movPersonales } = await conEmpresa(id, async (tx) => ({
    personales: vePersonal ? await cuentasPersonales(tx) : [],
    movPersonales: vePersonal ? await movimientosPersonales(tx) : [],
    bancos: await listarCuentasBancarias(tx),
    // Las mismas cuentas de banco y caja que muestra el presupuesto, con su saldo en libros a hoy.
    saldos: await saldosDeBancos(tx, hoyISO(), hoyISO()),
    contra: (await listarCuentas(tx)).filter((c) => c.de_detalle && c.activa && (c.tipo === "gasto" || c.tipo === "ingreso")),
    subir: await puedeSubirPresupuesto(tx, autorizaDescuentos),
  }));
  const configura = puede(permisos, "catalogo");
  const ajusta = puede(permisos, "contabilizar");
  const disponible = saldos.reduce((a, s) => a + s.saldo, 0n);
  const pendientes = bancos.reduce((n, b) => n + b.pendientes, 0);
  const tarjetas = saldos.map((s) => ({ ...s, banco: bancos.find((b) => b.cuenta_id === s.id) ?? null }));
  const firmaId = empire && propia ? (await conEmpresa(id, (tx) => tx<{ firma_id: string }[]>`SELECT firma_id FROM empresas WHERE id = ${id}`))[0]?.firma_id : null;

  return (
    <Pagina
      migas={[{ texto: "Contabilidad" }, { texto: "Bancos" }]}
      titulo="Bancos"
      descripcion="El saldo de cada cuenta según el sistema. Si no coincide con lo que dice el banco, «Ajustar saldo» hace el asiento por la diferencia. Subir el estado de cuenta y conciliar es opcional."
      acciones={<>
        {configura && <Link className="ui-boton" href={`/e/${id}/bancos/configurar`}>Configurar</Link>}
        {firmaId && <Link className="ui-boton primario" href={`/firma/${firmaId}/empire/transferir`}>Traspaso entre cuentas</Link>}
      </>}
    >
      <Cifras>
        <Cifra etiqueta="Total disponible" valor={verMonto(disponible)} nota={vePersonal ? "de la empresa: bancos y caja" : "bancos y caja"} tono={disponible < 0n ? "peligro" : "neutro"} />
        {vePersonal && personales.length > 0 && <Cifra etiqueta="Personal" valor={verMonto(personales.reduce((a, c) => a + c.saldo, 0n))} nota="tus cuentas" />}
        {pendientes > 0 && <Cifra etiqueta="Movimientos por conciliar" valor={pendientes} tono="aviso" />}
      </Cifras>
      {tarjetas.length === 0 ? (
        <div className="ui-panel"><Vacio icono="carpeta" titulo="Todavía no hay cuentas bancarias" texto={configura ? "Agrégalas en «Configurar»." : undefined} /></div>
      ) : (
        <div className="tarjetas-banco">
          {tarjetas.map((t) => {
            const b = t.banco;
            return (
              <section key={t.id} className="ui-panel">
                <div className="cuerpo">
                  {vePersonal && <div style={{ float: "right" }}><Chip tono="info">Empresa</Chip></div>}
                  <p className="sub" style={{ margin: 0 }}>{b ? `${b.banco}${b.numero ? ` · ****${b.numero}` : ""}${b.activa ? "" : " · inactiva"}` : `${t.codigo} · en el catálogo`}</p>
                  <h2 style={{ margin: "2px 0 6px", fontSize: "1.05rem" }}>{b ? <Link href={`/e/${id}/bancos/${b.id}`}>{b.nombre}</Link> : t.nombre}</h2>
                  <p style={{ margin: 0, fontSize: "1.45rem", fontWeight: 700, color: t.saldo < 0n ? "var(--peligro, #b3372f)" : undefined }}>
                    {b?.moneda === "USD" ? "RD$ " : ""}{verMonto(t.saldo)}
                  </p>
                  <p className="sub" style={{ margin: "4px 0 8px" }}>
                    {b?.uso && <>{USOS_BANCO[b.uso]} · </>}
                    {b ? (b.ultimo ? `estado de cuenta al ${verFecha(b.ultimo)}` : "sin estado de cuenta") : "sin conectar"}
                    {b && b.pendientes > 0 && <> <Chip tono="aviso">{b.pendientes} por conciliar</Chip></>}
                  </p>
                  <div className="fila" style={{ gap: 10, alignItems: "center" }}>
                    {firmaId && vePersonal && <Link href={`/firma/${firmaId}/empire/presupuesto?ver=movimientos&banco=${t.id}`}>Movimientos</Link>}
                    {b && <Link href={firmaId && vePersonal ? `/firma/${firmaId}/empire/conciliar/${b.id}` : `/e/${id}/bancos/${b.id}`}>Conciliar</Link>}
                    {!b && configura && !/^caja/i.test(t.nombre) && <Link href={`/e/${id}/bancos/configurar?cuenta=${t.id}`}>Conectar</Link>}
                  </div>
                  {ajusta && b?.moneda !== "USD" && (
                    <details style={{ marginTop: 8 }}>
                      <summary>Ajustar saldo</summary>
                      <Formulario accion={ajustarSaldoAccion.bind(null, id, t.id)} boton="Ajustar" className="fila">
                        <label style={{ width: 160 }}>El banco dice (RD$)<input name="saldo" inputMode="decimal" required /></label>
                        <label>Al día<input type="date" name="fecha" required defaultValue={hoyISO()} /></label>
                        <label style={{ flex: "1 1 220px" }}>La diferencia va a
                          <select name="contra" required defaultValue=""><option value="" disabled>Elige…</option>{contra.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>)}</select>
                        </label>
                        {subir && <SubirPresupuesto />}
                      </Formulario>
                    </details>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}
      {vePersonal && firmaId && <Personales fid={firmaId} cuentas={personales} movimientos={movPersonales} />}
    </Pagina>
  );
}
