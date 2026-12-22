// Estructura general: tema, sesión, datos, barra superior, menú por perfil y pantallas.
import { hayGestion } from "./comun/pasos";
import { alertasGestion } from "./pantallas/InicioGestion";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate, useNavigationType } from "react-router-dom";
import { TemaProvider, useTema } from "./sistema/tema";
import { SesionProvider, useSesion } from "./datos/sesion";
import { DatosProvider, useDatos } from "./datos/store";
import { configurado } from "./datos/supabase";
import { Logo } from "./sistema/logos";
import { Ico } from "./sistema/iconos";
import { Avisos, Ventanas, abrir, confirmar } from "./comun/ui";
import { estadoCola } from "./datos/cola";
import { Buscador } from "./comun/Buscador";
import { Desplegable } from "./comun/Desplegable";
import { useTablasEnFichas } from "./comun/tablas";
import { EstadoConexion } from "./comun/conexion";
import { Campanita, Emergentes } from "./comun/avisos";
import { Ingreso, RecuperarConEnlace } from "./pantallas/Ingreso";
import { MiCuenta } from "./pantallas/MiCuenta";
import { Inicio } from "./pantallas/Inicio";
import { Apariencia } from "./pantallas/apariencia/Apariencia";
import { Usuarios } from "./pantallas/Usuarios";
import { Registro } from "./pantallas/Registro";
import { Exportar } from "./pantallas/Exportar";
import { rutasExtra, secciones, seccionesDe, type Seccion } from "./pantallas/rutas";
import { NuevoPedido } from "./pantallas/compras/Compras";
import { FormPreventivo, useResumenPrev } from "./pantallas/preventivos/Preventivos";
import type { Perfil } from "./sistema/tokens";

export function App() {
  return (
    <TemaProvider>
      <SesionProvider>
        <Raiz />
        <Avisos />
      </SesionProvider>
    </TemaProvider>
  );
}

function SinConfiguracion() {
  return (
    <div className="inicio" style={{ maxWidth: 560 }}>
      <h1>Falta conectar la base de datos</h1>
      <p className="suave">Esta publicación no tiene los datos de Supabase. En Vercel, cargá las variables <span className="codigo">VITE_SUPABASE_URL</span> y{" "}
        <span className="codigo">VITE_SUPABASE_ANON_KEY</span> (Settings → Environment Variables) y volvé a publicar. En GitHub Pages son los secretos <span className="codigo">SUPABASE_URL</span> y{" "}
        <span className="codigo">SUPABASE_ANON_KEY</span>. Los pasos están en el README.</p>
    </div>
  );
}

function Raiz() {
  const s = useSesion();
  const loc = useLocation(), nav = useNavigate();
  if (!configurado) return <SinConfiguracion />;
  // Enlace de «Olvidé mi contraseña» que llegó por mail
  const q = new URLSearchParams(loc.search), token = q.get("recuperar");
  if (token) return <RecuperarConEnlace token={token} usuario={q.get("u") || ""} alTerminar={() => nav(loc.pathname, { replace: true })} />;
  if (!s.listo) return <div className="cargando">Cargando…</div>;
  if (!s.usuario) return <Ingreso volverA={loc.pathname + loc.search} />;
  return (
    <DatosProvider perfil={s.usuario.perfil} usuarioId={s.usuario.id}>
      <SincronizarEmpresas />
      <Marco perfil={s.usuario.perfil} />
      <Ventanas />
      <Emergentes />
    </DatosProvider>
  );
}

