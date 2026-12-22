// Ficha de trabajo y ficha de cierre. Las fichas de avance se cargan a medida que se trabaja (trabajo, horas, fotos).
// La de cierre no pide datos nuevos: resume horas y repuestos de la orden y la firma el responsable del área
// en el celular del técnico (sin cuenta propia). Causa, «¿se podía prevenir?» y horómetro quedan como opcionales.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useDatos } from "../../datos/store";
import { useSesion } from "../../datos/sesion";
import { useTema } from "../../sistema/tema";
import { actualizar, insertar, llamar } from "../../datos/cola";
import { TIPO_OT } from "../../datos/tipos";
import { Checklist, faltante, filasMediciones, fueraDeRango, hayGestion, numeroDe, type Respuesta } from "../../comun/pasos";
import { BloqueoVista, tieneBloqueo } from "./Gestion";
import { Captura, Medios, subir, subirAdjuntos, type Medio, type YaCargada } from "../../comun/archivos";
import { Campo, Codigo, avisar } from "../../comun/ui";
import { fd, nf, pesos } from "../../comun/formato";
import { costoOrden, num4, TERMINADAS } from "./comun";
import { ProveedorCampo, proveedorDe, valores } from "../../comun/proveedor";


/** Lienzo para firmar con el dedo. Devuelve la firma como PNG (o null si está vacío). */
export function Firma({ alCambiar }: { alCambiar: (png: (() => Promise<Blob | null>) | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const trazos = useRef(0);
  const aviso = useRef(alCambiar); aviso.current = alCambiar;
  useEffect(() => {
    const c = ref.current!, r = c.getBoundingClientRect(), k = window.devicePixelRatio || 1;
    c.width = r.width * k; c.height = r.height * k;
    const g = c.getContext("2d")!; g.scale(k, k); g.lineWidth = 2.4; g.lineCap = "round"; g.lineJoin = "round"; g.strokeStyle = "#0b1d33";
    let dibujando = false;
    const pos = (e: PointerEvent) => { const b = c.getBoundingClientRect(); return [e.clientX - b.left, e.clientY - b.top] as const; };
    const abajo = (e: PointerEvent) => { dibujando = true; c.setPointerCapture(e.pointerId); const [x, y] = pos(e); g.beginPath(); g.moveTo(x, y); g.lineTo(x + 0.1, y + 0.1); g.stroke(); };
    const mueve = (e: PointerEvent) => { if (!dibujando) return; const [x, y] = pos(e); g.lineTo(x, y); g.stroke(); };
    const arriba = () => {
      if (!dibujando) return; dibujando = false; trazos.current++;
      aviso.current(() => new Promise((res) => c.toBlob(res, "image/png")));
    };
    c.addEventListener("pointerdown", abajo); c.addEventListener("pointermove", mueve); c.addEventListener("pointerup", arriba); c.addEventListener("pointercancel", arriba);
    return () => { c.removeEventListener("pointerdown", abajo); c.removeEventListener("pointermove", mueve); c.removeEventListener("pointerup", arriba); c.removeEventListener("pointercancel", arriba); };
  }, []);
  return (
    <div className="form" style={{ gap: "var(--e1)" }}>
      <canvas ref={ref} className="firma" aria-label="Firma del responsable del área" />
      <div className="botones"><button type="button" className="boton chico" onClick={() => {
        const c = ref.current!; c.getContext("2d")!.clearRect(0, 0, c.width, c.height); trazos.current = 0; alCambiar(null);
      }}>Borrar la firma</button><span className="chico suave" style={{ alignSelf: "center" }}>Firmá con el dedo dentro del recuadro</span></div>
    </div>
  );
}

export function FichaTrabajo() {
  const { id } = useParams();
  const [qs] = useSearchParams();
  const cierre = qs.get("cierre") === "1";
  const d = useDatos(), s = useSesion(), tema = useTema(), nav = useNavigate();
  const [antes, setAntes] = useState<Medio[]>([]);
  const [despues, setDespues] = useState<Medio[]>([]);
  const [firma, setFirma] = useState<(() => Promise<Blob | null>) | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resp, setResp] = useState<Record<string, Respuesta>>({});
  const [masAntes, setMasAntes] = useState(false), [masDespues, setMasDespues] = useState(false);
  const o = d.ordenes.find((x) => x.id === id);
  if (!o) return <p className="vacio">No existe la orden o no tenés acceso.</p>;
  const e = d.equipo(o.equipo_id);
  const ot = `${tema.t("orden_abrev")}-${num4(o.numero)}`;
  const jefe = s.usuario!.perfil === "jefe";
  const cambiaTipo = jefe || s.usuario!.perfil === "encargado";
  const g = hayGestion(d);
  const prev = d.preventivos.find((x) => x.id === o.preventivo_id);
  const pasos = g && cierre && !d.mediciones.some((m) => m.orden_id === o.id) ? prev?.pasos || [] : [];
  const bloqueo = g && tieneBloqueo(e);
  // Lo que ya se cargó en la orden (reporte del operario y fichas anteriores), para no volver a pedirlo.
  const previas = d.fichas.filter((f) => f.orden_id === o.id).sort((a, b) => a.hecho_en.localeCompare(b.hecho_en));
  const horasPrevias = previas.reduce((a, f) => a + Number(f.horas || 0), 0);
  const adjReporte = o.reporte_id ? d.adjuntos.filter((a) => a.tabla === "reportes_falla" && a.registro_id === o.reporte_id && a.tipo === "foto") : [];
  const adjFichas = d.adjuntos.filter((a) => a.tabla === "fichas" && a.tipo === "foto" && previas.some((f) => f.id === a.registro_id));
  const fotosAntes = [...adjReporte, ...adjFichas.filter((a) => a.momento !== "despues")], fotosDespues = adjFichas.filter((a) => a.momento === "despues");
  const yaCargadas: YaCargada[] = [...adjReporte.map((a) => ({ bytes: a.bytes, donde: "en el reporte de falla" })),
    ...adjFichas.map((a) => { const f = previas.find((x) => x.id === a.registro_id); return { bytes: a.bytes, donde: `en la ficha del ${f ? fd(f.hecho_en) : "otro día"}` }; })];
  // Cierre «simple»: ya hay fichas cargadas, así que solo se resume y se firma.
  const soloFirma = cierre && previas.length > 0;
  const trabajoOpcional = soloFirma;
  const costo = costoOrden(d, o.id);
  const horasParadaPrevias = previas.reduce((a, f) => a + Number(f.horas_parada || 0), 0);
  const verAntes = !fotosAntes.length || masAntes || antes.length > 0, verDespues = !fotosDespues.length || masDespues || despues.length > 0;
  if ([...TERMINADAS, "cerrada", "anulada"].includes(o.estado)) return <><h1>{ot}</h1><p className="nota">La orden ya está {d.item("estado_orden", o.estado)?.nombre.toLowerCase()}: no se cargan más fichas.</p><Link to={"/ordenes/" + o.id}>Volver a la orden</Link></>;

  async function guardar(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget), v = (k: string) => String(f.get(k) || "").trim();
    const num = (k: string) => { const x = v(k).replace(",", "."); return x === "" ? 0 : Number(x); };
    setOcupado(true); setError(null);
    try {
      const contratista = !!v("contratista");
      if (bloqueo && !soloFirma && !contratista && f.get("bloqueo") !== "si") throw { msg: "Confirmá que hiciste el bloqueo de energías y verificaste que no quedó energía." };
      if (pasos.length) { const x = faltante(pasos, resp); if (x) throw { msg: "Falta completar el checklist: " + x }; }
      const h = numeroDe(v("horometro"));
      if (h != null && (Number.isNaN(h) || h < 0)) throw { msg: "El horómetro tiene que ser un número." };
      if (h != null) await llamar("cargar_horometro", { p_equipo: o!.equipo_id, p_valor: h });
      let firma_ruta: string | null = null;
      if (cierre && o!.requiere_verificacion) {
        if (!v("supervisor")) throw { msg: `Escribí el nombre del ${tema.t("supervisor").toLowerCase()}.` };
        const png = firma ? await firma() : null;
        if (!png) throw { msg: `Falta la firma del ${tema.t("supervisor").toLowerCase()}.` };
        firma_ruta = await subir("adjuntos", `${s.usuario!.id}/firma-${crypto.randomUUID()}.png`, png, "image/png");
      }
      if (cierre && cambiaTipo && v("tipo_ot") && v("tipo_ot") !== o!.tipo) await actualizar("ordenes", o!.id, { tipo: v("tipo_ot") });
      for (const m of filasMediciones(pasos, resp, { equipo_id: o!.equipo_id, orden_id: o!.id, preventivo_id: o!.preventivo_id, origen: "preventivo" })) await insertar("mediciones", m);
      const fid = crypto.randomUUID();
      const fila = await insertar("fichas", { tecnico_id: v("contratista") ? null : s.usuario!.id,
        id: fid, orden_id: o!.id, contratista_id: jefe ? await proveedorDe(valores(f), "contratista", d) : null, es_cierre: cierre, trabajo: v("trabajo") || (trabajoOpcional ? "Cierre de la orden (el trabajo está en las fichas anteriores)." : ""), horas: num("horas"), horas_parada: num("horas_parada"),
        causa: cierre ? v("causa") || null : null, supervisor_nombre: v("supervisor") || null, firma_ruta, remito: v("remito") || null, hecho_en: new Date().toISOString(),
        ...(g ? { prevenible: cierre && v("prevenible") ? v("prevenible") : null, bloqueo_verificado: bloqueo && !soloFirma && !contratista ? true : null } : {}),
      });
      try {
        await subirAdjuntos(s.usuario!.id, "fichas", fid, antes, "antes");
        await subirAdjuntos(s.usuario!.id, "fichas", fid, despues, "despues");
      } catch { avisar("La ficha se guardó, pero no se pudieron subir todas las fotos."); }
      await d.recargar("fichas", "ordenes", "equipos", "adjuntos", "mediciones");
      const malos = pasos.filter((p) => (p.tipo === "check" ? resp[p.id]?.ok === false : fueraDeRango(p, numeroDe(resp[p.id]?.valor)))).length;
      if (malos) avisar(`${malos} ${malos === 1 ? "punto quedó" : "puntos quedaron"} fuera de rango: se generó la orden correctiva`);
      avisar(fila?._pendiente ? "Sin señal: la ficha quedó guardada en el celular y se envía al volver la señal" : cierre ? "Orden terminada" : "Ficha guardada"); nav("/ordenes/" + o!.id, { replace: true });
    } catch (x) { setError((x as { msg?: string }).msg || "No se pudo guardar."); setOcupado(false); }
  }

  return (
    <>
      <div className="encabezado"><div><Link to={"/ordenes/" + o.id} className="chico">← {ot}</Link>
        <h1>{cierre ? tema.t("ficha_cierre") : tema.t("ficha")}</h1>
        <p><Codigo>{e?.codigo}</Codigo> {e?.nombre} · {o.titulo}</p></div></div>
      {!cierre && <p className="nota">Cargá una ficha por cada trabajo, a medida que lo hacés: la orden sigue abierta. Cuando esté todo hecho, tocá{" "}
        <Link to={`/ordenes/${o.id}/ficha?cierre=1`} replace>{tema.t("ficha_cierre").toLowerCase()}</Link>: suma las horas y los repuestos y la firma el {tema.t("supervisor").toLowerCase()}.</p>}
      {(previas.length > 0 || fotosAntes.length > 0) && <section className="panel ya-cargado">
        <h2 style={{ marginTop: 0 }}>Ya cargado en esta orden</h2>
        <p className="chico suave" style={{ marginTop: 0 }}>No hace falta volver a cargarlo{cierre ? ": acá solo va lo que falta para terminar" : ""}.</p>
        {previas.length > 0 && <ul className="ya-fichas">{previas.map((f) => <li key={f.id}><b>{fd(f.hecho_en)}</b> · {d.usuarioDe(f.tecnico_id)?.nombre || d.proveedores.find((x) => x.id === f.contratista_id)?.nombre || "—"}
          {Number(f.horas) ? ` · ${nf.format(Number(f.horas))} h` : ""}{f.remito ? ` · remito ${f.remito}` : ""}<div className="chico" style={{ whiteSpace: "pre-wrap" }}>{f.trabajo}</div></li>)}</ul>}
        {fotosAntes.length > 0 && <><b className="chico">Fotos de antes ({fotosAntes.length}){adjReporte.length ? " · incluye las del reporte de falla" : ""}</b><Medios adjuntos={fotosAntes} alt="Ya cargada" /></>}
        {fotosDespues.length > 0 && <><b className="chico">Fotos de después ({fotosDespues.length})</b><Medios adjuntos={fotosDespues} alt="Ya cargada" /></>}
        {cierre && <div className="totales-cierre">
          <div className="kpi"><span className="v">{nf.format(horasPrevias)} h</span><span className="k">Horas de trabajo en total</span></div>
          {horasParadaPrevias > 0 && <div className="kpi"><span className="v">{nf.format(horasParadaPrevias)} h</span><span className="k">Máquina parada</span></div>}
          <div className="kpi"><span className="v">{pesos(costo.materiales)}</span><span className="k">Repuestos y servicios ({costo.items.length})</span></div>
          {costo.valorHora > 0 && <div className="kpi"><span className="v">{pesos(costo.total)}</span><span className="k">Costo total (con {pesos(costo.manoDeObra)} de mano de obra)</span></div>}
        </div>}
        {cierre && costo.items.length > 0 && <div className="tabla"><table><tbody>{costo.items.map((c) => <tr key={c.id}><td>{c.descripcion}{Number(c.cantidad) !== 1 ? <span className="chico suave"> × {nf.format(Number(c.cantidad))}</span> : null}</td><td className="n">{pesos(Number(c.cantidad) * Number(c.costo_unitario))}</td></tr>)}</tbody></table></div>}
        {cierre && <p className="chico suave" style={{ margin: 0 }}>¿Falta un repuesto? Cargalo en la orden antes de cerrar (también se puede sumar después, mientras no esté cerrada).</p>}
      </section>}
      <form className="form panel" onSubmit={guardar}>
        {bloqueo && e && !soloFirma && <section className="aviso-bloqueo form" style={{ gap: "var(--e1)" }}>
          <h2 style={{ margin: 0 }}>Bloqueo de energías</h2>
          <BloqueoVista e={e} compacto />
          <label className="check-grande"><input type="checkbox" name="bloqueo" value="si" /> Corté y bloqueé estas energías y verifiqué que no quedó energía{jefe ? " (si lo hizo un contratista, no hace falta)" : ""}</label>
        </section>}
        {jefe && !soloFirma && <ProveedorCampo name="contratista" label="Trabajo hecho por" valor={o.contratista_id} vacio={"Yo (" + s.usuario!.nombre + ")"} ayuda={"Si lo hizo un " + tema.t("contratista").toLowerCase() + ", elegilo o cargalo: la ficha queda a su nombre"} />}
        {!soloFirma && <>
          <Campo label="Trabajo realizado *"><textarea name="trabajo" required minLength={2} placeholder="Qué se hizo, qué se cambió, qué falta" /></Campo>
          <div className="fila">
            <Campo label={previas.length ? "Horas de trabajo (solo las nuevas)" : "Horas de trabajo"} ayuda={horasPrevias ? `Ya hay ${nf.format(horasPrevias)} h en las fichas anteriores: no las vuelvas a sumar` : undefined}><input type="text" name="horas" inputMode="decimal" pattern="[0-9]+([,.][0-9]+)?" title="Un número, por ejemplo 1,5" placeholder="Ej.: 1,5" /></Campo>
            <Campo label="Horas de máquina parada"><input type="text" name="horas_parada" inputMode="decimal" pattern="[0-9]+([,.][0-9]+)?" title="Un número, por ejemplo 2,5" /></Campo>
            <Campo label="Remito"><input type="text" name="remito" /></Campo>
          </div>
        </>}
        {pasos.length > 0 && <section className="form" style={{ gap: "var(--e2)" }}><h2 style={{ margin: 0 }}>Checklist del preventivo</h2>
          <p className="chico suave" style={{ margin: 0 }}>Lo que quede con problema o fuera de rango genera sola una orden correctiva.</p>
          <Checklist pasos={pasos} respuestas={resp} setRespuestas={setResp} /></section>}
        {!soloFirma && <div className="g2 grilla">
          {verAntes ? <Captura medios={antes} setMedios={setAntes} titulo="Fotos de antes" compacto video={false} otros={[{ medios: despues, donde: "en «Fotos de después»" }]} yaCargadas={yaCargadas} />
            : <div className="captura"><b>Fotos de antes</b><p className="chico suave" style={{ margin: 0 }}>✓ Ya hay {fotosAntes.length} (arriba).</p>
              <button type="button" className="boton chico" style={{ alignSelf: "start" }} onClick={() => setMasAntes(true)}>Sumar otra foto de antes</button></div>}
          {verDespues ? <Captura medios={despues} setMedios={setDespues} titulo="Fotos de después" compacto video={false} otros={[{ medios: antes, donde: "en «Fotos de antes»" }]} yaCargadas={yaCargadas} />
            : <div className="captura"><b>Fotos de después</b><p className="chico suave" style={{ margin: 0 }}>✓ Ya hay {fotosDespues.length} (arriba).</p>
              <button type="button" className="boton chico" style={{ alignSelf: "start" }} onClick={() => setMasDespues(true)}>Sumar otra foto de después</button></div>}
        </div>}
        {cierre && (cambiaTipo
          ? <Campo label="Tipo de mantenimiento que se hizo *" ayuda="Se eligió al crear la orden. Si al final fue otro (por ejemplo, una mejora), cambialo acá.">
              <select name="tipo_ot" required defaultValue={o.tipo}>{Object.entries(TIPO_OT).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></Campo>
          : <p className="chico" style={{ margin: 0 }}>Tipo de mantenimiento: <b>{TIPO_OT[o.tipo] || o.tipo}</b>. Si fue otro, avisale al jefe o al encargado para que lo cambie en la orden.</p>)}
        {cierre && <details className="opcionales-cierre">
          <summary>Datos opcionales del cierre{soloFirma ? " (observación, fotos, causa, horómetro)" : " (causa, horómetro)"}</summary>
          <div className="form">
            {soloFirma && <Campo label="Observación final" ayuda="Opcional. Si ya está todo en las fichas, dejalo vacío."><textarea name="trabajo" placeholder="Ej.: se probó la máquina y quedó funcionando" /></Campo>}
            {g && o.tipo === "correctiva" && <Campo label="¿Se podía prevenir?" ayuda="Si se podía, el jefe recibe la sugerencia de sumar una tarea preventiva">
              <select name="prevenible" defaultValue=""><option value="">Sin indicar</option><option value="si">Sí, con una revisión o un cambio a tiempo</option><option value="no">No (rotura imprevisible, mal uso, accidente)</option><option value="no_se">No sé</option></select></Campo>}
            <Campo label="Causa de la falla"><select name="causa" defaultValue=""><option value="">Sin indicar</option>{d.listas.filter((x) => x.lista === "causa" && x.activo).map((x) => <option key={x.clave} value={x.clave}>{x.nombre}</option>)}</select></Campo>
            {g && <Campo label={tema.t("horometro") + " actual (h)"} ayuda="Mantiene al día las tareas por horas de uso"><input type="text" name="horometro" inputMode="decimal" placeholder={e?.horometro != null ? "Último: " + e.horometro : ""} /></Campo>}
            {soloFirma && <Captura medios={despues} setMedios={setDespues} titulo="Foto de cómo quedó" compacto video={false} yaCargadas={yaCargadas} />}
          </div>
        </details>}
        {cierre && o.requiere_verificacion && <section className="form" style={{ borderTop: "var(--borde) solid var(--linea)", paddingTop: "var(--e3)" }}>
          <h2 style={{ margin: 0 }}>Firma del {tema.t("supervisor").toLowerCase()}</h2>
          <p className="chico suave" style={{ margin: 0 }}>Revisa que el trabajo quedó bien y firma acá, en este celular. Con la firma se termina la orden.</p>
          <Campo label={"Nombre del " + tema.t("supervisor").toLowerCase() + " *"}><input type="text" name="supervisor" autoComplete="off" /></Campo>
          <Firma alCambiar={(f) => setFirma(() => f)} />
        </section>}
        {error && <p className="nota critico" role="alert">{error}</p>}
        <div className="botones"><button className="boton pri grande" type="submit" disabled={ocupado}>{ocupado ? "Guardando…" : cierre ? "Terminar la orden" : "Guardar ficha"}</button></div>
      </form>
    </>
  );
}
