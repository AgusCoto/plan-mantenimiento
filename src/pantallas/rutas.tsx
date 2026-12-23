// Pantallas y menú. El menú se arma por secciones, como en W-Main:
// Día a día · Equipos · Stock y compras · Proyectos · Historial · Informes · Ajustes (cada una se pliega).
import { Navigate, Route } from "react-router-dom";
import type { ReactNode } from "react";
import type { Perfil } from "../sistema/tokens";
import type { Termino } from "../sistema/vocabulario";
import { Equipos, Etiquetas } from "./equipos/Equipos";
import { FormEquipo } from "./equipos/FormEquipo";
import { Ficha } from "./equipos/Ficha";
import { Enlace } from "./equipos/Enlace";
import { ElegirEquipo, Reportar } from "./operario/Reportar";
import { Reportes } from "./ordenes/Reportes";
import { Ordenes, NuevaOrden } from "./ordenes/Ordenes";
import { Orden } from "./ordenes/Orden";
import { FichaTrabajo } from "./ordenes/FichaTrabajo";
import { Compras } from "./compras/Compras";
import { Movimientos } from "./movimientos/Movimientos";
import { Externos } from "./Externos";
import { Proveedores } from "./Proveedores";
import { Preventivos } from "./preventivos/Preventivos";
import { Escanear } from "./Escanear";
import { Indicadores } from "./indicadores/Indicadores";
import { Plantillas } from "./preventivos/Plantillas";
import { Programacion } from "./ordenes/Programacion";
import { Stock } from "./stock/Stock";
import { Analisis } from "./analisis/Analisis";
import { Vencimientos } from "./vencimientos/Vencimientos";
import { Turno } from "./operario/Turno";
import { Ayuda, BuscarFallas, HistorialIntervenciones, Manuales, ResumenDireccion } from "./Consultas";
import { InformeSemanal } from "./InformeSemanal";
import { Proyectos } from "./proyectos/Proyectos";
import { Proyecto } from "./proyectos/Proyecto";

export interface ItemMenu { a: string; texto: string; ico: string; insignia?: number; perfiles: Perfil[]; /** Otras palabras con las que se la puede buscar */ claves?: string }
export interface Seccion { titulo: string; items: ItemMenu[] }

const MANT: Perfil[] = ["jefe", "encargado", "tecnico"];
const TODOS: Perfil[] = ["jefe", "encargado", "tecnico", "direccion", "operario"];
export interface Contadores { nuevos: number; compras: number; prestamos: number; preventivos: number; stock?: number; vencimientos?: number; usuarios?: number; gestion?: boolean }

