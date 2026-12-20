import { createWorker, setLogging } from "tesseract.js";

setLogging(true);

const CONTROL_CHAR_RE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g;

function hasGarbagePatterns(text) {
  if (!text || text.trim().length < 3) return true;

  const controlChars = (text.match(CONTROL_CHAR_RE) || []).length;
  if (controlChars > 0) return true;

  const repeatedRuns = (text.match(/(.)\1{3,}/g) || []).length;
  if (repeatedRuns > 1) return true;

  const words = text.split(/\s+/).filter((w) => w.length > 0);
  if (words.length === 0) return true;

  let garbageWords = 0;
  let alnumChars = 0;
  let totalChars = text.length;

  for (const w of words) {
    const alnum = (w.match(/[A-Za-zÀ-ÿ0-9]/g) || []).length;
    alnumChars += alnum;
    if (w.length > 2 && alnum / w.length < 0.5) garbageWords++;
  }

  const alnumRatio = totalChars > 0 ? alnumChars / totalChars : 0;

  if (alnumRatio < 0.3 && totalChars > 50) return true;

  if (garbageWords / words.length > 0.1) return true;

  return false;
}

export function isTextLayerCorrupt(textLayer) {
  return hasGarbagePatterns(textLayer.textContent || "");
}

function cleanSpanText(text) {
  return text.replace(CONTROL_CHAR_RE, "").replace(/\s+/g, " ").trim();
}

function rectsOverlap(a, b) {
  return !(a.x1 <= b.x0 || a.x0 >= b.x1 || a.y1 <= b.y0 || a.y0 >= b.y1);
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
      bbox: {
        x0: left,
        y0: top,
        x1: left + width,
        y1: top + height,
      },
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
        const conf = w.confidence ?? w.conf ?? 0;
        words.push({
          text: String(w.text).trim(),
          confidence: conf,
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

export async function repairTextLayerIfCorrupt({ textLayer, page, _viewport, force = false }) {
  const text = textLayer.textContent || "";
  if (!force && !hasGarbagePatterns(text)) return false;

  console.log("[OCR] Limpiando text layer y rellenando con OCR donde falte texto");

  // Paso 1: Limpiar spans existentes (quitar caracteres de control)
  const existingSpans = textLayer.querySelectorAll("span");
  const existingRects = [];
  let cleaned = 0;
  let removed = 0;

  const textLayerRect = textLayer.getBoundingClientRect();

  for (const span of existingSpans) {
    const original = span.textContent || "";
    const cleanedText = cleanSpanText(original);

    if (cleanedText.length === 0) {
      span.remove();
      removed++;
    } else {
      span.textContent = cleanedText;
      cleaned++;
      const spanRect = span.getBoundingClientRect();
      existingRects.push({
        x0: spanRect.left - textLayerRect.left,
        y0: spanRect.top - textLayerRect.top,
        x1: spanRect.right - textLayerRect.left,
        y1: spanRect.bottom - textLayerRect.top,
      });
    }
  }

  console.log(`[OCR] Limpieza: ${cleaned} spans limpiados, ${removed} spans vacíos eliminados`);

  // Paso 2: Usar OCR para rellenar las zonas del documento sin texto embebido
  console.log(
    `[OCR] Texto embebido limpio: ${textLayer.textContent.length} chars, ejecutando OCR para rellenar zonas vacías`,
  );

  try {
    const workerInst = await createWorker("spa");

    const ocrScale = 5;
    const ocrViewport = page.getViewport({ scale: ocrScale });

    const ocrCanvas = document.createElement("canvas");
    ocrCanvas.width = ocrViewport.width;
    ocrCanvas.height = ocrViewport.height;

    await page.render({
      canvasContext: ocrCanvas.getContext("2d"),
      viewport: ocrViewport,
    }).promise;

    // Preprocesar: escala de grises + umbral para mejorar reconocimiento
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
    let ocrWords = extractWordsFromTSV(res);
    if (ocrWords.length === 0 && res.blocks) {
      const blockWords = extractWordsFromBlocks(res.blocks);
      if (blockWords.length > 0) {
        console.log(`[OCR] TSV falló, usando bloques: ${blockWords.length} palabras`);
        ocrWords.push(...blockWords);
      }
    }

    const MIN_CONFIDENCE = 40;
    ocrWords = ocrWords.filter((w) => {
      if (w.confidence == null || w.confidence === 0) return true;
      return w.confidence >= MIN_CONFIDENCE;
    });

    // Filtrar palabras que son solo basura (símbolos sin letras)
    ocrWords = ocrWords.filter((w) => {
      const hasLetter = /[A-Za-zÀ-ÿ0-9]/.test(w.text);
      return hasLetter;
    });

    const scaleFactor = 1 / ocrScale;
    let inserted = 0;

    for (const word of ocrWords) {
      const wordRect = {
        x0: word.bbox.x0 * scaleFactor,
        y0: word.bbox.y0 * scaleFactor,
        x1: word.bbox.x1 * scaleFactor,
        y1: word.bbox.y1 * scaleFactor,
      };

      // Verificar si esta palabra de OCR ya está cubierta por texto embebido
      const covered = existingRects.some((r) => rectsOverlap(wordRect, r));
      if (covered) continue;

      const span = document.createElement("span");
      span.textContent = word.text + " ";
      span.style.position = "absolute";
      span.style.left = wordRect.x0 + "px";
      span.style.top = wordRect.y0 + "px";
      span.style.width = wordRect.x1 - wordRect.x0 + "px";
      span.style.height = wordRect.y1 - wordRect.y0 + "px";
      span.style.fontSize = (wordRect.y1 - wordRect.y0) * 0.9 + "px";
      span.style.lineHeight = "1";
      span.style.whiteSpace = "pre";
      span.style.userSelect = "text";
      span.style.webkitUserSelect = "text";
      span.style.pointerEvents = "auto";
      textLayer.appendChild(span);
      inserted++;
    }

    console.log(`[OCR] ${inserted} palabras de OCR insertadas`);
  } catch (err) {
    console.error("OCR fallback failed:", err);
  }

  // Paso 3: Asegurar seleccionabilidad en todo el text layer
  textLayer.style.userSelect = "text";
  textLayer.style.webkitUserSelect = "text";
  textLayer.style.pointerEvents = "auto";

  for (const span of textLayer.querySelectorAll("span")) {
    span.style.userSelect = "text";
    span.style.webkitUserSelect = "text";
    span.style.pointerEvents = "auto";
    // Añadir espacio al final para que copy-paste no concatene palabras
    if (span.textContent && !span.textContent.endsWith(" ")) {
      span.textContent = span.textContent + " ";
    }
  }

  console.log(`[OCR] Text layer preparado`);
  return true;
}
