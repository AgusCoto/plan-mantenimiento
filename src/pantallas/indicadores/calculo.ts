// Indicadores de mantenimiento, calculados con lo que la app ya registra:
//   · Falla: orden correctiva (no anulada) con máquina parada (la orden lo dice o hay horas de parada cargadas).
//     Empieza cuando se reportó (o cuando se abrió la orden) y termina cuando la orden se terminó.
//   · Horas de parada: las cargadas en las fichas; si no hay, se estiman con las fechas de la orden,
//     contando solo la parte del tiempo en que el equipo trabaja (horas de operación por semana / 168).
//   · Horas de operación: horas por semana del equipo (o el valor general) × semanas del período.
//   · Costos: mano de obra (horas × valor hora), repuestos y servicios de las órdenes terminadas,
//     y reparaciones externas que volvieron (igual que en el Informe mensual).
// Lo único que se carga a mano: horas de operación por semana, valor de reposición, horas estimadas
// de las órdenes (si no, se estiman con el historial) y la facturación mensual.
import type { useDatos } from "../../datos/store";
import type { Equipo, Orden } from "../../datos/tipos";
import { ACTIVAS, costoOrden } from "../ordenes/comun";

type D = ReturnType<typeof useDatos>;
const H = 36e5, SEMANA = 7 * 24 * H;
const t = (s: string | null | undefined) => (s ? new Date(s).getTime() : NaN);

