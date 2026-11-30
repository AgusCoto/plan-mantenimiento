// Checklists: editor de pasos (jefe), completar el checklist (técnico u operario) y kit de repuestos.
// Un paso se tilda (bien / con problema) o se mide (valor con rango aceptable). Lo que sale de rango
// lo marca la base y genera sola la orden correctiva (o el reporte, en el checklist de turno).
import { useState } from "react";
import type { useDatos } from "../datos/store";
import type { KitItem, Paso } from "../datos/tipos";
import { nf } from "./formato";

type D = ReturnType<typeof useDatos>;
/** ¿Ya se corrió la migración de gestión (checklists, stock, vencimientos…)? */
export const hayGestion = (d: D) => d.config.some((c) => c.clave === "prev_auto");
export const numeroDe = (s: string | undefined | null) => {
  const t = String(s ?? "").trim();
  if (!t) return null;
  // Formato argentino: 18.500 o 18.500,50 (punto de miles, coma decimal); también 2.5 o 2,5
  const miles = /^-?\d{1,3}(\.\d{3})+$/.test(t);
  const n = Number(t.includes(",") || miles ? t.replace(/\./g, "").replace(",", ".") : t);
  return Number.isFinite(n) ? n : NaN;
};
export const rango = (p: { min?: number | null; max?: number | null; unidad?: string | null }) => {
  const u = p.unidad ? " " + p.unidad : "";
  if (p.min != null && p.max != null) return `${nf.format(p.min)} a ${nf.format(p.max)}${u}`;
  if (p.min != null) return `mínimo ${nf.format(p.min)}${u}`;
  if (p.max != null) return `máximo ${nf.format(p.max)}${u}`;
  return p.unidad ? `en ${p.unidad}` : "";
};
export const fueraDeRango = (p: Paso, v: number | null) => v != null && ((p.min != null && v < p.min) || (p.max != null && v > p.max));

/** Editor de los pasos de un checklist. */
export function EditorPasos({ pasos, setPasos, titulo = "Checklist" }: { pasos: Paso[]; setPasos: (p: Paso[]) => void; titulo?: string }) {
  const cambiar = (i: number, x: Partial<Paso>) => setPasos(pasos.map((p, j) => (j === i ? { ...p, ...x } : p)));
  const sumar = (tipo: Paso["tipo"]) => setPasos([...pasos, { id: crypto.randomUUID().slice(0, 8), texto: "", tipo, ...(tipo === "medicion" ? { unidad: "", min: null, max: null } : {}) }]);
  const mover = (i: number, k: number) => { const n = [...pasos]; const [x] = n.splice(i, 1); n.splice(i + k, 0, x); setPasos(n); };
  return (
    <fieldset className="pasos-editor">
      <legend>{titulo} ({pasos.length} {pasos.length === 1 ? "paso" : "pasos"})</legend>
      {pasos.length === 0 && <p className="chico suave" style={{ margin: 0 }}>Sin pasos. Sumá puntos para tildar («Ajustar correas») o mediciones con su rango aceptable («Presión de aceite, 2 a 4 bar»): si una medición sale del rango, se genera sola una orden correctiva.</p>}
      {pasos.map((p, i) => (
        <div key={p.id} className="paso-fila">
          <span className="pastilla">{p.tipo === "check" ? "Tildar" : "Medir"}</span>
          <input type="text" aria-label={`Paso ${i + 1}`} value={p.texto} required maxLength={200} placeholder={p.tipo === "check" ? "Ej.: Ajustar correas" : "Ej.: Presión de aceite"} onChange={(e) => cambiar(i, { texto: e.target.value })} />
          {p.tipo === "medicion" && <>
            <input type="text" aria-label={`Unidad del paso ${i + 1}`} value={p.unidad || ""} placeholder="bar, °C, A…" style={{ maxWidth: 90 }} onChange={(e) => cambiar(i, { unidad: e.target.value })} />
            <input type="text" inputMode="decimal" aria-label={`Mínimo del paso ${i + 1}`} defaultValue={p.min ?? ""} placeholder="mín." style={{ maxWidth: 80 }}
              onChange={(e) => { const n = numeroDe(e.target.value); cambiar(i, { min: n == null || Number.isNaN(n) ? null : n }); }} />
            <input type="text" inputMode="decimal" aria-label={`Máximo del paso ${i + 1}`} defaultValue={p.max ?? ""} placeholder="máx." style={{ maxWidth: 80 }}
              onChange={(e) => { const n = numeroDe(e.target.value); cambiar(i, { max: n == null || Number.isNaN(n) ? null : n }); }} />
          </>}
          <button type="button" className="boton chico" disabled={i === 0} onClick={() => mover(i, -1)} aria-label="Subir">↑</button>
          <button type="button" className="boton chico" onClick={() => setPasos(pasos.filter((_, j) => j !== i))} aria-label={`Quitar el paso ${i + 1}`}>×</button>
        </div>
      ))}
      <div className="botones"><button type="button" className="boton chico" onClick={() => sumar("check")}>+ Punto para tildar</button><button type="button" className="boton chico" onClick={() => sumar("medicion")}>+ Medición</button></div>
    </fieldset>
  );
}

