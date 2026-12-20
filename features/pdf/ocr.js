import { createWorker, setLogging } from "tesseract.js";

setLogging(false);

const CONTROL_CHAR_RE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g;

function hasGarbagePatterns(text) {
  if (!text || text.trim().length < 3) return true;
  const controlChars = (text.match(CONTROL_CHAR_RE) || []).length;
  if (controlChars > 0) return true;
  const words = text.split(/\s+/).filter((w) => w.length > 0);
  if (words.length === 0) return true;
  let garbageWords = 0;
  for (const w of words) {
    const alnum = (w.match(/[A-Za-zÀ-ÿ0-9]/g) || []).length;
    if (w.length > 2 && alnum / w.length < 0.5) garbageWords++;
  }
  if (garbageWords / words.length > 0.1) return true;
  return false;
}

export function isTextLayerCorrupt(textLayer) {
  return hasGarbagePatterns(textLayer?.textContent || "");
}

function cleanSpanText(text) {
  return text.replace(CONTROL_CHAR_RE, "").replace(/\s+/g, " ").trim();
}

/**
 * Limpia caracteres de control de los spans existentes en el text layer.
 * Útil para PDFs con ToUnicode roto que dejan basura de control mezclada.
 */
export function cleanTextLayer(textLayer) {
  if (!textLayer) return { cleaned: 0, removed: 0 };

  const spans = textLayer.querySelectorAll("span");
  let cleaned = 0;
  let removed = 0;

  for (const span of spans) {
    const original = span.textContent || "";
    const cleanedText = cleanSpanText(original);
    if (cleanedText.length === 0) {
      span.remove();
      removed++;
    } else {
      span.textContent = cleanedText;
      cleaned++;
    }
  }

  textLayer.style.userSelect = "text";
  textLayer.style.webkitUserSelect = "text";
  textLayer.style.pointerEvents = "auto";

  return { cleaned, removed };
}

/**
 * OCR bajo demanda para rellenar texto en páginas que carecen de capa de texto embebido.
 * Solo se ejecuta cuando el usuario lo solicita explícitamente.
 */
export async function runOCR({
  textLayer,
  page,
  viewport,
  force = false,
  languages = ["spa"],
  _onProgress,
  isCurrent,
}) {
  if (!textLayer || !page || !viewport) {
    throw new Error("Faltan página PDF, text layer o viewport para el OCR.");
  }
  if (typeof isCurrent === "function" && !isCurrent()) {
    return { repaired: false, cancelled: true, wordCount: 0 };
  }

  const text = textLayer.textContent || "";
  if (!force && !hasGarbagePatterns(text)) {
    return { repaired: false, skipped: true, wordCount: 0 };
  }

  try {
    const workerInst = await createWorker(languages.join("+"));

    const ocrScale = 3;
    const ocrViewport = page.getViewport({ scale: ocrScale, rotation: viewport.rotation ?? 0 });

    const ocrCanvas = document.createElement("canvas");
    ocrCanvas.width = Math.ceil(ocrViewport.width);
    ocrCanvas.height = Math.ceil(ocrViewport.height);

    await page.render({
      canvasContext: ocrCanvas.getContext("2d"),
      viewport: ocrViewport,
    }).promise;

    // Preprocesar: escala de grises + umbral binario
    const ctx = ocrCanvas.getContext("2d");
    const imageData = ctx.getImageData(0, 0, ocrCanvas.width, ocrCanvas.height);
    const data = imageData.data;
    for (let i = 0; i < data.length; i += 4) {
      const gray = data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
      const v = gray > 128 ? 255 : 0;
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = v;
      data[i + 3] = 255;
    }
    ctx.putImageData(imageData, 0, 0);

    const result = await workerInst.recognize(ocrCanvas, undefined, {
      blocks: true,
      words: true,
      psm: 6,
    });

    await workerInst.terminate();

    const res = result.data || result;
    const ocrWords = extractWordsFromTSV(res);
    if (ocrWords.length === 0 && res.blocks) {
      const blockWords = extractWordsFromBlocks(res.blocks);
      if (blockWords.length > 0) {
        console.log(`[OCR] TSV falló, usando bloques: ${blockWords.length} palabras`);
        ocrWords.push(...blockWords);
      }
    }

    const MIN_CONFIDENCE = 40;
    const filtered = ocrWords
      .filter((w) => {
        if (w.confidence == null || w.confidence === 0) return true;
        return w.confidence >= MIN_CONFIDENCE;
      })
      .filter((w) => /[A-Za-zÀ-ÿ0-9]/.test(w.text));

    const scaleFactor = 1 / ocrScale;
    let inserted = 0;

    for (const word of filtered) {
      const x0 = word.bbox.x0 * scaleFactor;
      const y0 = word.bbox.y0 * scaleFactor;
      const x1 = word.bbox.x1 * scaleFactor;
      const y1 = word.bbox.y1 * scaleFactor;

      const span = document.createElement("span");
      span.textContent = word.text + " ";
      span.style.position = "absolute";
      span.style.left = x0 + "px";
      span.style.top = y0 + "px";
      span.style.width = x1 - x0 + "px";
      span.style.height = y1 - y0 + "px";
      span.style.fontSize = (y1 - y0) * 0.9 + "px";
      span.style.lineHeight = "1";
      span.style.whiteSpace = "pre";
      span.style.userSelect = "text";
      span.style.webkitUserSelect = "text";
      span.style.pointerEvents = "auto";
      textLayer.appendChild(span);
      inserted++;
    }

    textLayer.style.userSelect = "text";
    textLayer.style.webkitUserSelect = "text";
    textLayer.style.pointerEvents = "auto";

    console.log(`[OCR] ${inserted} palabras insertadas`);
    return { repaired: true, wordCount: inserted };
  } catch (err) {
    console.error("OCR failed:", err);
    return { repaired: false, wordCount: 0, error: err.message };
  }
}

function extractWordsFromTSV(data) {
  if (!data || !data.tsv) return [];
  const lines = data.tsv.split("\n").filter((l) => l.trim());
  if (lines.length < 2) return [];
  const words = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split("\t");
    if (cols.length < 12) continue;
    const text = cols[11] || "";
    if (!text.trim()) continue;
    const left = parseInt(cols[6], 10) || 0;
    const top = parseInt(cols[7], 10) || 0;
    const width = parseInt(cols[8], 10) || 0;
    const height = parseInt(cols[9], 10) || 0;
    if (width <= 0 || height <= 0) continue;
    words.push({
      text: text.trim(),
      bbox: { x0: left, y0: top, x1: left + width, y1: top + height },
    });
  }
  return words;
}

function extractWordsFromBlocks(blocks) {
  const words = [];
  function walk(node) {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node.words)) {
      for (const w of node.words) {
        if (!w || !w.text || !w.bbox) continue;
        words.push({
          text: String(w.text).trim(),
          confidence: w.confidence ?? w.conf ?? 0,
          bbox: {
            x0: w.bbox.x0 ?? w.bbox.left ?? 0,
            y0: w.bbox.y0 ?? w.bbox.top ?? 0,
            x1: w.bbox.x1 ?? (w.bbox.left ?? 0) + (w.bbox.width ?? 0),
            y1: w.bbox.y1 ?? (w.bbox.top ?? 0) + (w.bbox.height ?? 0),
          },
        });
      }
      return;
    }
    for (const key of ["paragraphs", "paras", "lines", "blocks"]) {
      if (Array.isArray(node[key])) {
        for (const child of node[key]) walk(child);
      }
    }
  }
  for (const block of blocks) walk(block);
  return words;
}
