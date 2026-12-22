// Stock de repuestos: cuánto hay, cuánto está reservado para los preventivos ya generados, mínimo y punto
// de pedido. El stock solo cambia con movimientos (ingreso, consumo desde una orden, devolución o ajuste
// por conteo). Al recibir un pedido de compra de reposición, entra solo.
import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useDatos } from "../../datos/store";
import { useSesion } from "../../datos/sesion";
import { actualizar, insertar, llamar } from "../../datos/cola";
import { Campo, Pastilla, Ventana, abrir, avisar, type ColorEstado } from "../../comun/ui";
import { fdt, nf, pesos } from "../../comun/formato";
import { hayGestion, numeroDe } from "../../comun/pasos";
import { Ico } from "../../sistema/iconos";
import { ProveedorCampo, proveedorDe } from "../../comun/proveedor";
import { ACTIVAS, num4 } from "../ordenes/comun";
import type { Orden, Repuesto } from "../../datos/tipos";

type D = ReturnType<typeof useDatos>;
const cant = (n: number | null | undefined) => nf.format(Number(n || 0));

/** Neto usado de un repuesto en una orden (consumos menos devoluciones). */
export const usadoEnOrden = (d: D, ordenId: string, repuestoId: string) => d.movimientos_stock
  .filter((m) => m.orden_id === ordenId && m.repuesto_id === repuestoId && (m.tipo === "consumo" || m.tipo === "devolucion"))
  .reduce((a, m) => a + (m.tipo === "consumo" ? 1 : -1) * Number(m.cantidad), 0);
/** Lo que falta usar del kit en cada orden preventiva abierta (reservado del stock). */
export function reservas(d: D) {
  const r = new Map<string, { cantidad: number; ordenes: Orden[] }>();
  for (const o of d.ordenes) {
    if (!o.preventivo_id || !ACTIVAS.includes(o.estado)) continue;
    const p = d.preventivos.find((x) => x.id === o.preventivo_id);
    for (const k of p?.kit || []) {
      const falta = Math.max(0, Number(k.cantidad) - usadoEnOrden(d, o.id, k.repuesto_id));
      if (!falta) continue;
      const x = r.get(k.repuesto_id) || { cantidad: 0, ordenes: [] };
      x.cantidad += falta; x.ordenes.push(o); r.set(k.repuesto_id, x);
    }
  }
  return r;
}
export function estadoStock(r: Repuesto, reservado = 0): [string, ColorEstado, number] {
  const disp = Number(r.stock) - reservado;
  if (Number(r.stock) <= 0) return ["Sin stock", "critico", 0];
  if (disp < Number(r.minimo)) return ["Debajo del mínimo", "critico", 1];
  if (disp <= Number(r.punto_pedido)) return ["Pedir", "alerta", 2];
  return ["OK", "ok", 3];
}
/** Cantidad sugerida para reponer: llegar al doble del punto de pedido (o del mínimo). */
export const sugerido = (r: Repuesto, reservado = 0) => Math.max(1, Math.ceil(Math.max(Number(r.punto_pedido), Number(r.minimo), 1) * 2 - (Number(r.stock) - reservado)));

