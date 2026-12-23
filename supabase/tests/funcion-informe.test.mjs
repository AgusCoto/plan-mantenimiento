// Prueba de la función «informe-semanal» corriendo en Node contra un Supabase local, con un servidor de prueba en lugar de Brevo.
//   SUPABASE_URL=… SERVICE_ROLE_KEY=… DB_URL=… node --experimental-strip-types supabase/tests/funcion-informe.test.mjs
import fs from "node:fs";
import http from "node:http";
import { execFileSync } from "node:child_process";

const DB = process.env.DB_URL;
const sql = (q) => execFileSync("psql", [DB, "-Atq", "-v", "ON_ERROR_STOP=1", "-c", q], { encoding: "utf8" }).trim();
let ok = 0, mal = 0;
const prueba = (n, c, x) => { if (c) { ok++; console.log("  ✓ " + n); } else { mal++; console.log("  ✗ " + n + (x !== undefined ? "  → " + JSON.stringify(x).slice(0, 300) : "")); } };
let estadoBrevo = 201; const mails = [];
http.createServer((req, res) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => { mails.push({ clave: req.headers["api-key"], ...JSON.parse(b) }); res.statusCode = estadoBrevo; res.end("{}"); }); }).listen(8026);
const env = { SUPABASE_URL: process.env.SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: process.env.SERVICE_ROLE_KEY, BREVO_API_KEY: "clave-brevo", BREVO_REMITENTE: "app@ejemplo.com", APP_URL: "https://app.ejemplo/", BREVO_URL: "http://127.0.0.1:8026/" };
let manejador;
globalThis.Deno = { env: { get: (k) => env[k] }, serve: (h) => { manejador = h; } };
const tmp = new globalThis.URL("./.funcion-informe.tmp.ts", import.meta.url);
fs.writeFileSync(tmp, fs.readFileSync(new globalThis.URL("../functions/informe-semanal/index.ts", import.meta.url), "utf8").replace('"npm:@supabase/supabase-js@2.49.4"', '"@supabase/supabase-js"'));
console.error = () => {};
try { await import(tmp.href); } finally { fs.unlinkSync(tmp); }
const llamar = async () => (await manejador(new Request("http://x/", { method: "POST", body: "{}" }))).json();

console.log("Función del informe semanal por mail");
const contenido = { titulo: "Informe semanal de mantenimiento · 01/06 al 07/06/2026", empresa: "Todas las empresas", numeros: [{ v: "1", k: "Fallas de equipos" }],
  fallas: [{ codigo: "INY-INY-001", equipo: "Inyectora", orden: "OT-0001", falla: "Pierde aceite <script>", hecho: "Cambio de sellos", estado: "Resuelta", color: "ok", parada: 1.5 }],
  gasto: [{ nombre: "Inyección", monto: "$ 100" }], total: "$ 100", paradas: [], terminadas: [] };
const S = "2026-06-01", poner = (e) => sql(`delete from informes_semanales where semana = '${S}'; insert into informes_semanales (semana, estado, contenido, destinatarios, mail_estado, comentario, enviado_en)
  values ('${S}', '${e}', '${JSON.stringify(contenido)}', '{uno@ejemplo.com,dos@ejemplo.com}', ${e === "enviado" ? "'pendiente'" : "null"}, 'Todo en orden', now())`);
const estado = () => sql(`select mail_estado || '|' || coalesce(mail_error, '') from informes_semanales where semana = '${S}'`);

poner("programado"); await llamar(); prueba("lo que no llegó a su hora no se manda", mails.length === 0);
poner("enviado"); const r = await llamar(), m = mails[0];
prueba("manda el mail a todos los destinatarios", r.enviados === 1 && mails.length === 1 && m.clave === "clave-brevo" && m.to.map((x) => x.email).join() === "uno@ejemplo.com,dos@ejemplo.com", m);
prueba("con la falla, lo que se hizo y el comentario", ["INY-INY-001", "Cambio de sellos", "Todo en orden", "1,5 h"].every((x) => m?.htmlContent.includes(x)) && m.textContent.includes("Pierde aceite"));
prueba("el texto cargado no se interpreta como código", m?.htmlContent.includes("&lt;script&gt;") && !m.htmlContent.includes("<script>"));
prueba("con el enlace al informe en la app", m?.htmlContent.includes(`https://app.ejemplo/informe?semana=${S}`));
prueba("queda marcado como enviado y no se repite", estado() === "enviado|" && (await llamar()).enviados === 0 && mails.length === 1, estado());
if (process.argv[2]) fs.writeFileSync(process.argv[2], m.htmlContent);
poner("enviado"); estadoBrevo = 401; await llamar(); prueba("si Brevo falla, queda pendiente con el motivo", /^pendiente\|Brevo respondió 401/.test(estado()), estado());
delete env.BREVO_API_KEY; await llamar(); prueba("si faltan los secretos, lo dice", /BREVO_API_KEY/.test(estado()), estado());
sql(`delete from informes_semanales where semana = '${S}'`);
console.log(`\n${ok} correctas, ${mal} con problemas`);
process.exit(mal ? 1 : 0);