export interface Periodo { desde: number; hasta: number; meses: string[] }
/** Período de `n` meses que empieza en `mes` (AAAA-MM); termina hoy si todavía no pasó. */
export function periodo(mes: string, n: number): Periodo {
  const [a, m] = mes.split("-").map(Number);
  const desde = new Date(a, m - 1, 1).getTime();
  const hasta = Math.min(new Date(a, m - 1 + n, 1).getTime(), Date.now());
  const meses: string[] = [];
  for (let i = 0; i < n; i++) { const x = new Date(a, m - 1 + i, 1); if (x.getTime() >= hasta) break; meses.push(x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0")); }
  return { desde, hasta: Math.max(hasta, desde), meses };
}

export const horasSemana = (d: D, e: Equipo) => (e.horas_semana != null ? Number(e.horas_semana) : Number(d.conf("kpi_horas_semana", 40)) || 0);

/** Desde cuándo y hasta cuándo el equipo cuenta en el período (alta y baja). */
function vida(d: D, e: Equipo, p: Periodo): [number, number] {
  const primeraOrden = Math.min(...d.ordenes.filter((o) => o.equipo_id === e.id).map((o) => t(o.creado_en)).filter((x) => !isNaN(x)), Infinity);
  const alta = Math.min(t(e.creado_en) || Infinity, primeraOrden);
  let fin = p.hasta;
  if (e.estado === "baja") {
    const b = d.movimientos_equipo.filter((m) => m.equipo_id === e.id && m.tipo === "baja").map((m) => t(m.fecha_salida || m.creado_en)).filter((x) => !isNaN(x));
    if (b.length) fin = Math.min(fin, Math.max(...b));
  }
  return [Math.max(p.desde, isFinite(alta) ? alta : p.desde), fin];
}

export interface Falla { o: Orden; inicio: number; horas: number; estimada: boolean; abierta: boolean }
/** Fallas con parada del equipo que empezaron en el período, con sus horas de parada. */
export function fallas(d: D, e: Equipo, p: Periodo): Falla[] {
  const factor = horasSemana(d, e) / 168;
  const l: Falla[] = [];
  for (const o of d.ordenes) {
    if (o.equipo_id !== e.id || o.tipo !== "correctiva" || o.estado === "anulada") continue;
    const r = o.reporte_id ? d.reportes_falla.find((x) => x.id === o.reporte_id) : undefined;
    const inicio = Math.min(t(o.creado_en), t(r?.hecho_en) || Infinity);
    if (!(inicio >= p.desde && inicio < p.hasta)) continue;
    const cargadas = d.fichas.filter((f) => f.orden_id === o.id).reduce((a, f) => a + Number(f.horas_parada || 0), 0);
    if (!o.parada && !(r?.parada) && cargadas <= 0) continue;
    if (cargadas > 0) { l.push({ o, inicio, horas: cargadas, estimada: false, abierta: !o.terminada_en }); continue; }
    const fin = Math.min(o.terminada_en ? t(o.terminada_en) : Date.now(), p.hasta);
    l.push({ o, inicio, horas: Math.max(0, (fin - inicio) / H) * factor, estimada: true, abierta: !o.terminada_en });
  }
  return l;
}

export interface IndEquipo {
  e: Equipo; operacion: number; parada: number; fallas: Falla[]; mtbf: number | null; mttr: number | null;
  disponibilidad: number | null; confiabilidad: number | null; costo: number; costo12: number; cpmv: number | null;
}
/** Costo de mantenimiento de un equipo (o de todos) entre dos fechas, por mes (AAAA-MM). */
export function costos(d: D, desde: number, hasta: number, filtro: (o: { equipo_id: string; empresa?: string }) => boolean) {
  const porMes = new Map<string, number>(), porEquipo = new Map<string, number>();
  const sumar = (eq: string, cuando: string, v: number) => {
    porMes.set(cuando.slice(0, 7), (porMes.get(cuando.slice(0, 7)) || 0) + v);
    porEquipo.set(eq, (porEquipo.get(eq) || 0) + v);
  };
  for (const o of d.ordenes) {
    const x = t(o.terminada_en);
    if (o.estado === "anulada" || !(x >= desde && x < hasta) || !filtro({ equipo_id: o.equipo_id, empresa: o.empresa_cargo_id })) continue;
    sumar(o.equipo_id, local(x), costoOrden(d, o.id).total);
  }
  for (const m of d.movimientos_equipo) {
    const x = t(m.fecha_vuelta);
    if (m.tipo !== "reparacion_externa" || !(x >= desde && x < hasta)) continue;
    if (!filtro({ equipo_id: m.equipo_id, empresa: d.equipo(m.equipo_id)?.empresa_duena_id })) continue;
    sumar(m.equipo_id, local(x), Number(m.presupuesto || 0));
  }
  return { porMes, porEquipo, total: [...porMes.values()].reduce((a, b) => a + b, 0) };
}
const local = (ms: number) => { const x = new Date(ms); return x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0"); };

export function indicadoresEquipo(d: D, e: Equipo, p: Periodo): IndEquipo {
  const [ini, fin] = vida(d, e, p);
  const operacion = Math.max(0, (fin - ini) / SEMANA) * horasSemana(d, e);
  const fs = fallas(d, e, p);
  const parada = Math.min(operacion, fs.reduce((a, f) => a + f.horas, 0));
  const n = fs.length;
  const mtbf = n ? (operacion - parada) / n : null, mttr = n ? parada / n : null;
  const horizonte = Number(d.conf("kpi_horas_confiabilidad", 168)) || 168;
  const unAnio = new Date(p.hasta); unAnio.setFullYear(unAnio.getFullYear() - 1);
  const c = costos(d, p.desde, p.hasta, (x) => x.equipo_id === e.id).total;
  const c12 = costos(d, unAnio.getTime(), p.hasta, (x) => x.equipo_id === e.id).total;
  const vr = Number(e.valor_reposicion || 0);
  return {
    e, operacion, parada, fallas: fs, mtbf, mttr,
    disponibilidad: operacion > 0 ? (operacion - parada) / operacion : null,
    confiabilidad: mtbf ? Math.exp(-horizonte / mtbf) : null,
    costo: c, costo12: c12, cpmv: vr > 0 ? c12 / vr : null,
  };
}

/** Horas de trabajo previstas de una orden: las cargadas; si no, el promedio real de las órdenes del mismo tipo; si no, el valor general. */
export function estimador(d: D) {
  const reales = new Map<string, number[]>();
  for (const o of d.ordenes) {
    if (!o.terminada_en || o.estado === "anulada") continue;
    const h = d.fichas.filter((f) => f.orden_id === o.id && f.tecnico_id).reduce((a, f) => a + Number(f.horas), 0);
    if (h > 0) reales.set(o.tipo, [...(reales.get(o.tipo) || []), h]);
  }
  const prom = new Map([...reales].map(([k, v]) => [k, v.slice(-50).reduce((a, b) => a + b, 0) / Math.min(v.length, 50)]));
  const def = Number(d.conf("kpi_horas_por_orden", 2)) || 2;
  return (o: Orden): [number, "cargada" | "historial" | "general"] =>
    o.horas_estimadas != null ? [Number(o.horas_estimadas), "cargada"] : prom.has(o.tipo) ? [prom.get(o.tipo)!, "historial"] : [def, "general"];
}

/** Backlog: horas de trabajo pendientes / horas por día del equipo de mantenimiento = días de trabajo acumulado. */
export function backlog(d: D, ordenes: Orden[], empresa: string, al = Date.now()) {
  const est = estimador(d);
  let horas = 0, sinEstimar = 0;
  const pendientes = ordenes.filter((o) => o.estado !== "anulada" && t(o.creado_en) <= al
    && (al >= Date.now() ? ACTIVAS.includes(o.estado) : !(t(o.terminada_en) <= al)));
  for (const o of pendientes) {
    const [h, fuente] = est(o);
    const hechas = d.fichas.filter((f) => f.orden_id === o.id && f.tecnico_id && t(f.hecho_en) <= al).reduce((a, f) => a + Number(f.horas), 0);
    horas += Math.max(0, h - hechas);
    if (fuente !== "cargada") sinEstimar++;
  }
  const tecnicos = d.usuarios.filter((u) => u.activo && ["tecnico", "encargado"].includes(u.perfil)
    && (!empresa || d.usuario_empresas.some((x) => x.usuario_id === u.id && x.empresa_id === empresa))).length;
  const capacidad = tecnicos * (Number(d.conf("kpi_horas_tecnico_dia", 8)) || 8);
  return { horas, pendientes: pendientes.length, sinEstimar, tecnicos, capacidad, dias: capacidad > 0 ? horas / capacidad : null };
}

/** Distribución por tipo de mantenimiento de las órdenes terminadas en el período (cantidad y horas). */
export function distribucion(d: D, ordenes: Orden[], p: Periodo) {
  const r = { correctiva: { n: 0, h: 0 }, preventiva: { n: 0, h: 0 }, predictiva: { n: 0, h: 0 }, calibracion: { n: 0, h: 0 }, mejora: { n: 0, h: 0 } };
  for (const o of ordenes) {
    const x = t(o.terminada_en);
    if (o.estado === "anulada" || !(x >= p.desde && x < p.hasta)) continue;
    if (!r[o.tipo]) continue;
    r[o.tipo].n++;
    r[o.tipo].h += d.fichas.filter((f) => f.orden_id === o.id).reduce((a, f) => a + Number(f.horas), 0);
  }
  return r;
}

/** Cumplimiento del preventivo: de las órdenes preventivas que vencían en el período, cuántas se terminaron a tiempo. */
export function cumplimiento(ordenes: Orden[], p: Periodo) {
  let total = 0, aTiempo = 0, tarde = 0, pendientes = 0;
  for (const o of ordenes) {
    if (o.tipo !== "preventiva" || o.estado === "anulada" || !o.vence) continue;
    const v = new Date(o.vence + "T23:59:59").getTime();
    if (!(v >= p.desde && v < p.hasta) || v > Date.now()) continue;
    total++;
    const fin = t(o.terminada_en);
    if (fin <= v) aTiempo++; else if (fin > v) tarde++; else pendientes++;
  }
  return { total, aTiempo, tarde, pendientes, pct: total ? aTiempo / total : null };
}

export interface MesEvolucion { mes: string; disponibilidad: number | null; fallas: number | null; parada: number | null; mttr: number | null; cumplimiento: number | null; costo: number | null }
/** Los 12 meses que terminan en `hasta` (AAAA-MM; si falta, el actual). Un mes anterior a los primeros datos queda en null (no en cero). */
export function evolucion(d: D, empresa: string, hasta = local(Date.now())): MesEvolucion[] {
  const [a, m] = hasta.split("-").map(Number);
  const todo = { desde: new Date(a, m - 12, 1).getTime(), hasta: Math.min(new Date(a, m, 1).getTime(), Date.now()), meses: [] };
  const de = (e: Equipo | undefined) => !empresa || e?.empresa_duena_id === empresa || e?.empresa_ubicacion_id === empresa;
  const equipos = d.equipos.filter(de).map((e) => ({ e, vida: vida(d, e, todo), conFallas: d.ordenes.some((o) => o.equipo_id === e.id && o.tipo === "correctiva") }));
  const ordenes = d.ordenes.filter((o) => de(d.equipo(o.equipo_id)));
  const gasto = costos(d, todo.desde, todo.hasta, (x) => !empresa || x.empresa === empresa).porMes;
  return Array.from({ length: 12 }, (_, i) => {
    const mes = local(new Date(a, m - 12 + i, 1).getTime()), p = periodo(mes, 1);
    let operacion = 0, parada = 0, n = 0;
    for (const x of equipos) {
      const op = (Math.max(0, Math.min(p.hasta, x.vida[1]) - Math.max(p.desde, x.vida[0])) / SEMANA) * horasSemana(d, x.e);
      if (op <= 0) continue;
      operacion += op;
      if (x.conFallas) { const f = fallas(d, x.e, p); n += f.length; parada += Math.min(op, f.reduce((s, y) => s + y.horas, 0)); }
    }
    const hay = operacion > 0;
    return { mes, disponibilidad: hay ? (operacion - parada) / operacion : null, fallas: hay ? n : null, parada: hay ? parada : null, mttr: n ? parada / n : null,
      cumplimiento: cumplimiento(ordenes, p).pct, costo: hay || gasto.has(mes) ? gasto.get(mes) || 0 : null };
  });
}
