import { defineConfig } from "vite-plus";

export default defineConfig({
  base: "./",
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

  // PaddleOCR usa un worker ES propio para no bloquear el hilo de la interfaz.
  worker: {
    format: "es",
  },

  // Configuración de pruebas (Vitest)
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./tests/setup.js"],
    include: ["tests/**/*.test.js"],
  },
});
