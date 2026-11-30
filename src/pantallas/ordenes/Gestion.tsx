// En la orden: bloqueo de energías del equipo, checklist del preventivo (resultados) y repuestos del stock.
import { useState } from "react";
import { Link } from "react-router-dom";
import { useDatos } from "../../datos/store";
import { insertar } from "../../datos/cola";
import { Campo, Pastilla, Ventana, abrir, avisar } from "../../comun/ui";
import { fdt, nf } from "../../comun/formato";
import { numeroDe, rango } from "../../comun/pasos";
import { usadoEnOrden } from "../stock/Stock";
import { num4 } from "./comun";
import type { Bloqueo, Equipo, Orden } from "../../datos/tipos";

type D = ReturnType<typeof useDatos>;
export const ENERGIAS: Record<string, string> = {
  electrica: "Eléctrica", neumatica: "Neumática", hidraulica: "Hidráulica", mecanica: "Mecánica (resortes, gravedad, inercia)", termica: "Térmica (calor, vapor)", quimica: "Química", otra: "Otra",
};
export const tieneBloqueo = (e: Equipo | undefined): e is Equipo & { bloqueo: Bloqueo } => !!e?.bloqueo?.energias?.length;

/** Procedimiento de bloqueo de energías del equipo (lo que se corta, dónde y cómo se verifica). */
export function BloqueoVista({ e, compacto }: { e: Equipo; compacto?: boolean }) {
  if (!tieneBloqueo(e)) return null;
  const b = e.bloqueo;
  return (
    <div className="bloqueo">
      <ol>{b.energias.map((x, i) => <li key={i}><b>{ENERGIAS[x.tipo] || x.tipo}</b>: cortar en {x.punto}{x.como ? <> · verificar: {x.como}</> : null}</li>)}</ol>
      {!compacto && <p className="chico" style={{ margin: 0 }}>Después de cortar: bloquear con candado y tarjeta, y <b>verificar ausencia de energía</b> antes de tocar.</p>}
      {b.epp && <p className="chico" style={{ margin: 0 }}>EPP: {b.epp}</p>}
      {b.notas && <p className="chico" style={{ margin: 0, whiteSpace: "pre-wrap" }}>{b.notas}</p>}
    </div>
  );
}