export interface Respuesta { ok?: boolean; valor?: string; nota?: string }
/** Completar un checklist. `respuestas` va por id de paso. */
export function Checklist({ pasos, respuestas, setRespuestas }: { pasos: Paso[]; respuestas: Record<string, Respuesta>; setRespuestas: (r: Record<string, Respuesta>) => void }) {
  const poner = (id: string, x: Respuesta) => setRespuestas({ ...respuestas, [id]: { ...respuestas[id], ...x } });
  return (
    <ol className="checklist">
      {pasos.map((p) => {
        const r = respuestas[p.id] || {}, v = numeroDe(r.valor), mal = p.tipo === "check" ? r.ok === false : v != null && !Number.isNaN(v) && fueraDeRango(p, v);
        return (
          <li key={p.id} className={mal ? "mal" : r.ok || (p.tipo === "medicion" && v != null && !Number.isNaN(v)) ? "bien" : ""}>
            <div className="paso-t"><b>{p.texto}</b>{p.tipo === "medicion" && rango(p) && <span className="chico suave"> · aceptable: {rango(p)}</span>}</div>
            {p.tipo === "check" ? (
              <div className="si-no chico-si-no" role="group" aria-label={p.texto}>
                <button type="button" className="no" aria-pressed={r.ok === true} onClick={() => poner(p.id, { ok: true })}>Bien</button>
                <button type="button" className="si" aria-pressed={r.ok === false} onClick={() => poner(p.id, { ok: false })}>Con problema</button>
              </div>
            ) : (
              <label className="campo" style={{ maxWidth: 220 }}><span className="chico">Valor medido{p.unidad ? ` (${p.unidad})` : ""}</span>
                <input type="text" inputMode="decimal" aria-label={`Valor de ${p.texto}`} value={r.valor || ""} onChange={(e) => poner(p.id, { valor: e.target.value })} /></label>
            )}
            {mal && <>
              <p className="chico critico-txt" style={{ margin: 0 }}>{p.tipo === "check" ? "Se va a generar un aviso a mantenimiento." : "Fuera de rango: se va a generar un aviso a mantenimiento."}</p>
              <input type="text" aria-label={`Comentario de ${p.texto}`} placeholder="Qué se vio (opcional)" value={r.nota || ""} onChange={(e) => poner(p.id, { nota: e.target.value })} />
            </>}
          </li>
        );
      })}
    </ol>
  );
}
/** Falta responder algún paso: devuelve el texto del primero. */
export function faltante(pasos: Paso[], r: Record<string, Respuesta>) {
  for (const p of pasos) {
    const x = r[p.id];
    if (p.tipo === "check" ? x?.ok === undefined : numeroDe(x?.valor) == null) return p.texto;
    if (p.tipo === "medicion" && Number.isNaN(numeroDe(x?.valor))) return p.texto + " (el valor no es un número)";
  }
  return null;
}
/** Filas para la tabla de mediciones (la base calcula si está fuera de rango). */
export function filasMediciones(pasos: Paso[], r: Record<string, Respuesta>, base: Record<string, unknown>) {
  const hecho_en = new Date().toISOString();
  return pasos.map((p) => ({
    id: crypto.randomUUID(), ...base, paso: p.texto, tipo: p.tipo, hecho_en,
    ...(p.tipo === "check" ? { ok: !!r[p.id]?.ok } : { valor: numeroDe(r[p.id]?.valor), unidad: p.unidad || null, minimo: p.min ?? null, maximo: p.max ?? null }),
    nota: r[p.id]?.nota?.trim() || null,
  }));
}

/** Kit de repuestos de una tarea: se reserva del stock cuando se genera la orden. */
export function EditorKit({ d, kit, setKit }: { d: D; kit: KitItem[]; setKit: (k: KitItem[]) => void }) {
  const [rep, setRep] = useState("");
  const disponibles = d.repuestos.filter((r) => r.activo && !kit.some((k) => k.repuesto_id === r.id));
  if (!d.repuestos.length && !kit.length) return <p className="chico suave" style={{ margin: 0 }}>Kit de repuestos: cuando cargues repuestos en Stock, los podés reservar para esta tarea.</p>;
  return (
    <fieldset className="pasos-editor">
      <legend>Kit de repuestos ({kit.length})</legend>
      {kit.map((k, i) => { const r = d.repuestos.find((x) => x.id === k.repuesto_id); return (
        <div key={k.repuesto_id} className="paso-fila">
          <span style={{ flex: 1 }}>{r ? `${r.codigo ? r.codigo + " · " : ""}${r.nombre}` : "Repuesto dado de baja"}</span>
          <input type="text" inputMode="decimal" aria-label={`Cantidad de ${r?.nombre}`} defaultValue={String(k.cantidad).replace(".", ",")} style={{ maxWidth: 80 }}
            onChange={(e) => { const n = numeroDe(e.target.value); setKit(kit.map((x, j) => (j === i ? { ...x, cantidad: n && n > 0 ? n : 1 } : x))); }} />
          <span className="chico suave">{r?.unidad}</span>
          <button type="button" className="boton chico" onClick={() => setKit(kit.filter((_, j) => j !== i))} aria-label={`Quitar ${r?.nombre}`}>×</button>
        </div>); })}
      {disponibles.length > 0 && <div className="paso-fila">
        <select value={rep} onChange={(e) => setRep(e.target.value)} aria-label="Repuesto para el kit"><option value="">Sumar un repuesto del stock…</option>
          {disponibles.map((r) => <option key={r.id} value={r.id}>{r.codigo ? r.codigo + " · " : ""}{r.nombre}</option>)}</select>
        <button type="button" className="boton chico" disabled={!rep} onClick={() => { setKit([...kit, { repuesto_id: rep, cantidad: 1 }]); setRep(""); }}>Sumar</button>
      </div>}
    </fieldset>
  );
}
