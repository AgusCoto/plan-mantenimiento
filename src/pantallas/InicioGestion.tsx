// Alertas de la gestión del mantenimiento para el inicio y el menú: stock bajo, vencimientos,
// fallas repetidas, sugerencias de preventivo y trabajo programado para hoy.
import { Link } from "react-router-dom";
import { useDatos } from "../datos/store";
import { useSesion } from "../datos/sesion";
import { hayGestion } from "../comun/pasos";
import { Ico } from "../sistema/iconos";
import { hoy } from "../comun/formato";
import { estadoStock, reservas } from "./stock/Stock";
import { estadoVenc } from "./vencimientos/Vencimientos";
import { fallasRepetidas, sugerencias } from "./analisis/Analisis";
import { ACTIVAS } from "./ordenes/comun";

type D = ReturnType<typeof useDatos>;
export function alertasGestion(d: D) {
  if (!hayGestion(d)) return { stock: 0, vencimientos: 0, repetidas: 0, sugerencias: 0, hoy: 0, fueraRango: 0 };
  const res = reservas(d), t = hoy();
  return {
    stock: d.repuestos.filter((r) => r.activo && estadoStock(r, res.get(r.id)?.cantidad || 0)[2] <= 2).length,
    vencimientos: d.vencimientos.filter((v) => v.activo && estadoVenc(v)[2] <= 1).length,
    repetidas: fallasRepetidas(d).l.length,
    sugerencias: sugerencias(d).length,
    hoy: d.ordenes.filter((o) => ACTIVAS.includes(o.estado) && o.programada === t).length,
    fueraRango: d.mediciones.filter((m) => m.fuera_rango && Date.now() - new Date(m.hecho_en).getTime() < 7 * 864e5).length,
  };
}

export function AlertasGestion() {
  const d = useDatos(), s = useSesion();
  if (!hayGestion(d)) return <p className="vacio">{s.usuario?.perfil === "jefe" ? "Para ver estas alertas, corré la migración 20261130000100_gestion.sql en Supabase." : "Todavía no está activado."}</p>;
  const a = alertasGestion(d), p = s.usuario!.perfil;
  const todas: [number, string, string, string, string, boolean?][] = [
    [a.hoy, "Programadas para hoy", "/programacion", "info", "programacion", p !== "direccion"],
    [a.fueraRango, "Fuera de rango (7 días)", "/ordenes", "critico", "pulso"],
    [a.repetidas, "Fallas repetidas", "/analisis#repetidas", "critico", "movimientos", p !== "tecnico"],
    [a.sugerencias, "Sugerencias de preventivo", "/analisis#sugerencias", "alerta", "calendario", p !== "tecnico"],
    [a.stock, "Repuestos para pedir", "/stock?ver=pedir", "alerta", "producto"],
    [a.vencimientos, "Vencimientos", "/vencimientos", "critico", "vencimiento", p !== "tecnico"],
  ];
  const l = todas.filter((x) => x[5] !== false), con = l.filter((x) => x[0] > 0), sin = l.filter((x) => !x[0]);
  return (
    <>
      {con.length > 0 && <div className="kpis alertas">{con.map(([v, t, to, c, ico]) => <Link key={t} className={"kpi con-ico " + c} to={to}><span className={"punta " + c} aria-hidden><Ico n={ico} /></span><span className="v">{v}</span><span className="k">{t}</span></Link>)}</div>}
      {sin.length > 0 && <div className="sin-novedad"><span className="chico suave">{con.length ? "Sin novedades en:" : "Todo en orden, sin novedades en:"}</span>{sin.map(([, t, to]) => <Link key={t} to={to}><Ico n="tilde" />{t}</Link>)}</div>}
    </>
  );
}
