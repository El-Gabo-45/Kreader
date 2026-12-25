/**
 * Vista previa de la fuente TTS y lectura de la selección activa del
 * renderizador, incluyendo el refresco diferido tras cambios de página.
 */

import { captureTtsSource, isEpubRenderer } from "./ttsExtractor.js";
import { getSelectionRange, isSelectionVisibleForRenderer } from "./ttsVisibility.js";
import { t } from "../../shared/i18n/index.js";

export function createTtsSourcePreview({ state, getRenderer, renderSource }) {
  let sourceSeq = 0;
  let previewRefreshTimer = null;

  function getSelectionRangeFromScope(scope) {
    try {
      const selection = scope?.getSelection?.() || scope?.defaultView?.getSelection?.() || null;
      return getSelectionRange(selection);
    } catch {
      return null;
    }
  }

  function getActiveSelectionRange(renderer) {
    if (isEpubRenderer(renderer)) {
      const contents = renderer?.getView?.()?.renderer?.getContents?.() || [];
      for (const content of contents) {
        const range = getSelectionRangeFromScope(content?.doc);
        if (!range) continue;
        if (!isSelectionVisibleForRenderer(renderer, range)) continue;
        return range;
      }
    }
    const range = getSelectionRangeFromScope(globalThis);
    if (!range) return null;
    if (!isSelectionVisibleForRenderer(renderer, range)) return null;
    return range;
  }

  function getRangeText(range) {
    try {
      return String(range?.toString?.() || "").trim();
    } catch {
      return "";
    }
  }

  async function refreshSourcePreview() {
    const seq = ++sourceSeq;
    const renderer = getRenderer?.();
    if (!renderer || renderer.isLoaded?.() === false) {
      state.source = null;
      renderSource();
      return null;
    }
    try {
      const source = await captureTtsSource(renderer);
      if (seq !== sourceSeq) return source;
      if (state.phase === "idle") {
        state.source = source;
        renderSource();
      }
      return source;
    } catch (error) {
      if (seq !== sourceSeq) return null;
      console.warn(t("tts.extractError"), error);
      if (state.phase === "idle") {
        state.source = null;
        renderSource();
      }
      return null;
    }
  }


  function schedulePreviewRefresh() {
    if (!state.open || state.phase !== "idle") return;
    if (previewRefreshTimer != null) clearTimeout(previewRefreshTimer);
    previewRefreshTimer = setTimeout(() => {
      previewRefreshTimer = null;
      if (state.open && state.phase === "idle") void refreshSourcePreview();
    }, 120);
  }

  function onPageSync() {
    schedulePreviewRefresh();
  }

  function onDocumentScroll() {
    schedulePreviewRefresh();
  }

  return {
    getActiveSelectionRange,
    getRangeText,
    refreshSourcePreview,
    schedulePreviewRefresh,
    onPageSync,
    onDocumentScroll,
    invalidateSourcePreview() {
      sourceSeq += 1;
    },
    destroyPreview() {
      sourceSeq += 1;
      if (previewRefreshTimer != null) {
        clearTimeout(previewRefreshTimer);
        previewRefreshTimer = null;
      }
    },
  };
}
