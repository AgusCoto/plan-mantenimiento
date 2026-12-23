// Recorrido completo de la etapa 1 en un navegador real, contra un Supabase local con las migraciones
// aplicadas y sin datos (ver README → Pruebas). Crea sus propios usuarios.
//   APP_URL=http://localhost:5173/ DB_URL=postgresql://… node tests/recorrido.e2e.mjs [carpeta-capturas]
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const APP = process.env.APP_URL || "http://localhost:5173/", DB = process.env.DB_URL, CAP = process.argv[2] || null;
const sql = (q) => execFileSync("psql", [DB, "-Atq", "-v", "ON_ERROR_STOP=1", "-c", q], { encoding: "utf8" }).trim();
let ok = 0, mal = 0;
const prueba = (n, c, x) => { if (c) { ok++; console.log("  ✓ " + n); } else { mal++; console.log("  ✗ " + n + (x !== undefined ? "  → " + String(x).slice(0, 250) : "")); } };
const b = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
const errores = [];
async function como(usuario, movil = false) {
  const ctx = await b.newContext({ ...(movil ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1360, height: 900 } }), acceptDownloads: true });
  const p = await ctx.newPage();
  p.on("pageerror", (e) => { errores.push(e.message); console.log("  PAGEERROR " + e.message); });
  if (usuario) { await p.goto(APP); await p.fill("#l-u", usuario); await p.fill("#l-p", "clave-" + usuario); await p.click("form button[type=submit]"); await p.waitForSelector("main h1, .op h1"); }
  return p;
}
const foto = async (p, n) => { if (CAP) await p.screenshot({ path: `${CAP}/${n}.png` }); };
async function aviso(p, re) {
  const fin = Date.now() + 10000;
  while (Date.now() < fin) {
    const t = await p.evaluate(() => [...document.querySelectorAll(".aviso-flotante,.nota.critico")].map((x) => x.textContent).join(" | ")).catch(() => "");
    if (re.test(t)) return true;
    await p.waitForTimeout(150);
  }
  return false;
}
/** Firma con el mouse en el recuadro de la ficha de cierre. */
async function firmar(p, nombre) {
  await p.fill("input[name=supervisor]", nombre);
  const lienzo = await p.$("canvas.firma"); await lienzo.scrollIntoViewIfNeeded();
  const cv = await lienzo.boundingBox();
  await p.mouse.move(cv.x + 30, cv.y + 120); await p.mouse.down();
  for (let i = 1; i <= 12; i++) await p.mouse.move(cv.x + 30 + i * 18, cv.y + 120 - Math.sin(i / 2) * 50);
  await p.mouse.up();
}
/** Abre la sección del menú (se pliegan) y espera la opción. */
async function enMenu(p, href, extra = "") {
  await p.waitForSelector(`nav.menu a[href='${href}']`, { state: "attached" });
  const cerrada = await p.$(`nav.menu .seccion-menu:not(.abierta):has(a[href='${href}']) .plegar`);
  if (cerrada) await cerrada.click();
  return p.waitForSelector(`nav.menu a[href='${href}']${extra}`);
}
/** Elige una opción de un menú desplegable («Más acciones», «Nuevo», el usuario). */
async function elegir(p, opcion, boton = "main button:has-text('Más acciones')") { await p.click(boton); await p.click(`[role=menu] [role=menuitem]:has-text('${opcion}')`); }
const enAcciones = async (p) => { const b = await p.$("main button:has-text('Más acciones')"); if (!b) return ""; await b.click(); const t = await p.textContent("[role=menu]"); await p.keyboard.press("Escape"); return t; };
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

// Usuarios (la primera cuenta del jefe, como en el README; el resto, como si los creara el jefe)
sql("select public.primera_cuenta_jefe('jefe', 'Agustín Coto', 'clave-jefe', '11 5555-0000')");
const emp = Object.fromEntries(sql("select sigla || '=' || id from empresas").split("\n").map((x) => x.split("=")));
for (const [u, n, p, e] of [["tecnico", "Diego Ríos", "tecnico", "INY"], ["tecnico2", "Lucas Paz", "tecnico", "LIM"], ["encargado", "Marta Gil", "encargado", "INY"],
  ["operario", "Juan Gómez", "operario", "INY"], ["direccion", "Roberto Alonso", "direccion", "INY,LIM,PIN,SAL"]])
  sql(`select public._crear_usuario('${u}', '${n}', '${p}', 'clave-${u}', null, array[${e.split(",").map((s) => `'${emp[s]}'::uuid`).join(",")}])`);

console.log("Equipos y relevamiento");
const jefe = await como("jefe");
await foto(jefe, "10-inicio-jefe");
await (await enMenu(jefe, "/equipos")).click(); await jefe.click("text=Relevamiento");
prueba("la foto de la chapa se saca en el momento o se elige de la galería", !!(await jefe.$("label:has-text('Sacar foto') input[name=chapa][capture]"))
  && !!(await jefe.$("label:has-text('Elegir de la galería') input[name='chapa@galeria']:not([capture])")));
prueba("en la computadora aparece «Pegar captura»", await jefe.isVisible(".elegir-foto button:has-text('Pegar captura')"));
// Pega una captura con Ctrl+V sin hacer clic antes: va a la chapa (primera zona) solo si es la única; si no, hay que tocar la zona.
await jefe.click(".elegir-foto:has(input[name=chapa]) p");
await jefe.evaluate((b64) => {
  const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const dt = new DataTransfer(); dt.items.add(new File([bin], "image.png", { type: "image/png" }));
  document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
}, png.toString("base64"));
prueba("la captura pegada con Ctrl+V queda como foto de la chapa", await jefe.evaluate(() => document.querySelector("input[name='chapa@galeria']").files[0]?.name.startsWith("captura-")));
prueba("y se ve la foto elegida", !!(await jefe.waitForSelector(".elegir-foto-vista").catch(() => null)));
await jefe.selectOption("select[name=tipo]", "APL"); await jefe.selectOption("select[name=duena]", emp.LIM);
await jefe.fill("input[name=nombre]", "Apilador eléctrico 1,5 t"); await jefe.fill("input[name=marca]", "Toyota"); await jefe.fill("input[name=serie]", "SPE-77812");
await jefe.selectOption("select[name=ubicacion_empresa]", emp.INY); await jefe.fill("input[name=ubicacion]", "Depósito de producto terminado");
await foto(jefe, "11-relevamiento");
await jefe.evaluate(() => document.querySelector("input[name='campo:capacidad']").removeAttribute("required"));
await jefe.click("button[type=submit]:has-text('Dar de alta')");
prueba("la base exige los campos obligatorios del tipo (capacidad de carga)", await aviso(jefe, /Capacidad de carga/));
await jefe.fill("input[name='campo:capacidad']", "1500");
await jefe.click("button[type=submit]:has-text('Dar de alta')");
await jefe.waitForSelector("h1:has-text('Equipo dado de alta')");
const cod = (await jefe.textContent(".panel .codigo")).trim();
prueba("alta: código generado por la base LIM-APL-001 (empresa dueña LIM aunque esté en INY)", cod === "LIM-APL-001", cod);
prueba("muestra el QR y la etiqueta", !!(await jefe.$(".qr img")) && !!(await jefe.$("[aria-label='Etiqueta de LIM-APL-001']")));
await foto(jefe, "12-alta-ok");
const [pdf1] = await Promise.all([jefe.waitForEvent("download"), jefe.click("text=Etiqueta en PDF")]);
prueba("descarga la etiqueta en PDF", (await fs.promises.readFile(await pdf1.path())).subarray(0, 4).toString() === "%PDF");
await jefe.click("text=Ver la ficha"); await jefe.waitForSelector(".placa"); await jefe.waitForSelector(".placa img[alt='Foto de la chapa']", { timeout: 8000 }).catch(() => {});
const placa = await jefe.textContent(".placa");
prueba("la ficha muestra empresa dueña, dónde está (prestado) y la foto de la chapa", /Productos de limpieza/.test(placa) && /Inyectora de plásticos/.test(placa) && !!(await jefe.$(".placa img[alt='Foto de la chapa']")), placa.slice(0, 200));
const idApl = jefe.url().split("/").pop();
prueba("la ficha avisa que no tiene manual", /Ninguno cargado: cargalo desde «Más acciones»/.test(await jefe.textContent(".placa")));
await elegir(jefe, "Cargar manual"); await jefe.waitForSelector(".ventana form");
prueba("«Cargar manual» viene con el tipo «Manual» elegido", (await jefe.$eval(".ventana select[name=categoria]", (x) => x.value)) === "manual");
await jefe.fill(".ventana input[name=nombre]", "Manual de operación");
await jefe.setInputFiles(".ventana input[type=file]", { name: "manual.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 prueba") });
await jefe.click(".ventana button[type=submit]");
prueba("el jefe sube un manual desde la ficha", await aviso(jefe, /Documento cargado/));
await jefe.waitForSelector(".placa a:has-text('Manual de operación')", { timeout: 8000 }).catch(() => {});
prueba("y queda a la vista en la ficha, debajo de los datos", !!(await jefe.$(".placa a:has-text('Manual de operación')")));
await jefe.click(".fotos-equipo button:has-text('Agregar fotos')"); await jefe.waitForSelector(".ventana .captura");
await jefe.setInputFiles(".ventana .captura input[capture]", { name: "frente.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64") });
await jefe.waitForSelector(".ventana .medios img");
await jefe.setInputFiles(".ventana .captura input[multiple]", [{ name: "lateral.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPQWBAFAAIWASMtLj6oAAAAAElFTkSuQmCC", "base64") }, { name: "tablero.png", mimeType: "image/png", buffer: png }]);
await jefe.waitForFunction(() => document.querySelectorAll(".ventana .medios img").length === 3, null, { timeout: 8000 }).catch(() => {});
prueba("las fotos nuevas se suman a las anteriores, no las reemplazan", (await jefe.$$(".ventana .medios img")).length === 3);
await jefe.click(".ventana .medios .quitar >> nth=2");
await jefe.fill(".ventana input[name=nombre]", "Vista del equipo"); await jefe.click(".ventana button[type=submit]");
prueba("el jefe guarda varias fotos del equipo juntas", await aviso(jefe, /2 fotos agregadas/));
await jefe.waitForFunction(() => document.querySelectorAll(".fotos-equipo figure").length >= 2, null, { timeout: 8000 }).catch(() => {});
prueba("y se ven en la galería de la ficha", /Fotos \(\d+\)/.test(await jefe.textContent(".fotos-equipo h2")) && (await jefe.$$(".fotos-equipo figure")).length >= 2);
// Dos equipos más para las etiquetas
for (const [t, n, e] of [["COM", "Compresor de tornillo 30 HP", "INY"], ["INY", "Inyectora 280 t", "INY"]]) {
  await jefe.goto(APP + "equipos/nuevo"); await jefe.selectOption("select[name=tipo]", t); await jefe.selectOption("select[name=duena]", emp[e]);
  await jefe.fill("input[name=nombre]", n); await jefe.selectOption("select[name=criticidad]", "alta");
  if (t === "COM") await jefe.setInputFiles("input[name=manuales]", { name: "Manual compresor GA22.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 compresor") });
  await jefe.click("button[type=submit]:has-text('Dar de alta')");
  await jefe.waitForSelector("h1:has-text('Equipo dado de alta')");
}
prueba("el manual se puede adjuntar en el mismo relevamiento", sql("select count(*) from documentos d join equipos e on e.id = d.equipo_id where e.codigo = 'INY-COM-001' and d.categoria = 'manual' and d.nombre = 'Manual compresor GA22'") === "1");
await jefe.goto(APP + "equipos/etiquetas"); await jefe.waitForSelector("text=Etiquetas QR y NFC");
await jefe.click("text=Elegir los 3 filtrados");
const [pdf3] = await Promise.all([jefe.waitForEvent("download"), jefe.click("button:has-text('PDF de 3 etiquetas')")]);
prueba("hoja de 3 etiquetas en PDF", (await fs.promises.readFile(await pdf3.path())).subarray(0, 4).toString() === "%PDF");
await foto(jefe, "13-etiquetas");

console.log("Enlace /e/<código> según el perfil");
const tec = await como("tecnico", true);
await tec.goto(APP + "e/LIM-APL-001"); await tec.waitForSelector(".placa");
prueba("técnico → ficha con órdenes del equipo (prestado a su empresa)", /vista=tecnico/.test(tec.url()) && (await tec.textContent("button[role=tab][aria-selected=true]")).includes("Órdenes"), tec.url());
prueba("el técnico ve los documentos", !!(await tec.$("button[role=tab]:has-text('Documentos')")));
prueba("el técnico no ve «Editar ficha»", !(await tec.$("text=Editar ficha")) && !(await tec.$("main button:has-text('Más acciones')")));
await foto(tec, "14-tecnico-ficha");
const tec2 = await como("tecnico2", true);
await tec2.goto(APP + "e/INY-COM-001"); await tec2.waitForSelector("h1");
prueba("un técnico de otra empresa no accede al equipo", /No encontramos ese equipo/.test(await tec2.textContent("main")));
const dir = await como("direccion");
await dir.goto(APP + "equipos/" + idApl); await dir.waitForSelector(".placa");
prueba("dirección ve la ficha pero no los documentos", !(await dir.$("button[role=tab]:has-text('Documentos')")));
const anon = await como(null, true);
await anon.goto(APP + "e/LIM-APL-001"); await anon.waitForSelector("#l-u");
prueba("sin sesión pide ingresar y avisa qué equipo se va a abrir", /LIM-APL-001/.test(await anon.textContent(".inicio")));
await anon.fill("#l-u", "jefe"); await anon.fill("#l-p", "clave-jefe"); await anon.click("form button[type=submit]");
await anon.waitForSelector(".placa"); prueba("y después de ingresar vuelve al equipo", anon.url().endsWith("/equipos/" + idApl), anon.url());
await jefe.goto(APP + "e/LH-DEP-API-001"); await jefe.waitForSelector("h1");
prueba("un código desconocido avisa que no existe", /No encontramos/.test(await jefe.textContent("main")));

