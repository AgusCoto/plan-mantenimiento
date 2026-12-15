// Arma un sitio mínimo que manda a la dirección nueva de la app, conservando el resto de la dirección
// (por ejemplo, /plan-mantenimiento/e/INY-COM-001 → https://weizur-main.vercel.app/e/INY-COM-001).
// Así siguen andando las etiquetas QR/NFC ya impresas y los accesos guardados en los celulares.
//   node scripts/redireccion.mjs <dirección nueva> <base vieja> <carpeta de salida>
import fs from "node:fs";
import path from "node:path";

const [nueva, baseVieja = "/", salida = "dist"] = process.argv.slice(2);
if (!/^https:\/\/[a-z0-9.-]+(\/.*)?$/i.test(nueva || "")) { console.error("Dirección nueva inválida: " + nueva); process.exit(1); }
const destino = nueva.replace(/\/+$/, "");
const html = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>W-Main se mudó</title><meta name="robots" content="noindex">
<script>
(function () {
  var base = ${JSON.stringify(baseVieja)};
  var resto = location.pathname.indexOf(base) === 0 ? location.pathname.slice(base.length) : location.pathname.replace(/^\\//, "");
  if (resto === "index.html" || resto === "404.html") resto = "";
  location.replace(${JSON.stringify(destino)} + "/" + resto + location.search + location.hash);
})();
</script>
<style>body{font-family:system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1rem;line-height:1.5}</style></head>
<body><h1>La app cambió de dirección</h1><p>Ahora está en <a href="${destino}/">${destino.replace(/^https:\/\//, "")}</a>. Si no se abre sola, tocá el enlace. Instalala de nuevo desde ahí (Agregar a la pantalla de inicio).</p></body></html>
`;
// El service worker viejo (de la app instalada) se reemplaza por uno que se da de baja y borra la copia guardada
const sw = `self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.map((k) => caches.delete(k))))
  .then(() => self.registration.unregister()).then(() => self.clients.matchAll({ type: "window" })).then((vs) => vs.forEach((v) => v.navigate(v.url)))));
`;
fs.rmSync(salida, { recursive: true, force: true });
fs.mkdirSync(salida, { recursive: true });
for (const f of ["index.html", "404.html"]) fs.writeFileSync(path.join(salida, f), html);
fs.writeFileSync(path.join(salida, "sw.js"), sw);
fs.writeFileSync(path.join(salida, ".nojekyll"), "");
console.log(`Redirección a ${destino} armada en ${salida}/`);
