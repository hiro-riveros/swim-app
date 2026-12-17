import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

// La web se compila a archivos estáticos, que sirve el propio servidor Go. En
// desarrollo, `next dev` le reenvía las peticiones a la API.
const config = (phase: string): NextConfig => ({
  // Abajo a la izquierda taparía el nombre de la persona en la barra lateral.
  devIndicators: { position: "bottom-right" },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  ...(phase === PHASE_DEVELOPMENT_SERVER
    ? {
        rewrites: async () => [
          { source: "/api/:path*", destination: `${process.env.API_URL ?? "http://localhost:8090"}/api/:path*` },
        ],
      }
    : { output: "export" }),
});

export default config;
