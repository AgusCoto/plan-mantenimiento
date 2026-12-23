// Presentación para Dirección: diapositivas que salen solas de lo cargado en el proyecto. Se ven a pantalla completa o se guardan en PDF.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useDatos } from "../../datos/store";
import { useTema } from "../../sistema/tema";
import { Logo } from "../../sistema/logos";
import { actualizar } from "../../datos/cola";
import type { ErrorUsuario } from "../../datos/supabase";
import { Campo, avisar, confirmar } from "../../comun/ui";
import { useUrl } from "../../comun/archivos";
import { fd, nf } from "../../comun/formato";
import { Ico } from "../../sistema/iconos";
import { CONTACTO, ESTADOS, TIPOS, convertir, cuentas, lineas, plata } from "./comun";
import type { Averiguacion, CostoProyecto, ProveedorProyecto, Proyecto, TextosPresentacion } from "../../datos/tipos";

const tandas = <T,>(l: T[], n: number) => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, i * n + n));
const PARTES: [string, string][] = [["motivo", "Por qué hacerlo"], ["averiguado", "Lo averiguado"], ["proveedores", "Proveedores"], ["alternativas", "Comparación"], ["presupuesto", "Presupuesto"], ["pasos", "Próximos pasos"]];
const Foto = ({ ruta }: { ruta: string }) => { const u = useUrl("proyectos", ruta); return u ? <img className="foto" src={u} alt="" /> : <div className="foto" />; };

