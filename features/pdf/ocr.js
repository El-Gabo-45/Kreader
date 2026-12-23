/**
 * OCR local de PaddleOCR PP-OCRv5.
 * Local PaddleOCR PP-OCRv5 OCR.
 *
 * La inferencia se ejecuta en un Web Worker con ONNX Runtime Web (WebGPU si
 * está disponible; WASM como alternativa). Los PDF nunca salen del navegador.
 * Inference runs in a Web Worker with ONNX Runtime Web (WebGPU if available
 * ; WASM as a fallback). PDFs never leave the browser.
 * 
 * Local PaddleOCR PP-OCRv5.
 */

const OCR_SCALE = 2.2;
const OCR_MAX_SIDE = 3840;
const OCR_MAX_PIXELS = 14_000_000;
const DETECTION_MODEL = "PP-OCRv5_mobile_det";
const RECOGNITION_MODEL = "PP-OCRv5_mobile_rec";

let enginePromise = null;
const pageObjectCache = new WeakMap();

const CONTROL_CHAR_RE = new RegExp("[\\x00-\\x08\\x0b\\x0c\\x0e-\\x1f\\x7f-\\x9f]", "g");

function hasGarbagePatterns(text) {
  if (!text || text.trim().length < 3) return true;
  if (CONTROL_CHAR_RE.test(text)) {
    CONTROL_CHAR_RE.lastIndex = 0;
    return true;
  }
  CONTROL_CHAR_RE.lastIndex = 0;
  return text.includes("\uFFFD") || /(?:Ã[\u00a0-\uffff]|Â[\u00a0-\uffff]|â€|ï¿½)/u.test(text);
}

export function isTextLayerCorrupt(textLayer) {
  return hasGarbagePatterns(textLayer?.textContent || "");
}

function cleanSpanText(text) {
  return String(text || "")
    .replace(CONTROL_CHAR_RE, "")
    .replace(/\s+/gu, " ")
    .trim();
}

export function cleanTextLayer(textLayer) {
  if (!textLayer) return { cleaned: 0, removed: 0 };

  let cleaned = 0;
  let removed = 0;
  for (const span of textLayer.querySelectorAll("span")) {
    const value = cleanSpanText(span.textContent);
    if (!value) {
      span.remove();
      removed += 1;
    } else {
      span.textContent = value;
      cleaned += 1;
    }
  }

  textLayer.style.userSelect = "text";
  textLayer.style.webkitUserSelect = "text";
  textLayer.style.pointerEvents = "auto";
  return { cleaned, removed };
}

function assetUrl(fileName) {
  return new URL(fileName, document.baseURI).href;
}

async function getOcrEngine(onProgress) {
  if (!enginePromise) {
    enginePromise = (async () => {
      onProgress?.({ status: "Cargando OCR (primera ejecución)…" });
      const { PaddleOCR } = await import("@paddleocr/paddleocr-js");
      const engine = await PaddleOCR.create({
        textDetectionModelName: DETECTION_MODEL,
        textDetectionModelAsset: {
          url: assetUrl("./ocr-models/detection-PP-OCRv5_mobile_det.tar"),
        },
        textRecognitionModelName: RECOGNITION_MODEL,
        textRecognitionModelAsset: {
          url: assetUrl("./ocr-models/recognition-PP-OCRv5_mobile_rec.tar"),
        },
        worker: typeof Worker === "function" && typeof createImageBitmap === "function",
        ortOptions: {
          backend: "wasm",
          wasmPaths: assetUrl("./ocr-runtime/"),
          numThreads: 1,
          simd: true,
        },
      });
      return engine;
    })().catch((error) => {
      enginePromise = null;
      throw error;
    });
  }

  return enginePromise;
}

function createOcrViewport(page, viewport) {
  const baseViewport = page.getViewport({ scale: 1, rotation: viewport.rotation ?? 0 });
  const baseWidth = Math.max(1, Number(baseViewport.width) || 1);
  const baseHeight = Math.max(1, Number(baseViewport.height) || 1);
  const maxSideScale = OCR_MAX_SIDE / Math.max(baseWidth, baseHeight);
  const maxPixelScale = Math.sqrt(OCR_MAX_PIXELS / (baseWidth * baseHeight));
  const scale = Math.max(0.1, Math.min(OCR_SCALE, maxSideScale, maxPixelScale));
  return page.getViewport({ scale, rotation: viewport.rotation ?? 0 });
}

