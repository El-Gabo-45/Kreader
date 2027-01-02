import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite-plus";
import { inlineHtmlPartials } from "./scripts/htmlPartials.js";

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PADDLE_ASSETS_DIR = path.join(
  ROOT,
  "node_modules",
  "@paddleocr",
  "paddleocr-js",
  "dist",
  "assets",
);
const PADDLE_WORKER_PROBE = "const webgpuState = await detectWebGpuAvailability();";
const PADDLE_ORT_LOAD = "const ort = await loadOrtModule();";
const ORT_SESSION_LOG_LEVEL = "o.logSeverityLevel ?? 2";
const ORT_RUN_LOG_LEVEL = "o.logSeverityLevel = 2;";

function patchWorkerSource(source) {
  if (
    !source.includes(PADDLE_WORKER_PROBE) ||
    !source.includes(PADDLE_ORT_LOAD) ||
    !source.includes(ORT_SESSION_LOG_LEVEL) ||
    !source.includes(ORT_RUN_LOG_LEVEL)
  ) {
    throw new Error("El worker de PaddleOCR cambió y ya no coincide con el parche de build.");
  }

  return source
    .replace(
      PADDLE_WORKER_PROBE,
      'const webgpuState = backend === "wasm" ? { available: false, reason: "WASM backend selected." } : await detectWebGpuAvailability();',
    )
    .replace(
      PADDLE_ORT_LOAD,
      'const ort = await loadOrtModule();\n  if (ort?.env) ort.env.logLevel = "error";',
    )
    .replaceAll(ORT_SESSION_LOG_LEVEL, "o.logSeverityLevel ?? 3")
    .replaceAll(ORT_RUN_LOG_LEVEL, "o.logSeverityLevel = 3;")
    .replace(/\/\/# sourceMappingURL=\S+\s*$/, "")
    .trimEnd();
}

function loadPatchedWorkerSource() {
  const workerFile = readdirSync(PADDLE_ASSETS_DIR).find(
    (name) => name.startsWith("worker-entry-") && name.endsWith(".js"),
  );
  if (!workerFile) throw new Error("No se encontró el worker de PaddleOCR para parchear.");
  return patchWorkerSource(readFileSync(path.join(PADDLE_ASSETS_DIR, workerFile), "utf8"));
}

const PATCHED_WORKER_SOURCE = loadPatchedWorkerSource();
const OCR_WORKER_REVISION = createHash("sha256")
  .update(PATCHED_WORKER_SOURCE)
  .digest("hex")
  .slice(0, 8);
const CHUNK_HASH_RE = /-[A-Za-z0-9_-]{8}\.js$/;

function readBundleSource(output) {
  return typeof output.source === "string"
    ? output.source
    : new TextDecoder().decode(output.source);
}

function hashedChunkName(fileName, source) {
  const baseName = fileName.split("/").pop();
  const hash = createHash("sha256").update(source).digest("hex").slice(0, 8);
  const nextBaseName = CHUNK_HASH_RE.test(baseName)
    ? baseName.replace(CHUNK_HASH_RE, `-${hash}.js`)
    : baseName.replace(/\.js$/, `-${hash}.js`);
  return fileName.replace(baseName, nextBaseName);
}

// El worker de PaddleOCR sondea WebGPU aunque se haya pedido backend WASM, lo
// que provoca el aviso "No available adapters." en navegadores sin adaptador.
// También silencia los avisos internos de grafo de ONNX Runtime.
function patchPaddleOcrWorker() {
  return {
    name: "patch-paddleocr-worker",
    apply: "build",
    enforce: "post",
    transform(code, id) {
      if (!id.replaceAll("\\", "/").includes("@paddleocr/paddleocr-js/dist/index.mjs")) {
        return null;
      }
      // La revisión entra en el chunk de la librería antes de que Vite calcule
      // su hash: así el nombre del chunk cambia cuando cambia el parche del
      // worker y nunca se sirve una versión cacheada con otra referencia.
      return {
        code: `globalThis.__kreaderOcrRevision = ${JSON.stringify(OCR_WORKER_REVISION)};\n${code}`,
        map: null,
      };
    },
    generateBundle(_options, bundle) {
      for (const [fileName, output] of Object.entries(bundle)) {
        if (output.type !== "asset" || !fileName.includes("worker-entry-")) continue;
        const source = readBundleSource(output);
        if (!source.includes(PADDLE_WORKER_PROBE)) continue;

        const patched = patchWorkerSource(source);
        const oldBaseName = fileName.split("/").pop();
        const newFileName = hashedChunkName(fileName, patched);
        const newBaseName = newFileName.split("/").pop();

        output.fileName = newFileName;
        output.source = patched;

        for (const other of Object.values(bundle)) {
          if (other.type === "chunk" && other.code.includes(oldBaseName)) {
            other.code = other.code.replaceAll(oldBaseName, newBaseName);
          }
        }
        break;
      }
    },
  };
}

function inlineHtmlPartialsPlugin() {
  return {
    name: "inline-html-partials",
    transformIndexHtml: {
      order: "pre",
      handler(html, ctx) {
        const rawFilename = ctx.filename || ctx.path || path.join(ROOT, "index.html");
        const filename = path.isAbsolute(rawFilename)
          ? rawFilename
          : path.resolve(ROOT, rawFilename.replace(/^\//, ""));
        const baseDir = path.dirname(filename);
        return inlineHtmlPartials(html, { baseDir, rootDir: ROOT });
      },
    },
  };
}

export default defineConfig({
  fmt: {
    ignorePatterns: ["public/vendor/", "features/dictionary/yomitan/"],
  },
  lint: {
    ignorePatterns: [
      "node_modules/**",
      "dist/**",
      "build/**",
      "public/**",
      "**/*.config.js",
      "tests/setup.js",
      "features/dictionary/yomitan/**",
    ],
  },
  base: "./",
  plugins: [inlineHtmlPartialsPlugin(), patchPaddleOcrWorker()],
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