function useDiapos(p: Proyecto, av: Averiguacion[], pr: ProveedorProyecto[], co: CostoProyecto[]): { k: string; n: ReactNode }[] {
  const d = useDatos(), tema = useTema(), tk = tema.tokens, x = p.presentacion || {}, ver = (k: string) => !x.ocultas?.includes(k);
  const l: { k: string; n: ReactNode }[] = [], sumar = (titulo: string, n: ReactNode) => l.push({ k: String(l.length), n: <><h2>{titulo}</h2><div className="cont">{n}</div><footer><span>{p.nombre}</span><span>{l.length + 1}</span></footer></> });
  const prov = (id: string | null) => d.proveedores.find((y) => y.id === id), { opciones, elegida, faltaDolar } = cuentas(p, co);
  l.push({ k: "0", n: <div className="tapa">{tk.marca.logo_url ? <img className="logo" src={tk.marca.logo_url} alt="" /> : <Logo tema={tk} area={tema.area} tam={64} />}<h1>{p.nombre}</h1><p>{p.empresa_id ? d.empresa(p.empresa_id)?.nombre : "Todo el grupo"} · {ESTADOS[p.estado][0]}</p><p>Presentación para Dirección{p.fecha_objetivo ? ` · fecha objetivo ${fd(p.fecha_objetivo)}` : ""}</p></div> });
  const ben = lineas(x.beneficios);
  if (ver("motivo") && (p.objetivo || ben.length)) {
    sumar("Por qué hacerlo", <>{p.objetivo && <p className="grande">{p.objetivo.length > 420 ? p.objetivo.slice(0, 418) + "…" : p.objetivo}</p>}{ben.length > 0 && <ul>{ben.slice(0, p.objetivo ? 4 : 7).map((b, i) => <li key={i}>{b}</li>)}</ul>}</>);
    for (const t of tandas(ben.slice(p.objetivo ? 4 : 7), 7)) sumar("Por qué hacerlo", <ul>{t.map((b, i) => <li key={i}>{b}</li>)}</ul>);
  }
  if (ver("averiguado")) {
    const des = av.filter((a) => a.destacada), foto = (a: Averiguacion) => a.archivos.find((f) => /^image\/(jpeg|png|webp|gif)/.test(f.mime));
    const pie = (a: Averiguacion) => [TIPOS[a.tipo][0], prov(a.proveedor_id)?.nombre, fd(a.fecha)].filter(Boolean).join(" · ");
    for (const a of des.filter(foto)) sumar(a.titulo, <div className="con-foto"><Foto ruta={foto(a)!.ruta} /><div><p className="suave">{pie(a)}</p>{a.detalle && <p className="recorte">{a.detalle}</p>}</div></div>);
    for (const t of tandas(des.filter((a) => !foto(a)), 3)) sumar("Lo averiguado", <div className="fichas">{t.map((a) => <div key={a.id}><b>{a.titulo}</b><span className="suave">{pie(a)}</span>{a.detalle && <p>{a.detalle}</p>}</div>)}</div>);
  }
  if (ver("proveedores")) for (const t of tandas([...pr].filter((y) => y.estado !== "por_contactar").sort((a, b) => Number(b.estado === "elegido") - Number(a.estado === "elegido") || Number(a.estado === "descartado") - Number(b.estado === "descartado")), 6))
    sumar("Proveedores consultados", <table><thead><tr><th>Proveedor</th><th>Rubro</th><th>Situación</th><th>Observaciones</th></tr></thead><tbody>{t.map((y) => <tr key={y.id}><td><b>{prov(y.proveedor_id)?.nombre}</b></td><td>{prov(y.proveedor_id)?.rubro}</td><td>{CONTACTO[y.estado][0]}</td><td><span className="dos">{y.notas}</span></td></tr>)}</tbody></table>);
  if (!faltaDolar) {
    if (ver("alternativas") && opciones.length > 1) { const max = Math.max(...opciones.map((o) => o.total), 1);
      for (const t of tandas(opciones, 5)) sumar("Comparación de alternativas", <><div className="barras">{t.map((o) => <div key={o.opcion} className={o === elegida ? "si" : ""}><span>{o.opcion}{o === elegida && <em> · propuesta</em>}</span><i style={{ width: `${Math.max(2, (100 * o.total) / max)}%` }} /><b>{plata(o.total, p.moneda)}</b></div>)}</div><p className="suave">Totales con IVA e imprevistos.</p></>); }
    if (ver("presupuesto") && elegida) {
      const por = new Map<string, number>(); for (const c of elegida.renglones) { const k = c.rubro || "Otros"; por.set(k, (por.get(k) || 0) + (convertir(Number(c.cantidad) * Number(c.precio), c.moneda, p) || 0)); }
      const f = [...por].sort((a, b) => b[1] - a[1]), filas = f.length > 6 ? [...f.slice(0, 5), ["Otros rubros", f.slice(5).reduce((a, b) => a + b[1], 0)] as [string, number]] : f;
      sumar("Presupuesto" + (elegida.opcion ? " · " + elegida.opcion : ""), <div className="presu"><table><tbody>{filas.map(([k, v]) => <tr key={k}><td>{k}</td><td className="n">{plata(v, p.moneda)}</td></tr>)}<tr><td>IVA</td><td className="n">{plata(elegida.iva, p.moneda)}</td></tr><tr><td>Imprevistos ({nf.format(Number(p.imprevistos))} %)</td><td className="n">{plata(elegida.imprevistos, p.moneda)}</td></tr></tbody></table>
        <div className="total"><span>Inversión total</span><b>{plata(elegida.total, p.moneda)}</b>{p.dolar && <span>{p.moneda === "USD" ? plata(elegida.total * Number(p.dolar), "ARS") : plata(elegida.total / Number(p.dolar), "USD")} · dólar a {plata(Number(p.dolar), "ARS")}</span>}</div></div>);
    }
  }
  const pasos = lineas(x.pasos);
  if (ver("pasos") && (pasos.length || x.pedido)) {
    const tp = tandas(pasos, 6); if (!tp.length) tp.push([]);
    tp.forEach((t, i) => sumar("Próximos pasos", <>{t.length > 0 && <ol start={i * 6 + 1}>{t.map((b, j) => <li key={j}>{b}</li>)}</ol>}{i === tp.length - 1 && x.pedido && <div className="pedido"><span>Qué necesitamos de Dirección</span><p>{x.pedido}</p></div>}</>));
  }
  return l;
}

