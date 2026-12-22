// Evolución mes a mes de los indicadores (12 meses): un gráfico chico por indicador, para ver si se mejora.
// Se usa en Indicadores y en el Resumen para Dirección.
import { useMemo, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useDatos } from "../../datos/store";
import { nf, nf0, pesos } from "../../comun/formato";
import { evolucion } from "./calculo";

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const nombre = (m: string) => MESES[Number(m.slice(5, 7)) - 1];
const pct = (x: number) => new Intl.NumberFormat("es-AR", { maximumFractionDigits: 1 }).format(x * 100) + " %";
const corto = (x: number) => (x >= 1e6 ? nf.format(x / 1e6) + " M" : x >= 1e4 ? nf0.format(x / 1e3) + " mil" : nf0.format(x));

interface Serie { id: string; titulo: string; valores: (number | null)[]; ver: (x: number) => string; eje?: (x: number) => string; linea?: boolean; meta?: number; sube: "mejor" | "peor" | "neutro" }

const W = 320, ALTO = 132, IZQ = 44, DER = 10, ARR = 12, PIE = 20;
/** Techo «redondo» para el eje, divisible por 2. */
function techo(x: number) {
  if (x <= 2) return 2;
  const p = 10 ** Math.floor(Math.log10(x));
  return [1, 2, 4, 6, 8, 10].map((k) => k * p).find((k) => k >= x)!;
}

function Grafico({ s, meses, enCurso }: { s: Serie; meses: string[]; enCurso: number }) {
  const [i, setI] = useState<number | null>(null);
  const hay = s.valores.filter((v): v is number => v != null);
  // Titular: el último mes completo con datos, comparado con el completo anterior. El mes en curso no se compara.
  const completos = s.valores.map((v, k) => [v, k] as const).filter(([v, k]) => v != null && k !== enCurso);
  const ult = completos[completos.length - 1] ?? (enCurso >= 0 && s.valores[enCurso] != null ? [s.valores[enCurso], enCurso] as const : null);
  const ant = ult && ult[1] !== enCurso && ult[1] > 0 && s.valores[ult[1] - 1] != null ? s.valores[ult[1] - 1]! : null;
  const dif = ult && ant != null ? ult[0]! - ant : null;
  const igual = dif != null && s.ver(ult![0]!) === s.ver(ant!);
  const tono = dif == null || igual || s.sube === "neutro" ? "" : (dif > 0) === (s.sube === "mejor") ? "ok" : "critico";

  const min = s.linea && hay.length ? Math.min(Math.floor(Math.min(...hay, s.meta ?? 1) * 10 - 1e-9) / 10, 0.8) : 0;
  const piso = Math.max(0, min), max = s.linea ? 1 : techo(Math.max(0, ...hay));
  const paso = (W - IZQ - DER) / meses.length, x = (k: number) => IZQ + paso * (k + 0.5), base = ALTO - PIE;
  const y = (v: number) => base - ((v - piso) / (max - piso || 1)) * (base - ARR);
  const eje = s.eje || s.ver;
  // Tramos de línea: se corta donde un mes no tiene datos
  const tramos: number[][] = [];
  s.valores.forEach((v, k) => { if (v == null || k === enCurso) return; const u = tramos[tramos.length - 1]; if (u && u[u.length - 1] === k - 1) u.push(k); else tramos.push([k]); });
  const barra = (v: number, k: number) => { const a = Math.min(18, paso - 4), h = base - y(v), r = Math.min(4, h), l = x(k) - a / 2; return `M${l} ${base}V${base - h + r}q0 ${-r} ${r} ${-r}h${a - 2 * r}q${r} 0 ${r} ${r}V${base}Z`; };
  const apuntar = (e: PointerEvent<SVGSVGElement>) => { const r = e.currentTarget.getBoundingClientRect(); setI(Math.max(0, Math.min(meses.length - 1, Math.floor((((e.clientX - r.left) / r.width) * W - IZQ) / paso)))); };
  const teclas = (e: KeyboardEvent) => { const m = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0; if (!m) return; e.preventDefault(); setI((k) => Math.max(0, Math.min(meses.length - 1, (k ?? meses.length - 1) + m))); };
  const texto = (k: number) => { const v = s.valores[k]; return v == null ? "Sin datos" : s.ver(v); };
  return (
    <figure className="evo" data-evo={s.id}>
      <figcaption><span className="k">{s.titulo}</span>
        <span className="v">{ult ? s.ver(ult[0]!) : "—"}</span>
        <span className="chico suave">{!ult ? "Sin datos todavía" : <>{nombre(meses[ult[1]])}{ult[1] === enCurso ? " (en curso)" : ""}{dif != null && <> · <span className={"evo-dif " + tono}>{igual ? `igual que ${nombre(meses[ult[1] - 1])}` : `${dif > 0 ? "▲" : "▼"} ${tono === "ok" ? "mejoró" : tono ? "empeoró" : dif > 0 ? "subió" : "bajó"}`}</span>{!igual && <> ({nombre(meses[ult[1] - 1])}: {s.ver(ant!)})</>}</>}</>}</span></figcaption>
      <div className="evo-caja">
        <svg viewBox={`0 0 ${W} ${ALTO}`} role="img" tabIndex={0} aria-label={`${s.titulo}, mes a mes. ${meses.map((m, k) => `${nombre(m)}: ${texto(k)}`).join("; ")}`}
          onPointerMove={apuntar} onPointerDown={apuntar} onPointerLeave={(e) => { if (e.pointerType === "mouse") setI(null); }} onFocus={(e) => { if (e.currentTarget.matches(":focus-visible")) setI(meses.length - 1); }} onBlur={() => setI(null)} onKeyDown={teclas}>
          {[piso, (piso + max) / 2, max].map((v) => <g key={v}><line className="evo-guia" x1={IZQ} x2={W - DER} y1={y(v)} y2={y(v)} /><text className="evo-eje" x={IZQ - 5} y={y(v) + 3.5} textAnchor="end">{eje(v)}</text></g>)}
          {meses.map((m, k) => (meses.length - 1 - k) % 2 === 0 ? <text key={m} className="evo-eje" x={x(k)} y={ALTO - 5} textAnchor="middle">{nombre(m).slice(0, 3)}</text> : null)}
          {i != null && <line className="evo-cruz" x1={x(i)} x2={x(i)} y1={ARR} y2={base} />}
          {!s.linea && s.valores.map((v, k) => v ? <path key={k} className={"evo-barra" + (k === enCurso ? " curso" : "") + (k === i ? " foco" : "")} d={barra(v, k)} /> : null)}
          {s.meta != null && <line className="evo-meta" x1={IZQ} x2={W - DER} y1={y(s.meta)} y2={y(s.meta)} />}
          {s.linea && tramos.map((t) => <polyline key={t[0]} className="evo-linea" points={t.map((k) => `${x(k)},${y(s.valores[k]!)}`).join(" ")} />)}
          {s.linea && enCurso > 0 && s.valores[enCurso] != null && s.valores[enCurso - 1] != null && <line className="evo-linea curso" x1={x(enCurso - 1)} y1={y(s.valores[enCurso - 1]!)} x2={x(enCurso)} y2={y(s.valores[enCurso]!)} />}
          {s.linea && s.valores.map((v, k) => v != null && (k === i || k === enCurso || tramos.some((t) => t[t.length - 1] === k)) ? <circle key={k} className={"evo-punto" + (k === enCurso ? " curso" : "")} cx={x(k)} cy={y(v)} r={4} /> : null)}
        </svg>
        {i != null && <div className="evo-globo" aria-hidden style={{ left: `clamp(56px, ${(x(i) / W) * 100}%, calc(100% - 56px))` }}><b>{texto(i)}</b><small>{nombre(meses[i])} {meses[i].slice(0, 4)}{i === enCurso ? " (en curso)" : ""}</small></div>}
      </div>
      {s.meta != null && <span className="chico suave evo-ref">Línea punteada: meta {pct(s.meta)}</span>}
    </figure>
  );
}

