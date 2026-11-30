// Plantillas del plan por tipo de equipo: se arma el plan de un tipo (por ejemplo, compresores) una vez y
// se aplica a todos los equipos de ese tipo; los equipos nuevos lo reciben solos. Acá también se arma el
// checklist de inicio de turno que completa el operario de cada tipo de equipo.
import { useState } from "react";
import { Link } from "react-router-dom";
import { useDatos } from "../../datos/store";
import { actualizar, insertar, llamar } from "../../datos/cola";
import { Campo, Pastilla, Ventana, abrir, avisar, confirmar } from "../../comun/ui";
import { EditorKit, EditorPasos, hayGestion, numeroDe } from "../../comun/pasos";
import { Ico } from "../../sistema/iconos";
import { UNIDADES } from "./comun";
import { nf } from "../../comun/formato";
import type { KitItem, Paso, Plantilla, TipoEquipo } from "../../datos/tipos";

function FormPlantilla({ t, tipo }: { t?: Plantilla; tipo?: string }) {
  const d = useDatos();
  const [unidad, setUnidad] = useState(t?.unidad || "meses");
  const [pasos, setPasos] = useState<Paso[]>(t?.pasos || []);
  const [kit, setKit] = useState<KitItem[]>(t?.kit || []);
  return (
    <Ventana titulo={t ? "Editar plantilla" : "Nueva plantilla"} ancho={680} onSubmit={async (v) => {
      const frecuencia = Math.round(numeroDe(v.frecuencia) || 0);
      if (!(frecuencia > 0)) throw { msg: "Indicá cada cuánto se hace." };
      if (pasos.some((x) => !x.texto.trim())) throw { msg: "Completá el texto de todos los pasos (o quitá los vacíos)." };
      const aviso = numeroDe(v.aviso) || 0;
      const fila = { tipo_equipo: v.tipo, titulo: v.titulo, descripcion: v.descripcion || null, frecuencia, unidad,
        aviso_dias: unidad === "horas" ? 7 : Math.round(aviso), aviso_horas: unidad === "horas" ? aviso : 50,
        horas_estimadas: v.horas_estimadas ? numeroDe(v.horas_estimadas) : null, pasos: pasos.map((x) => ({ ...x, texto: x.texto.trim() })), kit };
      if (t) await actualizar("plantillas_preventivo", t.id, fila); else await insertar("plantillas_preventivo", fila);
      await d.recargar("plantillas_preventivo"); avisar(t ? "Plantilla guardada. Para pasar los cambios a las tareas, tocá «Actualizar las tareas»." : "Plantilla creada. Tocá «Aplicar» para sumarla a los equipos.");
    }}>
      <Campo label="Tipo de equipo *"><select name="tipo" required defaultValue={t?.tipo_equipo || tipo || ""} disabled={!!t}><option value="">Elegí…</option>
        {d.tipos_equipo.filter((x) => x.activo).map((x) => <option key={x.sigla} value={x.sigla}>{x.sigla} · {x.nombre}</option>)}</select>
        {t && <input type="hidden" name="tipo" value={t.tipo_equipo} />}</Campo>
      <Campo label="Tarea *"><input type="text" name="titulo" required minLength={2} maxLength={200} defaultValue={t?.titulo} placeholder="Ej.: Purgar condensado" /></Campo>
      <Campo label="Qué hay que hacer"><textarea name="descripcion" defaultValue={t?.descripcion || ""} style={{ minHeight: 60 }} /></Campo>
      <div className="fila">
        <Campo label="Cada *"><input type="text" name="frecuencia" required inputMode="numeric" defaultValue={t?.frecuencia ?? 1} /></Campo>
        <Campo label="Unidad"><select value={unidad} onChange={(x) => setUnidad(x.target.value as Plantilla["unidad"])} aria-label="Unidad">
          {Object.entries(UNIDADES).map(([k, [, pl]]) => <option key={k} value={k}>{pl}</option>)}</select></Campo>
        <Campo label={unidad === "horas" ? "Avisar (horas antes)" : "Avisar (días antes)"}><input type="text" name="aviso" inputMode="decimal" key={unidad} defaultValue={unidad === "horas" ? (t?.aviso_horas ?? 50) : (t?.aviso_dias ?? 7)} /></Campo>
        <Campo label="Horas estimadas"><input type="text" name="horas_estimadas" inputMode="decimal" defaultValue={t?.horas_estimadas != null ? String(t.horas_estimadas).replace(".", ",") : ""} /></Campo>
      </div>
      <EditorPasos pasos={pasos} setPasos={setPasos} />
      <EditorKit d={d} kit={kit} setKit={setKit} />
    </Ventana>
  );
}

function ChecklistTurno({ t }: { t: TipoEquipo }) {
  const d = useDatos();
  const [pasos, setPasos] = useState<Paso[]>(t.checklist_turno || []);
  return (
    <Ventana titulo={"Checklist de inicio de turno · " + t.nombre} ancho={680} onSubmit={async () => {
      if (pasos.some((x) => !x.texto.trim())) throw { msg: "Completá el texto de todos los puntos (o quitá los vacíos)." };
      await actualizar("tipos_equipo", t.sigla, { checklist_turno: pasos.map((x) => ({ ...x, texto: x.texto.trim() })) }, "sigla");
      await d.recargar("tipos_equipo"); avisar("Checklist de turno guardado");
    }}>
      <p className="chico suave" style={{ margin: 0 }}>Lo completa el operario al empezar el turno, escaneando la etiqueta de la máquina (2 minutos: limpieza, ruidos, pérdidas, niveles). Un punto con problema o una medición fuera de rango le llega a mantenimiento como reporte de falla. También se carga el horómetro.</p>
      <EditorPasos pasos={pasos} setPasos={setPasos} titulo="Puntos del checklist" />
    </Ventana>
  );
}

