// Graba el video para vender el sistema, escena por escena, al ritmo de la voz (guion: docs/video-venta-guion.md).
// Usa solo la base local de ejemplo (datos inventados). Deja salida/demo.webm y salida/tiempos.json.
// Uso: PLAYWRIGHT=... BASE=http://localhost:3101 CANAL=msedge node grabar.cjs <datos.json con ids y sesión de ejemplo>
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { abrir } = require("../guion.cjs");
const d = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const dir = path.join(__dirname, "salida");
const escenas = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(__dirname, "escenas.json"), "utf8")));
const logo = "data:image/png;base64," + fs.readFileSync(path.join(__dirname, "../../../public/marca/logo-inverso.png")).toString("base64");
const dur = (id) => Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path.join(dir, "voz", `${id}.mp3`)]).toString());
const F = `/firma/${d.firma}`, E = `/e/${d.empire}`, P = `/e/${d.palma}`;

(async () => {
  const t = await abrir("venta", path.join(dir, "tmp"));
  const { page } = t;
  const tiempos = [];
  const marco = async (selector, texto) => {
    const loc = texto ? page.locator(selector, { hasText: texto }).first() : page.locator(selector).first();
    await t.soltar();
    try { await loc.waitFor({ timeout: 4000 }); await t.señalar(loc); } catch { console.log("sin resaltar:", selector, texto || ""); }
  };
  // La página se abre antes de empezar a contar la escena, para que la voz no suene sobre una pantalla en blanco.
  const escena = async (id, ruta, acciones = async () => {}) => {
    if (ruta) await t.ir(ruta);
    const desde = Date.now();
    tiempos.push([id, (desde - t.inicio) / 1000]);
    await t.sub(escenas[id], 0);
    await acciones();
    const falta = dur(id) * 1000 + 900 - (Date.now() - desde);
    if (falta > 0) await t.espera(falta);
    await t.soltar(); await t.sub("", 0);
  };

  await escena("01", "/entrar", async () => { await t.espera(1500); await marco("form"); });
  await page.context().addCookies([{ name: "sesion", value: d.jefa, url: process.env.BASE }]);
  await escena("02", F, async () => { await t.espera(1500); await marco("main details"); });
  await escena("03", `${F}/mi-agenda`, async () => { await t.espera(2000); await marco("text=Enviar el 606 de octubre"); });
  await escena("04", `${F}/clientes/nuevo`, async () => { await t.espera(2200); await t.ir(`${P}/empresa`); });
  await escena("05", `${F}/tramites/${d.tr[0].empresa_id}/${d.tr[0].id}`, async () => {
    await t.espera(1500); await marco(".ui-panel", "Reunir documentos"); await t.espera(2200); await marco(".ui-panel", "Precio pactado");
  });
  await escena("06", `${F}/solicitudes`, async () => { await t.espera(1500); await marco("main table"); });
  await escena("07", `${E}/facturas/nueva`, async () => { await t.espera(1200); await marco("text=El precio es el del catálogo"); });
  await escena("08", `${E}/cxc`, async () => { await t.espera(1800); await t.ir(`${E}/cxc/lista`); await marco("main table"); });
  await escena("09", `${F}/facturas-subidas`, async () => { await t.espera(2000); await marco("text=B0100000231"); });
  await escena("10", `${F}/impuestos`, async () => { await t.espera(1500); await marco("main table"); });
  await escena("11", `${F}/nomina?empresa=${d.palma}`, async () => { await t.espera(2500); await t.ir(`${F}/cartas`); });
  await escena("12", `${E}/facturas/electronica`, async () => { await t.espera(800); await marco("text=En construcción"); });
  await t.tarjetaHtml(`<img src="${logo}" style="width:420px;margin-bottom:18px"><p style="color:#F6F3EC;font-size:25px">El trabajo de la firma, en un solo lugar</p>`);
  await t.espera(700);
  await escena("13", null);
  await t.espera(800);
  fs.writeFileSync(path.join(dir, "tiempos.json"), JSON.stringify(tiempos));
  await t.cerrar(path.join(dir, "demo.webm"));
  console.log("grabado", tiempos.map(([i, s]) => `${i}@${s.toFixed(1)}`).join(" "));
})().catch((e) => { console.error(e); process.exit(1); });
