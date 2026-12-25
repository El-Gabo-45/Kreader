/**
 * Utilidades de fragmentos TTS: división del texto, localización de rangos en
 * el mapa de texto, estado del fragmento actual y sincronización visual.
 */

import { getSelectionRange, isSelectionVisibleForRenderer } from "./ttsVisibility.js";
import { isEpubRenderer } from "./ttsExtractor.js";
import { createDomRangesForSpan, findFragmentRange } from "./ttsTextMap.js";
import { saveActiveReadingProgress } from "../../shared/storage/readingProgress.js";

export function createTtsChunkContext({ state, splitText, highlighter, renderSource }) {
  function splitChunkText(text) {
    return splitText(text)
      .map((fragment) => String(fragment || "").trim())
      .filter(Boolean);
  }

  function indexFragmentMatches(textMap, fragments) {
    if (!textMap?.positions?.length) return fragments.map(() => null);
    let cursor = 0;
    return fragments.map((fragment) => {
      const match = findFragmentRange(textMap, fragment, cursor);
      if (match) cursor = match.end;
      return match;
    });
  }

  function applyChunkState(chunk, fragments = null) {
    const list = fragments || splitChunkText(chunk?.text || "");
    state.chunk = chunk || null;
    state.fragments = list;
    state.fragmentIndex = 0;
    state.fragmentMatches = indexFragmentMatches(chunk?.textMap, list);
    state.source = chunk?.text
      ? {
          text: chunk.text,
          label: chunk.label || "",
          kind: chunk.kind || "document",
        }
      : null;
    renderSource();
  }

  function clearNarrationHighlight() {
    try {
      highlighter.clear?.();
    } catch {
      // El resaltado es auxiliar y no debe interrumpir la lectura.
    }
  }

  function showFragmentHighlight(index) {
    const match = state.fragmentMatches?.[index];
    const map = state.chunk?.textMap;
    if (!match || !map?.positions?.length) {
      clearNarrationHighlight();
      return;
    }
    const ranges = createDomRangesForSpan(map, match.start, match.end);
    if (ranges.length === 0) {
      clearNarrationHighlight();
      return;
    }
    try {
      highlighter.show?.(ranges);
    } catch {
      clearNarrationHighlight();
    }
  }

  function syncNarrationPosition(renderer, page, total) {
    const safePage = Math.max(1, Math.round(Number(page) || 1));
    const safeTotal = Math.max(safePage, Math.round(Number(total) || safePage));
    try {
      const docType = isEpubRenderer(renderer) ? "epub" : "pdf";
      saveActiveReadingProgress(docType, { page: safePage });
    } catch {
      // Sin almacenamiento disponible: la lectura continúa igualmente.
    }
    try {
      document.dispatchEvent(
        new CustomEvent("kreader:page-sync", {
          detail: { page: safePage, total: safeTotal },
        }),
      );
    } catch {
      // Entornos sin CustomEvent (pruebas mínimas).
    }
  }

  return {
    splitChunkText,
    indexFragmentMatches,
    applyChunkState,
    clearNarrationHighlight,
    showFragmentHighlight,
    syncNarrationPosition,
  };
}
