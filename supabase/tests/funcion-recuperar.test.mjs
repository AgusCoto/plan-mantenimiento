// Prueba de la función «recuperar-clave» (supabase/functions/recuperar-clave) corriendo en Node contra un Supabase local:
// usa el mismo código, con un servidor de prueba en lugar de Brevo que registra los mails que recibe.
// Correr después de permisos.test.mjs (usa los usuarios que deja esa prueba):
//   SUPABASE_URL=… SERVICE_ROLE_KEY=… DB_URL=… node --experimental-strip-types supabase/tests/funcion-recuperar.test.mjs
import fs from "node:fs";
import http from "node:http";
import { execFileSync } from "node:child_process";

const DB = process.env.DB_URL, URL_SB = process.env.SUPABASE_URL, SERVICE = process.env.SERVICE_ROLE_KEY;
const sql = (q) => execFileSync("psql", [DB, "-Atq", "-v", "ON_ERROR_STOP=1", "-c", q], { encoding: "utf8" }).trim();
let ok = 0, mal = 0;
const prueba = (n, c, x) => { if (c) { ok++; console.log("  ✓ " + n); } else { mal++; console.log("  ✗ " + n + (x !== undefined ? "  → " + JSON.stringify(x).slice(0, 300) : "")); } };

// Brevo de prueba: responde 201 y guarda lo recibido; con «falla» en el asunto responde 401
let estadoBrevo = 201;
const mails = [];
const srv = http.createServer((req, res) => {
  let b = ""; req.on("data", (c) => (b += c));
  req.on("end", () => { mails.push({ headers: req.headers, cuerpo: JSON.parse(b) }); res.statusCode = estadoBrevo; res.end("{}"); });
}).listen(8025);

const env = { SUPABASE_URL: URL_SB, SUPABASE_SERVICE_ROLE_KEY: SERVICE, BREVO_API_KEY: "clave-brevo", BREVO_REMITENTE: "app@ejemplo.com",
  APP_URL: "https://app.ejemplo/", BREVO_URL: "http://127.0.0.1:8025/v3/smtp/email" };
let manejador;
globalThis.Deno = { env: { get: (k) => env[k] }, serve: (h) => { manejador = h; } };
const fuente = fs.readFileSync(new globalThis.URL("../functions/recuperar-clave/index.ts", import.meta.url), "utf8")
  .replace('"npm:@supabase/supabase-js@2.49.4"', '"@supabase/supabase-js"');
const tmp = new globalThis.URL("./.funcion-recuperar.tmp.ts", import.meta.url);
fs.writeFileSync(tmp, fuente);
const consola = console.error; console.error = () => {};   // la función anota en el log los envíos fallidos
try { await import(tmp.href); } finally { fs.unlinkSync(tmp); }
const pedir = async (usuario) => { const r = await manejador(new Request("http://x/recuperar-clave", { method: "POST", body: JSON.stringify({ usuario }) })); return { estado: r.status, cuerpo: await r.json() }; };

console.log("Función de recuperar la contraseña por mail");
const enc = sql("select id from usuarios where usuario = 'encargado'");
sql("delete from mails_usuarios; delete from recuperaciones_clave; delete from pedidos_clave; delete from avisos where tipo = 'pedido_clave'");
sql(`insert into mails_usuarios (usuario_id, email) values ('${enc}', 'encargado@ejemplo.com')`);

let r = await pedir(" Encargado ");
prueba("responde bien", r.estado === 200 && r.cuerpo.ok === true, r);
const m = mails[0]?.cuerpo;
prueba("manda un mail a Brevo con la clave y el remitente", mails.length === 1 && mails[0].headers["api-key"] === "clave-brevo" && m.sender.email === "app@ejemplo.com", mails[0]);
prueba("al mail de la persona", m?.to?.[0]?.email === "encargado@ejemplo.com", m?.to);
const enlace = /https:\/\/app\.ejemplo\/\?recuperar=([0-9a-f]{64})&u=encargado/.exec(m?.htmlContent || "");
prueba("con el enlace a la app (en el texto y en el botón)", !!enlace && m.textContent.includes(enlace[0]), m?.htmlContent);
const anon = (await import("@supabase/supabase-js")).createClient(URL_SB, process.env.SUPABASE_ANON_KEY, { auth: { persistSession: false } });
let x = await anon.rpc("recuperar_clave", { p_token: enlace?.[1], p_clave: "clave-encargado" });
prueba("el enlace del mail sirve para poner la contraseña", !x.error && x.data === "encargado", x.error);

r = await pedir("nadie"); prueba("un usuario que no existe responde igual y no manda nada", r.estado === 200 && r.cuerpo.ok && mails.length === 1, r);
r = await pedir(""); prueba("vacío tampoco", r.estado === 200 && mails.length === 1, r);
r = await pedir("tecnico2");
prueba("sin mail cargado no manda mail y le avisa al jefe", r.cuerpo.ok && mails.length === 1 && sql("select count(*) from pedidos_clave p join usuarios u on u.id = p.usuario_id where u.usuario = 'tecnico2'") === "1");
estadoBrevo = 401;
r = await pedir("encargado@ejemplo.com");
prueba("si Brevo falla, le avisa al jefe para que no quede sin respuesta", r.cuerpo.ok && mails.length === 2 && sql("select count(*) from pedidos_clave p join usuarios u on u.id = p.usuario_id where u.usuario = 'encargado'") === "1");
const opciones = await manejador(new Request("http://x/recuperar-clave", { method: "OPTIONS" }));
prueba("se puede llamar desde la app (CORS)", opciones.status === 200 && opciones.headers.get("access-control-allow-origin") === "*");
sql("delete from mails_usuarios; delete from recuperaciones_clave; delete from pedidos_clave");

console.error = consola;
srv.close();
console.log(`\n${ok} correctas, ${mal} con problemas`);
process.exit(mal ? 1 : 0);
