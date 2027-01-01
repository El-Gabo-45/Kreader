/**
 * Palabra bajo el puntero usando el escáner de Yomitan (TextSourceGenerator +
 * TextSourceRange + DOMTextScanner), adaptado para Kreader.
 */

import { getRangeViewportRect } from "../../shared/annotations/selectionGeometry.js";
import { clearDictionaryHighlight, showDictionaryHighlight } from "./dictionaryHighlighter.js";
import { DOMTextScanner } from "./yomitan/dom/dom-text-scanner.js";
import { TextSourceGenerator } from "./yomitan/dom/text-source-generator.js";
import {
  isCodePointJapanese,
  isCodePointKana,
  isCodePointKanji,
} from "./yomitan/language/ja/japanese.js";
import { isCodePointKorean } from "./yomitan/language/ko/korean.js";

const generator = new TextSourceGenerator();
// Valor por defecto de scanning.length en Yomitan.
const SCAN_LENGTH = 16;
const BLOCKED = "script, style, noscript, textarea, input, select, option, button, rt, rp";

function isLookupRange(range, doc) {
  const node = range?.startContainer;
  const element = node?.nodeType === 3 ? node.parentElement : node;
  if (!element || element.closest(BLOCKED)) return false;
  if (element.closest(".textLayer")) return true;
  return doc !== document;
}

function isCharacterResolutionText(text) {
  const first = Array.from(String(text || ""))[0];
  if (!first) return false;
  const codePoint = first.codePointAt(0);
  if (typeof codePoint !== "number") return false;
  return (
    isCodePointKana(codePoint) ||
    isCodePointKanji(codePoint) ||
    isCodePointJapanese(codePoint) ||
    isCodePointKorean(codePoint)
  );
}

function getWordPrefixLength(text) {
  const characters = Array.from(String(text || ""));
  let length = 0;
  for (let index = 0; index < characters.length; index += 1) {
    const character = characters[index];
    if (DOMTextScanner.isWordDelimiter(character)) {
      if (DOMTextScanner.isSingleQuote(character)) {
        const previous = characters[index - 1];
        const next = characters[index + 1];
        if (
          previous &&
          next &&
          !DOMTextScanner.isWordDelimiter(previous) &&
          !DOMTextScanner.isWordDelimiter(next)
        ) {
          length += character.length;
          continue;
        }
      }
      break;
    }
    length += character.length;
  }
  return length;
}

function trimSourceToCodePoints(source, length) {
  const count = Math.max(0, Number(length) || 0);
  if (count <= 0) return;
  const currentLength = Array.from(source.text()).length;
  if (count >= currentLength) return;
  source.setEndOffset(count, false, false);
}

function highlightSourceRange(source, doc) {
  try {
    const range = source.range.cloneRange();
    const ownerDocument =
      doc ||
      range.startContainer?.ownerDocument ||
      range.startContainer?.parentNode?.ownerDocument ||
      null;
    showDictionaryHighlight(range, ownerDocument);
  } catch {
    // El resaltado es una ayuda visual; no debe impedir la consulta.
  }
}

function openTextSource(doc, x, y) {
  const px = Number(x);
  const py = Number(y);
  if (!doc || !Number.isFinite(px) || !Number.isFinite(py)) return null;

  let source = null;
  try {
    source = generator.getRangeFromPoint(px, py, {
      deepContentScan: false,
      normalizeCssZoom: false,
      language: doc.documentElement?.lang || "",
      browser: typeof navigator !== "undefined" ? navigator.userAgent.toLowerCase() : "",
      document: doc,
    });
    if (!source || source.type !== "range" || !isLookupRange(source.range, doc)) {
      source?.cleanup?.();
      return null;
    }

    // Igual que TextScanner de Yomitan: en idiomas sin espacios (ja/zh/ko) se
    // empieza en el puntero con resolución por carácter; en idiomas con
    // espacios se retrocede al inicio de la palabra y se escanea hacia delante.
    const probe = source.clone();
    probe.setEndOffset(SCAN_LENGTH, false, false);
    const probeText = probe.text();
    const characterResolution = isCharacterResolutionText(probeText);

    if (!characterResolution) {
      source.setStartOffset(SCAN_LENGTH, false, true);
    }
    source.setEndOffset(SCAN_LENGTH, false, false);

    let text = source.text();
    if (!characterResolution) {
      const prefixLength = getWordPrefixLength(text);
      if (prefixLength > 0) {
        const before = text;
        source.setEndOffset(prefixLength, false, false);
        text = source.text() || before.slice(0, prefixLength);
      }
    }

    if (!text.trim()) {
      source.cleanup?.();
      return null;
    }
    return { source, text, characterResolution };
  } catch {
    source?.cleanup?.();
    return null;
  }
}

/**
 * Devuelve { text, rect } para la palabra bajo (x, y) en el documento dado.
 * El texto en idiomas sin espacios puede ser el prefijo escaneado; el
 * servicio de diccionarios aplica la deinflexión de Yomitan para resolverlo.
 */
export function getWordAtPoint(doc, x, y) {
  clearDictionaryHighlight();
  const opened = openTextSource(doc, x, y);
  if (!opened) return null;
  const { source, text } = opened;
  try {
    highlightSourceRange(source, doc);
    return { text: text.trim(), rect: getRangeViewportRect(source.range, doc) };
  } catch {
    return null;
  } finally {
    source.cleanup?.();
  }
}

/**
 * Variante asíncrona que usa la resolución del diccionario (deinflexión y
 * prefijos de Yomitan) para recortar el rango al término realmente consultado.
 */
export async function resolveWordAtPoint(doc, x, y, resolve) {
  clearDictionaryHighlight();
  const opened = openTextSource(doc, x, y);
  if (!opened) return null;
  const { source, text, characterResolution } = opened;
  try {
    let finalText = text.trim();
    if (typeof resolve === "function") {
      let result = null;
      try {
        result = await resolve(finalText);
      } catch {
        // lookupPopup mostrará el error; aquí seguimos con el texto escaneado.
      }
      const matchedLength = Number(result?.matchedLength);
      if (Number.isInteger(matchedLength) && matchedLength > 0) {
        trimSourceToCodePoints(source, matchedLength);
        finalText = Array.from(finalText).slice(0, matchedLength).join("").trim();
      } else if (characterResolution) {
        // Sin coincidencia en idiomas sin espacios: no resaltar toda la
        // frase escaneada, solo el carácter señalado.
        trimSourceToCodePoints(source, 1);
        finalText = Array.from(finalText).slice(0, 1).join("").trim();
      }
    }
    if (!finalText) {
      clearDictionaryHighlight();
      return null;
    }
    // El resaltado se aplica cuando ya conocemos el término resuelto, nunca
    // sobre el rango completo escaneado antes de la consulta.
    highlightSourceRange(source, doc);
    try {
      return { text: finalText, rect: getRangeViewportRect(source.range, doc) };
    } catch {
      return { text: finalText, rect: null };
    }
  } finally {
    source.cleanup?.();
  }
}
