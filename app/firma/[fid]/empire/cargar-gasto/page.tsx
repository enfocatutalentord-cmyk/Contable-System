import type { Metadata } from "next";
import Link from "next/link";
import { Pagina } from "@/app/ui/componentes";
import { accesoFirma } from "@/lib/acceso";
import { cuentasDePago, disponibles, tiposDeGasto } from "@/lib/cargar-gasto";
import { TIPOS_GASTO } from "@/lib/compras";
import { conEmpresa } from "@/lib/db";
import { iaDisponible } from "@/lib/lectura-ia";
import { hoyISO } from "@/lib/montos";
import { puedeSubirPresupuesto } from "@/lib/regla-presupuesto";
import { CATEGORIAS_PERSONALES } from "@/lib/salidas";
import { guardarGastoAccion, leerGastoAccion } from "../../../cargar-gasto-acciones";
import { Cargar } from "./cargar";

export const metadata: Metadata = { title: "Cargar gasto" };

export default async function CargarGasto({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const { firma } = await accesoFirma(fid, true, true); // administradora que ve el negocio: es quien autoriza
  const empresaId = firma.empresa_propia_id;
  if (!empresaId) {
    return (
      <Pagina titulo="Cargar gasto" migas={[{ texto: "Contabilidad" }, { texto: "Cargar gasto" }]}>
        <p className="ui-nota aviso">Primero abre <Link href={`/firma/${fid}/contabilidad`}>Contabilidad</Link> para preparar la empresa.</p>
      </Pagina>
    );
  }
  const hoy = hoyISO();
  const anio = Number(hoy.slice(0, 4));
  const d = await conEmpresa(empresaId, async (tx) => {
    const tipos = await tiposDeGasto(tx);
    return {
      tipos, cuentas: await cuentasDePago(tx, hoy), disponible: await disponibles(tx, [anio - 1, anio], tipos),
      subir: await puedeSubirPresupuesto(tx, true),
    };
  });
  const cents = (v: bigint) => v.toString();
  return (
    <Pagina titulo="Cargar gasto" migas={[{ texto: "Contabilidad" }, { texto: "Cargar gasto" }]}
      descripcion="Toma la foto o súbela, revisa lo que se leyó y guarda. El gasto queda con su foto, baja el saldo de la cuenta y se descuenta del presupuesto.">
      <Cargar
        leer={leerGastoAccion.bind(null, fid)} guardar={guardarGastoAccion.bind(null, fid)} hayIa={iaDisponible()} hoy={hoy} subir={d.subir}
        tipos={d.tipos.map((t) => t.nombre)} tipos606={Object.entries(TIPOS_GASTO)} personales={CATEGORIAS_PERSONALES}
        cuentas={d.cuentas.map((c) => ({ ...c, saldo: cents(c.saldo) }))}
        disponible={Object.fromEntries(Object.entries(d.disponible).map(([k, v]) => [k, [cents(v.presupuestado), cents(v.gastado)]]))}
      />
    </Pagina>
  );
}
