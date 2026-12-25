/**
 * Renderizado de capítulos/índice para el submenú de navegación del lector.
 */

import { t } from "../../shared/i18n/index.js";
import { flattenTocEntries } from "./navigationModel.js";

export function createSidebarChapters({
  chaptersList,
  chaptersCount,
  getToken,
  getPdfDoc,
  getBook,
  navigateToHref,
  navigateToPage,
  renderMessage,
  formatCount,
}) {
  function appendChapterItem(list, label, depth, action, meta = "") {
    const cell = document.createElement("div");
    cell.className = "toolbar__popup__chapter-cell";
    cell.setAttribute("role", "listitem");

    const item = document.createElement("button");
    item.type = "button";
    item.className = "toolbar__popup__chapter-item";
    item.style.setProperty("--depth", String(Math.min(Math.max(depth, 0), 8)));

    const text = document.createElement("span");
    text.className = "toolbar__popup__chapter-label";
    text.textContent = label;
    item.appendChild(text);

    if (meta) {
      const metaEl = document.createElement("span");
      metaEl.className = "toolbar__popup__chapter-meta";
      metaEl.textContent = meta;
      item.appendChild(metaEl);
    }

    if (typeof action === "function") {
      item.addEventListener("click", () => action());
    } else {
      item.disabled = true;
      item.title = t("nav.noDestination");
    }

    cell.appendChild(item);
    list.appendChild(cell);
  }

  async function resolveOutlinePage(pdfDoc, dest) {
    if (!dest) return null;

    let explicitDest = dest;
    if (typeof dest === "string") {
      if (typeof pdfDoc.getDestination !== "function") return null;
      explicitDest = await pdfDoc.getDestination(dest);
    }
    if (!Array.isArray(explicitDest) || explicitDest.length === 0) return null;

    const target = explicitDest[0];
    if (typeof target === "number" && Number.isFinite(target)) {
      return Math.max(1, Math.round(target) + 1);
    }
    if (target && typeof pdfDoc.getPageIndex === "function") {
      const index = await pdfDoc.getPageIndex(target);
      if (typeof index === "number" && index >= 0) return Math.round(index) + 1;
    }
    return null;
  }

  function renderEpubChapters(token) {
    if (!chaptersList) return;
    const book = getBook?.() ?? null;
    const toc = Array.isArray(book?.toc)
      ? book.toc
      : Array.isArray(book?.pageList)
        ? book.pageList
        : [];
    const entries = flattenTocEntries(toc);
    if (token !== getToken()) return;

    if (!entries.length) {
      if (chaptersCount) chaptersCount.textContent = "";
      renderMessage(chaptersList, t("nav.noChapters"));
      return;
    }

    if (chaptersCount) {
      chaptersCount.textContent = formatCount(entries.length, "nav.chapterCount");
    }
    chaptersList.replaceChildren();
    for (const entry of entries) {
      const action = entry.href ? () => navigateToHref(entry.href) : null;
      appendChapterItem(chaptersList, entry.label, entry.depth, action);
    }
  }

  async function renderPdfChapters(token) {
    if (!chaptersList) return;
    const doc = getPdfDoc();
    if (!doc || typeof doc.getOutline !== "function") {
      if (chaptersCount) chaptersCount.textContent = "";
      renderMessage(chaptersList, t("nav.noChapters"));
      return;
    }

    renderMessage(
      chaptersList,
      t("nav.loadingChapters"),
      "toolbar__popup__navigation-empty--loading",
    );
    let outline = [];
    try {
      outline = await doc.getOutline();
    } catch {
      outline = [];
    }
    if (token !== getToken()) return;

    const entries = flattenTocEntries(outline);
    if (!entries.length) {
      if (chaptersCount) chaptersCount.textContent = "";
      renderMessage(chaptersList, t("nav.noChapters"));
      return;
    }

    const pages = await Promise.all(
      entries.map((entry) => resolveOutlinePage(doc, entry.dest).catch(() => null)),
    );
    if (token !== getToken()) return;

    chaptersList.replaceChildren();
    if (chaptersCount) {
      chaptersCount.textContent = formatCount(entries.length, "nav.chapterCount");
    }
    entries.forEach((entry, index) => {
      const page = pages[index];
      const action = page ? () => navigateToPage(page) : null;
      appendChapterItem(
        chaptersList,
        entry.label,
        entry.depth,
        action,
        page ? t("nav.pageLabel", { page }) : "",
      );
    });
  }

  return { renderEpubChapters, renderPdfChapters };
}
