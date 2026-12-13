import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Abajo a la izquierda taparía el nombre de la persona en la barra lateral.
  devIndicators: { position: "bottom-right" },
  // El navegador necesita estas dos para el login; no son secretas.
  env: {
    AMPLIFY_BACKEND_URL: process.env.AMPLIFY_BACKEND_URL,
    AMPLIFY_BACKEND_PUBLISHABLE_KEY: process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY,
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
