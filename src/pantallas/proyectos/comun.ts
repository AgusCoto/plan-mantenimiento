// Lo que comparten las pantallas de Proyectos: nombres, monedas y cuentas del presupuesto.
import { sb } from "../../datos/supabase";
import type { useDatos } from "../../datos/store";
import type { ColorEstado } from "../../comun/ui";
import type { Averiguacion, CostoProyecto, EstadoProyecto, Moneda, ProveedorProyecto, Proyecto, TipoAveriguacion } from "../../datos/tipos";

export type D = ReturnType<typeof useDatos>;
export const ESTADOS: Record<EstadoProyecto, [string, ColorEstado]> = {
  idea: ["Idea", ""], averiguando: ["Averiguando", "info"], presupuestado: ["Presupuestado", "info"], presentado: ["Presentado a Dirección", "alerta"],
  aprobado: ["Aprobado", "ok"], en_obra: ["En obra", "ok"], terminado: ["Terminado", "ok"], pausado: ["En pausa", ""],
};
export const TIPOS: Record<TipoAveriguacion, [string, string]> = {
  mail: ["Mail", "mail"], cotizacion: ["Cotización", "compras"], hoja_datos: ["Hoja de datos", "libro"], llamada: ["Llamada", "telefono"], visita: ["Visita o reunión", "persona"],
  plano: ["Plano", "tablero"], foto: ["Foto", "galeria"], enlace: ["Enlace", "enlace"], nota: ["Nota", "registro"],
};
export const CONTACTO: Record<ProveedorProyecto["estado"], [string, ColorEstado]> = {
  por_contactar: ["Por contactar", ""], contactado: ["Contactado", "info"], esperando: ["Esperando respuesta", "alerta"], cotizo: ["Cotizó", "info"], elegido: ["Elegido", "ok"], descartado: ["Descartado", ""],
};
export const llano = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
export const plata = (v: number, m: Moneda) => (m === "USD" ? "US$ " : "$ ") + new Intl.NumberFormat("es-AR", { maximumFractionDigits: v < 100 ? 2 : 0 }).format(v);
export const lineas = (s: string | null | undefined) => (s || "").split("\n").map((x) => x.replace(/^\s*[-•*]\s*/, "").trim()).filter(Boolean);

/** Pasa un importe a la moneda del proyecto. Devuelve null si falta cargar el dólar. */
export const convertir = (v: number, de: Moneda, p: Proyecto): number | null => de === p.moneda ? v : !p.dolar ? null : de === "USD" ? v * Number(p.dolar) : v / Number(p.dolar);
export interface Cuenta { opcion: string | null; renglones: CostoProyecto[]; neto: number; iva: number; imprevistos: number; total: number }
/** Una cuenta por alternativa (cada una suma también lo común). Sin alternativas, una sola. */
export function cuentas(p: Proyecto, costos: CostoProyecto[]): { opciones: Cuenta[]; elegida: Cuenta | null; faltaDolar: boolean } {
  const nombres = [...new Set(costos.map((c) => c.opcion).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, "es", { numeric: true }));
  let faltaDolar = false;
  const cuenta = (opcion: string | null): Cuenta => {
    const renglones = costos.filter((c) => !c.opcion || c.opcion === opcion);
    let neto = 0, iva = 0;
    for (const c of renglones) { const v = convertir(Number(c.cantidad) * Number(c.precio), c.moneda, p); if (v == null) { faltaDolar = true; continue; } neto += v; iva += v * Number(c.iva) / 100; }
    const imprevistos = (neto + iva) * Number(p.imprevistos) / 100;
    return { opcion, renglones, neto, iva, imprevistos, total: neto + iva + imprevistos };
  };
  const opciones = nombres.length ? nombres.map(cuenta) : costos.length ? [cuenta(null)] : [];
  // Sin una elegida, se toma la única que hay
  const elegida = opciones.find((o) => o.opcion === p.opcion_elegida) || (opciones.length === 1 ? opciones[0] : null);
  return { opciones, elegida, faltaDolar };
}
export async function borrar(tabla: "proyectos" | "proyecto_averiguaciones" | "proyecto_proveedores" | "proyecto_costos", id: string) {
  const { data, error } = await sb().from(tabla).delete().eq("id", id).select("id");
  if (error || !data?.length) throw { msg: "No se pudo borrar. Fijate que tengas señal e intentá de nuevo." };
}
export const borrarArchivos = async (l: Averiguacion[]) => { const r = l.flatMap((a) => a.archivos.map((f) => f.ruta)); if (r.length) await sb().storage.from("proyectos").remove(r).catch(() => {}); };
