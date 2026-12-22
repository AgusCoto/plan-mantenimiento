// Indicadores de mantenimiento: MTBF, MTTR, disponibilidad, confiabilidad, backlog, costo sobre facturación (CMF),
// costo sobre valor de reposición (CPMV) y distribución por tipo de mantenimiento.
// La app los calcula con lo que ya se registra; acá también se cargan los pocos datos que faltan (parámetros y facturación).
import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useDatos } from "../../datos/store";
import { useSesion } from "../../datos/sesion";
import { insertar, actualizar } from "../../datos/cola";
import { Campo, Codigo, avisar } from "../../comun/ui";
import { fdt, nf, nf0, pesos } from "../../comun/formato";
import { Ico } from "../../sistema/iconos";
import type { Equipo } from "../../datos/tipos";
import { Evolucion } from "./Evolucion";
import { backlog, costos, cumplimiento, distribucion, horasSemana, indicadoresEquipo, periodo, type IndEquipo } from "./calculo";

type D = ReturnType<typeof useDatos>;
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const nombreMes = (m: string) => MESES[Number(m.slice(5, 7)) - 1] + " " + m.slice(0, 4);
const enEmpresa = (e: Equipo | undefined, emp: string) => !emp || e?.empresa_duena_id === emp || e?.empresa_ubicacion_id === emp;
const pct = (x: number | null, dec = 1) => (x == null ? "—" : new Intl.NumberFormat("es-AR", { maximumFractionDigits: dec }).format(x * 100) + " %");
const hs = (x: number | null) => (x == null ? "—" : nf.format(x) + " h");
const numero = (s: string) => (s.trim() ? Number(s.trim().replace(/\./g, "").replace(",", ".")) : null);
const mesAtras = (n: number) => { const x = new Date(); x.setDate(1); x.setMonth(x.getMonth() - n); return x.getFullYear() + "-" + String(x.getMonth() + 1).padStart(2, "0"); };

function Tarjeta({ n, titulo, valor, detalle, referencia, c = "", formula }: { n: number; titulo: string; valor: ReactNode; detalle?: ReactNode; referencia: ReactNode; c?: string; formula: ReactNode }) {
  return (
    <div className={"kpi ind " + c} data-ind={n}>
      <span className="k"><b>{n}.</b> {titulo}</span>
      <span className="v">{valor}</span>
      {detalle && <span className="chico">{detalle}</span>}
      <span className="chico suave">{referencia}</span>
      <details className="chico"><summary>¿Cómo se calcula?</summary><div style={{ paddingTop: 4 }}>{formula}</div></details>
    </div>
  );
}