console.log("Reporte del operario y orden de trabajo completa");
const estadoEq = (c) => sql(`select estado from equipos where codigo = '${c}'`);
const op = await como("operario", true);
await foto(op, "20-operario-inicio");
await op.goto(APP + "e/INY-INY-001"); await op.waitForSelector(".fallas");
prueba("operario: la etiqueta abre el reporte de esa máquina", /\/reportar\//.test(op.url()), op.url());
await op.click(".falla:has-text('Pérdida de aceite')");                                   // toque 1
await op.click("button:has-text('Sí, parada')");                                          // toque 2
await op.click("summary:has-text('Agregar foto')");
await op.setInputFiles("input[accept='image/*,video/*']", { name: "aceite.png", mimeType: "image/png", buffer: png });
await op.waitForSelector(".captura .medios img");
await op.fill("textarea", "Gotea aceite debajo del cilindro");
await foto(op, "21-operario-reporte");
await op.click("button:has-text('3. Enviar reporte')");                                    // toque 3
await op.waitForSelector("h1:has-text('Reporte enviado')");
prueba("el reporte se envía en 3 toques (más la foto opcional)", true);
prueba("con la máquina parada, el equipo queda «detenido»", estadoEq("INY-INY-001") === "detenido", estadoEq("INY-INY-001"));
prueba("la foto quedó adjunta al reporte", sql("select count(*) from adjuntos where tabla = 'reportes_falla'") === "1");
await foto(op, "22-operario-enviado");
await op.click("text=Volver al inicio"); await op.waitForSelector("text=Mis reportes");
prueba("«Mis reportes» lo muestra como recibido", /Recibido/.test(await op.textContent(".op")));

const enc = await como("encargado");
await enc.click("nav a[href='/reportes']"); await enc.waitForSelector("article.panel");
prueba("el encargado ve el reporte con la foto", /Pérdida de aceite/.test(await enc.textContent("main")) && !!(await enc.waitForSelector("article .medios img", { timeout: 8000 }).catch(() => null)));
await foto(enc, "23-bandeja-reportes");
await enc.click("article a:has-text('Crear')"); await enc.waitForSelector("input[name=titulo]");
prueba("la orden nueva pide solo el equipo y la falla (lo demás, en «Más datos»)", !!(await enc.$("details.mas-datos:not([open]) select[name=asignado]")) && await enc.isVisible("input[name=titulo]"));
prueba("el tipo de mantenimiento se elige a la vista", await enc.isVisible("select[name=tipo]") && (await enc.$$eval("select[name=tipo] option", (os) => os.map((x) => x.value))).join() === "correctiva,preventiva,predictiva,calibracion,mejora");
await enc.selectOption("select[name=tipo]", "mejora");
prueba("si no es correctiva, pregunta qué hay que hacer", /Qué hay que hacer/.test(await enc.textContent("form")));
await enc.selectOption("select[name=tipo]", "correctiva");
await enc.click("details.mas-datos summary");
await enc.selectOption("select[name=asignado]", { label: "Diego Ríos · Técnico" });
await enc.click("button[type=submit]:has-text('Crear')"); await enc.waitForURL(/\/ordenes\/[0-9a-f-]{36}$/);
const idOt = enc.url().split("/").pop();
let cab = await enc.textContent(".encabezado");
prueba("orden creada desde el reporte: urgente (equipo crítico y parado) y asignada", /Urgente/.test(cab) && /Asignada/.test(cab), cab.slice(0, 160));
prueba("el equipo pasa a «en reparación»", estadoEq("INY-INY-001") === "en_reparacion");
await foto(enc, "24-orden-creada");

await tec.goto(APP + "ordenes/" + idOt); await tec.waitForSelector("text=Empezar el trabajo");
await tec.click("text=Empezar el trabajo"); prueba("el técnico empieza el trabajo", await aviso(tec, /Trabajo empezado/));
await tec.click("button:has-text('Pedir repuesto')");
await tec.fill(".ventana input[name=descripcion]", "Juego de sellos del cilindro"); await tec.fill(".ventana input[name=monto]", "120.000");
await tec.click(".ventana button[type=submit]");
prueba("pide el repuesto y la orden queda esperando", await aviso(tec, /esperando el repuesto/) && sql(`select estado from ordenes where id = '${idOt}'`) === "esperando_repuesto");

await dir.goto(APP + "compras"); await dir.waitForSelector("text=PC-0001");
prueba("dirección ve las compras pero no las aprueba", !(await dir.$("td button:has-text('Aprobar')")));
await jefe.goto(APP); await jefe.waitForSelector(".seccion-menu:not(.abierta):has(a[href='/compras']) .plegar .insignia");
prueba("con la sección plegada, el aviso se ve en el título de la sección", true);
await enMenu(jefe, "/compras", " .insignia");
prueba("el jefe ve en el menú la compra por aprobar", (await jefe.textContent("nav a[href='/compras'] .insignia")) === "1");
await jefe.click("nav a[href='/compras']"); await jefe.waitForSelector("text=PC-0001");
await jefe.click("td button:has-text('Aprobar')"); await jefe.click(".ventana button[type=submit]");
prueba("el jefe aprueba el pedido", await aviso(jefe, /Pedido aprobado/));
prueba("queda registrado quién aprobó", sql("select count(*) from registro_cambios where tabla = 'pedidos_compra' and aprobo_id is not null") !== "0");
await dir.goto(APP + "ordenes/" + idOt); await dir.waitForSelector("text=El jefe la puede confirmar");
prueba("dirección ve la orden pero no cambia la prioridad", !(await dir.$("select[aria-label=Prioridad]")) && !(await dir.$("button:has-text('Confirmar urgente')")));
await jefe.goto(APP + "ordenes/" + idOt); await jefe.click("button:has-text('Confirmar urgente')");
prueba("el jefe confirma la prioridad", await aviso(jefe, /Prioridad confirmada/));
await foto(jefe, "25-jefe-orden");
await enc.goto(APP + "compras"); await enc.click("button[role=tab]:has-text('Aprobados')"); await enc.click("button:has-text('Llegó')"); await enc.click(".ventana button[type=submit]");
prueba("llega el repuesto y la orden vuelve a «en curso»", await aviso(enc, /Recepción registrada/) && sql(`select estado from ordenes where id = '${idOt}'`) === "en_curso");

await tec.goto(APP + "ordenes/" + idOt + "/ficha"); await tec.fill("textarea[name=trabajo]", "Desarme del cilindro, diagnóstico de sellos"); await tec.fill("input[name=horas]", "2");
prueba("la ficha de avance explica el orden: fichas a medida que se trabaja y al final la de cierre", /Cargá una ficha por cada trabajo/.test(await tec.textContent("main")));
await tec.waitForSelector(".ya-cargado .medios", { timeout: 8000 }).catch(() => {});
prueba("la primera ficha ya muestra la foto del reporte del operario y no la vuelve a pedir", /incluye las del reporte de falla/.test(await tec.textContent(".ya-cargado"))
  && !(await tec.$(".captura:has-text('Fotos de antes') input")));
await tec.click("button:has-text('Sumar otra foto de antes')");
const antesSel = ".captura:has-text('Fotos de antes') input[accept='image/*'][multiple]";
await tec.setInputFiles(antesSel, { name: "antes.png", mimeType: "image/png", buffer: png });
await tec.waitForSelector(".captura:has-text('Fotos de antes') .medios img");
await tec.setInputFiles(antesSel, { name: "antes-otra-vez.png", mimeType: "image/png", buffer: png });
prueba("la misma foto dos veces en la ficha no se suma", !!(await tec.waitForSelector(".captura:has-text('Fotos de antes') .nota:has-text('ya está cargada en este mismo recuadro')").catch(() => null))
  && (await tec.$$(".captura:has-text('Fotos de antes') .medios img")).length === 1);
await tec.click("button:has-text('Guardar ficha')"); await tec.waitForURL(/\/ordenes\/[0-9a-f-]{36}$/);
prueba("el técnico carga una ficha de trabajo", /Desarme del cilindro/.test(await tec.textContent("main")));
// Segunda ficha de avance: ya no pide las fotos de antes y avisa si se repite una foto
await tec.click("a:has-text('Cargar ficha')"); await tec.waitForSelector("textarea[name=trabajo]");
await tec.waitForSelector(".ya-cargado .medios", { timeout: 8000 }).catch(() => {});
prueba("la siguiente ficha muestra lo ya cargado y no vuelve a pedir las fotos de antes", /Desarme del cilindro/.test(await tec.textContent(".ya-cargado"))
  && !(await tec.$(".captura:has-text('Fotos de antes') input")) && !!(await tec.$("button:has-text('Sumar otra foto de antes')")));
prueba("avisa las horas ya cargadas para no sumarlas dos veces", /Ya hay 2 h en las fichas anteriores/.test(await tec.textContent("form")));
const despSel = ".captura:has-text('Fotos de después') input[accept='image/*'][multiple]";
await tec.setInputFiles(despSel, { name: "repetida.png", mimeType: "image/png", buffer: png });
prueba("si sube una foto que ya estaba cargada, avisa", !!(await tec.waitForSelector(".captura:has-text('Fotos de después') .nota:has-text('Parece que esa foto ya está cargada')").catch(() => null)));
await tec.fill("textarea[name=trabajo]", "Cambio de sellos y prueba en vacío"); await tec.fill("input[name=horas]", "1,5"); await tec.fill("input[name=horas_parada]", "4");
await tec.click("button:has-text('Guardar ficha')"); await tec.waitForURL(/\/ordenes\/[0-9a-f-]{36}$/);
// Cierre: no pide nada nuevo, suma todo y lo firma el responsable del área
await tec.click("a:has-text('Ficha de cierre')"); await tec.waitForSelector("canvas.firma");
const ya = await tec.textContent(".ya-cargado");
prueba("la ficha de cierre muestra las fichas cargadas", /Desarme del cilindro/.test(ya) && /Cambio de sellos/.test(ya), ya.slice(0, 200));
prueba("y suma las horas de trabajo y de máquina parada", /3,5 h\s*Horas de trabajo en total/.test(await tec.textContent(".totales-cierre")) && /4 h\s*Máquina parada/.test(await tec.textContent(".totales-cierre")), await tec.textContent(".totales-cierre"));
prueba("el cierre no pide trabajo, horas ni fotos", !(await tec.$("textarea[name=trabajo][required]")) && !(await tec.$("input[name=horas]")) && !(await tec.$(".captura:has-text('Fotos de antes')")));
prueba("causa y «¿se podía prevenir?» son opcionales (en un desplegable)", !(await tec.$("select[name=causa][required]")) && !(await tec.$("select[name=prevenible][required]")) && !!(await tec.$("details.opcionales-cierre select[name=causa]")));
prueba("el técnico ve el tipo de mantenimiento, sin cambiarlo", !(await tec.$("select[name=tipo_ot]")) && /Tipo de mantenimiento: Correctiva/.test(await tec.textContent("form")));
await tec.click("details.opcionales-cierre summary");
await tec.selectOption("select[name=causa]", "desgaste");
await tec.selectOption("select[name=prevenible]", "no");
await tec.fill("input[name=supervisor]", "Carla Méndez");
await tec.click("button:has-text('Terminar la orden')");
prueba("sin la firma del responsable del área no se termina", await aviso(tec, /Falta la firma/));
const cv = await (await tec.$("canvas.firma")).boundingBox();
await tec.mouse.move(cv.x + 30, cv.y + 120); await tec.mouse.down();
for (let i = 1; i <= 12; i++) await tec.mouse.move(cv.x + 30 + i * 18, cv.y + 120 - Math.sin(i / 2) * 50);
await tec.mouse.up();
await foto(tec, "26-ficha-cierre-firma");
await tec.click("button:has-text('Terminar la orden')"); await tec.waitForURL(/\/ordenes\/[0-9a-f-]{36}$/);
prueba("con la firma del supervisor, la orden queda verificada", sql(`select estado from ordenes where id = '${idOt}'`) === "verificada");
prueba("y el equipo vuelve a «operativo»", estadoEq("INY-INY-001") === "operativo");
prueba("la ficha muestra la firma", !!(await tec.waitForSelector("img[alt='Firma del supervisor']", { timeout: 8000 }).catch(() => null)));
const total = await tec.textContent("main");
prueba("costos: 3,5 h de mano de obra", /3,5 h/.test(total));
await foto(tec, "27-orden-verificada");
await enc.goto(APP + "ordenes/" + idOt); await enc.click("button:has-text('Cerrar la orden')");
const [remito] = await Promise.all([enc.waitForEvent("download", { timeout: 20000 }), enc.click(".ventana button[type=submit]")]);
prueba("el encargado cierra la orden", await aviso(enc, /Orden cerrada/) && sql(`select estado from ordenes where id = '${idOt}'`) === "cerrada");
const remitoPdf = (await fs.promises.readFile(await remito.path())).toString("latin1");
prueba("al cerrar se descarga solo el remito interno de la orden", remito.suggestedFilename() === "remito-RI-0001.pdf" && remitoPdf.startsWith("%PDF"), remito.suggestedFilename());
prueba("el remito trae el número, el equipo, los trabajos, la firma y los costos", ["RI-0001", "INY-INY-001", "Cambio de sellos", "Carla M", "Total", "no v"].every((t) => remitoPdf.includes(t)) && /\/Subtype \/Image/.test(remitoPdf),
  ["RI-0001", "INY-INY-001", "Cambio de sellos", "Carla M", "Total"].filter((t) => !remitoPdf.includes(t)));
await enc.waitForSelector("button:has-text('Remito interno (PDF)')");
prueba("y se puede volver a bajar desde la orden", true);
await tec2.goto(APP + "ordenes/" + idOt); await tec2.waitForSelector("h1");
prueba("un técnico de otra empresa no ve la orden", /No existe o no tenés acceso/.test(await tec2.textContent("main")));
await op.goto(APP); await op.waitForSelector("text=Mis reportes");
prueba("el operario ve su reporte como atendido", !!(await op.waitForSelector(".op .pastilla:has-text('Atendido')", { timeout: 8000 }).catch(() => null)));

// Un reporte que se descarta
await op.goto(APP + "e/INY-COM-001"); await op.click(".falla:has-text('Ruido')"); await op.click("button:has-text('No, funciona')"); await op.click("button:has-text('3. Enviar reporte')");
await op.waitForSelector("h1:has-text('Reporte enviado')");
prueba("sin máquina parada, el equipo sigue operativo", estadoEq("INY-COM-001") === "operativo");
await enc.goto(APP + "reportes"); await enc.click("article button:has-text('Descartar')"); await enc.fill(".ventana input[name=motivo]", "Ruido normal de la purga");
await enc.click(".ventana button[type=submit]"); prueba("el encargado descarta el reporte con motivo", await aviso(enc, /Reporte descartado/));
await op.goto(APP); await op.waitForSelector("text=Mis reportes");
prueba("el operario ve el motivo del descarte", !!(await op.waitForSelector("text=Ruido normal de la purga", { timeout: 8000 }).catch(() => null)));
await foto(op, "28-operario-mis-reportes");
await op.goto(APP + "ordenes"); await op.waitForSelector(".op h1");
prueba("el operario no entra a las órdenes", !/\/ordenes/.test(op.url()), op.url());

console.log("Movimientos de equipos");
const ubic = (c) => sql(`select e.sigla || '|' || coalesce(q.ubicacion, '') from equipos q join empresas e on e.id = q.empresa_ubicacion_id where q.codigo = '${c}'`);
const menuMov = async (p, id, opcion) => {
  await p.goto(APP + "equipos/" + id); await elegir(p, opcion); await p.waitForSelector(".ventana form");
};
await menuMov(jefe, idApl, "Préstamo");
await jefe.selectOption(".ventana select[name=destino]", emp.PIN); await jefe.fill(".ventana input[name=ubicacion]", "Sector envasado");
await jefe.fill(".ventana input[name=motivo]", "Pico de producción en PIN"); await jefe.click(".ventana button[type=submit]");
prueba("el préstamo que decide el jefe queda aprobado al pedirlo", await aviso(jefe, /Préstamo aprobado/));
await jefe.goto(APP); await enMenu(jefe, "/movimientos", " .insignia");
prueba("el jefe ve en el menú el préstamo por despachar", (await jefe.textContent("nav a[href='/movimientos'] .insignia")) === "1");
await dir.goto(APP + "movimientos"); await dir.waitForSelector("td:has-text('LIM-APL-001')");
prueba("dirección ve los movimientos pero no aprueba ni registra nada", !(await dir.$("td button")));
await jefe.goto(APP + "movimientos"); await jefe.click("td button:has-text('Salió')"); await jefe.click(".ventana button[type=submit]");
prueba("el jefe registra la salida: el equipo figura en PIN y conserva su código", await aviso(jefe, /Salida registrada/) && ubic("LIM-APL-001") === "PIN|Sector envasado", ubic("LIM-APL-001"));
await foto(jefe, "30-movimientos");
await jefe.click("td button:has-text('Volvió')"); await jefe.click(".ventana button[type=submit]");
prueba("al volver, regresa a INY y al lugar donde estaba", await aviso(jefe, /Vuelta registrada/) && ubic("LIM-APL-001") === "INY|Depósito de producto terminado", ubic("LIM-APL-001"));

sql("insert into proveedores (nombre, rubro) values ('Bobinados Sur', 'Motores eléctricos')");
await jefe.goto(APP); await jefe.reload(); await jefe.waitForSelector("main h1");
const idCom = sql("select id from equipos where codigo = 'INY-COM-001'");
await menuMov(jefe, idCom, "Reparación externa");
await jefe.selectOption(".ventana select[name=proveedor]", { label: "Bobinados Sur · Motores eléctricos" }); await jefe.fill(".ventana input[name=presupuesto]", "250.000");
await jefe.fill(".ventana input[name=remito]", "R-0001-123"); await jefe.fill(".ventana input[name=motivo]", "Rebobinado del motor");
await jefe.setInputFiles(".ventana input[accept='image/*'][multiple]", { name: "remito.png", mimeType: "image/png", buffer: png });
await jefe.waitForSelector(".ventana .captura .medios img");
await jefe.click(".ventana button[type=submit]");
prueba("el jefe manda a reparar afuera con foto del remito", await aviso(jefe, /Salida a reparación/) && estadoEq("INY-COM-001") === "reparacion_externa" && sql("select count(*) from adjuntos where tabla = 'movimientos_equipo'") === "1");
prueba("presupuesto con formato argentino (250.000 → 250000)", sql("select presupuesto::int from movimientos_equipo where tipo = 'reparacion_externa'") === "250000");
await jefe.goto(APP + "movimientos"); await jefe.click("td button:has-text('Volvió')");
await jefe.fill(".ventana input[name=costo]", "231.500"); await jefe.fill(".ventana input[name=garantia]", "2027-05-14"); await jefe.click(".ventana button[type=submit]");
prueba("vuelve de la reparación: operativo, con costo y garantía", await aviso(jefe, /Vuelta registrada/) && estadoEq("INY-COM-001") === "operativo"
  && sql("select presupuesto::int || '|' || garantia_hasta from movimientos_equipo where tipo = 'reparacion_externa'") === "231500|2027-05-14");

const idIny = sql("select id from equipos where codigo = 'INY-INY-001'");
await jefe.goto(APP + "equipos/" + idIny); await elegir(jefe, "Reubicar"); await jefe.waitForSelector(".ventana form"); await jefe.fill(".ventana input[name=ubicacion]", "Nave 2, línea 3"); await jefe.click(".ventana button[type=submit]");
prueba("el jefe reubica dentro de la empresa", await aviso(jefe, /Equipo reubicado/) && ubic("INY-INY-001") === "INY|Nave 2, línea 3");

await jefe.goto(APP + "equipos/" + idApl); await elegir(jefe, "Dar de baja"); await jefe.waitForSelector(".ventana form");
await jefe.selectOption(".ventana select[name=destino]", "venta");
await jefe.fill(".ventana textarea[name=motivo]", "Bateria agotada y motor de traccion quemado: repararlo cuesta mas que uno nuevo. Se reemplaza por un apilador nuevo.");
await jefe.fill(".ventana input[name=receptor]", "Autoelevadores Oeste"); await jefe.fill(".ventana input[name=valor]", "850.000");
const [infBaja] = await Promise.all([jefe.waitForEvent("download", { timeout: 20000 }), jefe.click(".ventana button[type=submit]")]);
prueba("baja con motivo detallado, destino, quién lo retira y valor", estadoEq("LIM-APL-001") === "baja"
  && sql("select receptor || '|' || valor_recupero::int from movimientos_equipo where tipo = 'baja'") === "Autoelevadores Oeste|850000");
const bajaPdf = (await fs.promises.readFile(await infBaja.path())).toString("latin1");
const enBaja = ["LIM-APL-001", "Bateria agotada", "motor de traccion", "Autoelevadores Oeste", "850.000", "Historial de mantenimiento", "Movimientos anteriores"];
prueba("se descarga solo el informe de baja con el motivo y el historial del equipo", infBaja.suggestedFilename() === "informe-baja-LIM-APL-001.pdf" && bajaPdf.startsWith("%PDF")
  && enBaja.every((t) => bajaPdf.includes(t)), enBaja.filter((t) => !bajaPdf.includes(t)));
await jefe.goto(APP + "equipos/" + idApl); await jefe.waitForSelector(".placa .pastilla:has-text('De baja')", { timeout: 8000 }).catch(() => {});
prueba("el equipo dado de baja conserva su historial y ya no ofrece movimientos", /De baja/.test(await jefe.textContent(".placa")) && !/Dar de baja|Préstamo|Reubicar/.test(await enAcciones(jefe)));
await jefe.click("button[role=tab]:has-text('Movimientos')");
prueba("la ficha lista sus movimientos (préstamo y baja)", (await jefe.$$("table tbody tr")).length === 2);
prueba("la ficha muestra la baja con su motivo", /Dado de baja el/.test(await jefe.textContent("main")) && /motor de traccion quemado/.test(await jefe.textContent("main")));
prueba("y el informe de baja se puede volver a bajar desde la ficha", !!(await jefe.$("button:has-text('Informe de baja (PDF)')")));
await jefe.goto(APP + "movimientos"); await jefe.click("button[role=tab]:has-text('Historial')"); await jefe.selectOption("select[aria-label='Tipo de movimiento']", "baja");
await jefe.waitForFunction(() => document.querySelectorAll("main table tbody tr").length === 1 && !!document.querySelector("main table tbody tr button"), null, { timeout: 8000 }).catch(() => {});
prueba("Movimientos → Historial filtra las bajas, con su informe", (await jefe.$$("main table tbody tr")).length === 1 && !!(await jefe.$("tr:has-text('LIM-APL-001') button:has-text('Informe PDF')")));
await foto(jefe, "31-ficha-baja");
await op.goto(APP + "e/LIM-APL-001"); await op.waitForSelector(".op h1");
prueba("el operario no puede reportar un equipo dado de baja", /dado de baja/.test(await op.textContent(".op")));

await enc.goto(APP + "equipos/" + idIny); await enc.waitForSelector("main button:has-text('Más acciones')");
const opsEnc = await enAcciones(enc);
prueba("el encargado solo marca detenido u operativo (no presta, no manda a reparar, no da de baja)", /Marcar detenido/.test(opsEnc) && !/Préstamo|Reparación externa|Dar de baja|Reubicar/.test(opsEnc), opsEnc);
await elegir(enc, "Marcar detenido"); await enc.fill(".ventana input[name=motivo]", "Guarda de seguridad rota"); await enc.click(".ventana button[type=submit]");
prueba("el encargado detiene el equipo", await aviso(enc, /Equipo detenido/) && estadoEq("INY-INY-001") === "detenido");
await tec.goto(APP + "equipos/" + idIny); await tec.waitForSelector(".placa");
prueba("el técnico no tiene acciones de movimientos", !(await tec.$(".encabezado button:has-text('Más acciones')")));

console.log("Sin señal");
const barra = (p) => p.textContent(".conexion");
const esperarBarra = async (p, re) => { const fin = Date.now() + 20000; while (Date.now() < fin) { if (re.test(await barra(p).catch(() => ""))) return true; await p.waitForTimeout(250); } return false; };
// El operario abre la app con señal (queda guardada en el celular) y después se queda sin señal
await op.goto(APP); await op.waitForSelector(".op h1"); await op.reload(); await op.waitForSelector(".op h1"); await op.waitForTimeout(1500);
await op.context().setOffline(true);
prueba("la barra avisa «Sin señal»", await esperarBarra(op, /Sin señal/));
await op.goto(APP + "e/INY-INY-001").catch(() => {}); await op.waitForSelector(".fallas", { timeout: 15000 }).catch(() => {});
prueba("sin señal, la app abre igual y la etiqueta lleva al reporte", !!(await op.$(".fallas")), op.url());
await op.click(".falla:has-text('Temperatura alta')"); await op.click("button:has-text('No, funciona')");
await op.click("summary:has-text('Agregar foto')");
await op.setInputFiles("input[accept='image/*,video/*']", { name: "temp.png", mimeType: "image/png", buffer: png }); await op.waitForSelector(".captura .medios img");
await op.click("button:has-text('3. Enviar reporte')");
await op.waitForSelector("h1:has-text('Reporte guardado')", { timeout: 10000 }).catch(() => {});
prueba("el reporte queda guardado en el celular", /quedó guardado en el celular/.test(await op.textContent(".op")));
prueba("la barra cuenta las cargas pendientes (reporte, foto y su registro)", /Sin señal: 3 cargas pendientes/.test(await barra(op)), await barra(op));
await op.click("text=Volver al inicio"); await op.waitForSelector("text=Mis reportes");
prueba("«Mis reportes» lo muestra sin enviar", /Sin enviar/.test(await op.textContent(".op")));
await foto(op, "40-sin-senal");
prueba("todavía no llegó al servidor", sql("select count(*) from reportes_falla where tipo_falla = 'temperatura'") === "0");
await op.context().setOffline(false);
prueba("al volver la señal se envía solo", await esperarBarra(op, /^Conectado$/));
prueba("el reporte, la foto y su registro llegaron", sql("select count(*) from reportes_falla where tipo_falla = 'temperatura'") === "1"
  && sql("select count(*) from adjuntos a join reportes_falla r on r.id = a.registro_id where r.tipo_falla = 'temperatura'") === "1"
  && sql("select count(*) from storage.objects o join adjuntos a on a.ruta = o.name where o.bucket_id = 'adjuntos'") === sql("select count(*) from adjuntos where bucket = 'adjuntos'"));
await op.waitForSelector("text=Recibido"); prueba("y en «Mis reportes» pasa a recibido", !/Sin enviar/.test(await op.textContent(".op")));

// El técnico carga una ficha sin señal
const idRep = sql("select id from reportes_falla where tipo_falla = 'temperatura'");
await enc.goto(APP + "ordenes/nueva?reporte=" + idRep); await enc.click("details.mas-datos summary"); await enc.selectOption("select[name=asignado]", { label: "Diego Ríos · Técnico" });
await enc.click("button[type=submit]:has-text('Crear')"); await enc.waitForURL(/\/ordenes\/[0-9a-f-]{36}$/);
const idOt2 = enc.url().split("/").pop();
await tec.goto(APP + "ordenes/" + idOt2); await tec.waitForSelector("a:has-text('Cargar ficha')"); await tec.waitForTimeout(1500);
await tec.context().setOffline(true);
await tec.click("a:has-text('Cargar ficha')"); await tec.fill("textarea[name=trabajo]", "Limpieza del intercambiador"); await tec.fill("input[name=horas]", "1");
await tec.click("button:has-text('Guardar ficha')");
prueba("sin señal, la ficha queda guardada", await aviso(tec, /la ficha quedó guardada en el celular/));
await tec.waitForURL(/\/ordenes\/[0-9a-f-]{36}$/);
prueba("y se ve en la orden mientras tanto", /Limpieza del intercambiador/.test(await tec.textContent("main")));
await tec.click("button:has-text('Pedir repuesto')"); await tec.waitForSelector(".ventana");
await tec.fill(".ventana input[name=descripcion]", "Junta del intercambiador"); await tec.click(".ventana button[type=submit]");
prueba("el pedido de repuesto también queda en la cola", await aviso(tec, /esperando el repuesto/));
await tec.context().setOffline(false);
prueba("al volver la señal se envía todo en orden", await esperarBarra(tec, /^Conectado$/));
prueba("la ficha y el pedido llegaron y la orden espera el repuesto", sql(`select count(*) from fichas where orden_id = '${idOt2}'`) === "1" && sql(`select estado from ordenes where id = '${idOt2}'`) === "esperando_repuesto"
  && sql(`select count(*) from pedidos_compra where orden_id = '${idOt2}'`) === "1", sql(`select estado from ordenes where id = '${idOt2}'`));
await jefe.goto(APP + "compras"); await jefe.waitForSelector("text=Junta del intercambiador");
await jefe.context().setOffline(true);
await jefe.click("td button:has-text('Aprobar')"); await jefe.click(".ventana button[type=submit]");
prueba("aprobar necesita señal (depende del estado del servidor) y lo avisa", await aviso(jefe, /hace falta señal/));
await jefe.keyboard.press("Escape");
await jefe.context().setOffline(false);

// Conflicto: el encargado edita sin señal una orden que el jefe cambió mientras tanto → gana la última
await enc.goto(APP + "ordenes/" + idOt2); await enc.waitForSelector("button:has-text('Editar / asignar')"); await enc.waitForTimeout(1500);
await enc.context().setOffline(true);
sql(`update ordenes set descripcion = 'Cambio del jefe', modificado_en = now() where id = '${idOt2}'`);
await enc.waitForTimeout(300);
await enc.click("button:has-text('Editar / asignar')"); await enc.fill(".ventana textarea[name=descripcion]", "Cambio del encargado sin señal"); await enc.click(".ventana button[type=submit]");
await enc.context().setOffline(false);
prueba("se sincroniza la edición", await esperarBarra(enc, /^Conectado$/));
prueba("gana la última modificación (la del encargado, hecha después)", sql(`select descripcion from ordenes where id = '${idOt2}'`) === "Cambio del encargado sin señal");
prueba("y el conflicto queda en el registro de cambios", sql("select count(*) from registro_cambios where operacion = 'conflicto' and tabla = 'ordenes'") === "1");

console.log("Registro, intervenciones externas y usuarios");
await jefe.goto(APP + "registro"); await jefe.waitForSelector("main table tbody tr");
const regTxt = await jefe.textContent("main table");
prueba("el registro muestra por defecto los cambios de las órdenes, sin los ingresos", /orden OT-0001/.test(regTxt) && /cerrada/.test(regTxt) && !/Ingresó/.test(regTxt), regTxt.slice(0, 200));
await jefe.selectOption("select[aria-label='Qué']", "ingresos"); await jefe.waitForSelector("main table tbody tr:has-text('Ingresó')", { timeout: 8000 }).catch(() => {});
prueba("los ingresos siguen guardados y se ven si se piden", /Ingresó/.test(await jefe.textContent("main")));
await foto(jefe, "35-registro");
sql(`insert into fichas (orden_id, contratista_id, trabajo, horas, remito) select o.id, p.id, 'Medición de aislación del motor principal', 2, 'R-0003-0000777' from ordenes o, proveedores p where o.numero = 2 and p.nombre = 'Bobinados Sur' limit 1`);
await jefe.goto(APP); await jefe.reload(); await (await enMenu(jefe, "/externos")).click();
await jefe.waitForSelector("td:has-text('Medición de aislación')", { timeout: 10000 }).catch(() => {});
const extTxt = await jefe.textContent("main table");
prueba("intervenciones externas: lista la reparación externa y el trabajo del contratista", /Bobinados Sur/.test(extTxt) && /Rebobinado del motor/.test(extTxt) && /Medición de aislación/.test(extTxt) && /Volvió/.test(extTxt), extTxt.slice(0, 300));
await foto(jefe, "36-externos");
const [inf] = await Promise.all([jefe.waitForEvent("download", { timeout: 20000 }), jefe.click("tr:has-text('Rebobinado del motor') button:has-text('Informe PDF')")]);
const infPdf = (await fs.promises.readFile(await inf.path())).toString("latin1");
prueba("cada caso tiene su informe PDF (taller, salida, vuelta, costo, garantía y foto del remito)", infPdf.startsWith("%PDF") && ["INY-COM-001", "Bobinados Sur", "231.500", "R-0001-123", "14/05/2027"].every((t) => infPdf.includes(t)) && /\/Subtype \/Image/.test(infPdf),
  ["INY-COM-001", "Bobinados Sur", "231.500", "R-0001-123", "14/05/2027"].filter((t) => !infPdf.includes(t)));
const [ext] = await Promise.all([jefe.waitForEvent("download", { timeout: 20000 }), jefe.click("button:has-text('Excel')")]);
prueba("y el listado se exporta a Excel", ext.suggestedFilename().endsWith(".xlsx"));
await enc.goto(APP + "externos"); await enc.waitForSelector("h1:has-text('Intervenciones externas')");
prueba("el encargado también lo ve", /Bobinados Sur/.test(await enc.textContent("main")));
await jefe.goto(APP + "usuarios"); await jefe.waitForSelector("tr:has-text('Lucas Paz')");
await jefe.click("tr:has-text('Lucas Paz') button:has-text('Dar de baja')"); await jefe.click(".ventana button[type=submit]");
prueba("el jefe da de baja a un usuario (no puede ingresar más; el historial queda)", await aviso(jefe, /dado de baja/) && sql("select activo from usuarios where usuario = 'tecnico2'") === "f");
await jefe.click("tr:has-text('Lucas Paz') button:has-text('Reactivar')"); await jefe.click(".ventana button[type=submit]");
prueba("y lo reactiva", await aviso(jefe, /reactivado/) && sql("select activo from usuarios where usuario = 'tecnico2'") === "t");

console.log("Olvidé mi contraseña");
sql(`select public._crear_usuario('olvido', 'Sara Olvido', 'tecnico', 'clave-vieja-1', null, array['${emp.INY}'::uuid])`);
const olv = await como(null, true);
await olv.goto(APP); await olv.waitForSelector("#l-u");
await olv.fill("#l-u", "Olvido "); await olv.click("#l-olvide");
prueba("el ingreso tiene «Olvidé mi contraseña» y pasa el usuario escrito", await olv.inputValue("#o-u") === "Olvido ");
await olv.click("form button[type=submit]"); await olv.waitForSelector("#o-listo");
prueba("el pedido le llega al jefe como aviso", sql("select count(*) from pedidos_clave p join usuarios u on u.id = p.usuario_id where u.usuario = 'olvido' and atendido_en is null") === "1"
  && sql("select count(*) from avisos a join usuarios u on u.id = a.usuario_id where u.usuario = 'jefe' and a.tipo = 'pedido_clave'") === "1");
await olv.click("#o-listo button"); await olv.click("#l-olvide"); await olv.fill("#o-u", "olvido"); await olv.click("form button[type=submit]"); await olv.waitForSelector("#o-listo");
prueba("pedirlo de nuevo enseguida no repite el aviso", sql("select count(*) from avisos where tipo = 'pedido_clave'") === "1");
await olv.click("#o-listo button"); await olv.click("#l-olvide"); await olv.fill("#o-u", "nadie-asi"); await olv.click("form button[type=submit]"); await olv.waitForSelector("#o-listo");
prueba("con un usuario que no existe responde igual (no revela quién tiene cuenta)", sql("select count(*) from pedidos_clave") === "1");
await jefe.goto(APP + "usuarios"); await jefe.waitForSelector("#pedidos-clave li:has-text('Sara Olvido')");
prueba("el jefe ve el pedido en Usuarios y en el menú", /Pidió contraseña/.test(await jefe.textContent("tr:has-text('Sara Olvido')"))
  && /1/.test(await jefe.textContent("nav a[href='/usuarios']")));
await jefe.click("#pedidos-clave li:has-text('Sara Olvido') button:has-text('Poner contraseña')");
await jefe.fill(".ventana input[name=clave]", "clave-olvido"); await jefe.click(".ventana button[type=submit]");
prueba("al poner la contraseña nueva el pedido queda atendido", await aviso(jefe, /Contraseña cambiada/)
  && sql("select count(*) from pedidos_clave where atendido_en is null") === "0" && await jefe.waitForSelector("#pedidos-clave", { state: "detached" }).then(() => true, () => false));
await olv.click("#o-listo button"); await olv.fill("#l-u", "olvido"); await olv.fill("#l-p", "clave-olvido"); await olv.click("form button[type=submit]");
prueba("y la persona ingresa con la contraseña nueva", await olv.waitForSelector("main h1, .op h1").then(() => true, () => false));
await olv.context().close();
const olvPc = await como("olvido");
await elegir(olvPc, "Mi cuenta", ".quien button"); await olvPc.waitForSelector("#c-mail");
await olvPc.fill("#c-mail", "Sara.Olvido@Ejemplo.com"); await olvPc.click(".ventana button[type=submit]"); await aviso(olvPc, /Preferencias guardadas/);
prueba("cada uno carga su mail en «Mi cuenta»", sql("select m.email from mails_usuarios m join usuarios u on u.id = m.usuario_id where u.usuario = 'olvido'") === "sara.olvido@ejemplo.com");
await jefe.goto(APP + "usuarios"); await jefe.waitForSelector("tr:has-text('Sara Olvido')");
prueba("el jefe ve el mail en Usuarios", await jefe.waitForSelector("tr:has-text('Sara Olvido') :text('sara.olvido@ejemplo.com')", { timeout: 8000 }).then(() => true, () => false));
await olvPc.context().close();
// El enlace que manda la función «recuperar-clave» por mail (acá se crea directo en la base)
const codigo = sql("select token from public.preparar_recuperacion('sara.olvido@ejemplo.com')");
const rec = await como(null, true);
await rec.goto(APP + "?recuperar=" + codigo + "&u=olvido"); await rec.waitForSelector("#r-nueva");
prueba("el enlace del mail abre «Contraseña nueva» para ese usuario", /olvido/.test(await rec.textContent(".ingreso-titulo")));
await rec.fill("#r-nueva", "clave-por-mail"); await rec.fill("#r-repetir", "otra-cosa"); await rec.click("form button[type=submit]");
prueba("avisa si las dos contraseñas no coinciden", /no coinciden/.test(await rec.textContent("#r-err")));
await rec.fill("#r-repetir", "clave-por-mail"); await rec.click("form button[type=submit]"); await rec.waitForSelector("#r-listo");
await rec.click("#r-listo button"); await rec.waitForSelector("#l-u");
prueba("después vuelve al ingreso, sin el código en la dirección", !/recuperar=/.test(rec.url()));
await rec.fill("#l-u", "olvido"); await rec.fill("#l-p", "clave-por-mail"); await rec.click("form button[type=submit]");
prueba("y se ingresa con la contraseña puesta desde el mail", await rec.waitForSelector("main h1, .op h1").then(() => true, () => false));
await rec.goto(APP + "?recuperar=" + codigo + "&u=olvido"); await rec.waitForSelector("#r-nueva");
await rec.fill("#r-nueva", "clave-de-nuevo"); await rec.fill("#r-repetir", "clave-de-nuevo"); await rec.click("form button[type=submit]");
prueba("el mismo enlace no sirve dos veces", await rec.waitForSelector("#r-err:has-text('venció o ya se usó')").then(() => true, () => false));
await rec.context().close();

console.log("Avisos emergentes y borrar avisos");
await jefe.goto(APP); await jefe.waitForSelector("main h1");
const idJefeAv = sql("select id from usuarios where usuario = 'jefe'");
sql(`insert into avisos (usuario_id, tipo, titulo, cuerpo, url) values ('${idJefeAv}', 'reporte_nuevo', 'Reporte de falla: PRUEBA-01', 'Pierde aceite · Lucía', '/reportes')`);
prueba("al llegar un aviso con la app abierta aparece arriba", await jefe.waitForSelector(".emergente:has-text('PRUEBA-01')", { timeout: 15000 }).then(() => true, () => false));
await jefe.click(".emergente:has-text('PRUEBA-01') .emergente-cuerpo");
prueba("tocarlo lleva a lo que avisa y se cierra", /\/reportes/.test(jefe.url()) && !(await jefe.$(".emergente:has-text('PRUEBA-01')")));
sql(`insert into avisos (usuario_id, tipo, titulo) values ('${idJefeAv}', 'maquina_parada', 'Máquina parada: PRUEBA-02')`);
await jefe.waitForSelector(".emergente.urgente:has-text('PRUEBA-02')", { timeout: 15000 });
await jefe.click(".emergente:has-text('PRUEBA-02') .emergente-cerrar");
prueba("la de máquina parada es urgente y se cierra con la ×", !(await jefe.$(".emergente:has-text('PRUEBA-02')")));
await jefe.click(".campanita"); await jefe.waitForSelector(".aviso-fila:has-text('PRUEBA-01')");
await jefe.click(".aviso-fila:has-text('PRUEBA-01') .aviso-borrar"); await aviso(jefe, /Aviso borrado/);
prueba("cada aviso se borra con la ×", sql("select count(*) from avisos where titulo like '%PRUEBA-01'") === "0" && sql("select count(*) from avisos where titulo like '%PRUEBA-02'") === "1");
const otrosAvisos = sql(`select count(*) from avisos where usuario_id <> '${idJefeAv}'`);
await jefe.click("#av-borrar-todos"); await aviso(jefe, /Avisos borrados/);
prueba("«Borrar todos» deja la campanita vacía y no toca los de los demás", sql(`select count(*) from avisos where usuario_id = '${idJefeAv}'`) === "0"
  && sql(`select count(*) from avisos where usuario_id <> '${idJefeAv}'`) === otrosAvisos && await jefe.waitForSelector(".ventana .vacio").then(() => true, () => false));
await jefe.keyboard.press("Escape");

console.log("Contratista cargado a mano, eliminar usuarios y siglas");
await jefe.goto(APP + "ordenes/nueva?equipo=" + idIny); await jefe.click("details.mas-datos summary"); await jefe.waitForSelector("select[name=contratista]");
await jefe.selectOption("select[name=contratista]", "__nuevo__");
await jefe.fill("input[name=contratista_nombre]", "Tornería López"); await jefe.fill("input[name=contratista_rubro]", "Tornería"); await jefe.fill("input[name=contratista_telefono]", "11 4000-2222");
await jefe.fill("input[name=titulo]", "Rectificar el eje del tornillo");
await jefe.click("button[type=submit]:has-text('Crear')"); await jefe.waitForURL(/\/ordenes\/[0-9a-f-]{36}$/);
prueba("orden asignada a un contratista escrito a mano (queda cargado como proveedor)", /Tornería López/.test(await jefe.textContent("main"))
  && sql("select p.rubro || '|' || p.telefono from ordenes o join proveedores p on p.id = o.contratista_id where o.titulo = 'Rectificar el eje del tornillo'") === "Tornería|11 4000-2222");
await jefe.goto(APP + "ordenes/nueva?equipo=" + idIny); await jefe.click("details.mas-datos summary"); await jefe.waitForSelector("select[name=asignado]");
const vos = await jefe.$eval("select[name=asignado]", (x) => [...x.options].map((o) => ({ v: o.value, t: o.textContent })));
prueba("el jefe se puede asignar la orden a sí mismo (aparece primero, «(vos)»)", vos[1]?.t?.includes("(vos)") && vos.filter((o) => o.t.includes("(vos)")).length === 1, JSON.stringify(vos));
await jefe.selectOption("select[name=asignado]", vos[1].v); await jefe.fill("input[name=titulo]", "Revisar el tablero del jefe");
await jefe.click("button[type=submit]:has-text('Crear')"); await jefe.waitForURL(/\/ordenes\/[0-9a-f-]{36}$/);
prueba("y la orden queda a su nombre (y figura en «Mis órdenes»)", sql("select u.usuario from ordenes o join usuarios u on u.id = o.asignado_a where o.titulo = 'Revisar el tablero del jefe'") === "jefe"
  && await jefe.goto(APP).then(() => jefe.waitForSelector("a.item:has-text('Revisar el tablero del jefe')", { timeout: 8000 })).then(() => true, () => false));
await jefe.goto(APP + "proveedores"); await jefe.waitForSelector("td:has-text('Tornería López')", { timeout: 8000 }).catch(() => {});
prueba("y aparece en Proveedores y contratistas", /Tornería López/.test(await jefe.textContent("main")) && /Bobinados Sur/.test(await jefe.textContent("main")));
await foto(jefe, "37-proveedores");
await jefe.goto(APP + "usuarios"); await jefe.waitForSelector("tr:has-text('Lucas Paz')");
prueba("un usuario activo no muestra «Eliminar»", !(await jefe.$("tr:has-text('Lucas Paz') button:has-text('Eliminar')")));
await jefe.click("tr:has-text('Lucas Paz') button:has-text('Dar de baja')"); await jefe.click(".ventana button[type=submit]"); await aviso(jefe, /dado de baja/);
await jefe.click("tr:has-text('Lucas Paz') button:has-text('Eliminar')"); await jefe.click(".ventana button[type=submit]");
prueba("dado de baja, el jefe lo elimina", await aviso(jefe, /Usuario eliminado/) && sql("select count(*) from usuarios where usuario = 'tecnico2' and not eliminado") === "0");
await jefe.waitForTimeout(500);
prueba("y ya no figura en la lista", !(await jefe.$("tr:has-text('Lucas Paz')")));
await jefe.goto(APP + "apariencia"); await jefe.click("button[role=tab]:has-text('Estados y empresas')");
// Cada empresa es una fila con su sigla, su nombre y «Guardar»
const filaEmp = (nombre) => jefe.locator(".fila").filter({ has: jefe.locator("button:text-is('Guardar')") }).filter({ has: jefe.locator(`input[value="${nombre}"]`) }).last();
await filaEmp("Inyectora de plásticos").waitFor();
prueba("la sigla de una empresa con equipos activos (INY) no se puede tocar", await filaEmp("Inyectora de plásticos").locator("input[maxlength='4']").isDisabled());
const sal = filaEmp("Salsas y aderezos");
await sal.locator("input[maxlength='4']").fill("SYA"); await sal.locator("button:text-is('Guardar')").click();
prueba("la de una empresa sin equipos activos (SAL → SYA) sí", await aviso(jefe, /Empresa guardada/) && sql("select count(*) from empresas where sigla = 'SYA'") === "1");
await foto(jefe, "38-siglas");
await sal.locator("input[maxlength='4']").fill("SAL"); await sal.locator("button:text-is('Guardar')").click(); await aviso(jefe, /Empresa guardada/);

console.log("Exportar datos");
await jefe.goto(APP + "exportar"); await jefe.waitForSelector("h1:has-text('Exportar datos')");
const [xl] = await Promise.all([jefe.waitForEvent("download", { timeout: 30000 }), jefe.click("button:has-text('Excel (.xlsx)')")]);
const rutaXl = await xl.path();
let leido = "";
try {
  leido = execFileSync("python3", ["-I", "-c", `
import openpyxl, sys, json
wb = openpyxl.load_workbook(open(sys.argv[1], "rb"), read_only=True)
eq = wb["Equipos"]; filas = list(eq.iter_rows(values_only=True)); cab = filas[0]
ot = list(wb["Órdenes"].iter_rows(values_only=True)); oc = ot[0]
print(json.dumps({"hojas": wb.sheetnames, "codigos": sorted(r[cab.index("codigo")] for r in filas[1:]),
  "duenas": sorted(set(r[cab.index("empresa_duena_id")] for r in filas[1:])), "equipo_ot": ot[1][oc.index("equipo_id")] if len(ot) > 1 else None,
  "asignado": [r[oc.index("asignado_a")] for r in ot[1:]]}))`, rutaXl], { encoding: "utf8" });
} catch (e) { leido = "ERROR " + String(e.stderr || e.message).split("\n").slice(-4).join(" "); }
const xj = (() => { try { return JSON.parse(leido); } catch { return {}; } })();
prueba("el Excel abre y tiene una hoja por tabla", Array.isArray(xj.hojas) && ["Equipos", "Órdenes", "Fichas de trabajo", "Registro de cambios", "Movimientos"].every((h) => xj.hojas.includes(h)), leido.slice(0, 300));
prueba("con los equipos por código y la empresa por sigla", xj.codigos?.includes("INY-INY-001") && xj.duenas?.includes("LIM") && !xj.duenas?.some((x) => /^[0-9a-f-]{36}$/.test(x)), xj.duenas);
prueba("y las órdenes con el equipo y el técnico por nombre", /^(INY|LIM|PIN|SAL)-/.test(xj.equipo_ot || "") && xj.asignado?.includes("Diego Ríos"), leido.slice(0, 300));
const [cz] = await Promise.all([jefe.waitForEvent("download", { timeout: 30000 }), jefe.click("button:has-text('CSV')")]);
const zipTxt = execFileSync("python3", ["-I", "-c", "import zipfile,sys; z=zipfile.ZipFile(sys.argv[1]); print('|'.join(z.namelist())); print(z.read('Equipos.csv').decode('utf-8-sig').splitlines()[0][:80])", await cz.path()], { encoding: "utf8" });
prueba("el CSV viene en un .zip, un archivo por tabla, separado con «;»", /Equipos\.csv/.test(zipTxt) && /Órdenes\.csv/.test(zipTxt) && /;/.test(zipTxt.split("\n")[1]), zipTxt.slice(0, 200));
await op.goto(APP + "exportar"); await op.waitForSelector(".op h1");
prueba("el operario no exporta", !/exportar/.test(op.url()));

console.log("Avisos");
await tec.goto(APP); await tec.waitForSelector(".campanita");
const insignia = await tec.$(".campanita .insignia");
prueba("el técnico tiene avisos sin leer en la campanita", !!insignia && Number(await insignia.textContent()) > 0);
await tec.click(".campanita"); await tec.waitForSelector(".ventana:has-text('Avisos')");
const textoAvisos = await tec.textContent(".ventana");
prueba("ve «Máquina parada» y la orden que le asignaron", /Máquina parada: INY-INY-001/.test(textoAvisos) && /Te asignaron la OT-0001/.test(textoAvisos), textoAvisos.slice(0, 300));
await foto(tec, "50-avisos");
await tec.click(".ventana .aviso-fila:has-text('Te asignaron la OT-0001') .aviso-ir"); await tec.waitForURL(/\/ordenes\//);
prueba("tocar un aviso lleva a la orden", /\/ordenes\/[0-9a-f-]{36}$/.test(tec.url()));
await tec.waitForTimeout(2500); await tec.reload(); await tec.waitForSelector(".campanita");
prueba("al abrirlos quedan leídos", !(await tec.$(".campanita .insignia")));
prueba("el operario no tiene campanita", !(await op.$(".campanita")));
await jefe.context().grantPermissions(["notifications"]);
await jefe.goto(APP); await jefe.waitForSelector(".campanita"); await jefe.click(".campanita");
// Según el navegador de prueba: deja pedir el permiso (y falla al registrarse en el servicio push, que no tiene)
// o ya lo trae bloqueado. En los dos casos la app tiene que explicar qué hacer.
await jefe.waitForSelector(".ventana button:has-text('Activar avisos en este celular'), .ventana .nota:has-text('bloqueadas')");
const bloqueadas = !!(await jefe.$(".ventana .nota:has-text('bloqueadas')"));
const jefeId = sql("select id from usuarios where usuario = 'jefe'");
let subOk = false;
if (bloqueadas) prueba("con las notificaciones bloqueadas, explica cómo habilitarlas", /Permitir/.test(await jefe.textContent(".ventana")));
else {
  const avisoPush = aviso(jefe, /servicio de notificaciones/);
  await jefe.click(".ventana button:has-text('Activar avisos en este celular')");
  subOk = await (async () => { for (let i = 0; i < 40; i++) { if (sql(`select count(*) from push_suscripciones where usuario_id = '${jefeId}'`) === "1") return true; await jefe.waitForTimeout(250); } return false; })();
  prueba("el jefe activa los avisos en su celular (el navegador de prueba no tiene servicio push: debe explicar por qué)", subOk || await avisoPush);
}
if (subOk) {
  await foto(jefe, "51-avisos-activos");
  await jefe.click(".encabezado ~ * , body", { position: { x: 5, y: 5 } }).catch(() => {});
  await jefe.keyboard.press("Escape");
  await elegir(jefe, "Cerrar sesión", ".quien button"); await jefe.waitForSelector("#l-u");
  prueba("al salir de la cuenta, el celular deja de recibir sus avisos", sql(`select count(*) from push_suscripciones where usuario_id = '${jefeId}'`) === "0");
}

console.log("Editar mis datos");
const yo = await como("jefe");
await yo.goto(APP + "usuarios"); await yo.click("button:has-text('Editar mis datos')"); await yo.waitForSelector(".ventana form");
prueba("el perfil de jefe no se puede cambiar desde ahí", (await yo.$eval(".ventana input[disabled]", (x) => x.value)) === "Gerente de mantenimiento");
await yo.fill(".ventana input[name=nombre]", "Agustín Coto T."); await yo.fill(".ventana input[name=usuario]", "agustin"); await yo.fill(".ventana input[name=telefono]", "11 6000-1234");
await yo.click(".ventana button[type=submit]");
prueba("el jefe edita su nombre, teléfono y usuario de ingreso", await aviso(yo, /Tus datos se guardaron/)
  && sql("select usuario || '|' || nombre || '|' || telefono from usuarios where perfil = 'jefe'") === "agustin|Agustín Coto T.|11 6000-1234");
const yo2 = await como(null); await yo2.goto(APP); await yo2.fill("#l-u", "agustin"); await yo2.fill("#l-p", "clave-jefe"); await yo2.click("form button[type=submit]");
prueba("y entra con el usuario nuevo y la misma contraseña", !!(await yo2.waitForSelector("main h1", { timeout: 15000 }).catch(() => null)));

console.log("Fusión con W-Main: navegación, preventivos, consultas y etiquetas viejas");
const cel = await como(null, true); await cel.goto(APP); await cel.fill("#l-u", "agustin"); await cel.fill("#l-p", "clave-jefe"); await cel.click("form button[type=submit]"); await cel.waitForSelector("main h1");
prueba("celular: barra de abajo con Inicio, Órdenes, Escanear, Fallas y Menú", (await cel.textContent(".nav-abajo")).replace(/\s+/g, "").startsWith("InicioÓrdenesEscanearFallasMenú") && !(await cel.isVisible(".menu")));
await cel.click(".nav-abajo button:has-text('Menú')"); await cel.waitForSelector(".cajon");
const cajonTxt = await cel.textContent(".cajon");
prueba("el Menú se abre por secciones, como W-Main", ["Día a día", "Equipos", "Stock y compras", "Historial", "Informes", "Ajustes", "Mi cuenta", "Cerrar sesión", "Usuarios y permisos", "Configuración", "Buscar fallas anteriores", "Historial de modificaciones", "¿Dónde está cada cosa?", "Gerente de mantenimiento"].every((t) => cajonTxt.includes(t)), cajonTxt.slice(0, 300));
await foto(cel, "60-menu-celular");
prueba("las secciones vienen plegadas y se abren al tocarlas", !(await cel.isVisible(".cajon a[href='/usuarios']"))
  && await cel.click(".cajon .plegar:has-text('Ajustes')").then(() => cel.isVisible(".cajon a[href='/usuarios']")));
await cel.click(".cajon a:has-text('Preventivos')"); await cel.waitForSelector("h1:has-text('Preventivos')");
prueba("tocar una opción cierra el menú y abre la pantalla", await cel.waitForSelector(".cajon", { state: "detached", timeout: 5000 }).then(() => true, () => false));
await cel.click(".nav-abajo a:has-text('Escanear')"); await cel.waitForSelector("h1:has-text('Escanear QR / NFC')");
prueba("el botón Escanear abre el lector", true);
await foto(cel, "61-escanear");

await yo2.goto(APP + "preventivos"); await yo2.waitForSelector("h1:has-text('Preventivos')");
await yo2.click("button:has-text('Tarea')"); await yo2.waitForSelector(".ventana form");
await yo2.selectOption(".ventana select[aria-label=Equipo]", idCom);
await yo2.fill(".ventana input[name=titulo]", "Cambio de filtro de aire"); await yo2.fill(".ventana input[name=frecuencia]", "1");
const haceDosMeses = new Date(Date.now() - 62 * 864e5).toISOString().slice(0, 10);
await yo2.fill(".ventana input[name=ultima_fecha]", haceDosMeses); await yo2.click(".ventana button[type=submit]");
prueba("el jefe carga una tarea preventiva mensual", await aviso(yo2, /Tarea agregada/));
await yo2.waitForSelector(".kpi-vencida .v:text-is('1')", { timeout: 8000 }).catch(() => {});
prueba("hecha hace dos meses: figura vencida en las tarjetas", (await yo2.textContent(".kpi-vencida .v")) === "1");
await foto(yo2, "62-preventivos");
await yo2.click(".tarea-prev button:has-text('Generar orden')"); await yo2.waitForURL(/\/ordenes\/[0-9a-f-]{36}$/);
const otPrev = yo2.url().split("/").pop();
prueba("«Generar orden» crea la orden preventiva", sql(`select tipo || '|' || titulo from ordenes where id = '${otPrev}'`) === "preventiva|Preventivo: Cambio de filtro de aire");
sql(`select public._transicion(); update ordenes set estado = 'terminada', terminada_en = now() where id = '${otPrev}';`);
prueba("al terminar la orden, la tarea queda al día", sql("select ultima_fecha = current_date from preventivos where titulo = 'Cambio de filtro de aire'") === "t");
await yo2.goto(APP + "equipos/" + idCom); await yo2.click("button[role=tab]:has-text('Preventivos')");
await yo2.waitForSelector("text=Al día", { timeout: 8000 }).catch(() => {});
prueba("la ficha del equipo muestra sus preventivos", /Cambio de filtro de aire/.test(await yo2.textContent("main")) && /Al día/.test(await yo2.textContent("main")));

await yo2.goto(APP + "fallas"); await yo2.fill("input[type=search]", "aceite");
prueba("Buscar fallas anteriores encuentra la de aceite y qué se hizo", /INY-INY-001/.test(await yo2.textContent("main")) && /Cambio de sellos/.test(await yo2.textContent("main")));
await foto(yo2, "63-buscar-fallas");
await yo2.goto(APP + "intervenciones"); await yo2.waitForSelector("main table tbody tr");
prueba("Historial de intervenciones lista las fichas", /Desarme del cilindro/.test(await yo2.textContent("main table")));
await yo2.goto(APP + "informe"); await yo2.waitForSelector("h1:has-text('Informe semanal')");
{
  // La semana de hoy, aunque la prueba corra un lunes (ese día se propone la anterior)
  const x = new Date(); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); const lunes = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
  await yo2.goto(APP + "informe?semana=" + lunes); await yo2.waitForSelector(".fallas-informe li");
  prueba("Informe semanal con sus indicadores", /Órdenes terminadas/.test(await yo2.textContent("main")) && /Gasto por empresa/.test(await yo2.textContent("main")));
  const caso = yo2.locator(".fallas-informe li", { hasText: "INY-INY-001" }).first();
  prueba("cada falla sale con su descripción y qué se hizo", (await caso.locator("textarea").first().inputValue()).length > 5, await caso.textContent());
  await caso.locator("textarea").first().fill("Perdía aceite por el cilindro de cierre");
  await yo2.fill("textarea[placeholder^='Lo más importante']", "Semana con una sola parada importante."); await yo2.press("textarea[placeholder^='Lo más importante']", "Tab");
  prueba("lo que corrige el jefe se guarda solo", !!(await yo2.waitForSelector("text=Cambios guardados", { timeout: 8000 }).catch(() => null)) && sql("select textos::text like '%Perdía aceite por el cilindro%' from informes_semanales") === "t");
  await yo2.reload(); await yo2.waitForSelector(".fallas-informe li");
  prueba("y sigue al volver a entrar", (await yo2.inputValue("textarea[placeholder^='Lo más importante']")) === "Semana con una sola parada importante.");
  await foto(yo2, "64-informe");
  await yo2.click("button:has-text('Programar el envío')"); await yo2.waitForSelector(".ventana form");
  await yo2.fill(".ventana textarea[name=mails]", "gerencia@ejemplo.com"); await foto(yo2, "64b-programar-informe");
  await yo2.click(".ventana button[type=submit]");
  prueba("se programa el envío con día y hora", !!(await yo2.waitForSelector(".envio[data-estado=programado] h2:has-text('Se envía el')", { timeout: 8000 }).catch(() => null)) && sql("select enviar_en > now() and contenido::text like '%Perdía aceite por el cilindro%' from informes_semanales") === "t");
  await yo2.click("button:has-text('Volver a revisar')"); await yo2.waitForSelector(".envio[data-estado=borrador]");
  await yo2.click("button:has-text('Programar el envío')"); await yo2.click(".ventana label:has-text('Enviarlo ahora')"); await yo2.click(".ventana button[type=submit]");
  prueba("«Enviarlo ahora» lo deja enviado", !!(await yo2.waitForSelector(".envio h2:has-text('Enviado el')", { timeout: 8000 }).catch(() => null)));
}
await yo2.goto(APP + "resumen"); await yo2.waitForSelector("h1:has-text('Resumen para Dirección')");
prueba("Resumen para Dirección", /Lo más urgente/.test(await yo2.textContent("main")));
await yo2.goto(APP + "manuales"); await yo2.waitForSelector("h1:has-text('Manuales')");
prueba("Manuales reúne los documentos de todos los equipos", /Manual de operación/.test(await yo2.textContent("main")) && /Manual compresor GA22/.test(await yo2.textContent("main")));
await yo2.click(".encabezado button:has-text('Cargar manual')"); await yo2.waitForSelector(".ventana form");
await yo2.selectOption(".ventana select[aria-label=Equipo]", idIny);
await yo2.setInputFiles(".ventana input[type=file]", [{ name: "Plano electrico.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 a") }, { name: "Manual inyectora.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 b") }]);
await yo2.click(".ventana button[type=submit]");
prueba("desde Manuales se cargan varios a la vez eligiendo el equipo", await aviso(yo2, /2 documentos cargados/)
  && sql("select count(*) from documentos d join equipos e on e.id = d.equipo_id where e.codigo = 'INY-INY-001' and d.nombre in ('Plano electrico', 'Manual inyectora')") === "2");
