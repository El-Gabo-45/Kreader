import { viewerState, getColor } from "../../shared/state/viewerState.js";
import {
  ANNOTATION_TOOLS,
  createAnnotationId,
} from "../../shared/annotations/geometry.js";
import { getRangeViewportRect } from "../../shared/annotations/selectionGeometry.js";
import { t } from "../../shared/i18n/index.js";
import { getSelectionPopup, hideSelectionPopup } from "../annotations/selectionPopup.js";
import { searchTextInPopup } from "./epubSearch.js";
import {
  drawHighlight,
  drawUnderline,
  getThickness,
  paintFixedAnnotations,
} from "./epubAnnotationPainting.js";
import {
  normalizeInitialAnnotation,
  resolveChapterLabel,
  resolveDocumentIndex,
} from "./epubAnnotationModel.js";

export { drawHighlight, drawUnderline };

const MAX_EXCERPT_LENGTH = 200;
const SELECTION_SYNC_DELAY = 130;

/**
 * Gestiona las anotaciones (resaltado/subrayado) de libros renderizados con
 * foliate-js. Usa el Overlayer nativo para libros reflowables y una capa
 * absoluta dentro del iframe para libros de maquetación fija.
 */
export function setupEpubAnnotations({
  view,
  initialAnnotations = [],
  onChange = null,
  onDictionaryLookup = null,
  onSpeakSelection = null,
}) {
  const annotations = new Map();
  const docsByIndex = new Map();
  const attachedDocs = new Map();
  const selectionTimers = new Map();
  let popupOwnerDoc = null;
  let destroyed = false;
  let refreshScheduled = false;

  function seedInitialAnnotations() {
    if (!Array.isArray(initialAnnotations)) return;
    for (const raw of initialAnnotations) {
      const annotation = normalizeInitialAnnotation(raw);
      if (annotation) annotations.set(annotation.cfi, annotation);
    }
  }

  seedInitialAnnotations();

  function notifyChange() {
    if (typeof onChange !== "function") return;
    try {
      onChange(getAnnotations());
    } catch (error) {
      console.warn(t("epub.persistAnnotationsFailed"), error);
    }
  }

  function getAnnotations() {
    return Array.from(annotations.values())
      .filter((annotation) => annotation.source !== "search")
      .map((annotation) => ({
        ...annotation,
        chapter: annotation.chapter ?? resolveChapterLabel(view, annotation.index),
      }));
  }

  function findAnnotation(target) {
    if (!target) return null;
    if (typeof target === "string") {
      if (annotations.has(target)) return annotations.get(target);
      for (const annotation of annotations.values()) {
        if (annotation.id === target || annotation.cfi === target) return annotation;
      }
      return null;
    }
    if (target.cfi && annotations.has(target.cfi)) return annotations.get(target.cfi);
    if (target.id) {
      for (const annotation of annotations.values()) {
        if (annotation.id === target.id) return annotation;
      }
    }
    if (target.cfi) {
      for (const annotation of annotations.values()) {
        if (annotation.cfi === target.cfi) return annotation;
      }
    }
    return null;
  }

  function attachDocument(doc, index) {
    if (!doc) return;
    if (typeof index === "number") docsByIndex.set(index, doc);
    if (attachedDocs.has(doc)) return;

    const docIndex = index ?? resolveDocumentIndex(doc, view);
    if (typeof docIndex === "number") docsByIndex.set(docIndex, doc);
    let pointerIsDown = false;

    function readSelection() {
      const selection = doc.getSelection?.() ?? doc.defaultView?.getSelection?.();
      if (!selection || selection.isCollapsed || selection.rangeCount === 0) return null;
      const range = selection.getRangeAt(0);
      if (!range || range.collapsed) return null;
      return { selection, range };
    }

    function buildPayload(range, selection) {
      if (destroyed) return null;
      const sectionIndex =
        typeof docIndex === "number" ? docIndex : resolveDocumentIndex(doc, view);
      if (typeof sectionIndex !== "number") return null;

      let cfi;
      try {
        cfi = view.getCFI(sectionIndex, range);
      } catch (error) {
        console.warn(t("epub.serializeSelectionFailed"), error);
        return null;
      }
      if (!cfi) return null;

      const rawText = range.toString?.() ?? "";
      const excerpt = rawText.replace(/\s+/g, " ").trim().slice(0, MAX_EXCERPT_LENGTH);
      if (!excerpt) return null;

      return {
        selection,
        range,
        cfi,
        sectionIndex,
        excerpt,
        text: rawText.trim(),
        chapter: resolveChapterLabel(view, sectionIndex),
        rect: getRangeViewportRect(range, doc),
      };
    }

    function applyPayload(payload, tool, color) {
      if (destroyed) return;
      const annotation = {
        id: createAnnotationId(),
        source: "book",
        tool,
        color,
        thickness: getThickness(tool),
        cfi: payload.cfi,
        index: payload.sectionIndex,
        excerpt: payload.excerpt,
        chapter: payload.chapter,
        createdAt: Date.now(),
      };
      annotations.set(annotation.cfi, annotation);
      payload.selection?.removeAllRanges?.();

      if (view.isFixedLayout) {
        paintFixedAnnotations(doc, payload.sectionIndex, annotations, view);
      } else {
        applyReflowAnnotation(annotation);
      }
      notifyChange();
    }

    function showPopupForSelection(range, selection) {
      const payload = buildPayload(range, selection);
      if (!payload) return;
      const popup = getSelectionPopup();
      popupOwnerDoc = doc;
      const canSearch = Boolean(
        document.querySelector(".toolbar__button--search:not(:disabled)") &&
        document.querySelector(".toolbar__popup__search-input"),
      );
      popup.show({
        key: payload.cfi,
        text: payload.text,
        rect: payload.rect,
        onHighlight: (color) => applyPayload(payload, "highlight", color),
        onUnderline: (color) => applyPayload(payload, "underline", color),
        onSearch: canSearch ? () => searchTextInPopup(payload.excerpt) : undefined,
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

    function hidePopupForDoc() {
      const popup = getSelectionPopup();
      if (!popup.isOpen()) {
        popupOwnerDoc = null;
        return;
      }
      if (popupOwnerDoc && popupOwnerDoc !== doc) return;
      popup.hide();
      popupOwnerDoc = null;
    }

    const handleSelectionEnd = () => {
      if (destroyed) return;
      const active = readSelection();
      if (!active) {
        const popup = getSelectionPopup();
        if (!popup.isInteracting()) hidePopupForDoc();
        return;
      }

      const tool = viewerState.tool;
      if (!ANNOTATION_TOOLS.has(tool)) {
        clearDocSelectionTimer(doc);
        showPopupForSelection(active.range, active.selection);
        return;
      }

      const payload = buildPayload(active.range, active.selection);
      if (!payload) return;
      clearDocSelectionTimer(doc);
      hideSelectionPopup();
      popupOwnerDoc = null;
      applyPayload(payload, tool, getColor());
    };

    const handlePointerDown = () => {
      pointerIsDown = true;
      clearDocSelectionTimer(doc);
    };
    const handlePointerEnd = () => {
      pointerIsDown = false;
      handleSelectionChange();
    };

    function handleSelectionChange() {
      if (destroyed) return;
      clearDocSelectionTimer(doc);
      const timer = setTimeout(() => {
        selectionTimers.delete(doc);
        if (destroyed || pointerIsDown) return;
        const popup = getSelectionPopup();
        if (popup.isInteracting()) return;
        const active = readSelection();
        if (!active) {
          hidePopupForDoc();
          return;
        }
        if (ANNOTATION_TOOLS.has(viewerState.tool)) return;
        showPopupForSelection(active.range, active.selection);
      }, SELECTION_SYNC_DELAY);
      selectionTimers.set(doc, timer);
    }

    doc.addEventListener("pointerdown", handlePointerDown);
    doc.addEventListener("pointerup", handlePointerEnd);
    doc.addEventListener("pointercancel", handlePointerEnd);
    doc.addEventListener("mouseup", handleSelectionEnd);
    doc.addEventListener("touchend", handleSelectionEnd);
    doc.addEventListener("selectionchange", handleSelectionChange);
    attachedDocs.set(doc, {
      handlePointerDown,
      handlePointerEnd,
      handleSelectionEnd,
      handleSelectionChange,
    });
  }

  function clearDocSelectionTimer(doc) {
    const timer = selectionTimers.get(doc);
    if (timer != null) {
      clearTimeout(timer);
      selectionTimers.delete(doc);
    }
  }

  function applyReflowAnnotation(annotation) {
    if (destroyed) return;
    try {
      const result = view.addAnnotation({ value: annotation.cfi });
      result?.catch?.((error) => {
        console.warn(t("epub.renderAnnotationFailed"), error);
      });
    } catch (error) {
      console.warn(t("epub.renderAnnotationFailed"), error);
    }
  }

  function refreshAnnotations() {
    if (destroyed) return;
    if (view.isFixedLayout) {
      for (const [index, doc] of docsByIndex) {
        paintFixedAnnotations(doc, index, annotations, view);
      }
      return;
    }
    const currentIndex = resolveDocumentIndex(view.renderer?.getContents?.()?.[0]?.doc, view);
    for (const annotation of annotations.values()) {
      if (typeof currentIndex === "number" && annotation.index !== currentIndex) continue;
      applyReflowAnnotation(annotation);
    }
  }

  function scheduleRefresh() {
    if (destroyed || refreshScheduled) return;
    refreshScheduled = true;
    queueMicrotask(() => {
      refreshScheduled = false;
      refreshAnnotations();
    });
  }

  function handleRendererLoad(event) {
    const detail = event?.detail || {};
    const doc = detail.doc;
    const index = typeof detail.index === "number" ? detail.index : undefined;
    if (!doc) return;
    attachDocument(doc, index);
    if (view.isFixedLayout && typeof index === "number") {
      paintFixedAnnotations(doc, index, annotations, view);
    }
  }

  function handleDrawAnnotation(event) {
    const { annotation, draw } = event?.detail || {};
    if (!annotation || typeof draw !== "function") return;
    const stored =
      annotations.get(annotation.value) ??
      findAnnotation(annotation.id) ??
      findAnnotation(annotation.value);
    if (!stored) return;
    const drawFn = stored.tool === "underline" ? drawUnderline : drawHighlight;
    draw(drawFn, {
      color: stored.color,
      thickness: stored.thickness,
    });
  }

  function handleRelocate() {
    scheduleRefresh();
  }

  const renderer = view.renderer;
  renderer?.addEventListener("load", handleRendererLoad);
  view.addEventListener("draw-annotation", handleDrawAnnotation);
  view.addEventListener("relocate", handleRelocate);
  view.addEventListener("create-overlay", scheduleRefresh);

  // Si el documento ya tenía contenido cargado antes de configurar listeners.
  for (const [index, doc] of docsByIndex) attachDocument(doc, index);

  async function removeAnnotation(target) {
    const annotation = findAnnotation(target);
    if (!annotation) return 0;
    annotations.delete(annotation.cfi);

    try {
      const result = view.deleteAnnotation?.({ value: annotation.cfi });
      if (result?.catch) result.catch(() => {});
    } catch {
      // Si la sección no está cargada, basta con quitarla del mapa.
    }

    if (view.isFixedLayout) {
      for (const [index, doc] of docsByIndex) {
        paintFixedAnnotations(doc, index, annotations, view);
      }
    } else {
      scheduleRefresh();
    }
    notifyChange();
    return 1;
  }

  async function goToAnnotation(target) {
    const annotation = findAnnotation(target);
    if (!annotation || typeof view.goTo !== "function") return false;
    try {
      await view.goTo(annotation.cfi);
      scheduleRefresh();
      return true;
    } catch (error) {
      console.warn(t("epub.goToAnnotationFailed"), error);
      return false;
    }
  }

  /**
   * Añade anotaciones ya normalizadas (por ejemplo, resultados de búsqueda)
   * y las dibuja en el overlay del libro. Devuelve las que se han aceptado.
   */
  function addAnnotations(rawList, { notify = true } = {}) {
    if (destroyed || !Array.isArray(rawList)) return [];
    const added = [];
    for (const raw of rawList) {
      const annotation = normalizeInitialAnnotation(raw);
      if (!annotation) continue;
      const existing = annotations.get(annotation.cfi);
      // Una búsqueda nunca debe pisar una anotación guardada por la persona.
      if (annotation.source === "search" && existing && existing.source !== "search") continue;
      annotations.set(annotation.cfi, annotation);
      added.push(annotation);
    }
    if (!added.length) return added;

    if (view.isFixedLayout) {
      for (const [index, doc] of docsByIndex) {
        paintFixedAnnotations(doc, index, annotations, view);
      }
    } else {
      for (const annotation of added) applyReflowAnnotation(annotation);
    }
    if (notify) notifyChange();
    return added;
  }

  /**
   * Elimina únicamente las anotaciones efímeras de búsqueda, sin tocar las
   * anotaciones guardadas ni las creadas por la persona.
   */
  function removeSearchAnnotations({ notify = true } = {}) {
    if (destroyed) return 0;
    const removed = [];
    for (const [cfi, annotation] of Array.from(annotations.entries())) {
      if (annotation.source !== "search") continue;
      annotations.delete(cfi);
      removed.push(annotation);
      try {
        const result = view.deleteAnnotation?.({ value: cfi });
        result?.catch?.(() => {});
      } catch {
        // Si la sección aún no está cargada, basta con quitarla del mapa.
      }
    }
    if (!removed.length) return 0;

    if (view.isFixedLayout) {
      for (const [index, doc] of docsByIndex) {
        paintFixedAnnotations(doc, index, annotations, view);
      }
    } else {
      scheduleRefresh();
    }
    if (notify) notifyChange();
    return removed.length;
  }

  return {
    annotations,
    refresh: refreshAnnotations,
    getAnnotations,
    addAnnotations,
    removeSearchAnnotations,
    removeAnnotation,
    goToAnnotation,
    destroy() {
      destroyed = true;
      renderer?.removeEventListener("load", handleRendererLoad);
      view.removeEventListener("draw-annotation", handleDrawAnnotation);
      view.removeEventListener("relocate", handleRelocate);
      view.removeEventListener("create-overlay", scheduleRefresh);
      for (const [doc, handlers] of attachedDocs) {
        doc.removeEventListener("pointerdown", handlers.handlePointerDown);
        doc.removeEventListener("pointerup", handlers.handlePointerEnd);
        doc.removeEventListener("pointercancel", handlers.handlePointerEnd);
        doc.removeEventListener("mouseup", handlers.handleSelectionEnd);
        doc.removeEventListener("touchend", handlers.handleSelectionEnd);
        doc.removeEventListener("selectionchange", handlers.handleSelectionChange);
      }
      attachedDocs.clear();
      for (const doc of Array.from(selectionTimers.keys())) clearDocSelectionTimer(doc);
      if (popupOwnerDoc) {
        const popup = getSelectionPopup();
        if (popup.isOpen()) popup.hide();
        popupOwnerDoc = null;
      }
      docsByIndex.clear();
      annotations.clear();
    },
  };
}
