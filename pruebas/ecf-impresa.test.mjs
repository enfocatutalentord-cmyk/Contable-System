import { createRequire } from "node:module";
globalThis.require = createRequire(import.meta.url);
import test from "node:test";
import assert from "node:assert/strict";
import jsQR from "jsqr";
import { PNG } from "pngjs";
import QRCode from "qrcode";
import { leerImpreso, urlDelQr, pdfImpreso } from "../lib/ecf-impresa.ts";

const xml = (tipo, total, comp = true) => `<?xml version="1.0" encoding="utf-8"?><ECF><Encabezado><IdDoc><TipoeCF>${tipo}</TipoeCF><eNCF>E${tipo}0000000101</eNCF></IdDoc>
<Emisor><RNCEmisor>133097346</RNCEmisor><RazonSocialEmisor>EMPIRE TAX N LEGAL</RazonSocialEmisor><DireccionEmisor>Calle 1</DireccionEmisor><FechaEmision>22-12-2026</FechaEmision></Emisor>
${comp ? "<Comprador><RNCComprador>131880681</RNCComprador><RazonSocialComprador>CLIENTE SRL</RazonSocialComprador></Comprador>" : ""}
<Totales><MontoGravadoTotal>1000.00</MontoGravadoTotal><TotalITBIS>180.00</TotalITBIS><MontoTotal>${total}</MontoTotal></Totales></Encabezado>
<DetallesItems><Item><NumeroLinea>1</NumeroLinea><NombreItem>Servicio</NombreItem><CantidadItem>1.00</CantidadItem><PrecioUnitarioItem>1000.00</PrecioUnitarioItem><MontoItem>1000.00</MontoItem></Item></DetallesItems>
<FechaHoraFirma>22-12-2026 10:00:00</FechaHoraFirma><Signature><SignatureValue>ABCdef123456789==</SignatureValue></Signature></ECF>`;

test("el QR leído coincide con el enlace del XML (>= 250 mil y consumo)", async () => {
  for (const [tipo, total] of [["31", "1180.00"], ["32", "300000.00"], ["32", "1180.00"]]) {
    const d = leerImpreso(xml(tipo, total, tipo !== "32" || total !== "1180.00"));
    const url = urlDelQr(d, "certecf");
    assert.equal(d.codigo, "ABCdef");
    if (tipo === "32" && total === "1180.00") assert.match(url, /^https:\/\/fc\.dgii\.gov\.do\/certecf\/ConsultaTimbreFC\?RncEmisor=133097346&ENCF=E320000000101&MontoTotal=1180\.00&CodigoSeguridad=ABCdef$/);
    else assert.match(url, /^https:\/\/ecf\.dgii\.gov\.do\/certecf\/ConsultaTimbre\?RncEmisor=133097346&RncComprador=131880681&ENCF=E\d+&FechaEmision=22-12-2026&MontoTotal=[\d.]+&FechaFirma=22-12-2026%2010:00:00&CodigoSeguridad=ABCdef$/);
    const png = PNG.sync.read(Buffer.from((await QRCode.toDataURL(url, { errorCorrectionLevel: "M", margin: 2, width: 360 })).split(",")[1], "base64"));
    assert.equal(jsQR(new Uint8ClampedArray(png.data), png.width, png.height)?.data, url);
    const pdf = await pdfImpreso(d, "certecf", null);
    assert.equal(pdf.subarray(0, 4).toString(), "%PDF");
  }
});

test("32 y 34 no llevan fecha de vencimiento en la impresión", async () => {
  const { SIN_VENCIMIENTO } = await import("../lib/ecf-impresa.ts");
  assert.deepEqual([...SIN_VENCIMIENTO].sort(), ["32", "34"]);
});
