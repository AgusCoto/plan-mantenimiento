// Fotos, videos y documentos en Supabase Storage (privados: se ven con enlaces temporales).
import { useEffect, useId, useRef, useState } from "react";
import { sb, falla, mensajeError } from "../datos/supabase";
import { Ventana, abrir } from "./ui";
import { Ico } from "../sistema/iconos";
import { useDatos } from "../datos/store";
import { archivoPendiente, insertar, subirArchivo } from "../datos/cola";
import type { Adjunto } from "../datos/tipos";

/** Achica la foto en el celular antes de subirla (1600 px de lado mayor, JPEG 82 %). */
export async function achicarFoto(file: Blob): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas"); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    return (await new Promise<Blob | null>((r) => c.toBlob(r, "image/jpeg", 0.82))) || file;
  } catch { return file; }
}
/** MP4 y MOV del iPhone (algunos celulares no informan el tipo: se deduce de la extensión). */
export function tipoVideo(f: File): string | null {
  const t = (f.type || "").toLowerCase();
  if (["video/mp4", "video/quicktime", "video/webm"].includes(t)) return t;
  if (/\.mov$/i.test(f.name)) return "video/quicktime";
  if (/\.(mp4|m4v)$/i.test(f.name)) return "video/mp4";
  if (/\.webm$/i.test(f.name)) return "video/webm";
  return null;
}
/** Duración de un video en segundos (se controla en el celular antes de subirlo). */
export function duracionVideo(f: Blob): Promise<number | null> {
  return new Promise((res) => {
    const v = document.createElement("video"); v.preload = "metadata";
    const u = URL.createObjectURL(f);
    v.onloadedmetadata = () => { URL.revokeObjectURL(u); res(isFinite(v.duration) ? v.duration : null); };
    v.onerror = () => { URL.revokeObjectURL(u); res(null); };
    v.src = u;
  });
}
/** Sube un archivo por la cola de envíos: sin señal queda guardado en el celular y se sube después. */
export async function subir(bucket: string, ruta: string, blob: Blob, tipo?: string) {
  // Sin reemplazar: cada archivo tiene una ruta única (y nadie tiene permiso para pisar archivos ajenos)
  try { return await subirArchivo(bucket, ruta, blob, tipo); }
  catch (e) { throw falla("No se pudo subir el archivo: " + ((e as { msg?: string }).msg || mensajeError(e))); }
}

const cache = new Map<string, { url: string; vence: number }>();
export async function urlFirmada(bucket: string, ruta: string): Promise<string | null> {
  if (ruta.startsWith("data:")) return ruta;  // fotos migradas de W-Main
  const k = bucket + "/" + ruta, c = cache.get(k);
  if (c && c.vence > Date.now()) return c.url;
  const local = await archivoPendiente(bucket, ruta);   // todavía en el celular, sin subir
  if (local) { const u = URL.createObjectURL(local); cache.set(k, { url: u, vence: Date.now() + 10 * 60 * 1000 }); return u; }
  const { data, error } = await sb().storage.from(bucket).createSignedUrl(ruta, 3600);
  if (error || !data) return null;
  cache.set(k, { url: data.signedUrl, vence: Date.now() + 50 * 60 * 1000 });
  return data.signedUrl;
}
export function useUrl(bucket: string | null | undefined, ruta: string | null | undefined) {
  const [u, setU] = useState<string | null>(null);
  useEffect(() => { let vivo = true; if (bucket && ruta) urlFirmada(bucket, ruta).then((x) => vivo && setU(x)); return () => { vivo = false; }; }, [bucket, ruta]);
  return u;
}
function Medio({ a, alt }: { a: Adjunto; alt: string }) {
  const u = useUrl(a.bucket, a.ruta);
  if (!u) return <div className="ph">Cargando…</div>;
  if (a.tipo === "video") return (
    <span style={{ display: "inline-flex", flexDirection: "column", gap: 2 }}>
      <video src={u} controls preload="metadata" playsInline aria-label={alt} />
      {(a.mime || "").includes("quicktime") && <a className="chico" href={u} target="_blank" rel="noopener">¿No se ve? Descargar el video</a>}
    </span>);
  return <img src={u} alt={alt} loading="lazy" onClick={() => abrir(<Ventana titulo={alt}><img src={u} alt={alt} style={{ maxWidth: "100%", borderRadius: "var(--r-m)" }} /></Ventana>)} />;
}
export function Medios({ adjuntos, alt = "Foto adjunta" }: { adjuntos: Adjunto[]; alt?: string }) {
  if (!adjuntos.length) return <p className="suave chico">Sin fotos ni videos.</p>;
  return <div className="medios">{adjuntos.map((a) => <Medio key={a.id} a={a} alt={(a.momento === "antes" ? "Antes: " : a.momento === "despues" ? "Después: " : "") + alt} />)}</div>;
}

