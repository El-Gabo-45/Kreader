import "foliate-js/view.js";

/**
 * EPUB renderer backed by foliate-js (<foliate-view>).
 * Exposes a small API compatible with the rest of the app where possible.
 */
export async function createEpubRenderer({ container, file, onRelocate }) {
  container.innerHTML = "";

  const view = document.createElement("foliate-view");
  view.style.width = "100%";
  view.style.height = "100%";
  container.appendChild(view);

  await view.open(file);
  await view.init({ showTextStart: true });

  const totalSections = view.book?.sections?.length ?? 1;
  let currentSection = 0;
  let fontSize = 100;

  view.addEventListener("relocate", (e) => {
    const detail = e.detail || {};
    const fraction = typeof detail.fraction === "number" ? detail.fraction : null;
    const tocLabel = detail.tocItem?.label ?? "";

    // Prefer explicit section index; fall back to fraction.
    if (typeof detail.section?.current === "number") {
      currentSection = clamp(detail.section.current, 0, Math.max(totalSections - 1, 0));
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
    destroy: () => {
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

function clamp(n, min, max) {
  return Math.min(Math.max(n, min), max);
}

function fractionToPage(fraction, total) {
  if (typeof fraction !== "number" || !Number.isFinite(fraction) || total <= 0) return 1;
  const page = Math.floor(fraction * total) + 1;
  return clamp(page, 1, total);
}
