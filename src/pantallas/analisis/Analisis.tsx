// Aprender de las fallas: fallas repetidas, Pareto (qué equipos y qué causas generan más paradas),
// análisis de causa raíz con los 5 porqués y las correctivas que «se podían prevenir» → tarea preventiva.
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useDatos } from "../../datos/store";
import { useSesion } from "../../datos/sesion";
import { useTema } from "../../sistema/tema";
import { actualizar, insertar } from "../../datos/cola";
import { Campo, Codigo, Pastilla, Ventana, abrir, avisar } from "../../comun/ui";
import { fd, hoy, nf } from "../../comun/formato";
import { hayGestion } from "../../comun/pasos";
import { FormPreventivo } from "../preventivos/Preventivos";
import { num4 } from "../ordenes/comun";
import type { Analisis as TAnalisis, Equipo, Orden } from "../../datos/tipos";

type D = ReturnType<typeof useDatos>;
const DIA = 864e5;
const paradaDe = (d: D, o: Orden) => d.fichas.filter((f) => f.orden_id === o.id).reduce((a, f) => a + Number(f.horas_parada), 0);

/** Equipos con N correctivas o más en los últimos D días. */
export function fallasRepetidas(d: D) {
  const n = Number(d.conf("falla_repetida_n", 3)) || 3, dias = Number(d.conf("falla_repetida_dias", 90)) || 90;
  const desde = Date.now() - dias * DIA;
  const por = new Map<string, Orden[]>();
  for (const o of d.ordenes) if (o.tipo === "correctiva" && o.estado !== "anulada" && new Date(o.creado_en).getTime() >= desde) por.set(o.equipo_id, [...(por.get(o.equipo_id) || []), o]);
  return { n, dias, l: [...por].filter(([, l]) => l.length >= n).map(([id, l]) => ({ e: d.equipo(id)!, l })).filter((x) => x.e).sort((a, b) => b.l.length - a.l.length) };
}
/** Correctivas cerradas como «se podía prevenir» que todavía no tienen análisis ni tarea. */
export const sugerencias = (d: D) => d.fichas.filter((f) => f.es_cierre && f.prevenible === "si")
  .map((f) => d.ordenes.find((o) => o.id === f.orden_id)!).filter((o) => o && o.estado !== "anulada" && !d.analisis_falla.some((a) => a.orden_id === o.id));

function FormAnalisis({ e, a, orden }: { e: Equipo; a?: TAnalisis; orden?: Orden }) {
  const d = useDatos(), tema = useTema();
  const [porques, setPorques] = useState<string[]>(a?.porques?.length ? a.porques : ["", "", ""]);
  return (
    <Ventana titulo={"Análisis de causa raíz · " + e.codigo} ancho={640} onSubmit={async (v) => {
      const fila = { problema: v.problema, porques: porques.map((x) => x.trim()).filter(Boolean), causa_raiz: v.causa_raiz || null, accion: v.accion || null,
        responsable_id: v.responsable || null, fecha_accion: v.fecha_accion || null, estado: v.estado || "abierto" };
      if (a) await actualizar("analisis_falla", a.id, fila); else await insertar("analisis_falla", { ...fila, equipo_id: e.id, orden_id: orden?.id || null });
      await d.recargar("analisis_falla"); avisar("Análisis guardado");
    }}>
      <Campo label="Problema *"><input type="text" name="problema" required minLength={2} defaultValue={a?.problema || orden?.titulo || ""} placeholder="Ej.: se corta la correa del ventilador" /></Campo>
      <fieldset className="pasos-editor"><legend>5 porqués: preguntá «¿por qué?» hasta llegar a algo que se pueda cambiar</legend>
        {porques.map((p, i) => <label key={i} className="campo"><span className="chico">{i + 1}. ¿Por qué{i ? " pasó eso" : ""}?</span>
          <input type="text" value={p} aria-label={`Por qué ${i + 1}`} onChange={(x) => setPorques(porques.map((y, j) => (j === i ? x.target.value : y)))} /></label>)}
        {porques.length < 5 && <button type="button" className="boton chico" style={{ alignSelf: "start" }} onClick={() => setPorques([...porques, ""])}>+ Otro porqué</button>}
      </fieldset>
      <Campo label="Causa raíz"><input type="text" name="causa_raiz" defaultValue={a?.causa_raiz || ""} placeholder="Ej.: la base del motor está floja y la correa se desalinea" /></Campo>
      <Campo label="Acción para que no vuelva a pasar"><textarea name="accion" defaultValue={a?.accion || ""} placeholder="Ej.: fijar la base; sumar al preventivo mensual revisar la alineación" /></Campo>
      <div className="fila">
        <Campo label="Responsable"><select name="responsable" defaultValue={a?.responsable_id || ""}><option value="">Sin asignar</option>{d.usuarios.filter((u) => u.activo && ["jefe", "encargado", "tecnico"].includes(u.perfil)).map((u) => <option key={u.id} value={u.id}>{u.nombre} · {tema.t(u.perfil)}</option>)}</select></Campo>
        <Campo label="Para cuándo"><input type="date" name="fecha_accion" defaultValue={a?.fecha_accion || ""} /></Campo>
        {a && <Campo label="Estado"><select name="estado" defaultValue={a.estado}><option value="abierto">Abierto</option><option value="cerrado">Cerrado (acción hecha)</option><option value="descartado">Descartado</option></select></Campo>}
      </div>
    </Ventana>
  );
}

