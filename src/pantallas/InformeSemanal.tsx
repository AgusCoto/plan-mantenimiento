// Informe semanal (lunes a domingo) para Dirección. Se arma solo con lo cargado; el jefe lo revisa (corrige la descripción de
// cada falla y suma un comentario) y programa el envío. Al programarlo se guarda una copia fija: se envía exactamente lo revisado.
import { useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useDatos } from "../datos/store";
import { useSesion } from "../datos/sesion";
import { useTema } from "../sistema/tema";
import { llamar } from "../datos/cola";
import { SUPABASE_URL, falla, type ErrorUsuario } from "../datos/supabase";
import { Campo, Codigo, Pastilla, Ventana, abrir, avisar } from "../comun/ui";
import { addDays, fd, fdt, nf, pad, parseD, pesos, ymd } from "../comun/formato";
import { Ico } from "../sistema/iconos";
import { ACTIVAS, costoOrden, num4 } from "./ordenes/comun";
import { FiltroEmpresa, Imprimir, Kpi, enEmpresa } from "./Consultas";
import { TIPO_OT, type ContenidoInforme, type FallaInforme, type InformeSemanal as Informe, type TextosInforme } from "../datos/tipos";

type D = ReturnType<typeof useDatos>;
const DIAS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];
const lunesDe = (d: Date) => ymd(addDays(d, -((d.getDay() + 6) % 7)));
const sumar = (semana: string, dias: number) => ymd(addDays(parseD(semana)!, dias));
const corto = (s: string) => fd(s).slice(0, 5);
const rango = (semana: string) => `${corto(semana)} al ${fd(sumar(semana, 6))}`;
const recortar = (s: string, n = 220) => { const t = s.replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1).replace(/\s\S*$/, "") + "…" : t; };
/** Los lunes se propone la semana que terminó: es la que falta revisar. */
const semanaInicial = () => { const h = new Date(); return lunesDe(h.getDay() === 1 ? addDays(h, -7) : h); };