function normalizePoint(point) {
  if (!Array.isArray(point) || point.length < 2) return null;
  const x = Number(point[0]);
  const y = Number(point[1]);
  return Number.isFinite(x) && Number.isFinite(y) ? [x, y] : null;
}

function cacheRecognizedItems(items, ocrViewport) {
  const records = [];
  for (const item of items || []) {
    const text = cleanSpanText(item?.text);
    const polygon = Array.isArray(item?.poly) ? item.poly.map(normalizePoint) : [];
    if (!text || polygon.length < 4 || polygon.some((point) => !point)) continue;

    const pdfPolygon = polygon.map(([x, y]) => ocrViewport.convertToPdfPoint(x, y));
    if (pdfPolygon.some((point) => !Array.isArray(point) || !point.every(Number.isFinite)))
      continue;

    records.push({
      text,
      score: Number.isFinite(Number(item.score)) ? Number(item.score) : null,
      pdfPolygon,
    });
  }
  return records;
}

function projectRecords({ records, textLayer, viewport }) {
  if (!records.length) return 0;

  const fragment = document.createDocumentFragment();
  const measureContext = document.createElement("canvas").getContext("2d");
  let inserted = 0;

  for (const record of records) {
    const points = record.pdfPolygon.map(([x, y]) => viewport.convertToViewportPoint(x, y));
    if (points.some((point) => !Array.isArray(point) || !point.every(Number.isFinite))) continue;

    const [topLeft, topRight, , bottomLeft] = points;
    const width = Math.hypot(topRight[0] - topLeft[0], topRight[1] - topLeft[1]);
    const height = Math.hypot(bottomLeft[0] - topLeft[0], bottomLeft[1] - topLeft[1]);
    if (!(width > 1 && height > 1)) continue;

    const angle = Math.atan2(topRight[1] - topLeft[1], topRight[0] - topLeft[0]);
    const span = document.createElement("span");
    span.className = "ocr-text-span";
    span.dataset.ocrScore = record.score == null ? "" : String(record.score);
    span.textContent = `${record.text} `;
    span.style.position = "absolute";
    span.style.left = `${topLeft[0]}px`;
    span.style.top = `${topLeft[1]}px`;
    const fontSize = Math.max(5, height * 0.82);
    const naturalWidth = (() => {
      if (!measureContext || typeof measureContext.measureText !== "function") {
        return Math.max(fontSize, record.text.length * fontSize * 0.55);
      }
      measureContext.font = `${fontSize}px Arial`;
      return Math.max(1, measureContext.measureText(`${record.text} `).width);
    })();
    const horizontalScale = width / naturalWidth;
    span.style.width = `${naturalWidth}px`;
    span.style.height = `${height}px`;
    span.style.transformOrigin = "0 0";
    span.style.transform = `rotate(${angle}rad) scaleX(${horizontalScale})`;
    span.style.fontFamily = "Arial, Helvetica, sans-serif";
    span.style.fontSize = `${fontSize}px`;
    span.style.fontWeight = "400";
    span.style.lineHeight = "1";
    span.style.whiteSpace = "pre";
    span.style.overflow = "hidden";
    span.style.userSelect = "text";
    span.style.webkitUserSelect = "text";
    span.style.pointerEvents = "auto";
    // Igual que la capa nativa de PDF.js: seleccionable pero transparente,
    // para no tapar ni alterar visualmente la página renderizada.
    // Same as the native PDF.js layer: selectable but transparent,
    // so as not to block or visually alter the rendered page.
    span.style.color = "transparent";
    span.style.background = "transparent";
    span.style.padding = "0";
    span.style.boxSizing = "border-box";
    fragment.appendChild(span);
    inserted += 1;
  }

  if (inserted) {
    textLayer.replaceChildren(fragment);
    textLayer.classList.add("textLayer--ocr-rebuilt");
    textLayer.style.userSelect = "text";
    textLayer.style.webkitUserSelect = "text";
    textLayer.style.pointerEvents = "auto";
  }

  return inserted;
}

