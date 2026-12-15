// Campanita de avisos (en la barra), avisos emergentes y activación de las notificaciones push en este celular.
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useDatos } from "../datos/store";
import { useSesion } from "../datos/sesion";
import { sb } from "../datos/supabase";
import { activarPush, desactivarPush, estadoPush, esIPhone, type EstadoPush } from "../datos/push";
import { Ventana, abrir, avisar, cerrar } from "./ui";
import type { Aviso } from "../datos/tipos";
import { hace, fdt } from "./formato";
import { Ico } from "../sistema/iconos";

/** Activar o desactivar las notificaciones en este celular (con la guía para iPhone). */
export function PanelPush() {
  const [e, setE] = useState<EstadoPush | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const revisar = () => estadoPush().then(setE).catch(() => setE("no_soportado"));
  useEffect(() => { revisar(); }, []);
  if (!e) return null;
  const accion = async (fn: () => Promise<void>, ok: string) => {
    setOcupado(true);
    try { await fn(); avisar(ok); } catch (x) { avisar((x as { msg?: string }).msg || "No se pudo."); }
    setOcupado(false); revisar();
  };
  return (
    <div className="form" style={{ gap: "var(--e2)" }}>
      {e === "activo" && <><p className="chico" style={{ margin: 0 }}>✓ Este celular recibe los avisos aunque la app esté cerrada.</p>
        <div className="botones"><button type="button" className="boton chico" disabled={ocupado} onClick={() => accion(desactivarPush, "Avisos desactivados en este celular")}>Desactivar en este celular</button></div></>}
      {e === "inactivo" && <><p className="chico" style={{ margin: 0 }}>Activá los avisos para enterarte al momento de una máquina parada o de una orden asignada, aunque la app esté cerrada.</p>
        <button type="button" className="boton pri" disabled={ocupado} onClick={() => accion(activarPush, "Listo: este celular recibe los avisos")}><Ico n="aviso" />{ocupado ? "Activando…" : "Activar avisos en este celular"}</button></>}
      {e === "bloqueado" && <p className="nota chico" style={{ margin: 0 }}>Las notificaciones están bloqueadas para esta app. Habilitalas en la configuración del navegador (candado al lado de la dirección → Notificaciones → Permitir) y volvé a esta pantalla.</p>}
      {e === "instalar_iphone" && <div className="nota chico" style={{ margin: 0 }}>
        <b>En iPhone, los avisos llegan solo con la app instalada:</b>
        <ol style={{ margin: "var(--e1) 0 0", paddingLeft: 20 }}>
          <li>Abrí esta página en <b>Safari</b>.</li>
          <li>Tocá el botón <b>Compartir</b> (el cuadrado con la flecha hacia arriba).</li>
          <li>Elegí <b>«Agregar a inicio»</b> y confirmá.</li>
          <li>Abrí la app desde el ícono nuevo, ingresá y volvé acá para activar los avisos.</li>
        </ol>Hace falta iOS 16.4 o más nuevo.</div>}
      {e === "no_soportado" && <p className="chico suave" style={{ margin: 0 }}>{esIPhone() ? "Este iPhone necesita iOS 16.4 o más nuevo para recibir avisos." : "Este navegador no recibe notificaciones. Usá Chrome en Android o en la computadora."} Los avisos igual se ven en la campanita.</p>}
      {e === "sin_configurar" && <p className="chico suave" style={{ margin: 0 }}>Las notificaciones push todavía no están configuradas en el servidor (ver README → Avisos). Los avisos se ven en la campanita.</p>}
    </div>
  );
}

function ListaAvisos() {
  const d = useDatos(), nav = useNavigate();
  const [ocupado, setOcupado] = useState(false);
  const l = d.avisos.slice(0, 60);
  const ir = (url: string | null) => { cerrar(); if (url) nav(url); };
  // Cada uno borra sus avisos (de a uno, los leídos o todos)
  async function borrar(ids: number[], msg: string) {
    if (!ids.length) return;
    setOcupado(true);
    const { error } = await sb().from("avisos").delete().in("id", ids);
    setOcupado(false);
    if (error) { avisar("No se pudieron borrar. Intentá de nuevo con señal."); return; }
    await d.recargar("avisos"); avisar(msg);
  }
  const leidos = d.avisos.filter((a) => a.leido_en).map((a) => a.id);
  return (
    <Ventana titulo="Avisos">
      <PanelPush />
      {l.length > 0 && <div className="botones" style={{ marginTop: "var(--e3)" }}>
        {leidos.length > 0 && leidos.length < d.avisos.length && <button type="button" className="boton chico" id="av-borrar-leidos" disabled={ocupado} onClick={() => borrar(leidos, "Avisos leídos borrados")}>Borrar los leídos</button>}
        <button type="button" className="boton chico peligro" id="av-borrar-todos" disabled={ocupado} onClick={() => borrar(d.avisos.map((a) => a.id), "Avisos borrados")}>Borrar todos</button>
      </div>}
      {l.length ? <div className="lista lista-avisos" style={{ marginTop: "var(--e2)" }}>{l.map((a) => (
        <div key={a.id} className="item aviso-fila" style={{ background: a.leido_en ? "none" : "var(--acento-suave)" }}>
          <button type="button" className="aviso-ir" onClick={() => ir(a.url)}>
            <div className="cuerpo-item"><div className="t">{a.titulo}</div><div className="meta"><span title={fdt(a.creado_en)}>{hace(a.creado_en)}</span>{a.cuerpo && <span>{a.cuerpo}</span>}</div></div>
          </button>
          <button type="button" className="aviso-borrar" aria-label={"Borrar el aviso «" + a.titulo + "»"} title="Borrar" disabled={ocupado} onClick={() => borrar([a.id], "Aviso borrado")}>×</button>
        </div>))}</div> : <p className="vacio">No hay avisos.</p>}
    </Ventana>
  );
}