export function Indicadores() {
  const d = useDatos(), s = useSesion();
  const perfil = s.usuario!.perfil, jefe = perfil === "jefe", veoFact = jefe || perfil === "direccion";
  const [n, setN] = useState(12);
  const [mes, setMes] = useState(mesAtras(11));
  const [emp, setEmp] = useState("");
  const p = useMemo(() => periodo(mes, n), [mes, n]);
  const horizonte = Number(d.conf("kpi_horas_confiabilidad", 168)) || 168;

  const filas = useMemo(() => d.equipos.filter((e) => enEmpresa(e, emp)).map((e) => indicadoresEquipo(d, e, p)).filter((x) => x.operacion > 0), [d, emp, p]);
  const ordenes = useMemo(() => d.ordenes.filter((o) => enEmpresa(d.equipo(o.equipo_id), emp)), [d, emp]);
  const operacion = filas.reduce((a, x) => a + x.operacion, 0), parada = filas.reduce((a, x) => a + x.parada, 0);
  const nFallas = filas.reduce((a, x) => a + x.fallas.length, 0);
  const estimadas = filas.reduce((a, x) => a + x.fallas.filter((f) => f.estimada).length, 0);
  const mtbf = nFallas ? (operacion - parada) / nFallas : null, mttr = nFallas ? parada / nFallas : null;
  const disp = operacion > 0 ? (operacion - parada) / operacion : null;
  const conf = mtbf ? Math.exp(-horizonte / mtbf) : null;
  const diasDatos = Math.max(0, ...filas.map((x) => (x.operacion / (horasSemana(d, x.e) || 1)) * 7));
  const masDebil = filas.filter((x) => x.mtbf != null).sort((a, b) => a.mtbf! - b.mtbf!)[0];

  const bl = useMemo(() => backlog(d, ordenes, emp), [d, ordenes, emp]);
  const curva = useMemo(() => [5, 4, 3, 2, 1, 0].map((i) => {
    const x = new Date(); x.setDate(1); x.setHours(0, 0, 0, 0); x.setMonth(x.getMonth() - i + 1);
    const al = i === 0 ? Date.now() : x.getTime() - 1;
    const m = new Date(al); return { mes: MESES[m.getMonth()].slice(0, 3), ...backlog(d, ordenes, emp, al) };
  }), [d, ordenes, emp]);
  const maxCurva = Math.max(...curva.map((c) => c.dias || 0), 0.1);

  const dist = distribucion(d, ordenes, p);
  const cum = cumplimiento(ordenes, p);
  const totalDist = dist.correctiva.n + dist.preventiva.n + dist.predictiva.n + dist.calibracion.n + dist.mejora.n;
  const pc = totalDist ? dist.correctiva.n / totalDist : null, pp = totalDist ? dist.preventiva.n / totalDist : null;

  const gasto = costos(d, p.desde, p.hasta, (x) => !emp || x.empresa === emp);
  const factPorMes = new Map<string, number>();
  for (const f of d.facturacion) if ((!emp || f.empresa_id === emp) && p.meses.includes(f.mes.slice(0, 7))) factPorMes.set(f.mes.slice(0, 7), (factPorMes.get(f.mes.slice(0, 7)) || 0) + Number(f.monto));
  const mesesConFact = p.meses.filter((m) => (factPorMes.get(m) || 0) > 0);
  const factTotal = mesesConFact.reduce((a, m) => a + factPorMes.get(m)!, 0);
  const costoConFact = mesesConFact.reduce((a, m) => a + (gasto.porMes.get(m) || 0), 0);
  const cmf = factTotal > 0 ? costoConFact / factTotal : null;

  const conValor = filas.filter((x) => x.cpmv != null);
  const caros = conValor.filter((x) => x.cpmv! > 0.06).sort((a, b) => b.cpmv! - a.cpmv!);
  const peorCpmv = [...conValor].sort((a, b) => b.cpmv! - a.cpmv!)[0];

  const ordenadas = [...filas].sort((a, b) => (a.disponibilidad ?? 1) - (b.disponibilidad ?? 1) || b.fallas.length - a.fallas.length || a.e.codigo.localeCompare(b.e.codigo));
  const titulo = `${nombreMes(p.meses[0] || mes)}${p.meses.length > 1 ? " a " + nombreMes(p.meses[p.meses.length - 1]) : ""}`;

  return (
    <div className="informe">
      <div className="encabezado"><div><h1>Indicadores de mantenimiento</h1>
        <p>{titulo} · {emp ? d.empresa(emp)?.nombre : "todas las empresas"}. Calculados con las órdenes, fichas y costos que se cargan en la app. Generado el {fdt(new Date().toISOString())}.</p></div>
        <span className="sp" /><button className="boton" onClick={() => window.print()}><Ico n="descargar" />Imprimir o guardar en PDF</button></div>
      <div className="filtros no-imprimir">
        <label className="chico">Desde <input type="month" value={mes} max={mesAtras(0)} onChange={(e) => setMes(e.target.value || mesAtras(11))} aria-label="Desde el mes" /></label>
        <select value={n} onChange={(e) => setN(Number(e.target.value))} aria-label="Período"><option value={1}>1 mes</option><option value={3}>3 meses</option><option value={6}>6 meses</option><option value={12}>12 meses</option></select>
        <select value={emp} onChange={(e) => setEmp(e.target.value)} aria-label="Empresa"><option value="">Todas las empresas</option>{d.empresas.map((e) => <option key={e.id} value={e.id}>{e.sigla} · {e.nombre}</option>)}</select>
      </div>

      {filas.length > 0 && diasDatos < 30 && <p className="nota alerta" role="note">Hay datos de {diasDatos < 1 ? "menos de un día" : `solo ${nf0.format(diasDatos)} día${Math.round(diasDatos) === 1 ? "" : "s"}`}: con tan poco tiempo los indicadores todavía no son representativos. Conviene mirarlos después de uno a tres meses de uso.</p>}
      <div className="kpis kpis-ind">
        <Tarjeta n={1} titulo="MTBF · tiempo medio entre fallas" valor={nFallas ? hs(mtbf) : "Sin fallas"} c={nFallas ? "" : "ok"}
          detalle={masDebil ? <>Más bajo: <Link to={"/equipos/" + masDebil.e.id}>{masDebil.e.codigo}</Link> ({hs(masDebil.mtbf)})</> : `${nf0.format(operacion)} h de operación sin fallas con parada`}
          referencia="Cuanto más alto, mejor. Conviene inspeccionar cada ~70 % del MTBF de cada equipo."
          formula={<>(Horas de operación − horas de parada) ÷ cantidad de fallas. Se mira equipo por equipo (tabla de abajo): no se suman ni se promedian los MTBF de distintos equipos. Este valor es el del conjunto: {nf0.format(operacion)} h de operación, {nf.format(parada)} h de parada, {nFallas} fallas.</>} />
        <Tarjeta n={2} titulo="MTTR · tiempo medio de reparación" valor={hs(mttr)}
          detalle={nFallas ? `${nFallas} falla${nFallas > 1 ? "s" : ""} con máquina parada` : undefined}
          referencia="Cuanto más bajo, mejor (no hay un valor ideal). Mejor que bajarlo es evitar las fallas."
          formula={<>Horas de parada ÷ cantidad de fallas. Falla = orden correctiva con máquina parada. Las horas de parada son las cargadas en las fichas; si no se cargaron, se estiman desde el reporte hasta que la orden se terminó, contando solo las horas en que el equipo trabaja.{estimadas ? ` En este período ${estimadas} de ${nFallas} se estimaron.` : ""}</>} />
        <Tarjeta n={3} titulo="Disponibilidad" valor={pct(disp)} c={disp == null ? "" : disp >= 0.9 ? "ok" : disp >= 0.8 ? "alerta" : "critico"}
          detalle={`${nf.format(parada)} h parado de ${nf0.format(operacion)} h de operación`}
          referencia="Clase mundial: más de 90 %."
          formula={<>MTBF ÷ (MTBF + MTTR), que es lo mismo que (horas de operación − horas de parada) ÷ horas de operación. Horas de operación = horas por semana de cada equipo × semanas del período (desde su alta).</>} />
        <Tarjeta n={4} titulo={`Confiabilidad a ${nf.format(horizonte)} h`} valor={nFallas ? pct(conf) : "—"}
          detalle={nFallas ? `Probabilidad de que un equipo funcione ${nf.format(horizonte)} h de operación seguidas sin fallar` : "Sin fallas en el período: no se puede calcular"}
          referencia="Siempre va con un período («85 % en las próximas 400 h»). No sirve para equipos que no se reparan."
          formula={<>e<sup>−t ÷ MTBF</sup>, con t = {nf.format(horizonte)} h (se cambia en los parámetros). Por equipo, en la tabla de abajo.</>} />
        <Tarjeta n={5} titulo="Backlog · trabajo acumulado" valor={bl.dias == null ? "—" : nf.format(bl.dias) + " días"} c={bl.dias == null ? "" : bl.dias > 15 ? "critico" : bl.dias > 7 ? "alerta" : "ok"}
          detalle={`${nf.format(bl.horas)} h en ${bl.pendientes} órdenes pendientes · ${nf.format(bl.capacidad)} h por día (${bl.tecnicos} persona${bl.tecnicos === 1 ? "" : "s"})`}
          referencia="Una curva que sube todos los meses indica que falta gente o tiempo; mirá la curva de abajo."
          formula={<>Horas de trabajo pendientes ÷ horas por día del equipo de mantenimiento (técnicos y encargados activos × {nf.format(Number(d.conf("kpi_horas_tecnico_dia", 8)) || 8)} h). De cada orden pendiente se toman sus horas estimadas menos las ya trabajadas; si no tiene horas estimadas, el promedio real de las órdenes del mismo tipo.{bl.sinEstimar ? ` ${bl.sinEstimar} órdenes pendientes no tienen horas estimadas.` : ""}</>} />
        {veoFact && <Tarjeta n={6} titulo="CMF · costo sobre facturación" valor={pct(cmf, 2)}
          detalle={cmf != null ? `${pesos(costoConFact)} de mantenimiento sobre ${pesos(factTotal)} facturados` : "Falta cargar la facturación (abajo)"}
          referencia="Promedio de la industria: ~4 % (ABRAMAN). Comparalo con el promedio de tu rubro."
          formula={<>Costo de mantenimiento ÷ facturación del mismo período. Costo = mano de obra (horas × valor hora), repuestos y servicios de las órdenes terminadas, y reparaciones externas. Solo cuenta los meses con facturación cargada{mesesConFact.length < p.meses.length ? ` (${mesesConFact.length} de ${p.meses.length})` : ""}.</>} />}
        <Tarjeta n={7} titulo="CPMV · costo sobre valor de reposición" valor={conValor.length ? `${caros.length} de ${conValor.length}` : "—"} c={caros.length ? "critico" : conValor.length ? "ok" : ""}
          detalle={conValor.length ? <>equipos por encima del 6 %{peorCpmv ? <> · más alto: <Link to={"/equipos/" + peorCpmv.e.id}>{peorCpmv.e.codigo}</Link> {pct(peorCpmv.cpmv, 2)}</> : null}</> : "Cargá el valor de reposición de los equipos (sobre todo los de criticidad alta)"}
          referencia="Máximo aceptable: 6 % en un año (en algunos equipos, 2,5 %). Por encima, conviene evaluar reemplazarlo."
          formula={<>Costo de mantenimiento del equipo en los últimos 12 meses ÷ valor de reposición (lo que costaría comprarlo nuevo, se carga en la ficha del equipo).</>} />
        <Tarjeta n={8} titulo="Distribución por tipo de mantenimiento" valor={pc == null ? "—" : pct(pc, 0) + " correctivo"} c={pc == null ? "" : pc <= 0.2 ? "ok" : pc <= 0.4 ? "alerta" : "critico"}
          detalle={totalDist ? `Preventivo ${pct(pp, 0)}${dist.predictiva.n ? ` · predictivo ${pct(dist.predictiva.n / totalDist, 0)}` : ""}${dist.calibracion.n ? ` · calibraciones ${pct(dist.calibracion.n / totalDist, 0)}` : ""} · mejoras ${pct(dist.mejora.n / totalDist, 0)} · ${totalDist} órdenes terminadas` : "Sin órdenes terminadas en el período"}
          referencia="Correctivo no planeado: hasta 20 %. Preventivo: suele estar entre 30 y 40 %."
          formula={<>Porcentaje de las órdenes terminadas en el período según su tipo (correctiva, preventiva, predictiva, calibración, mejora). Abajo también en horas trabajadas.</>} />
        <Tarjeta n={9} titulo="Cumplimiento del preventivo" valor={pct(cum.pct, 0)} c={cum.pct == null ? "" : cum.pct >= 0.9 ? "ok" : cum.pct >= 0.75 ? "alerta" : "critico"}
          detalle={cum.total ? `${cum.aTiempo} de ${cum.total} a tiempo · ${cum.tarde} tarde · ${cum.pendientes} sin hacer` : "Sin órdenes preventivas que vencieran en el período"}
          referencia="Meta: 90 % o más. Es el que mejor muestra si el plan se cumple: sin preventivo a tiempo, vuelven las correctivas."
          formula={<>Órdenes preventivas que vencían en el período y se terminaron hasta su fecha de vencimiento ÷ todas las que vencían en el período (sin contar las anuladas ni las que todavía no vencieron).</>} />
      </div>

      <Evolucion emp={emp} hasta={p.meses[p.meses.length - 1]} />

      <section className="panel">
        <h2>Por equipo</h2>
        {ordenadas.length ? <div className="tabla"><table className="tabla-ind"><thead><tr><th>Equipo</th><th className="n">Fallas</th><th className="n">Operación</th><th className="n">Parada</th><th className="n">MTBF</th><th className="n">MTTR</th><th className="n">Disponib.</th><th className="n">Confiab. {nf0.format(horizonte)} h</th><th className="n">Costo del período</th><th className="n">CPMV (12 m)</th></tr></thead><tbody>
          {ordenadas.map((x) => <FilaEquipo key={x.e.id} x={x} d={d} />)}
        </tbody></table></div> : <p className="vacio">No hay equipos en el período.</p>}
        <p className="chico suave">* Parada estimada con las fechas de la orden (no se cargaron horas de parada en las fichas). Operación = {nf.format(Number(d.conf("kpi_horas_semana", 40)))} h por semana, salvo los equipos que tienen sus propias horas en la ficha.</p>
      </section>

      <div className="grilla g2">
        <section className="panel"><h2>Curva del backlog (últimos 6 meses)</h2>
          <div className="barras">{curva.map((c) => <div key={c.mes} className="barra-fila"><span className="chico">{c.mes}</span>
            <span className="barra-graf"><span style={{ width: `${Math.max(2, (100 * (c.dias || 0)) / maxCurva)}%` }} /></span><span className="chico n">{c.dias == null ? "—" : nf.format(c.dias) + " d"}</span></div>)}</div>
          <p className="chico suave">Estable: bien, si el valor es aceptable. Sube todos los meses: falta capacidad. Subida brusca: muchas correctivas largas. Caída brusca: se tercerizó o se reforzó el equipo.</p></section>
        <section className="panel"><h2>Distribución por tipo</h2>
          {totalDist ? <>
            <div className="apilada" aria-label="Distribución por tipo">
              {(["correctiva", "preventiva", "predictiva", "calibracion", "mejora"] as const).map((k) => dist[k].n ? <span key={k} className={"t-" + k} style={{ width: `${(100 * dist[k].n) / totalDist}%` }} title={k} /> : null)}
            </div>
            <div className="tabla"><table><thead><tr><th>Tipo</th><th className="n">Órdenes</th><th className="n">%</th><th className="n">Horas</th></tr></thead><tbody>
              {(["correctiva", "preventiva", "predictiva", "calibracion", "mejora"] as const).map((k) => <tr key={k}><td><span className={"punto t-" + k} /> {({ correctiva: "Correctivo", preventiva: "Preventivo", predictiva: "Predictivo", calibracion: "Calibración", mejora: "Mejora" })[k]}</td><td className="n">{dist[k].n}</td><td className="n">{pct(dist[k].n / totalDist, 0)}</td><td className="n">{nf.format(dist[k].h)}</td></tr>)}
            </tbody></table></div></> : <p className="vacio">Sin órdenes terminadas en el período.</p>}</section>
      </div>

      <Faltantes d={d} filas={filas} estimadas={estimadas} sinEstimar={bl.sinEstimar} mesesSinFact={veoFact ? p.meses.filter((m) => !mesesConFact.includes(m)) : []} />
      {veoFact && <CargaFacturacion d={d} meses={p.meses} emp={emp} editable={jefe} />}
      {jefe && <Parametros d={d} />}
    </div>
  );
}

