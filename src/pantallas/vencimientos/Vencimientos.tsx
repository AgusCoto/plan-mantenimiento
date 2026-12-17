// Vencimientos legales y de seguridad: matafuegos, medición de puesta a tierra (Res. SRT 900/15),
// recipientes a presión, ascensores, habilitaciones, garantías, seguros. Aviso previo y certificado cargado.
import { useState } from "react";
import { Link } from "react-router-dom";
import { useDatos } from "../../datos/store";
import { useSesion } from "../../datos/sesion";
import { actualizar, insertar, subirArchivo } from "../../datos/cola";
import { Campo, Codigo, Pastilla, Ventana, abrir, avisar, confirmar, type ColorEstado } from "../../comun/ui";
import { fd, hoy, parseD, ymd } from "../../comun/formato";
import { hayGestion } from "../../comun/pasos";
import { ArchivoPegable, urlFirmada } from "../../comun/archivos";
import { ProveedorCampo, proveedorDe } from "../../comun/proveedor";
import { Ico } from "../../sistema/iconos";
import type { Vencimiento } from "../../datos/tipos";

export const CATEGORIAS_VENC: Record<string, string> = {
  matafuegos: "Matafuegos", puesta_tierra: "Puesta a tierra (Res. SRT 900/15)", recipiente_presion: "Recipientes a presión / calderas", ascensor: "Ascensores y montacargas",
  electrico: "Instalación eléctrica", habilitacion: "Habilitaciones y permisos", garantia: "Garantía", seguro: "Seguro", otro: "Otro",
};
const diasHasta = (f: string) => Math.round((parseD(f)!.getTime() - parseD(hoy())!.getTime()) / 864e5);
export function estadoVenc(v: Vencimiento): [string, ColorEstado, number] {
  const n = diasHasta(v.vence);
  if (n < 0) return [`Vencido hace ${-n} día${n === -1 ? "" : "s"}`, "critico", 0];
  if (n === 0) return ["Vence hoy", "critico", 0];
  if (n <= v.aviso_dias) return [`Vence en ${n} día${n === 1 ? "" : "s"}`, "alerta", 1];
  return ["Al día", "ok", 2];
}
const sumarMeses = (f: string, m: number) => { const d = parseD(f)!; const x = new Date(d); x.setMonth(x.getMonth() + m); if (x.getDate() !== d.getDate()) x.setDate(0); return ymd(x); };

async function subirCertificado(id: string, f: File | undefined) {
  if (!f) return null;
  if (f.size > 25 * 1048576) throw { msg: "El certificado pesa más de 25 MB." };
  const ruta = `vencimientos/${id}/${Date.now()}-${f.name.replace(/[^\w.-]+/g, "_").slice(-80)}`;
  await subirArchivo("documentos", ruta, f, f.type || "application/octet-stream");
  return ruta;
}
const archivoDe = (f: HTMLFormElement) => (f.querySelector("input[type=file]") as HTMLInputElement | null)?.files?.[0];

