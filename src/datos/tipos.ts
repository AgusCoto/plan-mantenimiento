// Filas de la base (ver supabase/migrations). Fechas y horas llegan como texto ISO.
import type { Perfil, Tokens } from "../sistema/tokens";

interface Control { creado_por: string | null; creado_en: string; modificado_por: string | null; modificado_en: string }
export interface Empresa extends Control { id: string; sigla: string; nombre: string; color: string; activa: boolean; orden: number }
export interface Usuario extends Control { id: string; usuario: string; nombre: string; perfil: Perfil; telefono: string | null; activo: boolean; ejemplo: boolean; eliminado?: boolean }
export interface UsuarioEmpresa { usuario_id: string; empresa_id: string }
export interface Area extends Control { id: string; nombre: string; activa: boolean; orden: number }
export interface CampoTipo { clave: string; etiqueta: string; tipo: "texto" | "numero" | "fecha" | "lista" | "foto"; unidad?: string; opciones?: string[]; obligatorio?: boolean }
export interface TipoEquipo extends Control { sigla: string; nombre: string; icono: string; campos: CampoTipo[]; activo: boolean; orden: number; checklist_turno?: Paso[] }
/** Paso de un checklist: tildar (bien / con problema) o medir (con rango aceptable). */
export interface Paso { id: string; texto: string; tipo: "check" | "medicion"; unidad?: string; min?: number | null; max?: number | null }
export interface KitItem { repuesto_id: string; cantidad: number }
/** Procedimiento de bloqueo de energías de un equipo. */
export interface Bloqueo { energias: { tipo: string; punto: string; como?: string }[]; epp?: string; notas?: string }
export interface ItemLista extends Control { lista: "tipo_falla" | "causa" | "estado_orden" | "destino_baja"; clave: string; nombre: string; color: string | null; icono: string | null; orden: number; activo: boolean }
export interface Config { clave: string; valor: unknown }
export interface Tema extends Control { id: number; version: number; nombre: string; tokens: Tokens; activo: boolean; de_fabrica: boolean; nota: string | null }
export interface Proveedor extends Control { id: string; nombre: string; rubro: string | null; contacto: string | null; telefono: string | null; email: string | null; notas: string | null; activo: boolean }
export type EstadoEquipo = "operativo" | "detenido" | "en_reparacion" | "reparacion_externa" | "baja";
export interface Equipo extends Control {
  id: string; codigo: string; empresa_duena_id: string; tipo: string; numero: number; nombre: string; marca: string | null; modelo: string | null;
  serie: string | null; potencia: string | null; tension: string | null; proveedor_id: string | null; planos: string | null;
  criticidad: "alta" | "media" | "baja"; empresa_ubicacion_id: string; area_id: string | null; ubicacion: string | null; estado: EstadoEquipo;
  campos: Record<string, unknown>; horometro: number | null; horometro_fecha: string | null; notas: string | null; ejemplo: boolean;
  horas_semana?: number | null; valor_reposicion?: number | null; bloqueo?: Bloqueo | null;
}
export interface Alias { alias: string; equipo_id: string }
export interface Documento extends Control { id: string; equipo_id: string; categoria: string; nombre: string; bucket: string | null; ruta: string | null; url: string | null; mime: string | null; bytes: number | null; activo: boolean }
export interface Movimiento extends Control {
  id: string; equipo_id: string; tipo: "prestamo" | "reparacion_externa" | "baja" | "reubicacion"; estado: "solicitado" | "aprobado" | "rechazado" | "en_curso" | "cerrado";
  empresa_origen_id: string | null; area_origen_id: string | null; ubicacion_origen: string | null; empresa_destino_id: string | null; area_destino_id: string | null;
  ubicacion_destino: string | null; motivo: string | null; destino_baja: string | null; proveedor_id: string | null; fecha_salida: string | null;
  fecha_vuelta_prevista: string | null; fecha_vuelta: string | null; presupuesto: number | null; remito: string | null; garantia_hasta: string | null;
  resuelto_por: string | null; resuelto_en: string | null; respuesta: string | null; receptor: string | null; valor_recupero: number | null;
}
export interface Reporte extends Control {
  id: string; equipo_id: string; tipo_falla: string; parada: boolean; texto: string | null; operario_id: string | null;
  estado: "nuevo" | "en_orden" | "descartado"; orden_id: string | null; motivo_descarte: string | null; hecho_en: string;
}
export type EstadoOrden = "abierta" | "asignada" | "esperando_repuesto" | "en_curso" | "terminada" | "verificada" | "cerrada" | "anulada";
export type Prioridad = "urgente" | "alta" | "media" | "baja";
export interface Orden extends Control {
  id: string; numero: number; equipo_id: string; reporte_id: string | null; titulo: string; descripcion: string | null; tipo: TipoOT;
  estado: EstadoOrden; parada: boolean; prioridad_calculada: Prioridad; prioridad: Prioridad; prioridad_por: string | null; prioridad_en: string | null;
  asignado_a: string | null; contratista_id: string | null; vence: string | null; empresa_cargo_id: string; requiere_verificacion: boolean;
  terminada_en: string | null; cerrada_en: string | null; motivo_anulacion: string | null; preventivo_id?: string | null; horas_estimadas?: number | null; programada?: string | null;
}
/** Facturación mensual de una empresa (para el costo de mantenimiento sobre la facturación). */
export interface Facturacion extends Control { id: string; empresa_id: string; mes: string; monto: number }
export type UnidadPreventivo = "dias" | "semanas" | "meses" | "anios" | "horas";
export interface Preventivo extends Control {
  id: string; equipo_id: string; titulo: string; descripcion: string | null; frecuencia: number; unidad: UnidadPreventivo;
  aviso_dias: number; aviso_horas: number; ultima_fecha: string | null; ultima_horas: number | null; asignado_a: string | null; activo: boolean; ejemplo: boolean;
  pasos?: Paso[]; kit?: KitItem[]; horas_estimadas?: number | null; plantilla_id?: string | null;
}
export interface Plantilla extends Control {
  id: string; tipo_equipo: string; titulo: string; descripcion: string | null; frecuencia: number; unidad: UnidadPreventivo; aviso_dias: number; aviso_horas: number;
  horas_estimadas: number | null; pasos: Paso[]; kit: KitItem[]; activo: boolean;
}
export interface Medicion extends Control {
  id: string; equipo_id: string; orden_id: string | null; preventivo_id: string | null; origen: "preventivo" | "turno" | "inspeccion"; paso: string; tipo: "check" | "medicion";
  valor: number | null; ok: boolean | null; unidad: string | null; minimo: number | null; maximo: number | null; fuera_rango: boolean; nota: string | null;
  alarma_orden_id: string | null; alarma_reporte_id: string | null; hecho_en: string;
}
export interface Repuesto extends Control {
  id: string; codigo: string | null; nombre: string; unidad: string; stock: number; minimo: number; punto_pedido: number; costo_unitario: number | null;
  ubicacion: string | null; proveedor_id: string | null; empresa_id: string | null; notas: string | null; activo: boolean;
}
export interface MovStock extends Control {
  id: string; repuesto_id: string; tipo: "ingreso" | "consumo" | "devolucion" | "ajuste"; cantidad: number; stock_antes: number | null; stock_despues: number | null;
  orden_id: string | null; pedido_id: string | null; costo_unitario: number | null; nota: string | null; hecho_en: string;
}
export interface Analisis extends Control {
  id: string; equipo_id: string; orden_id: string | null; problema: string; porques: string[]; causa_raiz: string | null; accion: string | null;
  responsable_id: string | null; fecha_accion: string | null; preventivo_id: string | null; estado: "abierto" | "cerrado" | "descartado";
}
export interface Vencimiento extends Control {
  id: string; empresa_id: string; equipo_id: string | null; categoria: string; descripcion: string; vence: string; aviso_dias: number; frecuencia_meses: number | null;
  ultima_fecha: string | null; certificado_ruta: string | null; proveedor_id: string | null; notas: string | null; activo: boolean;
}
export interface Ficha extends Control {
  id: string; orden_id: string; tecnico_id: string | null; contratista_id: string | null; es_cierre: boolean; trabajo: string; horas: number; horas_parada: number;
  causa: string | null; supervisor_nombre: string | null; firma_ruta: string | null; remito: string | null; hecho_en: string;
  prevenible?: "si" | "no" | "no_se" | null; bloqueo_verificado?: boolean | null;
}
export interface Costo extends Control { id: string; orden_id: string; tipo: "repuesto" | "servicio" | "otro"; descripcion: string; cantidad: number; costo_unitario: number; proveedor_id: string | null; remito: string | null }
export interface Pedido extends Control {
  id: string; numero: number; orden_id: string | null; equipo_id: string | null; empresa_id: string; descripcion: string; cantidad: number; monto_estimado: number | null;
  proveedor_id: string | null; estado: "pendiente" | "aprobado" | "rechazado" | "recibido" | "anulado"; resuelto_por: string | null; resuelto_en: string | null; respuesta: string | null; repuesto_id?: string | null;
}
export interface Adjunto extends Control { id: string; tabla: string; registro_id: string; bucket: string; ruta: string; tipo: "foto" | "video"; momento: "antes" | "despues" | null; mime: string | null; bytes: number | null; segundos: number | null }
export interface Cambio {
  id: number; ts: string; usuario_id: string | null; nombre: string; perfil: Perfil | null; operacion: string; tabla: string; registro: string | null;
  resumen: string; cambios: Record<string, unknown> | null; aprobo_id: string | null; aprobo_nombre: string | null;
}