function FilaEquipo({ x, d }: { x: IndEquipo; d: D }) {
  const est = x.fallas.some((f) => f.estimada);
  const c = x.disponibilidad == null ? "" : x.disponibilidad >= 0.9 ? "" : x.disponibilidad >= 0.8 ? "alerta" : "critico";
  return (
    <tr>
      <td><Link to={"/equipos/" + x.e.id}><Codigo>{x.e.codigo}</Codigo></Link> <span className="chico">{x.e.nombre}</span>
        {x.e.horas_semana == null && <div className="chico suave">{nf.format(horasSemana(d, x.e))} h/semana (general)</div>}</td>
      <td className="n">{x.fallas.length}</td>
      <td className="n">{nf0.format(x.operacion)} h</td>
      <td className="n">{nf.format(x.parada)} h{est ? " *" : ""}</td>
      <td className="n">{x.fallas.length ? hs(x.mtbf) : "—"}</td>
      <td className="n">{hs(x.mttr)}</td>
      <td className={"n " + c}>{pct(x.disponibilidad)}</td>
      <td className="n">{x.fallas.length ? pct(x.confiabilidad) : "—"}</td>
      <td className="n">{x.costo ? pesos(x.costo) : "—"}</td>
      <td className={"n " + (x.cpmv != null && x.cpmv > 0.06 ? "critico" : "")}>{x.cpmv != null ? pct(x.cpmv, 2) : <span className="suave chico">sin valor</span>}</td>
    </tr>
  );
}