export function Plantillas() {
  const d = useDatos();
  if (!hayGestion(d)) return <><h1>Plantillas por tipo</h1><p className="nota">Falta correr la migración <code>20261130000100_gestion.sql</code> en Supabase.</p></>;
  const auto = d.conf<boolean>("plantillas_auto", true) !== false;
  const aplicar = (t: Plantilla, act: boolean) => confirmar(act ? "Actualizar las tareas" : "Aplicar la plantilla",
    act ? <>Se suma «{t.titulo}» a los equipos {t.tipo_equipo} que no la tienen, y las tareas que ya salieron de esta plantilla toman sus datos actuales (frecuencia, checklist, kit). No se toca cuándo se hizo por última vez.</>
      : <>Se suma la tarea «{t.titulo}» a todos los equipos {t.tipo_equipo} (que no estén dados de baja) que todavía no la tienen.</>, act ? "Actualizar" : "Aplicar",
    async () => { const n = await llamar<number>("aplicar_plantilla", { p_plantilla: t.id, p_actualizar: act }); await d.recargar("preventivos"); avisar(n ? `Tarea sumada a ${n} equipo${n === 1 ? "" : "s"}` : act ? "Tareas actualizadas" : "Todos los equipos ya la tenían"); });
  const tipos = d.tipos_equipo.filter((x) => x.activo);
  return (
    <>
      <div className="encabezado"><div><Link to="/preventivos" className="chico">← Preventivos</Link><h1>Plantillas por tipo de equipo</h1>
        <p>Armá el plan de un tipo de equipo una vez y aplicalo a todos. {auto ? "Los equipos nuevos de ese tipo reciben sus tareas solos." : "Los equipos nuevos no reciben las tareas solos (está apagado)."}{" "}
          <button type="button" className="enlace" onClick={async () => { await actualizar("config", "plantillas_auto", { valor: !auto }, "clave"); await d.recargar("config"); }}>{auto ? "Apagar" : "Encender"}</button></p></div><span className="sp" />
        <button className="boton pri" onClick={() => abrir(<FormPlantilla />)}><Ico n="mas" />Plantilla</button></div>
      {tipos.map((tp) => {
        const l = d.plantillas_preventivo.filter((x) => x.tipo_equipo === tp.sigla && x.activo);
        const nEq = d.equipos.filter((e) => e.tipo === tp.sigla && e.estado !== "baja").length;
        return (
          <section key={tp.sigla} className="panel plantilla-tipo">
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}><h2 style={{ margin: 0 }}>{tp.nombre} <span className="chico suave">({tp.sigla} · {nEq} equipo{nEq === 1 ? "" : "s"})</span></h2><span className="sp" style={{ flex: 1 }} />
              <button className="boton chico" onClick={() => abrir(<ChecklistTurno t={tp} />)}>Checklist de turno ({tp.checklist_turno?.length || 0})</button>
              <button className="boton chico" onClick={() => abrir(<FormPlantilla tipo={tp.sigla} />)}><Ico n="mas" />Tarea</button></div>
            {l.length ? <div className="lista" style={{ marginTop: "var(--e2)" }}>{l.map((t) => {
              const n = d.preventivos.filter((p) => p.plantilla_id === t.id && p.activo).length;
              return <div key={t.id} className="item"><div className="cuerpo-item"><div className="t">{t.titulo}</div>
                <div className="meta"><span>Cada {t.frecuencia === 1 ? "" : nf.format(t.frecuencia) + " "}{UNIDADES[t.unidad][t.frecuencia === 1 ? 0 : 1]}</span>{t.pasos.length > 0 && <span>Checklist de {t.pasos.length} pasos</span>}
                  {t.kit.length > 0 && <span>Kit: {t.kit.length}</span>}{t.horas_estimadas != null && <span>{nf.format(t.horas_estimadas)} h</span>}</div></div>
                <div className="botones" style={{ alignItems: "center", justifyContent: "flex-end" }}>
                  <Pastilla c={n >= nEq && nEq ? "ok" : "alerta"}>En {n} de {nEq}</Pastilla>
                  <button className="boton chico pri" onClick={() => aplicar(t, false)}>Aplicar</button>
                  {n > 0 && <button className="boton chico" onClick={() => aplicar(t, true)}>Actualizar las tareas</button>}
                  <button className="boton chico" onClick={() => abrir(<FormPlantilla t={t} />)}>Editar</button>
                  <button className="boton chico" onClick={() => confirmar("Dar de baja la plantilla", <>Las tareas que ya salieron de ella siguen en el plan de cada equipo.</>, "Dar de baja",
                    async () => { await actualizar("plantillas_preventivo", t.id, { activo: false }); await d.recargar("plantillas_preventivo"); })}>Quitar</button>
                </div></div>;
            })}</div> : <p className="chico suave" style={{ margin: "var(--e2) 0 0" }}>Sin plantillas para este tipo.</p>}
          </section>);
      })}
    </>
  );
}