function FormRepuesto({ r }: { r?: Repuesto }) {
  const d = useDatos();
  return (
    <Ventana titulo={r ? "Editar repuesto" : "Nuevo repuesto"} onSubmit={async (v) => {
      const n = (k: string) => { const x = numeroDe(v[k]); if (x != null && (Number.isNaN(x) || x < 0)) throw { msg: "Revisá los números: tienen que ser 0 o más." }; return x; };
      const fila = { codigo: v.codigo || null, nombre: v.nombre, unidad: v.unidad || "u.", minimo: n("minimo") ?? 0, punto_pedido: n("punto_pedido") ?? 0,
        costo_unitario: n("costo"), ubicacion: v.ubicacion || null, proveedor_id: await proveedorDe(v, "proveedor", d), empresa_id: v.empresa || null, notas: v.notas || null };
      if (fila.punto_pedido < fila.minimo) throw { msg: "El punto de pedido tiene que ser igual o mayor que el mínimo (se pide antes de llegar al mínimo)." };
      const id = r?.id || crypto.randomUUID();
      if (r) await actualizar("repuestos", r.id, fila); else await insertar("repuestos", { ...fila, id });
      const ini = n("inicial");
      if (!r && ini && ini > 0) await insertar("movimientos_stock", { repuesto_id: id, tipo: "ingreso", cantidad: ini, costo_unitario: fila.costo_unitario, nota: "Stock inicial", hecho_en: new Date().toISOString() });
      await d.recargar("repuestos", "movimientos_stock"); avisar(r ? "Repuesto guardado" : "Repuesto cargado");
    }}>
      <div className="fila">
        <Campo label="Código"><input type="text" name="codigo" defaultValue={r?.codigo || ""} placeholder="Ej.: ROD-6205" /></Campo>
        <Campo label="Repuesto *" style={{ flex: 2 }}><input type="text" name="nombre" required minLength={2} defaultValue={r?.nombre} placeholder="Ej.: Rodamiento 6205 2RS" /></Campo>
      </div>
      <div className="fila">
        <Campo label="Unidad"><input type="text" name="unidad" defaultValue={r?.unidad || "u."} placeholder="u., m, l, kg" /></Campo>
        <Campo label="Mínimo" ayuda="Nunca menos que esto"><input type="text" name="minimo" inputMode="decimal" defaultValue={r ? cant(r.minimo) : "1"} /></Campo>
        <Campo label="Punto de pedido" ayuda="Al llegar acá, pedir"><input type="text" name="punto_pedido" inputMode="decimal" defaultValue={r ? cant(r.punto_pedido) : "2"} /></Campo>
        {!r && <Campo label="Stock inicial"><input type="text" name="inicial" inputMode="decimal" placeholder="0" /></Campo>}
      </div>
      <div className="fila">
        <Campo label="Costo unitario ($)"><input type="text" name="costo" inputMode="decimal" defaultValue={r?.costo_unitario != null ? String(r.costo_unitario).replace(".", ",") : ""} /></Campo>
        <Campo label="Dónde está guardado"><input type="text" name="ubicacion" defaultValue={r?.ubicacion || ""} placeholder="Ej.: Pañol, estante 3" /></Campo>
        <Campo label="Empresa"><select name="empresa" defaultValue={r?.empresa_id || ""}><option value="">Común</option>{d.empresas.map((e) => <option key={e.id} value={e.id}>{e.sigla}</option>)}</select></Campo>
      </div>
      <ProveedorCampo name="proveedor" label="Proveedor habitual" valor={r?.proveedor_id} vacio="Sin indicar" />
      <Campo label="Notas"><input type="text" name="notas" defaultValue={r?.notas || ""} placeholder="Equipos donde se usa, equivalencias…" /></Campo>
    </Ventana>
  );
}
function Movimiento({ r, tipo }: { r: Repuesto; tipo: "ingreso" | "ajuste" }) {
  const d = useDatos();
  return (
    <Ventana titulo={(tipo === "ingreso" ? "Ingreso de " : "Ajuste por conteo de ") + r.nombre} ok="Registrar" onSubmit={async (v) => {
      const c = numeroDe(v.cantidad);
      if (c == null || Number.isNaN(c) || c < 0 || (tipo === "ingreso" && c === 0)) throw { msg: "Indicá una cantidad válida." };
      await insertar("movimientos_stock", { repuesto_id: r.id, tipo, cantidad: c, costo_unitario: tipo === "ingreso" ? numeroDe(v.costo) : null, nota: v.nota || null, hecho_en: new Date().toISOString() });
      await d.recargar("repuestos", "movimientos_stock"); avisar(tipo === "ingreso" ? "Ingreso registrado" : "Stock ajustado");
    }}>
      <p className="chico suave">Hay {cant(r.stock)} {r.unidad}. {tipo === "ajuste" ? "Escribí lo que contaste en el estante: el stock pasa a ser ese número y la diferencia queda registrada." : ""}</p>
      <div className="fila">
        <Campo label={tipo === "ingreso" ? "Cantidad que entra *" : "Cantidad contada *"}><input type="text" name="cantidad" inputMode="decimal" required /></Campo>
        {tipo === "ingreso" && <Campo label="Costo unitario ($)"><input type="text" name="costo" inputMode="decimal" defaultValue={r.costo_unitario != null ? String(r.costo_unitario).replace(".", ",") : ""} /></Campo>}
      </div>
      <Campo label={tipo === "ingreso" ? "Remito / factura / origen" : "Motivo"}><input type="text" name="nota" /></Campo>
    </Ventana>
  );
}
function Pedir({ r, reservado }: { r: Repuesto; reservado: number }) {
  const d = useDatos();
  return (
    <Ventana titulo={"Pedir " + r.nombre} ok="Pedir" onSubmit={async (v) => {
      const c = numeroDe(v.cantidad);
      if (!c || Number.isNaN(c) || c <= 0) throw { msg: "Indicá la cantidad." };
      await llamar("pedir_reposicion", { p_repuesto: r.id, p_cantidad: c, p_monto: numeroDe(v.monto), p_empresa: v.empresa || null });
      await d.recargar("pedidos_compra"); avisar("Pedido de compra generado: cuando llegue, entra solo al stock");
    }}>
      <p className="chico suave">Se genera un pedido de compra para aprobar. Cuando se registra que llegó, entra solo al stock.</p>
      <div className="fila">
        <Campo label="Cantidad *"><input type="text" name="cantidad" inputMode="decimal" required defaultValue={sugerido(r, reservado)} /></Campo>
        <Campo label="Monto estimado ($)" ayuda={r.costo_unitario ? "Si lo dejás vacío, se calcula con el último costo" : undefined}><input type="text" name="monto" inputMode="decimal" /></Campo>
        <Campo label="Se carga a"><select name="empresa" defaultValue={r.empresa_id || ""}>{!r.empresa_id && <option value="">La mía</option>}{d.empresas.map((e) => <option key={e.id} value={e.id}>{e.sigla}</option>)}</select></Campo>
      </div>
    </Ventana>
  );
}
function Historial({ r }: { r: Repuesto }) {
  const d = useDatos();
  const l = d.movimientos_stock.filter((m) => m.repuesto_id === r.id);
  const nombre = { ingreso: "Ingreso", consumo: "Usado", devolucion: "Devuelto", ajuste: "Ajuste por conteo" };
  return (
    <Ventana titulo={"Movimientos de " + r.nombre} ancho={720}>
      {l.length ? <div className="tabla"><table><thead><tr><th>Fecha</th><th>Movimiento</th><th className="n">Cantidad</th><th className="n">Stock</th><th>Detalle</th></tr></thead><tbody>
        {l.map((m) => { const o = d.ordenes.find((x) => x.id === m.orden_id); return <tr key={m.id}><td className="num">{fdt(m.hecho_en)}</td><td>{nombre[m.tipo]}</td>
          <td className="n">{m.tipo === "consumo" ? "−" : m.tipo === "ajuste" ? "" : "+"}{cant(m.cantidad)}</td><td className="n">{cant(m.stock_antes)} → {cant(m.stock_despues)}</td>
          <td className="chico">{o && <Link to={"/ordenes/" + o.id}>OT-{num4(o.numero)}</Link>} {m.nota} {d.usuarioDe(m.creado_por)?.nombre}</td></tr>; })}
      </tbody></table></div> : <p className="vacio">Sin movimientos.</p>}
    </Ventana>
  );
}

