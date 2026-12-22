// Movimientos desde la ficha del equipo: reubicar, préstamo a otra empresa,
// reparación externa, baja (motivo y destino) y marcar detenido u operativo.
// La empresa dueña nunca cambia; cambia «dónde está» y queda el movimiento en el historial.
import { useState } from "react";
import { useDatos } from "../../datos/store";
import { useSesion } from "../../datos/sesion";
import { useTema } from "../../sistema/tema";
import { llamar } from "../../datos/cola";
import { sb } from "../../datos/supabase";
import { Campo, Ventana, abrir, avisar, descargar } from "../../comun/ui";
import { pdfBaja } from "../../comun/informes";
import { ProveedorCampo, proveedorDe } from "../../comun/proveedor";
import { Captura, subirAdjuntos, type Medio } from "../../comun/archivos";
import { hoy } from "../../comun/formato";
import type { Opcion } from "../../comun/Desplegable";
import type { Adjunto, Equipo, Movimiento } from "../../datos/tipos";

export const numero = (s: string | undefined) => (s ? Number(s.replace(/\./g, "").replace(",", ".")) : null);
const ocupado = (d: ReturnType<typeof useDatos>, e: Equipo) =>
  d.movimientos_equipo.find((m) => m.equipo_id === e.id && ["prestamo", "reparacion_externa"].includes(m.tipo) && ["solicitado", "aprobado", "en_curso"].includes(m.estado));

/** Fotos opcionales (remito, estado del equipo) que se adjuntan al movimiento recién creado. */
function useFotos() {
  const s = useSesion();
  const [medios, setMedios] = useState<Medio[]>([]);
  const ui = <Captura medios={medios} setMedios={setMedios} video={false} compacto titulo="Fotos (remito, estado del equipo) — opcional" />;
  const subirA = async (movId: string | null | undefined) => {
    if (!movId || !medios.length) return;
    try { await subirAdjuntos(s.usuario!.id, "movimientos_equipo", movId, medios); } catch { avisar("El movimiento se guardó, pero no se pudieron subir las fotos."); }
  };
  return { ui, subirA };
}
/** Id del último movimiento del equipo (las funciones de reubicar y baja no lo devuelven). */
async function ultimo(d: ReturnType<typeof useDatos>, e: Equipo, tipo: string) {
  await d.recargar("movimientos_equipo");
  const { data } = await sb().from("movimientos_equipo").select("id").eq("equipo_id", e.id).eq("tipo", tipo).order("creado_en", { ascending: false }).limit(1);
  return data?.[0]?.id as string | undefined;
}

