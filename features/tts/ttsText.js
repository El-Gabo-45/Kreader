/**
 * Utilidades de texto para la lectura en voz alta: limpieza, extracción de
 * fragmentos cortos (frases o párrafos breves) y vista previa.
 */

const DEFAULT_MAX_CHARS = 220;
const DEFAULT_MIN_CHARS = 24;
const INVISIBLE_CHARS_RE = /[\u200B-\u200D\uFEFF]/g;
const CJK_CHAR_RE = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uac00-\ud7af]/;

function replaceControlChars(text) {
  let output = "";
  for (const char of text) {
    const code = char.charCodeAt(0);
    const isControl =
      code <= 0x08 ||
      code === 0x0b ||
      code === 0x0c ||
      (code >= 0x0e && code <= 0x1f) ||
      code === 0x7f;
    output += isControl ? " " : char;
  }
  return output;
}

export function normalizeTtsText(text) {
  return replaceControlChars(
    String(text ?? "")
      .replace(/\r\n?/g, "\n")
      .replace(/\u00a0/g, " ")
      .replace(INVISIBLE_CHARS_RE, ""),
  )
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function cleanFragment(text) {
  return normalizeTtsText(text).replace(/\n+/g, " ").replace(/\s+/g, " ").trim();
}

function segmentSentences(paragraph) {
  const clean = String(paragraph ?? "").trim();
  if (!clean) return [];
  try {
    if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
      const segmenter = new Intl.Segmenter(undefined, { granularity: "sentence" });
      const sentences = [];
      for (const part of segmenter.segment(clean)) {
        const value = String(part.segment || "").trim();
        if (value) sentences.push(value);
      }
      if (sentences.length > 0) return sentences;
    }
  } catch {
    // Intl.Segmenter puede no estar disponible en navegadores antiguos.
  }

  const sentences = [];
  let current = "";
  for (const char of clean) {
    current += char;
    if (/[.!?…]/.test(char)) {
      // Se agrupa la puntuación consecutiva (por ejemplo «...» o «?!»).
      continue;
    }
    if (/\s/.test(char)) {
      const trimmed = current.trim();
      if (/[.!?…]$/.test(trimmed)) {
        sentences.push(trimmed);
        current = "";
      }
    }
  }
  const rest = current.trim();
  if (rest) sentences.push(rest);
  return sentences;
}

function splitLongSentence(sentence, maxChars) {
  const pieces = [];
  let remaining = sentence.trim();
  while (remaining.length > maxChars) {
    const window = remaining.slice(0, maxChars + 1);
    let cut = -1;

    // Prioriza cortes en pausas naturales (coma, punto y coma, dos puntos).
    for (const pattern of [/[,;:]\s+/g, /\s+/g]) {
      let match;
      let candidate = -1;
      while ((match = pattern.exec(window))) {
        const end = match.index + match[0].length;
        if (end <= maxChars) candidate = end;
      }
      if (candidate > maxChars * 0.35) {
        cut = candidate;
        break;
      }
    }
    if (cut <= 0) cut = maxChars;

    const piece = remaining.slice(0, cut).trim();
    if (piece) pieces.push(piece);
    remaining = remaining.slice(cut).trim();
  }
  if (remaining) pieces.push(remaining);
  return pieces;
}

/**
 * Divide un texto en fragmentos aptos para sintetizar y reproducir en cola.
 * Respeta párrafos y frases, agrupa frases muy cortas y parte frases largas
 * sin superar `maxChars`.
 */
export function splitTtsText(
  text,
  { maxChars = DEFAULT_MAX_CHARS, minChars = DEFAULT_MIN_CHARS } = {},
) {
  const safeMax = Math.max(24, Math.floor(Number(maxChars) || DEFAULT_MAX_CHARS));
  const safeMin = Math.min(Math.max(0, Math.floor(Number(minChars) || 0)), safeMax - 1);
  const normalized = normalizeTtsText(text);
  if (!normalized) return [];

  const units = [];
  const paragraphs = normalized.split(/\n+/);
  for (const paragraph of paragraphs) {
    const trimmed = paragraph.trim();
    if (!trimmed) continue;
    for (const sentence of segmentSentences(trimmed)) {
      const clean = cleanFragment(sentence);
      if (!clean) continue;
      for (const piece of splitLongSentence(clean, safeMax)) {
        const fragment = cleanFragment(piece);
        if (fragment) units.push(fragment);
      }
    }
  }

  // En japonés, chino y coreano una frase completa suele ocupar pocos caracteres;
  // un umbral menor evita agrupar toda la sección en un único fragmento.
  const mergeMin = CJK_CHAR_RE.test(normalized) ? Math.min(safeMin, 8) : safeMin;
  const fragments = [];
  let current = "";
  const flush = () => {
    const clean = cleanFragment(current);
    if (clean) fragments.push(clean);
    current = "";
  };

  for (const unit of units) {
    if (!current) {
      current = unit;
      continue;
    }
    const combined = `${current} ${unit}`;
    const shouldMerge =
      combined.length <= safeMax && (current.length < mergeMin || unit.length < mergeMin);
    if (shouldMerge) current = combined;
    else {
      flush();
      current = unit;
    }
  }
  flush();

  return fragments;
}

export function getPreviewText(text, maxLength = 320) {
  const clean = normalizeTtsText(text);
  if (!clean) return "";
  const limit = Math.max(20, Math.floor(Number(maxLength) || 320));
  const flattened = clean.replace(/\s*\n+\s*/g, " ");
  if (flattened.length <= limit) return flattened;
  const cut = flattened.slice(0, limit);
  const lastSpace = cut.lastIndexOf(" ");
  const preview = lastSpace > limit * 0.6 ? cut.slice(0, lastSpace) : cut;
  return `${preview.trimEnd()}…`;
}