/* ---------- Armado ---------- */
function armar(d: D, semana: string, emp: string, abrev: string): ContenidoInforme {
  const hasta = sumar(semana, 6);
  const en = (s: string | null | undefined) => { const f = parseD(s); if (!f) return false; const x = ymd(f); return x >= semana && x <= hasta; };
  const deEmp = (id: string | null | undefined) => enEmpresa(d.equipo(id), emp);
  const ordenes = d.ordenes.filter((o) => deEmp(o.equipo_id) && o.estado !== "anulada"), porId = new Map(ordenes.map((o) => [o.id, o]));
  const creadas = ordenes.filter((o) => en(o.creado_en)), terminadas = ordenes.filter((o) => en(o.terminada_en));
  const fichas = d.fichas.filter((f) => en(f.hecho_en) && porId.has(f.orden_id));
  const reportes = d.reportes_falla.filter((r) => en(r.hecho_en) && deEmp(r.equipo_id) && r.estado !== "descartado");
  const horas = fichas.filter((f) => f.tecnico_id).reduce((a, f) => a + Number(f.horas), 0), parada = fichas.reduce((a, f) => a + Number(f.horas_parada), 0);

  // Una falla por orden correctiva que se abrió o se trabajó en la semana, y por reporte que todavía no tiene orden
  const nombreFalla = (k: string) => d.item("tipo_falla", k)?.nombre || k;
  const describir = (k: string, texto: string | null | undefined) => { const n = nombreFalla(k); return recortar(!texto ? n : texto.toLowerCase().startsWith(n.toLowerCase()) ? texto : `${n}: ${texto}`); };
  const fallas: FallaInforme[] = [];
  for (const o of ordenes.filter((x) => x.tipo === "correctiva")) {
    const r = d.reportes_falla.find((x) => x.id === o.reporte_id), fs = fichas.filter((f) => f.orden_id === o.id);
    if (!en(o.creado_en) && !en(o.terminada_en) && !fs.length && !(r && en(r.hecho_en))) continue;
    const e = d.equipo(o.equipo_id), texto = r?.texto || o.descripcion || o.titulo;
    const [estado, color]: [string, FallaInforme["color"]] = !ACTIVAS.includes(o.estado) ? ["Resuelta", "ok"] : o.estado === "esperando_repuesto" ? ["Espera un repuesto", "critico"]
      : o.estado === "en_curso" ? ["En reparación", "info"] : ["Pendiente", "alerta"];
    fallas.push({ id: o.id, orden: `${abrev}-${num4(o.numero)}`, orden_id: o.id, codigo: e?.codigo || "—", equipo: e?.nombre || "", estado, color,
      falla: r ? describir(r.tipo_falla, texto) : recortar(texto), hecho: recortar(fs.map((f) => f.trabajo.replace(/[.\s]+$/, "")).join(". ")),
      parada: fs.reduce((a, f) => a + Number(f.horas_parada), 0) });
  }
  for (const r of reportes.filter((x) => !x.orden_id)) {
    const e = d.equipo(r.equipo_id);
    fallas.push({ id: r.id, codigo: e?.codigo || "—", equipo: e?.nombre || "", falla: describir(r.tipo_falla, r.texto), hecho: "", estado: "Reportada, sin orden", color: "alerta", parada: 0 });
  }
  fallas.sort((a, b) => b.parada - a.parada || a.codigo.localeCompare(b.codigo));

  // Costos: órdenes terminadas en la semana y reparaciones externas que volvieron en la semana
  const gasto = new Map<string, number>(), sumarGasto = (id: string, v: number) => gasto.set(id, (gasto.get(id) || 0) + v);
  for (const o of terminadas) sumarGasto(o.empresa_cargo_id, costoOrden(d, o.id).total);
  for (const m of d.movimientos_equipo.filter((x) => x.tipo === "reparacion_externa" && en(x.fecha_vuelta) && deEmp(x.equipo_id))) { const e = d.equipo(m.equipo_id); if (e) sumarGasto(e.empresa_duena_id, Number(m.presupuesto || 0)); }
  const paradas = new Map<string, number>();
  fichas.forEach((f) => { const eq = porId.get(f.orden_id)!.equipo_id; if (Number(f.horas_parada)) paradas.set(eq, (paradas.get(eq) || 0) + Number(f.horas_parada)); });
  const prev = creadas.filter((o) => o.tipo === "preventiva"), hechos = prev.filter((o) => o.terminada_en), corr = terminadas.filter((o) => o.tipo === "correctiva");
  const mttr = corr.length ? corr.reduce((a, o) => a + (Date.parse(o.terminada_en!) - Date.parse(o.creado_en)) / 36e5, 0) / corr.length : null;
  return {
    titulo: `Informe semanal de mantenimiento · ${rango(semana)}`, empresa: emp ? d.empresa(emp)?.nombre || "" : "Todas las empresas", generado_en: new Date().toISOString(),
    numeros: [
      { v: String(fallas.length), k: "Fallas de equipos" }, { v: nf.format(parada) + " h", k: "Máquina parada", c: parada ? "critico" : "" },
      { v: String(terminadas.length), k: "Órdenes terminadas", c: "ok" }, { v: String(ordenes.filter((o) => ACTIVAS.includes(o.estado)).length), k: "Órdenes pendientes", c: "alerta" },
      { v: nf.format(horas) + " h", k: "Horas de trabajo" }, { v: mttr != null ? nf.format(mttr) + " h" : "—", k: "Tiempo medio de reparación" },
      { v: prev.length ? Math.round((100 * hechos.length) / prev.length) + " %" : "—", k: `Preventivos cumplidos (${hechos.length} de ${prev.length})` },
      { v: pesos([...gasto.values()].reduce((a, b) => a + b, 0)), k: "Gasto de la semana" },
    ],
    fallas, total: pesos([...gasto.values()].reduce((a, b) => a + b, 0)),
    gasto: [...gasto].sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ nombre: d.empresa(k)?.nombre || "—", monto: pesos(v) })),
    paradas: [...paradas].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => ({ codigo: d.equipo(k)?.codigo || "—", nombre: d.equipo(k)?.nombre || "", horas: nf.format(v) + " h" })),
    terminadas: terminadas.map((o) => ({ orden: `${abrev}-${num4(o.numero)}`, orden_id: o.id, codigo: d.equipo(o.equipo_id)?.codigo || "—", trabajo: o.titulo, tipo: TIPO_OT[o.tipo] || o.tipo, costo: pesos(costoOrden(d, o.id).total) })),
  };
}
/** Aplica lo que el jefe corrigió. */
const conTextos = (c: ContenidoInforme, t: TextosInforme): ContenidoInforme => ({ ...c, fallas: c.fallas.map((f) => ({ ...f, falla: t[f.id]?.falla ?? f.falla, hecho: t[f.id]?.hecho ?? f.hecho })) });