function Reubicar({ e }: { e: Equipo }) {
  const d = useDatos();
  return (
    <Ventana titulo={"Reubicar " + e.codigo} ok="Reubicar" onSubmit={async (v) => {
      await llamar("reubicar_equipo", { p_equipo: e.id, p_area: v.area || null, p_ubicacion: v.ubicacion, p_motivo: v.motivo || null });
      await d.recargar("equipos", "movimientos_equipo"); avisar("Equipo reubicado");
    }}>
      <p className="chico suave">Dentro de {d.empresa(e.empresa_ubicacion_id)?.nombre}. Para llevarlo a otra empresa, usá «Préstamo».</p>
      <Campo label="Área"><select name="area" defaultValue={e.area_id || ""}><option value="">Sin indicar</option>{d.areas.filter((a) => a.activa).map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}</select></Campo>
      <Campo label="Lugar"><input type="text" name="ubicacion" defaultValue={e.ubicacion || ""} /></Campo>
      <Campo label="Motivo"><input type="text" name="motivo" /></Campo>
    </Ventana>
  );
}
function Prestamo({ e }: { e: Equipo }) {
  const d = useDatos(), tema = useTema();
  return (
    <Ventana titulo={tema.t("prestamo") + " de " + e.codigo} ok="Aprobar el préstamo" onSubmit={async (v) => {
      await llamar("pedir_prestamo", { p_equipo: e.id, p_empresa_destino: v.destino, p_area: v.area || null, p_ubicacion: v.ubicacion || null, p_vuelta: v.vuelta || null, p_motivo: v.motivo });
      await d.recargar("movimientos_equipo"); avisar("Préstamo aprobado: registrá la salida en Movimientos cuando el equipo salga");
    }}>
      <p className="chico suave">Queda aprobado por vos. Cuando el equipo salga, registrás la salida en Movimientos. Sigue siendo de {d.empresa(e.empresa_duena_id)?.nombre} y conserva su código.</p>
      <Campo label="Empresa a la que va *"><select name="destino" required defaultValue="">{<option value="">Elegí…</option>}{d.empresas.filter((x) => x.activa && x.id !== e.empresa_ubicacion_id).map((x) => <option key={x.id} value={x.id}>{x.sigla} · {x.nombre}</option>)}</select></Campo>
      <div className="fila">
        <Campo label="Área"><select name="area" defaultValue=""><option value="">Sin indicar</option>{d.areas.filter((a) => a.activa).map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}</select></Campo>
        <Campo label="Lugar"><input type="text" name="ubicacion" /></Campo>
      </div>
      <Campo label="Vuelta prevista"><input type="date" name="vuelta" min={hoy()} /></Campo>
      <Campo label="Motivo *"><input type="text" name="motivo" required placeholder="Ej.: pico de producción en LIM" /></Campo>
    </Ventana>
  );
}
function ReparacionExterna({ e }: { e: Equipo }) {
  const d = useDatos(), tema = useTema(), f = useFotos();
  return (
    <Ventana titulo={tema.t("reparacion_externa") + ": " + e.codigo} ok="Registrar salida" onSubmit={async (v) => {
      const id = await llamar<string>("reparacion_externa", { p_equipo: e.id, p_proveedor: await proveedorDe(v, "proveedor", d), p_salida: v.salida || null, p_vuelta: v.vuelta || null,
        p_presupuesto: numero(v.presupuesto), p_remito: v.remito || null, p_motivo: v.motivo });
      await f.subirA(id);
      await d.recargar("equipos", "movimientos_equipo", "adjuntos"); avisar("Salida a reparación registrada");
    }}>
      <ProveedorCampo name="proveedor" label={tema.t("proveedor") + " / taller *"} requerido />
      <div className="fila">
        <Campo label="Salida"><input type="date" name="salida" defaultValue={hoy()} /></Campo>
        <Campo label="Vuelta prevista"><input type="date" name="vuelta" /></Campo>
      </div>
      <div className="fila">
        <Campo label="Presupuesto ($)"><input type="text" name="presupuesto" inputMode="decimal" /></Campo>
        <Campo label="Remito de salida"><input type="text" name="remito" /></Campo>
      </div>
      <Campo label="Motivo *"><input type="text" name="motivo" required placeholder="Ej.: rebobinado del motor" /></Campo>
      {f.ui}
    </Ventana>
  );
}
function Baja({ e }: { e: Equipo }) {
  const d = useDatos(), f = useFotos(), tema = useTema();
  const abiertas = d.ordenes.filter((o) => o.equipo_id === e.id && !["cerrada", "anulada"].includes(o.estado)).length;
  return (
    <Ventana titulo={"Dar de baja " + e.codigo} ok="Dar de baja" peligro onSubmit={async (v) => {
      const id = await llamar<string>("baja_equipo", { p_equipo: e.id, p_motivo: v.motivo, p_destino: v.destino, p_fecha: v.fecha || null,
        p_receptor: v.receptor || null, p_valor: numero(v.valor) });
      await f.subirA(id || await ultimo(d, e, "baja"));
      await d.recargar("equipos", "movimientos_equipo", "adjuntos"); avisar("Equipo dado de baja: se descarga el informe de baja");
      // Informe de baja con lo recién cargado
      try {
        const [m, a] = await Promise.all([sb().from("movimientos_equipo").select("*").eq("id", id).single(), sb().from("adjuntos").select("*").eq("tabla", "movimientos_equipo").eq("registro_id", id)]);
        if (m.data) descargar(`informe-baja-${e.codigo}.pdf`, await pdfBaja(d, tema.tokens, e.id, tema.t("orden_abrev"), { mov: m.data as Movimiento, adjuntos: (a.data || []) as Adjunto[] }));
      } catch { avisar("El equipo quedó dado de baja. El informe se puede bajar desde su ficha."); }
    }}>
      <p>El equipo queda con su código y todo su historial, pero ya no se le cargan órdenes ni reportes.</p>
      {abiertas > 0 && <p className="nota">Tiene {abiertas} {abiertas === 1 ? "orden abierta" : "órdenes abiertas"}: hay que cerrarlas o anularlas antes.</p>}
      <div className="fila">
        <Campo label="Fecha de baja"><input type="date" name="fecha" defaultValue={hoy()} max={hoy()} /></Campo>
        <Campo label="Destino *"><select name="destino" required defaultValue="">{<option value="">Elegí…</option>}{d.listas.filter((x) => x.lista === "destino_baja" && x.activo).map((x) => <option key={x.clave} value={x.clave}>{x.nombre}</option>)}</select></Campo>
      </div>
      <Campo label="Motivo de la baja *" ayuda="Queda en el historial y en el informe de baja: estado del equipo, fallas, costo de repararlo, reemplazo…">
        <textarea name="motivo" required minLength={10} placeholder="Ej.: el reductor está fisurado; repararlo cuesta más que un equipo nuevo. Se reemplaza por…" style={{ minHeight: 90 }} /></Campo>
      <div className="fila">
        <Campo label="Quién lo retira o recibe"><input type="text" name="receptor" placeholder="Ej.: comprador, chatarrería, desguace" /></Campo>
        <Campo label="Valor de venta o recupero ($)"><input type="text" name="valor" inputMode="decimal" /></Campo>
      </div>
      {f.ui}
    </Ventana>
  );
}
function Estado({ e, a }: { e: Equipo; a: "operativo" | "detenido" }) {
  const d = useDatos();
  return (
    <Ventana titulo={a === "detenido" ? "Marcar detenido" : "Marcar operativo"} ok="Confirmar" onSubmit={async (v) => {
      await llamar("estado_equipo", { p_equipo: e.id, p_estado: a, p_motivo: v.motivo || null });
      await d.recargar("equipos"); avisar(a === "detenido" ? "Equipo detenido" : "Equipo operativo");
    }}>
      <Campo label="Motivo"><input type="text" name="motivo" placeholder={a === "detenido" ? "Ej.: falta de seguridad en la guarda" : "Ej.: revisado, sin falla"} /></Campo>
    </Ventana>
  );
}