// Los colores de cada empresa (gráficos y etiquetas) vienen de la tabla empresas
function SincronizarEmpresas() {
  const d = useDatos(), tema = useTema();
  useEffect(() => {
    if (d.empresas.length) tema.setEmpresas(d.empresas.map((e) => ({ sigla: e.sigla, color: e.color })));
  }, [d.empresas]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

export type { ItemMenu } from "./pantallas/rutas";

const CLAVE_MENU = "mant-menu";
const leerMenu = (): Record<string, boolean> => { try { return JSON.parse(localStorage.getItem(CLAVE_MENU) || "{}") || {}; } catch { return {}; } };

/** Menú por secciones que se pliegan. Se recuerda cuáles dejó abiertas cada uno; la de la pantalla actual siempre se abre sola. */
function Enlaces({ secs, alIr }: { secs: Seccion[]; alIr?: () => void }) {
  const loc = useLocation();
  const [abiertas, setAbiertas] = useState(leerMenu);
  const activo = itemActivo(secs, loc.pathname);
  const dentro = secs.find((x) => x.items.some((m) => m.a === activo?.a))?.titulo;
  // Al cambiar de sección se abre la nueva (aunque estuviera plegada)
  useEffect(() => { if (dentro) setAbiertas((x) => (x[dentro] === false ? { ...x, [dentro]: true } : x)); }, [dentro]);
  const corto = secs.reduce((a, x) => a + x.items.length, 0) <= 12;
  const abierta = (x: Seccion, i: number) => abiertas[x.titulo] ?? (corto || i === 0 || x.titulo === dentro);
  const plegar = (x: Seccion, ab: boolean) => { const n = { ...abiertas, [x.titulo]: !ab }; setAbiertas(n); try { localStorage.setItem(CLAVE_MENU, JSON.stringify(n)); } catch { /* sin espacio */ } };
  return <>{secs.map((x, i) => { const ab = abierta(x, i), suma = x.items.reduce((a, m) => a + (m.insignia || 0), 0); return (
    <div key={x.titulo} className={"seccion-menu" + (ab ? " abierta" : "")}>
      <h3><button type="button" className="plegar" aria-expanded={ab} onClick={() => plegar(x, ab)}>{x.titulo}{!ab && suma > 0 && <span className="insignia" title={`${suma} pendientes en esta sección`}>{suma}</span>}<Ico n="flecha" /></button></h3>
      <div className="seccion-items" hidden={!ab}>{x.items.map((m) => (
        <Link key={m.a} to={m.a} className={activo?.a === m.a ? "activo" : ""} aria-current={activo?.a === m.a ? "page" : undefined} onClick={alIr}>
          <Ico n={m.ico} /><span>{m.texto}</span>{m.insignia ? <span className="insignia">{m.insignia}</span> : null}</Link>))}</div>
    </div>); })}</>;
}
/** La opción del menú que corresponde a la dirección (la más específica: la ficha de un equipo marca «Equipos»). */
function itemActivo(secs: Seccion[], ruta: string) {
  return secs.flatMap((x) => x.items).filter((m) => (m.a === "/" ? ruta === "/" : ruta === m.a || ruta.startsWith(m.a + "/"))).sort((a, b) => b.a.length - a.a.length)[0];
}

function Marco({ perfil }: { perfil: Perfil }) {
  const s = useSesion(), tema = useTema(), d = useDatos(), nav = useNavigate(), loc = useLocation(), comoLlego = useNavigationType();
  const u = s.usuario!;
  const tk = tema.tokens;
  const [cajon, setCajon] = useState(false);
  useTablasEnFichas();
  useEffect(() => setCajon(false), [loc.pathname]);
  // Al abrir otra pantalla se empieza desde arriba (al volver con «atrás» se conserva el lugar)
  useEffect(() => { if (comoLlego !== "POP" && !loc.hash) window.scrollTo(0, 0); }, [loc.pathname]); // eslint-disable-line react-hooks/exhaustive-deps
  const { cuenta } = useResumenPrev();
  const alertas = alertasGestion(d), gestiona = perfil === "jefe" || perfil === "encargado", operario = perfil === "operario";
  const nuevos = d.reportes_falla.filter((r) => r.estado === "nuevo").length;
  const secs = seccionesDe(secciones(tema.t, {
    nuevos,
    compras: perfil === "jefe" ? d.pedidos_compra.filter((x) => x.estado === "pendiente").length : 0,
    prestamos: perfil === "jefe" ? d.movimientos_equipo.filter((x) => x.estado === "aprobado").length : 0,
    preventivos: gestiona ? cuenta.vencida : 0,
    gestion: hayGestion(d),
    stock: gestiona ? alertas.stock : 0,
    vencimientos: gestiona ? alertas.vencimientos : 0,
    usuarios: perfil === "jefe" ? new Set(d.pedidos_clave.filter((p) => !p.atendido_en && p.usuario_id !== s.usuario?.id).map((p) => p.usuario_id)).size : 0,
  }), perfil);
  const titulo = itemActivo(secs, loc.pathname)?.texto;
  useEffect(() => { document.title = [loc.pathname === "/" ? "" : titulo, tk.marca.nombre || "Mantenimiento"].filter(Boolean).join(" · "); }, [titulo, loc.pathname, tk]);
  const buscar = () => abrir(<Buscador secciones={secs} />);
  const buscarRef = useRef(buscar); buscarRef.current = buscar;
  useEffect(() => {
    if (operario) return;
    const k = (e: KeyboardEvent) => {
      const escribiendo = (e.target as HTMLElement).closest?.("input, textarea, select, [contenteditable]");
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") || (e.key === "/" && !escribiendo && !e.ctrlKey && !e.metaKey)) {
        if (document.querySelector(".ventana")) return; // no pisa un formulario abierto
        e.preventDefault(); buscarRef.current();
      }
    };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [operario]);
  const salir = () => {
    const n = estadoCola().ops.length;
    if (!n) { nav("/"); s.salir(); return; }
    confirmar("Hay cargas sin enviar", <>Tenés {n} {n === 1 ? "carga guardada" : "cargas guardadas"} en este celular que todavía no llegaron al servidor. Si salís, se envían cuando vuelvas a ingresar con tu usuario en este celular.</>, "Salir igual", async () => { nav("/"); await s.salir(); });
  };
  const marca = (
      <a href="/" className="marca-app" style={{ color: "inherit", textDecoration: "none" }} onClick={(e) => { e.preventDefault(); nav("/"); }}>
        {tk.marca.logo_url ? <img src={tk.marca.logo_url} alt={tk.marca.nombre} /> : <Logo tema={tk} area={tema.area} tam={36} />}
        <span>{tk.marca.nombre}<small>{tk.areas[tema.area].nombre}</small></span>
      </a>
  );
  const avatar = <span className="avatar" aria-hidden>{u.nombre.trim().split(/\s+/).slice(0, 2).map((x) => x.charAt(0).toUpperCase()).join("")}</span>;
  return (
    <>
      <header className={"barra" + (operario ? "" : " con-menu")}>
        {marca}
        {!operario && <button type="button" className="abrir-buscador" onClick={buscar} aria-label="Buscar en la app" title="Buscar (Ctrl+K)"><Ico n="buscar" /><span>Buscar equipo, orden, repuesto…</span><kbd>Ctrl K</kbd></button>}
        <span className="sp" />
        <EstadoConexion />
        {!operario && perfil !== "direccion" && <Desplegable clase="boton nuevo" etiqueta="Cargar algo nuevo" boton={<><Ico n="mas" /><span>Nuevo</span></>} opciones={[
          gestiona && { texto: tema.t("orden"), ayuda: "Equipo y qué le pasa", ico: "ordenes", hacer: () => nav("/ordenes/nueva") },
          { texto: tema.t("reportar"), ayuda: "Avisar que una máquina anda mal", ico: "reportes", hacer: () => nav("/reportar") },
          perfil === "jefe" && { texto: "Tarea preventiva", ayuda: "Sumar una tarea al plan", ico: "calendario", hacer: () => abrir(<FormPreventivo />) },
          perfil === "jefe" && { texto: tema.t("pedido"), ayuda: "Repuesto o servicio", ico: "compras", hacer: () => abrir(<NuevoPedido />) },
          perfil === "jefe" && { texto: tema.t("equipo"), ayuda: "Alta con código, QR y etiqueta", ico: "equipos", hacer: () => nav("/equipos/nuevo") }]} />}
        <Campanita />
        <div className="quien">
          <Desplegable clase="boton usuario" etiqueta={`${u.nombre}: cuenta y sesión`} boton={<>{avatar}<span className="usuario-nombre">{u.nombre}<small>{tema.t(perfil)}</small></span><Ico n="flecha" /></>}
            cabeza={<><b>{u.nombre}</b><small>{tema.t(perfil)}</small></>} opciones={[
              { texto: "Mi cuenta", ayuda: "Mail, contraseña, tema y avisos", ico: "persona", hacer: () => abrir(<MiCuenta />) },
              { texto: "¿Dónde está cada cosa?", ico: "pregunta", hacer: () => nav("/ayuda") },
              { texto: "Cerrar sesión", ico: "salir", hacer: salir }]} />
        </div>
      </header>
      {d.error && !d.desdeCopia && <div className="nota" style={{ margin: "var(--e3) var(--lado) 0" }}>No se pudieron leer los datos ({d.error}). Recargá la página.</div>}
      {operario ? (
        <div className="op"><Pantallas perfil={perfil} /></div>
      ) : (
        <div className="cuerpo">
          <nav className="menu" aria-label="Secciones">{marca}<Enlaces secs={secs} /></nav>
          <main><div className="contenido"><Pantallas perfil={perfil} /></div></main>
        </div>
      )}
      {/* Barra de abajo, como en W-Main (en el celular; el operario la tiene siempre) */}
      <nav className={"nav-abajo" + (operario ? " siempre cuatro" : "")} aria-label="Accesos rápidos">
        <NavLink to="/" end className={({ isActive }) => (isActive ? "activo" : "")}><Ico n="inicio" />Inicio</NavLink>
        {!operario && <NavLink to="/ordenes" className={({ isActive }) => (isActive ? "activo" : "")}><Ico n="ordenes" />Órdenes</NavLink>}
        <NavLink to="/escanear" className={({ isActive }) => "centro" + (isActive ? " activo" : "")}><span className="bola"><Ico n="escanear" /></span>Escanear</NavLink>
        {operario
          ? <NavLink to="/reportar" className={({ isActive }) => "falla-abajo" + (isActive ? " activo" : "")}><Ico n="reportes" />Falla</NavLink>
          : <NavLink to="/reportes" className={({ isActive }) => (isActive ? "activo" : "")}><Ico n="reportes" />Fallas{nuevos > 0 && <span className="insignia">{nuevos}</span>}</NavLink>}
        <button type="button" onClick={() => setCajon(true)} aria-expanded={cajon}><Ico n="menu" />Menú</button>
      </nav>
      {cajon && <div className="cajon-velo" onClick={(e) => { if (e.target === e.currentTarget) setCajon(false); }}>
        <aside className="cajon" role="dialog" aria-label="Menú">
          <div className="yo">{avatar}<span><b>{u.nombre}</b><small>{tema.t(perfil)}</small></span>
            <button type="button" className="cerrar" onClick={() => setCajon(false)} aria-label="Cerrar el menú">×</button></div>
          <Enlaces secs={secs} alIr={() => setCajon(false)} />
          <div className="cajon-pie">
            <button type="button" className="enlace-menu" onClick={() => { setCajon(false); abrir(<MiCuenta />); }}><Ico n="persona" />Mi cuenta</button>
            <button type="button" className="enlace-menu" onClick={() => { setCajon(false); salir(); }}><Ico n="salir" />Cerrar sesión</button>
          </div>
        </aside>
      </div>}
    </>
  );
}

function Solo({ perfiles, perfil, children }: { perfiles: Perfil[]; perfil: Perfil; children: ReactNode }) {
  return perfiles.includes(perfil) ? <>{children}</> : <Navigate to="/" replace />;
}
function Pantallas({ perfil }: { perfil: Perfil }) {
  const d = useDatos();
  if (!d.cargado) return <div className="cargando">Cargando datos…</div>;
  return (
    <Routes>
      <Route path="/" element={<Inicio />} />
      {rutasExtra(perfil)}
      <Route path="/usuarios" element={<Solo perfiles={["jefe"]} perfil={perfil}><Usuarios /></Solo>} />
      <Route path="/apariencia" element={<Solo perfiles={["jefe"]} perfil={perfil}><Apariencia /></Solo>} />
      <Route path="/registro" element={<Solo perfiles={["jefe", "direccion"]} perfil={perfil}><Registro /></Solo>} />
      <Route path="/exportar" element={<Solo perfiles={["jefe", "direccion"]} perfil={perfil}><Exportar /></Solo>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