function Pareto({ titulo, filas, unidad }: { titulo: string; filas: [string, number, string?][]; unidad: string }) {
  const total = filas.reduce((a, x) => a + x[1], 0);
  if (!total) return <section className="panel"><h2 style={{ marginTop: 0 }}>{titulo}</h2><p className="vacio">Sin datos en el período.</p></section>;
  const max = filas[0][1]; let acum = 0;
  return (
    <section className="panel"><h2 style={{ marginTop: 0 }}>{titulo}</h2>
      <div className="barras pareto">{filas.slice(0, 10).map(([k, v, link]) => { acum += v; return (
        <div key={k} className="barra-fila"><span className="chico">{link ? <Link to={link}>{k}</Link> : k}</span>
          <span className="barra-graf"><span style={{ width: `${Math.max(2, (100 * v) / max)}%` }} /></span>
          <span className="chico n">{nf.format(v)} {unidad} · {Math.round((100 * acum) / total)} %</span></div>); })}</div>
      <p className="chico suave">El porcentaje es acumulado: los primeros que suman ~80 % son donde más conviene reforzar el preventivo.</p>
    </section>
  );
}

export function Analisis() {
  const d = useDatos(), s = useSesion(), tema = useTema();
  const [qs] = useSearchParams();
  const perfil = s.usuario!.perfil, gestiona = perfil === "jefe" || perfil === "encargado", jefe = perfil === "jefe";
  const [meses, setMeses] = useState(12);
  const desde = Date.now() - meses * 30.4 * DIA;
  const rep = useMemo(() => fallasRepetidas(d), [d]);
  const correctivas = useMemo(() => d.ordenes.filter((o) => o.tipo === "correctiva" && o.estado !== "anulada" && new Date(o.creado_en).getTime() >= desde), [d, desde]);
  if (!hayGestion(d)) return <><h1>Análisis de fallas</h1><p className="nota">Falta correr la migración <code>20261130000100_gestion.sql</code> en Supabase.</p></>;
  const foco = qs.get("equipo");
  const porEquipo = new Map<string, [number, number]>();
  for (const o of correctivas) { const x = porEquipo.get(o.equipo_id) || [0, 0]; porEquipo.set(o.equipo_id, [x[0] + 1, x[1] + paradaDe(d, o)]); }
  const eqLabel = (id: string) => { const e = d.equipo(id); return e ? `${e.codigo} · ${e.nombre}` : "—"; };
  const paretoCant: [string, number, string][] = [...porEquipo].sort((a, b) => b[1][0] - a[1][0]).map(([id, x]) => [eqLabel(id), x[0], "/equipos/" + id]);
  const paretoHoras: [string, number, string][] = [...porEquipo].filter(([, x]) => x[1] > 0).sort((a, b) => b[1][1] - a[1][1]).map(([id, x]) => [eqLabel(id), x[1], "/equipos/" + id]);
  const porCausa = new Map<string, number>();
  for (const f of d.fichas) if (f.es_cierre && f.causa && correctivas.some((o) => o.id === f.orden_id)) porCausa.set(f.causa, (porCausa.get(f.causa) || 0) + 1);
  const paretoCausa: [string, number][] = [...porCausa].sort((a, b) => b[1] - a[1]).map(([k, v]) => [d.item("causa", k)?.nombre || k, v]);
  const sug = sugerencias(d);
  const prevenibles = d.fichas.filter((f) => f.es_cierre && f.prevenible && correctivas.some((o) => o.id === f.orden_id));
  const pctPrev = prevenibles.length ? prevenibles.filter((f) => f.prevenible === "si").length / prevenibles.length : null;
  const abiertos = d.analisis_falla.filter((a) => a.estado === "abierto"), cerrados = d.analisis_falla.filter((a) => a.estado !== "abierto");
  const ot = (o: Orden) => `${tema.t("orden_abrev")}-${num4(o.numero)}`;

  return (
    <>
      <div className="encabezado"><div><h1>Análisis de fallas</h1><p>Para que cada falla mejore el plan: qué se repite, dónde se concentran las paradas y qué se podía prevenir.</p></div><span className="sp" />
        <select value={meses} onChange={(e) => setMeses(Number(e.target.value))} aria-label="Período"><option value={3}>Últimos 3 meses</option><option value={6}>Últimos 6 meses</option><option value={12}>Últimos 12 meses</option><option value={24}>Últimos 24 meses</option></select></div>
      <div className="kpis">
        <div className={"kpi " + (rep.l.length ? "critico" : "ok")}><span className="v">{rep.l.length}</span><span className="k">Equipos con fallas repetidas</span></div>
        <div className={"kpi " + (sug.length ? "alerta" : "")}><span className="v">{sug.length}</span><span className="k">Sugerencias de preventivo</span></div>
        <div className="kpi"><span className="v">{abiertos.length}</span><span className="k">Análisis abiertos</span></div>
        <div className="kpi"><span className="v">{pctPrev == null ? "—" : Math.round(pctPrev * 100) + " %"}</span><span className="k">Correctivas que se podían prevenir</span></div>
      </div>

      <section className="panel" id="repetidas">
        <h2 style={{ marginTop: 0 }}>Fallas repetidas <span className="chico suave">({rep.n} o más correctivas en {rep.dias} días)</span></h2>
        {rep.l.length ? <div className="lista">{rep.l.map(({ e, l }) => {
          const an = d.analisis_falla.filter((a) => a.equipo_id === e.id && a.estado === "abierto");
          return <div key={e.id} className={"item" + (foco === e.id ? " resaltado" : "")}><div className="cuerpo-item"><div className="t"><Link to={"/equipos/" + e.id}><Codigo>{e.codigo}</Codigo></Link> {e.nombre}</div>
            <div className="meta"><span>{l.length} correctivas</span>{l.slice(0, 4).map((o) => <Link key={o.id} to={"/ordenes/" + o.id}>{ot(o)} {o.titulo}</Link>)}</div></div>
            <div className="botones" style={{ alignItems: "center" }}>{an.length ? <Pastilla c="info">Análisis en curso</Pastilla> : <Pastilla c="critico">Sin analizar</Pastilla>}
              {gestiona && <button className="boton chico pri" onClick={() => abrir(<FormAnalisis e={e} orden={l[l.length - 1]} />)}>Analizar causa</button>}</div></div>;
        })}</div> : <p className="vacio">Ningún equipo tiene fallas repetidas. </p>}
      </section>

      {(jefe || perfil === "encargado") && <section className="panel" id="sugerencias">
        <h2 style={{ marginTop: 0 }}>Se podían prevenir</h2>
        <p className="chico suave" style={{ marginTop: 0 }}>Correctivas que el técnico marcó «se podía prevenir» al cerrarlas. {jefe ? "Sumá una tarea preventiva o descartá la sugerencia." : "El jefe decide si se suma una tarea preventiva."}</p>
        {sug.length ? <div className="lista">{sug.map((o) => { const e = d.equipo(o.equipo_id)!; const cierre = d.fichas.find((f) => f.orden_id === o.id && f.es_cierre); return (
          <div key={o.id} className="item"><div className="cuerpo-item"><div className="t"><Link to={"/ordenes/" + o.id}>{ot(o)}</Link> · {o.titulo}</div>
            <div className="meta"><Codigo>{e?.codigo}</Codigo><span>{d.item("causa", cierre?.causa)?.nombre}</span><span>{fd(o.terminada_en)}</span>{cierre?.trabajo && <span>{cierre.trabajo.slice(0, 80)}</span>}</div></div>
            <div className="botones">
              {jefe && <button className="boton chico pri" onClick={() => abrir(<FormPreventivo equipoId={e.id} titulo={"Revisión: " + o.titulo.slice(0, 150)} descripcion={`Sugerida por la ${ot(o)} (se podía prevenir). ${cierre?.trabajo || ""}`.trim()}
                alGuardar={async (pid) => { await insertar("analisis_falla", { equipo_id: e.id, orden_id: o.id, problema: o.titulo, accion: "Se sumó una tarea preventiva", preventivo_id: pid, estado: "cerrado", fecha_accion: hoy() }); await d.recargar("analisis_falla"); }} />)}>Crear tarea preventiva</button>}
              {gestiona && <button className="boton chico" onClick={() => abrir(<FormAnalisis e={e} orden={o} />)}>Analizar</button>}
              {jefe && <button className="boton chico" onClick={async () => { await insertar("analisis_falla", { equipo_id: e.id, orden_id: o.id, problema: o.titulo, accion: "Descartado: no hace falta una tarea", estado: "descartado" }); await d.recargar("analisis_falla"); avisar("Sugerencia descartada"); }}>Descartar</button>}
            </div></div>); })}</div> : <p className="vacio">No hay sugerencias pendientes.</p>}
      </section>}

      <div className="grilla g2">
        <Pareto titulo="Equipos con más correctivas" filas={paretoCant} unidad="" />
        <Pareto titulo="Equipos con más horas de parada" filas={paretoHoras} unidad="h" />
      </div>
      <div className="grilla g2">
        <Pareto titulo="Causas más frecuentes" filas={paretoCausa} unidad="" />
        <section className="panel"><h2 style={{ marginTop: 0 }}>Análisis de causa raíz ({d.analisis_falla.length})</h2>
          {d.analisis_falla.length ? <div className="lista">{[...abiertos, ...cerrados].map((a) => { const e = d.equipo(a.equipo_id); return (
            <div key={a.id} className="item"><div className="cuerpo-item"><div className="t">{a.problema}</div>
              <div className="meta"><Codigo>{e?.codigo}</Codigo>{a.causa_raiz && <span>Causa raíz: {a.causa_raiz}</span>}{a.accion && <span>Acción: {a.accion}</span>}
                {a.responsable_id && <span>{d.usuarioDe(a.responsable_id)?.nombre}</span>}{a.fecha_accion && <span>para el {fd(a.fecha_accion)}</span>}
                {a.preventivo_id && <span>Con tarea preventiva</span>}</div></div>
              <div className="botones" style={{ alignItems: "center" }}><Pastilla c={a.estado === "abierto" ? "alerta" : a.estado === "cerrado" ? "ok" : ""}>{({ abierto: "Abierto", cerrado: "Cerrado", descartado: "Descartado" })[a.estado]}</Pastilla>
                {gestiona && e && <button className="boton chico" onClick={() => abrir(<FormAnalisis e={e} a={a} />)}>Editar</button>}</div></div>); })}</div>
            : <p className="vacio">Todavía no hay análisis.</p>}</section>
      </div>
    </>
  );
}
