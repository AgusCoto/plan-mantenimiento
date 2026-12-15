// Programación semanal: qué hace cada técnico cada día, con las horas asignadas contra las disponibles.
// A la izquierda, lo que falta programar (lo más urgente primero). «Programar automáticamente» reparte
// por prioridad y vencimiento, respetando las horas de cada uno y juntando en el mismo día las órdenes
// del mismo equipo (una sola visita).
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useDatos } from "../../datos/store";
import { useSesion } from "../../datos/sesion";
import { useTema } from "../../sistema/tema";
import { actualizar } from "../../datos/cola";
import { Codigo, avisar, confirmar } from "../../comun/ui";
import { fd, nf, parseD, ymd } from "../../comun/formato";
import { hayGestion } from "../../comun/pasos";
import { estimador } from "../indicadores/calculo";
import { ACTIVAS, PrioridadOT, asignablesPara, num4, rangoPrioridad, tecnicosPara } from "./comun";
import type { Orden, Usuario } from "../../datos/tipos";

const DIAS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"];
const lunes = (s?: string | null) => { const x = (s && parseD(s)) || new Date(); const d = new Date(x.getFullYear(), x.getMonth(), x.getDate()); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; };
const sumar = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

export function Programacion() {
  const d = useDatos(), s = useSesion(), tema = useTema();
  const [qs, setQs] = useSearchParams();
  const yo = s.usuario!, gestiona = yo.perfil === "jefe" || yo.perfil === "encargado";
  const ini = lunes(qs.get("semana"));
  const dias = DIAS.map((_, i) => ymd(sumar(ini, i)));
  const hoy = ymd(new Date());
  const cap = Number(d.conf("kpi_horas_tecnico_dia", 8)) || 8;
  const est = useMemo(() => estimador(d), [d]);
  const horas = (o: Orden) => { const [h] = est(o); const hechas = d.fichas.filter((f) => f.orden_id === o.id && f.tecnico_id).reduce((a, f) => a + Number(f.horas), 0); return Math.max(0.5, h - hechas); };
  const [elegido, setElegido] = useState<Record<string, { u: string; dia: string }>>({});
  if (!hayGestion(d)) return <><h1>Programación semanal</h1><p className="nota">Falta correr la migración <code>20261130000100_gestion.sql</code> en Supabase.</p></>;

  const activas = d.ordenes.filter((o) => ACTIVAS.includes(o.estado));
  const gente: Usuario[] = (yo.perfil === "tecnico" ? d.usuarios.filter((u) => u.id === yo.id)
    // El jefe aparece en la grilla si se programa a sí mismo o tiene órdenes asignadas (el reparto automático no lo usa)
    : d.usuarios.filter((u) => u.activo && (["tecnico", "encargado"].includes(u.perfil)
      || (u.perfil === "jefe" && (u.id === yo.id || activas.some((o) => o.asignado_a === u.id)))))).sort((a, b) => a.nombre.localeCompare(b.nombre));
  const enCelda = (u: string, dia: string) => activas.filter((o) => o.asignado_a === u && o.programada === dia);
  const carga = (u: string, dia: string) => enCelda(u, dia).reduce((a, o) => a + horas(o), 0);
  // Sin programar: sin día, o con un día que ya pasó (atrasadas)
  const sinProgramar = activas.filter((o) => !o.contratista_id && (!o.programada || o.programada < hoy))
    .sort((a, b) => rangoPrioridad(a.prioridad) - rangoPrioridad(b.prioridad) || (a.vence || "9999").localeCompare(b.vence || "9999") || a.numero - b.numero);

  async function programar(o: Orden, u: string, dia: string) {
    await actualizar("ordenes", o.id, { programada: dia, asignado_a: u });
  }
  async function automatico() {
    const libres = dias.slice(0, 5).filter((x) => x >= hoy);
    if (!libres.length) throw { msg: "Esta semana ya pasó: pasá a la semana siguiente." };
    const uso = new Map<string, number>(); // técnico|día → horas
    for (const u of gente) for (const x of libres) uso.set(u.id + "|" + x, carga(u.id, x));
    const visita = new Map<string, string>(); // equipo → técnico|día ya elegido (para juntar)
    for (const o of activas) if (o.programada && libres.includes(o.programada) && o.asignado_a) visita.set(o.equipo_id, o.asignado_a + "|" + o.programada);
    let n = 0, sinLugar = 0;
    for (const o of sinProgramar) {
      const h = horas(o), e = d.equipo(o.equipo_id);
      // Si el jefe se la asignó a sí mismo, se le programa a él; si no, se reparte entre técnicos y encargados
      const delJefe = !!o.asignado_a && d.usuarioDe(o.asignado_a)?.perfil === "jefe" && gente.some((g) => g.id === o.asignado_a);
      const pueden = delJefe ? [o.asignado_a!] : tecnicosPara(d, e).filter((u) => gente.some((g) => g.id === u.id)).map((u) => u.id);
      if (!pueden.length) { sinLugar++; continue; }
      let k = visita.get(o.equipo_id);
      if (k && (!pueden.includes(k.split("|")[0]) || (uso.get(k) || 0) + h > cap * 1.25)) k = undefined;
      if (!k) {
        const candidatos = (o.asignado_a && pueden.includes(o.asignado_a) ? [o.asignado_a] : pueden);
        let mejor: [string, number] | null = null;
        for (const x of libres) {
          if (o.vence && x > o.vence && mejor) break; // lo antes posible si vence esta semana
          for (const u of candidatos) { const c = uso.get(u + "|" + x) || 0; if ((c + h <= cap || c === 0) && (!mejor || c < mejor[1])) mejor = [u + "|" + x, c]; }
          if (mejor) break;
        }
        if (!mejor) { sinLugar++; continue; }
        k = mejor[0];
      }
      const [u, dia] = k.split("|");
      uso.set(k, (uso.get(k) || 0) + h); visita.set(o.equipo_id, k);
      await programar(o, u, dia); n++;
    }
    await d.recargar("ordenes");
    avisar(`${n} ${n === 1 ? "orden programada" : "órdenes programadas"}${sinLugar ? ` · ${sinLugar} no entran esta semana (sin horas libres o sin técnico con acceso)` : ""}`);
  }

  const ir = (n: number) => setQs({ semana: ymd(sumar(ini, 7 * n)) });
  return (
    <>
      <div className="encabezado"><div><h1>{yo.perfil === "tecnico" ? "Mi semana" : "Programación semanal"}</h1>
        <p>Semana del {fd(dias[0])} al {fd(dias[5])}. Cada persona tiene {nf.format(cap)} h por día (se cambia en Indicadores → Parámetros). Las horas salen de las horas estimadas de cada orden (o del promedio real de órdenes parecidas).</p></div><span className="sp" />
        <div className="botones">
          <button className="boton chico" onClick={() => ir(-1)} aria-label="Semana anterior">←</button>
          <button className="boton chico" onClick={() => setQs({})}>Esta semana</button>
          <button className="boton chico" onClick={() => ir(1)} aria-label="Semana siguiente">→</button>
          {gestiona && sinProgramar.length > 0 && <button className="boton pri" onClick={() => confirmar("Programar automáticamente",
            <>Se reparten las {sinProgramar.length} órdenes sin programar entre lunes y viernes de esta semana, lo más urgente primero, sin pasar las horas de cada persona y juntando las del mismo equipo en el mismo día. Después podés moverlas.</>,
            "Programar", automatico)}>Programar automáticamente</button>}
        </div></div>
      <div className={gestiona ? "programacion" : ""}>
        {gestiona && <section className="panel sin-programar">
          <h2 style={{ marginTop: 0 }}>Sin programar ({sinProgramar.length})</h2>
          {sinProgramar.length ? <div className="lista">{sinProgramar.map((o) => {
            const e = d.equipo(o.equipo_id), pueden = asignablesPara(d, e).filter((u) => gente.some((g) => g.id === u.id)), sel = elegido[o.id] || { u: o.asignado_a || pueden[0]?.id || "", dia: dias.find((x) => x >= hoy) || dias[0] };
            return <div key={o.id} className="item" style={{ flexDirection: "column", alignItems: "stretch" }}>
              <div><Link to={"/ordenes/" + o.id}><b>{tema.t("orden_abrev")}-{num4(o.numero)}</b> {o.titulo}</Link></div>
              <div className="meta"><Codigo>{e?.codigo}</Codigo><PrioridadOT p={o.prioridad} /><span>{nf.format(horas(o))} h</span>{o.vence && <span>vence {fd(o.vence)}</span>}{o.programada && <span className="critico-txt">atrasada ({fd(o.programada)})</span>}</div>
              <div className="botones" style={{ alignItems: "center" }}>
                <select aria-label={`Técnico para ${num4(o.numero)}`} value={sel.u} onChange={(x) => setElegido({ ...elegido, [o.id]: { ...sel, u: x.target.value } })}>
                  {!pueden.length && <option value="">Nadie con acceso</option>}{pueden.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}</select>
                <select aria-label={`Día para ${num4(o.numero)}`} value={sel.dia} onChange={(x) => setElegido({ ...elegido, [o.id]: { ...sel, dia: x.target.value } })}>
                  {dias.map((x, i) => <option key={x} value={x}>{DIAS[i]} {fd(x).slice(0, 5)}</option>)}</select>
                <button className="boton chico pri" disabled={!sel.u} onClick={async () => { try { await programar(o, sel.u, sel.dia); await d.recargar("ordenes"); } catch (x) { avisar((x as { msg?: string }).msg || "No se pudo programar"); } }}>Programar</button>
              </div></div>;
          })}</div> : <p className="vacio">Todo programado.</p>}
          {activas.some((o) => o.contratista_id && !o.programada) && <p className="chico suave">Las órdenes de contratistas no se programan acá.</p>}
        </section>}
        <section className="panel semana" style={{ overflowX: "auto" }}>
          <table className="tabla-semana"><thead><tr><th />{dias.map((x, i) => <th key={x} className={x === hoy ? "hoy" : ""}>{DIAS[i]}<div className="chico suave">{fd(x).slice(0, 5)}</div></th>)}</tr></thead><tbody>
            {gente.map((u) => <tr key={u.id}><th scope="row">{u.nombre}<div className="chico suave">{tema.t(u.perfil)}</div></th>
              {dias.map((x) => { const l = enCelda(u.id, x), c = carga(u.id, x); return (
                <td key={x} className={(c > cap ? "sobre " : c > 0 ? "con " : "") + (x === hoy ? "hoy" : "")} data-celda={u.nombre + " " + x}>
                  {c > 0 && <div className="carga chico">{nf.format(c)} / {nf.format(cap)} h</div>}
                  {l.map((o) => <div key={o.id} className={"tarea-dia p-" + o.prioridad}>
                    <Link to={"/ordenes/" + o.id}>{num4(o.numero)} · {d.equipo(o.equipo_id)?.codigo}</Link>
                    <div className="chico">{o.titulo}</div>
                    {gestiona && <button type="button" className="enlace chico" onClick={async () => { await actualizar("ordenes", o.id, { programada: null }); await d.recargar("ordenes"); }} aria-label={`Desprogramar ${num4(o.numero)}`}>Quitar</button>}
                  </div>)}
                </td>); })}</tr>)}
          </tbody></table>
          {!gente.length && <p className="vacio">No hay técnicos activos.</p>}
          <p className="chico suave">En rojo: más horas que las disponibles ese día. Las órdenes programadas en días que ya pasaron y siguen abiertas vuelven a «Sin programar» como atrasadas.</p>
        </section>
      </div>
    </>
  );
}
