import { attachShortcutDocument } from "../dictionary/dictionaryShortcut.js";
import "foliate-js/view.js";
import { installIframeSandboxFix } from "../../shared/dom/iframeSandboxFix.js";
import { t } from "../../shared/i18n/index.js";
import {
  applyEpubDirectionToDocument,
  getExplicitPageProgression,
  resolveEpubDirection,
} from "./epubDirection.js";
import { setupEpubAnnotations } from "./epubAnnotations.js";
import { createEpubSearchController } from "./epubSearchController.js";
import { createEpubLayoutManager } from "./epubLayoutManager.js";
/**
 * EPUB renderer backed by foliate-js (<foliate-view>).
 * Exposes a small API compatible with the rest of the app where possible.
 *
 * La paginación es la real del paginador de foliate para cada sección y
 * tamaño de letra/ventana. Las secciones se miden en segundo plano con un
 * paginador oculto y se cachean por combinación de tamaño y zoom.
 */
export async function createEpubRenderer({
  container,
  file,
  onRelocate,
  initialLocation = null,
  initialAnnotations = [],
  onAnnotationsChange = null,
  onDictionaryLookup = null,
  onSpeakSelection = null,
  initialFontSize = 100,
  initialFontStyle = "system",
  onFontSizeChange = null,
  signal = null,
}) {
  if (signal?.aborted) throw new DOMException("La carga del EPUB fue cancelada.", "AbortError");
  installIframeSandboxFix();
  container.replaceChildren();

  const view = document.createElement("foliate-view");
  view.style.width = "100%";
  view.style.height = "100%";
  container.appendChild(view);

  let destroyed = false;
  let layoutManager = null;
  let epubAnnotations = null;
  let epubSearch = null;
  let resizeObserver = null;
  let resizeTimer = null;

  function dispose() {
    if (destroyed) return;
    destroyed = true;
    signal?.removeEventListener("abort", handleAbort);
    try {
      epubSearch?.cancel?.();
    } catch {
      // Continue releasing the remaining resources.
    }
    try {
      layoutManager?.destroy?.();
    } catch {
      // Continue releasing the remaining resources.
    }
    if (resizeTimer != null) clearTimeout(resizeTimer);
    resizeTimer = null;
    resizeObserver?.disconnect?.();
    resizeObserver = null;
    try {
      view.removeEventListener?.("load", handleDirectionalLoad);
      view.removeEventListener?.("relocate", handleRelocate);
    } catch {
      // La vista puede no exponer removeEventListener en entornos de prueba.
    }
    try {
      epubAnnotations?.destroy?.();
    } catch {
      // Continue removing the view even if annotations already stopped.
    }
    try {
      view.close();
    } catch {
      // ignore
    }
    view.remove();
  }

  function handleAbort() {
    dispose();
  }

  signal?.addEventListener("abort", handleAbort, { once: true });

  let preloadedBook = null;
  let initialDirection = null;
  try {
    const moduleNamespace = await import("foliate-js/view.js");
    if (signal?.aborted) throw new DOMException("La carga del EPUB fue cancelada.", "AbortError");
    if (typeof moduleNamespace?.makeBook === "function") {
      preloadedBook = await moduleNamespace.makeBook(file);
      if (signal?.aborted) throw new DOMException("La carga del EPUB fue cancelada.", "AbortError");
      initialDirection = resolveEpubDirection({ book: preloadedBook });
      if (
        preloadedBook &&
        initialDirection.direction === "rtl" &&
        !getExplicitPageProgression(preloadedBook)
      ) {
        preloadedBook.dir = "rtl";
      }
      await view.open(preloadedBook);
      if (signal?.aborted) throw new DOMException("La carga del EPUB fue cancelada.", "AbortError");
    } else {
      await view.open(file);
      if (signal?.aborted) throw new DOMException("La carga del EPUB fue cancelada.", "AbortError");
    }
  } catch (error) {
    if (signal?.aborted || preloadedBook) {
      dispose();
      throw error;
    }
    try {
      await view.open(file);
      if (signal?.aborted) {
        dispose();
        throw new DOMException("La carga del EPUB fue cancelada.", "AbortError");
      }
    } catch (fallbackError) {
      dispose();
      throw fallbackError;
    }
  }

  if (signal?.aborted || destroyed) {
    dispose();
    throw new DOMException("La carga del EPUB fue cancelada.", "AbortError");
  }

  const book = view.book || preloadedBook;
  const sections = Array.isArray(book?.sections) ? book.sections : [];
  const totalSections = Math.max(sections.length, 1);
  const isFixedLayout = Boolean(view.isFixedLayout);
  let readingDirection =
    initialDirection?.direction || resolveEpubDirection({ book }).direction || "ltr";

  let lastVisibleRange = null;

  layoutManager = createEpubLayoutManager({
    view,
    book,
    sections,
    totalSections,
    isFixedLayout,
    initialFontSize,
    initialFontStyle,
    getReadingDirection: () => readingDirection,
    isDestroyed: () => destroyed,
    onRelocate,
    onFontSizeChange,
  });

  function applyReadingDirection(doc) {
    if (!doc) return resolveEpubDirection({ book });
    const detection = resolveEpubDirection({ book, doc });
    const effective =
      detection.source === "default"
        ? {
            ...detection,
            direction: readingDirection,
            rtl: readingDirection === "rtl",
          }
        : detection;
    applyEpubDirectionToDocument(doc, effective);
    if (effective.direction !== readingDirection) {
      readingDirection = effective.direction;
    }
    if (
      book &&
      !getExplicitPageProgression(book) &&
      effective.direction === "rtl" &&
      book.dir !== "rtl"
    ) {
      book.dir = "rtl";
    }
    return effective;
  }

  function handleDirectionalLoad(event) {
    if (destroyed) return;
    const doc = event?.detail?.doc;
    if (doc) applyReadingDirection(doc);
    attachShortcutDocument(doc);
  }

  function handleRelocate(event) {
    if (destroyed) return;
    const detail = event?.detail || {};
    if (detail.range?.startContainer && detail.range?.endContainer) {
      lastVisibleRange = detail.range;
    } else if (view.lastLocation?.range?.startContainer) {
      lastVisibleRange = view.lastLocation.range;
    }
    layoutManager.handleRelocate(event);
  }

  view.addEventListener("load", handleDirectionalLoad);
  view.addEventListener("relocate", handleRelocate);

  // Debe registrarse antes de init() para capturar el primer relocate.
  epubAnnotations = setupEpubAnnotations({
    view,
    initialAnnotations,
    onChange: onAnnotationsChange,
    onDictionaryLookup,
    onSpeakSelection,
  });

  epubSearch = createEpubSearchController({
    view,
    annotations: epubAnnotations,
    isDestroyed: () => destroyed,
  });

  const requestedInitialPage = extractRequestedInitialPage(initialLocation);
  const location = normalizeInitialLocation(initialLocation);
  try {
    await view.init({
      ...(location != null ? { lastLocation: location } : {}),
      showTextStart: true,
    });
  } catch (error) {
    dispose();
    throw error;
  }
  if (signal?.aborted) {
    dispose();
    throw new DOMException("La carga del EPUB fue cancelada.", "AbortError");
  }
  epubAnnotations.refresh();

  // Si el renderer no emitió relocate durante init, sincronizamos la sección.
  const initialSection = view.renderer?.getContents?.()[0]?.index;
  if (typeof initialSection === "number" && Number.isFinite(initialSection)) {
    layoutManager.setCurrentSection(initialSection);
  }
  if (view.lastLocation?.range?.startContainer) {
    lastVisibleRange = view.lastLocation.range;
  }

  // La paginación real se calcula tras aplicar el tamaño de letra y asentar
  // el primer layout (fuentes + columnas).
  layoutManager.setLayoutPending(true);
  layoutManager.applyFontSize();
  try {
    await layoutManager.waitForLayout();
  } catch (error) {
    dispose();
    throw error;
  }
  if (signal?.aborted) {
    dispose();
    throw new DOMException("La carga del EPUB fue cancelada.", "AbortError");
  }
  layoutManager.settleCurrentLayout();

  async function renderPage(pageNumber) {
    if (destroyed) return false;
    if (isFixedLayout) {
      const index = clamp(Math.round(Number(pageNumber) || 1) - 1, 0, totalSections - 1);
      layoutManager.setCurrentSection(index);
      await view.goTo(index);
      return true;
    }
    if (!layoutManager.isLayoutPending()) layoutManager.syncLiveSectionCount();
    const target = layoutManager.resolvePageTarget(pageNumber);
    const section = target.section;
    const currentSection = layoutManager.getCurrentSection();

    if (section !== currentSection) {
      await view.goTo(section);
      if (!layoutManager.isLayoutPending()) layoutManager.syncLiveSectionCount();
      const liveCount = Math.max(
        1,
        Number(layoutManager.getSectionCount(section)) || target.sectionPages,
      );
      const local = Math.min(Math.max(1, target.localPage), liveCount);
      if (local > 1 && view.renderer?.goTo) {
        const anchor = liveCount > 1 ? (local - 1) / (liveCount - 1) : 0;
        await view.renderer.goTo({ index: section, anchor });
      }
      if (view.lastLocation?.range?.startContainer) {
        lastVisibleRange = view.lastLocation.range;
      }
      return true;
    }

    const liveCount = Math.max(
      1,
      Number(layoutManager.getSectionCount(layoutManager.getCurrentSection())) ||
        target.sectionPages,
    );
    const local = Math.min(Math.max(1, target.localPage), liveCount);
    if (view.renderer?.goTo) {
      const anchor = liveCount > 1 ? (local - 1) / (liveCount - 1) : 0;
      await view.renderer.goTo({ index: section, anchor });
    }
    if (view.lastLocation?.range?.startContainer) {
      lastVisibleRange = view.lastLocation.range;
    }
    return true;
  }

  if (requestedInitialPage != null) {
    try {
      await renderPage(requestedInitialPage);
    } catch (error) {
      dispose();
      throw error;
    }
    if (signal?.aborted) {
      dispose();
      throw new DOMException("La carga del EPUB fue cancelada.", "AbortError");
    }
  }

  if (typeof ResizeObserver === "function") {
    resizeObserver = new ResizeObserver(() => {
      if (destroyed) return;
      if (resizeTimer != null) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        resizeTimer = null;
        layoutManager.handleLayoutResize();
      }, 90);
    });
    resizeObserver.observe(view);
  }

  async function goToNextSection() {
    if (destroyed) return false;
    const before = layoutManager.getCurrentSection();
    const renderer = view.renderer;
    if (typeof renderer?.nextSection === "function") {
      await renderer.nextSection();
    } else if (before + 1 < totalSections) {
      await view.goTo(before + 1);
    } else {
      return false;
    }
    if (view.lastLocation?.range?.startContainer) {
      lastVisibleRange = view.lastLocation.range;
    }
    return layoutManager.getCurrentSection() !== before;
  }

  const api = {
    type: "epub",
    view,
    annotations: epubAnnotations,
    // La señal solo cancela la fase de preparación. Una vez publicado el
    // renderer, el siguiente cambio de documento debe destruirlo explícitamente.
    detachAbortSignal: () => signal?.removeEventListener("abort", handleAbort),

    get totalPages() {
      return layoutManager.getTotalPagesNow();
    },

    renderPage,
    goToNextSection,

    next: async () => {
      await view.next();
    },
    prev: async () => {
      await view.prev();
    },

    // Zoom as font size for reflowable EPUBs.
    zoomIn: () => {
      layoutManager.changeFontSize(layoutManager.getFontSize() + 10, { notify: true });
    },
    zoomOut: () => {
      layoutManager.changeFontSize(layoutManager.getFontSize() - 10, { notify: true });
    },
    getFontSize: () => layoutManager.getFontSize(),
    setFontSize: (value) => layoutManager.changeFontSize(value, { notify: false }),
    getFontStyle: () => layoutManager.getFontStyle(),
    setFontStyle: (value) => layoutManager.changeFontStyle(value),

    // Rotation is not meaningful for reflowable EPUB; no-op.
    rotateLeft: () => {},
    rotateRight: () => {},
    flip: () => {},
    getCurrentRotation: () => 0,

    getCurrentPage: () => layoutManager.getCurrentPageNow(),
    getVisibleRange: () => {
      for (const range of [lastVisibleRange, view.lastLocation?.range]) {
        if (!range?.startContainer || !range?.endContainer) continue;
        if (
          range.startContainer.isConnected === false ||
          range.endContainer.isConnected === false
        ) {
          continue;
        }
        return range;
      }
      return null;
    },
    getReadingDirection: () => readingDirection,
    isRtl: () => readingDirection === "rtl",
    getCurrentSection: () => layoutManager.getCurrentSection(),
    getTotalSections: () => totalSections,
    getSectionPageCount: (index) => layoutManager.getSectionPageCount(index),
    getSectionStartPage: (index) => layoutManager.getSectionStartPage(index),
    getPageLocation: (page) => layoutManager.getPageLocation(page),
    getNarrationLabel: () =>
      totalSections > 1
        ? t("tts.sectionPage", {
            page: layoutManager.getCurrentSection() + 1,
            total: totalSections,
          })
        : t("tts.sectionCurrent"),

    getPdfDoc: () => null,
    getPdfUrl: () => null,
    isLoaded: () => !destroyed,
    runOCR: async () => ({ repaired: false, reason: "not-pdf" }),

    getBook: () => view.book,
    getView: () => view,
    goTo: (target) => view.goTo(target),
    getCfi: () => view.lastLocation?.cfi ?? null,

    search: epubSearch.searchInBook,
    clearSearch: epubSearch.clearSearch,
    searchNext: () => epubSearch.stepSearch(1),
    searchPrev: () => epubSearch.stepSearch(-1),
    getSearchState: epubSearch.getSearchState,
    getSearchMatches: epubSearch.getSearchMatches,
    highlightSearchMatches: epubSearch.highlightSearchMatches,
    underlineSearchMatches: epubSearch.underlineSearchMatches,

    getAnnotations: () => epubAnnotations.getAnnotations(),
    deleteAnnotation: (target) => epubAnnotations.removeAnnotation(target),
    goToAnnotation: (target) => epubAnnotations.goToAnnotation(target),
    destroy: dispose,
  };

  return api;
}

function extractRequestedInitialPage(value) {
  if (value == null || value === "") return null;
  if (typeof value === "number" && Number.isFinite(value)) {
    return value > 1 ? Math.round(value) : null;
  }
  if (typeof value === "object" && !value.cfi) {
    if (typeof value.page === "number" && value.page > 1) return Math.round(value.page);
  }
  return null;
}

function normalizeInitialLocation(value) {
  if (value == null || value === "") return null;
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) {
    return null;
  }
  if (typeof value === "object") {
    if (typeof value.cfi === "string" && value.cfi) return value.cfi;
  }
  return null;
}

function clamp(n, min, max) {
  return Math.min(Math.max(n, min), max);
}
