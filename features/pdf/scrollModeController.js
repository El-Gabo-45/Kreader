import { setScrollMode } from "../../shared/state/scrollModeState.js";
import { saveActiveReadingProgress } from "../../shared/storage/readingProgress.js";
import { renderAnnotations } from "../annotations/renderer.js";
import { renderSearchAnnotations } from "../search/engine.js";
import { getPdfjsLib } from "./document.js";
import { renderTextLayer } from "./pageRenderer.js";
import { applyCachedOCR } from "./ocr.js";

const DEFAULT_SCALE = 1.5;
const MIN_SCALE = 0.5;
const MAX_SCALE = 4.0;
const SCALE_STEP = 0.25;

export function initScrollMode({ pdf, pdfDoc, url, getCurrentPage }) {
  const btn = document.querySelector(".toolbar__button--scroll-mode");
  if (!btn) return;

  // Retrocompatibilidad: aceptar url o pdfDoc. Si solo hay url, cargar el PDF.
  // Backwards compatibility: accept url or pdfDoc. If only url, load the PDF.
  let doc = pdfDoc ?? (pdf?.getPdfDoc ? pdf.getPdfDoc() : null);
  let pdfLoading = null;
  const ensureDoc = async () => {
    // Soporta proxy/cambio: preferir el doc del renderer cargado actualmente.
    // Support proxy/switching: prefer the currently loaded renderer's doc.
    const fromRenderer = pdf?.getPdfDoc ? pdf.getPdfDoc() : null;
    if (fromRenderer) {
      doc = fromRenderer;
      return doc;
    }
    if (doc) return doc;
    if (!pdfLoading && url) {
      // Preferir mock global (tests) cuando esté presente, sino importación del módulo.
      // Prefer global mock (tests) when present, else module import.
      const pdfjs = globalThis.pdfjsLib?.getDocument ? globalThis.pdfjsLib : await getPdfjsLib();
      const getDocResult = pdfjs.getDocument(url);
      if (getDocResult instanceof Promise) {
        pdfLoading = getDocResult.then((r) => (r.promise ? r.promise : r));
      } else {
        pdfLoading = Promise.resolve(getDocResult.promise ? getDocResult.promise : getDocResult);
      }
    }
    if (pdfLoading) doc = await pdfLoading;
    return doc;
  };

  let isScroll = false;
  let observer = null;
  let pageTracker = null;
  let scale = DEFAULT_SCALE;

  btn.addEventListener("click", async () => {
    doc = await ensureDoc();
    if (!doc) return; // Not a PDF (e.g. EPUB) or not loaded.
    isScroll = !isScroll;
    btn.classList.toggle("toolbar__button--active", isScroll);
    if (isScroll) enterScrollMode();
    else exitScrollMode();
  });

  async function enterScrollMode() {
    const pageInput = document.querySelector(".toolbar__input--page");
    const startPage = parseInt(pageInput?.value) || getCurrentPage();

    const viewerEl = document.getElementById("viewer");
    if (viewerEl) viewerEl.style.display = "none";

    const container = document.createElement("div");
    container.id = "scroll-container";
    container.style.cssText = `
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 1rem;
      padding: 1rem;
      width: 100%;
      box-sizing: border-box;
    `;

    for (let i = 1; i <= doc.numPages; i++) {
      const wrapper = document.createElement("div");
      wrapper.dataset.page = i;
      wrapper.id = `scroll-page-${i}`;
      wrapper.style.cssText = `
        position: relative;
        background: #fff;
        box-shadow: 0 2px 8px rgba(0,0,0,0.2);
        width: 816px;
        height: 1056px;
      `;
      // Fix shift: PDF.js usa --scale-factor para posicionar los spans del
      // textLayer. Sin esto los spans quedan desplazados respecto a donde
      // getBoundingClientRect los busca al renderizar anotaciones.
      // Fix shift: PDF.js uses --scale-factor to position the spans of the
      // textLayer. Without this, the spans are shifted relative to where
      // getBoundingClientRect looks for them when rendering annotations.
      wrapper.style.setProperty("--scale-factor", scale);
      container.appendChild(wrapper);
    }

    const pdfviewer = document.querySelector(".pdfviewer");
    if (pdfviewer) pdfviewer.appendChild(container);
    setScrollMode({ zoomIn, zoomOut, goToPage });
    setupObserver(container);
    migrateImagesToScroll();

    requestAnimationFrame(() => {
      const target = document.getElementById(`scroll-page-${startPage}`);
      if (target) target.scrollIntoView({ behavior: "instant" });

      requestAnimationFrame(() => {
        setupPageTracker(container);
      });
    });
  }

  function setupPageTracker(container) {
    if (pageTracker) pageTracker.disconnect();

    const pageInput = document.querySelector(".toolbar__input--page");
    const totalLabel = document.querySelector(".toolbar__input__label");

    pageTracker = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const page = parseInt(entry.target.dataset.page);
            if (pageInput && document.activeElement !== pageInput) {
              pageInput.value = page;
            }
            pdf?.setCurrentPage?.(page);
            saveActiveReadingProgress("pdf", { page });
            const total = doc?.numPages;
            document.dispatchEvent(
              new CustomEvent("kreader:page-sync", {
                detail: { page, total: typeof total === "number" ? total : undefined },
              }),
            );
            if (totalLabel && typeof total === "number") {
              totalLabel.textContent = `/ ${total}`;
            }
          }
        });
      },
      { threshold: 0.5 },
    );

    container.querySelectorAll("[data-page]").forEach((w) => pageTracker.observe(w));
  }

  function setupObserver(container) {
    if (observer) observer.disconnect();

    observer = new IntersectionObserver(
      async (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const wrapper = entry.target;
          if (wrapper.dataset.rendered === String(scale)) continue;
          wrapper.dataset.rendered = String(scale);
          observer.unobserve(wrapper);
          await renderWrapper(wrapper);
          const page = parseInt(wrapper.dataset.page);
          renderAnnotations(document.getElementById("viewer"), page);
          renderSearchAnnotations();
        }
      },
      { rootMargin: "200px" },
    );

    container.querySelectorAll("[data-page]").forEach((w) => observer.observe(w));
  }

  async function renderWrapper(wrapper) {
    const pageNum = parseInt(wrapper.dataset.page);
    const renderToken = (Number(wrapper.dataset.renderToken) || 0) + 1;
    wrapper.dataset.renderToken = String(renderToken);
    let textLayer = null;
    let textLayerAttached = false;
    const isCurrentRender = () =>
      wrapper.dataset.renderToken === String(renderToken) &&
      (!textLayerAttached || (textLayer && wrapper.contains(textLayer)));

    const page = await doc.getPage(pageNum);
    if (!isCurrentRender()) return;
    const viewport = page.getViewport({ scale });
    const savedImages = Array.from(wrapper.querySelectorAll(".annotation-image"));

    wrapper.style.width = `${viewport.width}px`;
    wrapper.style.height = `${viewport.height}px`;
    wrapper.style.position = "relative";
    wrapper.style.setProperty("--scale-factor", scale);
    wrapper.innerHTML = "";

    const canvas = document.createElement("canvas");
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    canvas.style.pointerEvents = "none";
    await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
    if (!isCurrentRender()) return;

    textLayer = document.createElement("div");
    textLayer.className = "textLayer";
    textLayer.style.cssText = `
      position: absolute;
      left: 0; top: 0;
      width: ${viewport.width}px;
      height: ${viewport.height}px;
      pointer-events: auto;
      user-select: text;
      z-index: 2;
    `;

    const textContent = await page.getTextContent();
    await renderTextLayer({
      textContentSource: textContent,
      container: textLayer,
      viewport,
    });

    textLayer.dataset.pageNumber = String(pageNum);
    applyCachedOCR({ page, pageNumber: pageNum, textLayer, viewport });

    if (!isCurrentRender()) return;
    wrapper.appendChild(canvas);
    wrapper.appendChild(textLayer);
    textLayerAttached = true;
    for (const img of savedImages) wrapper.appendChild(img);
  }

  async function rerenderAll() {
    const container = document.getElementById("scroll-container");
    if (!container) return;

    // Actualizar --scale-factor en todos los wrappers al hacer zoom
    // Update --scale-factor on all wrappers when zooming
    container.querySelectorAll("[data-page]").forEach((w) => {
      w.dataset.rendered = "";
      w.style.setProperty("--scale-factor", scale);
    });

    setupObserver(container);
    setupPageTracker(container);
  }

  function zoomIn() {
    scale = Math.min(scale + SCALE_STEP, MAX_SCALE);
    rerenderAll();
  }

  function zoomOut() {
    scale = Math.max(scale - SCALE_STEP, MIN_SCALE);
    rerenderAll();
  }

  function goToPage(page) {
    const target = document.getElementById(`scroll-page-${page}`);
    if (target) target.scrollIntoView({ behavior: "smooth" });
  }

  function getVisiblePage() {
    const pageInput = document.querySelector(".toolbar__input--page");
    const page = parseInt(pageInput?.value);
    return Number.isNaN(page) ? getCurrentPage() : page;
  }

  function exitScrollMode() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    if (pageTracker) {
      pageTracker.disconnect();
      pageTracker = null;
    }

    const visiblePage = getVisiblePage();

    migrateImagesToViewer();

    const container = document.getElementById("scroll-container");
    if (container) container.remove();

    const viewerEl = document.getElementById("viewer");
    if (viewerEl) viewerEl.style.display = "";
    setScrollMode(null);

    const pageInput = document.querySelector(".toolbar__input--page");
    if (pageInput) pageInput.value = visiblePage;

    renderCurrentPageInViewer(visiblePage);
  }

  async function renderCurrentPageInViewer(pageNumber) {
    try {
      if (pdf?.renderPage) {
        await pdf.renderPage(pageNumber);
        return;
      }
      const page = await doc.getPage(pageNumber);
      const viewport = page.getViewport({ scale: DEFAULT_SCALE });
      const canvas = document.getElementById("pdf-canvas");
      const viewer = document.getElementById("viewer");
      const textLayer = document.getElementById("text-layer");

      if (!canvas || !viewer || !textLayer) return;

      canvas.width = viewport.width;
      canvas.height = viewport.height;
      viewer.style.width = viewport.width + "px";
      viewer.style.height = viewport.height + "px";

      await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;

      const textContent = await page.getTextContent();
      textLayer.innerHTML = "";
      await renderTextLayer({
        textContentSource: textContent,
        container: textLayer,
        viewport,
      });
      textLayer.dataset.pageNumber = String(pageNumber);
      applyCachedOCR({ page, pageNumber, textLayer, viewport });

      renderAnnotations(viewer, pageNumber);
      renderSearchAnnotations(pageNumber);
    } catch (err) {
      console.error("Error re-rendering page after scroll mode exit:", err);
    }
  }
}

function migrateImagesToScroll() {
  const viewer = document.getElementById("viewer");
  if (!viewer) return;

  for (const img of Array.from(viewer.querySelectorAll(".annotation-image"))) {
    const page = parseInt(img.dataset.page) || 1;
    const wrapper = document.getElementById(`scroll-page-${page}`);
    if (wrapper) wrapper.appendChild(img);
  }
}

function migrateImagesToViewer() {
  const viewer = document.getElementById("viewer");
  const container = document.getElementById("scroll-container");
  if (!viewer || !container) return;

  for (const img of Array.from(container.querySelectorAll(".annotation-image"))) {
    viewer.appendChild(img);
  }
}
