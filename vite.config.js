import { createHash } from "node:crypto";
import { defineConfig } from "vite-plus";

const PADDLE_WEBGPU_PROBE = "const webgpuState = await detectWebGpuAvailability();";
const PADDLE_ORT_LOAD = "const ort = await loadOrtModule();";
const ORT_SESSION_LOG_LEVEL = "o.logSeverityLevel ?? 2";
const ORT_RUN_LOG_LEVEL = "o.logSeverityLevel = 2;";

// El worker de PaddleOCR sondea WebGPU aunque se haya pedido backend WASM, lo
// que provoca el aviso "No available adapters." en navegadores sin adaptador.
// También silencia los avisos internos de grafo de ONNX Runtime.
function patchPaddleOcrWorker() {
  return {
    name: "patch-paddleocr-worker",
    apply: "build",
    enforce: "post",
    generateBundle(_options, bundle) {
      for (const [fileName, output] of Object.entries(bundle)) {
        if (output.type !== "asset" || !fileName.includes("worker-entry-")) continue;
        const source =
          typeof output.source === "string"
            ? output.source
            : new TextDecoder().decode(output.source);
        if (!source.includes(PADDLE_WEBGPU_PROBE)) continue;

        const patched = source
          .replace(
            PADDLE_WEBGPU_PROBE,
            'const webgpuState = backend === "wasm" ? { available: false, reason: "WASM backend selected." } : await detectWebGpuAvailability();',
          )
          .replace(
            PADDLE_ORT_LOAD,
            'const ort = await loadOrtModule();\n  if (ort?.env) ort.env.logLevel = "error";',
          )
          .replaceAll(ORT_SESSION_LOG_LEVEL, "o.logSeverityLevel ?? 3")
          .replaceAll(ORT_RUN_LOG_LEVEL, "o.logSeverityLevel = 3;");
        const oldBaseName = fileName.split("/").pop();
        const hash = createHash("sha256").update(patched).digest("hex").slice(0, 8);
        const newBaseName = oldBaseName.replace(/\.js$/, `-${hash}.js`);

        for (const other of Object.values(bundle)) {
          if (other.type === "chunk" && other.code.includes(oldBaseName)) {
            other.code = other.code.replaceAll(oldBaseName, newBaseName);
          }
        }

        output.fileName = fileName.replace(oldBaseName, newBaseName);
        output.source = patched;
        break;
      }
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [patchPaddleOcrWorker()],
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
