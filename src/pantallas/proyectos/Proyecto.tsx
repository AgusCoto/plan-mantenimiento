// Un proyecto: averiguaciones, proveedores, presupuesto y presentación. Dirección ve solo la presentación.
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useDatos } from "../../datos/store";
import { useSesion } from "../../datos/sesion";
import { actualizar, insertar } from "../../datos/cola";
import { falla, type ErrorUsuario } from "../../datos/supabase";
import { Campo, Pastilla, Ventana, abrir, avisar, confirmar, descargar } from "../../comun/ui";
import { ProveedorCampo, proveedorDe } from "../../comun/proveedor";
import { ArchivoPegable, achicarFoto, subir, urlFirmada, useUrl } from "../../comun/archivos";
import { xlsx } from "../../comun/exportar";
import { fd, hoy, nf } from "../../comun/formato";
import { Ico } from "../../sistema/iconos";
import { FormProyecto } from "./Proyectos";
import { Presentacion } from "./Presentacion";
import { CONTACTO, ESTADOS, TIPOS, borrar, borrarArchivos, convertir, cuentas, llano, plata, type D } from "./comun";
import type { ArchivoProyecto, Averiguacion, CostoProyecto, Moneda, ProveedorProyecto, Proyecto as P, TipoAveriguacion } from "../../datos/tipos";

const intentar = async (fn: () => Promise<unknown>, ok?: string) => { try { await fn(); if (ok) avisar(ok); } catch (e) { avisar((e as ErrorUsuario).msg || "No se pudo guardar."); } };

export function Proyecto() {
  const { id } = useParams(), d = useDatos(), s = useSesion(), nav = useNavigate(), [qs] = useSearchParams();
  const jefe = s.usuario!.perfil === "jefe", p = d.proyectos.find((x) => x.id === id);
  const [tab, setTab] = useState("averiguaciones");
  if (!p) return <><h1>Proyecto no encontrado</h1><p className="suave">No existe o ya no está compartido. <Link to="/proyectos">Volver a Proyectos</Link></p></>;
  const av = d.proyecto_averiguaciones.filter((x) => x.proyecto_id === p.id), pr = d.proyecto_proveedores.filter((x) => x.proyecto_id === p.id), co = d.proyecto_costos.filter((x) => x.proyecto_id === p.id);
  const tabs: [string, string][] = [["averiguaciones", `Averiguaciones (${av.length})`], ["proveedores", `Proveedores (${pr.length})`], ["presupuesto", "Presupuesto"], ["presentacion", "Presentación"]];
  return (
    <>
      <div className="encabezado no-imprimir"><div><Link className="chico" to="/proyectos">← Proyectos</Link><h1>{p.nombre}</h1>
        <p><Pastilla c={ESTADOS[p.estado][1]}>{ESTADOS[p.estado][0]}</Pastilla> {p.empresa_id ? d.empresa(p.empresa_id)?.nombre : "Todo el grupo"}{p.fecha_objetivo ? " · para el " + fd(p.fecha_objetivo) : ""}{jefe && p.compartido ? " · Dirección lo ve" : ""}</p></div><span className="sp" />
        {jefe && <><button className="boton" onClick={() => abrir(<FormProyecto p={p} />)}><Ico n="lapiz" />Editar</button>
          <button className="boton peligro" aria-label="Eliminar el proyecto" title="Eliminar el proyecto" onClick={() => confirmar("Eliminar el proyecto", `Se borran «${p.nombre}», sus ${av.length} averiguaciones con los archivos y el presupuesto. Los proveedores quedan en su lista. No se puede deshacer.`, "Eliminar", async () => {
            await borrar("proyectos", p.id); await borrarArchivos(av); nav("/proyectos"); await d.recargar("proyectos", "proyecto_averiguaciones", "proyecto_proveedores", "proyecto_costos"); avisar("Proyecto eliminado"); }, true)}><Ico n="borrar" /></button></>}</div>
      {jefe && <div className="pestanas no-imprimir" role="tablist">{tabs.map(([k, n]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "activa" : ""} onClick={() => setTab(k)}>{n}</button>)}</div>}
      {!jefe || tab === "presentacion" ? <Presentacion p={p} av={av} pr={pr} co={co} jefe={jefe} />
        : tab === "averiguaciones" ? <Averiguaciones key={p.id + (qs.get("q") || "")} p={p} av={av} inicial={qs.get("q") || ""} />
          : tab === "proveedores" ? <Contactos p={p} av={av} pr={pr} /> : <Presupuesto p={p} co={co} />}
    </>
  );
}