/* ---------- Fotos y videos para reportes y fichas ---------- */
export interface Medio { id: string; blob: Blob; tipo: "foto" | "video"; mime: string; segundos: number | null; vista: string; huella?: string }
/** Huella del archivo para reconocer la misma foto elegida dos veces. */
async function huellaDe(b: Blob): Promise<string> {
  try { return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", await b.arrayBuffer())), (x) => x.toString(16).padStart(2, "0")).join(""); }
  catch { return `${b.size}:${b.type}`; }
}

/** Prepara un archivo elegido en el celular: achica la foto; controla duración y peso del video. */
export async function prepararMedio(f: File, maxSeg: number, maxMb: number): Promise<Medio> {
  const id = crypto.randomUUID();
  const tv = tipoVideo(f);
  if (tv) {
    if (f.size > maxMb * 1048576) throw falla(`El video pesa más de ${maxMb} MB. Grabá uno más corto.`);
    const s = await duracionVideo(f);
    if (s != null && s > maxSeg + 0.5) throw falla(`El video dura ${Math.round(s)} s: el máximo es ${maxSeg} s.`);
    return { id, blob: f, tipo: "video", mime: tv, segundos: s, vista: URL.createObjectURL(f) };
  }
  if (!f.type.startsWith("image/") && !/\.(jpe?g|png|heic|webp)$/i.test(f.name)) throw falla("Ese archivo no es una foto ni un video.");
  const b = await achicarFoto(f);
  return { id, blob: b, tipo: "foto", mime: b.type || "image/jpeg", segundos: null, vista: URL.createObjectURL(b) };
}
const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm" };
/** Sube las fotos y videos y los asocia al registro (reporte, ficha, costo o movimiento). */
export async function subirAdjuntos(usuarioId: string, tabla: string, registroId: string, medios: Medio[], momento: "antes" | "despues" | null = null) {
  for (const m of medios) {
    const ruta = await subir("adjuntos", `${usuarioId}/${m.id}.${EXT[m.mime] || "bin"}`, m.blob, m.mime);
    await insertar("adjuntos", { id: m.id, tabla, registro_id: registroId, bucket: "adjuntos", ruta, tipo: m.tipo, momento, mime: m.mime, bytes: m.blob.size, segundos: m.segundos });
  }
}


// ── Pegar una captura de pantalla (en la computadora) ──
// Cada lugar que pide fotos se anota como «zona de pegado». Ctrl+V pega en la zona donde se hizo clic;
// si no se hizo clic en ninguna y la pantalla tiene una sola, pega ahí.
const zonas = new Map<string, (fs: File[]) => void>();
let zonaActiva: string | null = null, escuchando = false;
const editable = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || (el instanceof HTMLInputElement && !["file", "checkbox", "radio", "button", "submit"].includes(el.type)) || el instanceof HTMLTextAreaElement);
/** Las imágenes del portapapeles en un evento de pegar o de soltar. */
export function imagenesDe(dt: DataTransfer | null): File[] {
  if (!dt) return [];
  const fs = Array.from(dt.files || []).filter((f) => f.type.startsWith("image/"));
  if (fs.length) return fs;
  return Array.from(dt.items || []).filter((i) => i.kind === "file" && i.type.startsWith("image/")).map((i) => i.getAsFile()).filter((f): f is File => !!f);
}
const nombrar = (fs: File[]) => fs.map((f, i) => f.name && f.name !== "image.png" ? f : new File([f], `captura-${Date.now()}${i ? "-" + i : ""}.${(f.type.split("/")[1] || "png").replace("jpeg", "jpg")}`, { type: f.type || "image/png" }));
function alPegar(e: ClipboardEvent) {
  const fs = imagenesDe(e.clipboardData);
  if (!fs.length) return;
  const dentro = (e.target instanceof Element ? e.target.closest<HTMLElement>("[data-zona-pegar]") : null)?.dataset.zonaPegar;
  if (!dentro && editable(e.target)) return;
  const id = dentro || (zonaActiva && zonas.has(zonaActiva) ? zonaActiva : zonas.size === 1 ? [...zonas.keys()][0] : null);
  if (!id) return;
  e.preventDefault();
  zonas.get(id)!(nombrar(fs));
}
/** Lee una imagen del portapapeles con el botón «Pegar captura». Devuelve null si el navegador no deja. */
export async function leerPortapapeles(): Promise<File[] | null> {
  if (!navigator.clipboard?.read) return null;
  try {
    const out: File[] = [];
    for (const it of await navigator.clipboard.read()) {
      const t = it.types.find((x) => x.startsWith("image/"));
      if (t) out.push(new File([await it.getType(t)], "image.png", { type: t }));
    }
    return nombrar(out);
  } catch { return null; }
}
/** Anota la zona: devuelve los atributos para el contenedor y la acción del botón «Pegar captura». */
export function useZonaPegar(alRecibir: (fs: File[]) => void, avisar: (m: string | null) => void) {
  const id = useId(), fn = useRef(alRecibir); fn.current = alRecibir;
  useEffect(() => {
    zonas.set(id, (fs) => fn.current(fs));
    if (!escuchando) { escuchando = true; document.addEventListener("paste", alPegar); }
    return () => { zonas.delete(id); if (zonaActiva === id) zonaActiva = null; };
  }, [id]);
  async function pegar() {
    zonaActiva = id;
    const fs = await leerPortapapeles();
    if (fs?.length) { avisar(null); fn.current(fs); }
    else avisar(fs ? "No hay ninguna imagen copiada. Sacá la captura (Impr Pant, Win+Shift+S o Cmd+Ctrl+Shift+4) y volvé a tocar «Pegar captura»." : "Tu navegador no deja leer el portapapeles desde el botón: apretá Ctrl+V (Cmd+V en Mac) acá mismo.");
  }
  return { zona: { "data-zona-pegar": id, onPointerDown: () => { zonaActiva = id; } }, pegar };
}
/** Botón «Pegar captura»: solo se ve en la computadora (mouse). */
export function BotonPegar({ pegar, chico }: { pegar: () => void; chico?: boolean }) {
  return <button type="button" className={"boton solo-pc" + (chico ? " chico" : "")} onClick={pegar} title="Pegá una captura de pantalla (también con Ctrl+V)"><Ico n="pegar" />Pegar captura</button>;
}
/** Campo de archivo común que además acepta una captura pegada (la suma a los archivos elegidos). */
export function ArchivoPegable(props: React.InputHTMLAttributes<HTMLInputElement>) {
  const ref = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null), [pegadas, setPegadas] = useState(0);
  const { zona, pegar } = useZonaPegar((fs) => {
    const el = ref.current; if (!el) return;
    const dt = new DataTransfer();
    if (props.multiple) for (const f of Array.from(el.files || [])) dt.items.add(f);
    for (const f of props.multiple ? fs : fs.slice(0, 1)) dt.items.add(f);
    el.files = dt.files; setError(null); setPegadas(props.multiple ? (n) => n + fs.length : 1);
  }, setError);
  return (
    <div className="archivo-pegable" {...zona}>
      <div className="botones"><input ref={ref} type="file" {...props} onChange={(e) => { setPegadas(0); props.onChange?.(e); }} /><BotonPegar pegar={pegar} chico /></div>
      {pegadas > 0 && <span className="chico">✓ {pegadas === 1 ? "Captura pegada" : `${pegadas} capturas pegadas`}</span>}
      {error && <span className="chico critico" role="alert">{error}</span>}
    </div>
  );
}

