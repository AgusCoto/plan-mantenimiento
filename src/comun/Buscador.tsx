// Buscador general (Ctrl+K o «/»): pantallas, equipos, órdenes, repuestos y proveedores desde un solo lugar.
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useDatos } from "../datos/store";
import { useSesion } from "../datos/sesion";
import { useTema } from "../sistema/tema";
import { Ico } from "../sistema/iconos";
import { cerrar } from "./ui";
import type { Seccion } from "../pantallas/rutas";

const llano = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
interface Res { grupo: string; ico: string; t: string; sub: string; a: string; busca: string }

export function Buscador({ secciones }: { secciones: Seccion[] }) {
  const d = useDatos(), s = useSesion(), tema = useTema(), nav = useNavigate();
  const [q, setQ] = useState(""), [i, setI] = useState(0);
  const lista = useRef<HTMLDivElement>(null);
  const p = s.usuario!.perfil;
  const pantallas = useMemo<Res[]>(() => secciones.flatMap((x) => x.items.map((m) => ({
    grupo: "Pantallas", ico: m.ico, t: m.texto, sub: x.titulo, a: m.a, busca: llano([m.texto, x.titulo, m.claves].join(" ")) }))), [secciones]);
  const datos = useMemo<Res[]>(() => {
    const abrev = tema.t("orden_abrev"), r: Res[] = [];
    for (const e of d.equipos) r.push({ grupo: tema.t("equipos"), ico: "equipos", t: e.nombre, sub: [e.codigo, d.empresa(e.empresa_ubicacion_id)?.nombre, e.ubicacion].filter(Boolean).join(" · "), a: "/equipos/" + e.id,
      busca: llano([e.codigo, e.nombre, e.marca, e.modelo, e.serie, e.ubicacion].join(" ")) });
    for (const o of d.ordenes) { const e = d.equipo(o.equipo_id), n = `${abrev}-${String(o.numero).padStart(4, "0")}`;
      r.push({ grupo: tema.t("ordenes"), ico: "ordenes", t: `${n} · ${o.titulo}`, sub: [e?.codigo, e?.nombre, d.item("estado_orden", o.estado)?.nombre].filter(Boolean).join(" · "), a: "/ordenes/" + o.id, busca: llano([n, o.numero, o.titulo, e?.codigo, e?.nombre].join(" ")) }); }
    for (const x of d.repuestos) if (x.activo) r.push({ grupo: "Repuestos", ico: "producto", t: x.nombre, sub: [x.codigo, `stock: ${x.stock}`, x.ubicacion].filter(Boolean).join(" · "), a: "/stock?q=" + encodeURIComponent(x.codigo || x.nombre), busca: llano([x.codigo, x.nombre, x.ubicacion].join(" ")) });
    if (p === "jefe" || p === "encargado") for (const x of d.proveedores) r.push({ grupo: "Proveedores", ico: "usuarios", t: x.nombre, sub: x.rubro || "", a: "/proveedores?q=" + encodeURIComponent(x.nombre), busca: llano([x.nombre, x.rubro].join(" ")) });
    for (const x of d.proyectos) r.push({ grupo: "Proyectos", ico: "proyecto", t: x.nombre, sub: "Proyecto", a: "/proyectos/" + x.id, busca: llano([x.nombre, x.objetivo].join(" ")) });
    if (p === "jefe") for (const x of d.proyecto_averiguaciones) { const py = d.proyectos.find((y) => y.id === x.proyecto_id)?.nombre || "", pv = d.proveedores.find((y) => y.id === x.proveedor_id)?.nombre;
      r.push({ grupo: "Averiguaciones de proyectos", ico: "proyecto", t: x.titulo, sub: [py, pv].filter(Boolean).join(" · "), a: `/proyectos/${x.proyecto_id}?q=${encodeURIComponent(x.titulo)}`, busca: llano([x.titulo, x.detalle, py, pv, ...x.archivos.map((f) => f.nombre)].join(" ")) }); }
    return r;
  }, [d, tema, p]);
  const palabras = llano(q).split(/\s+/).filter(Boolean);
  const res = useMemo(() => {
    if (!palabras.length) return pantallas;
    const va = (x: Res) => palabras.every((w) => x.busca.includes(w)), porGrupo = new Map<string, number>();
    return [...pantallas, ...datos].filter(va).filter((x) => { const n = (porGrupo.get(x.grupo) || 0) + 1; porGrupo.set(x.grupo, n); return n <= 6; });
  }, [q, pantallas, datos]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setI(0), [q]);
  useEffect(() => { lista.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" }); }, [i]);
  const ir = (x?: Res) => { if (!x) return; cerrar(); nav(x.a); };
  return (
    <div className="velo velo-buscador" onClick={(e) => { if (e.target === e.currentTarget) cerrar(); }}>
      <div className="ventana buscador" role="dialog" aria-modal="true" aria-label="Buscar en la app">
        <div className="buscador-campo"><Ico n="buscar" />
          <input type="search" autoFocus placeholder="Buscar equipo, orden, repuesto o pantalla…" aria-label="Buscar en la app" role="combobox" aria-expanded aria-controls="buscador-lista" aria-activedescendant={res.length ? "bus-" + i : undefined}
            value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setI((x) => Math.min(x + 1, res.length - 1)); }
              else if (e.key === "ArrowUp") { e.preventDefault(); setI((x) => Math.max(x - 1, 0)); }
              else if (e.key === "Enter") { e.preventDefault(); ir(res[i]); }
            }} />
          <button type="button" className="cerrar" onClick={cerrar} aria-label="Cerrar">×</button></div>
        <div className="buscador-lista" id="buscador-lista" role="listbox" aria-label="Resultados" ref={lista}>
          {res.map((x, n) => (
            <div key={x.a + x.t} role="presentation">
              {(n === 0 || res[n - 1].grupo !== x.grupo) && <div className="etiq">{x.grupo}</div>}
              <button type="button" role="option" id={"bus-" + n} aria-selected={n === i} tabIndex={-1} onMouseMove={() => { if (n !== i) setI(n); }} onClick={() => ir(x)}>
                <Ico n={x.ico} /><span><b>{x.t}</b>{x.sub && <small>{x.sub}</small>}</span></button>
            </div>))}
          {!res.length && <p className="vacio">No hay resultados para «{q}». Probá con el código, el nombre o el número de orden.</p>}
        </div>
        <p className="buscador-pie solo-pc">↑ ↓ para moverte · Enter para abrir · Esc para cerrar</p>
      </div>
    </div>
  );
}