function PantallaCompleta({ l, salir }: { l: { k: string; n: ReactNode }[]; salir: () => void }) {
  const [i, setI] = useState(0), mover = useCallback((n: number) => setI((x) => Math.min(l.length - 1, Math.max(0, x + n))), [l.length]);
  useEffect(() => {
    const t = (e: KeyboardEvent) => { if (["ArrowRight", "PageDown", " ", "Enter"].includes(e.key)) { e.preventDefault(); mover(1); } else if (["ArrowLeft", "PageUp"].includes(e.key)) { e.preventDefault(); mover(-1); } else if (e.key === "Escape") salir(); };
    const f = () => { if (!document.fullscreenElement) salir(); };
    document.addEventListener("keydown", t); document.documentElement.requestFullscreen?.().then(() => document.addEventListener("fullscreenchange", f)).catch(() => {});
    return () => { document.removeEventListener("keydown", t); document.removeEventListener("fullscreenchange", f); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="proyector" role="dialog" aria-modal="true" aria-label="Presentación"><div className="diapo-marco" onClick={() => mover(1)}><section className="diapo">{l[i].n}</section></div>
    <div className="controles"><button onClick={() => mover(-1)} disabled={!i} aria-label="Anterior">←</button><span>{i + 1} de {l.length}</span><button onClick={() => mover(1)} disabled={i === l.length - 1} aria-label="Siguiente">→</button><button onClick={salir}>Salir</button></div></div>;
}

export function Presentacion({ p, av, pr, co, jefe }: { p: Proyecto; av: Averiguacion[]; pr: ProveedorProyecto[]; co: CostoProyecto[]; jefe: boolean }) {
  const d = useDatos(), l = useDiapos(p, av, pr, co), [llena, setLlena] = useState(false), x = p.presentacion || {}, c = cuentas(p, co);
  const guardar = async (cambios: Partial<Proyecto>, ok?: string) => { try { await actualizar("proyectos", p.id, cambios); await d.recargar("proyectos"); if (ok) avisar(ok); } catch (e) { avisar((e as ErrorUsuario).msg || "No se pudo guardar."); } };
  const texto = (k: keyof Omit<TextosPresentacion, "ocultas">) => ({ defaultValue: x[k] || "", onBlur: (e: React.FocusEvent<HTMLTextAreaElement>) => { const v = e.target.value.trim(); if (v !== (x[k] || "")) guardar({ presentacion: { ...x, [k]: v } }, "Presentación actualizada"); } });
  return (
    <>
      <div className="filtros no-imprimir"><button className="boton pri" onClick={() => setLlena(true)}><Ico n="tablero" />Presentar</button><button className="boton" onClick={() => window.print()}><Ico n="descargar" />Guardar en PDF</button>
        {jefe && (p.compartido ? <button className="boton" onClick={() => guardar({ compartido: false }, "Dirección ya no lo ve")}>Dejar de compartir</button>
          : <button className="boton" onClick={() => confirmar("Compartir con Dirección", "Dirección recibe un aviso y ve esta presentación, con los proveedores y el presupuesto. De las averiguaciones ve solo las que marcaste con la estrella.", "Compartir", async () => { await guardar({ compartido: true, ...(["idea", "averiguando", "presupuestado"].includes(p.estado) ? { estado: "presentado" as const } : {}) }, "Compartido con Dirección"); })}><Ico n="usuarios" />Compartir con Dirección</button>)}</div>
      {jefe && <section className="panel no-imprimir"><h2>Textos</h2><p className="chico suave">El resto sale solo de lo que cargaste. Se guarda al salir de cada campo.</p>
        <div className="grilla g2"><Campo label="Beneficios (uno por renglón)"><textarea rows={4} {...texto("beneficios")} placeholder={"Baja el gasto de energía\nSe paga en 4 años"} /></Campo><Campo label="Próximos pasos (uno por renglón)"><textarea rows={4} {...texto("pasos")} placeholder={"Visita técnica\nFirma del contrato"} /></Campo></div>
        <Campo label="¿Qué necesitás de Dirección?"><textarea rows={2} maxLength={300} {...texto("pedido")} placeholder="Ej.: aprobar la inversión y pagar el 30 % de anticipo" /></Campo>
        <div className="campo"><span>Qué mostrar</span><div className="opciones">{PARTES.map(([k, n]) => { const ocultas = x.ocultas || []; return <label key={k}><input type="checkbox" checked={!ocultas.includes(k)} onChange={(e) => guardar({ presentacion: { ...x, ocultas: e.target.checked ? ocultas.filter((y) => y !== k) : [...ocultas, k] } })} /><span>{n}</span></label>; })}</div></div>
        {!av.some((a) => a.destacada) && <p className="nota info">Para que salgan averiguaciones, marcalas con la estrella en la pestaña Averiguaciones.</p>}
        {c.faltaDolar && <p className="nota alerta">El presupuesto no sale: falta cargar el valor del dólar en la pestaña Presupuesto.</p>}
        {!c.faltaDolar && c.opciones.length > 1 && !c.elegida && <p className="nota alerta">Elegí en Presupuesto qué alternativa proponés para que salga su detalle.</p>}</section>}
      <div className="diapos">{l.map((s) => <div key={s.k} className="diapo-marco"><section className="diapo">{s.n}</section></div>)}</div>
      {llena && <PantallaCompleta l={l} salir={() => setLlena(false)} />}
    </>
  );
}