export interface Aviso { id: number; usuario_id: string; tipo: string; titulo: string; cuerpo: string | null; url: string | null; creado_en: string; leido_en: string | null; enviado_en: string | null; error: string | null }

/** Pedido de contraseña nueva hecho desde la pantalla de ingreso («Olvidé mi contraseña»). */
export interface PedidoClave { id: string; usuario_id: string; creado_en: string; atendido_en: string | null }
/** Pedido para borrar una intervención (ficha) del historial: lo autoriza el jefe de mantenimiento. */
export interface PedidoBorrado {
  id: string; ficha_id: string | null; orden_id: string | null; resumen: string; motivo: string; pedido_por: string | null;
  estado: "pendiente" | "aprobado" | "rechazado"; resuelto_por: string | null; resuelto_en: string | null; respuesta: string | null; creado_en: string;
}
export interface MailUsuario { usuario_id: string; email: string; actualizado_en: string }

/** Informe semanal. «contenido» es la copia fija de lo que el jefe revisó y es lo que se envía (la lee también la función «informe-semanal»). */
export interface FallaInforme { id: string; orden?: string; orden_id?: string; codigo: string; equipo: string; falla: string; hecho: string; estado: string; color: "ok" | "alerta" | "critico" | "info"; parada: number }
export interface ContenidoInforme {
  titulo: string; empresa: string; numeros: { v: string; k: string; c?: string }[]; fallas: FallaInforme[];
  gasto: { nombre: string; monto: string }[]; total: string; paradas: { codigo: string; nombre: string; horas: string }[];
  terminadas: { orden: string; orden_id: string; codigo: string; trabajo: string; tipo: string; costo: string }[]; generado_en: string;
}
export type TextosInforme = Record<string, { falla?: string; hecho?: string }>;
export interface InformeSemanal extends Control {
  id: string; semana: string; empresa_id: string | null; estado: "borrador" | "programado" | "enviado"; comentario: string | null; textos: TextosInforme;
  contenido: ContenidoInforme | null; destinatarios: string[]; enviar_en: string | null; enviado_en: string | null;
  mail_estado: "pendiente" | "enviado" | "error" | null; mail_error: string | null;
}

