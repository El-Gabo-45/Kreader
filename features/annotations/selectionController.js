const TEXT_SPAN_SELECTOR = ".textLayer span";
const TEXT_LAYER_SELECTOR = ".textLayer";
const MAX_EXCERPT_LENGTH = 200;
const SELECTION_SYNC_DELAY = 120;

import { annotations } from "./state.js";
import { renderAnnotations } from "./renderer.js";
import { viewerState, getColor } from "../../shared/state/viewerState.js";
import { createAnnotationId } from "../../shared/annotations/geometry.js";
import { getRangeViewportRect } from "../../shared/annotations/selectionGeometry.js";
import { saveActiveAnnotations } from "../../shared/storage/annotationStore.js";
import { getSelectionPopup, hideSelectionPopup } from "./selectionPopup.js";

export function initSelection({
  viewer,
  getCurrentPage,
  getCurrentRotation,
  onDictionaryLookup = null,
  onSpeakSelection = null,
}) {
  let selectionSyncTimer = null;
  let pointerIsDown = false;

  function getPdfViewer() {
    return viewer?.closest?.(".pdfviewer") ?? null;
  }

  function isViewerActive() {
    if (!viewer || !viewer.isConnected) return false;
    const pdfViewer = getPdfViewer();
    if (pdfViewer?.classList.contains("pdfviewer--epub")) return false;
    if (viewer.style.display !== "none") return true;
    const scrollContainer =
      pdfViewer?.querySelector?.("#scroll-container") ??
      document.getElementById("scroll-container");
    return Boolean(scrollContainer);
  }

  function buildSelectionPayload(range) {
    if (!isViewerActive()) return null;
    const textLayer = resolveTextLayer(range);
    if (!textLayer) return null;
    const pdfViewer = getPdfViewer();
    const insideViewer =
      viewer.contains(textLayer) || Boolean(pdfViewer && pdfViewer.contains(textLayer));
    if (!insideViewer) return null;

    const spans = Array.from(textLayer.querySelectorAll(TEXT_SPAN_SELECTOR));
    const pieces = [];
    spans.forEach((span, index) => {
      const offsets = getSpanOffsets(range, span);
      if (offsets) pieces.push({ spanIndex: index, ...offsets });
    });
    if (pieces.length === 0) return null;

    const rawText = range.toString?.() ?? "";
    const excerpt = rawText.replace(/\s+/g, " ").trim().slice(0, MAX_EXCERPT_LENGTH);
    if (!excerpt) return null;

    const page = getPageFromTextLayer(textLayer, getCurrentPage);
    const rotation = getCurrentRotation ? getCurrentRotation() : 0;
    return {
      page,
      rotation,
      excerpt,
      text: rawText.trim(),
      pieces,
      rect: getRangeViewportRect(range),
    };
  }

  function applySelectionPayload(payload, tool, color) {
    if (!payload || payload.pieces.length === 0) return;
    const thickness = viewerState.thickness?.[tool] ?? (tool === "underline" ? 2 : 10);
    const selectionId = createAnnotationId();
    const createdAt = Date.now();

    for (const [index, piece] of payload.pieces.entries()) {
      annotations.push({
        id: `${selectionId}-${index}`,
        selectionId,
        source: "selection",
        tool,
        color,
        thickness,
        page: payload.page,
        rotation: payload.rotation,
        spanIndex: piece.spanIndex,
        startOffset: piece.startOffset,
        endOffset: piece.endOffset,
        excerpt: payload.excerpt,
        createdAt,
      });
    }

    saveActiveAnnotations(annotations);
    document.dispatchEvent(new CustomEvent("kreader:annotations-changed"));
    renderAnnotations(viewer, payload.page);
    window.getSelection()?.removeAllRanges();
  }

  function showPopupForPayload(payload) {
    const popup = getSelectionPopup();
    const canSearch = Boolean(
      document.querySelector(".toolbar__button--search:not(:disabled)") &&
      document.querySelector(".toolbar__popup__search-input"),
    );
    popup.show({
      key: createPopupKey(payload),
      text: payload.text,
      rect: payload.rect,
      onHighlight: (color) => applySelectionPayload(payload, "highlight", color),
      onUnderline: (color) => applySelectionPayload(payload, "underline", color),
      onSearch: canSearch ? () => searchSelectedText(payload.excerpt) : undefined,
      onDictionary:
        typeof onDictionaryLookup === "function"
          ? () => onDictionaryLookup(payload.text || payload.excerpt, payload.rect)
          : undefined,
      onSpeak:
        typeof onSpeakSelection === "function"
          ? () => onSpeakSelection(payload.text || payload.excerpt)
          : undefined,
    });
  }

  function searchSelectedText(text) {
    const button = document.querySelector(".toolbar__button--search");
    const searchPopup = document.querySelector(".toolbar__popup--search");
    const input = document.querySelector(".toolbar__popup__search-input");
    if (!input || button?.disabled) return;

    if (searchPopup && !searchPopup.classList.contains("toolbar__popup--visible")) {
      button?.click?.();
      if (!searchPopup.classList.contains("toolbar__popup--visible")) {
        searchPopup.classList.add("toolbar__popup--visible");
      }
    }
    input.value = text;
    input.focus?.();
    input.select?.();
    input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  }

  function commitSelection() {
    if (!isViewerActive()) return;
    const popup = getSelectionPopup();
    const selection = window.getSelection();
    const range = getValidRange(selection);
    if (!range) {
      if (!popup.isInteracting()) popup.hide();
      return;
    }

    const payload = buildSelectionPayload(range);
    if (!payload) {
      if (!popup.isInteracting()) popup.hide();
      return;
    }

    clearSelectionSync();
    if (viewerState.tool) {
      hideSelectionPopup();
      applySelectionPayload(payload, viewerState.tool, getColor());
      return;
    }

    showPopupForPayload(payload);
  }

  function syncSelectionPopup() {
    if (!isViewerActive() || pointerIsDown) return;
    const popup = getSelectionPopup();
    if (popup.isInteracting()) return;

    const range = getValidRange(window.getSelection());
    if (!range) {
      popup.hide();
      return;
    }
    if (viewerState.tool) return;

    const payload = buildSelectionPayload(range);
    if (!payload) {
      popup.hide();
      return;
    }
    showPopupForPayload(payload);
  }

  function scheduleSelectionSync() {
    if (!isViewerActive()) return;
    clearSelectionSync();
    selectionSyncTimer = setTimeout(() => {
      selectionSyncTimer = null;
      syncSelectionPopup();
    }, SELECTION_SYNC_DELAY);
  }

  function clearSelectionSync() {
    if (selectionSyncTimer != null) {
      clearTimeout(selectionSyncTimer);
      selectionSyncTimer = null;
    }
  }

  document.addEventListener("pointerdown", () => {
    pointerIsDown = true;
  });
  document.addEventListener("pointerup", () => {
    pointerIsDown = false;
  });
  document.addEventListener("pointercancel", () => {
    pointerIsDown = false;
  });

  document.addEventListener("mouseup", commitSelection);
  document.addEventListener("touchend", commitSelection);
  document.addEventListener("selectionchange", scheduleSelectionSync);
  document.addEventListener("kreader:view-mode", () => {
    clearSelectionSync();
    pointerIsDown = false;
    hideSelectionPopup();
  });

  document.addEventListener("mousedown", (e) => {
    if (!viewerState.tool) return;
    const target = e.target;
    if (target && typeof target.closest === "function" && target.closest(TEXT_LAYER_SELECTOR)) {
      return;
    }
    window.getSelection()?.removeAllRanges();
  });
}