function FormVencimiento({ v }: { v?: Vencimiento }) {
  const d = useDatos();
  const [emp, setEmp] = useState(v?.empresa_id || d.empresas[0]?.id || "");
  return (
    <Ventana titulo={v ? "Editar vencimiento" : "Nuevo vencimiento"} onSubmit={async (x, f) => {
      const id = v?.id || crypto.randomUUID();
      const cert = await subirCertificado(id, archivoDe(f));
      const fila = { empresa_id: emp, equipo_id: x.equipo || null, categoria: x.categoria, descripcion: x.descripcion, vence: x.vence, aviso_dias: Math.max(0, Math.round(Number(x.aviso) || 0)),
        frecuencia_meses: x.frecuencia ? Math.round(Number(x.frecuencia)) : null, ultima_fecha: x.ultima_fecha || null, proveedor_id: await proveedorDe(x, "proveedor", d), notas: x.notas || null,
        ...(cert ? { certificado_ruta: cert } : {}) };
      if (v) await actualizar("vencimientos", v.id, fila); else await insertar("vencimientos", { ...fila, id });
      await d.recargar("vencimientos"); avisar("Vencimiento guardado");
    }}>
      <div className="fila">
        <Campo label="Empresa *"><select value={emp} onChange={(e) => setEmp(e.target.value)} aria-label="Empresa">{d.empresas.map((e) => <option key={e.id} value={e.id}>{e.sigla} · {e.nombre}</option>)}</select></Campo>
        <Campo label="Tipo *"><select name="categoria" required defaultValue={v?.categoria || "matafuegos"}>{Object.entries(CATEGORIAS_VENC).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></Campo>
      </div>
      <Campo label="Qué vence *"><input type="text" name="descripcion" required minLength={2} defaultValue={v?.descripcion} placeholder="Ej.: Recarga anual de matafuegos de la planta 1" /></Campo>
      <Campo label="Equipo (opcional)"><select name="equipo" defaultValue={v?.equipo_id || ""}><option value="">De toda la planta</option>
        {d.equipos.filter((e) => e.estado !== "baja" && (e.empresa_duena_id === emp || e.empresa_ubicacion_id === emp)).map((e) => <option key={e.id} value={e.id}>{e.codigo} · {e.nombre}</option>)}</select></Campo>
      <div className="fila">
        <Campo label="Vence *"><input type="date" name="vence" required defaultValue={v?.vence || ""} /></Campo>
        <Campo label="Avisar (días antes)"><input type="text" name="aviso" inputMode="numeric" defaultValue={v?.aviso_dias ?? 30} /></Campo>
        <Campo label="Se renueva cada (meses)" ayuda="Para calcular el próximo"><input type="text" name="frecuencia" inputMode="numeric" defaultValue={v?.frecuencia_meses ?? 12} /></Campo>
      </div>
      <div className="fila">
        <Campo label="Última vez que se hizo"><input type="date" name="ultima_fecha" max={hoy()} defaultValue={v?.ultima_fecha || ""} /></Campo>
        <Campo label="Certificado (PDF o foto)"><ArchivoPegable accept=".pdf,image/*" /></Campo>
      </div>
      <ProveedorCampo name="proveedor" label="Quién lo hace" valor={v?.proveedor_id} vacio="Sin indicar" />
      <Campo label="Notas"><input type="text" name="notas" defaultValue={v?.notas || ""} /></Campo>
    </Ventana>
  );
}
function Renovar({ v }: { v: Vencimiento }) {
  const d = useDatos();
  const [hecho, setHecho] = useState(hoy());
  return (
    <Ventana titulo={"Renovar · " + v.descripcion} ok="Registrar renovación" onSubmit={async (x, f) => {
      const cert = await subirCertificado(v.id, archivoDe(f));
      await actualizar("vencimientos", v.id, { ultima_fecha: hecho, vence: x.vence, ...(cert ? { certificado_ruta: cert } : {}) });
      await d.recargar("vencimientos"); avisar("Renovación registrada");
    }}>
      <div className="fila">
        <Campo label="Se hizo el *"><input type="date" required max={hoy()} value={hecho} onChange={(e) => setHecho(e.target.value)} aria-label="Fecha de la renovación" /></Campo>
        <Campo label="Nuevo vencimiento *"><input type="date" name="vence" required key={hecho} defaultValue={v.frecuencia_meses ? sumarMeses(hecho, v.frecuencia_meses) : ""} /></Campo>
      </div>
      <Campo label="Certificado nuevo (PDF o foto)" ayuda="El anterior queda en el historial de cambios"><ArchivoPegable accept=".pdf,image/*" /></Campo>
    </Ventana>
  );
}
export async function abrirCertificado(ruta: string) {
  const w = window.open("about:blank", "_blank");
  const u = await urlFirmada("documentos", ruta);
  if (u && w) w.location.href = u; else { w?.close(); avisar("No se pudo abrir el certificado."); }
}

export function ListaVencimientos({ items }: { items: Vencimiento[] }) {
  const d = useDatos(), s = useSesion();
  const jefe = s.usuario!.perfil === "jefe", verCert = ["jefe", "encargado", "tecnico"].includes(s.usuario!.perfil);
  const l = [...items].sort((a, b) => estadoVenc(a)[2] - estadoVenc(b)[2] || a.vence.localeCompare(b.vence));
  if (!l.length) return <p className="vacio">Sin vencimientos.</p>;
  return <div className="lista">{l.map((v) => { const [t, c] = estadoVenc(v), e = d.equipo(v.equipo_id); return (
    <div key={v.id} className="item"><div className="cuerpo-item"><div className="t">{v.descripcion}</div>
      <div className="meta"><span>{CATEGORIAS_VENC[v.categoria] || v.categoria}</span><span>{d.empresa(v.empresa_id)?.sigla}</span>{e && <Link to={"/equipos/" + e.id}><Codigo>{e.codigo}</Codigo></Link>}
        <span>Vence {fd(v.vence)}</span>{v.ultima_fecha && <span>Último: {fd(v.ultima_fecha)}</span>}{v.proveedor_id && <span>{d.proveedores.find((p) => p.id === v.proveedor_id)?.nombre}</span>}</div></div>
      <div className="botones" style={{ alignItems: "center", justifyContent: "flex-end", flexWrap: "wrap" }}><Pastilla c={c}>{t}</Pastilla>
        {verCert && v.certificado_ruta && <button className="boton chico" onClick={() => abrirCertificado(v.certificado_ruta!)}>Certificado</button>}
        {jefe && <button className="boton chico pri" onClick={() => abrir(<Renovar v={v} />)}>Renovar</button>}
        {jefe && <button className="boton chico" onClick={() => abrir(<FormVencimiento v={v} />)}>Editar</button>}
        {jefe && <button className="boton chico" onClick={() => confirmar("Quitar el vencimiento", <>«{v.descripcion}» deja de avisarse. Queda en el historial.</>, "Quitar",
          async () => { await actualizar("vencimientos", v.id, { activo: false }); await d.recargar("vencimientos"); })}>Quitar</button>}
      </div></div>); })}</div>;
}

export function Vencimientos() {
  const d = useDatos(), s = useSesion();
  const jefe = s.usuario!.perfil === "jefe";
  const [emp, setEmp] = useState(""); const [cat, setCat] = useState("");
  if (!hayGestion(d)) return <><h1>Vencimientos</h1><p className="nota">Falta correr la migración <code>20261130000100_gestion.sql</code> en Supabase.</p></>;
  const activos = d.vencimientos.filter((v) => v.activo);
  const l = activos.filter((v) => (!emp || v.empresa_id === emp) && (!cat || v.categoria === cat));
  const n = (k: number) => activos.filter((v) => estadoVenc(v)[2] === k).length;
  return (
    <>
      <div className="encabezado"><div><h1>Vencimientos legales y de seguridad</h1><p>Matafuegos, puesta a tierra, recipientes a presión, ascensores, habilitaciones, garantías. Avisa antes de que venzan (y cada semana mientras sigan pendientes).</p></div><span className="sp" />
        {jefe && <button className="boton pri" onClick={() => abrir(<FormVencimiento />)}><Ico n="mas" />Vencimiento</button>}</div>
      <div className="kpis">
        <div className={"kpi " + (n(0) ? "critico" : "ok")}><span className="v">{n(0)}</span><span className="k">Vencidos</span></div>
        <div className={"kpi " + (n(1) ? "alerta" : "")}><span className="v">{n(1)}</span><span className="k">Por vencer</span></div>
        <div className="kpi"><span className="v">{n(2)}</span><span className="k">Al día</span></div>
      </div>
      <div className="filtros">
        <select value={emp} onChange={(e) => setEmp(e.target.value)} aria-label="Empresa"><option value="">Todas las empresas</option>{d.empresas.map((e) => <option key={e.id} value={e.id}>{e.sigla} · {e.nombre}</option>)}</select>
        <select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Tipo"><option value="">Todos los tipos</option>{Object.entries(CATEGORIAS_VENC).map(([k, x]) => <option key={k} value={k}>{x}</option>)}</select>
      </div>
      <section className="panel">{activos.length ? <ListaVencimientos items={l} /> : <p className="vacio">{jefe ? "Todavía no hay vencimientos. Empezá por los legales: matafuegos y medición de puesta a tierra." : "Todavía no hay vencimientos cargados."}</p>}</section>
    </>
  );
}
