/**
 * features/pdf/textQualityAnalyzer.js
 *
 * Analiza la calidad del texto extraído por PDF.js sin usar IA.
 *
 * Detecta:
 * - Porcentaje de caracteres de reemplazo (� U+FFFD)
 * - Caracteres de control inesperados
 * - Caracteres Unicode de uso privado sospechosos (Private Use Area)
 * - Cantidad de texto recuperado
 * - Consistencia entre el texto y su distribución espacial
 *
 * Devuelve una puntuación de 0 a 1 y una bandera booleana `isCorrupt`.
 * Cuanto menor sea la puntuación, peor es la calidad del texto extraído.
 */

const REPLACEMENT_CHAR = "\ufffd";
const CONTROL_CHAR_RE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/;
const PRIVATE_USE_AREA_RE = /[\ue000-\uf8ff]/;

function countReplacementChars(text) {
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 0xfffd) count++;
  }
  return count;
}

function countControlChars(text) {
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    if (CONTROL_CHAR_RE.test(text[i])) count++;
  }
  return count;
}

function countPrivateUseChars(text) {
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    if (PRIVATE_USE_AREA_RE.test(text[i])) count++;
  }
  return count;
}

function countAlnumChars(text) {
  let count = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (
      (code >= 0x30 && code <= 0x39) || // 0-9
      (code >= 0x41 && code <= 0x5a) || // A-Z
      (code >= 0x61 && code <= 0x7a) || // a-z
      (code >= 0xc0 && code <= 0xff) || // Latin-1 Supplement
      (code >= 0x100 && code <= 0x17f) // Latin Extended-A
    ) {
      count++;
    }
  }
  return count;
}

function estimateTextDensity(textItems) {
  if (!textItems || textItems.length === 0) return 0;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const item of textItems) {
    const transform = item.transform || [1, 0, 0, 1, 0, 0];
    const x = transform[4];
    const y = transform[5];

    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  const width = maxX - minX;
  const height = maxY - minY;
  const area = width * height;

  if (area <= 0) return 0;

  return textItems.length / Math.max(area, 1);
}

/**
 * Analiza la calidad del texto extraído de una página PDF.
 *
 * @param {string} extractedText - Texto plano extraído
 * @param {Array} textItems - Items de getTextContent().items con transform, str, dir, etc.
 * @returns {Object} { score: number, isCorrupt: boolean, details: Object }
 */
export function analyzeTextQuality(extractedText, textItems = []) {
  const text = extractedText || "";
  const length = text.length;

  const details = {
    length,
    replacementChars: 0,
    controlChars: 0,
    privateUseChars: 0,
    alnumChars: 0,
    textDensity: 0,
  };

  if (length === 0) {
    return { score: 0, isCorrupt: true, details };
  }

  details.replacementChars = countReplacementChars(text);
  details.controlChars = countControlChars(text);
  details.privateUseChars = countPrivateUseChars(text);
  details.alnumChars = countAlnumChars(text);

  const replacementRatio = details.replacementChars / length;
  const controlRatio = details.controlChars / length;
  const privateUseRatio = details.privateUseChars / length;
  const alnumRatio = details.alnumChars / length;

  details.textDensity = estimateTextDensity(textItems);

  // Puntuación compuesta: 1 = texto bueno, 0 = texto muy corrupto
  let score = 1;

  score -= replacementRatio * 0.5;

  // Cualquier carácter de control es sospechoso: penalizar fuertemente
  if (controlRatio > 0) {
    score -= Math.min(controlRatio * 0.8, 0.6);
  }

  score -= privateUseRatio * 0.2;

  // Si hay muy poco texto alfanumérico, bajar la puntuación
  if (alnumRatio < 0.3 && length > 10) {
    score -= 0.3;
  }

  // Si la densidad de texto es muy baja, puede indicar glifos sueltos sin mapeo
  if (details.textDensity < 0.001 && textItems.length > 5) {
    score -= 0.1;
  }

  score = Math.max(0, Math.min(1, score));

  // Umbral: menor a 0.6 se considera corrupto (más sensible)
  const isCorrupt = score < 0.6 || details.controlChars > 0;

  return { score, isCorrupt, details };
}

export default {
  analyzeTextQuality,
};
