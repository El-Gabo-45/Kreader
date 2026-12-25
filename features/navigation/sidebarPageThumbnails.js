/**
 * Carga perezosa de miniaturas PDF/EPUB para el submenú de páginas del lector.
 */

import {
  getEpubPreviewEntry,
  getEpubPreviewPromise,
  releaseEpubPreviewEntry,
} from "./epubPreview.js";

export function createSidebarPageThumbnails({
  pagesGrid,
  previewCleanups,
  getViewToken,
  getPdfDoc,
  getEpubPageLocation,
  getEpubSection,
  setObserver,
}) {
  function loadPdfThumbnails(pending, token) {
    const doc = getPdfDoc();
    if (!doc || typeof doc.getPage !== "function") return;

    const render = (page, canvas) => renderPdfThumbnail(doc, page, canvas, token);

    if (typeof IntersectionObserver === "function") {
      const observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const page = Number(entry.target.dataset.page);
            observer.unobserve(entry.target);
            const canvas = pending.get(page);
            if (canvas) {
              pending.delete(page);
              render(page, canvas);
            }
          }
        },
        { root: pagesGrid, rootMargin: "150px" },
      );
      setObserver(observer);
      pending.forEach((canvas, page) => {
        const target = canvas.closest(".toolbar__popup__page-cell") ?? canvas;
        target.dataset.page = String(page);
        observer.observe(target);
      });
      return;
    }

    pending.forEach((canvas, page) => render(page, canvas));
  }

  function loadEpubThumbnails(pending, token) {
    if (!pending.size) return;

    const load = (page, data) => loadEpubThumbnail(page, data, token);

    if (typeof IntersectionObserver === "function") {
      const observer = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            const page = Number(entry.target.dataset.page);
            observer.unobserve(entry.target);
            const data = pending.get(page);
            if (data) {
              pending.delete(page);
              load(page, data);
            }
          }
        },
        { root: pagesGrid, rootMargin: "150px" },
      );
      setObserver(observer);
      pending.forEach((data, page) => {
        const target = data.thumb.closest(".toolbar__popup__page-cell") ?? data.thumb;
        target.dataset.page = String(page);
        observer.observe(target);
      });
      return;
    }

    pending.forEach((data, page) => load(page, data));
  }

  async function loadEpubThumbnail(pageNumber, { thumb, placeholder }, token) {
    const location = getEpubPageLocation(pageNumber);
    const section = getEpubSection(location.section);
    if (!section || typeof section.load !== "function") return;

    const entry = getEpubPreviewEntry(section);
    entry.refs += 1;

    let frame = null;
    let released = false;

    const release = () => {
      if (released) return;
      released = true;
      previewCleanups.delete(release);
      if (frame) {
        frame.remove();
        frame = null;
      }
      releaseEpubPreviewEntry(entry);
    };

    previewCleanups.add(release);

    try {
      const { src, markup } = await getEpubPreviewPromise(entry);
      if (released || token !== getViewToken() || !thumb.isConnected) {
        release();
        return;
      }
      if (!src) {
        release();
        return;
      }

      frame = document.createElement("iframe");
      frame.className = "toolbar__popup__page-frame";
      frame.setAttribute("aria-hidden", "true");
      frame.setAttribute("tabindex", "-1");
      frame.setAttribute("sandbox", "allow-same-origin");
      frame.setAttribute("scrolling", "no");
      frame.title = "";
      const markLoaded = () => {
        if (released) return;
        thumb.classList.add("toolbar__popup__page-thumb--loaded");
        placeholder?.remove();
      };
      frame.addEventListener("load", markLoaded, { once: true });
      frame.addEventListener(
        "error",
        () => {
          release();
        },
        { once: true },
      );
      thumb.appendChild(frame);

      let written = false;
      if (markup) {
        try {
          const doc = frame.contentDocument;
          if (doc) {
            doc.open("text/html", "replace");
            doc.write(markup);
            doc.close();
            written = true;
          }
        } catch {
          written = false;
        }
      }
      if (written) markLoaded();
      else frame.src = src;
    } catch {
      release();
    }
  }

  async function renderPdfThumbnail(doc, pageNumber, canvas, token) {
    try {
      const page = await doc.getPage(pageNumber);
      if (token !== getViewToken()) return;
      const baseViewport = page.getViewport({ scale: 1 });
      const baseWidth = Number(baseViewport?.width) || 100;
      const viewport = page.getViewport({ scale: 96 / baseWidth });
      canvas.width = Math.max(1, Math.round(Number(viewport?.width) || 96));
      canvas.height = Math.max(1, Math.round(Number(viewport?.height) || 128));
      const context = canvas.getContext?.("2d");
      if (!context || typeof page.render !== "function") return;
      await page.render({ canvasContext: context, viewport }).promise;
    } catch {
      // La miniatura es opcional; si el PDF no puede renderizarla se mantiene el hueco.
    }
  }

  return { loadPdfThumbnails, loadEpubThumbnails };
}
