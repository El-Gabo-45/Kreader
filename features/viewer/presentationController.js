import { isScrollMode } from "../../shared/state/scrollModeState.js";

let presentationOverlay = null;

export function initPresentation({ pdf, pdfDoc }) {
  const elements = getElements();
  if (!elements.button) return;

  const state = { isActive: false, currentPage: 1 };

  presentationOverlay = createOverlay();
  document.body.appendChild(presentationOverlay);

  initEvents(elements, state, pdf, pdfDoc);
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

function initEvents(elements, state, pdf, pdfDoc) {
  elements.button.addEventListener("click", () => {
    if (state.isActive) {
      state.isActive = false;
      exitPresentation(elements);
    } else {
      state.isActive = true;
      state.currentPage = isScrollMode() ? getVisiblePage() : getCurrentPage(elements);
      enterPresentation(elements, state, pdfDoc);
    }
  });

  document.addEventListener("keydown", (e) => {
    if (!state.isActive) return;

    if (["ArrowRight", "ArrowDown", " "].includes(e.key)) {
      e.preventDefault();
      goToPage(state.currentPage + 1, elements, state, pdfDoc);
    }

    if (["ArrowLeft", "ArrowUp"].includes(e.key)) {
      e.preventDefault();
      goToPage(state.currentPage - 1, elements, state, pdfDoc);
    }

    if (e.key === "Escape") {
      state.isActive = false;
      exitPresentation(elements);
    }
  });
}

async function goToPage(page, elements, state, pdfDoc) {
  state.currentPage = page;
  updatePageInput(elements, page);
  await renderToOverlay(page, pdfDoc);
}

async function enterPresentation(elements, state, pdfDoc) {
  elements.toolbar?.classList.add("toolbar--hidden");
  presentationOverlay.style.display = "flex";
  await renderToOverlay(state.currentPage, pdfDoc);
}

function exitPresentation(elements) {
  elements.toolbar?.classList.remove("toolbar--hidden");
  presentationOverlay.style.display = "none";
}

async function renderToOverlay(pageNumber, pdfDoc) {
  if (!pdfDoc) return;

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
  return Number.isNaN(value) ? 1 : value;
}

function updatePageInput({ pageInput }, page) {
  if (pageInput) pageInput.value = page;
}