function createPopupKey(payload) {
  const pieces = payload.pieces
    .map((piece) => `${piece.spanIndex}:${piece.startOffset}-${piece.endOffset}`)
    .join(",");
  return `${payload.page}|${payload.rotation}|${payload.excerpt}|${pieces}`;
}

function getValidRange(selection) {
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
  const range = selection.getRangeAt(0);
  if (!range || range.collapsed) return null;
  return range;
}

function getElementForNode(node) {
  if (!node) return null;
  return node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
}

function resolveTextLayer(range) {
  const startLayer = getElementForNode(range.startContainer)?.closest?.(TEXT_LAYER_SELECTOR);
  const endLayer = getElementForNode(range.endContainer)?.closest?.(TEXT_LAYER_SELECTOR);
  return startLayer || endLayer || null;
}

function getPageFromTextLayer(textLayer, getCurrentPage) {
  const wrapper = textLayer.closest("[data-page]");
  if (wrapper) {
    const parsed = parseInt(wrapper.dataset.page, 10);
    if (Number.isFinite(parsed)) return parsed;
  }
  return getCurrentPage();
}

function getSpanOffsets(range, span) {
  const textNode = span.firstChild;
  if (textNode?.nodeType !== Node.TEXT_NODE) return null;

  const spanRange = document.createRange();
  spanRange.selectNodeContents(span);

  if (range.compareBoundaryPoints(Range.END_TO_START, spanRange) >= 0) return null;
  if (range.compareBoundaryPoints(Range.START_TO_END, spanRange) <= 0) return null;

  const startOffset = textNode === range.startContainer ? range.startOffset : 0;
  const endOffset = textNode === range.endContainer ? range.endOffset : textNode.length;

  if (startOffset >= endOffset) return null;
  return { startOffset, endOffset };
}