export function Campanita() {
  const d = useDatos(), s = useSesion();
  const sinLeer = d.avisos.filter((a) => !a.leido_en).length;
  if (s.usuario!.perfil === "operario") return null;
  return (
    <button type="button" className="boton chico campanita" aria-label={sinLeer ? `Avisos: ${sinLeer} sin leer` : "Avisos"} onClick={async () => {
      abrir(<ListaAvisos />);
      if (sinLeer) { await sb().rpc("marcar_avisos_leidos", { p_hasta: d.avisos[0]?.id ?? null }); setTimeout(() => d.recargar("avisos"), 1500); }
    }}><Ico n="aviso" />{sinLeer > 0 && <span className="insignia">{sinLeer > 99 ? "99+" : sinLeer}</span>}</button>
  );
}

/** Avisos emergentes: cuando llega un aviso nuevo con la app abierta aparece una tarjeta arriba (y una notificación
 *  del sistema si la app está en segundo plano y este celular no recibe las push del servidor).
 *  Al abrir la app, si hay avisos sin leer, se muestra un resumen una vez por sesión. */
export function Emergentes() {
  const d = useDatos(), nav = useNavigate(), s = useSesion();
  const [l, setL] = useState<{ k: string; id?: number; titulo: string; cuerpo?: string | null; url?: string | null; urgente?: boolean; lista?: boolean }[]>([]);
  const visto = useRef<number | null>(null);
  const cargo = d.cargado;
  useEffect(() => {
    if (!cargo) return;
    const max = d.avisos.reduce((m, a) => Math.max(m, a.id), 0);
    if (visto.current === null) {
      visto.current = max;
      // Resumen al abrir (una vez por sesión del navegador)
      const sinLeer = d.avisos.filter((a) => !a.leido_en);
      let ya = false; try { ya = sessionStorage.getItem("mant-resumen-avisos") === "1"; sessionStorage.setItem("mant-resumen-avisos", "1"); } catch { /* */ }
      if (sinLeer.length && !ya) setL([{ k: "resumen", lista: true, titulo: sinLeer.length === 1 ? "Tenés 1 aviso sin leer" : `Tenés ${sinLeer.length} avisos sin leer`,
        cuerpo: sinLeer.slice(0, 3).map((a) => "• " + a.titulo).join("\n") }]);
      return;
    }
    // Lo que ya se leyó (por ejemplo, al abrir la campanita) deja de mostrarse
    const sinLeer = new Set(d.avisos.filter((a) => !a.leido_en).map((a) => a.id));
    setL((x) => { const y = x.filter((e) => (e.id ? sinLeer.has(e.id) : !e.lista || sinLeer.size > 0)); return y.length === x.length ? x : y; });
    const nuevos = d.avisos.filter((a) => a.id > visto.current! && !a.leido_en).sort((a, b) => a.id - b.id);
    visto.current = Math.max(visto.current, max);
    if (!nuevos.length) return;
    setL((x) => [...x, ...nuevos.map((a) => ({ k: "a" + a.id, id: a.id, titulo: a.titulo, cuerpo: a.cuerpo, url: a.url, urgente: a.tipo === "maquina_parada" }))].slice(-4));
    if (document.visibilityState === "hidden") notificarSistema(nuevos);
  }, [d.avisos, cargo]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // Las comunes se van solas a los 10 segundos; las urgentes quedan hasta cerrarlas
    if (!l.some((x) => !x.urgente)) return;
    const t = setTimeout(() => setL((x) => { const i = x.findIndex((y) => !y.urgente); return i < 0 ? x : x.filter((_, j) => j !== i); }), 10000);
    return () => clearTimeout(t);
  }, [l]);
  if (s.usuario?.perfil === "operario" || !l.length) return null;
  const quitar = (k: string) => setL((x) => x.filter((y) => y.k !== k));
  return (
    <div className="emergentes" role="region" aria-label="Avisos nuevos">
      {l.map((x) => (
        <div key={x.k} className={"emergente" + (x.urgente ? " urgente" : "")} role="alert">
          <button type="button" className="emergente-cuerpo" onClick={() => { quitar(x.k); if (x.lista) abrir(<ListaAvisos />); else if (x.url) nav(x.url); }}>
            <Ico n="aviso" /><span><b>{x.titulo}</b>{x.cuerpo && <small>{x.cuerpo}</small>}</span>
          </button>
          <button type="button" className="emergente-cerrar" aria-label="Cerrar" onClick={() => quitar(x.k)}>×</button>
        </div>))}
    </div>
  );
}

async function notificarSistema(nuevos: Aviso[]) {
  try {
    if (!("Notification" in window) || Notification.permission !== "granted" || !("serviceWorker" in navigator)) return;
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg) return;
    if (await reg.pushManager?.getSubscription()) return;   // ya le llega la push del servidor
    for (const a of nuevos.slice(-3)) await reg.showNotification(a.titulo, { body: a.cuerpo || "", tag: "aviso-" + a.id, data: { url: a.url || "/" } });
  } catch { /* sin notificaciones del sistema: queda la tarjeta y la campanita */ }
}
