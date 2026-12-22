// Menú desplegable: un botón que abre una lista de opciones (con teclado: flechas, Enter y Escape).
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Ico } from "../sistema/iconos";

export interface Opcion { texto: string; ayuda?: string; ico?: string; hacer: () => void; peligro?: boolean; deshabilitada?: boolean }

export function Desplegable({ boton, clase = "boton", etiqueta, opciones, cabeza }: {
  boton: ReactNode; clase?: string; etiqueta?: string; opciones: (Opcion | null | false)[]; cabeza?: ReactNode;
}) {
  const [ab, setAb] = useState(false);
  const caja = useRef<HTMLDivElement>(null), lista = useRef<HTMLDivElement>(null), bot = useRef<HTMLButtonElement>(null);
  const l = opciones.filter(Boolean) as Opcion[];
  useEffect(() => {
    if (!ab) return;
    const fuera = (e: PointerEvent) => { if (!caja.current?.contains(e.target as Node)) setAb(false); };
    document.addEventListener("pointerdown", fuera);
    return () => document.removeEventListener("pointerdown", fuera);
  }, [ab]);
  // Se corre hacia la izquierda si no entra en la pantalla, y se abre hacia arriba si no hay lugar abajo
  useLayoutEffect(() => {
    const m = lista.current, b = bot.current;
    if (!ab || !m || !b) return;
    const r = b.getBoundingClientRect(), ancho = m.offsetWidth, margen = 12, w = document.documentElement.clientWidth;
    const x = Math.max(margen, Math.min(r.left, w - ancho - margen));
    m.style.left = x - r.left + "px";
    if (r.bottom + m.offsetHeight + margen > window.innerHeight && r.top > m.offsetHeight + margen) { m.style.top = "auto"; m.style.bottom = "calc(100% + 6px)"; }
    m.querySelector<HTMLElement>("[role=menuitem]:not(:disabled)")?.focus({ preventScroll: true });
  }, [ab]);
  if (!l.length) return null;
  const mover = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.stopPropagation(); setAb(false); bot.current?.focus(); return; }
    if (e.key === "Tab") { setAb(false); return; }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const it = [...(lista.current?.querySelectorAll<HTMLElement>("[role=menuitem]:not(:disabled)") || [])], i = it.indexOf(document.activeElement as HTMLElement);
    const n = e.key === "Home" ? 0 : e.key === "End" ? it.length - 1 : (i + (e.key === "ArrowDown" ? 1 : -1) + it.length) % it.length;
    it[n]?.focus();
  };
  return (
    <div className="desplegable" ref={caja} onKeyDown={ab ? mover : undefined}>
      <button type="button" ref={bot} className={clase} aria-haspopup="menu" aria-expanded={ab} aria-label={etiqueta} title={etiqueta} onClick={() => setAb(!ab)}>{boton}</button>
      {ab && <div className="desplegable-lista" role="menu" ref={lista}>
        {cabeza && <div className="desplegable-cabeza">{cabeza}</div>}
        {l.map((o, i) => (
          <button key={o.texto} type="button" role="menuitem" disabled={o.deshabilitada} className={(o.peligro ? "peligro" : "") + (o.peligro && i > 0 && !l[i - 1].peligro ? " separada" : "")}
            onClick={() => { setAb(false); o.hacer(); }}>
            {o.ico && <Ico n={o.ico} />}<span>{o.texto}{o.ayuda && <small>{o.ayuda}</small>}</span></button>))}
      </div>}
    </div>
  );
}
