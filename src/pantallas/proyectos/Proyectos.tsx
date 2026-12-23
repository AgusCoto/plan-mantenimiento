// Proyectos de desarrollo o construcción: la lista, con un buscador que revisa todas las averiguaciones.
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useDatos } from "../../datos/store";
import { useSesion } from "../../datos/sesion";
import { actualizar, insertar } from "../../datos/cola";
import { Campo, Pastilla, Ventana, abrir, avisar } from "../../comun/ui";
import { fd } from "../../comun/formato";
import { Ico } from "../../sistema/iconos";
import { ESTADOS, TIPOS, cuentas, llano, plata } from "./comun";
import type { Proyecto } from "../../datos/tipos";

const SUGERIDOS = ["Parque de paneles solares", "Encajadora de blísters", "Sistema de llenado de productos químicos"];

export function FormProyecto({ p, nombre, alCrear }: { p?: Proyecto; nombre?: string; alCrear?: (id: string) => void }) {
  const d = useDatos();
  return (
    <Ventana titulo={p ? "Editar el proyecto" : "Nuevo proyecto"} ok={p ? "Guardar" : "Crear proyecto"} onSubmit={async (v) => {
      const fila = { nombre: v.nombre.trim(), objetivo: v.objetivo.trim() || null, empresa_id: v.empresa || null, estado: v.estado, fecha_objetivo: v.fecha || null };
      const r = p ? await actualizar("proyectos", p.id, fila) : await insertar("proyectos", fila);
      await d.recargar("proyectos"); avisar(p ? "Proyecto guardado" : "Proyecto creado");
      if (!p) alCrear?.(r.id);
    }}>
      <Campo label="Nombre *"><input type="text" name="nombre" required minLength={2} maxLength={120} defaultValue={p?.nombre || nombre} placeholder="Ej.: Parque de paneles solares" /></Campo>
      <Campo label="¿Para qué se hace?" ayuda="Qué problema resuelve o qué se gana. Sale en la presentación a Dirección."><textarea name="objetivo" rows={3} maxLength={2000} defaultValue={p?.objetivo || ""} /></Campo>
      <div className="fila">
        <Campo label="Empresa"><select name="empresa" defaultValue={p?.empresa_id || ""}><option value="">Todo el grupo</option>{d.empresas.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}</select></Campo>
        <Campo label="Estado"><select name="estado" defaultValue={p?.estado || "averiguando"}>{Object.entries(ESTADOS).map(([k, [n]]) => <option key={k} value={k}>{n}</option>)}</select></Campo>
        <Campo label="Fecha objetivo"><input type="date" name="fecha" defaultValue={p?.fecha_objetivo || ""} /></Campo>
      </div>
    </Ventana>
  );
}

