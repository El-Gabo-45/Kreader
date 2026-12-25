import { isScrollMode } from "../../shared/state/scrollModeState.js";
import { t } from "../../shared/i18n/index.js";

let presentationOverlay = null;

export function initPresentation({ pdf, pdfDoc } = {}) {
  const elements = getElements();
  if (!elements.button) return;

  const state = { isActive: false, currentPage: 1 };

  presentationOverlay = createOverlay();
  document.body.appendChild(presentationOverlay);

  const getCurrentPdfDoc = () => pdf?.getPdfDoc?.() ?? pdfDoc ?? null;
  const isEpubMode = () =>
    pdf?.type === "epub" || elements.viewer?.classList.contains("pdfviewer--epub");

  async function step(direction) {
    if (isEpubMode()) {
      const method = direction > 0 ? "next" : "prev";
      if (typeof pdf?.[method] !== "function") return;
      try {
        await pdf[method]();
      } catch (error) {
        console.warn(t("presentation.advanceError"), error);
        return;
      }
      const page = Number(pdf?.getCurrentPage?.());
      if (Number.isFinite(page) && page > 0) {
        state.currentPage = Math.round(page);
        updatePageInput(elements, state.currentPage);
      }
      return;
    }

    const doc = getCurrentPdfDoc();
    const total = getPdfTotalPages(pdf, doc, elements);
    const target = clampPage(state.currentPage + direction, total);
    if (target === state.currentPage) return;
    await goToPage(target, elements, state, doc, total);
  }

  function navigate(direction) {
    step(direction).catch((error) => {
      console.warn(t("presentation.navigateError"), error);
    });
  }

  async function enter() {
    state.currentPage = isEpubMode()
      ? getEpubCurrentPage(pdf, elements)
      : isScrollMode()
        ? getVisiblePage()
        : getCurrentPage(elements);

    elements.toolbar?.classList.add("toolbar--hidden");

    if (isEpubMode()) {
      elements.viewer?.classList.add("pdfviewer--presentation");
      if (presentationOverlay) presentationOverlay.style.display = "none";
      return;
    }

    elements.viewer?.classList.remove("pdfviewer--presentation");
    if (presentationOverlay) presentationOverlay.style.display = "flex";
    await renderToOverlay(state.currentPage, getCurrentPdfDoc());
  }

  function exit() {
    elements.toolbar?.classList.remove("toolbar--hidden");
    elements.viewer?.classList.remove("pdfviewer--presentation");
    if (presentationOverlay) presentationOverlay.style.display = "none";
  }

  elements.button.addEventListener("click", async () => {
    if (state.isActive) {
      state.isActive = false;
      exit();
      return;
    }

    state.isActive = true;
    try {
      await enter();
    } catch (error) {
      console.warn(t("presentation.startError"), error);
    }
  });

  function onKeyDown(e) {
    if (!state.isActive) return;

    const rtl = Boolean(pdf?.isRtl?.() || pdf?.getReadingDirection?.() === "rtl");
    const horizontalNext = rtl ? "ArrowLeft" : "ArrowRight";
    const horizontalPrev = rtl ? "ArrowRight" : "ArrowLeft";
    if ([horizontalNext, "ArrowDown", " "].includes(e.key)) {
      e.preventDefault();
      navigate(1);
    } else if ([horizontalPrev, "ArrowUp"].includes(e.key)) {
      e.preventDefault();
      navigate(-1);
    } else if (e.key === "Escape") {
      e.preventDefault();
      state.isActive = false;
      exit();
    }
  }

  document.addEventListener("keydown", onKeyDown);

  return {
    destroy() {
      state.isActive = false;
      document.removeEventListener("keydown", onKeyDown);
      exit();
    },
  };
}

function createOverlay() {
  const div = document.createElement("div");
  div.id = "presentation-overlay";
  div.style.cssText = `
    display: none;
    position: fixed;
    top: 0; left: 0; right: 0; bottom: 0;
    background: black;
    z-index: 9999;
    align-items: center;
    justify-content: center;
  `;
  const canvas = document.createElement("canvas");
  canvas.id = "presentation-canvas";
  div.appendChild(canvas);
  return div;
}