/** Editor del procedimiento de bloqueo (jefe). */
export function EditarBloqueo({ e, guardar }: { e: Equipo; guardar: (b: Bloqueo | null) => Promise<void> }) {
  const [en, setEn] = useState(e.bloqueo?.energias?.length ? e.bloqueo.energias : [{ tipo: "electrica", punto: "", como: "" }]);
  const cambiar = (i: number, x: Partial<Bloqueo["energias"][number]>) => setEn(en.map((y, j) => (j === i ? { ...y, ...x } : y)));
  return (
    <Ventana titulo={"Bloqueo de energías · " + e.codigo} ancho={680} onSubmit={async (v) => {
      const energias = en.filter((x) => x.punto.trim()).map((x) => ({ tipo: x.tipo, punto: x.punto.trim(), ...(x.como?.trim() ? { como: x.como.trim() } : {}) }));
      await guardar(energias.length ? { energias, ...(v.epp ? { epp: v.epp } : {}), ...(v.notas ? { notas: v.notas } : {}) } : null);
    }}>
      <p className="chico suave" style={{ margin: 0 }}>Cada energía que hay que cortar antes de intervenir: dónde se corta y cómo se verifica que no quedó energía. Se muestra en cada orden de este equipo y el técnico confirma el bloqueo al cargar la ficha.</p>
      {en.map((x, i) => (
        <div key={i} className="paso-fila">
          <select value={x.tipo} onChange={(ev) => cambiar(i, { tipo: ev.target.value })} aria-label={`Energía ${i + 1}`}>{Object.entries(ENERGIAS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
          <input type="text" value={x.punto} onChange={(ev) => cambiar(i, { punto: ev.target.value })} placeholder="Dónde se corta: Tablero TG-3, llave Q5" aria-label={`Punto de corte ${i + 1}`} style={{ flex: 2 }} />
          <input type="text" value={x.como || ""} onChange={(ev) => cambiar(i, { como: ev.target.value })} placeholder="Cómo verificar: multímetro en bornes" aria-label={`Verificación ${i + 1}`} style={{ flex: 2 }} />
          <button type="button" className="boton chico" onClick={() => setEn(en.filter((_, j) => j !== i))} aria-label={`Quitar energía ${i + 1}`}>×</button>
        </div>))}
      <button type="button" className="boton chico" style={{ alignSelf: "start" }} onClick={() => setEn([...en, { tipo: "electrica", punto: "", como: "" }])}>+ Energía</button>
      <Campo label="EPP necesario"><input type="text" name="epp" defaultValue={e.bloqueo?.epp || ""} placeholder="Ej.: guantes dieléctricos, anteojos" /></Campo>
      <Campo label="Notas"><textarea name="notas" defaultValue={e.bloqueo?.notas || ""} placeholder="Ej.: esperar 5 minutos a que se descarguen los capacitores" /></Campo>
    </Ventana>
  );
}

/** Resultados del checklist de la orden (o los pasos pendientes, si todavía no se completó). */
export function ChecklistOrden({ o }: { o: Orden }) {
  const d = useDatos();
  const l = d.mediciones.filter((m) => m.orden_id === o.id).sort((a, b) => a.hecho_en.localeCompare(b.hecho_en));
  const p = d.preventivos.find((x) => x.id === o.preventivo_id);
  if (!l.length && !p?.pasos?.length) return null;
  return (
    <section className="panel checklist-orden">
      <h2 style={{ marginTop: 0 }}>Checklist{l.length ? "" : " (se completa con la ficha de cierre)"}</h2>
      {l.length ? <div className="tabla"><table><tbody>{l.map((m) => (
        <tr key={m.id} className={m.fuera_rango ? "mal" : ""}><td>{m.paso}{m.nota && <div className="chico suave">{m.nota}</div>}</td>
          <td>{m.tipo === "check" ? (m.ok ? "Bien" : "Con problema") : `${nf.format(Number(m.valor))}${m.unidad ? " " + m.unidad : ""}`}
            {m.tipo === "medicion" && <div className="chico suave">aceptable: {rango({ min: m.minimo, max: m.maximo, unidad: m.unidad }) || "—"}</div>}</td>
          <td>{m.fuera_rango ? <Pastilla c="critico">{m.tipo === "check" ? "Con problema" : "Fuera de rango"}</Pastilla> : <Pastilla c="ok">OK</Pastilla>}
            {m.alarma_orden_id && m.alarma_orden_id !== o.id && <div className="chico"><AlarmaLink d={d} id={m.alarma_orden_id} /></div>}</td></tr>))}</tbody></table></div>
        : <ol className="chico">{p!.pasos!.map((x) => <li key={x.id}>{x.texto}{x.tipo === "medicion" ? ` (medir${rango(x) ? ", aceptable: " + rango(x) : ""})` : ""}</li>)}</ol>}
    </section>
  );
}
function AlarmaLink({ d, id }: { d: D; id: string }) {
  const o = d.ordenes.find((x) => x.id === id);
  return o ? <Link to={"/ordenes/" + o.id}>Generó la OT-{num4(o.numero)}</Link> : <span className="suave">Generó una orden correctiva</span>;
}

function UsarRepuesto({ o, repuestoId, devolver }: { o: Orden; repuestoId?: string; devolver?: boolean }) {
  const d = useDatos();
  const [rep, setRep] = useState(repuestoId || "");
  const r = d.repuestos.find((x) => x.id === rep);
  const usado = r ? usadoEnOrden(d, o.id, r.id) : 0;
  return (
    <Ventana titulo={devolver ? "Devolver al stock" : "Usar un repuesto del stock"} ok={devolver ? "Devolver" : "Usar"} onSubmit={async (v) => {
      const c = numeroDe(v.cantidad);
      if (!rep) throw { msg: "Elegí el repuesto." };
      if (!c || Number.isNaN(c) || c <= 0) throw { msg: "Indicá la cantidad." };
      if (!devolver && r && c > Number(r.stock)) throw { msg: `No alcanza: hay ${nf.format(Number(r.stock))} ${r.unidad}. Pedí el faltante con «Pedir repuesto».` };
      if (devolver && c > usado) throw { msg: `Se usaron ${nf.format(usado)} en esta orden: no se puede devolver más.` };
      await insertar("movimientos_stock", { repuesto_id: rep, tipo: devolver ? "devolucion" : "consumo", cantidad: c, orden_id: o.id, hecho_en: new Date().toISOString() });
      await d.recargar("repuestos", "movimientos_stock", "costos_orden"); avisar(devolver ? "Devuelto al stock" : "Repuesto descontado del stock y sumado a los costos");
    }}>
      <Campo label="Repuesto *"><select value={rep} onChange={(e) => setRep(e.target.value)} disabled={!!repuestoId} aria-label="Repuesto"><option value="">Elegí…</option>
        {d.repuestos.filter((x) => x.activo || x.id === repuestoId).map((x) => <option key={x.id} value={x.id}>{x.codigo ? x.codigo + " · " : ""}{x.nombre} (hay {nf.format(Number(x.stock))} {x.unidad})</option>)}</select></Campo>
      <Campo label={`Cantidad${r ? " (" + r.unidad + ")" : ""} *`}><input type="text" name="cantidad" inputMode="decimal" required defaultValue={devolver ? String(usado).replace(".", ",") : "1"} /></Campo>
      {r?.ubicacion && <p className="chico suave" style={{ margin: 0 }}>Está en: {r.ubicacion}</p>}
    </Ventana>
  );
}

/** Repuestos del stock en la orden: el kit del preventivo (reservado) y lo que se usó. */
export function RepuestosOrden({ o, puede }: { o: Orden; puede: boolean }) {
  const d = useDatos();
  const kit = d.preventivos.find((x) => x.id === o.preventivo_id)?.kit || [];
  const usados = [...new Set(d.movimientos_stock.filter((m) => m.orden_id === o.id).map((m) => m.repuesto_id))];
  const ids = [...new Set([...kit.map((k) => k.repuesto_id), ...usados])];
  if (!ids.length && !(puede && d.repuestos.length)) return null;
  return (
    <section className="panel repuestos-orden">
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}><h2 style={{ margin: 0 }}>Repuestos del stock</h2><span className="sp" style={{ flex: 1 }} />
        {puede && <button className="boton chico" onClick={() => abrir(<UsarRepuesto o={o} />)}>Usar del stock</button>}</div>
      {ids.length ? <div className="tabla"><table><thead><tr><th>Repuesto</th><th className="n">Kit</th><th className="n">Usado</th><th className="n">En stock</th><th /></tr></thead><tbody>
        {ids.map((id) => { const r = d.repuestos.find((x) => x.id === id), k = kit.find((x) => x.repuesto_id === id), u = usadoEnOrden(d, o.id, id); return (
          <tr key={id}><td>{r ? <>{r.nombre}<div className="chico suave">{[r.codigo, r.ubicacion].filter(Boolean).join(" · ")}</div></> : "—"}</td>
            <td className="n">{k ? nf.format(Number(k.cantidad)) : "—"}</td><td className="n">{nf.format(u)}</td><td className="n">{r ? nf.format(Number(r.stock)) + " " + r.unidad : "—"}</td>
            <td><div className="botones" style={{ justifyContent: "flex-end" }}>
              {puede && r && k && u < Number(k.cantidad) && <button className="boton chico pri" onClick={() => abrir(<UsarRepuesto o={o} repuestoId={id} />)}>Usar</button>}
              {puede && u > 0 && <button className="boton chico" onClick={() => abrir(<UsarRepuesto o={o} repuestoId={id} devolver />)}>Devolver</button>}
            </div></td></tr>); })}
      </tbody></table></div> : <p className="chico suave" style={{ margin: "var(--e2) 0 0" }}>Si sacás un repuesto del pañol, registralo con «Usar del stock»: se descuenta del stock y su costo se suma solo a la orden.</p>}
      {d.movimientos_stock.some((m) => m.orden_id === o.id) && <p className="chico suave" style={{ margin: "var(--e2) 0 0" }}>Último movimiento: {fdt(d.movimientos_stock.filter((m) => m.orden_id === o.id)[0].hecho_en)}</p>}
    </section>
  );
}
