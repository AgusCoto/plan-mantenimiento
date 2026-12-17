// Relevamiento y edición de equipos (jefe de mantenimiento), pensado para completar en la máquina con el celular:
// foto de la chapa, ficha con los campos propios del tipo y fotos. El código lo genera la base.
import { useRef, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { useDatos } from "../../datos/store";
import { useTema } from "../../sistema/tema";
import { insertar, actualizar } from "../../datos/cola";
import { falla } from "../../datos/supabase";
import { ArchivoPegable, BotonPegar, Captura, achicarFoto, subir, useZonaPegar, type Medio } from "../../comun/archivos";
import { Campo, avisar } from "../../comun/ui";
import { Ico } from "../../sistema/iconos";
import { Recien } from "./Recien";
import { subirDocumento, subirFotosEquipo } from "../../comun/documentos";
import { ProveedorCampo, proveedorDe, valores as valoresForm } from "../../comun/proveedor";
import type { CampoTipo, Equipo } from "../../datos/tipos";

/** Foto sacada en el momento o elegida de la galería. Son dos campos: «name» (cámara) y «name@galeria». */
function ElegirFoto({ name, vista, texto, ayuda }: { name: string; vista?: boolean; texto: string; ayuda?: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const cam = useRef<HTMLInputElement>(null), gal = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const elegir = (otro: HTMLInputElement | null, f?: File) => { if (f && otro) otro.value = ""; if (f) { setUrl(URL.createObjectURL(f)); setError(null); } };
  // La captura pegada se pone en el campo de la galería, así el formulario la guarda igual que una foto elegida.
  const { zona, pegar } = useZonaPegar((fs) => {
    const f = fs[0]; if (!f || !gal.current) return;
    const dt = new DataTransfer(); dt.items.add(f); gal.current.files = dt.files; elegir(cam.current, f);
  }, setError);
  return (
    <div className="elegir-foto" {...zona}>
      {url ? (vista ? <img src={url} alt={texto} className="elegir-foto-vista" /> : <p className="chico" style={{ margin: 0 }}>✓ Foto elegida</p>)
        : <p style={{ margin: 0 }}>{ayuda ? <span className="chico suave">{ayuda}</span> : <b>{texto}</b>}</p>}
      <div className="botones">
        <label className="boton"><Ico n="camara" />{url ? "Sacar otra" : "Sacar foto"}
          <input ref={cam} type="file" name={name} accept="image/*" capture="environment" hidden onChange={(x) => elegir(gal.current, x.target.files?.[0])} /></label>
        <label className="boton"><Ico n="galeria" />{url ? "Elegir otra de la galería" : "Elegir de la galería"}
          <input ref={gal} type="file" name={name + "@galeria"} accept="image/*" hidden onChange={(x) => elegir(cam.current, x.target.files?.[0])} /></label>
        <BotonPegar pegar={pegar} />
      </div>
      {error && <p className="nota critico" role="alert" style={{ margin: 0 }}>{error}</p>}
      {!url && <p className="chico suave solo-pc" style={{ margin: 0 }}>O pegá una captura de pantalla con Ctrl+V.</p>}
    </div>
  );
}
/** La foto elegida en ElegirFoto (de la cámara o de la galería). */
const fotoDe = (f: FormData, name: string) => [f.get(name), f.get(name + "@galeria")].find((x): x is File => x instanceof File && x.size > 0);

function CampoPropio({ c, valor }: { c: CampoTipo; valor: unknown }) {
  const nombre = "campo:" + c.clave, req = !!c.obligatorio;
  const et = c.etiqueta + (c.unidad ? ` (${c.unidad})` : "") + (req ? " *" : "");
  if (c.tipo === "numero") return <Campo label={et}><input type="text" name={nombre} required={req} defaultValue={valor != null ? String(valor).replace(".", ",") : ""} inputMode="decimal" pattern="-?[0-9]+([,.][0-9]+)?" title="Un número, por ejemplo 1,5" /></Campo>;
  if (c.tipo === "fecha") return <Campo label={et}><input type="date" name={nombre} required={req} defaultValue={(valor as string) || ""} /></Campo>;
  if (c.tipo === "lista") return <Campo label={et}><select name={nombre} required={req} defaultValue={(valor as string) || ""}><option value="">Elegí…</option>{(c.opciones || []).map((o) => <option key={o}>{o}</option>)}</select></Campo>;
  if (c.tipo === "foto") return <div className="campo"><span>{et}</span><ElegirFoto name={"foto:" + c.clave} texto={valor ? "Ya tiene foto: sacá o elegí otra para reemplazarla" : "Sacá la foto o elegila de la galería"} /></div>;
  return <Campo label={et}><input type="text" name={nombre} required={req} defaultValue={(valor as string) || ""} /></Campo>;
}

export function FormEquipo() {
  const { id } = useParams();
  const d = useDatos(), tema = useTema(), nav = useNavigate();
  const e = id ? d.equipo(id) : undefined;
  const [tipo, setTipo] = useState(e?.tipo || "");
  const [fotos, setFotos] = useState<Medio[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [creado, setCreado] = useState<Equipo | null>(null);
  if (id && !e) return <p className="vacio">No existe el equipo.</p>;
  if (creado) return <Recien e={creado} otro={() => { setCreado(null); setFotos([]); setTipo(""); }} />;
  const campos = d.tipos_equipo.find((t) => t.sigla === tipo)?.campos || [];

  async function guardar(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget), v = (k: string) => String(f.get(k) || "").trim();
    setOcupado(true); setError(null);
    try {
      const valores: Record<string, unknown> = { ...(e?.campos || {}) };
      for (const c of campos) {
        if (c.tipo === "foto") continue;
        const x = v("campo:" + c.clave);
        valores[c.clave] = c.tipo === "numero" ? (x === "" ? null : Number(x.replace(",", "."))) : x || null;
      }
      const fila: Record<string, unknown> = {
        nombre: v("nombre"), marca: v("marca") || null, modelo: v("modelo") || null, serie: v("serie") || null, potencia: v("potencia") || null,
        tension: v("tension") || null, proveedor_id: await proveedorDe(valoresForm(f), "proveedor", d), planos: v("planos") || null, criticidad: v("criticidad") || "media",
        notas: v("notas") || null, campos: valores,
      };
      // Datos para los indicadores: solo si se cargaron o si la base ya tiene esas columnas (migración de indicadores)
      const conKpi = e ? e.horas_semana !== undefined : d.equipos.some((x) => x.horas_semana !== undefined);
      if (v("horas_semana") || conKpi) fila.horas_semana = v("horas_semana") ? Number(v("horas_semana").replace(",", ".")) : null;
      if (v("valor_reposicion") || conKpi) fila.valor_reposicion = v("valor_reposicion") ? Number(v("valor_reposicion").replace(/\./g, "").replace(",", ".")) : null;
      let eq: Equipo;
      if (e) eq = await actualizar("equipos", e.id, fila) as Equipo;
      else {
        if (!tipo) throw falla("Elegí el tipo de equipo.");
        Object.assign(fila, { tipo, empresa_duena_id: v("duena"), empresa_ubicacion_id: v("ubicacion_empresa") || v("duena"), area_id: v("area") || null, ubicacion: v("ubicacion") || null, codigo: "", numero: 0 });
        eq = await insertar("equipos", fila) as Equipo;
      }
      // Fotos: chapa, campos de tipo foto y fotos generales → documentos del equipo
      const docs: { categoria: string; nombre: string; archivo: File }[] = [];
      const fc = fotoDe(f, "chapa"); if (fc) docs.push({ categoria: "chapa", nombre: "Foto de la chapa", archivo: fc });
      const camposFoto: Record<string, string> = {};
      for (const c of campos.filter((c) => c.tipo === "foto")) { const x = fotoDe(f, "foto:" + c.clave); if (x) docs.push({ categoria: "foto", nombre: c.etiqueta, archivo: x }); }
      for (const doc of docs) {
        const blob = await achicarFoto(doc.archivo);
        const ruta = await subir("documentos", `${eq.id}/${crypto.randomUUID()}.jpg`, blob, "image/jpeg");
        await insertar("documentos", { equipo_id: eq.id, categoria: doc.categoria, nombre: doc.nombre, bucket: "documentos", ruta, mime: "image/jpeg", bytes: blob.size });
        const campo = campos.find((c) => c.tipo === "foto" && c.etiqueta === doc.nombre);
        if (campo) camposFoto[campo.clave] = ruta;
      }
      await subirFotosEquipo(eq.id, fotos, null);
      if (Object.keys(camposFoto).length) eq = await actualizar("equipos", eq.id, { campos: { ...valores, ...camposFoto } }) as Equipo;
      // Manuales y otros documentos (PDF, planos, PLC…)
      const max = Number(d.conf("documento_max_mb", 25));
      for (const x of f.getAll("manuales")) if (x instanceof File && x.size) await subirDocumento(eq.id, x, "manual", null, max);
      for (const x of f.getAll("otros_docs")) if (x instanceof File && x.size) await subirDocumento(eq.id, x, /\.(dwg|dxf)$/i.test(x.name) ? "plano" : "otro", null, max);
      await d.recargar("equipos", "documentos", "registro_cambios");
      if (e) { avisar("Ficha guardada"); nav("/equipos/" + eq.id); } else { setCreado(eq); window.scrollTo(0, 0); }
    } catch (x) { setError((x as { msg?: string }).msg || "No se pudo guardar."); setOcupado(false); return; }
    setOcupado(false);
  }

  const empresas = d.empresas.filter((x) => x.activa);
  return (
    <>
      <div className="encabezado"><div><h1>{e ? "Editar " + e.codigo : tema.t("relevamiento") + " de un equipo"}</h1>
        <p>{e ? e.nombre : "Completá la ficha en la máquina. El código (empresa dueña, tipo y número) se genera solo y no se edita."}</p></div></div>
      <form className="form" onSubmit={guardar}>
        {!e && <section className="panel form">
          <h2 style={{ margin: 0 }}>Foto de la {tema.t("chapa").toLowerCase()}</h2>
          <ElegirFoto name="chapa" vista texto={`Foto de la ${tema.t("chapa").toLowerCase()}`} ayuda="Sirve para completar marca, modelo, serie, potencia y tensión. Sacala en el momento o elegila de la galería." />
        </section>}
        <section className="panel form">
          <h2 style={{ margin: 0 }}>Ficha</h2>
          {!e && <div className="fila">
            <Campo label="Tipo de equipo *"><select name="tipo" required value={tipo} onChange={(x) => setTipo(x.target.value)}><option value="">Elegí…</option>{d.tipos_equipo.filter((t) => t.activo).map((t) => <option key={t.sigla} value={t.sigla}>{t.sigla} · {t.nombre}</option>)}</select></Campo>
            <Campo label="Empresa dueña *" ayuda="No cambia aunque el equipo se preste"><select name="duena" required defaultValue=""><option value="">Elegí…</option>{empresas.map((x) => <option key={x.id} value={x.id}>{x.sigla} · {x.nombre}</option>)}</select></Campo>
          </div>}
          <Campo label="Nombre *"><input type="text" name="nombre" required defaultValue={e?.nombre} placeholder="Ej.: Apilador eléctrico 1,5 t" /></Campo>
          <div className="fila">
            <Campo label="Marca"><input type="text" name="marca" defaultValue={e?.marca || ""} /></Campo>
            <Campo label="Modelo"><input type="text" name="modelo" defaultValue={e?.modelo || ""} /></Campo>
            <Campo label="N.º de serie"><input type="text" name="serie" defaultValue={e?.serie || ""} /></Campo>
          </div>
          <div className="fila">
            <Campo label="Potencia"><input type="text" name="potencia" defaultValue={e?.potencia || ""} placeholder="Ej.: 22 kW" /></Campo>
            <Campo label="Tensión"><input type="text" name="tension" defaultValue={e?.tension || ""} placeholder="Ej.: 380 V" /></Campo>
            <Campo label="Criticidad"><select name="criticidad" defaultValue={e?.criticidad || "media"}><option value="alta">Alta</option><option value="media">Media</option><option value="baja">Baja</option></select></Campo>
          </div>
          <div className="fila">
            <ProveedorCampo name="proveedor" label={tema.t("proveedor")} valor={e?.proveedor_id} vacio="Sin indicar" />
            <Campo label="Planos" ayuda="Dónde están o un enlace"><input type="text" name="planos" defaultValue={e?.planos || ""} /></Campo>
          </div>
          <div className="fila">
            <Campo label="Horas de operación por semana" ayuda={`Para los indicadores (disponibilidad, MTBF). Vacío: ${d.conf("kpi_horas_semana", 40)} h, el valor general`}><input type="text" name="horas_semana" inputMode="decimal" pattern="[0-9]+([,.][0-9]+)?" title="Horas por semana, de 0 a 168" defaultValue={e?.horas_semana != null ? String(e.horas_semana).replace(".", ",") : ""} placeholder={"Ej.: 45 (un turno) · 168 (todo el día)"} /></Campo>
            <Campo label="Valor de reposición ($)" ayuda="Cuánto costaría comprarlo nuevo. Para el indicador de costo sobre valor de reposición"><input type="text" name="valor_reposicion" inputMode="decimal" pattern="[0-9.]+(,[0-9]{1,2})?" title="Un monto, por ejemplo 2.500.000" defaultValue={e?.valor_reposicion != null ? String(e.valor_reposicion).replace(".", ",") : ""} placeholder="Ej.: 2.500.000" /></Campo>
          </div>
          {campos.length > 0 && <div className="fila">{campos.map((c) => <CampoPropio key={c.clave} c={c} valor={e?.campos?.[c.clave]} />)}</div>}
          <Campo label="Notas"><textarea name="notas" defaultValue={e?.notas || ""} style={{ minHeight: 60 }} /></Campo>
        </section>
        {!e && <section className="panel form">
          <h2 style={{ margin: 0 }}>Ubicación</h2>
          <div className="fila">
            <Campo label="Empresa donde está" ayuda="Si es la misma que la dueña, dejalo así"><select name="ubicacion_empresa" defaultValue=""><option value="">La empresa dueña</option>{empresas.map((x) => <option key={x.id} value={x.id}>{x.sigla} · {x.nombre}</option>)}</select></Campo>
            <Campo label="Área"><select name="area" defaultValue=""><option value="">Sin indicar</option>{d.areas.filter((a) => a.activa).map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}</select></Campo>
          </div>
          <Campo label="Lugar"><input type="text" name="ubicacion" placeholder="Ej.: Nave 1, sector inyección" /></Campo>
          <p className="chico suave">Después del alta, la ubicación se cambia con un movimiento (reubicación o préstamo), así queda registrado.</p>
        </section>}
        <section className="panel form">
          <h2 style={{ margin: 0 }}>Manual y documentos</h2>
          <div className="fila">
            <Campo label="Manual del fabricante (PDF)" ayuda="Podés elegir varios archivos"><ArchivoPegable name="manuales" accept=".pdf,application/pdf,image/*" multiple /></Campo>
            <Campo label="Planos, programas de PLC u otros"><input type="file" name="otros_docs" multiple /></Campo>
          </div>
          <Captura medios={fotos} setMedios={setFotos} video={false} compacto titulo={`Fotos del equipo (opcional${fotos.length ? ` · ${fotos.length} elegida${fotos.length > 1 ? "s" : ""}` : ""})`} />
          <p className="chico suave" style={{ margin: 0 }}>Sacá o elegí todas las que quieras: se van sumando, no se reemplazan.</p>
          <p className="chico suave" style={{ margin: 0 }}>Después se suman más desde la ficha del equipo («Cargar manual») o desde Menú → Manuales. Los ve solo el personal de mantenimiento.</p>
        </section>
        {error && <p className="nota critico" role="alert">{error}</p>}
        <div className="botones"><button className="boton pri grande" type="submit" disabled={ocupado}>{ocupado ? "Guardando…" : e ? "Guardar ficha" : "Dar de alta"}</button></div>
      </form>
    </>
  );
}
