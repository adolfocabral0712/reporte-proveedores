import { Client } from "pg";
import plantilla from "../index.html";

const columnas = ["Ano", "Mes", "FechaRto", "Tipo_Remito", "NombreEmpresa", "Monte", "NombreProd2", "Remito", "RtoOrigen", "Matricula", "BrutoTon", "TaraTon", "Neto", "Densidad Promedio", "Metros Cubicos"];
const camposSQL = columnas.map(nombre => nombre === "FechaRto"
  ? 'to_char("FechaRto", \'DD/MM/YYYY\') AS "FechaRto"'
  : '"' + nombre + '"').join(", ");

const mesesCalendario = ["enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "setiembre", "octubre", "noviembre", "diciembre"];

function numeroMes(valor) {
  const nombre = valor.toLowerCase().replace("septiembre", "setiembre");
  const numero = Number(nombre);
  if (Number.isInteger(numero) && numero >= 1 && numero <= 12) return numero;
  const posicion = mesesCalendario.indexOf(nombre);
  return posicion >= 0 ? posicion + 1 : 13;
}

function escapar(valor) {
  return String(valor ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[c]);
}

const medidas = new Set(columnas.slice(columnas.indexOf("BrutoTon")));

function mostrarCelda(columna, valor) {
  if (!medidas.has(columna)) return "<td>" + escapar(valor) + "</td>";
  const original = String(valor ?? "").trim();
  let decimal = original;
  if (/^[+-]?\d{1,3}(?:\.\d{3})+,\d+$/.test(original)) {
    decimal = original.replaceAll(".", "").replace(",", ".");
  } else if (/^[+-]?\d{1,3}(?:,\d{3})+\.\d+$/.test(original)) {
    decimal = original.replaceAll(",", "");
  } else if (/^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(original)) {
    decimal = original.replace(",", ".");
  } else {
    return "<td>" + escapar(valor) + "</td>";
  }
  const decimales = {"BrutoTon": 2, "TaraTon": 2, "Neto": 2, "Densidad Promedio": 3}[columna];
  const visible = decimales === undefined ? decimal.replace(".", ",") :
    Number(decimal).toLocaleString("es-UY", {
      useGrouping: false, minimumFractionDigits: decimales, maximumFractionDigits: decimales
    });
  const formato = decimales === undefined ? "" : ' data-decimales="' + decimales + '"';
  return '<td data-numero="' + decimal + '"' + formato + '>' + visible + "</td>";
}

function respuesta(texto, estado = 200, headers = {}) {
  return new Response(texto, {status: estado, headers: {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "frame-ancestors https://dashboardlateral.fas-uy.workers.dev",
    ...headers
  }});
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!["/", "/prueba"].includes(url.pathname)) return respuesta("Ruta no encontrada.", 404);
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
      const ano = url.searchParams.get("ano") || "";
      const mes = url.searchParams.get("mes") || "";
      const periodos = await db.query(`SELECT DISTINCT btrim("Ano"::text) AS ano, btrim("Mes"::text) AS mes
        FROM public.vw_ingresos_proveedores WHERE origen_filtro IS NOT NULL`);
      function opcionesPeriodo(campo, seleccionado) {
        const valores = [...new Set(periodos.rows.map(fila => fila[campo]).filter(Boolean))];
        if (campo === "mes") {
          valores.sort((a, b) => numeroMes(a) - numeroMes(b));
        } else {
          valores.sort((a, b) => b.localeCompare(a, "es", {numeric: true}));
        }
        return valores.map(valor => '<option value="' + escapar(valor) + '"' +
          (valor === seleccionado ? " selected" : "") + '>' + escapar(valor) + '</option>').join("");
      }
      const filas = origen ? (await db.query(
        `SELECT ${camposSQL}
         FROM public.vw_ingresos_proveedores
         WHERE origen_filtro = $1
           AND ($2::text = '' OR btrim("Ano"::text) = $2)
           AND ($3::text = '' OR btrim("Mes"::text) = $3)
         ORDER BY
           CASE WHEN btrim("Remito") ~ '^[0-9]+$' THEN btrim("Remito")::numeric END ASC NULLS LAST,
           NULLIF(btrim("Remito"), '') ASC NULLS LAST,
           public.vw_ingresos_proveedores."FechaRto" DESC, "RtoOrigen", "Matricula"`,
        [origen, ano, mes]
      )).rows : [];
      const valores = {
        opciones,
        anos: opcionesPeriodo("ano", ano),
        meses: opcionesPeriodo("mes", mes),
        exportar: filas.length ? '<button type="button" id="exportar">Exportar a XLSX</button>' : "",
        resumen: origen ? escapar(origen) + " · " + filas.length.toLocaleString("es-UY") + " ingresos" : "Elegí un origen para consultar los ingresos.",
        tabla: filas.length ? "<table><thead><tr>" + columnas.map(c => "<th>" + escapar(c) + "</th>").join("") +
          "</tr></thead><tbody>" + filas.map(f => "<tr>" + columnas.map(c => mostrarCelda(c, f[c])).join("") + "</tr>").join("") +
          "</tbody></table>" : ""
      };
      return respuesta(plantilla.replace(/\{\{(opciones|anos|meses|resumen|tabla|exportar)\}\}/g, (_, k) => valores[k]), 200, {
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
