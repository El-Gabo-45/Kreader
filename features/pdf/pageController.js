import { isScrollMode, getScrollMode } from "../../shared/state/scrollModeState.js";
import {
  getActiveDocument,
  loadActiveReadingProgress,
  saveActiveReadingProgress,
} from "../../shared/storage/readingProgress.js";

export function initPageController({ pdf, totalPages }) {
  const elements = getPageElements();
  if (!elements.pageInput) return;

  const state = { currentPage: 1 };
  const getTotal = () => {
    const t = typeof totalPages === "number" ? totalPages : pdf?.totalPages;
    const dyn = pdf?.totalPages;
    // Prefer dynamic value from renderer when available (supports doc switching).
    const value = typeof dyn === "number" && dyn > 0 ? dyn : t;
    return typeof value === "number" && value > 0 ? value : 1;
  };

  initUI(elements, getTotal());
  initEvents(elements, state, pdf, getTotal);

  // Allow external updates (EPUB relocate, doc switching).
  document.addEventListener("kreader:page-sync", (e) => {
    const { page, total } = e.detail || {};
    const t = typeof total === "number" && total > 0 ? total : getTotal();
    if (typeof page === "number" && Number.isFinite(page)) {
      state.currentPage = clamp(page, 1, t);
      elements.pageInput.value = state.currentPage;
    }
    elements.pageInput.max = t;
    if (elements.totalLabel) elements.totalLabel.textContent = `/ ${t}`;
  });

  if (pdf?.type !== "epub") {
    const startPage = loadSavedPage(getTotal(), pdf);
    goToPage(startPage, elements, state, pdf, getTotal);
  } else {
    // EPUB restaura su posición en el renderer antes de inicializar la UI.
    const total = getTotal();
    const currentPage = clamp(Number(pdf.getCurrentPage?.()) || 1, 1, total);
    const savedPage = loadSavedPage(total, pdf);
    if (currentPage <= 1 && savedPage > 1 && typeof pdf.renderPage === "function") {
      // Respaldo cuando el renderer no aplicó la ubicación guardada.
      goToPage(savedPage, elements, state, pdf, getTotal);
    } else {
      state.currentPage = currentPage;
      elements.pageInput.value = currentPage;
      elements.pageInput.max = total;
      if (elements.totalLabel) elements.totalLabel.textContent = `/ ${total}`;
    }
  }

  return {
    setPage: (page) => goToPage(page, elements, state, pdf, getTotal),
  };
}

function getPageElements() {
  return {
    pageInput: document.querySelector(".toolbar__input--page"),
    totalLabel: document.querySelector(".toolbar__input__label"),
    prevBtn: document.querySelector(".toolbar__button--prev"),
    nextBtn: document.querySelector(".toolbar__button--next"),
  };
}

function initUI({ pageInput, totalLabel }, totalPages) {
  if (totalLabel) totalLabel.textContent = `/ ${totalPages}`;
  pageInput.min = 1;
  pageInput.max = totalPages;
}

function initEvents(elements, state, pdf, totalPagesOrGetTotal) {
  const { pageInput, prevBtn, nextBtn } = elements;
  const total = () =>
    typeof totalPagesOrGetTotal === "function" ? totalPagesOrGetTotal() : totalPagesOrGetTotal;

  // Solo navegar al perder foco o Enter, nunca mientras escribe
  pageInput.addEventListener("blur", () => {
    const page = Number(pageInput.value);
    if (Number.isNaN(page)) {
      pageInput.value = state.currentPage;
      return;
    }
    goToPage(page, elements, state, pdf, total());
  });

  pageInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      pageInput.blur();
    }
    // Cancelar cambio con Escape
    if (e.key === "Escape") {
      pageInput.value = state.currentPage;
      pageInput.blur();
    }
  });

  // Evitar que el scroll robe el foco del input en modo scroll
  pageInput.addEventListener("mousedown", (e) => {
    e.stopPropagation();
  });

  pageInput.addEventListener("click", (e) => {
    e.stopPropagation();
    pageInput.select();
  });

  prevBtn?.addEventListener("click", () => {
    // EPUB: prefer real page-by-page navigation.
    if (!isScrollMode() && pdf?.type === "epub" && typeof pdf.prev === "function") {
      pdf.prev();
      return;
    }
    goToPage(state.currentPage - 1, elements, state, pdf, total());
  });

  nextBtn?.addEventListener("click", () => {
    if (!isScrollMode() && pdf?.type === "epub" && typeof pdf.next === "function") {
      pdf.next();
      return;
    }
    goToPage(state.currentPage + 1, elements, state, pdf, total());
  });
}

function goToPage(page, elements, state, pdf, totalPagesOrGetTotal) {
  const { pageInput, totalLabel } = elements;
  const total =
    typeof totalPagesOrGetTotal === "function" ? totalPagesOrGetTotal() : totalPagesOrGetTotal;
  const clamped = clamp(page, 1, total);

  state.currentPage = clamped;
  pageInput.value = clamped;
  pageInput.max = total;
  if (totalLabel) totalLabel.textContent = `/ ${total}`;
  savePage(clamped, pdf);

  if (isScrollMode()) getScrollMode().goToPage(clamped);
  else pdf.renderPage(clamped);
}

function clamp(value, min, max) {
  return Math.min(Math.max(value, min), max);
}

function loadSavedPage(totalPages, pdf) {
  const type = pdf?.type === "epub" ? "epub" : "pdf";
  const saved = loadActiveReadingProgress(type, {
    fallbackToLegacy: !getActiveDocument(),
  });
  if (Number.isFinite(saved.page) && saved.page >= 1 && saved.page <= totalPages) {
    return saved.page;
  }
  return 1;
}

function savePage(page, pdf) {
  const type = pdf?.type === "epub" ? "epub" : "pdf";
  saveActiveReadingProgress(type, { page });
}