/* ---------- Pantalla ---------- */
export function InformeSemanal() {
  const d = useDatos(), s = useSesion(), perfil = s.usuario!.perfil, jefe = perfil === "jefe";
  const [q, setQ] = useSearchParams();
  const emp = q.get("empresa") || "";
  // Dirección ve solo los informes ya revisados y enviados: arranca por el último
  const ultimo = d.informes_semanales.find((i) => i.estado === "enviado" && (!q.has("empresa") || (i.empresa_id || "") === emp));
  const pedida = parseD(q.get("semana")), semana = pedida ? lunesDe(pedida) : perfil === "direccion" && ultimo ? ultimo.semana : semanaInicial();
  const empresa = !pedida && perfil === "direccion" && ultimo ? ultimo.empresa_id || "" : emp;
  const inf = d.informes_semanales.find((i) => i.semana === semana && (i.empresa_id || "") === empresa);
  const ir = (sem: string, e = empresa) => setQ({ semana: sem, ...(e ? { empresa: e } : {}) }, { replace: true });
  const fijo = inf && inf.estado !== "borrador" ? inf : undefined;
  return (
    <div className="informe">
      <div className="encabezado"><div><h1>Informe semanal</h1><p>Semana del {rango(semana)} · {empresa ? d.empresa(empresa)?.nombre : "Todas las empresas"}</p></div><span className="sp" /><Imprimir /></div>
      <div className="filtros no-imprimir">
        <button className="boton" onClick={() => ir(sumar(semana, -7))}>← Anterior</button>
        <input type="date" value={semana} max={ymd(new Date())} aria-label="Semana" onChange={(e) => e.target.value && ir(lunesDe(parseD(e.target.value)!))} />
        <button className="boton" disabled={sumar(semana, 7) > ymd(new Date())} onClick={() => ir(sumar(semana, 7))}>Siguiente →</button>
        <FiltroEmpresa emp={empresa} setEmp={(e) => ir(semana, e)} />
      </div>
      {fijo?.contenido ? <Fijo i={fijo} jefe={jefe} />
        : perfil === "direccion" ? <section className="panel"><p className="vacio">El informe de esta semana todavía no está. Te llega un aviso cuando mantenimiento lo revisa y lo envía.</p></section>
          : <Editor key={semana + "|" + empresa} semana={semana} emp={empresa} inf={inf} jefe={jefe && !d.desdeCopia} />}
      <Anteriores jefe={jefe} actual={inf?.id} ir={ir} />
    </div>
  );
}

function Fijo({ i, jefe }: { i: Informe; jefe: boolean }) {
  const { recargar } = useDatos();
  const hacer = async (fn: string, ok: string) => { try { await llamar(fn, { p_id: i.id }); await recargar("informes_semanales"); avisar(ok); } catch (e) { avisar((e as ErrorUsuario).msg || "No se pudo."); } };
  const mails = i.destinatarios.join(", ");
  return (
    <>
      {i.estado === "programado" ? (
        <section className="panel envio no-imprimir" data-estado="programado">
          <div><h2>Se envía el {fdt(i.enviar_en)}</h2><p>{mails ? `Por mail a ${mails}, y como aviso en la app a Dirección.` : "Como aviso en la app a Dirección."} Va lo que se ve acá abajo: lo que se cargue después no lo cambia.</p></div>
          {jefe && <div className="botones"><button className="boton" onClick={() => hacer("desprogramar_informe", "Envío cancelado. Podés cambiar el informe.")}>Volver a revisar</button></div>}
        </section>
      ) : (
        <section className="panel envio no-imprimir" data-estado={i.mail_estado === "error" ? "error" : "enviado"}>
          <div><h2>Enviado el {fdt(i.enviado_en)}</h2>
            {jefe && <p>{!i.mail_estado ? "Dirección lo recibió como aviso en la app." : i.mail_estado === "enviado" ? `Mail enviado a ${mails}.` : i.mail_estado === "pendiente" ? `Mandando el mail a ${mails}…`
              : <>Dirección lo ve en la app, pero <b>el mail no salió</b>: {i.mail_error}</>}</p>}</div>
          {jefe && i.mail_estado === "error" && <div className="botones"><button className="boton pri" onClick={() => hacer("reintentar_informe", "Reintentando el mail…")}>Reintentar el mail</button></div>}
        </section>
      )}
      <Cuerpo c={i.contenido!} comentario={i.comentario || ""} />
    </>
  );
}

