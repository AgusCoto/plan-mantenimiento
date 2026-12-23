// Función «informe-semanal» (Supabase Edge Functions): manda por mail los informes que el jefe ya revisó y programó.
// La llama la base a la hora elegida (ver la migración informe_semanal). Solo envía lo que esté pendiente:
// no recibe datos de quien la llama, así que no se puede usar para mandar otra cosa.
//
// Secretos (Supabase → Edge Functions → Secrets), los mismos que «recuperar-clave»:
//   BREVO_API_KEY      clave de Brevo (SMTP & API → API Keys)
//   BREVO_REMITENTE    el mail verificado en Brevo desde el que salen los correos
//   APP_URL            la dirección de la app (por defecto https://weizur-main.vercel.app)
// SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY los pone Supabase solo.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

interface Falla { codigo: string; equipo: string; orden?: string; falla: string; hecho: string; estado: string; color: string; parada: number }
interface Contenido {
  titulo: string; empresa: string; numeros: { v: string; k: string }[]; fallas: Falla[];
  gasto: { nombre: string; monto: string }[]; total: string; paradas: { codigo: string; nombre: string; horas: string }[];
  terminadas: { orden: string; codigo: string; trabajo: string; tipo: string; costo: string }[];
}
interface Informe { id: string; semana: string; empresa_id: string | null; comentario: string | null; contenido: Contenido; destinatarios: string[] }

Deno.serve(async (req) => {
  if (req.method !== "POST") return respuesta({ error: "Usá POST." }, 405);
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data, error } = await sb.rpc("tomar_informes");
  if (error) { console.error("tomar_informes:", error.message); return respuesta({ error: "No se pudieron leer los informes." }, 500); }
  let enviados = 0;
  for (const i of (data as Informe[]) || []) {
    const problema = await enviar(i);
    if (problema) console.error("Informe", i.semana, problema); else enviados++;
    await sb.rpc("resultado_informe", { p_id: i.id, p_error: problema });
  }
  return respuesta({ enviados });
});

async function enviar(i: Informe): Promise<string | null> {
  const clave = Deno.env.get("BREVO_API_KEY"), remitente = Deno.env.get("BREVO_REMITENTE");
  if (!clave || !remitente) return "Faltan los secretos BREVO_API_KEY o BREVO_REMITENTE en Supabase.";
  try {
    const app = (Deno.env.get("APP_URL") || "https://weizur-main.vercel.app").replace(/\/+$/, "");
    const enlace = `${app}/informe?semana=${i.semana}${i.empresa_id ? "&empresa=" + i.empresa_id : ""}`;
    const res = await fetch(Deno.env.get("BREVO_URL") || "https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": clave, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ sender: { email: remitente, name: "W-Main · Mantenimiento" }, to: i.destinatarios.map((email) => ({ email })),
        subject: `${i.contenido.titulo} · ${i.contenido.empresa}`, htmlContent: html(i, enlace), textContent: texto(i, enlace) }),
    });
    return res.ok ? null : `Brevo respondió ${res.status}: ${(await res.text()).slice(0, 250)}`;
  } catch (e) { return (e as Error).message; }
}

const COLOR: Record<string, string> = { ok: "#1d7a43", alerta: "#a86200", critico: "#b3261e", info: "#0b5cab" };
const h2 = (t: string) => `<h2 style="font-size:18px;margin:28px 0 10px;color:#0b2a4a">${t}</h2>`;
const vacio = (t: string) => `<p style="color:#5b6470;margin:0">${t}</p>`;
const fila = (c: string[]) => `<tr>${c.map((x, n) => `<td style="padding:7px 8px 7px 0;border-bottom:1px solid #e3e7ec;vertical-align:top${n === c.length - 1 ? ";text-align:right;white-space:nowrap" : ""}">${x}</td>`).join("")}</tr>`;
const tabla = (f: string) => `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="font-size:14px;border-collapse:collapse">${f}</table>`;

