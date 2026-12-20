import { analyzeTextQuality } from "./textQualityAnalyzer.js";

const VERSION = "7.0.0";
const SCRIPT_URL = `https://cdn.jsdelivr.net/npm/tesseract.js@${VERSION}/dist/tesseract.min.js`;
const WORKER_URL = `https://cdn.jsdelivr.net/npm/tesseract.js@${VERSION}/dist/worker.min.js`;
const CORE_URL = `https://cdn.jsdelivr.net/npm/tesseract.js-core@${VERSION}`;
const LANG_URL = "https://tessdata.projectnaptha.com/4.0.0";

const DEFAULT_LANGUAGES = ["spa", "eng"];
const MIN_CONFIDENCE = 30;
const MAX_DIMENSION = 5200;
const MAX_PIXELS = 12_000_000;

let scriptPromise = null;
let workerPromise = null;
let workerLanguages = "";
let progressCallback = null;
let queue = Promise.resolve();

const pageCache = new WeakMap();

function emitProgress(callback, status, progress = null) {
  if (typeof callback !== "function") return;
  try {
    callback({ status, progress: Number.isFinite(progress) ? progress : null });
  } catch (error) {
    console.warn("[OCR] Progress callback failed:", error);
  }
}

function normalizeLanguages(value = DEFAULT_LANGUAGES) {
  const languages = (Array.isArray(value) ? value : String(value).split(/[+,]/))
    .map((item) => String(item).trim().toLowerCase())
    .filter((item) => /^[a-z]{3}(?:_[a-z]{3})?$/.test(item));
  return [...new Set(languages.length ? languages : DEFAULT_LANGUAGES)];
}

function loadTesseract() {
  if (window.Tesseract?.createWorker) return Promise.resolve(window.Tesseract);
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise((resolve, reject) => {
    let script = document.querySelector("script[data-kreader-tesseract]");

    const onLoad = () => {
      if (window.Tesseract?.createWorker) {
        if (script) script.dataset.loaded = "true";
        resolve(window.Tesseract);
      } else {
        script?.remove();
        scriptPromise = null;
        reject(new Error("Tesseract.js se cargó, pero su API no está disponible."));
      }
    };

    const onError = () => {
      script?.remove();
      scriptPromise = null;
      reject(new Error("No se pudo descargar Tesseract.js desde jsDelivr."));
    };

    if (script?.dataset.loaded === "true") {
      onLoad();
      return;
    }

    if (!script) {
      script = document.createElement("script");
      script.src = SCRIPT_URL;
      script.async = true;
      script.crossOrigin = "anonymous";
      script.dataset.kreaderTesseract = "true";
      document.head.appendChild(script);
    }

    script.addEventListener("load", onLoad, { once: true });
    script.addEventListener("error", onError, { once: true });
    if (window.Tesseract?.createWorker) onLoad();
  });

  return scriptPromise;
}

async function getWorker(languages) {
  const key = languages.join("+");
  if (workerPromise && workerLanguages !== key) {
    const previous = await workerPromise;
    await previous.terminate();
    workerPromise = null;
    workerLanguages = "";
  }
  if (workerPromise) return workerPromise;

  workerLanguages = key;
  workerPromise = (async () => {
    const Tesseract = await loadTesseract();
    emitProgress(progressCallback, "Inicializando motor OCR", 0);
    return Tesseract.createWorker(languages, 1, {
      workerPath: WORKER_URL,
      corePath: CORE_URL,
      langPath: LANG_URL,
      logger: (message) => {
        if (message?.status) emitProgress(progressCallback, message.status, message.progress);
      },
    });
  })().catch((error) => {
    workerPromise = null;
    workerLanguages = "";
    throw error;
  });
  return workerPromise;
}

function enqueue(task) {
  const result = queue.then(task, task);
  queue = result.catch(() => {});
  return result;
}

function normalizeWord(text, confidence, bbox) {
  if (!text || !bbox) return null;
  const left = Number(bbox.x0 ?? bbox.left);
  const top = Number(bbox.y0 ?? bbox.top);
  const right = Number(bbox.x1 ?? (Number(bbox.left) + Number(bbox.width)));
  const bottom = Number(bbox.y1 ?? (Number(bbox.top) + Number(bbox.height)));
  if (![left, top, right, bottom].every(Number.isFinite) || right <= left || bottom <= top) {
    return null;
  }

  const value = String(text).replace(/\s+/gu, " ").trim();
  if (!value || !/[\p{L}\p{N}]/u.test(value)) return null;
  const score = Number(confidence);
  return {
    text: value,
    confidence: Number.isFinite(score) ? score : null,
    bbox: { x0: left, y0: top, x1: right, y1: bottom },
  };
}