export function secciones(t: (k: Termino) => string, c: Contadores): Seccion[] {
  return [
    { titulo: "Día a día", items: [
      { a: "/", texto: "Inicio", ico: "inicio", perfiles: TODOS, claves: "tablero pendientes" },
      { a: "/ordenes", texto: t("ordenes"), ico: "ordenes", perfiles: [...MANT, "direccion"], claves: "ot trabajo" },
      { a: "/reportes", texto: t("reportes"), ico: "reportes", insignia: c.nuevos, perfiles: [...MANT, "direccion"], claves: "avisos roturas" },
      { a: "/preventivos", texto: "Preventivos", ico: "calendario", insignia: c.preventivos, perfiles: [...MANT, "direccion"], claves: "plan tareas" },
      ...(c.gestion ? [{ a: "/programacion", texto: "Programación semanal", ico: "programacion", perfiles: MANT as Perfil[], claves: "agenda semana calendario" }] : []),
      { a: "/reportar", texto: t("reportar"), ico: "reportes", perfiles: ["operario"] },
      { a: "/escanear", texto: "Escanear QR / NFC", ico: "escanear", perfiles: TODOS, claves: "camara etiqueta" },
    ] },
    { titulo: "Equipos", items: [
      { a: "/equipos", texto: t("equipos"), ico: "equipos", perfiles: [...MANT, "direccion"], claves: "maquinas activos" },
      { a: "/movimientos", texto: t("movimientos"), ico: "movimientos", insignia: c.prestamos, perfiles: [...MANT, "direccion"], claves: "prestamos reparacion externa bajas" },
      { a: "/manuales", texto: "Manuales", ico: "libro", perfiles: MANT, claves: "planos documentos plc" },
      ...(c.gestion ? [{ a: "/vencimientos", texto: "Vencimientos legales", ico: "vencimiento", insignia: c.vencimientos, perfiles: ["jefe", "encargado", "direccion"] as Perfil[], claves: "matafuegos puesta a tierra certificados" }] : []),
      { a: "/equipos/etiquetas", texto: "Etiquetas QR y NFC", ico: "qr", perfiles: ["jefe"], claves: "imprimir" },
    ] },
    { titulo: "Stock y compras", items: [
      ...(c.gestion ? [{ a: "/stock", texto: "Stock de repuestos", ico: "producto", insignia: c.stock, perfiles: [...MANT, "direccion"] as Perfil[], claves: "almacen deposito" }] : []),
      { a: "/compras", texto: t("pedidos"), ico: "compras", insignia: c.compras, perfiles: ["jefe", "encargado", "direccion"], claves: "aprobar valor hora mano de obra" },
      { a: "/proveedores", texto: "Proveedores y contratistas", ico: "proveedores", perfiles: ["jefe", "encargado"], claves: "talleres" },
    ] },
    { titulo: "Proyectos", items: [
      { a: "/proyectos", texto: "Proyectos", ico: "proyecto", perfiles: ["jefe", "direccion"], claves: "obras construccion desarrollo paneles solares presupuestos cotizaciones presentacion averiguaciones" },
    ] },
    { titulo: "Historial", items: [
      { a: "/fallas", texto: "Buscar fallas anteriores", ico: "buscar", perfiles: [...MANT, "direccion"], claves: "causas" },
      { a: "/intervenciones", texto: "Historial de intervenciones", ico: "reloj", perfiles: [...MANT, "direccion"], claves: "fichas trabajos horas" },
      { a: "/externos", texto: "Intervenciones externas", ico: "externo", perfiles: ["jefe", "encargado", "direccion"], claves: "contratistas talleres" },
    ] },
    { titulo: "Informes", items: [
      { a: "/indicadores", texto: "Indicadores", ico: "pulso", perfiles: ["jefe", "encargado", "direccion"], claves: "mtbf mttr disponibilidad kpi facturacion parametros" },
      ...(c.gestion ? [{ a: "/analisis", texto: "Análisis de fallas", ico: "grafico", perfiles: ["jefe", "encargado", "direccion"] as Perfil[], claves: "pareto causa raiz repetidas" }] : []),
      { a: "/informe", texto: "Informe semanal", ico: "registro", perfiles: ["jefe", "encargado", "direccion"], claves: "gasto pdf semana mail enviar" },
      { a: "/resumen", texto: "Resumen para Dirección", ico: "tablero", perfiles: ["jefe", "direccion"] },
      { a: "/exportar", texto: "Exportar datos", ico: "descargar", perfiles: ["jefe", "direccion"], claves: "excel csv respaldo" },
    ] },
    { titulo: "Ajustes", items: [
      { a: "/usuarios", texto: "Usuarios y permisos", ico: "usuarios", insignia: c.usuarios, perfiles: ["jefe"], claves: "contraseña clave alta baja" },
      { a: "/apariencia", texto: "Configuración", ico: "configuracion", perfiles: ["jefe"], claves: "apariencia logo colores empresas vocabulario listas etiqueta" },
      { a: "/registro", texto: "Historial de modificaciones", ico: "lapiz", perfiles: ["jefe", "direccion"], claves: "registro de cambios auditoria" },
      { a: "/ayuda", texto: "¿Dónde está cada cosa?", ico: "pregunta", perfiles: TODOS, claves: "ayuda" },
    ] },
  ];
}
/** Las secciones con lo que ve ese perfil (sin secciones vacías). */
export const seccionesDe = (s: Seccion[], p: Perfil) => s.map((x) => ({ ...x, items: x.items.filter((i) => i.perfiles.includes(p)) })).filter((x) => x.items.length);