/**
 * Vuelve a proyectar el OCR ya calculado en el viewport actual. Las posiciones
 * se guardan en coordenadas PDF, por lo que sobreviven a zoom y rotación.
 */
export function applyCachedOCR({ page, textLayer, viewport }) {
  if (!textLayer || !viewport) return false;

  const cached = page && pageObjectCache.get(page);
  if (!cached?.records?.length) return false;

  return projectRecords({ records: cached.records, textLayer, viewport }) > 0;
}

/**
 * Ejecuta PaddleOCR PP-OCRv5 localmente sobre el canvas renderizado por PDF.js.
 * Si el reconocimiento no devuelve líneas válidas, conserva intacta la capa
 * de texto original.
 */
export async function runOCR({
  textLayer,
  page,
  viewport,
  force = true,
  _languages,
  languages: _legacyLanguages,
  onProgress,
  isCurrent,
}) {
  if (!textLayer || !page || !viewport) {
    throw new Error("Faltan página PDF, capa de texto o viewport para el OCR.");
  }

  if (typeof isCurrent === "function" && !isCurrent()) {
    return { repaired: false, cancelled: true, wordCount: 0, lineCount: 0 };
  }

  if (!force && !hasGarbagePatterns(textLayer.textContent || "")) {
    return { repaired: false, skipped: true, wordCount: 0, lineCount: 0 };
  }

  try {
    const engine = await getOcrEngine(onProgress);
    if (typeof isCurrent === "function" && !isCurrent()) {
      return { repaired: false, cancelled: true, wordCount: 0, lineCount: 0 };
    }

    onProgress?.({ status: "Renderizando la página para el reconocimiento…" });
    const ocrViewport = createOcrViewport(page, viewport);
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(ocrViewport.width);
    canvas.height = Math.ceil(ocrViewport.height);
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) throw new Error("El navegador no pudo crear el canvas para OCR.");

    await page.render({ canvasContext: context, viewport: ocrViewport }).promise;
    if (typeof isCurrent === "function" && !isCurrent()) {
      return { repaired: false, cancelled: true, wordCount: 0, lineCount: 0 };
    }

    onProgress?.({ status: "Detectando y reconociendo texto…" });
    const results = await engine.predict(canvas);
    const result = Array.isArray(results) ? results[0] : results;
    const records = cacheRecognizedItems(result?.items, ocrViewport);

    if (typeof isCurrent === "function" && !isCurrent()) {
      return { repaired: false, cancelled: true, wordCount: 0, lineCount: 0 };
    }

    if (!records.length) {
      return {
        repaired: false,
        wordCount: 0,
        lineCount: 0,
        error: "PaddleOCR no encontró líneas de texto con geometría válida en esta página.",
      };
    }

    const cached = { records };
    if (page && typeof page === "object") pageObjectCache.set(page, cached);

    const inserted = projectRecords({ records, textLayer, viewport });
    if (!inserted) {
      if (page && typeof page === "object") pageObjectCache.delete(page);
      return {
        repaired: false,
        wordCount: 0,
        lineCount: 0,
        error: "No se pudo colocar el texto reconocido en la página.",
      };
    }

    onProgress?.({ status: `Texto reconstruido: ${inserted} líneas.` });
    return {
      repaired: true,
      wordCount: inserted,
      lineCount: inserted,
      metrics: result?.metrics || null,
    };
  } catch (error) {
    console.error("[PaddleOCR] Falló el reconocimiento local:", error);
    return {
      repaired: false,
      wordCount: 0,
      lineCount: 0,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

// Compatibilidad con el nombre usado por las primeras pruebas y el panel debug.
export async function repairTextLayerIfCorrupt(options) {
  return runOCR({ ...options, force: true });
}

export async function disposeOcrEngine() {
  if (!enginePromise) return;
  try {
    const engine = await enginePromise;
    await engine.dispose?.();
  } finally {
    enginePromise = null;
  }
}
