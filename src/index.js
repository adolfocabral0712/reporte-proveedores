import { Client } from "pg";

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);

    if (pathname !== "/prueba") {
      return new Response("Ruta no encontrada.", { status: 404 });
    }

    if (request.method !== "GET") {
      return new Response("Método no permitido.", {
        status: 405,
        headers: { Allow: "GET" }
      });
    }

    const cliente = new Client({
      connectionString: env.HYPERDRIVE.connectionString,
      connectionTimeoutMillis: 10000
    });

    try {
      await cliente.connect();

      const resultado = await cliente.query(`
        SELECT COUNT(*) AS ingresos
        FROM public.vw_ingresos_proveedores
      `);

      return new Response(
        `Conexión correcta a LOGISTICA. Ingresos: ${resultado.rows[0].ingresos}`,
        {
          headers: {
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "no-store"
          }
        }
      );
    } catch (error) {
      console.error("Error al consultar la vista de proveedores", {
        codigo: error.code,
        mensaje: error.message
      });

      return new Response("Falló la consulta. Revisá los logs del Worker.", {
        status: 502,
        headers: { "Cache-Control": "no-store" }
      });
    } finally {
      await cliente.end().catch(() => {});
    }
  }
};