await yo2.goto(APP + "ayuda"); await yo2.waitForSelector("h1:has-text('¿Dónde está cada cosa?')");
prueba("«¿Dónde está cada cosa?»", (await yo2.$$("details.ayuda")).length >= 8);
await yo2.goto(APP + "#INY-INY-001"); await yo2.waitForURL(/\/equipos\/[0-9a-f-]{36}/, { timeout: 15000 }).catch(() => {});
prueba("una etiqueta vieja de W-Main (dirección#código) abre el equipo en la app nueva", yo2.url().endsWith("/equipos/" + idIny), yo2.url());

console.log("Indicadores de mantenimiento");
await yo2.goto(APP + "indicadores"); await yo2.waitForSelector("h1:has-text('Indicadores de mantenimiento')");
prueba("están los 8 indicadores del artículo y el cumplimiento del preventivo", (await yo2.$$(".kpi.ind")).length === 9);
const textoInd = await yo2.textContent("main");
prueba("con sus nombres y referencias", ["MTBF", "MTTR", "Disponibilidad", "Confiabilidad", "Backlog", "CMF", "CPMV", "Distribución por tipo", "más de 90 %", "hasta 20 %"].every((x) => textoInd.includes(x)));
prueba("la falla con máquina parada cuenta para el MTBF y el MTTR", !/Sin fallas/.test(await yo2.textContent(".kpi.ind[data-ind='1'] .v")) && /h$/.test((await yo2.textContent(".kpi.ind[data-ind='2'] .v")).trim()));
prueba("la tabla por equipo muestra INY-INY-001 con su disponibilidad", /INY-INY-001/.test(await yo2.textContent(".panel:has(h2:text-is('Por equipo')) .tabla-ind")) && /%/.test(await yo2.textContent(".panel:has(h2:text-is('Por equipo')) .tabla-ind tbody tr:first-child")));
prueba("avisa qué datos faltan para que sean exactos", /sin valor de reposición/.test(await yo2.textContent("main")) && /Falta la facturación/.test(await yo2.textContent("main")));
prueba("se ve la evolución mes a mes, con 6 gráficos de 12 meses", (await yo2.$$(".evo svg")).length === 6 && (await yo2.$$eval(".evolucion tbody tr", (l) => l.length)) === 12);
prueba("el mes en curso muestra la falla con parada", Number(await yo2.textContent(".evolucion tbody tr:last-child td:nth-child(3)")) >= 1);
await yo2.hover(".evo[data-evo='fallas'] svg", { position: { x: 200, y: 60 } });
prueba("al pasar el mouse se ve el valor del mes", !!(await yo2.waitForSelector(".evo[data-evo='fallas'] .evo-globo", { timeout: 3000 }).catch(() => null)));
await foto(yo2, "70-indicadores");
const MES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const ahora = new Date(), mesTxt = MES[ahora.getMonth()] + " " + ahora.getFullYear(), mesIso = ahora.getFullYear() + "-" + String(ahora.getMonth() + 1).padStart(2, "0") + "-01";
await yo2.fill(`input[aria-label="Facturación INY ${mesTxt}"]`, "5.000.000");
await yo2.click("button:has-text('Guardar facturación')");
prueba("el jefe carga la facturación del mes", await aviso(yo2, /Facturación guardada/) && sql(`select monto::int from facturacion f join empresas e on e.id = f.empresa_id where e.sigla = 'INY' and mes = '${mesIso}'`) === "5000000");
await yo2.selectOption("select[aria-label=Empresa]", { label: (await yo2.$eval("select[aria-label=Empresa] option:nth-child(2)", (o) => o.textContent)) });
await yo2.waitForFunction(() => /%/.test(document.querySelector(".kpi.ind[data-ind='6'] .v")?.textContent || ""), null, { timeout: 8000 }).catch(() => {});
prueba("y el CMF se calcula (costo ÷ facturación)", /%/.test(await yo2.textContent(".kpi.ind[data-ind='6'] .v")), await yo2.textContent(".kpi.ind[data-ind='6']"));
await yo2.selectOption("select[aria-label=Empresa]", "");
await yo2.fill("input[name=kpi_horas_semana]", "90"); await yo2.click("button:has-text('Guardar parámetros')");
prueba("el jefe cambia las horas de operación generales", await aviso(yo2, /Parámetros guardados/) && sql("select valor from config where clave = 'kpi_horas_semana'") === "90");
await yo2.goto(APP + `equipos/${idIny}/editar`); await yo2.waitForSelector("input[name=valor_reposicion]");
await yo2.fill("input[name=valor_reposicion]", "25.000.000"); await yo2.fill("input[name=horas_semana]", "120");
await yo2.click("button[type=submit]:has-text('Guardar ficha')");
prueba("en la ficha del equipo se cargan sus horas de operación y su valor de reposición", await aviso(yo2, /Ficha guardada/)
  && sql(`select horas_semana::int || '|' || valor_reposicion::bigint from equipos where id = '${idIny}'`) === "120|25000000");