export function Stock() {
  const d = useDatos(), s = useSesion();
  const gestiona = ["jefe", "encargado"].includes(s.usuario!.perfil);
  const [qs] = useSearchParams(); const [q, setQ] = useState(qs.get("q") || ""); const [filtro, setFiltro] = useState(qs.get("ver") || "");
  useEffect(() => { setQ(qs.get("q") || ""); setFiltro(qs.get("ver") || ""); }, [qs]);
  const res = useMemo(() => reservas(d), [d]);
  if (!hayGestion(d)) return <><h1>Stock de repuestos</h1><p className="nota">Falta correr la migración <code>20261130000100_gestion.sql</code> en Supabase.</p></>;
  const ql = q.trim().toLowerCase();
  const filas = d.repuestos.filter((r) => r.activo).map((r) => { const rv = res.get(r.id)?.cantidad || 0; return { r, rv, est: estadoStock(r, rv) }; });
  const paraPedir = filas.filter((x) => x.est[2] <= 2);
  const l = filas.filter((x) => (!filtro || x.est[2] <= 2) && (!ql || [x.r.codigo, x.r.nombre, x.r.ubicacion, x.r.notas].join(" ").toLowerCase().includes(ql)))
    .sort((a, b) => a.est[2] - b.est[2] || a.r.nombre.localeCompare(b.r.nombre));
  const valor = filas.reduce((a, x) => a + Number(x.r.stock) * Number(x.r.costo_unitario || 0), 0);
  return (
    <>
      <div className="encabezado"><div><h1>Stock de repuestos</h1><p>El stock cambia solo con movimientos: lo que se usa en una orden se descuenta y suma su costo a la orden. «Reservado» es lo que falta usar de los kits de las órdenes preventivas abiertas.</p></div><span className="sp" />
        {gestiona && <button className="boton pri" onClick={() => abrir(<FormRepuesto />)}><Ico n="mas" />Repuesto</button>}</div>
      <div className="kpis">
        <button type="button" className={"kpi " + (paraPedir.length ? "alerta" : "ok") + (filtro ? " activo" : "")} aria-pressed={!!filtro} onClick={() => setFiltro(filtro ? "" : "pedir")}><span className="v">{paraPedir.length}</span><span className="k">Para pedir</span></button>
        <div className="kpi"><span className="v">{filas.length}</span><span className="k">Repuestos</span></div>
        <div className="kpi"><span className="v">{pesos(valor)}</span><span className="k">Valor del stock</span></div>
      </div>
      <div className="filtros"><input type="search" placeholder="Buscar por código, nombre, ubicación" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: 1, minWidth: 180 }} aria-label="Buscar repuesto" /></div>
      <section className="panel">{l.length ? <div className="tabla"><table className="tabla-stock"><thead><tr><th>Repuesto</th><th className="n">Stock</th><th className="n">Reservado</th><th className="n">Mín. / pedido</th><th>Estado</th><th /></tr></thead><tbody>
        {l.map(({ r, rv, est }) => { const ped = d.pedidos_compra.find((p) => p.repuesto_id === r.id && ["pendiente", "aprobado"].includes(p.estado)); return (
          <tr key={r.id} data-repuesto={r.codigo || r.nombre}><td><b>{r.nombre}</b><div className="chico suave">{[r.codigo, r.ubicacion, r.costo_unitario != null ? pesos(Number(r.costo_unitario)) + " c/u" : null].filter(Boolean).join(" · ")}</div></td>
            <td className="n">{cant(r.stock)} {r.unidad}</td><td className="n" title={res.get(r.id)?.ordenes.map((o) => "OT-" + num4(o.numero)).join(", ")}>{rv ? cant(rv) : "—"}</td>
            <td className="n">{cant(r.minimo)} / {cant(r.punto_pedido)}</td>
            <td><Pastilla c={est[1]}>{est[0]}</Pastilla>{ped && <div className="chico suave">PC-{num4(ped.numero)} {ped.estado}</div>}</td>
            <td><div className="botones" style={{ justifyContent: "flex-end", flexWrap: "wrap" }}>
              {gestiona && <button className="boton chico" onClick={() => abrir(<Movimiento r={r} tipo="ingreso" />)}>Ingreso</button>}
              {gestiona && <button className="boton chico" onClick={() => abrir(<Movimiento r={r} tipo="ajuste" />)}>Contar</button>}
              {gestiona && !ped && est[2] <= 2 && <button className="boton chico pri" onClick={() => abrir(<Pedir r={r} reservado={rv} />)}>Pedir</button>}
              <button className="boton chico" onClick={() => abrir(<Historial r={r} />)}>Movimientos</button>
              {gestiona && <button className="boton chico" onClick={() => abrir(<FormRepuesto r={r} />)}>Editar</button>}
            </div></td></tr>); })}
      </tbody></table></div> : <p className="vacio">{filas.length ? "Ningún repuesto coincide." : gestiona ? "Todavía no hay repuestos. Tocá «+ Repuesto» para cargar los críticos (los que, si faltan, paran una máquina)." : "Todavía no hay repuestos cargados."}</p>}</section>
    </>
  );
}
