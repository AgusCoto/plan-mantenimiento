// Pruebas de permisos: cada perfil intenta lo que puede y lo que NO puede hacer, a través de la API real
// (Auth + PostgREST + Storage) de un Supabase con las migraciones aplicadas y sin datos.
//   SUPABASE_URL=… SUPABASE_ANON_KEY=… DB_URL=postgresql://… node supabase/tests/permisos.test.mjs
import { createClient } from "@supabase/supabase-js";
import { execFileSync } from "node:child_process";

const URL = process.env.SUPABASE_URL, KEY = process.env.SUPABASE_ANON_KEY, DB = process.env.DB_URL;
if (!URL || !KEY || !DB) { console.error("Faltan SUPABASE_URL, SUPABASE_ANON_KEY o DB_URL"); process.exit(2); }
const sql = (q) => execFileSync("psql", [DB, "-Atq", "-v", "ON_ERROR_STOP=1", "-c", q], { encoding: "utf8", stdio: ["pipe", "pipe", "pipe"] }).trim();
const email = (u) => `${u}@cuentas.mantenimiento.app`;
let ok = 0, mal = 0;
function prueba(nombre, cond, extra) {
  if (cond) { ok++; console.log("  ✓ " + nombre); } else { mal++; console.log("  ✗ " + nombre + (extra !== undefined ? "  → " + JSON.stringify(extra).slice(0, 300) : "")); }
}
async function entrar(u, clave = "clave-" + u) {
  const c = createClient(URL, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await c.auth.signInWithPassword({ email: email(u), password: clave });
  if (error) throw new Error(u + ": " + error.message);
  c.uid = data.user.id;
  return c;
}
const no = (r) => !!r.error || (Array.isArray(r.data) && r.data.length === 0);
const filas = (r) => (Array.isArray(r.data) ? r.data.length : -1);

console.log("Usuarios");
console.log("  " + sql("select public.primera_cuenta_jefe('jefe', 'Jefe de Mantenimiento', 'clave-jefe', '11 5555-0000')"));
const jefe = await entrar("jefe");
const emp = Object.fromEntries((await jefe.from("empresas").select("id,sigla")).data.map((e) => [e.sigla, e.id]));
const crear = (c, u, perfil, empresas) => c.rpc("crear_usuario", { p_usuario: u, p_nombre: "Nombre " + u, p_perfil: perfil, p_clave: "clave-" + u, p_telefono: null, p_empresas: empresas.map((s) => emp[s]) });
for (const [u, p, e] of [["encargado", "encargado", ["INY"]], ["tecnico", "tecnico", ["INY"]], ["tecnico2", "tecnico", ["LIM"]], ["operario", "operario", ["INY"]], ["operario2", "operario", ["LIM"]], ["direccion", "direccion", ["INY", "LIM", "PIN", "SAL"]]]) {
  const r = await crear(jefe, u, p, e); prueba(`el jefe crea ${p} (${u})`, !r.error, r.error);
}
const enc = await entrar("encargado"), tec = await entrar("tecnico"), tec2 = await entrar("tecnico2"), op = await entrar("operario"), op2 = await entrar("operario2"), dir = await entrar("direccion");
const anon = createClient(URL, KEY, { auth: { persistSession: false } });
let r = await crear(enc, "otro", "tecnico", ["INY"]); prueba("el encargado no crea usuarios", !!r.error);
r = await crear(dir, "otro", "tecnico", ["INY"]); prueba("dirección no crea usuarios", !!r.error);
r = await anon.from("equipos").select("*"); prueba("sin sesión no se ve nada", no(r));
r = await tec.from("usuarios").update({ perfil: "jefe" }).eq("id", tec.uid).select(); prueba("nadie se cambia el perfil a mano", no(r), r);
r = await op.from("usuarios").select("usuario"); prueba("el operario solo se ve a sí mismo", filas(r) === 1, r);
try { sql(`delete from public.usuarios where usuario = 'operario2'`); prueba("los usuarios no se borran (ni desde el SQL Editor)", false); } catch { prueba("los usuarios no se borran (ni desde el SQL Editor)", true); }

console.log("Empresas y configuración");
r = await jefe.from("empresas").update({ nombre: "Pinturas del Sur", color: "#C47E1D" }).eq("sigla", "PIN").select(); prueba("el jefe cambia nombre y color de una empresa", filas(r) === 1, r);
r = await enc.from("empresas").update({ nombre: "x" }).eq("sigla", "PIN").select(); prueba("el encargado no cambia empresas", no(r), r);
r = await jefe.from("empresas").insert({ sigla: "MET", nombre: "Metalúrgica", color: "#556677" }).select(); prueba("se puede sumar una empresa nueva", filas(r) === 1, r);
r = await dir.from("config").update({ valor: 999999 }).eq("clave", "compras_tope_jefe").select(); prueba("dirección no cambia la configuración", no(r), r);

console.log("Equipos");
const alta = (c, sigla, tipo, crit = "alta", extra = {}) => c.from("equipos").insert({ empresa_duena_id: emp[sigla], tipo, nombre: `Equipo ${tipo}`, criticidad: crit, codigo: "lo-elijo-yo", numero: 77, ...extra }).select().single();
r = await alta(jefe, "INY", "COM"); prueba("el jefe da de alta: código INY-COM-001 generado por la base (ignora el que manda la app)", r.data?.codigo === "INY-COM-001", r);
const comp = r.data;
r = await alta(jefe, "INY", "COM", "baja"); prueba("el siguiente es INY-COM-002", r.data?.codigo === "INY-COM-002", r);
const comp2 = r.data;
r = await alta(jefe, "LIM", "APL", "media"); prueba("un campo propio obligatorio (capacidad del apilador) se exige en la base", !!r.error && /Capacidad de carga/.test(r.error.message), r.error);
r = await alta(jefe, "LIM", "APL", "media", { campos: { capacidad: 1500 } }); prueba("correlativo por empresa y tipo: LIM-APL-001", r.data?.codigo === "LIM-APL-001", r);
const apl = r.data;
r = await alta(enc, "INY", "COM"); prueba("el encargado no da de alta equipos", no(r) || !!r.error, r);
r = await jefe.from("empresas").update({ sigla: "INX" }).eq("sigla", "INY").select(); prueba("la sigla no cambia si la empresa ya tiene equipos", !!r.error, r);
r = await jefe.from("equipos").update({ codigo: "INY-COM-099" }).eq("id", comp.id).select(); prueba("el código no se edita", !!r.error, r);
r = await jefe.from("equipos").update({ empresa_duena_id: emp.LIM }).eq("id", comp.id).select(); prueba("la empresa dueña no cambia", !!r.error, r);
r = await jefe.from("equipos").update({ estado: "baja" }).eq("id", comp.id).select(); prueba("el estado no se cambia a mano (solo con movimientos)", !!r.error, r);
r = await jefe.from("equipos").update({ marca: "Atlas Copco", campos: { presion: 8 } }).eq("id", comp.id).select(); prueba("el jefe completa la ficha", filas(r) === 1, r);
r = await tec.from("equipos").update({ marca: "x" }).eq("id", comp.id).select(); prueba("el técnico no modifica equipos", no(r), r);
r = await op.from("equipos").select("codigo"); prueba("el operario de INY ve solo los equipos de INY", filas(r) === 2, r.data);
r = await tec2.from("equipos").select("codigo"); prueba("el técnico de LIM no ve los equipos de INY", filas(r) === 1 && r.data[0].codigo === "LIM-APL-001", r.data);
r = await jefe.from("equipos").delete().eq("id", comp2.id).select(); prueba("los equipos no se borran", no(r) || !!r.error, r);
r = await tec.rpc("cargar_horometro", { p_equipo: comp.id, p_valor: 12500 }); prueba("el técnico carga el horómetro", !r.error, r.error);

console.log("Documentos");
r = await jefe.from("documentos").insert({ equipo_id: comp.id, categoria: "manual", nombre: "Manual GA22", url: "https://example.com/m.pdf" }).select(); prueba("el jefe carga un manual", filas(r) === 1, r);
r = await tec.from("documentos").select("nombre"); prueba("el técnico ve los manuales", filas(r) === 1, r);
r = await op.from("documentos").select("nombre"); prueba("el operario no ve manuales", no(r), r);
r = await dir.from("documentos").select("nombre"); prueba("dirección no ve manuales (solo mantenimiento)", no(r), r);
r = await enc.from("documentos").insert({ equipo_id: comp.id, categoria: "plano", nombre: "x", url: "https://x" }).select(); prueba("el encargado no carga documentos", no(r) || !!r.error, r);

console.log("Reportes de falla");
const repId = crypto.randomUUID();
r = await op.from("reportes_falla").insert({ id: repId, equipo_id: comp.id, tipo_falla: "perdida_aceite", parada: true, texto: "Charco de aceite abajo", operario_id: jefe.uid, estado: "descartado" }).select().single();
prueba("el operario reporta (queda a su nombre y como nuevo aunque mande otra cosa)", r.data?.operario_id === op.uid && r.data?.estado === "nuevo", r);
r = await op.from("reportes_falla").insert({ id: repId, equipo_id: comp.id, tipo_falla: "ruido", parada: true }).select(); prueba("reenviar el mismo reporte (sin señal) no lo duplica", !!r.error, r);
r = await op2.from("reportes_falla").insert({ equipo_id: comp.id, tipo_falla: "ruido", parada: false }).select(); prueba("el operario de LIM no reporta equipos de INY", no(r) || !!r.error, r);
r = await jefe.from("equipos").select("estado").eq("id", comp.id).single(); prueba("máquina parada → el equipo queda detenido al instante", r.data?.estado === "detenido", r);
const ruta = `${op.uid}/${repId}.jpg`;
r = await op.storage.from("adjuntos").upload(ruta, new Blob([new Uint8Array([255, 216, 255])], { type: "image/jpeg" }), { contentType: "image/jpeg" }); prueba("el operario sube la foto a su carpeta", !r.error, r.error);
r = await op.from("adjuntos").insert({ tabla: "reportes_falla", registro_id: repId, ruta, tipo: "foto", mime: "image/jpeg" }).select(); prueba("y la adjunta a su reporte", filas(r) === 1, r);
r = await op2.storage.from("adjuntos").upload(`${op.uid}/otra.jpg`, new Blob([new Uint8Array([1])], { type: "image/jpeg" }), { contentType: "image/jpeg" }); prueba("nadie sube a la carpeta de otro", !!r.error);
r = await op.from("reportes_falla").update({ estado: "descartado" }).eq("id", repId).select(); prueba("el operario no cambia su reporte", no(r), r);
r = await op2.from("reportes_falla").select("id"); prueba("el operario ve solo sus reportes", no(r), r);
r = await tec.storage.from("adjuntos").createSignedUrl(ruta, 60); prueba("mantenimiento ve la foto", !r.error, r.error);

console.log("Órdenes de trabajo");
r = await tec.from("ordenes").insert({ equipo_id: comp.id, titulo: "x" }).select(); prueba("el técnico no crea órdenes", no(r) || !!r.error, r);
r = await op.from("ordenes").select("id"); prueba("el operario no ve órdenes", no(r), r);
r = await enc.from("ordenes").insert({ equipo_id: comp.id, reporte_id: repId, titulo: "Pérdida de aceite", asignado_a: tec.uid, estado: "cerrada", prioridad: "baja" }).select().single();
const ot = r.data;
prueba("el encargado crea la orden desde el reporte: asignada, prioridad urgente (crítico + parado)", ot?.estado === "asignada" && ot?.prioridad === "urgente" && ot?.numero === 1 && ot?.empresa_cargo_id === emp.INY && ot?.requiere_verificacion === true, r);
r = await enc.from("reportes_falla").select("estado,orden_id").eq("id", repId).single(); prueba("el reporte queda «en orden»", r.data?.estado === "en_orden" && r.data?.orden_id === ot?.id, r);
r = await jefe.from("equipos").select("estado").eq("id", comp.id).single(); prueba("el equipo pasa a «en reparación»", r.data?.estado === "en_reparacion", r);
r = await enc.from("ordenes").update({ estado: "cerrada" }).eq("id", ot.id).select(); prueba("el estado no se cambia a mano", !!r.error, r);
r = await enc.from("ordenes").update({ descripcion: "Revisar sellos" }).eq("id", ot.id).select(); prueba("el encargado edita la descripción", filas(r) === 1, r);
r = await dir.from("ordenes").update({ descripcion: "x" }).eq("id", ot.id).select(); prueba("dirección no modifica órdenes", no(r), r);
r = await enc.rpc("orden_prioridad", { p_orden: ot.id, p_prioridad: "media" }); prueba("el encargado no cambia la prioridad", !!r.error);
r = await dir.rpc("orden_prioridad", { p_orden: ot.id, p_prioridad: "alta" }); prueba("dirección ya no cambia la prioridad (solo mira)", !!r.error);
r = await jefe.rpc("orden_prioridad", { p_orden: ot.id, p_prioridad: "alta" }); prueba("el jefe confirma o cambia la prioridad", !r.error, r.error);
r = await tec2.from("ordenes").select("id"); prueba("el técnico de LIM no ve órdenes de INY", no(r), r);
r = await enc.from("ordenes").update({ asignado_a: tec2.uid }).eq("id", ot.id).select(); prueba("no se asigna una orden a un técnico sin acceso a la empresa del equipo", !!r.error, r);
r = await enc.from("ordenes").insert({ equipo_id: comp.id, titulo: "Otra", asignado_a: op.uid }).select(); prueba("ni a un operario", !!r.error, r);
r = await enc.from("usuario_empresas").select("usuario_id").eq("usuario_id", tec.uid); prueba("el encargado ve a qué empresas accede cada técnico (para asignar)", filas(r) === 1, r);
r = await tec.from("usuario_empresas").select("usuario_id").eq("usuario_id", tec2.uid); prueba("el técnico no ve las empresas de otros", no(r), r);

console.log("Fichas, costos y compras");
r = await tec2.from("fichas").insert({ orden_id: ot.id, trabajo: "x", horas: 1 }).select(); prueba("un técnico no asignado no carga fichas", no(r) || !!r.error, r);
r = await tec.from("fichas").insert({ orden_id: ot.id, trabajo: "Desarmé el cilindro: sello cortado", horas: 2, horas_parada: 2, tecnico_id: jefe.uid }).select().single();
prueba("el técnico asignado carga la ficha (a su nombre)", r.data?.tecnico_id === tec.uid, r);
r = await enc.from("ordenes").select("estado").eq("id", ot.id).single(); prueba("la orden pasa a «en curso»", r.data?.estado === "en_curso", r);
r = await tec.from("fichas").update({ horas: 10 }).eq("orden_id", ot.id).select(); prueba("las fichas no se editan", no(r), r);
r = await tec.from("costos_orden").insert({ orden_id: ot.id, tipo: "repuesto", descripcion: "Kit de sellos", cantidad: 1, costo_unitario: 45000 }).select(); prueba("el técnico carga repuestos usados", filas(r) === 1, r);
r = await tec.from("costos_orden").insert({ orden_id: ot.id, tipo: "servicio", descripcion: "Tornería", costo_unitario: 90000 }).select(); prueba("el técnico no carga servicios externos", no(r) || !!r.error, r);
r = await jefe.from("costos_orden").insert({ orden_id: ot.id, tipo: "servicio", descripcion: "Tornería del vástago", costo_unitario: 90000 }).select(); prueba("el jefe carga el servicio externo", filas(r) === 1, r);
r = await tec.rpc("pedir_repuesto", { p_orden: ot.id, p_descripcion: "Sello principal 80 mm", p_cantidad: 2, p_monto: 120000 }); prueba("el técnico pide un repuesto", !r.error, r.error);
const ped = r.data;
r = await enc.from("ordenes").select("estado").eq("id", ot.id).single(); prueba("la orden pasa a «esperando repuesto»", r.data?.estado === "esperando_repuesto", r);
r = await dir.rpc("resolver_pedido", { p_pedido: ped, p_aprobar: true }); prueba("dirección no aprueba compras", !!r.error);
r = await enc.rpc("resolver_pedido", { p_pedido: ped, p_aprobar: true }); prueba("el encargado no aprueba compras", !!r.error);
r = await jefe.rpc("resolver_pedido", { p_pedido: ped, p_aprobar: true, p_respuesta: "Ok" }); prueba("el jefe aprueba la compra", !r.error, r.error);
r = await enc.rpc("recibir_pedido", { p_pedido: ped }); prueba("el encargado registra que llegó", !r.error, r.error);
r = await enc.from("ordenes").select("estado").eq("id", ot.id).single(); prueba("la orden vuelve a «en curso»", r.data?.estado === "en_curso", r);
r = await jefe.from("pedidos_compra").insert({ empresa_id: emp.INY, descripcion: "Grasa", monto_estimado: 2000000 }).select().single();
prueba("lo que pide el jefe queda aprobado por él (sin tope)", r.data?.estado === "aprobado" && r.data?.resuelto_por === jefe.uid, r);
r = await enc.from("pedidos_compra").insert({ empresa_id: emp.INY, descripcion: "Grasa" }).select(); prueba("el encargado no carga pedidos sueltos (los pide desde una orden)", no(r) || !!r.error, r);
r = await tec.from("fichas").insert({ orden_id: ot.id, trabajo: "Cambié el sello y probé", horas: 3, horas_parada: 3, es_cierre: true, causa: "desgaste" }).select();
prueba("equipo crítico: el cierre sin firma del supervisor se rechaza", !!r.error, r);
r = await tec.from("fichas").insert({ orden_id: ot.id, trabajo: "Cambié el sello y probé", horas: 3, horas_parada: 3, es_cierre: true, causa: "desgaste", supervisor_nombre: "Pedro Supervisor", firma_ruta: `${tec.uid}/firma.png` }).select();
prueba("con la firma del supervisor se cierra", filas(r) === 1, r);
r = await enc.from("ordenes").select("estado").eq("id", ot.id).single(); prueba("la orden queda «verificada por producción»", r.data?.estado === "verificada", r);
r = await jefe.from("equipos").select("estado").eq("id", comp.id).single(); prueba("el equipo vuelve a operativo", r.data?.estado === "operativo", r);
r = await tec.rpc("orden_estado", { p_orden: ot.id, p_estado: "cerrada" }); prueba("el técnico no cierra la orden", !!r.error);
r = await enc.rpc("orden_estado", { p_orden: ot.id, p_estado: "cerrada" }); prueba("el encargado cierra la orden", !r.error, r.error);
r = await tec.from("fichas").insert({ orden_id: ot.id, trabajo: "algo más", horas: 1 }).select(); prueba("no se cargan fichas en una orden cerrada", no(r) || !!r.error, r);
r = await enc.from("ordenes").insert({ equipo_id: comp2.id, titulo: "Ruido en el motor" }).select().single();
const ot2 = r.data;
prueba("orden sin asignar: abierta, prioridad media (no crítico, no parado → baja)", ot2?.estado === "abierta" && ot2?.prioridad === "baja", r);
r = await enc.from("fichas").insert({ orden_id: ot2.id, trabajo: "Trabajo del contratista", horas: 4, contratista_id: null }).select(); prueba("el encargado carga fichas propias", filas(r) === 1, r);
const prov = (await jefe.from("proveedores").insert({ nombre: "Electro Sur" }).select().single()).data;
r = await enc.from("fichas").insert({ orden_id: ot2.id, trabajo: "Rebobinado", horas: 6, contratista_id: prov.id }).select(); prueba("el trabajo de un contratista lo carga el jefe, no el encargado", no(r) || !!r.error, r);
r = await jefe.from("fichas").insert({ orden_id: ot2.id, trabajo: "Rebobinado del motor", horas: 6, contratista_id: prov.id, remito: "R-0001-123" }).select().single(); prueba("el jefe carga el trabajo del contratista", r.data?.contratista_id === prov.id && r.data?.tecnico_id === null, r);
r = await enc.rpc("orden_estado", { p_orden: ot2.id, p_estado: "anulada", p_motivo: "error" }); prueba("el encargado no anula órdenes", !!r.error);
r = await jefe.rpc("orden_estado", { p_orden: ot2.id, p_estado: "anulada", p_motivo: "Cargada dos veces" }); prueba("el jefe anula con motivo", !r.error, r.error);
r = await jefe.from("ordenes").delete().eq("id", ot2.id).select(); prueba("las órdenes no se borran", no(r) || !!r.error, r);

console.log("Movimientos de equipos");
r = await enc.rpc("pedir_prestamo", { p_equipo: apl.id, p_empresa_destino: emp.INY, p_area: null, p_ubicacion: "Nave 1", p_vuelta: null, p_motivo: "pico" }); prueba("el encargado no pide préstamos", !!r.error);
r = await jefe.rpc("pedir_prestamo", { p_equipo: apl.id, p_empresa_destino: emp.INY, p_area: null, p_ubicacion: "Nave 1", p_vuelta: "2026-12-31", p_motivo: "Pico de producción" }); prueba("el jefe pide el préstamo de LIM a INY", !r.error, r.error);
const mov = r.data;
r = await jefe.from("movimientos_equipo").select("estado,resuelto_por").eq("id", mov).single(); prueba("el préstamo que decide el jefe queda aprobado", r.data?.estado === "aprobado" && r.data?.resuelto_por === jefe.uid, r);
r = await dir.rpc("resolver_prestamo", { p_mov: mov, p_aprobar: false, p_respuesta: "no" }); prueba("dirección no aprueba ni rechaza préstamos", !!r.error);
r = await jefe.rpc("mover_equipo", { p_mov: mov, p_accion: "salida" }); prueba("el jefe registra la salida", !r.error, r.error);
r = await tec.from("equipos").select("codigo,empresa_ubicacion_id").eq("id", apl.id); prueba("el técnico de INY ya ve el apilador prestado (el código no cambia)", r.data?.[0]?.codigo === "LIM-APL-001" && r.data[0].empresa_ubicacion_id === emp.INY, r);
r = await jefe.rpc("mover_equipo", { p_mov: mov, p_accion: "vuelta" }); prueba("vuelve a LIM", !r.error, r.error);
r = await tec.from("equipos").select("id").eq("id", apl.id); prueba("y el técnico de INY deja de verlo", no(r), r);
r = await jefe.rpc("pedir_prestamo", { p_equipo: apl.id, p_empresa_destino: emp.PIN, p_area: null, p_ubicacion: null, p_vuelta: null, p_motivo: "Prueba" }); const mov2 = r.data;
r = await jefe.rpc("pedir_prestamo", { p_equipo: apl.id, p_empresa_destino: emp.SAL, p_area: null, p_ubicacion: null, p_vuelta: null, p_motivo: "Otro" }); prueba("no se piden dos préstamos a la vez del mismo equipo", !!r.error);
r = await dir.rpc("cancelar_prestamo", { p_mov: mov2, p_motivo: "x" }); prueba("dirección no cancela préstamos (los aprueba o rechaza)", !!r.error);
r = await jefe.rpc("cancelar_prestamo", { p_mov: mov2, p_motivo: "Ya no hace falta" }); prueba("el jefe cancela un préstamo que no salió", !r.error, r.error);
r = await jefe.rpc("cancelar_prestamo", { p_mov: mov, p_motivo: "x" }); prueba("pero no uno que ya salió y volvió", !!r.error);
r = await jefe.rpc("reparacion_externa", { p_equipo: comp2.id, p_proveedor: prov.id, p_salida: "2026-11-14", p_vuelta: "2026-11-30", p_presupuesto: 250000, p_remito: "R-1", p_motivo: "Rebobinado" }); prueba("el jefe manda a reparar afuera", !r.error, r.error);
r = await jefe.from("equipos").select("estado").eq("id", comp2.id).single(); prueba("el equipo queda en «reparación externa»", r.data?.estado === "reparacion_externa", r);
r = await enc.rpc("baja_equipo", { p_equipo: comp.id, p_motivo: "x", p_destino: "chatarra" }); prueba("el encargado no da de baja", !!r.error);
r = await jefe.rpc("baja_equipo", { p_equipo: comp.id, p_motivo: "viejo", p_destino: "chatarra" }); prueba("la baja exige explicar el motivo", !!r.error);
r = await jefe.rpc("baja_equipo", { p_equipo: comp.id, p_motivo: "Fin de vida útil: cilindro fisurado", p_destino: "venta", p_fecha: "2099-01-01" }); prueba("la fecha de baja no puede ser futura", !!r.error);
r = await jefe.rpc("baja_equipo", { p_equipo: comp.id, p_motivo: "Fin de vida útil: cilindro fisurado", p_destino: "venta", p_receptor: "Chatarrería Sur", p_valor: 350000 });
prueba("baja con motivo, destino, quién lo retira y valor de recupero", !r.error && sql(`select receptor || '|' || valor_recupero::int || '|' || (resuelto_por = '${jefe.uid}') from movimientos_equipo where id = '${r.data}'`) === "Chatarrería Sur|350000|true", r.error);
r = await enc.from("ordenes").insert({ equipo_id: comp.id, titulo: "x" }).select(); prueba("no se crean órdenes de un equipo dado de baja", !!r.error, r);
r = await tec.from("movimientos_equipo").insert({ equipo_id: apl.id, tipo: "baja", estado: "cerrado" }).select(); prueba("los movimientos no se cargan salteando las funciones", no(r) || !!r.error, r);

console.log("Cambiar el usuario de ingreso");
r = await enc.rpc("cambiar_usuario", { p_id: enc.uid, p_usuario: "marta.gil" }); prueba("solo el jefe cambia usuarios (ni el propio)", !!r.error);
r = await jefe.rpc("cambiar_usuario", { p_id: enc.uid, p_usuario: "tecnico" }); prueba("no se repite un usuario existente", !!r.error);
r = await jefe.rpc("cambiar_usuario", { p_id: enc.uid, p_usuario: "Con Espacios" }); prueba("ni se aceptan espacios o mayúsculas raras", !!r.error);
r = await jefe.rpc("cambiar_usuario", { p_id: enc.uid, p_usuario: "marta.gil" }); prueba("el jefe cambia el usuario del encargado", !r.error, r.error);
try { const m = await entrar("marta.gil", "clave-encargado"); prueba("ingresa con el usuario nuevo y la misma contraseña", m.uid === enc.uid); }
catch (e) { prueba("ingresa con el usuario nuevo y la misma contraseña", false, e.message); }
await entrar("encargado").then(() => prueba("y el usuario viejo ya no sirve", false), () => prueba("y el usuario viejo ya no sirve", true));
r = await jefe.rpc("cambiar_usuario", { p_id: jefe.uid, p_usuario: "jefe.mant" }); prueba("el jefe cambia su propio usuario", !r.error, r.error);
r = await jefe.rpc("editar_usuario", { p_id: jefe.uid, p_nombre: "Jefe de Mantenimiento", p_perfil: "jefe", p_telefono: "11 4444-0000", p_empresas: [] }); prueba("y edita sus datos", !r.error, r.error);
r = await jefe.rpc("editar_usuario", { p_id: jefe.uid, p_nombre: "Jefe de Mantenimiento", p_perfil: "encargado", p_telefono: null, p_empresas: [emp.INY] }); prueba("pero no se puede sacar el perfil de jefe", !!r.error);
r = await jefe.rpc("cambiar_usuario", { p_id: jefe.uid, p_usuario: "jefe" }); r = await jefe.rpc("cambiar_usuario", { p_id: enc.uid, p_usuario: "encargado" });
console.log("Desactivar usuarios");
r = await jefe.rpc("estado_usuario", { p_id: op2.uid, p_activo: false }); prueba("el jefe desactiva al operario", !r.error, r.error);
r = await op2.from("equipos").select("id"); prueba("el desactivado ya no ve nada aunque tenga sesión", no(r), r);
await entrar("operario2").then(() => prueba("y no puede ingresar", false), () => prueba("y no puede ingresar", true));
r = await jefe.rpc("estado_usuario", { p_id: jefe.uid, p_activo: false }); prueba("el jefe no se desactiva a sí mismo", !!r.error);

console.log("Apariencia");
const fabrica = JSON.parse((await import("node:fs")).readFileSync(new globalThis.URL("../../src/sistema/fabrica.json", import.meta.url), "utf8"));
r = await anon.from("temas").select("tokens,version").eq("activo", true).single();
prueba("sin sesión se lee el tema activo (pantalla de ingreso)", r.data?.version === 1, r);
prueba("el tema de fábrica de la base es igual al de la app (fabrica.json)", JSON.stringify(r.data?.tokens) === JSON.stringify(fabrica) || JSON.stringify(Object.keys(r.data?.tokens || {}).sort()) === JSON.stringify(Object.keys(fabrica).sort()) && r.data.tokens.areas.mant.principal === fabrica.areas.mant.principal);
r = await anon.from("temas").select("version").eq("activo", false); prueba("sin sesión no se ven las versiones viejas", no(r) || r.data.every((x) => x.version === 1), r);
const nuevo = structuredClone(fabrica); nuevo.areas.mant.principal = "#0B4F8F";
r = await dir.rpc("guardar_tema", { p_tokens: nuevo }); prueba("dirección no cambia la apariencia", !!r.error);
r = await tec.rpc("guardar_tema", { p_tokens: nuevo }); prueba("el técnico no cambia la apariencia", !!r.error);
const ilegible = structuredClone(fabrica); ilegible.colores.claro.tinta = "#C8CDD2";
r = await jefe.rpc("guardar_tema", { p_tokens: ilegible }); prueba("la base no guarda texto ilegible sin confirmar (contraste < 4,5:1)", r.data?.ok === false && r.data.problemas.length > 0, r.data);
r = await jefe.rpc("guardar_tema", { p_tokens: nuevo, p_nota: "Azul más oscuro" }); prueba("el jefe guarda una versión nueva y queda activa", r.data?.ok === true && r.data.version === 2, r);
r = await jefe.from("temas").update({ tokens: ilegible }).eq("version", 2).select(); prueba("una versión guardada no se edita", !!r.error || no(r), r);
r = await jefe.from("temas").delete().eq("version", 1).select(); prueba("el tema de fábrica no se borra", !!r.error || no(r), r);
try { sql("delete from public.temas where de_fabrica"); prueba("ni desde el SQL Editor", false); } catch { prueba("ni desde el SQL Editor", true); }
r = await jefe.rpc("volver_a_tema", { p_version: 1 }); prueba("se vuelve al tema de fábrica con un botón (como versión 3)", r.data?.version === 3, r);
r = await tec.from("preferencias_usuario").upsert({ usuario_id: tec.uid, tema: "oscuro", tamano: "grande" }).select(); prueba("cada usuario guarda su tema y tamaño", filas(r) === 1, r);
r = await tec.from("preferencias_usuario").upsert({ usuario_id: enc.uid, tema: "oscuro" }).select(); prueba("y no puede cambiar las de otro", !!r.error || no(r), r);
r = await enc.from("preferencias_usuario").select("tema"); prueba("ni verlas", no(r), r);

console.log("Registro de cambios");
r = await dir.from("registro_cambios").select("operacion,tabla,resumen,nombre,aprobo_nombre").order("id");
const reg = r.data || [];
prueba("dirección ve el registro", reg.length > 30, r.error);
prueba("registra los ingresos", reg.some((x) => x.operacion === "ingreso" && x.nombre === "Nombre tecnico"));
prueba("registra quién aprobó la compra", reg.some((x) => /^Aprobó el pedido de compra PC-0001/.test(x.resumen) && x.aprobo_nombre === "Jefe de Mantenimiento"), reg.filter((x) => /pedido/.test(x.resumen)));
prueba("registra quién aprobó el préstamo", reg.some((x) => x.tabla === "movimientos_equipo" && /LIM-APL-001/.test(x.resumen) && x.aprobo_nombre === "Jefe de Mantenimiento"), reg.filter((x) => x.tabla === "movimientos_equipo").slice(0, 3));
prueba("registra la baja del equipo", reg.some((x) => /^Dio de baja el equipo INY-COM-001/.test(x.resumen)));
r = await enc.from("registro_cambios").select("id"); prueba("el encargado no ve el registro", no(r), r);
r = await dir.from("registro_cambios").delete().gt("id", 0).select(); prueba("nadie lo borra desde la app", no(r), r);
try { sql("delete from public.registro_cambios"); prueba("ni desde el SQL Editor", false); } catch { prueba("ni desde el SQL Editor", true); }
try { sql("update public.registro_cambios set nombre = 'otro'"); prueba("ni se edita", false); } catch { prueba("ni se edita", true); }
r = await jefe.from("ordenes").select("creado_por,creado_en,modificado_por,modificado_en").eq("id", ot.id).single();
prueba("cada registro tiene creado_por, creado_en, modificado_por y modificado_en", !!(r.data?.creado_por && r.data?.creado_en && r.data?.modificado_por && r.data?.modificado_en), r);

console.log("Avisos");
const avisosDe = (uid, tipo) => Number(sql(`select count(*) from avisos where usuario_id = '${uid}' and tipo = '${tipo}'`));
prueba("máquina parada: avisa al jefe, al encargado y al técnico de la empresa", avisosDe(jefe.uid, "maquina_parada") >= 1 && avisosDe(enc.uid, "maquina_parada") >= 1 && avisosDe(tec.uid, "maquina_parada") >= 1);
prueba("pero no al técnico de otra empresa ni a quien reportó", avisosDe(tec2.uid, "maquina_parada") === 0 && avisosDe(op.uid, "maquina_parada") === 0);
prueba("orden asignada: avisa al técnico", avisosDe(tec.uid, "orden_asignada") >= 1);
prueba("compra por aprobar: avisa al jefe (no a dirección)", avisosDe(jefe.uid, "compra_pendiente") >= 1 && avisosDe(dir.uid, "compra_pendiente") === 0 && avisosDe(enc.uid, "compra_pendiente") === 0);
prueba("compra resuelta: avisa a quien la pidió; los préstamos del jefe no generan avisos de aprobación", avisosDe(tec.uid, "compra_resuelta") >= 1 && avisosDe(dir.uid, "prestamo_pendiente") === 0);
r = await tec.from("avisos").select("usuario_id"); prueba("cada uno ve solo sus avisos", filas(r) > 0 && r.data.every((x) => x.usuario_id === tec.uid), r);
r = await tec.from("avisos").insert({ usuario_id: enc.uid, tipo: "x", titulo: "falso" }).select(); prueba("nadie inventa avisos desde la app", no(r) || !!r.error, r);
r = await tec.rpc("marcar_avisos_leidos", {}); prueba("se marcan como leídos", !r.error && sql(`select count(*) from avisos where usuario_id = '${tec.uid}' and leido_en is null`) === "0", r.error);
prueba("solo los propios", sql(`select count(*) from avisos where usuario_id = '${enc.uid}' and leido_en is not null`) === "0");
r = await tec.rpc("suscribir_push", { p_endpoint: "https://push.ejemplo/abc", p_p256dh: "k", p_auth: "a", p_agente: "prueba" }); prueba("el técnico suscribe su celular", !r.error, r.error);
r = await enc.rpc("suscribir_push", { p_endpoint: "https://push.ejemplo/abc", p_p256dh: "k2", p_auth: "a2" }); prueba("si otro usuario ingresa en ese celular, la suscripción pasa a él", !r.error && sql("select usuario_id from push_suscripciones where endpoint = 'https://push.ejemplo/abc'") === enc.uid, r.error);
r = await tec.from("push_suscripciones").select("id"); prueba("nadie ve las suscripciones de otro", no(r), r);
r = await enc.rpc("suscribir_push", { p_endpoint: "http://malo", p_p256dh: "k", p_auth: "a" }); prueba("se rechazan direcciones inválidas", !!r.error);
r = await jefe.rpc("tomar_avisos", { p_cantidad: 5 }); prueba("solo la función de envío toma los avisos para mandar", !!r.error);
r = await jefe.rpc("avisos_diarios"); prueba("los avisos diarios no se disparan desde la app", !!r.error);
r = await anon.from("servidor").select("*"); const r2 = await jefe.from("servidor").select("*"); prueba("la configuración del servidor no se lee desde la app", (no(r)) && no(r2));
sql("update ordenes set vence = current_date - 3 where numero = 1 and estado not in ('cerrada','anulada','terminada','verificada')");
const nVenc = sql("select count(*) from ordenes where vence < current_date and estado in ('abierta','asignada','esperando_repuesto','en_curso')");
sql("select public.avisos_diarios()");
prueba("avisos diarios: resumen al jefe y a dirección", avisosDe(jefe.uid, "resumen_diario") === 1 && avisosDe(dir.uid, "resumen_diario") === 1 && avisosDe(enc.uid, "resumen_diario") === 0);
prueba("y órdenes vencidas al encargado", nVenc === "0" || avisosDe(enc.uid, "orden_vencida") >= 1, nVenc);

console.log("Siglas de las empresas");
r = await jefe.from("empresas").update({ sigla: "INX" }).eq("id", emp.INY).select(); prueba("una empresa con equipos activos no cambia la sigla", !!r.error, r);
r = await jefe.from("empresas").insert({ sigla: "PRB", nombre: "Empresa de prueba", orden: 9 }).select().single(); const prb = r.data;
r = await jefe.from("equipos").insert({ empresa_duena_id: prb.id, tipo: "BOM", nombre: "Bomba vieja", codigo: "", numero: 0 }).select().single(); const vieja = r.data;
prueba("(preparación: equipo PRB-BOM-001)", vieja?.codigo === "PRB-BOM-001", r);
r = await jefe.rpc("baja_equipo", { p_equipo: vieja.id, p_motivo: "Equipo de prueba, se da de baja", p_destino: "chatarra" });
r = await jefe.from("empresas").update({ sigla: "NVA" }).eq("id", prb.id).select(); prueba("sin equipos activos (solo dados de baja) la sigla se cambia", filas(r) === 1, r);
r = await jefe.from("equipos").insert({ empresa_duena_id: prb.id, tipo: "BOM", nombre: "Bomba nueva", codigo: "", numero: 0 }).select().single();
prueba("el equipo nuevo toma la sigla nueva y empieza en 001; el dado de baja conserva su código", r.data?.codigo === "NVA-BOM-001" && sql(`select codigo from equipos where id = '${vieja.id}'`) === "PRB-BOM-001", r);
r = await jefe.from("empresas").update({ sigla: "PRA" }).eq("id", prb.id).select(); prueba("y con un equipo activo, ya no", !!r.error, r);
r = await tec.from("empresas").update({ nombre: "x" }).eq("id", emp.LIM).select(); prueba("solo el jefe edita empresas", no(r) || !!r.error, r);

console.log("Proveedores y contratistas");
r = await enc.from("proveedores").insert({ nombre: "Contratista del encargado", rubro: "Soldadura" }).select().single(); prueba("el encargado carga un contratista nuevo", !!r.data?.id, r.error);
r = await tec.from("proveedores").insert({ nombre: "Contratista del técnico" }).select(); prueba("el técnico no carga proveedores", no(r) || !!r.error, r);
r = await enc.from("proveedores").update({ activo: false }).eq("nombre", "Contratista del encargado").select(); prueba("solo el jefe los edita o desactiva", no(r) || !!r.error, r);

console.log("Eliminar usuarios");
for (const [u, p] of [["borrable", "operario"], ["con.historia", "operario"]]) await crear(jefe, u, p, ["INY"]);
const borrable = sql("select id from usuarios where usuario = 'borrable'"), conHist = sql("select id from usuarios where usuario = 'con.historia'");
const ch = await entrar("con.historia");
r = await ch.from("reportes_falla").insert({ equipo_id: comp2.id, tipo_falla: "ruido", parada: false, texto: "Reporte de quien después se elimina" }).select().single();
prueba("(preparación: un operario con un reporte cargado)", !!r.data, r.error);
r = await jefe.rpc("eliminar_usuario", { p_id: borrable }); prueba("no se elimina a alguien activo: primero se da de baja", !!r.error);
await jefe.rpc("estado_usuario", { p_id: borrable, p_activo: false }); await jefe.rpc("estado_usuario", { p_id: conHist, p_activo: false });
r = await enc.rpc("eliminar_usuario", { p_id: borrable }); prueba("solo el jefe elimina usuarios", !!r.error);
r = await jefe.rpc("eliminar_usuario", { p_id: jefe.uid }); prueba("el jefe no se elimina a sí mismo", !!r.error);
r = await jefe.rpc("eliminar_usuario", { p_id: borrable });
prueba("sin historia se borra del todo (también su cuenta)", r.data === "borrado" && sql(`select count(*) from usuarios where id = '${borrable}'`) === "0" && sql(`select count(*) from auth.users where id = '${borrable}'`) === "0", r.error || r.data);
r = await jefe.rpc("eliminar_usuario", { p_id: conHist });
prueba("con historia deja de figurar y libera su usuario", r.data === "archivado" && sql(`select eliminado || '|' || (usuario like 'eliminado.%') from usuarios where id = '${conHist}'`) === "true|true", r.error || r.data);
prueba("pero su nombre queda en el historial", sql(`select n.nombre from reportes_falla x join usuarios n on n.id = x.operario_id where x.texto = 'Reporte de quien después se elimina'`) === "Nombre con.historia");
await entrar("con.historia").then(() => prueba("y no puede ingresar", false), () => prueba("y no puede ingresar", true));
r = await jefe.rpc("estado_usuario", { p_id: conHist, p_activo: true }); prueba("un eliminado no se reactiva", !!r.error);
r = await crear(jefe, "con.historia", "operario", ["INY"]); prueba("el usuario liberado se puede volver a usar", !r.error, r.error);
try { sql(`delete from usuarios where id = '${conHist}'`); prueba("fuera de eliminar_usuario, los usuarios no se borran", false); } catch { prueba("fuera de eliminar_usuario, los usuarios no se borran", true); }

console.log("Preventivos");
r = await enc.from("preventivos").insert({ equipo_id: comp2.id, titulo: "x", frecuencia: 1, unidad: "meses" }).select(); prueba("el encargado no arma el plan (lo cambia el jefe)", no(r) || !!r.error, r);
r = await jefe.from("preventivos").insert({ equipo_id: comp2.id, titulo: "Revisión de correas", frecuencia: 1, unidad: "meses", ultima_fecha: "2026-01-01" }).select().single();
const prev = r.data; prueba("el jefe carga una tarea preventiva", !!prev?.id, r.error);
prueba("vencida según la base", sql(`select public.preventivo_estado(p, e.horometro) from preventivos p join equipos e on e.id = p.equipo_id where p.id = '${prev.id}'`) === "vencida");
r = await tec.from("preventivos").select("id").eq("id", prev.id); prueba("el técnico de la empresa la ve", filas(r) === 1, r);
r = await tec2.from("preventivos").select("id").eq("id", prev.id); prueba("el de otra empresa no", no(r), r);
r = await op.from("preventivos").select("id"); prueba("el operario no ve el plan", no(r), r);
r = await enc.from("ordenes").insert({ equipo_id: comp2.id, preventivo_id: prev.id, titulo: "Preventivo: correas", tipo: "correctiva" }).select().single();
prueba("el encargado genera la orden (queda como preventiva)", r.data?.tipo === "preventiva", r.error);
r = await enc.from("ordenes").insert({ equipo_id: comp2.id, preventivo_id: prev.id, titulo: "Otra vez" }).select(); prueba("no se generan dos órdenes abiertas para la misma tarea", !!r.error, r);
r = await tec.rpc("preventivo_hecho", { p_id: prev.id }); prueba("el técnico no registra preventivos hechos a mano", !!r.error);
r = await enc.rpc("preventivo_hecho", { p_id: prev.id, p_fecha: "2026-11-10" }); prueba("el encargado sí (por ejemplo, al cargar el plan)", !r.error && sql(`select ultima_fecha from preventivos where id = '${prev.id}'`) === "2026-11-10", r.error);
r = await jefe.from("preventivos").delete().eq("id", prev.id).select(); prueba("las tareas no se borran (se quitan del plan)", no(r) || !!r.error, r);
sql("select public.avisos_diarios()");
prueba("el resumen diario cuenta los preventivos vencidos", /preventivos vencidos/.test(sql(`select cuerpo from avisos where usuario_id = '${jefe.uid}' and tipo = 'resumen_diario' order by id desc limit 1`)));

console.log("Indicadores");
r = await jefe.from("facturacion").insert({ empresa_id: emp.INY, mes: "2026-10-01", monto: 5000000 }).select().single();
const fac = r.data; prueba("el jefe carga la facturación del mes", !!fac?.id, r.error);
r = await jefe.from("facturacion").insert({ empresa_id: emp.INY, mes: "2026-10-01", monto: 1 }).select(); prueba("una sola por empresa y mes", !!r.error, r);
r = await jefe.from("facturacion").insert({ empresa_id: emp.INY, mes: "2026-09-15", monto: 1 }).select(); prueba("el mes va como primer día", !!r.error, r);
r = await dir.from("facturacion").select("monto").eq("id", fac.id); prueba("dirección la ve", filas(r) === 1, r);
r = await dir.from("facturacion").update({ monto: 1 }).eq("id", fac.id).select(); prueba("dirección no la cambia", no(r), r);
r = await enc.from("facturacion").select("id"); prueba("el encargado no ve la facturación", no(r), r);
r = await tec.from("facturacion").select("id"); prueba("el técnico tampoco", no(r), r);
r = await enc.from("facturacion").insert({ empresa_id: emp.INY, mes: "2026-08-01", monto: 1 }).select(); prueba("ni la carga", no(r) || !!r.error, r);
r = await jefe.from("facturacion").update({ monto: 5200000 }).eq("id", fac.id).select().single(); prueba("el jefe la corrige", Number(r.data?.monto) === 5200000, r.error);
r = await jefe.from("facturacion").delete().eq("id", fac.id).select(); prueba("no se borra", no(r) || !!r.error, r);
prueba("queda en el historial de modificaciones", Number(sql(`select count(*) from registro_cambios where tabla = 'facturacion' and registro = '${fac.id}'`)) >= 2);
r = await jefe.from("equipos").update({ horas_semana: 90, valor_reposicion: 2500000 }).eq("id", comp2.id).select().single();
prueba("el jefe carga horas de operación y valor de reposición del equipo", Number(r.data?.horas_semana) === 90 && Number(r.data?.valor_reposicion) === 2500000, r.error);
r = await jefe.from("equipos").update({ horas_semana: 200 }).eq("id", comp2.id).select(); prueba("no más de 168 horas por semana", !!r.error, r);
r = await enc.from("equipos").update({ valor_reposicion: 1 }).eq("id", comp2.id).select(); prueba("el encargado no cambia el valor de reposición", no(r), r);
r = await enc.from("ordenes").insert({ equipo_id: comp2.id, titulo: "Con horas estimadas", horas_estimadas: 3.5 }).select().single();
const otH = r.data; prueba("el encargado carga las horas estimadas de una orden", Number(otH?.horas_estimadas) === 3.5, r.error);
r = await enc.from("ordenes").update({ horas_estimadas: 5 }).eq("id", otH.id).select().single(); prueba("y las corrige después", Number(r.data?.horas_estimadas) === 5, r.error);
r = await tec.from("ordenes").update({ horas_estimadas: 1 }).eq("id", otH.id).select(); prueba("el técnico no", no(r), r);
prueba("los parámetros de los indicadores vienen cargados", sql("select count(*) from config where clave like 'kpi_%'") === "4");

console.log("Tipos de orden: predictiva y calibración");
for (const tipo of ["predictiva", "calibracion"]) {
  r = await enc.from("ordenes").insert({ equipo_id: comp2.id, titulo: "Orden " + tipo, tipo }).select().single();
  prueba(`se crea una orden ${tipo}`, r.data?.tipo === tipo, r.error);
}
r = await enc.from("ordenes").insert({ equipo_id: comp2.id, titulo: "Tipo inventado", tipo: "otra" }).select(); prueba("un tipo que no existe no", no(r), r);

console.log("Checklists y mediciones");
const pasos = [{ id: "p1", texto: "Ajustar correas", tipo: "check" }, { id: "p2", texto: "Presión de aceite", tipo: "medicion", unidad: "bar", min: 2, max: 4 }];
r = await jefe.from("preventivos").update({ pasos, kit: [], horas_estimadas: 1.5 }).eq("id", prev.id).select().single(); prueba("el jefe carga los pasos del checklist de una tarea", r.data?.pasos?.length === 2, r.error);
r = await enc.from("ordenes").insert({ equipo_id: comp2.id, titulo: "Revisión con checklist", tipo: "preventiva", asignado_a: tec.uid }).select().single();
const otM = r.data; prueba("(preparación: orden asignada al técnico)", !!otM?.id, r.error);
const med = (c, x) => c.from("mediciones").insert({ equipo_id: comp2.id, origen: "preventivo", orden_id: otM.id, tipo: "medicion", paso: "Presión de aceite", unidad: "bar", minimo: 2, maximo: 4, ...x }).select().single();
r = await med(tec, { valor: 3.1 }); prueba("el técnico carga una medición dentro del rango", r.data && r.data.fuera_rango === false, r.error);
r = await med(tec, { valor: 5.6, fuera_rango: false }); const fuera = r.data;
prueba("fuera de rango lo calcula la base (aunque la app mande otra cosa)", fuera?.fuera_rango === true, r.error);
const otAlarma = sql(`select alarma_orden_id from mediciones where id = '${fuera.id}'`);
prueba("y crea sola una orden correctiva", sql(`select tipo || '|' || titulo from ordenes where id = '${otAlarma}'`) === "correctiva|Medición fuera de rango: Presión de aceite");
prueba("avisa al jefe", sql(`select count(*) from avisos where usuario_id = '${jefe.uid}' and tipo = 'medicion_fuera_rango'`) === "1");
r = await med(tec, { valor: 6 }); prueba("otra lectura mala del mismo punto no duplica la orden", sql(`select count(*) from ordenes where titulo = 'Medición fuera de rango: Presión de aceite'`) === "1", r.error);
r = await med(tec2, { valor: 3 }); prueba("el técnico de otra empresa no carga mediciones", no(r) || !!r.error, r);
r = await op.from("mediciones").insert({ equipo_id: comp2.id, origen: "preventivo", tipo: "check", paso: "x", ok: true }).select(); prueba("el operario no carga mediciones de preventivos", no(r) || !!r.error, r);
r = await op.from("mediciones").insert({ equipo_id: comp2.id, origen: "turno", tipo: "check", paso: "Sin pérdidas de aceite", ok: false, nota: "gotea abajo" }).select().single();
prueba("el operario hace su checklist de inicio de turno", !!r.data, r.error);
prueba("un punto con problema genera un reporte de falla a su nombre", sql(`select operario_id || '|' || estado from reportes_falla where id = (select alarma_reporte_id from mediciones where id = '${r.data.id}')`) === `${op.uid}|nuevo`);
r = await op.from("mediciones").select("id"); prueba("el operario ve solo lo suyo", filas(r) === 1, r);
r = await dir.from("mediciones").select("id"); prueba("dirección ve las mediciones", filas(r) === 4, r);
r = await tec.from("mediciones").update({ valor: 1 }).eq("id", fuera.id).select(); prueba("las mediciones no se corrigen", no(r), r);
r = await jefe.from("mediciones").delete().eq("id", fuera.id).select(); prueba("ni se borran", no(r) || !!r.error, r);
r = await op.rpc("cargar_horometro", { p_equipo: comp2.id, p_valor: 300 }); prueba("el operario carga el horómetro", !r.error, r.error);
r = await tec.rpc("cargar_horometro", { p_equipo: comp2.id, p_valor: 30 }); prueba("una lectura menor que la anterior se rechaza (error de tipeo)", !!r.error && /menor que la anterior/.test(r.error.message), r.error);
r = await jefe.rpc("cargar_horometro", { p_equipo: comp2.id, p_valor: 30 }); prueba("el jefe sí la corrige", !r.error, r.error);
r = await op2.rpc("cargar_horometro", { p_equipo: comp2.id, p_valor: 400 }); prueba("el operario de otra empresa no", !!r.error);
r = await jefe.from("tipos_equipo").update({ checklist_turno: [{ id: "t1", texto: "Nivel de aceite", tipo: "check" }] }).eq("sigla", "COM").select(); prueba("el jefe arma el checklist de turno de un tipo de equipo", filas(r) === 1, r.error);
r = await enc.from("tipos_equipo").update({ checklist_turno: [] }).eq("sigla", "COM").select(); prueba("el encargado no", no(r), r);

console.log("Órdenes preventivas automáticas y programación");
r = await jefe.from("preventivos").insert({ equipo_id: comp2.id, titulo: "Cambio de filtro", frecuencia: 2, unidad: "semanas", ultima_fecha: "2026-01-01", horas_estimadas: 2, asignado_a: tec.uid }).select().single();
const prevA = r.data;
r = await tec.rpc("generar_preventivos"); prueba("el técnico no genera órdenes en lote", !!r.error);
r = await enc.rpc("generar_preventivos"); prueba("el encargado genera las de las tareas próximas o vencidas", r.data >= 1, r.error);
prueba("con sus horas estimadas y asignada al técnico de la tarea", sql(`select horas_estimadas || '|' || estado || '|' || asignado_a from ordenes where preventivo_id = '${prevA.id}'`) === `2.00|asignada|${tec.uid}`);
r = await enc.rpc("generar_preventivos"); prueba("no se duplican", r.data === 0, r);
sql(`update ordenes set estado = 'anulada' where preventivo_id = '${prevA.id}'`);
sql("select public.avisos_diarios()");
prueba("la tarea diaria las genera sola", sql(`select count(*) from ordenes where preventivo_id = '${prevA.id}' and estado = 'asignada'`) === "1");
prueba("y lo cuenta en el resumen", /órdenes preventivas nuevas/.test(sql(`select cuerpo from avisos where usuario_id = '${jefe.uid}' and tipo = 'resumen_diario' order by id desc limit 1`)));
sql(`update ordenes set estado = 'anulada' where preventivo_id = '${prevA.id}'`); sql(`update config set valor = 'false' where clave = 'prev_auto'`);
sql("select public.avisos_diarios()");
prueba("si se desactiva, no", sql(`select count(*) from ordenes where preventivo_id = '${prevA.id}' and estado = 'asignada'`) === "0");
sql(`update config set valor = 'true' where clave = 'prev_auto'`);
r = await enc.from("ordenes").update({ programada: "2026-12-02" }).eq("id", otM.id).select().single(); prueba("el encargado programa el día de una orden", r.data?.programada === "2026-12-02", r.error);
r = await tec.from("ordenes").update({ programada: "2026-12-03" }).eq("id", otM.id).select(); prueba("el técnico no", no(r), r);

console.log("Stock de repuestos");
r = await enc.from("repuestos").insert({ codigo: "ROD-6205", nombre: "Rodamiento 6205 2RS", stock: 100, minimo: 2, punto_pedido: 5, empresa_id: emp.INY }).select().single();
const rod = r.data; prueba("el encargado da de alta un repuesto (el stock arranca en 0)", Number(rod?.stock) === 0, r.error);
r = await tec.from("repuestos").insert({ nombre: "Otro" }).select(); prueba("el técnico no da de alta repuestos", no(r) || !!r.error, r);
r = await jefe.from("repuestos").update({ stock: 50 }).eq("id", rod.id).select(); prueba("el stock no se cambia a mano", !!r.error, r);
const movS = (c, x) => c.from("movimientos_stock").insert({ repuesto_id: rod.id, ...x }).select().single();
r = await movS(enc, { tipo: "ingreso", cantidad: 10, costo_unitario: 500 }); prueba("ingreso de 10", sql(`select stock || '|' || costo_unitario from repuestos where id = '${rod.id}'`) === "10.000|500.00", r.error);
r = await movS(tec, { tipo: "ingreso", cantidad: 10 }); prueba("el técnico no registra ingresos", no(r) || !!r.error, r);
r = await movS(tec, { tipo: "consumo", cantidad: 3, orden_id: otM.id }); prueba("el técnico usa 3 en su orden", sql(`select stock from repuestos where id = '${rod.id}'`) === "7.000", r.error);
prueba("y el costo se suma solo a la orden", sql(`select cantidad || '|' || costo_unitario from costos_orden where orden_id = '${otM.id}' and descripcion like 'ROD-6205%'`) === "3.000|500.00");
r = await movS(tec, { tipo: "consumo", cantidad: 20, orden_id: otM.id }); prueba("no se usa más de lo que hay", !!r.error && /No hay stock suficiente/.test(r.error.message), r.error);
r = await movS(tec2, { tipo: "consumo", cantidad: 1, orden_id: otM.id }); prueba("otro técnico no usa repuestos en una orden ajena", no(r) || !!r.error, r);
r = await movS(tec, { tipo: "devolucion", cantidad: 1, orden_id: otM.id }); prueba("devuelve 1 sin usar: vuelve al stock y se descuenta del costo",
  sql(`select stock from repuestos where id = '${rod.id}'`) === "8.000" && sql(`select cantidad from costos_orden where orden_id = '${otM.id}' and descripcion like 'ROD-6205%'`) === "2.000", r.error);
r = await movS(tec, { tipo: "devolucion", cantidad: 5, orden_id: otM.id }); prueba("no se devuelve más de lo usado", !!r.error, r);
r = await movS(enc, { tipo: "ajuste", cantidad: 4, nota: "Conteo físico" }); prueba("ajuste por conteo físico", sql(`select stock from repuestos where id = '${rod.id}'`) === "4.000", r.error);
prueba("al cruzar el punto de pedido avisa stock bajo", sql(`select count(*) from avisos where usuario_id = '${jefe.uid}' and tipo = 'stock_bajo'`) === "1");
r = await enc.rpc("pedir_reposicion", { p_repuesto: rod.id, p_cantidad: 10 }); const pedRep = r.data;
prueba("el encargado pide la reposición (con el costo conocido)", sql(`select estado || '|' || monto_estimado from pedidos_compra where id = '${pedRep}'`) === "pendiente|5000.00", r.error);
r = await enc.rpc("pedir_reposicion", { p_repuesto: rod.id, p_cantidad: 10 }); prueba("no se piden dos veces", !!r.error);
r = await tec.rpc("pedir_reposicion", { p_repuesto: rod.id, p_cantidad: 1 }); prueba("el técnico no pide reposición", !!r.error);
sql(`update config set valor = '100000' where clave = 'compras_tope_jefe'`);
r = await jefe.rpc("resolver_pedido", { p_pedido: pedRep, p_aprobar: true }); prueba("(el jefe lo aprueba, debajo de su tope)", !r.error, r.error);
sql(`update config set valor = 'null' where clave = 'compras_tope_jefe'`);
r = await enc.rpc("recibir_pedido", { p_pedido: pedRep }); prueba("al recibir el pedido, entra al stock", sql(`select stock from repuestos where id = '${rod.id}'`) === "14.000", r.error);
r = await dir.from("movimientos_stock").select("id"); prueba("dirección ve los movimientos", filas(r) >= 5, r);
r = await op.from("repuestos").select("id"); prueba("el operario no ve el stock", no(r), r);

console.log("Aprender de las fallas");
for (let i = 0; i < 2; i++) await jefe.from("ordenes").insert({ equipo_id: apl.id, titulo: "Falla " + i, tipo: "correctiva" });
prueba("dos correctivas todavía no son falla repetida", sql(`select count(*) from avisos where tipo = 'falla_repetida' and url like '%${apl.id}'`) === "0");
await jefe.from("ordenes").insert({ equipo_id: apl.id, titulo: "Falla 3", tipo: "correctiva" });
prueba("la tercera en 90 días avisa falla repetida", Number(sql(`select count(*) from avisos where usuario_id = '${jefe.uid}' and tipo = 'falla_repetida' and url like '%${apl.id}'`)) === 1);
r = await enc.from("analisis_falla").insert({ equipo_id: comp.id, problema: "Se corta la correa", porques: ["Se recalienta", "Desalineada"], causa_raiz: "Base floja", accion: "Ajustar la base" }).select().single();
const an = r.data; prueba("el encargado carga un análisis de causa raíz (5 porqués)", !!an?.id, r.error);
r = await tec.from("analisis_falla").insert({ equipo_id: comp.id, problema: "x" }).select(); prueba("el técnico no", no(r) || !!r.error, r);
r = await dir.from("analisis_falla").select("id"); prueba("dirección lo ve", filas(r) === 1, r);
r = await enc.from("analisis_falla").update({ estado: "cerrado" }).eq("id", an.id).select(); prueba("se cierra", filas(r) === 1, r.error);
r = await tec.from("fichas").insert({ orden_id: otM.id, es_cierre: true, trabajo: "Listo", causa: "desgaste", prevenible: "quizas" }).select(); prueba("«¿se podía prevenir?» solo acepta sí, no o no sé", !!r.error, r);
r = await tec.from("fichas").insert({ orden_id: otM.id, es_cierre: true, trabajo: "Listo", prevenible: "si" }).select();
prueba("toda orden (aunque el equipo no sea crítico) se cierra con la firma del responsable del área", !!r.error && /firma del responsable/.test(r.error.message), r);
r = await tec.from("fichas").insert({ orden_id: otM.id, es_cierre: true, trabajo: "Listo", prevenible: "si", bloqueo_verificado: true, supervisor_nombre: "Responsable de área", firma_ruta: `${tec.uid}/firma-m.png` }).select().single();
prueba("con la firma se cierra, y la causa ya no es obligatoria", !!r.data?.id && r.data.causa === null, r.error);
prueba("la ficha de cierre guarda si se podía prevenir y la confirmación del bloqueo", r.data?.prevenible === "si" && r.data?.bloqueo_verificado === true, r.error);
r = await movS(tec, { tipo: "consumo", cantidad: 1, orden_id: otM.id }); prueba("a una orden terminada se le puede sumar un repuesto que faltó cargar", !r.error, r.error);
await enc.rpc("orden_estado", { p_orden: otM.id, p_estado: "cerrada" });
r = await movS(tec, { tipo: "consumo", cantidad: 1, orden_id: otM.id }); prueba("a una cerrada, no", !!r.error, r);

console.log("Reabrir y eliminar órdenes mal cerradas");
r = await enc.rpc("reabrir_orden", { p_orden: otM.id, p_motivo: "x" }); prueba("el encargado no reabre una orden cerrada", !!r.error, r);
r = await jefe.rpc("reabrir_orden", { p_orden: otM.id, p_motivo: " " }); prueba("sin motivo no se reabre", !!r.error, r);
r = await jefe.rpc("reabrir_orden", { p_orden: otM.id, p_motivo: "Se cerró antes de tiempo" });
prueba("el jefe la reabre: vuelve a «en curso» y la ficha de cierre pasa a ficha común, sin firma",
  !r.error && sql(`select estado from ordenes where id = '${otM.id}'`) === "en_curso"
  && sql(`select count(*) filter (where es_cierre) || '|' || count(*) filter (where trabajo like '%Cierre anulado el %: Se cerró antes de tiempo]' and firma_ruta is null and supervisor_nombre is null) from fichas where orden_id = '${otM.id}'`) === "0|1"
  && Array.isArray(r.data) && r.data.length === 1, r.error || JSON.stringify(r.data));
r = await movS(tec, { tipo: "consumo", cantidad: 1, orden_id: otM.id }); prueba("reabierta, se le pueden volver a cargar repuestos", !r.error, r.error);
const stockAntes = Number(sql(`select stock from repuestos where id = '${rod.id}'`));
const usado = Number(sql(`select coalesce(sum(case tipo when 'consumo' then cantidad else -cantidad end), 0) from movimientos_stock where orden_id = '${otM.id}' and tipo in ('consumo','devolucion')`));
const numM = Number(sql(`select numero from ordenes where id = '${otM.id}'`));
r = await enc.rpc("eliminar_orden", { p_orden: otM.id, p_numero: numM }); prueba("el encargado no elimina órdenes", !!r.error, r);
r = await jefe.rpc("eliminar_orden", { p_orden: otM.id, p_numero: numM + 1 }); prueba("con otro número no se elimina", !!r.error && /no coincide/.test(r.error.message), r);
r = await jefe.from("ordenes").delete().eq("id", otM.id).select(); prueba("borrarla directo sigue sin poderse", no(r) && sql(`select count(*) from ordenes where id = '${otM.id}'`) === "1", r);
r = await jefe.rpc("eliminar_orden", { p_orden: otM.id, p_numero: numM });
prueba("el jefe elimina la orden con sus fichas, costos y mediciones", !r.error && sql(`select count(*) from ordenes where id = '${otM.id}'`) === "0"
  && sql(`select count(*) from fichas where orden_id = '${otM.id}'`) === "0" && sql(`select count(*) from costos_orden where orden_id = '${otM.id}'`) === "0"
  && sql(`select count(*) from mediciones where orden_id = '${otM.id}'`) === "0", r.error);
prueba("los repuestos que usó vuelven al stock", usado > 0 && Number(sql(`select stock from repuestos where id = '${rod.id}'`)) === stockAntes + usado, `${stockAntes} + ${usado}`);
prueba("y sus movimientos quedan en el historial, con la nota", sql(`select count(*) from movimientos_stock where repuesto_id = '${rod.id}' and orden_id is null and nota like '%OT-${String(numM).padStart(4, "0")} (eliminada)%'`) !== "0"
  && sql(`select count(*) from movimientos_stock where repuesto_id = '${rod.id}' and tipo = 'ajuste' and nota like '%al stock: se eliminó la OT-${String(numM).padStart(4, "0")}'`) === "1");

console.log("Plantillas por tipo de equipo");
r = await jefe.from("plantillas_preventivo").insert({ tipo_equipo: "COM", titulo: "Purgar condensado", frecuencia: 1, unidad: "semanas", pasos }).select().single();
const pl = r.data; prueba("el jefe crea una plantilla para los compresores", !!pl?.id, r.error);
r = await enc.from("plantillas_preventivo").insert({ tipo_equipo: "COM", titulo: "x", frecuencia: 1, unidad: "meses" }).select(); prueba("el encargado no", no(r) || !!r.error, r);
r = await jefe.rpc("aplicar_plantilla", { p_plantilla: pl.id }); prueba("aplicada a los compresores (no a los dados de baja)", r.data === 1 && sql(`select count(*) from preventivos where plantilla_id = '${pl.id}' and equipo_id = '${comp.id}'`) === "0", r);
r = await jefe.rpc("aplicar_plantilla", { p_plantilla: pl.id }); prueba("aplicarla otra vez no duplica", r.data === 0, r);
r = await enc.rpc("aplicar_plantilla", { p_plantilla: pl.id }); prueba("solo el jefe la aplica", !!r.error);
r = await alta(jefe, "INY", "COM", "media"); prueba("un compresor nuevo recibe sus tareas solo", sql(`select count(*) from preventivos where equipo_id = '${r.data?.id}' and plantilla_id = '${pl.id}'`) === "1", r.error);
await jefe.from("plantillas_preventivo").update({ frecuencia: 2 }).eq("id", pl.id);
r = await jefe.rpc("aplicar_plantilla", { p_plantilla: pl.id, p_actualizar: true }); prueba("los cambios de la plantilla se pasan a las tareas", sql(`select string_agg(distinct frecuencia::text, ',') from preventivos where plantilla_id = '${pl.id}'`) === "2", r.error);

console.log("Vencimientos legales");
const hoyBA = sql("select (now() at time zone 'America/Argentina/Buenos_Aires')::date");
r = await jefe.from("vencimientos").insert({ empresa_id: emp.INY, categoria: "matafuegos", descripcion: "Recarga de matafuegos planta 1", vence: hoyBA, frecuencia_meses: 12 }).select().single();
const ven = r.data; prueba("el jefe carga un vencimiento", !!ven?.id, r.error);
r = await enc.from("vencimientos").insert({ empresa_id: emp.INY, categoria: "otro", descripcion: "x", vence: hoyBA }).select(); prueba("el encargado no los carga", no(r) || !!r.error, r);
r = await enc.from("vencimientos").select("id"); prueba("pero los ve", filas(r) === 1, r);
r = await tec2.from("vencimientos").select("id"); prueba("el de otra empresa no", no(r), r);
sql("select public.avisos_diarios()");
prueba("la tarea diaria avisa el vencimiento", sql(`select count(*) from avisos where usuario_id = '${enc.uid}' and tipo = 'vencimiento'`) === "1");
r = await jefe.from("vencimientos").update({ ultima_fecha: hoyBA, vence: "2027-11-30" }).eq("id", ven.id).select(); prueba("al renovarlo se carga la fecha nueva", filas(r) === 1, r.error);
r = await jefe.from("vencimientos").delete().eq("id", ven.id).select(); prueba("no se borran", no(r) || !!r.error, r);

console.log("Bloqueo de energías");
r = await jefe.from("equipos").update({ bloqueo: { energias: [{ tipo: "electrica", punto: "Tablero TG-3, llave Q5" }], epp: "Guantes dieléctricos" } }).eq("id", comp2.id).select(); prueba("el jefe carga el procedimiento de bloqueo del equipo", filas(r) === 1, r.error);
r = await enc.from("equipos").update({ bloqueo: null }).eq("id", comp2.id).select(); prueba("el encargado no lo cambia", no(r), r);

console.log("Olvidé mi contraseña");
r = await anon.rpc("pedir_nueva_clave", { p_usuario: " Operario " }); prueba("sin sesión se puede pedir una contraseña nueva", !r.error, r.error);
prueba("queda el pedido y le llega el aviso al jefe", sql("select count(*) from pedidos_clave where atendido_en is null") === "1"
  && sql(`select count(*) from avisos where usuario_id = '${jefe.uid}' and tipo = 'pedido_clave'`) === "1");
r = await anon.rpc("pedir_nueva_clave", { p_usuario: "operario" }); prueba("pedirlo otra vez enseguida no duplica", !r.error && sql("select count(*) from pedidos_clave") === "1", r.error);
r = await anon.rpc("pedir_nueva_clave", { p_usuario: "no-existe" }); prueba("un usuario inexistente responde igual (sin revelar nada)", !r.error && sql("select count(*) from pedidos_clave") === "1", r.error);
r = await anon.rpc("pedir_nueva_clave", { p_usuario: "operario2" }); prueba("un usuario dado de baja tampoco genera pedido", !r.error && sql("select count(*) from pedidos_clave") === "1", r.error);
r = await anon.from("pedidos_clave").select("*"); prueba("sin sesión no se ven los pedidos", no(r), r);
r = await enc.from("pedidos_clave").select("*"); prueba("el encargado no los ve", no(r), r);
r = await jefe.from("pedidos_clave").select("*"); prueba("el jefe sí", filas(r) === 1, r);
r = await anon.from("pedidos_clave").insert({ usuario_id: jefe.uid }).select(); prueba("no se cargan a mano", !!r.error, r);
r = await enc.rpc("descartar_pedido_clave", { p_usuario: op.uid }); prueba("el encargado no los descarta", !!r.error, r);
r = await jefe.rpc("restablecer_clave", { p_id: op.uid, p_clave: "clave-operario" }); prueba("al ponerle la contraseña nueva el pedido queda atendido", !r.error && sql("select count(*) from pedidos_clave where atendido_en is null") === "0", r.error);

console.log("Borrar avisos");
const idAviso = sql(`insert into avisos (usuario_id, tipo, titulo) values ('${jefe.uid}', 'prueba', 'Para borrar') returning id`);
r = await enc.from("avisos").delete().eq("id", idAviso).select(); prueba("nadie borra los avisos de otro", no(r) && sql(`select count(*) from avisos where id = ${idAviso}`) === "1", r);
r = await jefe.from("avisos").delete().eq("id", idAviso).select(); prueba("cada uno borra los suyos", filas(r) === 1 && sql(`select count(*) from avisos where id = ${idAviso}`) === "0", r);

console.log("Recuperar la contraseña por mail");
r = await tec.rpc("poner_mail", { p_usuario: tec.uid, p_email: " Tecnico@Ejemplo.com " }); prueba("cada uno carga su mail", !r.error, r.error);
r = await tec.rpc("poner_mail", { p_usuario: enc.uid, p_email: "otro@ejemplo.com" }); prueba("no se carga el mail de otro", !!r.error, r);
r = await jefe.rpc("poner_mail", { p_usuario: enc.uid, p_email: "encargado@ejemplo.com" }); prueba("el jefe carga el de cualquiera", !r.error, r.error);
r = await jefe.rpc("poner_mail", { p_usuario: op.uid, p_email: "tecnico@ejemplo.com" }); prueba("dos usuarios no comparten mail", !!r.error, r);
r = await jefe.rpc("poner_mail", { p_usuario: op.uid, p_email: "no-es-un-mail" }); prueba("un mail mal escrito se rechaza", !!r.error, r);
r = await tec.from("mails_usuarios").select("*"); prueba("cada uno ve solo su mail", filas(r) === 1 && r.data[0].email === "tecnico@ejemplo.com", r);
r = await enc.from("mails_usuarios").select("*"); prueba("el encargado no ve el mail de los demás", filas(r) === 1, r);
r = await jefe.from("mails_usuarios").select("*"); prueba("el jefe ve todos", filas(r) === 2, r);
r = await anon.from("mails_usuarios").select("*"); prueba("sin sesión no se ven los mails", no(r), r);
r = await anon.rpc("preparar_recuperacion", { p_usuario: "tecnico" }); prueba("sin sesión no se crea un enlace (solo la función de Supabase)", !!r.error, r);
r = await jefe.rpc("preparar_recuperacion", { p_usuario: "tecnico" }); prueba("ni con sesión", !!r.error, r);
const prep = (u) => sql(`select coalesce(string_agg(email || '|' || usuario || '|' || token, ','), '') from public.preparar_recuperacion('${u}')`);
let x = prep("TECNICO@ejemplo.com").split("|");
prueba("con el mail también se encuentra al usuario y sale el enlace a su mail", x[0] === "tecnico@ejemplo.com" && x[1] === "tecnico" && x[2]?.length === 64, x);
prueba("se guarda solo el hash del código", sql(`select count(*) from recuperaciones_clave where token_hash = '${x[2]}'`) === "0");
r = await anon.from("recuperaciones_clave").select("*"); prueba("los enlaces no se leen desde la app", no(r), r);
r = await anon.rpc("recuperar_clave", { p_token: x[2], p_clave: "corta" }); prueba("la contraseña nueva tiene que tener 8 caracteres", !!r.error, r);
r = await anon.rpc("recuperar_clave", { p_token: "0".repeat(64), p_clave: "nueva-clave-tec" }); prueba("un código inventado no sirve", !!r.error, r);
r = await anon.rpc("recuperar_clave", { p_token: x[2], p_clave: "nueva-clave-tec" }); prueba("con el enlace se pone la contraseña nueva", !r.error && r.data === "tecnico", r);
let t2 = await entrar("tecnico", "nueva-clave-tec").then(() => true, () => false); prueba("y se ingresa con ella", t2);
r = await anon.rpc("recuperar_clave", { p_token: x[2], p_clave: "otra-clave-tec" }); prueba("el enlace sirve una sola vez", !!r.error, r);
x = prep("tecnico").split("|"); sql(`update recuperaciones_clave set vence_en = now() - interval '1 minute' where usado_en is null`);
r = await anon.rpc("recuperar_clave", { p_token: x[2], p_clave: "otra-clave-tec" }); prueba("un enlace vencido no sirve", !!r.error, r);
prep("tecnico"); prueba("más de 3 enlaces por hora no se mandan", prep("tecnico") === "", sql("select count(*) from recuperaciones_clave"));
sql("delete from avisos where tipo = 'pedido_clave'");
prueba("si no tiene mail no sale enlace y le avisa al jefe", prep("tecnico2") === "" && sql(`select count(*) from avisos where usuario_id = '${jefe.uid}' and tipo = 'pedido_clave'`) === "1");
prueba("un usuario que no existe no genera nada", prep("nadie@ejemplo.com") === "" && prep("nadie") === "");
r = await anon.rpc("pedir_nueva_clave", { p_usuario: "encargado@ejemplo.com" }); prueba("el pedido al jefe también acepta el mail", !r.error && sql(`select count(*) from pedidos_clave p join usuarios u on u.id = p.usuario_id where u.usuario = 'encargado'`) === "1", r.error);
r = await tec.rpc("poner_mail", { p_usuario: tec.uid, p_email: "" }); prueba("vaciarlo lo borra", !r.error && sql(`select count(*) from mails_usuarios where usuario_id = '${tec.uid}'`) === "0", r.error);
sql(`update auth.users set encrypted_password = extensions.crypt('clave-tecnico', extensions.gen_salt('bf', 10)) where email = '${email("tecnico")}'`);

console.log("Borrar intervenciones del historial (con autorización del jefe)");
r = await enc.from("ordenes").insert({ equipo_id: comp2.id, titulo: "Orden para borrar fichas", tipo: "correctiva", asignado_a: tec.uid }).select().single();
const otB = r.data; prueba("(preparación: orden asignada al técnico)", !!otB?.id, r.error);
const fichaB = async (t) => (await tec.from("fichas").insert({ orden_id: otB.id, trabajo: t, horas: 1 }).select().single()).data;
const fb1 = await fichaB("Ficha cargada dos veces"), fb2 = await fichaB("Otra ficha cargada de más"), fb3 = await fichaB("Ficha que borra el jefe");
r = await tec.from("fichas").delete().eq("id", fb1.id).select(); prueba("nadie borra una ficha directo", no(r) && sql(`select count(*) from fichas where id = '${fb1.id}'`) === "1", r);
r = await dir.rpc("pedir_borrar_ficha", { p_ficha: fb1.id, p_motivo: "Duplicada" }); prueba("dirección no pide borrados", !!r.error, r);
r = await tec.rpc("pedir_borrar_ficha", { p_ficha: fb1.id, p_motivo: "" }); prueba("sin motivo no se pide", !!r.error, r);
r = await tec.rpc("pedir_borrar_ficha", { p_ficha: fb1.id, p_motivo: "Se cargó dos veces" });
prueba("el técnico pide borrarla: la ficha sigue y el jefe recibe el aviso", !r.error && sql(`select count(*) from fichas where id = '${fb1.id}'`) === "1"
  && sql(`select count(*) from avisos where usuario_id = '${jefe.uid}' and tipo = 'pedido_borrado'`) === "1", r.error);
r = await tec.rpc("pedir_borrar_ficha", { p_ficha: fb1.id, p_motivo: "Otra vez" }); prueba("no se pide dos veces la misma", !!r.error, r);
r = await enc.rpc("pedir_borrar_ficha", { p_ficha: fb2.id, p_motivo: "Cargada de más" }); prueba("el encargado también lo pide", !r.error, r.error);
const pb1 = sql(`select id from pedidos_borrado where ficha_id = '${fb1.id}'`), pb2 = sql(`select id from pedidos_borrado where ficha_id = '${fb2.id}'`);
r = await tec.from("pedidos_borrado").select("id"); prueba("el técnico ve solo sus pedidos", filas(r) === 1, r);
r = await jefe.from("pedidos_borrado").select("id"); prueba("el jefe los ve todos", filas(r) === 2, r);
r = await tec.rpc("resolver_borrado", { p_pedido: pb1, p_aprobar: true }); prueba("el técnico no autoriza", !!r.error && sql(`select count(*) from fichas where id = '${fb1.id}'`) === "1", r);
r = await enc.rpc("resolver_borrado", { p_pedido: pb1, p_aprobar: true }); prueba("el encargado tampoco", !!r.error, r);
r = await tec.from("pedidos_borrado").update({ estado: "aprobado" }).eq("id", pb1).select(); prueba("ni se aprueba cambiando el pedido", no(r), r);
r = await jefe.rpc("resolver_borrado", { p_pedido: pb1, p_aprobar: true });
prueba("el jefe autoriza: se borra la ficha y el técnico recibe el aviso", !r.error && sql(`select count(*) from fichas where id = '${fb1.id}'`) === "0"
  && sql(`select estado from pedidos_borrado where id = '${pb1}'`) === "aprobado" && sql(`select count(*) from avisos where usuario_id = '${tec.uid}' and tipo = 'pedido_borrado'`) === "1", r.error);
r = await jefe.rpc("resolver_borrado", { p_pedido: pb2, p_aprobar: false }); prueba("rechazar pide el motivo", !!r.error, r);
r = await jefe.rpc("resolver_borrado", { p_pedido: pb2, p_aprobar: false, p_respuesta: "Es correcta" });
prueba("el jefe rechaza: la ficha queda", !r.error && sql(`select count(*) from fichas where id = '${fb2.id}'`) === "1" && sql(`select estado from pedidos_borrado where id = '${pb2}'`) === "rechazado", r.error);
r = await jefe.rpc("pedir_borrar_ficha", { p_ficha: fb3.id, p_motivo: "Error de carga" });
prueba("el jefe borra directo (queda el registro con el resumen)", !r.error && sql(`select count(*) from fichas where id = '${fb3.id}'`) === "0"
  && sql(`select estado || '|' || (resumen like '%Ficha que borra el jefe%') from pedidos_borrado where ficha_id = '${fb3.id}'`) === "aprobado|true", r.error);
r = await tec.from("fichas").insert({ orden_id: otB.id, trabajo: "Cierre", horas: 1, es_cierre: true, supervisor_nombre: "Resp", firma_ruta: `${tec.uid}/firma-b.png` }).select().single();
const fbC = r.data; prueba("(preparación: orden cerrada con firma)", sql(`select estado from ordenes where id = '${otB.id}'`) === "verificada", r.error);
r = await jefe.rpc("pedir_borrar_ficha", { p_ficha: fbC.id, p_motivo: "Cierre equivocado" });
prueba("borrar la ficha de cierre vuelve la orden a «en curso» y devuelve la firma para borrarla", !r.error && sql(`select estado from ordenes where id = '${otB.id}'`) === "en_curso"
  && Array.isArray(r.data) && r.data.includes(`${tec.uid}/firma-b.png`), r.error || JSON.stringify(r.data));

console.log("Informe semanal");
const SEM = "2026-12-14", inf = (c, extra = {}) => c.rpc("programar_informe", { p_semana: SEM, p_empresa: emp.INY, p_comentario: "Semana tranquila", p_textos: {}, p_contenido: { titulo: "Informe" }, p_destinatarios: ["Gerencia@Ejemplo.com", "gerencia@ejemplo.com"], p_enviar_en: new Date(Date.now() + 864e5).toISOString(), ...extra });
for (const [n, c] of [["encargado", enc], ["técnico", tec], ["dirección", dir], ["operario", op], ["sin sesión", anon]]) { r = await inf(c); prueba(`${n}: no programa informes`, !!r.error, r); }
r = await jefe.rpc("guardar_informe", { p_semana: SEM, p_empresa: emp.INY, p_comentario: "Borrador", p_textos: { a: { falla: "Pérdida de aceite" } } }); prueba("el jefe guarda el borrador", !r.error, r.error);
const inf1 = r.data;
r = await dir.from("informes_semanales").select("id"); prueba("dirección no ve lo que no se envió", no(r), r);
r = await jefe.rpc("guardar_informe", { p_semana: "2026-12-15", p_empresa: null, p_comentario: "", p_textos: {} }); prueba("la semana empieza un lunes", !!r.error, r);
r = await inf(jefe, { p_destinatarios: ["no-es-un-mail"] }); prueba("un mail mal escrito se rechaza", /no parece válido/.test(r.error?.message || ""), r);
r = await inf(jefe, { p_url: "https://otro-sitio.com/functions/v1/informe-semanal" });
prueba("el jefe lo programa (sin repetir mails y sin aceptar otra dirección de envío)", r.data === inf1 && sql(`select estado || '|' || array_to_string(destinatarios, ',') from informes_semanales where id = '${inf1}'`) === "programado|gerencia@ejemplo.com"
  && sql("select count(*) from servidor where clave = 'url_funcion_informe'") === "0", r.error);
r = await jefe.rpc("guardar_informe", { p_semana: SEM, p_empresa: emp.INY, p_comentario: "x", p_textos: {} }); prueba("programado no se cambia sin volver a revisarlo", !!r.error, r);
prueba("antes de la hora no se envía", sql("select enviar_informes()") === "0" && sql(`select estado from informes_semanales where id = '${inf1}'`) === "programado");
r = await dir.from("informes_semanales").select("id"); prueba("ni lo ve dirección", no(r), r);
r = await dir.rpc("desprogramar_informe", { p_id: inf1 }); prueba("dirección no lo cancela", !!r.error, r);
r = await jefe.rpc("desprogramar_informe", { p_id: inf1 }); prueba("el jefe puede volver a revisarlo", !r.error && sql(`select estado from informes_semanales where id = '${inf1}'`) === "borrador", r.error);
r = await inf(jefe); sql(`update informes_semanales set enviar_en = now() - interval '1 minute' where id = '${inf1}'`);
prueba("a la hora elegida se envía solo", sql("select enviar_informes()") === "1" && sql(`select estado from informes_semanales where id = '${inf1}'`) === "enviado");
prueba("dirección recibe el aviso en la app, una sola vez", sql("select enviar_informes()") === "0" && sql(`select count(*) from avisos where tipo = 'informe_semanal' and usuario_id = '${dir.uid}'`) === "1");
r = await dir.from("informes_semanales").select("comentario,contenido"); prueba("y ve el informe", filas(r) === 1 && r.data[0].contenido.titulo === "Informe", r);
prueba("sin la función de mail, queda dicho y se le avisa al jefe", sql(`select mail_estado from informes_semanales where id = '${inf1}'`) === "error" && sql(`select count(*) from avisos where tipo = 'informe_semanal' and usuario_id = '${jefe.uid}'`) === "1");
r = await inf(jefe); prueba("lo enviado no se vuelve a programar", !!r.error, r);
r = await jefe.from("informes_semanales").update({ comentario: "x" }).eq("id", inf1).select(); prueba("ni se cambia a mano", no(r), r);
r = await tec.from("informes_semanales").select("id"); prueba("el técnico no ve informes", no(r), r);
for (const fn of ["tomar_informes", "enviar_informes", "recordar_informe"]) { r = await jefe.rpc(fn); prueba(`nadie llama a ${fn} desde la app`, !!r.error, r); }
r = await jefe.rpc("programar_informe", { p_semana: "2026-12-07", p_empresa: emp.LIM, p_comentario: "", p_textos: {}, p_contenido: { titulo: "LIM" }, p_destinatarios: [] });
prueba("«Enviar ahora» lo envía en el momento", sql("select estado from informes_semanales where semana = '2026-12-07'") === "enviado", r.error);
r = await enc.from("informes_semanales").select("semana"); prueba("el encargado de INY no ve el de LIM", filas(r) === 1 && r.data[0].semana === SEM, r);
sql("select recordar_informe()"); prueba("los viernes se le recuerda al jefe si falta programarlo", sql(`select count(*) from avisos where titulo = 'Revisá el informe de la semana' and usuario_id = '${jefe.uid}'`) === "1");

console.log("Proyectos");
r = await enc.from("proyectos").insert({ nombre: "Del encargado" }).select(); prueba("el encargado no crea proyectos", !!r.error, r);
r = await jefe.from("proyectos").insert({ nombre: "Parque solar", objetivo: "Bajar el gasto de energía", empresa_id: emp.INY }).select().single(); prueba("el jefe crea un proyecto", !r.error, r.error);
const py = r.data?.id, pvp = sql("select id from proveedores limit 1") || (await jefe.from("proveedores").insert({ nombre: "Solar SA" }).select().single()).data.id;
const RP = `${py}/secreto.pdf`, RD = `${py}/panel.pdf`, pdfP = new Blob(["%PDF-1.4"], { type: "application/pdf" });
for (const x of [RP, RD]) { r = await jefe.storage.from("proyectos").upload(x, pdfP); prueba("el jefe sube un archivo del proyecto", !r.error, r.error); }
r = await jefe.from("proyecto_averiguaciones").insert([{ proyecto_id: py, tipo: "mail", titulo: "Mail privado", destacada: false, archivos: [{ ruta: RP, nombre: "secreto.pdf", mime: "application/pdf", bytes: 8 }] },
  { proyecto_id: py, tipo: "hoja_datos", titulo: "Panel 550 W", destacada: true, archivos: [{ ruta: RD, nombre: "panel.pdf", mime: "application/pdf", bytes: 8 }] }]).select(); prueba("carga averiguaciones", filas(r) === 2, r);
r = await jefe.from("proyecto_averiguaciones").insert({ proyecto_id: py, tipo: "enlace", titulo: "Enlace raro", url: "javascript:alert(1)" }).select(); prueba("un enlace que no es una página se rechaza", !!r.error, r);
r = await jefe.from("proyecto_proveedores").insert({ proyecto_id: py, proveedor_id: pvp }).select(); prueba("suma proveedores", filas(r) === 1, r);
r = await jefe.from("proyecto_costos").insert({ proyecto_id: py, descripcion: "Paneles", cantidad: 40, precio: 120 }).select(); prueba("y renglones del presupuesto", filas(r) === 1, r);
const TP = ["proyectos", "proyecto_averiguaciones", "proyecto_proveedores", "proyecto_costos"];
for (const [n, c] of [["dirección (sin compartir)", dir], ["el encargado", enc], ["el técnico", tec], ["el operario", op], ["sin sesión", anon]]) {
  const rs = await Promise.all(TP.map((t) => c.from(t).select("id"))); prueba(`${n} no ve nada del proyecto`, rs.every(no), rs.map((x) => x.data)); }
r = await dir.storage.from("proyectos").download(RD); prueba("ni sus archivos", !!r.error);
r = await jefe.from("proyectos").update({ compartido: true }).eq("id", py).select(); prueba("al compartirlo, dirección recibe el aviso", filas(r) === 1 && sql(`select count(*) from avisos where tipo = 'proyecto' and usuario_id = '${dir.uid}'`) === "1", r);
r = await dir.from("proyecto_averiguaciones").select("titulo"); prueba("dirección ve solo las averiguaciones destacadas", filas(r) === 1 && r.data[0].titulo === "Panel 550 W", r);
r = await dir.from("proyecto_costos").select("id"); prueba("y el presupuesto", filas(r) === 1, r);
r = await dir.storage.from("proyectos").download(RD); prueba("abre el archivo destacado", !r.error, r.error);
r = await dir.storage.from("proyectos").download(RP); prueba("pero no el que no se destacó", !!r.error);
r = await dir.from("proyectos").update({ nombre: "x y" }).eq("id", py).select(); prueba("dirección no modifica", no(r), r);
r = await dir.from("proyectos").delete().eq("id", py).select(); prueba("ni borra", no(r), r);
r = await enc.from("proyectos").select("id"); prueba("compartido, el encargado sigue sin verlo", no(r), r);
r = await tec.storage.from("proyectos").upload(`${py}/x.pdf`, pdfP); prueba("el técnico no sube archivos al proyecto", !!r.error);
r = await jefe.from("proyectos").delete().eq("id", py).select(); prueba("al borrar el proyecto se va todo lo suyo, y el proveedor queda", filas(r) === 1 && sql("select count(*) from proyecto_averiguaciones") === "0" && sql(`select count(*) from proveedores where id = '${pvp}'`) === "1", r);

console.log(`\n${ok} correctas, ${mal} con problemas`);
process.exit(mal ? 1 : 0);