function Editor({ semana, emp, inf, jefe }: { semana: string; emp: string; inf?: Informe; jefe: boolean }) {
  const d = useDatos(), tema = useTema(), abrev = tema.t("orden_abrev");
  // Lo que se va escribiendo tapa lo guardado; se guarda solo al salir de cada campo
  const [propios, setPropios] = useState<TextosInforme>({});
  const [com, setCom] = useState<string | null>(null);
  const [estado, setEstado] = useState("");
  const sucio = useRef(false), cola = useRef<Promise<unknown>>(Promise.resolve());
  const textos = useMemo(() => { const t: TextosInforme = { ...(inf?.textos || {}) }; for (const k in propios) t[k] = { ...t[k], ...propios[k] }; return t; }, [inf?.textos, propios]);
  const comentario = com ?? inf?.comentario ?? "";
  const base = useMemo(() => armar(d, semana, emp, abrev), [d, semana, emp, abrev]);
  const c = conTextos(base, textos);
  const args = { p_semana: semana, p_empresa: emp || null, p_comentario: comentario, p_textos: textos };
  const guardar = () => {
    if (!sucio.current) return;
    sucio.current = false; setEstado("Guardando…");
    cola.current = cola.current.then(() => llamar("guardar_informe", args)).then(() => { setEstado("Cambios guardados"); d.recargar("informes_semanales"); }, (e) => { sucio.current = true; setEstado("Sin guardar: " + ((e as ErrorUsuario).msg || "no se pudo")); });
  };
  const editar = jefe ? {
    texto: (id: string, k: "falla" | "hecho", v: string) => { sucio.current = true; setPropios((p) => ({ ...p, [id]: { ...p[id], [k]: v } })); },
    comentario: (v: string) => { sucio.current = true; setCom(v); }, guardar,
  } : undefined;
  return (
    <>
      {jefe && (
        <section className="panel envio no-imprimir" data-estado="borrador">
          <div><h2>Revisalo antes de enviarlo</h2><p>Podés corregir la descripción de cada falla y sumar un comentario. Nada le llega a Dirección hasta que lo programes. {estado && <b role="status">{estado}</b>}</p></div>
          <div className="botones"><button className="boton pri" onClick={async () => {
            await cola.current;
            abrir(<Programar semana={semana} emp={emp} enviar={async (dest, cuando) => { await llamar("programar_informe", { ...args, p_contenido: { ...c, generado_en: new Date().toISOString() }, p_destinatarios: dest, p_enviar_en: cuando, p_url: SUPABASE_URL + "/functions/v1/informe-semanal" }); await d.recargar("informes_semanales"); }} />);
          }}><Ico n="reloj" />Programar el envío</button></div>
        </section>
      )}
      <Cuerpo c={c} comentario={comentario} editar={editar} />
    </>
  );
}