/* ---------- Averiguaciones ---------- */
/** Si el proveedor no figuraba en el proyecto, lo suma (y si cotizó, lo anota). */
async function sumarProveedor(d: D, proyecto: string, proveedor: string | null, tipo?: TipoAveriguacion) {
  if (!proveedor) return;
  const ya = d.proyecto_proveedores.find((x) => x.proyecto_id === proyecto && x.proveedor_id === proveedor);
  if (!ya) await insertar("proyecto_proveedores", { proyecto_id: proyecto, proveedor_id: proveedor, estado: tipo === "cotizacion" ? "cotizo" : "contactado" });
  else if (tipo === "cotizacion" && ["por_contactar", "contactado", "esperando"].includes(ya.estado)) await actualizar("proyecto_proveedores", ya.id, { estado: "cotizo" });
  else return;
  await d.recargar("proyecto_proveedores");
}
function FormAveriguacion({ p, a, tipo: inicial }: { p: P; a?: Averiguacion; tipo?: TipoAveriguacion }) {
  const d = useDatos();
  const [tipo, setTipo] = useState<TipoAveriguacion>(a?.tipo || inicial || "mail"), [quedan, setQuedan] = useState<ArchivoProyecto[]>(a?.archivos || []);
  const max = 50;
  return (
    <Ventana titulo={a ? "Editar la averiguación" : "Cargar una averiguación"} ancho={680} onSubmit={async (v, f) => {
      const nuevos = Array.from((f.querySelector("input[type=file]") as HTMLInputElement).files || []);
      const grande = nuevos.find((x) => x.size > max * 1048576);
      if (grande) throw falla(`«${grande.name}» pesa más de ${max} MB.`);
      const proveedor = await proveedorDe(v, "proveedor", d), archivos = [...quedan];
      for (const x of nuevos) {
        const img = /^image\/(jpeg|png|webp)$/.test(x.type), blob = img ? await achicarFoto(x) : x, ext = img && blob !== x ? "jpg" : (x.name.match(/\.([a-z0-9]{1,8})$/i)?.[1] || "bin").toLowerCase();
        const ruta = await subir("proyectos", `${p.id}/${crypto.randomUUID()}.${ext}`, blob, blob.type || "application/octet-stream");
        archivos.push({ ruta, nombre: x.name, mime: blob.type || "", bytes: blob.size });
      }
      const fila = { tipo, titulo: v.titulo.trim(), detalle: v.detalle.trim() || null, fecha: v.fecha, proveedor_id: proveedor, url: v.url.trim() || null, archivos, destacada: v.destacada === "on" };
      if (a) await actualizar("proyecto_averiguaciones", a.id, fila); else await insertar("proyecto_averiguaciones", { proyecto_id: p.id, ...fila });
      const sacados = (a?.archivos || []).filter((x) => !quedan.includes(x));
      if (a && sacados.length) await borrarArchivos([{ ...a, archivos: sacados }]);
      await sumarProveedor(d, p.id, proveedor, tipo);
      await d.recargar("proyecto_averiguaciones"); avisar("Guardado");
    }}>
      <div className="campo"><span>¿Qué es?</span><div className="opciones">{(Object.keys(TIPOS) as TipoAveriguacion[]).map((k) => <label key={k}><input type="radio" name="tipo" checked={tipo === k} onChange={() => setTipo(k)} /><span>{TIPOS[k][0]}</span></label>)}</div></div>
      <Campo label={tipo === "mail" ? "Asunto *" : "Título *"}><input type="text" name="titulo" required minLength={2} maxLength={200} defaultValue={a?.titulo} placeholder={tipo === "cotizacion" ? "Ej.: Cotización de 40 paneles de 550 W" : tipo === "hoja_datos" ? "Ej.: Hoja de datos del inversor" : ""} /></Campo>
      <Campo label={tipo === "mail" ? "Texto del mail" : "Detalle"} ayuda={tipo === "mail" ? "Copiá y pegá el mail acá: después lo encontrás por cualquier palabra. También podés adjuntarlo como archivo." : undefined}><textarea name="detalle" rows={tipo === "mail" ? 8 : 4} defaultValue={a?.detalle || ""} /></Campo>
      <div className="fila"><Campo label="Fecha *"><input type="date" name="fecha" required defaultValue={a?.fecha || hoy()} /></Campo><Campo label="Enlace"><input type="url" name="url" placeholder="https://" defaultValue={a?.url || ""} /></Campo></div>
      <ProveedorCampo name="proveedor" label="Proveedor" valor={a?.proveedor_id} />
      {quedan.length > 0 && <div className="campo"><span>Archivos cargados</span>{quedan.map((x) => <div key={x.ruta} className="archivo-fila"><span>{x.nombre}</span><button type="button" className="boton chico" onClick={() => setQuedan(quedan.filter((y) => y !== x))}>Quitar</button></div>)}</div>}
      <Campo label="Archivos" ayuda={`PDF, planos, fotos, Excel, el mail guardado… Varios a la vez, hasta ${max} MB cada uno.`}><ArchivoPegable multiple /></Campo>
      <label className="tildar"><input type="checkbox" name="destacada" defaultChecked={a?.destacada} /> Mostrarla en la presentación a Dirección</label>
    </Ventana>
  );
}
const abrirArchivo = async (f: ArchivoProyecto) => { const w = window.open("about:blank", "_blank"), u = await urlFirmada("proyectos", f.ruta); if (u && w) w.location.href = u; else { w?.close(); avisar("No se pudo abrir el archivo."); } };
function Archivo({ f }: { f: ArchivoProyecto }) {
  const img = f.mime.startsWith("image/"), u = useUrl(img ? "proyectos" : null, f.ruta);
  return <button type="button" className="archivo" onClick={() => abrirArchivo(f)} title={f.nombre}>{u ? <img src={u} alt="" loading="lazy" /> : <Ico n={img ? "galeria" : "libro"} />}<span>{f.nombre}</span></button>;
}
function Averiguaciones({ p, av, inicial }: { p: P; av: Averiguacion[]; inicial: string }) {
  const d = useDatos();
  const [q, setQ] = useState(inicial), [tipo, setTipo] = useState(""), [prov, setProv] = useState("");
  const palabras = llano(q).split(/\s+/).filter(Boolean), nombre = (id: string | null) => d.proveedores.find((x) => x.id === id)?.nombre;
  const l = av.filter((a) => (!tipo || a.tipo === tipo) && (!prov || a.proveedor_id === prov) && palabras.every((w) => llano([a.titulo, a.detalle, TIPOS[a.tipo][0], nombre(a.proveedor_id), p.nombre, a.url, ...a.archivos.map((f) => f.nombre)].join(" ")).includes(w)));
  const usados = [...new Set(av.map((a) => a.proveedor_id).filter(Boolean))] as string[];
  return (
    <>
      <div className="filtros"><button className="boton pri" onClick={() => abrir(<FormAveriguacion p={p} />)}><Ico n="mas" />Cargar averiguación</button>
        <input type="search" style={{ flex: 1 }} placeholder="Buscar por palabra, proveedor o archivo" aria-label="Buscar en las averiguaciones" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={tipo} onChange={(e) => setTipo(e.target.value)} aria-label="Tipo"><option value="">Todo</option>{Object.entries(TIPOS).map(([k, [n]]) => <option key={k} value={k}>{n}</option>)}</select>
        {usados.length > 0 && <select value={prov} onChange={(e) => setProv(e.target.value)} aria-label="Proveedor"><option value="">Todos los proveedores</option>{usados.map((x) => <option key={x} value={x}>{nombre(x)}</option>)}</select>}</div>
      <section className="panel">{l.length ? <ul className="averiguaciones">{l.map((a) => (
        <li key={a.id}><span className="punta info"><Ico n={TIPOS[a.tipo][1]} titulo={TIPOS[a.tipo][0]} /></span>
          <div className="cuerpo-av"><b>{a.titulo}</b><div className="chico suave">{[TIPOS[a.tipo][0], nombre(a.proveedor_id), fd(a.fecha)].filter(Boolean).join(" · ")}</div>
            {a.detalle && (a.detalle.length > 260 ? <details open={palabras.length > 0}><summary>{a.detalle.slice(0, 200).replace(/\s+/g, " ")}… <u>ver todo</u></summary><p>{a.detalle}</p></details> : <p>{a.detalle}</p>)}
            {a.url && <a className="chico" href={a.url} target="_blank" rel="noopener noreferrer">{a.url.replace(/^https?:\/\//, "").slice(0, 70)}</a>}
            {a.archivos.length > 0 && <div className="archivos">{a.archivos.map((f) => <Archivo key={f.ruta} f={f} />)}</div>}</div>
          <div className="botones acc"><button className={"boton chico estrella" + (a.destacada ? " si" : "")} aria-pressed={a.destacada} aria-label="Mostrar en la presentación" title={a.destacada ? "Sale en la presentación" : "Mostrar en la presentación"} onClick={() => intentar(async () => { await actualizar("proyecto_averiguaciones", a.id, { destacada: !a.destacada }); await d.recargar("proyecto_averiguaciones"); }, a.destacada ? "Ya no sale en la presentación" : "Sale en la presentación")}><Ico n="estrella" /></button>
            <button className="boton chico" onClick={() => abrir(<FormAveriguacion p={p} a={a} />)}>Editar</button>
            <button className="boton chico" aria-label="Borrar" title="Borrar" onClick={() => confirmar("Borrar la averiguación", `Se borra «${a.titulo}»${a.archivos.length ? " con sus archivos" : ""}.`, "Borrar", async () => { await borrar("proyecto_averiguaciones", a.id); await borrarArchivos([a]); await d.recargar("proyecto_averiguaciones"); avisar("Borrada"); }, true)}><Ico n="borrar" /></button></div>
        </li>))}</ul> : <p className="vacio">{av.length ? "Nada coincide con la búsqueda." : "Cargá acá cada mail, cotización, hoja de datos, llamada o plano que vayas consiguiendo. Después lo encontrás por cualquier palabra."}</p>}</section>
    </>
  );
}

/* ---------- Proveedores ---------- */
function FormContacto({ p, x }: { p: P; x?: ProveedorProyecto }) {
  const d = useDatos(), pv = d.proveedores.find((y) => y.id === x?.proveedor_id);
  return (
    <Ventana titulo={pv ? pv.nombre : "Sumar un proveedor"} onSubmit={async (v) => {
      const id = x ? x.proveedor_id : await proveedorDe(v, "proveedor", d);
      if (!id) throw falla("Elegí el proveedor.");
      if (!x && d.proyecto_proveedores.some((y) => y.proyecto_id === p.id && y.proveedor_id === id)) throw falla("Ese proveedor ya está en el proyecto.");
      const datos = { contacto: v.contacto.trim(), telefono: v.tel.trim(), email: v.email.trim() }, cambios = Object.fromEntries(Object.entries(datos).filter(([, y]) => x || y).map(([k, y]) => [k, y || null]));
      if (Object.keys(cambios).length) { await actualizar("proveedores", id, cambios); await d.recargar("proveedores"); }
      const fila = { estado: v.estado, notas: v.notas.trim() || null };
      if (x) await actualizar("proyecto_proveedores", x.id, fila); else await insertar("proyecto_proveedores", { proyecto_id: p.id, proveedor_id: id, ...fila });
      await d.recargar("proyecto_proveedores"); avisar("Guardado");
    }}>
      {!x && <ProveedorCampo name="proveedor" label="Proveedor *" requerido />}
      <div className="fila"><Campo label="Persona de contacto"><input type="text" name="contacto" defaultValue={pv?.contacto || ""} /></Campo><Campo label="Mail"><input type="email" name="email" defaultValue={pv?.email || ""} /></Campo>{x ? <Campo label="Teléfono"><input type="tel" name="tel" defaultValue={pv?.telefono || ""} /></Campo> : <input type="hidden" name="tel" value="" />}</div>
      <Campo label="¿En qué quedó?"><select name="estado" defaultValue={x?.estado || "contactado"}>{Object.entries(CONTACTO).map(([k, [n]]) => <option key={k} value={k}>{n}</option>)}</select></Campo>
      <Campo label="Notas" ayuda="Plazo de entrega, garantía, forma de pago, qué impresión dejó…"><textarea name="notas" rows={3} defaultValue={x?.notas || ""} /></Campo>
    </Ventana>
  );
}
function Contactos({ p, av, pr }: { p: P; av: Averiguacion[]; pr: ProveedorProyecto[] }) {
  const d = useDatos(), orden = Object.keys(CONTACTO);
  const l = [...pr].sort((a, b) => (a.estado === "elegido" ? -1 : 0) - (b.estado === "elegido" ? -1 : 0) || Number(a.estado === "descartado") - Number(b.estado === "descartado") || orden.indexOf(b.estado) - orden.indexOf(a.estado));
  return (
    <>
      <div className="filtros"><button className="boton pri" onClick={() => abrir(<FormContacto p={p} />)}><Ico n="mas" />Sumar proveedor</button></div>
      <section className="panel">{l.length ? <div className="tabla"><table><thead><tr><th>Proveedor</th><th>Contacto</th><th>Estado</th><th className="n">Averiguaciones</th><th></th></tr></thead><tbody>{l.map((x) => {
        const v = d.proveedores.find((y) => y.id === x.proveedor_id); const n = av.filter((a) => a.proveedor_id === x.proveedor_id).length;
        return <tr key={x.id}><td><b>{v?.nombre || "—"}</b><div className="chico suave">{v?.rubro}</div>{x.notas && <div className="chico">{x.notas}</div>}</td>
          <td className="chico">{v?.contacto}{v?.email && <div><a href={"mailto:" + v.email}>{v.email}</a></div>}{v?.telefono && <div><a href={"tel:" + v.telefono.replace(/[^\d+]/g, "")}>{v.telefono}</a></div>}</td>
          <td><Pastilla c={CONTACTO[x.estado][1]}>{CONTACTO[x.estado][0]}</Pastilla></td><td className="n">{n || ""}</td>
          <td><div className="botones" style={{ flexWrap: "nowrap" }}><button className="boton chico" onClick={() => abrir(<FormContacto p={p} x={x} />)}>Editar</button><button className="boton chico" onClick={() => confirmar("Quitar del proyecto", `${v?.nombre} sigue en tu lista de proveedores.`, "Quitar", async () => { await borrar("proyecto_proveedores", x.id); await d.recargar("proyecto_proveedores"); })}>Quitar</button></div></td></tr>; })}</tbody></table></div>
        : <p className="vacio">Se suman solos al cargar una averiguación con su proveedor, o agregalos acá.</p>}</section>
    </>
  );
}

/* ---------- Presupuesto ---------- */
const num = (s: string) => Number(s.replace(",", "."));
function FormRenglon({ p, c, opciones, rubros }: { p: P; c?: CostoProyecto; opciones: string[]; rubros: string[] }) {
  const d = useDatos();
  return (
    <Ventana titulo={c ? "Editar el renglón" : "Agregar al presupuesto"} onSubmit={async (v) => {
      const proveedor = await proveedorDe(v, "proveedor", d);
      const fila = { descripcion: v.descripcion.trim(), rubro: v.rubro.trim() || null, opcion: v.opcion.trim() || null, cantidad: num(v.cantidad), unidad: v.unidad.trim() || null, precio: num(v.precio), moneda: v.moneda, iva: num(v.iva), proveedor_id: proveedor };
      if (c) await actualizar("proyecto_costos", c.id, fila); else await insertar("proyecto_costos", { proyecto_id: p.id, ...fila });
      await sumarProveedor(d, p.id, proveedor); await d.recargar("proyecto_costos"); avisar("Guardado");
    }}>
      <Campo label="Descripción *"><input type="text" name="descripcion" required minLength={2} defaultValue={c?.descripcion} placeholder="Ej.: Panel solar 550 W" /></Campo>
      <div className="fila"><Campo label="Rubro" ayuda="Para agrupar en la presentación"><input type="text" name="rubro" list="rubros" defaultValue={c?.rubro || ""} placeholder="Ej.: Equipos, Obra civil, Mano de obra" /></Campo>
        <Campo label="Alternativa" ayuda="Vacío si va en todas"><input type="text" name="opcion" list="opciones-p" defaultValue={c?.opcion || ""} placeholder="Ej.: Opción A" /></Campo></div>
      <datalist id="rubros">{rubros.map((x) => <option key={x} value={x} />)}</datalist><datalist id="opciones-p">{opciones.map((x) => <option key={x} value={x} />)}</datalist>
      <div className="fila"><Campo label="Cantidad *"><input type="number" name="cantidad" required min="0.001" step="any" defaultValue={c?.cantidad ?? 1} /></Campo><Campo label="Unidad"><input type="text" name="unidad" defaultValue={c?.unidad || ""} placeholder="u, m, h, gl" /></Campo></div>
      <div className="fila"><Campo label="Precio unitario, sin IVA *"><input type="number" name="precio" required min="0" step="any" defaultValue={c?.precio} /></Campo>
        <Campo label="Moneda"><select name="moneda" defaultValue={c?.moneda || p.moneda}><option value="USD">Dólares</option><option value="ARS">Pesos</option></select></Campo>
        <Campo label="IVA"><select name="iva" defaultValue={String(Number(c?.iva ?? 21))}>{["21", "10.5", "27", "0"].map((x) => <option key={x} value={x}>{x.replace(".", ",")} %</option>)}</select></Campo></div>
      <ProveedorCampo name="proveedor" label="Proveedor" valor={c?.proveedor_id} />
    </Ventana>
  );
}
function Ajuste({ label, valor, guardar, ...x }: { label: string; valor: string; guardar: (v: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "onBlur">) {
  const [v, setV] = useState(valor);
  useEffect(() => setV(valor), [valor]);
  return <Campo label={label}><input type="number" step="any" min="0" {...x} value={v} onChange={(e) => setV(e.target.value)} onBlur={() => v !== valor && guardar(v)} /></Campo>;
}
function Presupuesto({ p, co }: { p: P; co: CostoProyecto[] }) {
  const d = useDatos(), { opciones, elegida, faltaDolar } = cuentas(p, co);
  const nombres = opciones.map((o) => o.opcion).filter((x): x is string => !!x), rubros = [...new Set(co.map((c) => c.rubro).filter((x): x is string => !!x))];
  const grupos: [string | null, CostoProyecto[]][] = [null, ...nombres].map((o) => [o, co.filter((c) => (c.opcion || null) === o)] as [string | null, CostoProyecto[]]).filter(([, l]) => l.length);
  const cambiar = (x: Partial<P>) => intentar(async () => { await actualizar("proyectos", p.id, x); await d.recargar("proyectos"); }, "Guardado");
  const mezcla = co.some((c) => c.moneda !== p.moneda), prov = (id: string | null) => d.proveedores.find((x) => x.id === id)?.nombre || "";
  const excel = () => descargar(`presupuesto-${llano(p.nombre).replace(/[^a-z0-9]+/g, "-")}.xlsx`, xlsx([
    { nombre: "Presupuesto", cols: ["Alternativa", "Rubro", "Descripción", "Proveedor", "Cantidad", "Unidad", "Precio unitario", "Moneda", "IVA %", "Subtotal sin IVA"], filas: co.map((c) => [c.opcion || "Común a todas", c.rubro || "", c.descripcion, prov(c.proveedor_id), Number(c.cantidad), c.unidad || "", Number(c.precio), c.moneda, Number(c.iva), Number(c.cantidad) * Number(c.precio)]) },
    { nombre: "Totales", cols: ["Alternativa", "Moneda", "Sin IVA", "IVA", `Imprevistos ${p.imprevistos} %`, "Total"], filas: opciones.map((o) => [o.opcion || "Total", p.moneda, Math.round(o.neto), Math.round(o.iva), Math.round(o.imprevistos), Math.round(o.total)]) }]));
  return (
    <>
      <div className="filtros"><button className="boton pri" onClick={() => abrir(<FormRenglon p={p} opciones={nombres} rubros={rubros} />)}><Ico n="mas" />Agregar renglón</button>{co.length > 0 && !faltaDolar && <button className="boton" onClick={excel}><Ico n="descargar" />Excel</button>}</div>
      <section className="panel"><div className="fila ajustes-p">
        <Campo label="Mostrar totales en"><select value={p.moneda} onChange={(e) => cambiar({ moneda: e.target.value as Moneda })}><option value="USD">Dólares</option><option value="ARS">Pesos</option></select></Campo>
        <Ajuste label="Dólar (pesos por US$)" valor={p.dolar != null ? String(Number(p.dolar)) : ""} guardar={(v) => cambiar({ dolar: Number(v) > 0 ? Number(v) : null })} placeholder="Ej.: 1500" />
        <Ajuste label="Imprevistos (%)" max="100" valor={String(Number(p.imprevistos))} guardar={(v) => cambiar({ imprevistos: Math.min(100, Math.max(0, Number(v) || 0)) })} /></div>
        {faltaDolar && mezcla && <p className="nota alerta">Hay renglones en pesos y en dólares: cargá el valor del dólar para poder sumarlos.</p>}</section>
      {opciones.length > 0 && !faltaDolar && <div className="alternativas">{opciones.map((o) => { const si = elegida?.opcion === o.opcion; return (
        <section key={o.opcion || "-"} className={"panel" + (si && nombres.length > 1 ? " elegida" : "")}><h2>{o.opcion || "Total"}</h2><b className="monto">{plata(o.total, p.moneda)}</b>
          <dl><dt>Sin IVA</dt><dd>{plata(o.neto, p.moneda)}</dd><dt>IVA</dt><dd>{plata(o.iva, p.moneda)}</dd><dt>Imprevistos ({nf.format(Number(p.imprevistos))} %)</dt><dd>{plata(o.imprevistos, p.moneda)}</dd></dl>
          {nombres.length > 1 && (si ? <Pastilla c="ok">La que se propone</Pastilla> : <button className="boton chico" onClick={() => cambiar({ opcion_elegida: o.opcion })}>Proponer esta</button>)}</section>); })}</div>}
      {grupos.length ? grupos.map(([o, l]) => <section key={o || "-"} className="panel"><h2>{o || (nombres.length ? "Común a todas las alternativas" : "Renglones")}</h2><div className="tabla"><table><thead><tr><th>Descripción</th><th>Proveedor</th><th className="n">Cantidad</th><th className="n">Unitario</th><th className="n">Subtotal</th><th></th></tr></thead><tbody>
        {l.map((c) => { const t = convertir(Number(c.cantidad) * Number(c.precio), c.moneda, p); return <tr key={c.id}><td><b>{c.descripcion}</b><div className="chico suave">{c.rubro}</div></td><td>{prov(c.proveedor_id)}</td><td className="n">{nf.format(Number(c.cantidad))} {c.unidad}</td><td className="n">{plata(Number(c.precio), c.moneda)}<div className="chico suave">+ IVA {nf.format(Number(c.iva))} %</div></td><td className="n">{t == null ? "—" : plata(t, p.moneda)}</td>
          <td><div className="botones" style={{ flexWrap: "nowrap" }}><button className="boton chico" onClick={() => abrir(<FormRenglon p={p} c={c} opciones={nombres} rubros={rubros} />)}>Editar</button><button className="boton chico" aria-label="Borrar" title="Borrar" onClick={() => confirmar("Borrar el renglón", `Se borra «${c.descripcion}» del presupuesto.`, "Borrar", async () => { await borrar("proyecto_costos", c.id); await d.recargar("proyecto_costos"); }, true)}><Ico n="borrar" /></button></div></td></tr>; })}</tbody></table></div></section>)
        : <section className="panel"><p className="vacio">Agregá los renglones del presupuesto. Si estás comparando proveedores o soluciones, poné el nombre de la alternativa en cada uno y la app te muestra el total de cada una.</p></section>}
    </>
  );
}
