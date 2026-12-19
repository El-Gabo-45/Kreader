import { defineConfig } from "vite-plus/config";

export default defineConfig({
  // Configuración del servidor de desarrollo (Vite)
  server: {
    port: 5173,
    open: false,
  },

  // Configuración de construcción (Rolldown)
  build: {
    outDir: "dist",
    sourcemap: true,
  },

  // Configuración de pruebas (Vitest)
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./tests/setup.js"],
    include: ["tests/**/*.test.js"],
  },

  // Configuración de linter (Oxlint)
  lint: {
    enable: true,
  },

  // Configuración de formateador (Oxfmt)
  format: {
    enable: true,
  },

  // Excluir pdfjs-dist de la optimización de dependencias porque
  // su bundle legacy no es un módulo ES compatible con Vite.
  optimizeDeps: {
    exclude: ["pdfjs-dist", "pdfjs-dist/legacy"],
  },
});
