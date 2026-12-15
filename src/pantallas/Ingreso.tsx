// Ingreso con usuario y contraseña. Después vuelve a donde quería ir (por ejemplo, el equipo escaneado).
// «Olvidé mi contraseña»: si la persona cargó su mail le llega un enlace (función «recuperar-clave»);
// si no, el pedido le llega como aviso al jefe de mantenimiento.
import { useState, type FormEvent } from "react";
import { useSesion } from "../datos/sesion";
import { sb, mensajeError } from "../datos/supabase";
import { useTema } from "../sistema/tema";
import { Logo } from "../sistema/logos";

export function Ingreso({ volverA }: { volverA: string }) {
  const s = useSesion(), tema = useTema();
  const [err, setErr] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [modo, setModo] = useState<"ingresar" | "olvide" | "pedido">("ingresar");
  const [usuario, setUsuario] = useState("");
  const equipo = /^\/e\/([^/]+)/.exec(volverA)?.[1];
  async function enviar(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget);
    setOcupado(true); setErr(null);
    const e = await s.entrar(String(f.get("u") || ""), String(f.get("p") || ""));
    setOcupado(false);
    if (e) setErr(e);
  }
  async function pedirClave(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    setOcupado(true); setErr(null);
    // Primero por mail; si la función no está publicada o falla, el aviso al jefe
    const f = await sb().functions.invoke("recuperar-clave", { body: { usuario: usuario.trim() } }).catch((e) => ({ error: e }));
    if (!f.error) { setOcupado(false); setModo("pedido"); return; }
    const { error } = await sb().rpc("pedir_nueva_clave", { p_usuario: usuario.trim() });
    setOcupado(false);
    if (!error) { setModo("pedido"); return; }
    // Base sin la migración de «Olvidé mi contraseña»: se pide en persona
    if (/PGRST202|Could not find the function|does not exist/i.test(`${error.code} ${error.message}`)) setErr("Todavía no se puede pedir desde acá. Pedíle la contraseña nueva al jefe de mantenimiento.");
    else setErr(mensajeError(error));
  }
  const cambiar = (m: typeof modo) => { setErr(null); setModo(m); };
  const tk = tema.tokens;
  return (
    <div className="inicio ingreso">
      <header className="ingreso-marca">
        {tk.marca.logo_url ? <img src={tk.marca.logo_url} alt="" /> : <Logo tema={tk} area="mant" tam={64} />}
        <div><div className="ingreso-nombre">{tk.marca.nombre}</div><div className="suave chico">Plan de mantenimiento</div></div>
      </header>
      {modo !== "pedido" && <div className="ingreso-titulo">
        <h1>{modo === "olvide" ? "Olvidé mi contraseña" : "Ingresar"}</h1>
        <p className="suave">{modo === "olvide"
          ? <>Escribí tu usuario o tu mail. Si cargaste tu mail en «Mi cuenta», te mandamos un enlace para poner una contraseña nueva. Si no, le avisamos al jefe de mantenimiento.</>
          : <>Equipos, {tema.t("ordenes").toLowerCase()} y {tema.t("reportes").toLowerCase()} del grupo.
            {equipo && <> Después de ingresar se abre el equipo <span className="codigo">{decodeURIComponent(equipo)}</span>.</>}</>}</p>
      </div>}
      {modo === "ingresar" && <>
        <form className="form panel" onSubmit={enviar}>
          <label className="campo"><span>Usuario</span><input type="text" id="l-u" name="u" required autoComplete="username" autoCapitalize="none" spellCheck={false}
            value={usuario} onChange={(e) => setUsuario(e.target.value)} /></label>
          <label className="campo"><span>Contraseña</span><input type="password" id="l-p" name="p" required autoComplete="current-password" /></label>
          {(err || s.aviso) && <p className="chico" id="l-err" role="alert" style={{ color: "var(--critico)" }}>{err || s.aviso}</p>}
          <button className="boton pri grande" type="submit" disabled={ocupado}>{ocupado ? "Ingresando…" : "Ingresar"}</button>
          <button className="enlace l-olvide" type="button" id="l-olvide" onClick={() => cambiar("olvide")}>Olvidé mi contraseña</button>
        </form>
        <p className="suave chico ingreso-pie">Si no tenés usuario, pedíselo al jefe de mantenimiento.</p>
      </>}
      {modo === "olvide" && <form className="form panel" onSubmit={pedirClave}>
        <label className="campo"><span>Usuario o mail</span><input type="text" id="o-u" name="u" required autoComplete="username" autoCapitalize="none" spellCheck={false}
          value={usuario} onChange={(e) => setUsuario(e.target.value)} autoFocus /></label>
        {err && <p className="chico" id="o-err" role="alert" style={{ color: "var(--critico)" }}>{err}</p>}
        <button className="boton pri grande" type="submit" disabled={ocupado}>{ocupado ? "Enviando…" : "Pedir contraseña nueva"}</button>
        <button className="enlace l-olvide" type="button" onClick={() => cambiar("ingresar")}>Volver a ingresar</button>
      </form>}
      {modo === "pedido" && <div className="form panel" id="o-listo" role="status">
        <h1 style={{ margin: 0 }}>Pedido enviado</h1>
        <p style={{ margin: 0 }}>Si <span className="codigo">{usuario.trim()}</span> tiene un mail cargado, en unos minutos te llega un enlace para poner la contraseña nueva. Revisá también el correo no deseado. El enlace vence en 1 hora.</p>
        <p style={{ margin: 0 }} className="suave">Si no tenés mail cargado, el jefe de mantenimiento ya recibió el aviso: cuando te pase la contraseña nueva, ingresá con ella y cambiala en <b>Mi cuenta</b>.</p>
        <button className="boton pri grande" type="button" onClick={() => cambiar("ingresar")}>Volver a ingresar</button>
      </div>}
    </div>
  );
}

