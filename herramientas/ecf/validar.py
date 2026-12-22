# Valida XML de e-CF contra los XSD oficiales (docs/ecf/xsd). Uso: python herramientas/ecf/validar.py <carpeta con xml>
# Los nombres deben empezar por ecf-<tipo>- o rfce-: así se elige el esquema. Hace falta lxml.
import pathlib, re, sys
from lxml import etree
raiz = pathlib.Path(__file__).resolve().parents[2] / "docs/ecf/xsd"
esquemas = {}
def esquema(clave):
    if clave not in esquemas:
        f = raiz / (f"e-CF-{clave}.xsd" if clave != "RFCE" else "RFCE-32.xsd")
        texto = f.read_text(encoding="utf-8")
        # El XSD oficial del tipo 31 usa un tipo que no define; se toma como entero para poder validar.
        texto = texto.replace('type="IndicadorServicioTodoIncluidoType"', 'type="xs:integer"')
        texto = texto.replace('[12][$0-9]', '[12][0-9]').replace('(?:', '(')  # el XSD del resumen usa expresiones que el validador no acepta
        esquemas[clave] = etree.XMLSchema(etree.fromstring(texto.encode("utf-8"), base_url=str(f)))
    return esquemas[clave]
malos = 0
carpeta = pathlib.Path(sys.argv[1])
for f in sorted(carpeta.glob("*.xml")):
    m = re.match(r"(ecf-(\d+)|rfce)-", f.name)
    clave = m.group(2) if m.group(2) else "RFCE"
    s = esquema(clave)
    doc = etree.parse(str(f))
    if s.validate(doc):
        print("OK ", f.name)
    else:
        malos += 1
        print("MAL", f.name)
        for e in list(s.error_log)[:4]: print("    ", e.line, e.message[:230])
print("con errores:", malos)