/** Qué datos conviene completar para que los indicadores sean exactos. */
function Faltantes({ d, filas, estimadas, sinEstimar, mesesSinFact }: { d: D; filas: IndEquipo[]; estimadas: number; sinEstimar: number; mesesSinFact: string[] }) {
  const sinValor = filas.filter((x) => !x.e.valor_reposicion && x.e.estado !== "baja").sort((a, b) => ({ alta: 0, media: 1, baja: 2 })[a.e.criticidad] - ({ alta: 0, media: 1, baja: 2 })[b.e.criticidad]);
  const sinHoras = filas.filter((x) => x.e.horas_semana == null && x.e.estado !== "baja").length;
  const vh = Number(d.conf("valor_hora_tecnico", 0)) || 0;
  const l: ReactNode[] = [];
  if (sinHoras) l.push(<li key="h"><b>{sinHoras} equipos</b> usan las horas de operación generales ({nf.format(Number(d.conf("kpi_horas_semana", 40)))} h por semana). Si alguno trabaja más o menos, cargá sus horas en <i>Editar ficha</i>.</li>);
  if (sinValor.length) l.push(<li key="v"><b>{sinValor.length} equipos</b> sin valor de reposición (para el CPMV): {sinValor.slice(0, 6).map((x, i) => <span key={x.e.id}>{i ? ", " : ""}<Link to={`/equipos/${x.e.id}/editar`}>{x.e.codigo}</Link></span>)}{sinValor.length > 6 ? "…" : ""}.</li>);
  if (estimadas) l.push(<li key="e"><b>{estimadas} fallas</b> con horas de parada estimadas. Para que sean exactas, cargá «Horas de máquina parada» en la ficha de cierre.</li>);
  if (sinEstimar) l.push(<li key="b"><b>{sinEstimar} órdenes pendientes</b> sin horas estimadas (se usa el promedio del historial). Se cargan en <i>Editar / asignar</i> de cada orden.</li>);
  if (mesesSinFact.length) l.push(<li key="f">Falta la facturación de <b>{mesesSinFact.map(nombreMes).join(", ")}</b> (para el CMF). Se carga abajo.</li>);
  if (!vh) l.push(<li key="vh">El <b>valor hora del técnico</b> está en $ 0: los costos no incluyen la mano de obra propia. Se carga abajo, en los parámetros.</li>);
  return (
    <section className="panel no-imprimir">
      <h2>Datos para que los números sean exactos</h2>
      {l.length ? <ul className="chico" style={{ margin: 0, paddingLeft: 18, display: "flex", flexDirection: "column", gap: 4 }}>{l}</ul> : <p className="chico" style={{ margin: 0 }}>Todo completo.</p>}
    </section>
  );
}