/** Lo que se puede hacer con el equipo desde «Más acciones» en su ficha, según el perfil. */
export function useAccionesEquipo(e: Equipo | undefined): Opcion[] {
  const d = useDatos(), s = useSesion(), tema = useTema();
  const p = s.usuario!.perfil;
  if (!e || e.estado === "baja" || !["jefe", "encargado"].includes(p)) return [];
  const tramite = ocupado(d, e), jefe = p === "jefe";
  const enTramite = tramite ? `Tiene ${tramite.tipo === "prestamo" ? "un préstamo" : "un envío a reparación"} en trámite: se sigue en ${tema.t("movimientos")}` : null;
  return ([
    e.estado === "operativo" && { texto: "Marcar detenido", ayuda: "Por ejemplo, por seguridad", ico: "power", hacer: () => abrir(<Estado e={e} a="detenido" />) },
    ["detenido", "en_reparacion"].includes(e.estado) && { texto: "Marcar operativo", ayuda: "Revisado y funcionando", ico: "power", hacer: () => abrir(<Estado e={e} a="operativo" />) },
    jefe && { texto: "Reubicar", ayuda: "Cambiar de área o de lugar en la misma empresa", ico: "movimientos", hacer: () => abrir(<Reubicar e={e} />) },
    jefe && { texto: tema.t("prestamo"), ayuda: enTramite || "Llevarlo a otra empresa del grupo", ico: "externo", hacer: () => abrir(<Prestamo e={e} />), deshabilitada: !!tramite },
    jefe && { texto: tema.t("reparacion_externa"), ayuda: enTramite || "Mandarlo a un taller o proveedor", ico: "proveedores", hacer: () => abrir(<ReparacionExterna e={e} />), deshabilitada: !!tramite },
    jefe && { texto: "Dar de baja", ayuda: "Venta, desguace o chatarra", ico: "borrar", peligro: true, hacer: () => abrir(<Baja e={e} />) },
  ] as (Opcion | false)[]).filter(Boolean) as Opcion[];
}
