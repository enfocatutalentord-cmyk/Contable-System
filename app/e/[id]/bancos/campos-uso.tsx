import { USOS_BANCO } from "@/lib/uso-banco";

// Para qué es la cuenta (reconstrucción, 4c): con eso se sugiere de dónde pagar, a dónde ahorrar y a dónde pasar el 10 %.
export function CamposUso({ uso, nota }: { uso?: string | null; nota?: string | null }) {
  return (
    <>
      <label style={{ flex: "1 1 220px" }}>Para qué es
        <select key={uso ?? "sin"} name="uso" defaultValue={uso ?? ""}>
          <option value="">Todavía no se ha dicho</option>
          {Object.entries(USOS_BANCO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </label>
      <label style={{ flex: "2 1 240px" }}>Detalle (opcional)<input name="uso_nota" maxLength={200} defaultValue={nota ?? ""} placeholder="Por ejemplo: aquí cobran las igualas" /></label>
    </>
  );
}