function CargaFacturacion({ d, meses, emp, editable }: { d: D; meses: string[]; emp: string; editable: boolean }) {
  const empresas = d.empresas.filter((e) => e.activa && (!emp || e.id === emp));
  const fila = (e: string, m: string) => d.facturacion.find((f) => f.empresa_id === e && f.mes.slice(0, 7) === m);
  const [val, setVal] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState(false);
  const clave = (e: string, m: string) => e + "|" + m;
  const valor = (e: string, m: string) => val[clave(e, m)] ?? (fila(e, m) ? new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 }).format(Number(fila(e, m)!.monto)) : "");
  async function guardar() {
    setOcupado(true);
    try {
      let n = 0;
      for (const [k, txt] of Object.entries(val)) {
        const [e, m] = k.split("|"), monto = numero(txt), f = fila(e, m);
        if (monto == null || isNaN(monto) || monto < 0) { if (txt.trim()) throw { msg: `El monto de ${d.empresa(e)?.sigla} en ${nombreMes(m)} no es válido.` }; continue; }
        if (f) { if (Number(f.monto) !== monto) { await actualizar("facturacion", f.id, { monto }); n++; } }
        else { await insertar("facturacion", { empresa_id: e, mes: m + "-01", monto }); n++; }
      }
      await d.recargar("facturacion"); setVal({}); avisar(n ? "Facturación guardada" : "No había cambios");
    } catch (x) { avisar((x as { msg?: string }).msg || "No se pudo guardar"); }
    setOcupado(false);
  }
  return (
    <section className="panel form no-imprimir">
      <h2 style={{ margin: 0 }}>Facturación mensual</h2>
      <p className="chico suave" style={{ margin: 0 }}>Facturación bruta de cada empresa por mes, para el costo de mantenimiento sobre la facturación (CMF). {editable ? "La cargás vos; la ve también Dirección." : "La carga el gerente de mantenimiento."}</p>
      <div className="tabla"><table><thead><tr><th>Mes</th>{empresas.map((e) => <th key={e.id} className="n">{e.sigla}</th>)}</tr></thead><tbody>
        {[...meses].reverse().map((m) => <tr key={m}><td>{nombreMes(m)}</td>{empresas.map((e) => <td key={e.id} className="n">
          {editable ? <input type="text" inputMode="decimal" aria-label={`Facturación ${e.sigla} ${nombreMes(m)}`} style={{ maxWidth: 150, textAlign: "right" }} value={valor(e.id, m)} placeholder="$"
            onChange={(x) => setVal({ ...val, [clave(e.id, m)]: x.target.value })} /> : fila(e.id, m) ? pesos(Number(fila(e.id, m)!.monto)) : "—"}</td>)}</tr>)}
      </tbody></table></div>
      {editable && <div className="botones"><button className="boton pri" disabled={ocupado || !Object.keys(val).length} onClick={guardar}>{ocupado ? "Guardando…" : "Guardar facturación"}</button></div>}
    </section>
  );
}