function wordsFromTsv(data) {
  if (!data?.tsv) return [];
  const rows = data.tsv.split(/\r?\n/u).filter((line) => line.trim());
  const words = [];
  for (const row of rows.slice(1)) {
    const c = row.split("\t");
    if (c.length < 12) continue;
    const word = normalizeWord(c[11], c[10], {
      left: c[6], top: c[7], width: c[8], height: c[9],
    });
    if (word) words.push(word);
  }
  return words;
}

function wordsFromBlocks(blocks) {
  const words = [];
  function visit(node) {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node.words)) {
      for (const item of node.words) {
        const word = normalizeWord(item?.text, item?.confidence ?? item?.conf, item?.bbox);
        if (word) words.push(word);
      }
      return;
    }
    for (const key of ["paragraphs", "paras", "lines", "blocks"]) {
      if (Array.isArray(node[key])) node[key].forEach(visit);
    }
  }
  (blocks || []).forEach(visit);
  return words;
}

function extractWords(data) {
  const tsv = wordsFromTsv(data);
  if (tsv.length) return tsv;
  if (Array.isArray(data?.words)) {
    const direct = data.words
      .map((word) => normalizeWord(word.text, word.confidence, word.bbox))
      .filter(Boolean);
    if (direct.length) return direct;
  }
  return wordsFromBlocks(data?.blocks);
}

function improveContrast(canvas) {
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("No se pudo preparar el canvas del OCR.");
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const pixels = image.data;
  const histogram = new Uint32Array(256);
  const count = canvas.width * canvas.height;
  let brightness = 0;

  for (let i = 0; i < pixels.length; i += 4) {
    const gray = Math.round(
      pixels[i] * 0.299 + pixels[i + 1] * 0.587 + pixels[i + 2] * 0.114,
    );
    histogram[gray]++;
    brightness += gray;
  }

  let low = 0;
  let high = 255;
  let total = 0;
  for (let i = 0; i < 256; i++) {
    total += histogram[i];
    if (total >= count * 0.02) {
      low = i;
      break;
    }
  }
  total = 0;
  for (let i = 255; i >= 0; i--) {
    total += histogram[i];
    if (total >= count * 0.02) {
      high = i;
      break;
    }
  }
  if (high - low < 24) {
    low = 0;
    high = 255;
  }

  const invert = brightness / Math.max(1, count) < 127;
  const range = Math.max(1, high - low);
  for (let i = 0; i < pixels.length; i += 4) {
    const gray = pixels[i] * 0.299 + pixels[i + 1] * 0.587 + pixels[i + 2] * 0.114;
    let value = Math.max(0, Math.min(255, ((gray - low) / range) * 255));
    if (invert) value = 255 - value;
    pixels[i] = pixels[i + 1] = pixels[i + 2] = Math.round(value);
    pixels[i + 3] = 255;
  }
  context.putImageData(image, 0, 0);
}

function toPdfQuad(word, viewport, canvas) {
  if (typeof viewport.convertToPdfPoint !== "function") {
    throw new Error("PDF.js no permite convertir coordenadas OCR al espacio del PDF.");
  }
  const sx = viewport.width / canvas.width;
  const sy = viewport.height / canvas.height;
  const { x0, y0, x1, y1 } = word.bbox;
  return [
    [x0 * sx, y0 * sy],
    [x1 * sx, y0 * sy],
    [x1 * sx, y1 * sy],
    [x0 * sx, y1 * sy],
  ].map(([x, y]) => viewport.convertToPdfPoint(x, y));
}

function projectQuad(quad, viewport) {
  if (typeof viewport.convertToViewportPoint !== "function") {
    throw new Error("PDF.js no permite proyectar el texto OCR al visor.");
  }
  return quad.map(([x, y]) => viewport.convertToViewportPoint(x, y));
}

function renderWords({ page, words, textLayer, viewport, languages, saveCache = true }) {
  const fragment = document.createDocumentFragment();
  for (const word of words) {
    const points = projectQuad(word.quad, viewport);
    const [origin, topRight, , bottomLeft] = points;
    const width = Math.max(1, Math.hypot(topRight[0] - origin[0], topRight[1] - origin[1]));
    const height = Math.max(1, Math.hypot(bottomLeft[0] - origin[0], bottomLeft[1] - origin[1]));
    const span = document.createElement("span");
    const a = (topRight[0] - origin[0]) / width;
    const b = (topRight[1] - origin[1]) / width;
    const c = (bottomLeft[0] - origin[0]) / height;
    const d = (bottomLeft[1] - origin[1]) / height;

    span.className = "ocr-text-span";
    span.dataset.ocrWord = "true";
    span.textContent = `${word.text} `;
    span.style.left = `${origin[0]}px`;
    span.style.top = `${origin[1]}px`;
    span.style.width = `${width}px`;
    span.style.height = `${height}px`;
    span.style.fontSize = `${Math.max(6, height * 0.9)}px`;
    span.style.fontFamily = "sans-serif";
    span.style.lineHeight = "1";
    span.style.whiteSpace = "pre";
    span.style.transform = `matrix(${a}, ${b}, ${c}, ${d}, 0, 0)`;
    span.style.transformOrigin = "0 0";
    span.style.color = "transparent";
    span.style.userSelect = "text";
    span.style.webkitUserSelect = "text";
    span.style.pointerEvents = "auto";
    fragment.appendChild(span);
  }

  // Una capa corrupta no se puede "rellenar" descartando cualquier palabra
  // que se solape con los spans dañados: se sustituye íntegramente al tener OCR.
  textLayer.replaceChildren(fragment);
  textLayer.dataset.ocrRepaired = "true";
  textLayer.dataset.ocrLanguages = languages.join("+");
  if (saveCache) pageCache.set(page, { words, languages });
  textLayer.style.userSelect = "text";
  textLayer.style.webkitUserSelect = "text";
  textLayer.style.pointerEvents = "auto";
}

