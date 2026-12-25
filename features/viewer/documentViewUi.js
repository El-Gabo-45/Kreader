/**
 * Utilidades de interfaz de documento: detección de formato, modos PDF/EPUB,
 * limpieza del DOM del visor y sincronización de página/nombre mostrados.
 */

import { setScrollMode } from "../../shared/state/scrollModeState.js";
import { t } from "../../shared/i18n/index.js";

export function isEpubFile(file) {
  const name = (file.name || "").toLowerCase();
  if (file.type === "application/epub+zip") return true;
  return [".epub", ".mobi", ".azw", ".azw3", ".fb2", ".fbz", ".cbz"].some((ext) =>
    name.endsWith(ext),
  );
}

export function clampPage(page, totalPages) {
  const total = Number.isFinite(totalPages) && totalPages > 0 ? totalPages : 1;
  const value = Number.isFinite(page) && page > 0 ? Math.round(page) : 1;
  return Math.min(Math.max(value, 1), total);
}

export function showEpubMode(dom) {
  const pdfViewer = document.querySelector(".pdfviewer");
  const epubViewer = document.getElementById("epub-viewer");
  if (pdfViewer) pdfViewer.classList.add("pdfviewer--epub");
  if (dom.viewer) dom.viewer.style.display = "none";
  if (epubViewer) {
    epubViewer.hidden = false;
    epubViewer.style.display = "block";
  }
  togglePdfOnlyControls(false);
  document.dispatchEvent(new CustomEvent("kreader:view-mode", { detail: { type: "epub" } }));
}

export function showPdfMode(dom) {
  const pdfViewer = document.querySelector(".pdfviewer");
  const epubViewer = document.getElementById("epub-viewer");
  if (pdfViewer) pdfViewer.classList.remove("pdfviewer--epub");
  if (dom.viewer) dom.viewer.style.display = "";
  if (epubViewer) {
    epubViewer.hidden = true;
    epubViewer.style.display = "none";
    epubViewer.innerHTML = "";
  }
  togglePdfOnlyControls(true);
  document.dispatchEvent(new CustomEvent("kreader:view-mode", { detail: { type: "pdf" } }));
}

const PDF_ONLY_CONTROLS = [
  [".toolbar__button--rotateleft", "toolbar.disabledPdfOnly"],
  [".toolbar__button--rotateright", "toolbar.disabledPdfOnly"],
  [".toolbar__button--flip", "toolbar.disabledPdfOnly"],
  [".toolbar__button--scroll-mode", "toolbar.disabledPdfOnly"],
  [".toolbar__button--ocr", "toolbar.disabledOcr"],
  [".toolbar__button--squiggly", "toolbar.disabledPdfOnly"],
  [".toolbar__button--strikeout", "toolbar.disabledPdfOnly"],
  [".toolbar__button--add-image", "toolbar.disabledPdfOnly"],
  [".toolbar__button--signature", "toolbar.disabledPdfOnly"],
];

function togglePdfOnlyControls(enabled) {
  // Controls that only make sense for PDF canvas rendering.
  for (const [selector, disabledTitleKey] of PDF_ONLY_CONTROLS) {
    const el = document.querySelector(selector);
    if (!el) continue;
    if (!el.hasAttribute("data-enabled-title")) {
      el.dataset.enabledTitle = el.title || "";
    }
    el.disabled = !enabled;
    el.style.opacity = enabled ? "" : "0.45";
    el.title = enabled ? el.dataset.enabledTitle : t(disabledTitleKey);
  }
}

export function resetViewerDom(dom) {
  // Reset PDF canvas/text layer for a fresh load.
  if (dom.textLayer) dom.textLayer.innerHTML = "";
  if (dom.canvas) {
    const ctx = dom.canvas.getContext("2d");
    ctx?.clearRect(0, 0, dom.canvas.width, dom.canvas.height);
    // Reset canvas pixel size so old PDF dimensions don't linger.
    dom.canvas.width = 0;
    dom.canvas.height = 0;
  }
}

export function cleanupScrollMode() {
  const container = document.getElementById("scroll-container");
  if (container) container.remove();
  const viewerEl = document.getElementById("viewer");
  if (viewerEl) viewerEl.style.display = "";
  const scrollBtn = document.querySelector(".toolbar__button--scroll-mode");
  if (scrollBtn) scrollBtn.classList.remove("toolbar__button--active");
  setScrollMode(null);
}

export function updatePageUI(page, total) {
  const pageInput = document.querySelector(".toolbar__input--page");
  const totalLabel = document.querySelector(".toolbar__input__label");
  if (pageInput && typeof page === "number") {
    pageInput.value = page;
    if (typeof total === "number") pageInput.max = String(total);
  }
  if (totalLabel && typeof total === "number") {
    totalLabel.textContent = `/ ${total}`;
  }
}

export function syncPerDocUi({ fileName, totalPages, page = 1 }) {
  const input = document.querySelector(".toolbar__input--filename");
  if (input && fileName) {
    input.value = stripBookExtension(fileName).replaceAll("-", " ").trim();
  }
  updatePageUI(page, totalPages);
  document.dispatchEvent(
    new CustomEvent("kreader:page-sync", { detail: { page, total: totalPages } }),
  );
}

function stripBookExtension(name) {
  return name.replace(/\.(pdf|epub|mobi|azw3?|fb2|fbz|cbz)$/i, "");
}