const PARAMETROS: [string, string, string, number][] = [
  ["kpi_horas_semana", "Horas de operación por semana de un equipo", "El valor general; cada equipo puede tener el suyo en su ficha. 1 turno ≈ 45, 2 turnos ≈ 90, todo el día = 168", 40],
  ["kpi_horas_tecnico_dia", "Horas de trabajo por día de cada técnico", "Capacidad del equipo de mantenimiento, para el backlog", 8],
  ["kpi_horas_confiabilidad", "Período de la confiabilidad (horas)", "168 h = una semana de operación continua", 168],
  ["kpi_horas_por_orden", "Horas de una orden sin historial", "Se usa para el backlog cuando una orden no tiene horas estimadas y no hay órdenes terminadas del mismo tipo", 2],
  ["valor_hora_tecnico", "Valor hora del técnico ($)", "Para el costo de mano de obra (horas de las fichas × valor hora)", 0],
];
function Parametros({ d }: { d: D }) {
  const [val, setVal] = useState<Record<string, string>>(() => Object.fromEntries(PARAMETROS.map(([k, , , def]) => [k, String(d.conf(k, def) ?? "").replace(".", ",")])));
  const [ocupado, setOcupado] = useState(false);
  async function guardar() {
    setOcupado(true);
    try {
      for (const [k, nombre, , def] of PARAMETROS) {
        const x = numero(val[k]);
        if (x == null || isNaN(x) || x < 0 || (k === "kpi_horas_semana" && x > 168)) throw { msg: `Revisá «${nombre}».` };
        if (x !== Number(d.conf(k, def))) await actualizar("config", k, { valor: x }, "clave");
      }
      await d.recargar("config"); avisar("Parámetros guardados");
    } catch (x) { avisar((x as { msg?: string }).msg || "No se pudo guardar"); }
    setOcupado(false);
  }
  return (
    <section className="panel form no-imprimir">
      <h2 style={{ margin: 0 }}>Parámetros de los indicadores</h2>
      <div className="fila">{PARAMETROS.map(([k, nombre, ayuda]) => <Campo key={k} label={nombre} ayuda={ayuda}><input type="text" inputMode="decimal" name={k} value={val[k]} onChange={(x) => setVal({ ...val, [k]: x.target.value })} /></Campo>)}</div>
      <div className="botones"><button className="boton pri" disabled={ocupado} onClick={guardar}>{ocupado ? "Guardando…" : "Guardar parámetros"}</button></div>
    </section>
  );
}

/** Resumen de los indicadores de un equipo para su ficha (últimos 12 meses). */
export function IndicadoresEquipo({ e }: { e: Equipo }) {
  const d = useDatos();
  const x = useMemo(() => indicadoresEquipo(d, e, periodo(mesAtras(11), 12)), [d, e]);
  if (x.operacion <= 0) return <span className="suave">Sin datos todavía</span>;
  return <span>Disponibilidad <b>{pct(x.disponibilidad)}</b> · {x.fallas.length} falla{x.fallas.length === 1 ? "" : "s"}
    {x.fallas.length ? <> · MTBF {hs(x.mtbf)} · MTTR {hs(x.mttr)}</> : null}
    {x.cpmv != null ? <> · CPMV {pct(x.cpmv, 2)}</> : null} <Link className="chico" to="/indicadores">ver todos</Link></span>;
}
