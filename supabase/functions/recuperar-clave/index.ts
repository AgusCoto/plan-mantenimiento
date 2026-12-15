// Función «recuperar-clave» (Supabase Edge Functions): «Olvidé mi contraseña» con el mail de cada usuario.
// La llama la pantalla de ingreso con el usuario (o el mail) que escribió la persona.
//   · Si tiene mail cargado, le manda por Brevo un enlace para poner una contraseña nueva (vence en 1 hora).
//   · Si no tiene mail (o el envío falla), le avisa al jefe de mantenimiento como antes.
// Responde siempre lo mismo, exista o no el usuario, para no revelar quién está.
//
// Secretos (Supabase → Edge Functions → Secrets; ver README → «Recuperar la contraseña por mail»):
//   BREVO_API_KEY      clave de Brevo (SMTP & API → API Keys)
//   BREVO_REMITENTE    el mail verificado en Brevo desde el que salen los correos
//   APP_URL            la dirección de la app (por defecto https://weizur-main.vercel.app)
// SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY los pone Supabase solo.
import { createClient } from "npm:@supabase/supabase-js@2.49.4";

const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info" };
interface Recuperacion { email: string; nombre: string; usuario: string; token: string }

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return respuesta({ error: "Usá POST." }, 405);
  let usuario = "";
  try { usuario = String((await req.json())?.usuario ?? "").trim().slice(0, 200); } catch { /* cuerpo vacío o roto */ }
  if (!usuario) return respuesta({ ok: true });

  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data, error } = await sb.rpc("preparar_recuperacion", { p_usuario: usuario });
  if (error) { console.error("preparar_recuperacion:", error.message); return respuesta({ error: "No se pudo preparar el enlace." }, 500); }
  const r = (data as Recuperacion[] | null)?.[0];
  if (!r) return respuesta({ ok: true });   // no existe, no tiene mail (ya se avisó al jefe) o pidió demasiadas veces

  const app = (Deno.env.get("APP_URL") || "https://weizur-main.vercel.app").replace(/\/+$/, "");
  const enlace = `${app}/?recuperar=${r.token}&u=${encodeURIComponent(r.usuario)}`;
  const error_envio = await enviarMail(r, enlace);
  if (error_envio) {
    console.error("Brevo:", error_envio);
    await sb.rpc("pedir_nueva_clave", { p_usuario: r.usuario });   // que al menos le llegue el aviso al jefe
  }
  return respuesta({ ok: true });
});

async function enviarMail(r: Recuperacion, enlace: string): Promise<string | null> {
  const clave = Deno.env.get("BREVO_API_KEY"), remitente = Deno.env.get("BREVO_REMITENTE");
  if (!clave || !remitente) return "Faltan los secretos BREVO_API_KEY o BREVO_REMITENTE.";
  const nombre = escapar(r.nombre.split(" ")[0] || r.nombre);
  const html = `<div style="font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:#1b1f24;max-width:480px">
<p>Hola ${nombre}:</p>
<p>Pediste una contraseña nueva para W-Main (usuario <b>${escapar(r.usuario)}</b>).</p>
<p><a href="${enlace}" style="display:inline-block;background:#0b5cab;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:bold">Poner contraseña nueva</a></p>
<p style="color:#5b6470;font-size:14px">El enlace vence en 1 hora y sirve una sola vez. Si no lo pediste vos, ignorá este mail: tu contraseña no cambia.</p>
</div>`;
  const texto = `Hola ${r.nombre}:\n\nPediste una contraseña nueva para W-Main (usuario ${r.usuario}).\nAbrí este enlace para ponerla:\n${enlace}\n\nVence en 1 hora y sirve una sola vez. Si no lo pediste vos, ignorá este mail.`;
  try {
    const res = await fetch(Deno.env.get("BREVO_URL") || "https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": clave, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ sender: { email: remitente, name: "W-Main" }, to: [{ email: r.email, name: r.nombre }],
        subject: "Contraseña nueva para W-Main", htmlContent: html, textContent: texto }),
    });
    return res.ok ? null : `${res.status} ${(await res.text()).slice(0, 300)}`;
  } catch (e) { return (e as Error).message; }
}

const escapar = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));

function respuesta(cuerpo: unknown, estado = 200) {
  return new Response(JSON.stringify(cuerpo), { status: estado, headers: { ...cors, "Content-Type": "application/json" } });
}
