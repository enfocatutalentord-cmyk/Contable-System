import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, Pagina, Vacio } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoEmpresa } from "@/lib/acceso";
import { listarCuentasBancarias } from "@/lib/bancos";
import { listarCuentas } from "@/lib/cuentas";
import { conEmpresa } from "@/lib/db";
import { saldosDeBancos } from "@/lib/presupuesto-metas";
import { hoyISO, verFecha, verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { USOS_BANCO } from "@/lib/uso-banco";
import { guardarCuentaBancaria } from "../bancos-acciones";
import { CamposUso } from "./campos-uso";

export const metadata = { title: "Bancos · Empire Tax & Legal" };

// Cuentas bancarias del cliente. Cada una se liga a su cuenta del catálogo y recibe los estados de cuenta del banco.
export default async function Bancos({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ cuenta?: string }> }) {
  const { id } = await params;
  const { cuenta: elegida } = await searchParams;
  const { permisos } = await accesoEmpresa(id);
  const { bancos, cuentas, saldos } = await conEmpresa(id, async (tx) => {
    const bancos = await listarCuentasBancarias(tx);
    const usadas = new Set(bancos.map((b) => b.cuenta_id));
    // Cuentas de activo de detalle del grupo de efectivo (11…) que aún no son de un banco.
    const cuentas = (await listarCuentas(tx)).filter((c) => c.de_detalle && c.activa && c.tipo === "activo" && c.codigo.startsWith("11") && !usadas.has(c.id));
    // Las mismas cuentas de banco y caja que muestra el presupuesto, con su saldo en libros a hoy.
    return { bancos, cuentas, saldos: await saldosDeBancos(tx, hoyISO(), hoyISO()) };
  });
  const configura = puede(permisos, "catalogo");

  const pendientes = bancos.reduce((n, b) => n + b.pendientes, 0);
  const conectadas = new Set(bancos.map((b) => b.cuenta_id));
  const sinConectar = saldos.filter((s) => !conectadas.has(s.id) && !/^caja/i.test(s.nombre));
  const disponible = saldos.reduce((a, s) => a + s.saldo, 0n);

  return (
    <Pagina
      migas={[{ texto: "Contabilidad" }, { texto: "Bancos" }]}
      titulo="Bancos"
      descripcion="Sube el estado de cuenta que da el banco (Excel, CSV u OFX) y concilia cada movimiento con lo registrado. Los movimientos repetidos no entran dos veces aunque el archivo se monte sobre otro."
      acciones={configura ? <>
        <Link className="ui-boton" href={`/e/${id}/bancos/reglas`}>Reglas del banco</Link>
        <a className="ui-boton primario" href="#nueva"><Icono nombre="mas" />Agregar cuenta</a>
      </> : undefined}
    >
      <Cifras>
        <Cifra etiqueta="Disponible en libros" valor={verMonto(disponible)} nota="bancos y caja" tono={disponible < 0n ? "peligro" : "neutro"} />
        <Cifra etiqueta="Cuentas bancarias" valor={bancos.filter((b) => b.activa).length + sinConectar.length} nota={sinConectar.length ? `${sinConectar.length} sin conectar` : undefined} />
        <Cifra etiqueta="Movimientos por conciliar" valor={pendientes} tono={pendientes ? "aviso" : "ok"} />
      </Cifras>

      {bancos.length === 0 ? (sinConectar.length === 0 && (
        <div className="ui-panel">
          <Vacio icono="carpeta" titulo="Todavía no hay cuentas bancarias" texto={configura ? "Agrega la primera abajo para subir su estado de cuenta." : undefined} />
        </div>
      )) : (
        <div className="ui-tabla">
          <table>
            <thead><tr><th>Cuenta</th><th>Para qué es</th><th>Cuenta contable</th><th>Último movimiento</th><th className="num">Saldo según banco</th><th className="num">Saldo en libros</th><th className="num">Por conciliar</th></tr></thead>
            <tbody>
              {bancos.map((b) => (
                <tr key={b.id} className={b.activa ? undefined : "anulado"}>
                  <td>
                    <Link href={`/e/${id}/bancos/${b.id}`}><strong>{b.nombre}</strong></Link>
                    <div className="sub" style={{ margin: 0 }}>{b.banco}{b.numero && ` · ****${b.numero}`} · {b.moneda}{!b.activa && " · inactiva"}</div>
                  </td>
                  <td>{b.uso ? USOS_BANCO[b.uso] : <span className="sub">Sin definir</span>}{b.uso_nota && <div className="sub" style={{ margin: 0 }}>{b.uso_nota}</div>}</td>
                  <td>{b.codigo} · {b.cuenta}</td>
                  <td>{b.ultimo ? verFecha(b.ultimo) : <span className="sub">Sin importar</span>}</td>
                  <td className="num">{b.moneda === "USD" && "US$ "}{verMonto(b.saldo_banco)}</td>
                  <td className="num">{b.moneda === "USD" ? <span title="En pesos, como se contabiliza">RD$ {verMonto(b.saldo_libros)}</span> : verMonto(b.saldo_libros)}</td>
                  <td className="num">{b.pendientes > 0 ? <Chip tono="aviso">{b.pendientes}</Chip> : "0"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {sinConectar.length > 0 && (
        <section className="ui-panel" style={{ marginTop: 14 }}>
          <header><h2>En el catálogo, sin conectar</h2></header>
          <div className="cuerpo">
            <p className="sub" style={{ marginTop: 0 }}>Ya tienen su saldo en la contabilidad. Al conectarlas se puede subir su estado de cuenta y conciliar.</p>
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Cuenta contable</th><th className="num">Saldo en libros</th><th></th></tr></thead>
                <tbody>
                  {sinConectar.map((s) => (
                    <tr key={s.id}>
                      <td>{s.codigo} · {s.nombre}</td>
                      <td className="num">{verMonto(s.saldo)}</td>
                      <td>{configura && <Link href={`/e/${id}/bancos?cuenta=${s.id}#nueva`}>Conectar</Link>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}

      {configura && (
        <section className="ui-panel" id="nueva" style={{ marginTop: 14 }}>
          <header><h2>Agregar cuenta bancaria</h2></header>
          <div className="cuerpo">
          {cuentas.length === 0 ? (
            <p className="ui-nota aviso">No quedan cuentas de efectivo libres en el catálogo. Agrega una en <Link href={`/e/${id}/catalogo`}>Catálogo de cuentas</Link> (por ejemplo, 110105 Banco BHD).</p>
          ) : (
            <Formulario key={elegida ?? "nueva"} accion={guardarCuentaBancaria.bind(null, id, null)} boton="Agregar cuenta" className="fila">
              <label style={{ flex: "1 1 180px" }}>Banco<input name="banco" required maxLength={80} placeholder="Banco Popular" list="bancos-rd" /></label>
              <datalist id="bancos-rd">
                {["Banco Popular", "Banreservas", "Banco BHD", "Scotiabank", "Banco Santa Cruz", "Banco Promerica", "Banesco", "Banco Caribe", "Banco BDI", "Asociación Popular (APAP)", "Asociación Cibao", "Banco López de Haro", "Citibank", "Banco Vimenca", "Banco Ademi"].map((b) => <option key={b} value={b} />)}
              </datalist>
              <label style={{ flex: "1 1 180px" }}>Nombre<input name="nombre" required maxLength={80} placeholder="Popular corriente" /></label>
              <label style={{ flex: "0 1 120px" }}>Últimos 4 dígitos<input name="numero" inputMode="numeric" pattern="\d{4}" maxLength={4} /></label>
              <label style={{ flex: "0 1 110px" }}>Moneda
                <select name="moneda" defaultValue="DOP"><option value="DOP">Pesos</option><option value="USD">Dólares</option></select>
              </label>
              <label style={{ flex: "2 1 260px" }}>Cuenta del catálogo
                <select name="cuenta_id" required defaultValue={cuentas.some((c) => c.id === elegida) ? elegida : ""}>
                  <option value="" disabled>Elige…</option>
                  {cuentas.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>)}
                </select>
              </label>
              <label style={{ flex: "0 1 170px" }}>Conciliar desde<input type="date" name="fecha_inicial" required defaultValue={`${hoyISO().slice(0, 8)}01`} /></label>
              <label style={{ flex: "0 1 170px" }}>Saldo del banco ese día<input name="saldo_inicial" inputMode="decimal" defaultValue="0.00" required /></label>
              <CamposUso />
            </Formulario>
          )}
          <p className="sub" style={{ marginBottom: 0 }}>
            El saldo es el que muestra el estado de cuenta al empezar ese día (el saldo anterior). Lo anterior a esa fecha no se importa.
          </p>
          </div>
        </section>
      )}
    </Pagina>
  );
}
