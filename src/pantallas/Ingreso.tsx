// Ingreso con usuario y contraseña. Después vuelve a donde quería ir (por ejemplo, el equipo escaneado).
// «Olvidé mi contraseña»: como los usuarios no tienen email, el pedido le llega como aviso al jefe de mantenimiento.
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
          ? <>Escribí tu usuario y le avisamos al jefe de mantenimiento. Te pone una contraseña nueva y te la pasa en persona.</>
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
        <label className="campo"><span>Usuario</span><input type="text" id="o-u" name="u" required autoComplete="username" autoCapitalize="none" spellCheck={false}
          value={usuario} onChange={(e) => setUsuario(e.target.value)} autoFocus /></label>
        {err && <p className="chico" id="o-err" role="alert" style={{ color: "var(--critico)" }}>{err}</p>}
        <button className="boton pri grande" type="submit" disabled={ocupado}>{ocupado ? "Enviando…" : "Pedir contraseña nueva"}</button>
        <button className="enlace l-olvide" type="button" onClick={() => cambiar("ingresar")}>Volver a ingresar</button>
      </form>}
      {modo === "pedido" && <div className="form panel" id="o-listo" role="status">
        <h1 style={{ margin: 0 }}>Pedido enviado</h1>
        <p style={{ margin: 0 }}>Si el usuario <span className="codigo">{usuario.trim()}</span> existe, el jefe de mantenimiento ya recibió el aviso. Cuando te pase la contraseña nueva, ingresá con ella y cambiala en <b>Mi cuenta</b>.</p>
        <button className="boton pri grande" type="button" onClick={() => cambiar("ingresar")}>Volver a ingresar</button>
      </div>}
    </div>
  );
}