/** Botones para sacar fotos o grabar videos, con miniaturas y quitar. */
/** Foto ya subida con la que se compara para no cargar dos veces la misma (mismo peso después de achicarla). */
export interface YaCargada { bytes: number | null; donde: string }
export function Captura({ medios, setMedios, video = true, titulo, compacto, otros = [], yaCargadas = [] }: {
  medios: Medio[]; setMedios: (m: Medio[]) => void; video?: boolean; titulo?: string; compacto?: boolean;
  /** Fotos elegidas en otro recuadro del mismo formulario (p. ej. «antes» cuando este es «después»), con su nombre. */
  otros?: { medios: Medio[]; donde: string }[];
  /** Fotos que ya están subidas (en el reporte o en fichas anteriores). */
  yaCargadas?: YaCargada[];
}) {
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const d = useDatos();
  const maxSeg = Number(d.conf("video_max_segundos", 60)), maxMb = Number(d.conf("video_max_mb", 50));
  async function elegir(fs: FileList | File[] | null) {
    if (!fs?.length) return;
    setOcupado(true); setError(null);
    const nuevos: Medio[] = [];
    for (const f of Array.from(fs)) {
      try {
        const m = await prepararMedio(f, maxSeg, maxMb);
        m.huella = await huellaDe(m.blob);
        // Exactamente la misma foto en este formulario: no se suma.
        const repe = [...medios, ...nuevos].some((x) => x.huella === m.huella) ? "en este mismo recuadro"
          : otros.find((o) => o.medios.some((x) => x.huella === m.huella))?.donde;
        if (repe) { setError(`Esa foto ya está cargada ${repe}: no hace falta subirla de nuevo.`); URL.revokeObjectURL(m.vista); continue; }
        // Ya subida antes: la misma foto achicada pesa exactamente lo mismo. Se avisa (no se frena, por si fuera otra).
        const subida = yaCargadas.find((x) => x.bytes === m.blob.size);
        if (subida) setError(`Parece que esa foto ya está cargada ${subida.donde}. Si es la misma, quitala con la ×.`);
        nuevos.push(m);
      } catch (e) { setError((e as { msg?: string }).msg || "No se pudo usar el archivo."); }
    }
    setMedios([...medios, ...nuevos]); setOcupado(false);
  }
  const { zona, pegar } = useZonaPegar((fs) => elegir(video ? fs : fs.filter((f) => f.type.startsWith("image/"))), setError);
  return (
    <div className="captura" {...zona}>
      {titulo && <b>{titulo}</b>}
      <div className="botones">
        <label className={"boton" + (compacto ? "" : " grande")}><Ico n="camara" />{ocupado ? "Preparando…" : "Foto"}
          <input type="file" accept="image/*" capture="environment" hidden onChange={(e) => { elegir(e.target.files); e.target.value = ""; }} /></label>
        {video && <label className={"boton" + (compacto ? "" : " grande")}><Ico n="video" />Video (hasta {maxSeg} s)
          <input type="file" accept="video/*" capture="environment" hidden onChange={(e) => { elegir(e.target.files); e.target.value = ""; }} /></label>}
        <label className="boton chico" style={{ alignSelf: "center" }}>De la galería
          <input type="file" accept={video ? "image/*,video/*" : "image/*"} multiple hidden onChange={(e) => { elegir(e.target.files); e.target.value = ""; }} /></label>
        <BotonPegar pegar={pegar} chico />
      </div>
      <p className="chico suave solo-pc" style={{ margin: 0 }}>En la computadora también podés pegar una captura de pantalla con Ctrl+V.</p>
      {error && <p className="nota critico" role="alert">{error}</p>}
      {medios.length > 0 && <div className="medios">{medios.map((m) => (
        <span key={m.id} style={{ position: "relative" }}>
          {m.tipo === "video" ? <video src={m.vista} muted playsInline /> : <img src={m.vista} alt="Foto elegida" />}
          <button type="button" className="quitar" aria-label="Quitar" onClick={() => setMedios(medios.filter((x) => x.id !== m.id))}>×</button>
        </span>))}</div>}
    </div>
  );
}