/** Día y hora que se proponen: los de Configuración → Informes (de viernes a domingo, en la misma semana; si no, en la siguiente). */
function proponer(semana: string, dia: string, hora: string) {
  const n = Math.max(0, DIAS.indexOf(dia)), f = sumar(semana, n >= 4 ? n : n + 7), cuando = new Date(`${f}T${hora || "08:00"}`);
  if (cuando.getTime() > Date.now()) return { f, h: hora || "08:00" };
  const x = new Date(Date.now() + 36e5); return { f: ymd(x), h: pad(x.getHours()) + ":00" };
}
function Programar({ semana, emp, enviar }: { semana: string; emp: string; enviar: (destinatarios: string[], cuando: string | null) => Promise<unknown> }) {
  const d = useDatos(), tema = useTema(), inf = tema.tokens.informes;
  const [modo, setModo] = useState("programar");
  const dire = d.usuarios.filter((u) => u.perfil === "direccion" && u.activo);
  // Lo ve en la app quien accede a la empresa del informe (o a todas, si es de todas)
  const faltan = (id: string) => d.empresas.filter((e) => (emp ? e.id === emp : e.activa) && !d.usuario_empresas.some((x) => x.usuario_id === id && x.empresa_id === e.id));
  const ven = dire.filter((u) => !faltan(u.id).length), noVen = dire.filter((u) => faltan(u.id).length);
  const previos = d.informes_semanales.find((i) => i.destinatarios.length)?.destinatarios;
  const mails = previos || [...new Set([...inf.destinatarios, ...d.mails_usuarios.filter((m) => dire.some((u) => u.id === m.usuario_id)).map((m) => m.email)])];
  const p = proponer(semana, inf.dia, inf.hora);
  return (
    <Ventana titulo="Enviar el informe a Dirección" ok={modo === "ahora" ? "Enviar ahora" : "Programar el envío"} onSubmit={async (v) => {
      const dest = (v.mails || "").split(/[\s,;]+/).filter(Boolean);
      if (!dest.length && !ven.length) throw falla("Poné al menos un mail: nadie de Dirección lo recibiría en la app.");
      const cuando = modo === "ahora" ? null : new Date(`${v.fecha}T${v.hora}`);
      if (cuando && !(cuando.getTime() > Date.now())) throw falla("Elegí un día y una hora que todavía no pasaron.");
      await enviar(dest, cuando ? cuando.toISOString() : null);
      avisar(cuando ? `Informe programado para el ${fdt(cuando.toISOString())}.` : "Informe enviado a Dirección.");
    }}>
      <div className="opciones"><label><input type="radio" name="modo" checked={modo === "programar"} onChange={() => setModo("programar")} /><span>Programarlo</span></label>
        <label><input type="radio" name="modo" checked={modo === "ahora"} onChange={() => setModo("ahora")} /><span>Enviarlo ahora</span></label></div>
      {modo === "programar" && <div className="fila"><Campo label="Día"><input type="date" name="fecha" defaultValue={p.f} min={ymd(new Date())} required /></Campo><Campo label="Hora"><input type="time" name="hora" defaultValue={p.h} required /></Campo></div>}
      <Campo label="Mails (separados por coma)" ayuda="La próxima vez aparecen los mismos."><textarea name="mails" rows={2} defaultValue={mails.join(", ")} placeholder="direccion@empresa.com" inputMode="email" /></Campo>
      <p className="chico suave">{ven.length ? `En la app también le llega el aviso a: ${ven.map((u) => u.nombre).join(", ")}.` : "En la app no le llega a nadie: va solo por mail."} Se envía tal como lo ves ahora.</p>
      {noVen.map((u) => <p key={u.id} className="nota alerta">{u.nombre} no lo va a ver en la app: no tiene acceso a {faltan(u.id).map((e) => e.nombre).join(", ")}. Se lo podés dar en Usuarios → Editar.</p>)}
    </Ventana>
  );
}

