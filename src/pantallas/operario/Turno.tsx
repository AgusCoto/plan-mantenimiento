// Checklist de inicio de turno: el operario (o quien maneje la máquina) escanea la etiqueta y en dos minutos
// revisa limpieza, ruidos, pérdidas y niveles, y carga el horómetro. Lo que tiene problema le llega a
// mantenimiento como reporte de falla. Funciona sin señal (se envía al volver).
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useDatos } from "../../datos/store";
import { useSesion } from "../../datos/sesion";
import { useTema } from "../../sistema/tema";
import { insertar, llamar } from "../../datos/cola";
import { Codigo } from "../../comun/ui";
import { Checklist, faltante, filasMediciones, fueraDeRango, numeroDe, type Respuesta } from "../../comun/pasos";
import { hoy, ymd } from "../../comun/formato";
import type { Equipo } from "../../datos/tipos";

type D = ReturnType<typeof useDatos>;
export const pasosTurno = (d: D, e: Equipo | undefined) => (e ? d.tipos_equipo.find((t) => t.sigla === e.tipo)?.checklist_turno || [] : []);
export const turnoHechoHoy = (d: D, e: Equipo, usuario: string) => d.mediciones.some((m) => m.equipo_id === e.id && m.origen === "turno" && m.creado_por === usuario && ymd(new Date(m.hecho_en)) === hoy());

export function Turno() {
  const { id } = useParams();
  const d = useDatos(), s = useSesion(), tema = useTema();
  const [resp, setResp] = useState<Record<string, Respuesta>>({});
  const [horometro, setHorometro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [listo, setListo] = useState<{ malos: number; pendiente: boolean } | null>(null);
  const e = d.equipo(id);
  const pasos = pasosTurno(d, e);
  if (!e) return <><h1>Checklist de turno</h1><p className="suave">No encontramos el equipo.</p><Link className="boton" to="/">Volver</Link></>;
  if (listo) return (
    <div className="listo">
      <div className="ic" aria-hidden="true">✓</div>
      <h1>Checklist {listo.pendiente ? "guardado" : "enviado"}</h1>
      <p>{listo.malos ? `${listo.malos} punto${listo.malos === 1 ? "" : "s"} con problema: mantenimiento ya recibió el aviso.` : "Todo bien. ¡Buen turno!"}</p>
      {listo.pendiente && <p className="nota">No hay señal: se envía solo cuando vuelva.</p>}
      <Link className="boton pri grande" to="/">Volver al inicio</Link>
      <Link className="boton" to={"/reportar/" + e.id}>Reportar otra falla</Link>
    </div>
  );
  async function enviar() {
    setError(null);
    const x = faltante(pasos, resp);
    if (x) { setError("Falta responder: " + x); return; }
    const h = numeroDe(horometro);
    if (h != null && (Number.isNaN(h) || h < 0)) { setError("El horómetro tiene que ser un número."); return; }
    setOcupado(true);
    try {
      if (h != null) await llamar("cargar_horometro", { p_equipo: e!.id, p_valor: h });
      let pendiente = false;
      for (const m of filasMediciones(pasos, resp, { equipo_id: e!.id, origen: "turno" })) { const r = await insertar("mediciones", m); pendiente ||= !!r?._pendiente; }
      await d.recargar("mediciones", "reportes_falla", "equipos");
      setListo({ malos: pasos.filter((p) => (p.tipo === "check" ? resp[p.id]?.ok === false : fueraDeRango(p, numeroDe(resp[p.id]?.valor)))).length, pendiente });
      window.scrollTo(0, 0);
    } catch (x) { setError((x as { msg?: string }).msg || "No se pudo enviar."); }
    setOcupado(false);
  }
  return (
    <>
      <div><Link to={"/reportar/" + e.id} className="chico">← {tema.t("reportar")}</Link><h1>Checklist de inicio de turno</h1>
        <p><Codigo>{e.codigo}</Codigo> {e.nombre}</p></div>
      {turnoHechoHoy(d, e, s.usuario!.id) && <p className="nota">Ya hiciste el checklist de esta máquina hoy. Si cambió algo, podés hacerlo de nuevo.</p>}
      {pasos.length ? <Checklist pasos={pasos} respuestas={resp} setRespuestas={setResp} /> : <p className="nota">Este tipo de equipo todavía no tiene checklist de turno (lo arma el jefe de mantenimiento en Preventivos → Plantillas por tipo). Podés cargar igual el horómetro.</p>}
      <label className="campo" style={{ maxWidth: 260 }}><span>{tema.t("horometro")} (h){e.horometro != null ? ` · último: ${e.horometro}` : ""}</span>
        <input type="text" inputMode="decimal" value={horometro} onChange={(x) => setHorometro(x.target.value)} aria-label="Horómetro" placeholder="Opcional" /></label>
      {error && <p className="nota critico" role="alert">{error}</p>}
      <div className="enviar"><button type="button" className="boton pri grande" disabled={ocupado || (!pasos.length && !horometro.trim())} onClick={enviar}>{ocupado ? "Enviando…" : "Enviar checklist"}</button></div>
    </>
  );
}
