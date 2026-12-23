import Link from "next/link";
import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Pagina } from "@/app/ui/componentes";
import { accesoEmpresa } from "@/lib/acceso";
import { listarCuentasBancarias } from "@/lib/bancos";
import { listarCuentas } from "@/lib/cuentas";
import { conEmpresa } from "@/lib/db";
import { hoyISO } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { guardarCuentaBancaria } from "../../bancos-acciones";
import { CamposUso } from "../campos-uso";

export const metadata = { title: "Configurar bancos · Empire Tax & Legal" };

// Agregar cuentas y las reglas del banco (rediseño de la firma, entrega 12: salen de la pantalla de todos los días).
export default async function ConfigurarBancos({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ cuenta?: string }> }) {
  const { id } = await params;
  const { cuenta: elegida } = await searchParams;
  const { permisos } = await accesoEmpresa(id);
  if (!puede(permisos, "catalogo")) notFound();
  const configura = true;
  const cuentas = await conEmpresa(id, async (tx) => {
    const usadas = new Set((await listarCuentasBancarias(tx)).map((b) => b.cuenta_id));
    // Cuentas de activo de detalle del grupo de efectivo (11…) que aún no son de un banco.
    return (await listarCuentas(tx)).filter((c) => c.de_detalle && c.activa && c.tipo === "activo" && c.codigo.startsWith("11") && !usadas.has(c.id));
  });
  return (
    <Pagina migas={[{ texto: "Contabilidad" }, { texto: "Bancos", href: `/e/${id}/bancos` }, { texto: "Configurar" }]} titulo="Configurar bancos"
      acciones={<Link className="ui-boton" href={`/e/${id}/bancos/reglas`}>Reglas del banco</Link>}>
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
