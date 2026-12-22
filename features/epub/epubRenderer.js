import "foliate-js/view.js";
import { setupEpubAnnotations } from "./epubAnnotations.js";

/**
 * EPUB renderer backed by foliate-js (<foliate-view>).
 * Exposes a small API compatible with the rest of the app where possible.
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
}) {
  container.innerHTML = "";

  const view = document.createElement("foliate-view");
  view.style.width = "100%";
  view.style.height = "100%";
  container.appendChild(view);

  await view.open(file);

  const totalSections = Math.max(view.book?.sections?.length ?? 1, 1);
  let currentSection = 0;
  let fontSize = 100;

  view.addEventListener("relocate", (e) => {
    const detail = e.detail || {};
    const fraction = typeof detail.fraction === "number" ? detail.fraction : null;
    const tocLabel = detail.tocItem?.label ?? "";

    // Prefer explicit section index; fall back to fraction.
    if (typeof detail.section?.current === "number") {
      currentSection = clamp(detail.section.current, 0, Math.max(totalSections - 1, 0));
    } else if (typeof detail.index === "number") {
      currentSection = clamp(detail.index, 0, Math.max(totalSections - 1, 0));
    } else if (fraction !== null) {
      currentSection = clamp(
        Math.floor(fraction * totalSections),
        0,
        Math.max(totalSections - 1, 0),
      );
    }

    const page = totalSections > 0 ? currentSection + 1 : 1;
    onRelocate?.({
      page,
      total: totalSections,
      fraction,
      tocLabel,
      cfi: detail.cfi ?? null,
      section: currentSection,
    });
  });

  // Debe registrarse antes de init() para capturar el primer relocate.
  const epubAnnotations = setupEpubAnnotations({
    view,
    initialAnnotations,
    onChange: onAnnotationsChange,
    onDictionaryLookup,
    onSpeakSelection,
  });

  const location = normalizeInitialLocation(initialLocation, totalSections);
  await view.init({
    ...(location != null ? { lastLocation: location } : {}),
    showTextStart: true,
  });
  epubAnnotations.refresh();

  // Si el renderer no emitió relocate durante init, sincronizamos la sección.
  const initialSection = view.renderer?.getContents?.()[0]?.index;
  if (typeof initialSection === "number" && Number.isFinite(initialSection)) {
    currentSection = clamp(initialSection, 0, totalSections - 1);
  }

  const applyFontSize = () => {
    // Works for reflowable (paginator) renderers; fixed-layout ignores it.
    if (view.renderer?.setStyles) {
      view.renderer.setStyles(`
        @namespace epub "http://www.idpf.org/2007/ops";
        html { font-size: ${fontSize}% !important; }
      `);
    }
  };

  // Apply after initial layout.
  applyFontSize();

  const api = {
    type: "epub",
    view,
    annotations: epubAnnotations,

    // "Pages" in the toolbar map to virtual section-based pages.
    get totalPages() {
      return totalSections;
    },

    renderPage: async (pageNumber) => {
      const index = clamp(Math.round(pageNumber) - 1, 0, totalSections - 1);
      currentSection = index;
      await view.goTo(index);
      return true;
    },

    next: async () => {
      await view.next();
    },
    prev: async () => {
      await view.prev();
    },

    // Zoom as font size for reflowable EPUBs.
    zoomIn: () => {
      fontSize = Math.min(fontSize + 10, 300);
      applyFontSize();
    },
    zoomOut: () => {
      fontSize = Math.max(fontSize - 10, 50);
      applyFontSize();
    },

    // Rotation is not meaningful for reflowable EPUB; no-op.
    rotateLeft: () => {},
    rotateRight: () => {},
    flip: () => {},
    getCurrentRotation: () => 0,

    getCurrentPage: () => currentSection + 1,
    getPdfDoc: () => null,
    getPdfUrl: () => null,
    isLoaded: () => true,
    runOCR: async () => ({ repaired: false, reason: "not-pdf" }),

    getBook: () => view.book,
    getView: () => view,
    goTo: (target) => view.goTo(target),
    getCfi: () => view.lastLocation?.cfi ?? null,
    getAnnotations: () => epubAnnotations.getAnnotations(),
    deleteAnnotation: (target) => epubAnnotations.removeAnnotation(target),
    goToAnnotation: (target) => epubAnnotations.goToAnnotation(target),
    destroy: () => {
      epubAnnotations.destroy();
      try {
        view.close();
      } catch {
        // ignore
      }
      view.remove();
      container.innerHTML = "";
    },
  };

  return api;
}

function normalizeInitialLocation(value, totalSections) {
  if (value == null || value === "") return null;
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) {
    if (value <= 1) return null;
    return clamp(Math.round(value) - 1, 0, Math.max(totalSections - 1, 0));
  }
  if (typeof value === "object") {
    if (typeof value.cfi === "string" && value.cfi) return value.cfi;
    if (typeof value.page === "number" && value.page > 1) {
      return clamp(Math.round(value.page) - 1, 0, Math.max(totalSections - 1, 0));
    }
  }
  return null;
}

function clamp(n, min, max) {
  return Math.min(Math.max(n, min), max);
}
