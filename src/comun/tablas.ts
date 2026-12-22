// En el celular las tablas se ven como fichas, una por fila. Para eso cada celda necesita el nombre de su
// columna: se copia del encabezado (los estilos están en base.css, «Tablas en el celular»).
import { useEffect } from "react";

const SIN_FICHAS = ".tabla-ind, .tabla-semana";
function rotular() {
  document.querySelectorAll<HTMLTableElement>(".tabla > table").forEach((t) => {
    if (!t.tHead || t.matches(SIN_FICHAS)) return;
    const titulos = [...t.tHead.rows[0].cells].map((c) => c.textContent?.trim() || "");
    if (t.dataset.fichas === undefined) t.dataset.fichas = "";
    for (const cuerpo of t.tBodies) for (const f of cuerpo.rows) [...f.cells].forEach((c, i) => { if (c.dataset.col !== titulos[i]) c.dataset.col = titulos[i] || ""; });
  });
}
export function useTablasEnFichas() {
  useEffect(() => {
    let pedido = 0;
    const o = new MutationObserver(() => { if (!pedido) pedido = requestAnimationFrame(() => { pedido = 0; rotular(); }); });
    o.observe(document.body, { childList: true, subtree: true });
    rotular();
    return () => { o.disconnect(); cancelAnimationFrame(pedido); };
  }, []);
}
