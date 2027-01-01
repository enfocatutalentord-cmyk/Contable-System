import { esUuid } from "@/lib/acceso";
import type { FiltroTaller } from "@/lib/talleres-reportes";

const fecha = (v: string | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
export const leerFiltroTaller = (sp: Record<string, string | undefined>): FiltroTaller => ({
  tallerId: sp.taller && esUuid(sp.taller) ? sp.taller : null, edicionId: sp.edicion && esUuid(sp.edicion) ? sp.edicion : null,
  desde: fecha(sp.desde), hasta: fecha(sp.hasta),
});