function html(i: Informe, enlace: string) {
  const c = i.contenido, e = escapar;
  let nums = "";
  for (let n = 0; n < c.numeros.length; n += 2)
    nums += `<tr>${c.numeros.slice(n, n + 2).map((x) => `<td width="50%" style="padding:10px 12px;border:1px solid #e3e7ec"><b style="font-size:20px;color:#0b2a4a">${e(x.v)}</b><br><span style="font-size:13px;color:#5b6470">${e(x.k)}</span></td>`).join("")}</tr>`;
  const fallas = c.fallas.map((f) => `<div style="border:1px solid #e3e7ec;border-left:4px solid ${COLOR[f.color] || "#7d8b99"};padding:12px 14px;margin:0 0 10px">
<div><b>${e(f.codigo)} · ${e(f.equipo)}</b></div>
<div style="font-size:13px;color:${COLOR[f.color] || "#5b6470"};margin:2px 0 8px"><b>${e(f.estado)}</b>${f.parada ? ` · ${e(String(f.parada).replace(".", ","))} h de máquina parada` : ""}${f.orden ? ` · ${e(f.orden)}` : ""}</div>
<div style="font-size:15px"><b>Falla:</b> ${e(f.falla)}</div>${f.hecho ? `<div style="font-size:15px;margin-top:4px"><b>Qué se hizo:</b> ${e(f.hecho)}</div>` : ""}</div>`).join("");
  return `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#1b1f24;max-width:640px;margin:0 auto">
<div style="background:#0b2a4a;color:#fff;padding:18px 20px"><div style="font-size:21px;font-weight:bold">${e(c.titulo)}</div><div style="font-size:14px;opacity:.85">${e(c.empresa)}</div></div>
<div style="padding:18px 20px">
${i.comentario ? `<p style="margin:0 0 18px;padding:12px 14px;background:#f1f5fa">${e(i.comentario).replace(/\n/g, "<br>")}</p>` : ""}
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse">${nums}</table>
${h2("Fallas de los equipos")}${fallas || vacio("No hubo fallas en la semana.")}
${h2("Horas de máquina parada")}${c.paradas.length ? tabla(c.paradas.map((p) => fila([`<b>${e(p.codigo)}</b> ${e(p.nombre)}`, e(p.horas)])).join("")) : vacio("Sin paradas cargadas.")}
${h2("Gasto por empresa")}${c.gasto.length ? tabla(c.gasto.map((g) => fila([e(g.nombre), e(g.monto)])).join("") + fila(["<b>Total</b>", `<b>${e(c.total)}</b>`])) : vacio("Sin gastos en la semana.")}
${h2("Órdenes terminadas")}${c.terminadas.length ? tabla(c.terminadas.map((t) => fila([`<b>${e(t.orden)}</b><br>${e(t.codigo)}`, `${e(t.trabajo)}<br><span style="color:#5b6470;font-size:13px">${e(t.tipo)}</span>`, e(t.costo)])).join("")) : vacio("Ninguna.")}
<p style="margin:28px 0 0"><a href="${e(enlace)}" style="display:inline-block;background:#0b5cab;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:bold">Ver el informe en la app</a></p>
</div></div>`;
}

function texto(i: Informe, enlace: string) {
  const c = i.contenido;
  return [`${c.titulo} · ${c.empresa}`, i.comentario || "", c.numeros.map((n) => `${n.k}: ${n.v}`).join("\n"),
    "FALLAS DE LOS EQUIPOS\n" + (c.fallas.map((f) => `- ${f.codigo} · ${f.equipo} (${f.estado})\n  Falla: ${f.falla}${f.hecho ? `\n  Qué se hizo: ${f.hecho}` : ""}`).join("\n") || "No hubo fallas en la semana."),
    `Gasto total: ${c.total}`, `Ver en la app: ${enlace}`].filter(Boolean).join("\n\n");
}
function escapar(s: unknown) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!)); }
function respuesta(cuerpo: unknown, estado = 200) { return new Response(JSON.stringify(cuerpo), { status: estado, headers: { "Content-Type": "application/json" } }); }