/** Pantalla del enlace que llega por mail (…/?recuperar=<código>&u=<usuario>): pone la contraseña nueva sin ingresar. */
export function RecuperarConEnlace({ token, usuario, alTerminar }: { token: string; usuario: string; alTerminar: () => void }) {
  const tema = useTema(), tk = tema.tokens;
  const [err, setErr] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [listo, setListo] = useState<string | null>(null);
  async function guardar(ev: FormEvent<HTMLFormElement>) {
    ev.preventDefault();
    const f = new FormData(ev.currentTarget), nueva = String(f.get("nueva") || ""), repetir = String(f.get("repetir") || "");
    setErr(null);
    if (nueva.length < 8) { setErr("La contraseña tiene que tener al menos 8 caracteres."); return; }
    if (nueva !== repetir) { setErr("Las dos contraseñas no coinciden."); return; }
    setOcupado(true);
    const { data, error } = await sb().rpc("recuperar_clave", { p_token: token, p_clave: nueva });
    setOcupado(false);
    if (error) setErr(mensajeError(error)); else setListo(String(data || usuario));
  }
  return (
    <div className="inicio ingreso">
      <header className="ingreso-marca">
        {tk.marca.logo_url ? <img src={tk.marca.logo_url} alt="" /> : <Logo tema={tk} area="mant" tam={64} />}
        <div><div className="ingreso-nombre">{tk.marca.nombre}</div><div className="suave chico">Plan de mantenimiento</div></div>
      </header>
      {listo ? <div className="form panel" id="r-listo" role="status">
        <h1 style={{ margin: 0 }}>Contraseña cambiada</h1>
        <p style={{ margin: 0 }}>Ya podés ingresar con el usuario <span className="codigo">{listo}</span> y tu contraseña nueva.</p>
        <button className="boton pri grande" type="button" onClick={alTerminar}>Ir a ingresar</button>
      </div> : <>
        <div className="ingreso-titulo">
          <h1>Contraseña nueva</h1>
          <p className="suave">{usuario ? <>Para el usuario <span className="codigo">{usuario}</span>. </> : null}Elegí una contraseña de al menos 8 caracteres.</p>
        </div>
        <form className="form panel" onSubmit={guardar}>
          <input type="text" name="u" autoComplete="username" value={usuario} readOnly hidden />
          <label className="campo"><span>Contraseña nueva</span><input type="password" id="r-nueva" name="nueva" required minLength={8} autoComplete="new-password" autoFocus /></label>
          <label className="campo"><span>Repetila</span><input type="password" id="r-repetir" name="repetir" required minLength={8} autoComplete="new-password" /></label>
          {err && <p className="chico" id="r-err" role="alert" style={{ color: "var(--critico)" }}>{err}</p>}
          <button className="boton pri grande" type="submit" disabled={ocupado}>{ocupado ? "Guardando…" : "Guardar contraseña"}</button>
          <button className="enlace l-olvide" type="button" onClick={alTerminar}>Volver a ingresar</button>
        </form>
      </>}
    </div>
  );
}