export function Evolucion({ emp, hasta, solo }: { emp: string; hasta?: string; solo?: string[] }) {
  const d = useDatos();
  const l = useMemo(() => evolucion(d, emp, hasta), [d, emp, hasta]);
  const meses = l.map((m) => m.mes), hoy = new Date(), mesHoy = hoy.getFullYear() + "-" + String(hoy.getMonth() + 1).padStart(2, "0"), enCurso = meses.indexOf(mesHoy);
  const h = (x: number) => nf.format(x) + " h";
  const todas: Serie[] = [
    { id: "disponibilidad", titulo: "Disponibilidad", valores: l.map((m) => m.disponibilidad), ver: pct, linea: true, meta: 0.9, sube: "mejor" },
    { id: "fallas", titulo: "Fallas con máquina parada", valores: l.map((m) => m.fallas), ver: (x) => nf0.format(x), sube: "peor" },
    { id: "parada", titulo: "Horas de máquina parada", valores: l.map((m) => m.parada), ver: h, eje: (x) => nf0.format(x), sube: "peor" },
    { id: "mttr", titulo: "Tiempo medio de reparación (MTTR)", valores: l.map((m) => m.mttr), ver: h, eje: (x) => nf0.format(x), sube: "peor" },
    { id: "cumplimiento", titulo: "Cumplimiento del preventivo", valores: l.map((m) => m.cumplimiento), ver: pct, linea: true, meta: 0.9, sube: "mejor" },
    { id: "costo", titulo: "Costo de mantenimiento ($)", valores: l.map((m) => m.costo), ver: pesos, eje: corto, sube: "neutro" },
  ];
  const series = solo ? todas.filter((s) => solo.includes(s.id)) : todas;
  return (
    <section className="panel evolucion">
      <h2>Evolución mes a mes</h2>
      <p className="chico suave" style={{ margin: 0 }}>De {nombre(meses[0])} {meses[0].slice(0, 4)} a {nombre(meses[meses.length - 1])} {meses[meses.length - 1].slice(0, 4)}. El número grande es el último mes completo{enCurso >= 0 ? "; el mes en curso va más claro porque todavía va a cambiar" : ""}.</p>
      <div className="evo-grilla">{series.map((s) => <Grafico key={s.id} s={s} meses={meses} enCurso={enCurso} />)}</div>
      <details className="chico no-imprimir"><summary>Ver los números en una tabla</summary>
        <div className="tabla"><table className="tabla-ind"><thead><tr><th>Mes</th>{series.map((s) => <th key={s.id} className="n">{s.titulo}</th>)}</tr></thead>
          <tbody>{meses.map((m, k) => <tr key={m}><td>{nombre(m)} {m.slice(0, 4)}</td>{series.map((s) => <td key={s.id} className="n">{s.valores[k] == null ? "—" : s.ver(s.valores[k]!)}</td>)}</tr>)}</tbody></table></div></details>
    </section>
  );
}