const solo = (perfiles: Perfil[], perfil: Perfil, el: ReactNode) => (perfiles.includes(perfil) ? el : <Navigate to="/" replace />);
export function rutasExtra(perfil: Perfil): ReactNode[] {
  return [
    <Route key="e" path="/e/:codigo" element={<Enlace />} />,
    <Route key="esc" path="/escanear" element={<Escanear />} />,
    <Route key="ayuda" path="/ayuda" element={<Ayuda />} />,
    <Route key="rep" path="/reportar" element={<ElegirEquipo />} />,
    <Route key="rep-e" path="/reportar/:id" element={<Reportar />} />,
    <Route key="reps" path="/reportes" element={solo([...MANT, "direccion"], perfil, <Reportes />)} />,
    <Route key="prev" path="/preventivos" element={solo([...MANT, "direccion"], perfil, <Preventivos />)} />,
    <Route key="prev-pl" path="/preventivos/plantillas" element={solo(["jefe"], perfil, <Plantillas />)} />,
    <Route key="prog" path="/programacion" element={solo(MANT, perfil, <Programacion />)} />,
    <Route key="stock" path="/stock" element={solo([...MANT, "direccion"], perfil, <Stock />)} />,
    <Route key="anal" path="/analisis" element={solo(["jefe", "encargado", "direccion"], perfil, <Analisis />)} />,
    <Route key="venc" path="/vencimientos" element={solo(["jefe", "encargado", "direccion"], perfil, <Vencimientos />)} />,
    <Route key="turno" path="/turno/:id" element={<Turno />} />,
    <Route key="ots" path="/ordenes" element={solo([...MANT, "direccion"], perfil, <Ordenes />)} />,
    <Route key="ot-n" path="/ordenes/nueva" element={solo(["jefe", "encargado"], perfil, <NuevaOrden />)} />,
    <Route key="ot-f" path="/ordenes/:id/ficha" element={solo(MANT, perfil, <FichaTrabajo />)} />,
    <Route key="ot" path="/ordenes/:id" element={solo([...MANT, "direccion"], perfil, <Orden />)} />,
    <Route key="cp" path="/compras" element={solo(["jefe", "encargado", "direccion"], perfil, <Compras />)} />,
    <Route key="prov" path="/proveedores" element={solo(["jefe", "encargado"], perfil, <Proveedores />)} />,
    <Route key="ext" path="/externos" element={solo(["jefe", "encargado", "direccion"], perfil, <Externos />)} />,
    <Route key="fal" path="/fallas" element={solo([...MANT, "direccion"], perfil, <BuscarFallas />)} />,
    <Route key="int" path="/intervenciones" element={solo([...MANT, "direccion"], perfil, <HistorialIntervenciones />)} />,
    <Route key="kpi" path="/indicadores" element={solo(["jefe", "encargado", "direccion"], perfil, <Indicadores />)} />,
    <Route key="inf" path="/informe" element={solo(["jefe", "encargado", "direccion"], perfil, <InformeSemanal />)} />,
    <Route key="proys" path="/proyectos" element={solo(["jefe", "direccion"], perfil, <Proyectos />)} />,
    <Route key="proy" path="/proyectos/:id" element={solo(["jefe", "direccion"], perfil, <Proyecto />)} />,
    <Route key="res" path="/resumen" element={solo(["jefe", "direccion"], perfil, <ResumenDireccion />)} />,
    <Route key="man" path="/manuales" element={solo(MANT, perfil, <Manuales />)} />,
    <Route key="mov" path="/movimientos" element={solo([...MANT, "direccion"], perfil, <Movimientos />)} />,
    <Route key="eq" path="/equipos" element={solo([...MANT, "direccion"], perfil, <Equipos />)} />,
    <Route key="eq-n" path="/equipos/nuevo" element={solo(["jefe"], perfil, <FormEquipo />)} />,
    <Route key="eq-et" path="/equipos/etiquetas" element={solo(["jefe"], perfil, <Etiquetas />)} />,
    <Route key="eq-ed" path="/equipos/:id/editar" element={solo(["jefe"], perfil, <FormEquipo />)} />,
    <Route key="eq-f" path="/equipos/:id" element={solo([...MANT, "direccion"], perfil, <Ficha />)} />,
  ];
}