export function Proyectos() {
  const d = useDatos(), s = useSesion(), nav = useNavigate(), jefe = s.usuario!.perfil === "jefe";
  const [q, setQ] = useState(""), [est, setEst] = useState("");
  const palabras = llano(q).split(/\s+/).filter(Boolean);
  const prov = (id: string | null) => d.proveedores.find((x) => x.id === id);
  const halladas = palabras.length ? d.proyecto_averiguaciones.filter((a) => { const pr = prov(a.proveedor_id), t = llano([a.titulo, a.detalle, TIPOS[a.tipo][0], pr?.nombre, pr?.contacto, pr?.email, d.proyectos.find((p) => p.id === a.proyecto_id)?.nombre, ...a.archivos.map((f) => f.nombre)].join(" ")); return palabras.every((w) => t.includes(w)); }) : [];
  const l = d.proyectos.filter((p) => (!est || p.estado === est) && (!palabras.length || halladas.some((a) => a.proyecto_id === p.id) || palabras.every((w) => llano([p.nombre, p.objetivo].join(" ")).includes(w)))
    ).sort((a, b) => Number(["terminado", "pausado"].includes(a.estado)) - Number(["terminado", "pausado"].includes(b.estado)) || a.nombre.localeCompare(b.nombre));
  const nuevo = (nombre?: string) => abrir(<FormProyecto nombre={nombre} alCrear={(id) => nav("/proyectos/" + id)} />);
  return (
    <>
      <div className="encabezado"><div><h1>Proyectos</h1><p>{jefe ? "Desarrollos y obras: todo lo averiguado, los presupuestos y la presentación para Dirección, en un solo lugar." : "Proyectos que mantenimiento compartió con Dirección."}</p></div><span className="sp" />
        {jefe && <button className="boton pri" onClick={() => nuevo()}><Ico n="mas" />Nuevo proyecto</button>}</div>
      {d.proyectos.length > 0 && <div className="filtros"><input type="search" style={{ flex: 1 }} placeholder="Buscar en todos los proyectos: proveedor, mail, equipo, archivo…" aria-label="Buscar en los proyectos" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={est} onChange={(e) => setEst(e.target.value)} aria-label="Estado"><option value="">Todos los estados</option>{Object.entries(ESTADOS).map(([k, [n]]) => <option key={k} value={k}>{n}</option>)}</select></div>}
      {!d.proyectos.length ? <section className="panel"><p className="vacio">{jefe ? "Todavía no hay proyectos cargados. Creá uno, o arrancá con alguno de estos:" : "Todavía no hay proyectos compartidos."}</p>
        {jefe && <div className="botones" style={{ justifyContent: "center" }}>{SUGERIDOS.map((x) => <button key={x} className="boton" onClick={() => nuevo(x)}><Ico n="mas" />{x}</button>)}</div>}</section>
        : <div className="proyectos">{l.map((p) => {
          const c = cuentas(p, d.proyecto_costos.filter((x) => x.proyecto_id === p.id)), av = d.proyecto_averiguaciones.filter((x) => x.proyecto_id === p.id), pr = d.proyecto_proveedores.filter((x) => x.proyecto_id === p.id);
          return (
            <Link key={p.id} to={"/proyectos/" + p.id} className="panel proyecto">
              <div className="cab"><span className="punta info"><Ico n="proyecto" /></span><div><h2>{p.nombre}</h2><span className="chico suave">{p.empresa_id ? d.empresa(p.empresa_id)?.nombre : "Todo el grupo"}{p.fecha_objetivo ? " · para el " + fd(p.fecha_objetivo) : ""}</span></div></div>
              {p.objetivo && <p className="obj">{p.objetivo}</p>}
              <div className="pie"><Pastilla c={ESTADOS[p.estado][1]}>{ESTADOS[p.estado][0]}</Pastilla><span className="chico suave">{jefe && `${av.length} ${av.length === 1 ? "averiguación" : "averiguaciones"} · `}{pr.length} {pr.length === 1 ? "proveedor" : "proveedores"}</span>
                {c.opciones.length > 0 && !c.faltaDolar && <b>{c.elegida ? plata(c.elegida.total, p.moneda) : `${c.opciones.length} alternativas`}</b>}</div>
            </Link>); })}</div>}
      {d.proyectos.length > 0 && !l.length && <section className="panel"><p className="vacio">Nada coincide con la búsqueda.</p></section>}
      {halladas.length > 0 && <section className="panel"><h2>Averiguaciones encontradas</h2><div className="lista">{halladas.slice(0, 30).map((a) => (
        <Link key={a.id} className="item" to={`/proyectos/${a.proyecto_id}?q=${encodeURIComponent(q)}`}><span className="punta"><Ico n={TIPOS[a.tipo][1]} /></span><span><b className="t">{a.titulo}</b><span className="meta chico suave" style={{ display: "block" }}>{[d.proyectos.find((p) => p.id === a.proyecto_id)?.nombre, prov(a.proveedor_id)?.nombre, fd(a.fecha)].filter(Boolean).join(" · ")}</span></span></Link>))}</div></section>}
    </>
  );
}