await yo2.waitForSelector(".ind-equipo", { timeout: 8000 }).catch(() => {});
prueba("la ficha muestra sus indicadores de los últimos 12 meses", /Disponibilidad/.test(await yo2.textContent(".ind-equipo")) && /CPMV/.test(await yo2.textContent(".ind-equipo")));
const otAbierta = sql("select id from ordenes where estado in ('abierta','asignada','en_curso','esperando_repuesto') order by numero limit 1");
await yo2.goto(APP + "ordenes/" + otAbierta); await yo2.click("button:has-text('Editar / asignar')");
await yo2.fill(".ventana input[name=horas_estimadas]", "6,5"); await yo2.click(".ventana button[type=submit]");
prueba("cada orden puede llevar sus horas estimadas (para el backlog)", await aviso(yo2, /Orden guardada/) && sql(`select horas_estimadas from ordenes where id = '${otAbierta}'`) === "6.50");
await enc.goto(APP + "indicadores"); await enc.waitForSelector("h1:has-text('Indicadores de mantenimiento')");
prueba("el encargado ve los indicadores, sin la facturación", (await enc.$$(".kpi.ind")).length === 8 && !(await enc.$("button:has-text('Guardar facturación')")) && !(await enc.$("button:has-text('Guardar parámetros')")));
await dir.goto(APP + "indicadores"); await dir.waitForSelector("h1:has-text('Indicadores de mantenimiento')");
prueba("dirección ve los 9 y la facturación, sin poder cambiarla", (await dir.$$(".kpi.ind")).length === 9 && /Facturación mensual/.test(await dir.textContent("main")) && !(await dir.$("button:has-text('Guardar facturación')")));
await tec.goto(APP + "indicadores"); await tec.waitForSelector("main h1");
prueba("el técnico no entra a los indicadores", !(await tec.$("h1:has-text('Indicadores de mantenimiento')")));
await cel.goto(APP + "indicadores"); await cel.waitForSelector("h1:has-text('Indicadores de mantenimiento')");
prueba("en el celular entra sin correrse de costado", await cel.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
await foto(cel, "71-indicadores-celular");

console.log("Gestión: checklists, órdenes automáticas, stock, programación, fallas, turno, plantillas, vencimientos y bloqueo");
const tecId = sql("select id from usuarios where usuario = 'tecnico'");
sql(`insert into equipos (empresa_duena_id, empresa_ubicacion_id, tipo, nombre, criticidad, codigo, numero) values ('${emp.INY}', '${emp.INY}', 'COM', 'Compresor de prueba de gestión', 'media', 'x', 0)`);
const idG = sql("select id from equipos where nombre = 'Compresor de prueba de gestión'"), codG = sql(`select codigo from equipos where id = '${idG}'`);
await yo2.goto(APP + "equipos/" + idG); await yo2.waitForSelector("button:has-text('Cargar procedimiento')");
await yo2.click("button:has-text('Cargar procedimiento')"); await yo2.fill(".ventana input[aria-label='Punto de corte 1']", "Tablero TG-3, llave Q5");
await yo2.fill(".ventana input[aria-label='Verificación 1']", "Multímetro en bornes del motor"); await yo2.fill(".ventana input[name=epp]", "Guantes dieléctricos");
await yo2.click(".ventana button[type=submit]");
prueba("el jefe carga el procedimiento de bloqueo de energías del equipo", await aviso(yo2, /Procedimiento de bloqueo guardado/) && /TG-3/.test(sql(`select bloqueo::text from equipos where id = '${idG}'`)));
await yo2.goto(APP + "preventivos"); await yo2.click(".encabezado button:has-text('Tarea')"); await yo2.waitForSelector(".ventana select[aria-label=Equipo]");
await yo2.selectOption(".ventana select[aria-label=Equipo]", idG);
await yo2.fill(".ventana input[name=titulo]", "Service mensual del compresor"); await yo2.fill(".ventana input[name=frecuencia]", "1");
await yo2.fill(".ventana input[name=ultima_fecha]", "2026-01-05");
await yo2.click(".ventana button:has-text('+ Punto para tildar')"); await yo2.fill(".ventana input[aria-label='Paso 1']", "Ajustar correas");
await yo2.click(".ventana button:has-text('+ Medición')"); await yo2.fill(".ventana input[aria-label='Paso 2']", "Presión de aceite");
await yo2.fill(".ventana input[aria-label='Unidad del paso 2']", "bar"); await yo2.fill(".ventana input[aria-label='Mínimo del paso 2']", "2"); await yo2.fill(".ventana input[aria-label='Máximo del paso 2']", "4");
await yo2.selectOption(".ventana select[name=asignado]", tecId); await yo2.fill(".ventana input[name=horas_estimadas]", "1,5");
await foto(yo2, "80-tarea-con-checklist");
await yo2.click(".ventana button[type=submit]");
const prevG = sql("select id from preventivos where titulo = 'Service mensual del compresor'");
prueba("la tarea preventiva lleva su checklist (tildar y medir con rango) y sus horas", await aviso(yo2, /Tarea agregada/) && sql(`select jsonb_array_length(pasos) || '|' || horas_estimadas from preventivos where id = '${prevG}'`) === "2|1.50");
await yo2.click("button:has-text('Generar ahora')");
prueba("«Generar ahora» crea las órdenes de lo próximo y vencido", await aviso(yo2, /generada/) && sql(`select horas_estimadas || '|' || asignado_a from ordenes where preventivo_id = '${prevG}'`) === `1.50|${tecId}`);
const otG = sql(`select id from ordenes where preventivo_id = '${prevG}'`);
await tec.goto(APP + "ordenes/" + otG); await tec.waitForSelector(".aviso-bloqueo");
prueba("la orden muestra el bloqueo de energías antes de empezar y el checklist pendiente", /TG-3/.test(await tec.textContent(".aviso-bloqueo")) && /Presión de aceite/.test(await tec.textContent(".checklist-orden")));
await tec.goto(APP + `ordenes/${otG}/ficha?cierre=1`); await tec.waitForSelector(".checklist");
await tec.fill("textarea[name=trabajo]", "Service completo");
prueba("sin fichas anteriores, el cierre pide el trabajo realizado", !!(await tec.$("textarea[name=trabajo][required]")));
await tec.click("button:has-text('Terminar la orden')");
prueba("sin confirmar el bloqueo no deja cargar la ficha", await aviso(tec, /Confirmá que hiciste el bloqueo/));
await tec.check("input[name=bloqueo]"); await tec.click("button:has-text('Terminar la orden')");
prueba("sin completar el checklist tampoco", await aviso(tec, /Falta completar el checklist: Ajustar correas/));
await tec.click("[role=group][aria-label='Ajustar correas'] button:has-text('Bien')");
await tec.fill("input[aria-label='Valor de Presión de aceite']", "5,2");
prueba("una medición fuera de rango se marca en el momento", /Fuera de rango/.test(await tec.textContent(".checklist li.mal")));
await foto(tec, "81-checklist-celular");
await tec.click("button:has-text('Terminar la orden')");
prueba("también en un equipo que no es crítico pide la firma del responsable del área", await aviso(tec, /(Escribí el nombre|Falta la firma) del responsable del área/));
await firmar(tec, "Responsable de compresores");
await tec.click("button:has-text('Terminar la orden')"); await tec.waitForURL(new RegExp(`/ordenes/${otG}$`), { timeout: 15000 }).catch(() => {});
prueba("al terminar, se guardan las mediciones y la confirmación del bloqueo", sql(`select count(*) from mediciones where orden_id = '${otG}'`) === "2" && sql(`select bloqueo_verificado from fichas where orden_id = '${otG}' and es_cierre`) === "t");
const otAl = sql(`select alarma_orden_id from mediciones where orden_id = '${otG}' and fuera_rango`);
prueba("la presión fuera de rango generó sola una orden correctiva", sql(`select tipo || '|' || titulo from ordenes where id = '${otAl}'`) === "correctiva|Medición fuera de rango: Presión de aceite");
prueba("y la tarea quedó al día", sql(`select ultima_fecha = current_date from preventivos where id = '${prevG}'`) === "t");

await yo2.goto(APP + "stock"); await yo2.click(".encabezado button:has-text('Repuesto')"); await yo2.waitForSelector(".ventana input[name=nombre]");
await yo2.fill(".ventana input[name=codigo]", "FIL-ACE"); await yo2.fill(".ventana input[name=nombre]", "Filtro de aceite del compresor");
await yo2.fill(".ventana input[name=minimo]", "1"); await yo2.fill(".ventana input[name=punto_pedido]", "2"); await yo2.fill(".ventana input[name=inicial]", "3"); await yo2.fill(".ventana input[name=costo]", "18.500");
await yo2.click(".ventana button[type=submit]");
const repG = sql("select id from repuestos where codigo = 'FIL-ACE'");
prueba("el jefe carga un repuesto con su stock inicial", await aviso(yo2, /Repuesto cargado/) && sql(`select stock::int || '|' || costo_unitario::int from repuestos where id = '${repG}'`) === "3|18500");
await yo2.goto(APP + "ordenes/" + otAl); await yo2.click("button:has-text('Usar del stock')"); await yo2.waitForSelector(".ventana select[aria-label=Repuesto]");
await yo2.selectOption(".ventana select[aria-label=Repuesto]", repG); await yo2.fill(".ventana input[name=cantidad]", "2"); await yo2.click(".ventana button[type=submit]");
prueba("en la orden se usa del stock: se descuenta y suma el costo a la orden", await aviso(yo2, /descontado del stock/)
  && sql(`select stock::int from repuestos where id = '${repG}'`) === "1" && sql(`select (cantidad * costo_unitario)::int from costos_orden where orden_id = '${otAl}'`) === "37000");
await yo2.goto(APP + "stock"); await yo2.waitForSelector("tr[data-repuesto='FIL-ACE']");
prueba("queda marcado para pedir", /Debajo del mínimo|Pedir/.test(await yo2.textContent("tr[data-repuesto='FIL-ACE']")));
await yo2.click("tr[data-repuesto='FIL-ACE'] button:has-text('Pedir')"); await yo2.click(".ventana button[type=submit]");
prueba("se pide la reposición con un toque (el del jefe queda aprobado)", await aviso(yo2, /Pedido de compra generado/) && sql(`select estado from pedidos_compra where repuesto_id = '${repG}'`) === "aprobado");
await yo2.goto(APP + "compras"); await yo2.click("button[role=tab]:has-text('Aprobados')");
await yo2.click("tr:has-text('Reposición de stock') button:has-text('Llegó')", { timeout: 8000 }).catch(() => {});
await yo2.click(".ventana button[type=submit]").catch(() => {});
await yo2.waitForTimeout(1500);
prueba("al registrar que llegó, entra al stock", sql(`select stock::int from repuestos where id = '${repG}'`) === "4", sql(`select stock from repuestos where id = '${repG}'`));
await foto(yo2, "82-stock");

await yo2.goto(APP + "programacion"); await yo2.waitForSelector("h1:has-text('Programación semanal')");
const sinProg = Number(sql("select count(*) from ordenes where estado in ('abierta','asignada','esperando_repuesto','en_curso') and contratista_id is null and (programada is null or programada < current_date)"));
await yo2.click("button:has-text('Programar automáticamente')"); await yo2.click(".ventana button:has-text('Programar')");
const prog = Number(sql("select count(*) from ordenes where programada >= current_date"));
prueba("«Programar automáticamente» reparte las órdenes en la semana", await aviso(yo2, /programada/) && prog > 0 && prog <= sinProg, `${prog} de ${sinProg}`);
await yo2.waitForSelector(".tarea-dia", { timeout: 8000 }).catch(() => {});
prueba("y se ven en la grilla por técnico y día", (await yo2.$$(".tarea-dia")).length > 0 || new Date().getDay() === 6 || new Date().getDay() === 0);
await foto(yo2, "83-programacion");

const tipoIny = sql("select t.nombre from tipos_equipo t join equipos e on e.tipo = t.sigla where e.codigo = 'INY-INY-001'");
await yo2.goto(APP + "preventivos/plantillas"); await yo2.waitForSelector("h1:has-text('Plantillas por tipo de equipo')");
await yo2.click(`.plantilla-tipo:has-text('${tipoIny}') button:has-text('Checklist de turno')`);
await yo2.click(".ventana button:has-text('+ Punto para tildar')"); await yo2.fill(".ventana input[aria-label='Paso 1']", "Sin pérdidas de aceite debajo de la máquina");
await yo2.click(".ventana button[type=submit]");
prueba("el jefe arma el checklist de inicio de turno del tipo de equipo", await aviso(yo2, /Checklist de turno guardado/));
await yo2.click(".plantilla-tipo:has-text('Compresor') button:has-text('Tarea')"); await yo2.waitForSelector(".ventana input[name=titulo]");
await yo2.fill(".ventana input[name=titulo]", "Purgar condensado"); await yo2.fill(".ventana input[name=frecuencia]", "1");
await yo2.click(".ventana button[type=submit]"); await aviso(yo2, /Plantilla creada/);
await yo2.click(".plantilla-tipo:has-text('Compresor') .item:has-text('Purgar condensado') button:has-text('Aplicar')"); await yo2.click(".ventana button:has-text('Aplicar')");
const nCom = sql("select count(*) from equipos where tipo = 'COM' and estado <> 'baja'");
prueba("una plantilla se aplica a todos los compresores", await aviso(yo2, /Tarea sumada/) && sql("select count(*) from preventivos p join plantillas_preventivo t on t.id = p.plantilla_id where t.titulo = 'Purgar condensado'") === nCom);

const hIny = Number(sql("select coalesce(horometro, 0) from equipos where codigo = 'INY-INY-001'"));
await op.goto(APP + "e/INY-INY-001"); await op.waitForSelector(".turno-boton");
await op.click(".turno-boton"); await op.waitForSelector("h1:has-text('Checklist de inicio de turno')");
await op.click("[role=group][aria-label='Sin pérdidas de aceite debajo de la máquina'] button:has-text('Con problema')");
await op.fill("input[aria-label='Comentario de Sin pérdidas de aceite debajo de la máquina']", "Charco chico");
await op.fill("input[aria-label=Horómetro]", String(hIny + 8));
await foto(op, "84-turno-operario");
await op.click("button:has-text('Enviar checklist')"); await op.waitForSelector(".listo", { timeout: 10000 }).catch(() => {});
prueba("el operario hace el checklist de turno: el problema llega como reporte", /recibió el aviso/.test(await op.textContent("body"))
  && sql("select count(*) from reportes_falla where texto like 'Control con problema: Sin pérdidas de aceite%' and estado = 'nuevo'") === "1");
prueba("y carga el horómetro", Number(sql("select horometro from equipos where codigo = 'INY-INY-001'")) === hIny + 8);
await op.goto(APP + "reportar/" + idIny); await op.waitForSelector(".placa");
prueba("al volver, figura que ya lo hizo hoy", await op.waitForFunction(() => /Checklist de inicio de turno hecho hoy/.test(document.body.textContent || ""), null, { timeout: 10000 }).then(() => true, () => false));

for (let i = 0; i < 3; i++) sql(`insert into ordenes (equipo_id, titulo, tipo, numero) values ('${idG}', 'Corte de correa ${i}', 'correctiva', (select max(numero) + 1 from ordenes))`);
const cierreCorr = sql("select f.id from fichas f join ordenes o on o.id = f.orden_id where f.es_cierre and o.tipo = 'correctiva' limit 1");
if (cierreCorr) sql(`update fichas set prevenible = 'si' where id = '${cierreCorr}'`);
await yo2.goto(APP + "analisis"); await yo2.waitForSelector("h1:has-text('Análisis de fallas')");
await yo2.waitForFunction((c) => (document.querySelector("#repetidas")?.textContent || "").includes(c), codG, { timeout: 10000 }).catch(() => {});
prueba("Análisis de fallas muestra el equipo con fallas repetidas", (await yo2.textContent("#repetidas")).includes(codG));
await yo2.click(`#repetidas .item:has-text('${codG}') button:has-text('Analizar causa')`); await yo2.waitForSelector(".ventana input[name=problema]");
await yo2.fill(".ventana input[aria-label='Por qué 1']", "La correa se recalienta"); await yo2.fill(".ventana input[aria-label='Por qué 2']", "Está desalineada");
await yo2.fill(".ventana input[name=causa_raiz]", "Base del motor floja"); await yo2.fill(".ventana textarea[name=accion]", "Fijar la base y sumar control de alineación");
await yo2.click(".ventana button[type=submit]");
prueba("se carga el análisis de causa raíz con los 5 porqués", await aviso(yo2, /Análisis guardado/) && sql(`select causa_raiz || '|' || jsonb_array_length(porques) from analisis_falla where equipo_id = '${idG}'`) === "Base del motor floja|2");
if (cierreCorr) {
  await yo2.click("#sugerencias button:has-text('Crear tarea preventiva')"); await yo2.waitForSelector(".ventana input[name=titulo]");
  await yo2.click(".ventana button[type=submit]");
  prueba("una correctiva que «se podía prevenir» se convierte en tarea preventiva", await aviso(yo2, /Tarea agregada/)
    && sql(`select count(*) from analisis_falla where orden_id = (select orden_id from fichas where id = '${cierreCorr}') and preventivo_id is not null`) === "1");
}
await foto(yo2, "85-analisis");

await yo2.goto(APP + "vencimientos"); await yo2.click(".encabezado button:has-text('Vencimiento')"); await yo2.waitForSelector(".ventana input[name=descripcion]");
await yo2.fill(".ventana input[name=descripcion]", "Medición de puesta a tierra planta 1"); await yo2.selectOption(".ventana select[name=categoria]", "puesta_tierra");
await yo2.fill(".ventana input[name=vence]", "2026-01-10");
await yo2.setInputFiles(".ventana input[type=file]", { name: "protocolo.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 pat") });
await yo2.click(".ventana button[type=submit]");
prueba("el jefe carga un vencimiento legal con su certificado", await aviso(yo2, /Vencimiento guardado/) && sql("select certificado_ruta is not null from vencimientos where categoria = 'puesta_tierra'") === "t");
prueba("y figura vencido", /Vencido/.test(await yo2.textContent(".lista")));
await yo2.click(".item:has-text('puesta a tierra') button:has-text('Renovar')"); await yo2.click(".ventana button[type=submit]");
prueba("al renovarlo, el próximo vencimiento se calcula solo (cada 12 meses)", await aviso(yo2, /Renovación registrada/) && sql("select vence > current_date + 300 from vencimientos where categoria = 'puesta_tierra'") === "t");
await foto(yo2, "86-vencimientos");