/* Proyectos de desarrollo o construcción */
export type Moneda = "ARS" | "USD";
export type EstadoProyecto = "idea" | "averiguando" | "presupuestado" | "presentado" | "aprobado" | "en_obra" | "terminado" | "pausado";
export interface TextosPresentacion { beneficios?: string; pasos?: string; pedido?: string; ocultas?: string[] }
export interface Proyecto extends Control {
  id: string; nombre: string; objetivo: string | null; empresa_id: string | null; estado: EstadoProyecto; fecha_objetivo: string | null; moneda: Moneda; dolar: number | null;
  imprevistos: number; opcion_elegida: string | null; presentacion: TextosPresentacion; compartido: boolean;
}
export interface ArchivoProyecto { ruta: string; nombre: string; mime: string; bytes: number }
export type TipoAveriguacion = "mail" | "llamada" | "visita" | "cotizacion" | "hoja_datos" | "plano" | "foto" | "enlace" | "nota";
export interface Averiguacion extends Control {
  id: string; proyecto_id: string; tipo: TipoAveriguacion; titulo: string; detalle: string | null; fecha: string; proveedor_id: string | null; url: string | null; archivos: ArchivoProyecto[]; destacada: boolean;
}
export interface ProveedorProyecto extends Control { id: string; proyecto_id: string; proveedor_id: string; estado: "por_contactar" | "contactado" | "esperando" | "cotizo" | "elegido" | "descartado"; notas: string | null }
export interface CostoProyecto extends Control {
  id: string; proyecto_id: string; opcion: string | null; rubro: string | null; descripcion: string; cantidad: number; unidad: string | null; precio: number; moneda: Moneda; iva: number; proveedor_id: string | null;
}

export interface Datos {
  empresas: Empresa[]; usuarios: Usuario[]; usuario_empresas: UsuarioEmpresa[]; areas: Area[]; tipos_equipo: TipoEquipo[]; listas: ItemLista[]; config: Config[];
  proveedores: Proveedor[]; equipos: Equipo[]; equipo_alias: Alias[]; documentos: Documento[]; movimientos_equipo: Movimiento[]; reportes_falla: Reporte[];
  ordenes: Orden[]; fichas: Ficha[]; costos_orden: Costo[]; pedidos_compra: Pedido[]; adjuntos: Adjunto[]; registro_cambios: Cambio[]; temas: Tema[]; avisos: Aviso[]; preventivos: Preventivo[]; facturacion: Facturacion[];
  mediciones: Medicion[]; repuestos: Repuesto[]; movimientos_stock: MovStock[]; analisis_falla: Analisis[]; plantillas_preventivo: Plantilla[]; vencimientos: Vencimiento[];
  pedidos_clave: PedidoClave[]; mails_usuarios: MailUsuario[]; pedidos_borrado: PedidoBorrado[]; informes_semanales: InformeSemanal[];
  proyectos: Proyecto[]; proyecto_averiguaciones: Averiguacion[]; proyecto_proveedores: ProveedorProyecto[]; proyecto_costos: CostoProyecto[];
}
export type Tabla = keyof Datos;

/** Tipos de orden de trabajo, con el nombre que se muestra. */
export const TIPO_OT = { correctiva: "Correctiva", preventiva: "Preventiva", predictiva: "Predictiva", calibracion: "Calibración", mejora: "Mejora" } as const;
export type TipoOT = keyof typeof TIPO_OT;