export function applyCachedOCR({ page, textLayer, viewport }) {
  const cached = pageCache.get(page);
  if (!cached?.words?.length || !textLayer || !viewport) return false;
  renderWords({
    page, words: cached.words, textLayer, viewport,
    languages: cached.languages, saveCache: false,
  });
  return true;
}

async function repair(options) {
  const {
    textLayer, page, viewport, force = false,
    languages: languageChoice, onProgress, isCurrent,
  } = options || {};
  if (!textLayer || !page || !viewport) {
    throw new Error("Faltan página PDF, text layer o viewport para el OCR.");
  }
  if (typeof isCurrent === "function" && !isCurrent()) {
    return { repaired: false, cancelled: true, wordCount: 0 };
  }

  const languages = normalizeLanguages(languageChoice);
  const cached = pageCache.get(page);
  if (cached?.words?.length && (!force || cached.languages.join("+") === languages.join("+"))) {
    renderWords({
      page, words: cached.words, textLayer, viewport,
      languages: cached.languages, saveCache: false,
    });
    return { repaired: true, cached: true, wordCount: cached.words.length };
  }

  if (!force && !analyzeTextQuality(textLayer.textContent || "").isCorrupt) {
    return { repaired: false, skipped: true, wordCount: 0 };
  }

  const rotation = Number(viewport.rotation ?? page.rotate ?? 0);
  const baseViewport = page.getViewport({ scale: 1, rotation });
  const area = Math.max(1, baseViewport.width * baseViewport.height);
  const scale = Math.max(
    0.1,
    Math.min(
      4,
      MAX_DIMENSION / Math.max(baseViewport.width, baseViewport.height, 1),
      Math.sqrt(MAX_PIXELS / area),
    ),
  );
  const ocrViewport = page.getViewport({ scale, rotation });
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(ocrViewport.width);
  canvas.height = Math.ceil(ocrViewport.height);
  if (!canvas.width || !canvas.height) throw new Error("Tamaño de página no válido para OCR.");

  emitProgress(onProgress, "Preparando página para OCR", 0);
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("El navegador no pudo crear el canvas del OCR.");
  await page.render({ canvasContext: context, viewport: ocrViewport }).promise;
  if (typeof isCurrent === "function" && !isCurrent()) {
    return { repaired: false, cancelled: true, wordCount: 0 };
  }

  improveContrast(canvas);
  progressCallback = onProgress;
  try {
    emitProgress(onProgress, "Reconociendo texto", 0);
    const worker = await getWorker(languages);
    const response = await worker.recognize(canvas, {}, { blocks: true, text: true, tsv: true });
    const data = response?.data || response || {};
    const recognized = extractWords(data).filter((word) => (
      word.confidence == null || word.confidence === 0 || word.confidence >= MIN_CONFIDENCE
    ));

    if (!recognized.length) {
      return {
        repaired: false,
        wordCount: 0,
        error: "El OCR terminó, pero no encontró palabras legibles. Prueba otro idioma.",
      };
    }

    const words = recognized.map((word) => ({
      text: word.text,
      confidence: word.confidence,
      quad: toPdfQuad(word, ocrViewport, canvas),
    }));

    if (typeof isCurrent === "function" && !isCurrent()) {
      pageCache.set(page, { words, languages });
      return { repaired: false, cancelled: true, cached: true, wordCount: words.length };
    }

    renderWords({ page, words, textLayer, viewport, languages });
    emitProgress(onProgress, "Texto reconstruido", 1);
    return {
      repaired: true,
      wordCount: words.length,
      text: words.map((word) => word.text).join(" "),
      languages,
    };
  } finally {
    progressCallback = null;
  }
}

export function isTextLayerCorrupt(textLayer) {
  return analyzeTextQuality(textLayer?.textContent || "").isCorrupt;
}

export function repairTextLayerIfCorrupt(options) {
  const result = queue.then(() => repair(options), () => repair(options));
  queue = result.catch(() => {});
  return result;
}
