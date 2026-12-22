# Lee los XSD oficiales de la DGII (docs/ecf/xsd) y escribe lib/ecf-esquemas.json: el árbol de cada tipo de e-CF (nombre, veces que
# puede repetirse y orden). Con eso el sistema arma el XML de cualquier tipo desde un set de datos sin programar cada uno.
# Uso: python herramientas/ecf/esquemas.py
import json, pathlib, xml.etree.ElementTree as ET
NS = "{http://www.w3.org/2001/XMLSchema}"
raiz = pathlib.Path(__file__).resolve().parents[2]

def arbol(e):
    h = []
    for c in e:
        tag = c.tag.replace(NS, "")
        if tag == "element":
            nodo = {"n": c.get("name"), "min": int(c.get("minOccurs", "1")), "max": 9999 if c.get("maxOccurs") == "unbounded" else int(c.get("maxOccurs", "1"))}
            hijos = arbol(c)
            if hijos: nodo["h"] = hijos
            h.append(nodo)
        elif tag in ("complexType", "sequence", "all"):
            h += arbol(c)
        elif tag == "choice":
            raise SystemExit("El esquema trae un choice: hay que manejarlo")
    return h

salida = {}
for f in sorted((raiz / "docs/ecf/xsd").glob("*.xsd")):
    top = [c for c in ET.parse(f).getroot() if c.tag == NS + "element"][0]
    nodo = {"n": top.get("name"), "min": 1, "max": 1, "h": arbol(top)}
    salida[f.stem.split("-")[-1] if f.stem.startswith("e-CF") else "RFCE"] = nodo
(raiz / "lib/ecf-esquemas.json").write_text(json.dumps(salida, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
print({k: v["n"] for k, v in salida.items()})