function getElements() {
  return {
    button: document.querySelector(".toolbar__button--presentation"),
    viewer: document.querySelector(".pdfviewer"),
    pdfViewer: document.getElementById("viewer"),
    toolbar: document.querySelector(".toolbar"),
    pageInput: document.querySelector(".toolbar__input--page"),
  };
}

function getVisiblePage() {
  if (!isScrollMode()) {
    const pageInput = document.querySelector(".toolbar__input--page");
    const val = pageInput ? parseInt(pageInput.value) : 1;
    return Number.isNaN(val) ? 1 : val;
  }

  const container = document.querySelector(".pdfviewer");
  if (!container) return 1;

  const pages = Array.from(document.querySelectorAll("[data-page]"));
  const containerRect = container.getBoundingClientRect();

  let bestPage = 1;
  let bestVisible = 0;

  pages.forEach((page) => {
    const rect = page.getBoundingClientRect();
    const visible =
      Math.min(rect.bottom, containerRect.bottom) - Math.max(rect.top, containerRect.top);
    if (visible > bestVisible) {
      bestVisible = visible;
      bestPage = parseInt(page.dataset.page);
    }
  });

  return bestPage;
}

async function goToPage(page, elements, state, pdfDoc, total) {
  const target = clampPage(page, total);
  state.currentPage = target;
  updatePageInput(elements, target);
  await renderToOverlay(target, pdfDoc);
}

async function renderToOverlay(pageNumber, pdfDoc) {
  if (!pdfDoc || typeof pdfDoc.getPage !== "function") return;

  const page = await pdfDoc.getPage(pageNumber);
  const viewport1 = page.getViewport({ scale: 1 });

  // Cuánto debe crecer CSSmente la página para que quepa en pantalla
  const fitScale =
    Math.min(window.innerWidth / viewport1.width, window.innerHeight / viewport1.height) * 0.95;

  // Renderizar a alta resolución para evitar pixelación (devicePixelRatio + un piso de nitidez)
  const dpr = window.devicePixelRatio || 1;
  const renderScale = Math.min(Math.max(fitScale * dpr, 1.5), 4.0);

  const viewport = page.getViewport({ scale: renderScale });

  const dst = document.getElementById("presentation-canvas");
  if (!dst) return;

  dst.width = viewport.width;
  dst.height = viewport.height;

  await page.render({
    canvasContext: dst.getContext("2d"),
    viewport,
  }).promise;

  // Tamaño visual en pantalla (reducido desde el bitmap de alta res, nítido)
  dst.style.transformOrigin = "center center";
  dst.style.transform = "none";
  dst.style.width = `${viewport1.width * fitScale}px`;
  dst.style.height = `${viewport1.height * fitScale}px`;
  dst.style.maxWidth = `${window.innerWidth * 0.95}px`;
  dst.style.maxHeight = `${window.innerHeight * 0.95}px`;
}

function getCurrentPage({ pageInput }) {
  const value = Number(pageInput?.value);
  return Number.isNaN(value) || !Number.isFinite(value) ? 1 : Math.max(1, Math.round(value));
}

function getEpubCurrentPage(pdf, elements) {
  const fromRenderer = Number(pdf?.getCurrentPage?.());
  if (Number.isFinite(fromRenderer) && fromRenderer > 0) return Math.round(fromRenderer);
  return getCurrentPage(elements);
}

function getPdfTotalPages(pdf, pdfDoc, elements) {
  for (const candidate of [pdf?.totalPages, pdfDoc?.numPages, elements.pageInput?.max]) {
    const total = Number(candidate);
    if (Number.isFinite(total) && total > 0) return Math.round(total);
  }
  return 1;
}

function clampPage(page, total) {
  const max = Number.isFinite(total) && total > 0 ? Math.round(total) : 1;
  const value = Number(page);
  if (!Number.isFinite(value)) return 1;
  return Math.min(Math.max(Math.round(value), 1), max);
}

function updatePageInput({ pageInput }, page) {
  if (pageInput) pageInput.value = page;
}