await yo2.goto(APP); await yo2.waitForSelector("h2:has-text('Para anticiparse')");
prueba("el inicio muestra las alertas para anticiparse", /Repuestos para pedir/.test(await yo2.textContent("main")));
await enc.goto(APP + "stock"); await enc.waitForSelector("h1:has-text('Stock de repuestos')");
prueba("el encargado maneja el stock", !!(await enc.$("tr[data-repuesto='FIL-ACE'] button:has-text('Ingreso')")));
await tec.goto(APP + "stock"); await tec.waitForSelector("h1:has-text('Stock de repuestos')");
prueba("el técnico lo ve, sin cambiarlo", !(await tec.$("button:has-text('Ingreso')")));
await tec.goto(APP + "programacion"); await tec.waitForSelector("h1:has-text('Mi semana')");
prueba("el técnico ve su semana", !(await tec.$("button:has-text('Programar automáticamente')")));
await dir.goto(APP + "analisis"); await dir.waitForSelector("h1:has-text('Análisis de fallas')");
prueba("dirección ve el análisis de fallas", !(await dir.$("button:has-text('Analizar causa')")));
for (const ruta of ["stock", "programacion", "analisis", "vencimientos", "preventivos/plantillas"]) {
  await cel.goto(APP + ruta); await cel.waitForSelector("main h1");
  prueba(`en el celular, ${ruta} entra sin correrse de costado`, await cel.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
}

console.log("Orden mal cerrada: reabrir y eliminar");
await yo2.goto(APP + "ordenes/nueva?equipo=" + idIny); await yo2.fill("input[name=titulo]", "Orden cargada por error");
await yo2.click("button[type=submit]:has-text('Crear')"); await yo2.waitForURL(/\/ordenes\/[0-9a-f-]{36}$/);
const otMal = yo2.url().split("/").pop(), numMal = sql(`select numero from ordenes where id = '${otMal}'`), otMalTxt = "OT-" + numMal.padStart(4, "0");
await yo2.goto(APP + `ordenes/${otMal}/ficha`); await yo2.fill("textarea[name=trabajo]", "Revisión equivocada"); await yo2.fill("input[name=horas]", "1");
if (await yo2.$("input[name=bloqueo]")) await yo2.check("input[name=bloqueo]");
await yo2.click("button:has-text('Guardar ficha')"); await yo2.waitForURL(/\/ordenes\/[0-9a-f-]{36}$/);
await yo2.goto(APP + `ordenes/${otMal}/ficha?cierre=1`); await yo2.waitForSelector("canvas.firma");
prueba("en el cierre, el jefe elige el tipo de mantenimiento que se hizo", (await yo2.inputValue("select[name=tipo_ot]")) === "correctiva");
await yo2.selectOption("select[name=tipo_ot]", "mejora");
await firmar(yo2, "Responsable equivocado");
await yo2.click("button:has-text('Terminar la orden')"); await yo2.waitForURL(new RegExp(`/ordenes/${otMal}$`));
prueba("(preparación: la orden quedó cerrada con firma)", sql(`select estado from ordenes where id = '${otMal}'`) === "verificada");
prueba("y la orden queda con el tipo corregido", sql(`select tipo from ordenes where id = '${otMal}'`) === "mejora");
await elegir(yo2, "Reabrir"); await yo2.fill(".ventana input[name=motivo]", "Se firmó la orden equivocada"); await yo2.click(".ventana button[type=submit]");
prueba("el jefe reabre una orden mal cerrada, con el motivo", await aviso(yo2, /Orden reabierta/) && sql(`select estado from ordenes where id = '${otMal}'`) === "en_curso"
  && sql(`select count(*) from fichas where orden_id = '${otMal}' and es_cierre`) === "0" && /Cierre anulado el .*Se firmó la orden equivocada/.test(await yo2.textContent("main")));
await elegir(yo2, "Eliminar"); await yo2.waitForSelector(".ventana input[name=numero]");
prueba("eliminar explica qué se borra y que no se puede deshacer", /No se puede deshacer/.test(await yo2.textContent(".ventana")) && /2 fichas/.test(await yo2.textContent(".ventana")), await yo2.textContent(".ventana"));
await yo2.fill(".ventana input[name=numero]", "OT-9999"); await yo2.click(".ventana button[type=submit]");
prueba("con otro número no la elimina", await aviso(yo2, /Escribí el número de la orden/) && sql(`select count(*) from ordenes where id = '${otMal}'`) === "1");
await yo2.fill(".ventana input[name=numero]", otMalTxt); await yo2.click(".ventana button[type=submit]");
await yo2.waitForURL(/\/ordenes$/, { timeout: 15000 }).catch(() => {});
prueba("con el número correcto la elimina con sus fichas y vuelve a la lista", sql(`select count(*) from ordenes where id = '${otMal}'`) === "0"
  && sql(`select count(*) from fichas where orden_id = '${otMal}'`) === "0" && /\/ordenes$/.test(yo2.url()), yo2.url());
await tec.goto(APP + "ordenes/" + idOt); await tec.waitForSelector("h1");
prueba("el técnico no ve «Eliminar» ni «Reabrir»", !(await tec.$("main button:has-text('Más acciones')")));

console.log("Borrar intervenciones del historial (autoriza el jefe)");
await tec.goto(APP + "intervenciones"); await tec.waitForSelector("tr:has-text('Limpieza del intercambiador')");
await tec.click("tr:has-text('Limpieza del intercambiador') button:has-text('Pedir borrar')");
await tec.fill(".ventana input[name=motivo]", "La cargué en la orden equivocada"); await tec.click(".ventana button[type=submit]");
prueba("el técnico pide borrar una intervención", await aviso(tec, /Pedido enviado/) && !!(await tec.waitForSelector("tr:has-text('Limpieza del intercambiador') .pastilla:has-text('Borrado pedido')", { timeout: 8000 }).catch(() => null)));
prueba("y la intervención sigue hasta que la autoricen", sql("select count(*) from fichas where trabajo = 'Limpieza del intercambiador'") === "1");
await yo2.goto(APP + "intervenciones"); await yo2.waitForSelector(".pedidos-borrado .item:has-text('La cargué en la orden equivocada')");
await foto(yo2, "90-pedido-borrado");
await yo2.click(".pedidos-borrado .item:has-text('La cargué en la orden equivocada') button:has-text('Autorizar y borrar')"); await yo2.click(".ventana button[type=submit]");
prueba("el jefe autoriza y se borra del historial", await aviso(yo2, /Intervención borrada/) && sql("select count(*) from fichas where trabajo = 'Limpieza del intercambiador'") === "0");
await yo2.waitForSelector("tr:has-text('Cambio de sellos y prueba en vacío') button:has-text('Borrar')");
prueba("el jefe tiene «Borrar» directo en cada intervención", true);
await dir.goto(APP + "intervenciones"); await dir.waitForSelector("h1:has-text('Historial de intervenciones')");
prueba("dirección no ve botones para borrar", !(await dir.$("main table button:has-text('Borrar'), main table button:has-text('Pedir borrar')")));

console.log("Navegación: buscador, «Nuevo», secciones y tablas en el celular");
await yo2.goto(APP); await yo2.waitForSelector("main h1"); await yo2.keyboard.press("Control+k"); await yo2.waitForSelector(".buscador input");
await yo2.fill(".buscador input", "iny-iny-001"); await yo2.waitForSelector(".buscador [role=option]:has-text('INY-INY-001')");
await yo2.keyboard.press("Enter");
prueba("Ctrl+K busca un equipo y Enter abre su ficha", await yo2.waitForURL(new RegExp("/equipos/" + idIny), { timeout: 8000 }).then(() => true, () => false), yo2.url());
prueba("en la ficha, el menú marca «Equipos» y abre su sección", !!(await yo2.waitForSelector("nav.menu .abierta a.activo[href='/equipos']", { timeout: 5000 }).catch(() => null)));
await yo2.click(".abrir-buscador"); await yo2.fill(".buscador input", "auditoria");
prueba("encuentra pantallas por otras palabras y sin acentos", !!(await yo2.waitForSelector(".buscador [role=option]:has-text('Historial de modificaciones')", { timeout: 5000 }).catch(() => null)));
await yo2.keyboard.press("Escape"); await yo2.waitForSelector(".buscador", { state: "detached" });
await elegir(yo2, "Orden de trabajo", ".barra .nuevo"); prueba("«Nuevo → Orden de trabajo» abre el alta", await yo2.waitForSelector("h1:has-text('Nueva orden de trabajo')", { timeout: 5000 }).then(() => true, () => false));
await yo2.goto(APP); await yo2.click("nav.menu .plegar:has-text('Informes')"); await yo2.reload();
prueba("el menú recuerda las secciones que cada uno dejó abiertas", !!(await yo2.waitForSelector("nav.menu a[href='/informe']", { timeout: 8000 }).catch(() => null)));
await cel.goto(APP + "equipos"); await cel.waitForSelector("td[data-col='Código']");
prueba("en el celular la tabla se ve como fichas, sin cortarse", await cel.evaluate(() => { const t = document.querySelector(".tabla"); return t.scrollWidth <= t.clientWidth + 1 && document.documentElement.scrollWidth <= innerWidth + 1; }));
await cel.goto(APP); await cel.waitForSelector(".op h1, main h1"); prueba("el técnico no ve «Nuevo → Orden de trabajo»", await tec.goto(APP).then(() => tec.click(".barra .nuevo")).then(async () => !/Orden de trabajo/.test(await tec.textContent("[role=menu]"))));

console.log("Proyectos: averiguaciones, presupuesto y presentación");
{
  const p = yo2, guardar = async () => { await p.click(".ventana button[type=submit]"); await p.waitForSelector(".ventana", { state: "detached", timeout: 15000 }); };
  await p.goto(APP + "proyectos"); await p.click("button:has-text('Parque de paneles solares')"); await p.fill(".ventana textarea[name=objetivo]", "Bajar el gasto de energía de la planta"); await guardar();
  await p.waitForURL(/\/proyectos\/[0-9a-f-]{36}$/); prueba("se crea un proyecto desde las sugerencias", /Parque de paneles solares/.test(await p.textContent("h1")));
  const url = p.url();
  await p.click("button:has-text('Cargar averiguación')"); await p.fill("[name=titulo]", "Oferta de paneles"); await p.fill("[name=detalle]", "Entregan en 30 días, garantía de 25 años.");
  await p.selectOption("[name=proveedor]", "__nuevo__"); await p.fill("[name=proveedor_nombre]", "Solar del Plata"); await p.setInputFiles(".ventana input[type=file]", { name: "hoja panel.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 prueba") }); await p.check("[name=destacada]"); await guardar();
  prueba("se carga un mail con su proveedor y su archivo", !!(await p.waitForSelector(".averiguaciones li:has-text('Solar del Plata') .archivo:has-text('hoja panel.pdf')", { timeout: 8000 }).catch(() => null)));
  await p.fill("input[aria-label='Buscar en las averiguaciones']", "garantia"); prueba("se encuentra por una palabra del texto, sin acentos", (await p.$$(".averiguaciones li")).length === 1);
  await p.fill("input[aria-label='Buscar en las averiguaciones']", "zzz"); prueba("y si no está, no aparece", (await p.$$(".averiguaciones li")).length === 0);
  await p.click("[role=tab]:has-text('Proveedores')"); prueba("el proveedor se sumó solo al proyecto", !!(await p.waitForSelector("main tr:has-text('Solar del Plata')", { timeout: 8000 }).catch(() => null)));
  await p.click("[role=tab]:has-text('Presupuesto')");
  for (const [desc, op, precio, mon] of [["Paneles A", "Opción A", "1000", "USD"], ["Paneles B", "Opción B", "800", "USD"], ["Obra civil", "", "150000", "ARS"]]) {
    await p.click("button:has-text('Agregar renglón')"); await p.fill("[name=descripcion]", desc); await p.fill("[name=opcion]", op); await p.fill("[name=precio]", precio); await p.selectOption("[name=moneda]", mon); await guardar(); await p.waitForSelector(`main tr:has-text('${desc}')`); }
  prueba("con pesos y dólares pide el valor del dólar", !!(await p.waitForSelector("text=cargá el valor del dólar", { timeout: 5000 }).catch(() => null)));
  await p.fill("label:has-text('Dólar (pesos') input", "1500"); await p.press("label:has-text('Dólar (pesos') input", "Tab");
  await p.waitForSelector(".alternativas"); const alt = await p.textContent(".alternativas");
  prueba("calcula cada alternativa con lo común, el IVA y los imprevistos", alt.includes("1.464") && alt.includes("1.198"), alt);   // (1000+100)·1,21·1,10 y (800+100)·1,21·1,10
  await p.click(".alternativas section:has-text('Opción B') button"); await p.waitForSelector(".alternativas .elegida:has-text('Opción B')"); await foto(p, "95-proyecto-presupuesto");
  await p.click("[role=tab]:has-text('Presentación')"); await p.waitForSelector(".diapo"); const dia = await p.textContent(".diapos");
  prueba("la presentación sale sola de lo cargado", ["Bajar el gasto de energía", "Oferta de paneles", "Solar del Plata", "Comparación de alternativas", "Inversión total"].every((x) => dia.includes(x)), dia);
  await foto(p, "96-proyecto-presentacion");
  await p.click("button:has-text('Presentar')"); await p.waitForSelector(".proyector"); await p.keyboard.press("ArrowRight"); prueba("se presenta a pantalla completa y avanza con las flechas", /2 de/.test(await p.textContent(".proyector .controles"))); await p.keyboard.press("Escape"); await p.waitForSelector(".proyector", { state: "detached" });
  await p.click("button:has-text('Compartir con Dirección')"); await guardar(); await p.waitForSelector("button:has-text('Dejar de compartir')");
  await dir.goto(url); await dir.waitForSelector(".diapo"); prueba("dirección ve la presentación, sin las herramientas de carga", !(await dir.$("[role=tab]")) && !(await dir.$("button:has-text('Editar')")));
}

console.log(`\n${ok} correctas, ${mal} con problemas, ${errores.length} errores de página`);
await b.close();
process.exit(mal || errores.length ? 1 : 0);
