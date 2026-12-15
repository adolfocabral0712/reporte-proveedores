import { Buffer } from "node:buffer";
import { Client } from "pg";
import { timingSafeEqual } from "node:crypto";
import plantilla from "../index.html";

const columnas = ["Ano", "Mes", "FechaRto", "Tipo_Remito", "NombreEmpresa", "Monte", "NombreProd2", "RtoOrigen", "Matricula", "BrutoTon", "TaraTon", "Neto", "Densidad Promedio", "Metros Cubicos"];
const camposSQL = columnas.map(nombre => nombre === "FechaRto"
  ? 'to_char("FechaRto", \'DD/MM/YYYY\') AS "FechaRto"'
  : '"' + nombre + '"').join(", ");

function escapar(valor) {
  return String(valor ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[c]);
}

function respuesta(texto, estado = 200, headers = {}) {
  return new Response(texto, {status: estado, headers: {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    ...headers
  }});
}

async function autorizado(request, clave) {
  const esperado = "Basic " + Buffer.from("fas:" + clave, "utf8").toString("base64");
  const hash = texto => crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return timingSafeEqual(await hash(request.headers.get("Authorization") || ""), await hash(esperado));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!["/", "/prueba"].includes(url.pathname)) return respuesta("Ruta no encontrada.", 404);
    if (!env.CLAVE_INTERNA) return respuesta("Falta configurar el acceso interno.", 503);
    if (!await autorizado(request, env.CLAVE_INTERNA)) {
      return respuesta("Acceso interno de FAS.", 401, {
        "WWW-Authenticate": 'Basic realm="Reportes FAS", charset="UTF-8"'
      });
    }
    if (request.method !== "GET") return respuesta("Método no permitido.", 405, {Allow: "GET"});
    const db = new Client({connectionString: env.HYPERDRIVE.connectionString, connectionTimeoutMillis: 10000});
    try {
      await db.connect();
      if (url.pathname === "/prueba") {
        const {rows} = await db.query("SELECT COUNT(*) AS ingresos FROM public.vw_ingresos_proveedores");
        return respuesta("Conexión correcta a LOGISTICA. Ingresos: " + rows[0].ingresos);
      }
      const origen = url.searchParams.get("origen") || "";
      const lista = await db.query("SELECT DISTINCT origen_filtro FROM public.vw_ingresos_proveedores WHERE origen_filtro IS NOT NULL ORDER BY origen_filtro");
      const opciones = lista.rows.map(({origen_filtro: nombre}) =>
        '<option value="' + escapar(nombre) + '"' + (nombre === origen ? " selected" : "") + ">" + escapar(nombre) + "</option>").join("");
      const filas = origen ? (await db.query(
        'SELECT ' + camposSQL + ' FROM public.vw_ingresos_proveedores WHERE origen_filtro = $1 ORDER BY public.vw_ingresos_proveedores."FechaRto" DESC, "RtoOrigen", "Matricula"',
        [origen]
      )).rows : [];
      const valores = {
        opciones,
        resumen: origen ? escapar(origen) + " · " + filas.length.toLocaleString("es-UY") + " ingresos" : "Elegí un origen para consultar los ingresos.",
        tabla: filas.length ? "<table><thead><tr>" + columnas.map(c => "<th>" + escapar(c) + "</th>").join("") +
          "</tr></thead><tbody>" + filas.map(f => "<tr>" + columnas.map(c => "<td>" + escapar(f[c]) + "</td>").join("") + "</tr>").join("") +
          "</tbody></table>" : ""
      };
      return respuesta(plantilla.replace(/\{\{(opciones|resumen|tabla)\}\}/g, (_, k) => valores[k]), 200, {
        "Content-Type": "text/html; charset=utf-8"
      });
    } catch (err) {
      console.error("Consulta de reporte", err.code, err.message);
      return respuesta("No se pudo consultar LOGISTICA. Volvé a intentar.", 502);
    } finally {
      await db.end().catch(() => {});
    }
  }
};