function Cuerpo({ c, comentario, editar }: { c: ContenidoInforme; comentario: string; editar?: { texto: (id: string, k: "falla" | "hecho", v: string) => void; comentario: (v: string) => void; guardar: () => void } }) {
  return (
    <>
      {editar ? <section className="panel no-imprimir"><Campo label="Comentario para Dirección (opcional)"><textarea rows={3} maxLength={5000} value={comentario} onChange={(e) => editar.comentario(e.target.value)} onBlur={editar.guardar} placeholder="Lo más importante de la semana, en pocas palabras" /></Campo></section> : null}
      {comentario && <section className={"panel comentario" + (editar ? " solo-imprimir" : "")}><h2>Comentario de mantenimiento</h2><p>{comentario}</p></section>}
      <div className="kpis kpis-informe">{c.numeros.map((n) => <Kpi key={n.k} v={n.v} k={n.k} c={n.c} />)}</div>
      <section className="panel"><h2>Fallas de los equipos</h2>
        {c.fallas.length ? <ul className="fallas-informe">{c.fallas.map((f) => (
          <li key={f.id} data-color={f.color}>
            <div className="cab"><Codigo>{f.codigo}</Codigo><b>{f.equipo}</b><Pastilla c={f.color}>{f.estado}</Pastilla>{f.parada > 0 && <span className="chico">{nf.format(f.parada)} h de máquina parada</span>}
              {f.orden_id && <Link className="chico" to={"/ordenes/" + f.orden_id}>{f.orden}</Link>}</div>
            {editar ? <div className="editar no-imprimir">
              <Campo label="Falla"><textarea rows={2} maxLength={600} value={f.falla} onChange={(e) => editar.texto(f.id, "falla", e.target.value)} onBlur={editar.guardar} /></Campo>
              <Campo label="Qué se hizo"><textarea rows={2} maxLength={600} value={f.hecho} onChange={(e) => editar.texto(f.id, "hecho", e.target.value)} onBlur={editar.guardar} placeholder="Todavía no hay trabajos cargados" /></Campo></div> : null}
            <div className={editar ? "solo-imprimir" : undefined}><p><b>Falla:</b> {f.falla}</p>{f.hecho && <p><b>Qué se hizo:</b> {f.hecho}</p>}</div>
          </li>))}</ul> : <p className="vacio">No hubo fallas en la semana.</p>}</section>
      <div className="grilla g2">
        <section className="panel"><h2>Gasto por empresa</h2>{c.gasto.length ? <div className="tabla"><table><tbody>
          {c.gasto.map((g) => <tr key={g.nombre}><td>{g.nombre}</td><td className="n">{g.monto}</td></tr>)}<tr><td><b>Total</b></td><td className="n"><b>{c.total}</b></td></tr></tbody></table></div> : <p className="vacio">Sin gastos en la semana.</p>}
          <p className="chico suave">Mano de obra, repuestos y servicios de las órdenes terminadas en la semana, y reparaciones externas que volvieron.</p></section>
        <section className="panel"><h2>Horas de máquina parada</h2>{c.paradas.length ? <ol>{c.paradas.map((p) => <li key={p.codigo}>{p.codigo} · {p.nombre}: <b>{p.horas}</b></li>)}</ol> : <p className="vacio">Sin paradas cargadas.</p>}</section>
      </div>
      <section className="panel"><h2>Órdenes terminadas</h2>{c.terminadas.length ? <div className="tabla"><table><thead><tr><th>Orden</th><th>Equipo</th><th>Trabajo</th><th>Tipo</th><th className="n">Costo</th></tr></thead><tbody>
        {c.terminadas.map((o) => <tr key={o.orden_id}><td><Link to={"/ordenes/" + o.orden_id}>{o.orden}</Link></td><td><Codigo>{o.codigo}</Codigo></td><td>{o.trabajo}</td><td>{o.tipo}</td><td className="n">{o.costo}</td></tr>)}
      </tbody></table></div> : <p className="vacio">Ninguna.</p>}</section>
      <p className="chico suave">Datos al {fdt(c.generado_en)}.</p>
    </>
  );
}

function Anteriores({ jefe, actual, ir }: { jefe: boolean; actual?: string; ir: (semana: string, empresa: string) => void }) {
  const d = useDatos();
  const l = d.informes_semanales.filter((i) => i.id !== actual && (jefe || i.estado === "enviado")).slice(0, 12);
  if (!l.length) return null;
  const est = (i: Informe): ["ok" | "alerta" | "critico" | "info", string] => i.estado === "borrador" ? ["alerta", "Sin enviar"] : i.estado === "programado" ? ["info", "Programado"] : jefe && i.mail_estado === "error" ? ["critico", "Falló el mail"] : ["ok", "Enviado"];
  return <section className="panel no-imprimir"><h2>Otros informes</h2><div className="lista">{l.map((i) => { const [c, t] = est(i); return (
    <button key={i.id} className="item informe-previo" onClick={() => { ir(i.semana, i.empresa_id || ""); window.scrollTo(0, 0); }}><span><b>Semana del {rango(i.semana)}</b> <span className="chico suave">{i.empresa_id ? d.empresa(i.empresa_id)?.nombre : "Todas las empresas"}</span></span><Pastilla c={c}>{t}</Pastilla></button>); })}</div></section>;
}
