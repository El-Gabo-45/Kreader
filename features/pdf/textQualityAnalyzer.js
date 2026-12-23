/**
 * Analiza la fiabilidad de la capa de texto de PDF.js sin asumir que el PDF
 * use alfabeto latino. Detecta caracteres de reemplazo, controles, PUA y
 * secuencias típicas de texto mal decodificado (mojibake).
 * 
 * Analyzes the reliability of the PDF.js text layer without assuming that the PDF
 * uses the Latin alphabet. Detects replacement characters, controls, PUA, and
 * typical sequences of misdecoded text (mojibake).
 */
const CONTROL = new RegExp("[\\x00-\\x08\\x0b\\x0c\\x0e-\\x1f\\x7f-\\x9f]", "gu");
const PRIVATE_USE = /[\ue000-\uf8ff\u{f0000}-\u{ffffd}\u{100000}-\u{10fffd}]/gu;
const MOJIBAKE = /(?:Ã[\u00a0-\uffff]|Â[\u00a0-\uffff]|â€|ï¿½|ðŸ)/gu;
const ALNUM = /[\p{L}\p{N}]/gu;

function count(text, expression) {
  return (text.match(expression) || []).length;
}

function estimateTextDensity(items) {
  if (!Array.isArray(items) || !items.length) return 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const item of items) {
    const transform = item?.transform;
    if (!Array.isArray(transform) || transform.length < 6) continue;
    const x = Number(transform[4]);
    const y = Number(transform[5]);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  if (!Number.isFinite(minX)) return 0;
  const area = (maxX - minX) * (maxY - minY);
  return Number.isFinite(area) && area > 0 ? items.length / Math.max(area, 1) : 0;
}

export function analyzeTextQuality(value, textItems = []) {
  const text = String(value || "");
  const length = Array.from(text).length;
  const details = {
    length,
    replacementChars: count(text, /\ufffd/gu),
    controlChars: count(text, CONTROL),
    privateUseChars: count(text, PRIVATE_USE),
    mojibakeMarkers: count(text, MOJIBAKE),
    alnumChars: count(text, ALNUM),
    textDensity: estimateTextDensity(textItems),
  };

  if (!length) return { score: 0, isCorrupt: true, details };

  const replacementRatio = details.replacementChars / length;
  const controlRatio = details.controlChars / length;
  const privateRatio = details.privateUseChars / length;
  const alnumRatio = details.alnumChars / length;

  let score = 1;
  score -= replacementRatio * 0.7;
  score -= Math.min(controlRatio * 1.2, 0.8);
  score -= Math.min(privateRatio * 0.8, 0.6);
  score -= Math.min(details.mojibakeMarkers / length, 0.5);

  if (alnumRatio < 0.25 && length > 12) score -= 0.35;
  else if (alnumRatio < 0.4 && length > 80) score -= 0.15;

  // La densidad es solo una señal débil: tablas y diagramas suelen ser dispersos.
  if (details.textDensity < 0.0001 && textItems.length > 10) score -= 0.05;
  score = Math.max(0, Math.min(1, score));

  const isCorrupt =
    score < 0.7 ||
    details.replacementChars > 0 ||
    details.controlChars > 0 ||
    details.privateUseChars > Math.max(2, length * 0.05) ||
    details.mojibakeMarkers > 0;

  return { score, isCorrupt, details };
}

export default { analyzeTextQuality };
