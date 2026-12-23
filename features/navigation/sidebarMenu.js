import { clampPageNumber, flattenTocEntries } from "./navigationModel.js";

const VISIBLE_CLASS = "toolbar__popup--visible";
const ACTIVE_PAGE_CLASS = "toolbar__popup__page-item--active";
const EMPTY_CLASS = "toolbar__popup__navigation-empty";

/**
 * Menú desplegable del botón de la izquierda con dos submenús:
 * "Pages" (miniaturas/lista de páginas) y "Chapter titles" (TOC/outline).
 */
export function initSidebarMenu({ pdf, pageController } = {}) {
  const button = document.querySelector(".toolbar__button--sidebar");
  const popup = document.querySelector(".toolbar__popup--navigation");
  if (!button || !popup) return null;

  const menu = popup.querySelector(".toolbar__popup__navigation-menu");
  const pagesView = popup.querySelector(".toolbar__popup__navigation-submenu--pages");
  const chaptersView = popup.querySelector(".toolbar__popup__navigation-submenu--chapters");
  const pagesGrid = popup.querySelector(".toolbar__popup__pages-grid");
  const chaptersList = popup.querySelector(".toolbar__popup__chapters-list");
  const pagesCount = pagesView?.querySelector(".toolbar__popup__navigation-count");
  const chaptersCount = chaptersView?.querySelector(".toolbar__popup__navigation-count");
  const choices = Array.from(popup.querySelectorAll(".toolbar__popup__navigation-choice"));
  const backButtons = Array.from(popup.querySelectorAll(".toolbar__popup__navigation-back"));
  const keydownRoot = button.closest(".toolbar__button-wrapper") ?? popup;

  let viewToken = 0;
  let activeObserver = null;
  let currentSubmenu = "root";
  const previewCleanups = new Set();

  function isOpen() {
    return popup.classList.contains(VISIBLE_CLASS);
  }

  function syncExpanded() {
    button.setAttribute("aria-expanded", String(isOpen()));
  }

  function disconnectObserver() {
    activeObserver?.disconnect?.();
    activeObserver = null;
  }

  function releasePreviews() {
    for (const cleanup of previewCleanups) {
      try {
        cleanup();
      } catch {
        // ignorar errores al liberar vistas previas
      }
    }
    previewCleanups.clear();
  }

  function showRoot() {
    currentSubmenu = "root";
    viewToken += 1;
    disconnectObserver();
    releasePreviews();
    if (menu) menu.hidden = false;
    if (pagesView) pagesView.hidden = true;
    if (chaptersView) chaptersView.hidden = true;
    choices.forEach((choice) => choice.setAttribute("aria-expanded", "false"));
  }

  function showSubmenu(name) {
    currentSubmenu = name;
    if (name !== "pages") releasePreviews();
    if (menu) menu.hidden = true;
    if (pagesView) pagesView.hidden = name !== "pages";
    if (chaptersView) chaptersView.hidden = name !== "chapters";
    choices.forEach((choice) => {
      choice.setAttribute("aria-expanded", String(choice.dataset.view === name));
    });
  }

  function closeMenu() {
    popup.classList.remove(VISIBLE_CLASS);
    syncExpanded();
    viewToken += 1;
    disconnectObserver();
    releasePreviews();
  }

  function openMenu() {
    document.querySelectorAll(".toolbar__popup--visible").forEach((other) => {
      if (other !== popup) other.classList.remove(VISIBLE_CLASS);
    });
    showRoot();
    popup.classList.add(VISIBLE_CLASS);
    syncExpanded();
    choices[0]?.focus?.();
  }

  function getDocType() {
    return pdf?.type === "epub" ? "epub" : "pdf";
  }

  function getPdfDoc() {
    try {
      return pdf?.getPdfDoc?.() ?? null;
    } catch {
      return null;
    }
  }

  function getTotalPages() {
    const fromRenderer = Number(pdf?.totalPages);
    if (Number.isFinite(fromRenderer) && fromRenderer > 0) return Math.round(fromRenderer);
    const fromDoc = Number(getPdfDoc()?.numPages);
    if (Number.isFinite(fromDoc) && fromDoc > 0) return Math.round(fromDoc);
    const fromInput = Number(document.querySelector(".toolbar__input--page")?.max);
    if (Number.isFinite(fromInput) && fromInput > 0) return Math.round(fromInput);
    return 0;
  }

  function getCurrentPage() {
    try {
      const fromRenderer = Number(pdf?.getCurrentPage?.());
      if (Number.isFinite(fromRenderer) && fromRenderer > 0) return Math.round(fromRenderer);
    } catch {
      // continuar con el input
    }
    const fromInput = Number(document.querySelector(".toolbar__input--page")?.value);
    return Number.isFinite(fromInput) && fromInput > 0 ? Math.round(fromInput) : 1;
  }

  function navigateToPage(page) {
    const total = getTotalPages();
    const target = clampPageNumber(page, total || page);
    closeMenu();

    try {
      if (typeof pageController?.setPage === "function") {
        const result = pageController.setPage(target);
        if (result && typeof result.catch === "function") {
          result.catch((error) => console.warn("No se pudo abrir la página:", error));
        }
        return;
      }
      if (typeof pdf?.renderPage === "function") {
        const result = pdf.renderPage(target);
        if (result && typeof result.catch === "function") {
          result.catch((error) => console.warn("No se pudo abrir la página:", error));
        }
      }
    } catch (error) {
      console.warn("No se pudo abrir la página:", error);
    }
  }

  function navigateToHref(href) {
    closeMenu();
    try {
      if (typeof pdf?.goTo === "function") {
        const result = pdf.goTo(href);
        if (result && typeof result.catch === "function") {
          result.catch((error) => console.warn("No se pudo abrir el capítulo:", error));
        }
        return;
      }
      const view = pdf?.view ?? pdf?.getView?.();
      if (typeof view?.goTo === "function") {
        const result = view.goTo(href);
        if (result && typeof result.catch === "function") {
          result.catch((error) => console.warn("No se pudo abrir el capítulo:", error));
        }
      }
    } catch (error) {
      console.warn("No se pudo abrir el capítulo:", error);
    }
  }

  function formatCount(count, singular, plural) {
    return `${count} ${count === 1 ? singular : plural}`;
  }

  function renderMessage(container, message, extraClass = "") {
    const p = document.createElement("p");
    p.className = extraClass ? `${EMPTY_CLASS} ${extraClass}` : EMPTY_CLASS;
    p.textContent = message;
    container.replaceChildren(p);
  }

  function getEpubView() {
    try {
      return pdf?.getView?.() ?? pdf?.view ?? null;
    } catch {
      return null;
    }
  }

  function getEpubSectionLabel(index) {
    try {
      const label = getEpubView()?.getProgressOf?.(index)?.tocItem?.label;
      return typeof label === "string" ? label : "";
    } catch {
      return "";
    }
  }

  function getEpubSection(index) {
    const sections = getEpubView()?.book?.sections;
    if (!Array.isArray(sections)) return null;
    return sections[index] ?? null;
  }

  function getEpubPageLocation(pageNumber) {
    try {
      if (typeof pdf?.getPageLocation === "function") {
        const location = pdf.getPageLocation(pageNumber);
        if (location && Number.isFinite(Number(location.section))) {
          return {
            section: Math.max(0, Math.round(Number(location.section))),
            localPage: Math.max(
              1,
              Math.round(Number(location.sectionPage ?? location.localPage) || 1),
            ),
          };
        }
      }
    } catch {
      // usar el mapeo histórico página -> sección
    }
    return { section: Math.max(0, pageNumber - 1), localPage: 1 };
  }

  function renderPages() {
    if (!pagesGrid) return;
    const token = ++viewToken;
    disconnectObserver();
    releasePreviews();
    pagesGrid.replaceChildren();

    const total = getTotalPages();
    if (pagesCount) {
      pagesCount.textContent = total ? formatCount(total, "page", "pages") : "";
    }
    if (!total) {
      renderMessage(pagesGrid, "No document loaded.");
      return;
    }

    const isEpub = getDocType() === "epub";
    const current = getCurrentPage();
    const pendingPdfThumbnails = new Map();
    const pendingEpubThumbnails = new Map();

    for (let page = 1; page <= total; page += 1) {
      const cell = document.createElement("div");
      cell.className = "toolbar__popup__page-cell";
      cell.setAttribute("role", "listitem");
      cell.dataset.page = String(page);

      const item = document.createElement("button");
      item.type = "button";
      item.className = "toolbar__popup__page-item";
      item.dataset.page = String(page);
      const pageLocation = isEpub ? getEpubPageLocation(page) : null;
      const sectionLabel = isEpub ? getEpubSectionLabel(pageLocation.section) : "";
      const accessibleLabel = sectionLabel ? `Page ${page}: ${sectionLabel}` : `Page ${page}`;
      item.setAttribute("aria-label", accessibleLabel);
      item.title = accessibleLabel;
      if (page === current) {
        item.classList.add(ACTIVE_PAGE_CLASS);
        item.setAttribute("aria-current", "page");
      }

      const thumb = document.createElement("span");
      thumb.className = "toolbar__popup__page-thumb";
      if (isEpub) {
        const placeholder = document.createElement("span");
        placeholder.className = "toolbar__popup__page-placeholder";
        placeholder.textContent = String(page);
        placeholder.setAttribute("aria-hidden", "true");
        thumb.appendChild(placeholder);
        pendingEpubThumbnails.set(page, { thumb, placeholder });
      } else {
        const canvas = document.createElement("canvas");
        canvas.className = "toolbar__popup__page-canvas";
        canvas.setAttribute("aria-hidden", "true");
        thumb.appendChild(canvas);
        pendingPdfThumbnails.set(page, canvas);
      }

      const number = document.createElement("span");
      number.className = "toolbar__popup__page-number";
      number.textContent = `Page ${page}`;

      item.append(thumb, number);
      cell.appendChild(item);
      pagesGrid.appendChild(cell);
    }

    if (isEpub) loadEpubThumbnails(pendingEpubThumbnails, token);
    else loadPdfThumbnails(pendingPdfThumbnails, token);
  }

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
      activeObserver = observer;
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
      activeObserver = observer;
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

    let frame = null;
    let released = false;
    let loaded = false;
    let unloaded = false;

    const unload = () => {
      if (!loaded || unloaded) return;
      unloaded = true;
      try {
        section.unload?.();
      } catch {
        // ignorar errores al liberar la sección
      }
    };

    const release = () => {
      if (released) return;
      released = true;
      previewCleanups.delete(release);
      if (frame) {
        frame.remove();
        frame = null;
      }
      unload();
    };

    previewCleanups.add(release);

    try {
      const src = await section.load();
      loaded = true;
      if (released || token !== viewToken || !thumb.isConnected) {
        unload();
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
      frame.addEventListener(
        "load",
        () => {
          if (released) return;
          thumb.classList.add("toolbar__popup__page-thumb--loaded");
          placeholder?.remove();
        },
        { once: true },
      );
      frame.addEventListener(
        "error",
        () => {
          release();
        },
        { once: true },
      );
      thumb.appendChild(frame);
      frame.src = src;
    } catch {
      release();
    }
  }

  async function renderPdfThumbnail(doc, pageNumber, canvas, token) {
    try {
      const page = await doc.getPage(pageNumber);
      if (token !== viewToken) return;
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
      item.title = "No page destination";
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
    const book = (() => {
      try {
        return pdf?.getBook?.() ?? null;
      } catch {
        return null;
      }
    })();
    const toc = Array.isArray(book?.toc)
      ? book.toc
      : Array.isArray(book?.pageList)
        ? book.pageList
        : [];
    const entries = flattenTocEntries(toc);
    if (token !== viewToken) return;

    if (!entries.length) {
      if (chaptersCount) chaptersCount.textContent = "";
      renderMessage(chaptersList, "No chapter titles found.");
      return;
    }

    if (chaptersCount) {
      chaptersCount.textContent = formatCount(entries.length, "chapter", "chapters");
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
      renderMessage(chaptersList, "No chapter titles found.");
      return;
    }

    renderMessage(
      chaptersList,
      "Loading chapter titles…",
      "toolbar__popup__navigation-empty--loading",
    );
    let outline = [];
    try {
      outline = await doc.getOutline();
    } catch {
      outline = [];
    }
    if (token !== viewToken) return;

    const entries = flattenTocEntries(outline);
    if (!entries.length) {
      if (chaptersCount) chaptersCount.textContent = "";
      renderMessage(chaptersList, "No chapter titles found.");
      return;
    }

    const pages = await Promise.all(
      entries.map((entry) => resolveOutlinePage(doc, entry.dest).catch(() => null)),
    );
    if (token !== viewToken) return;

    chaptersList.replaceChildren();
    if (chaptersCount) {
      chaptersCount.textContent = formatCount(entries.length, "chapter", "chapters");
    }
    entries.forEach((entry, index) => {
      const page = pages[index];
      const action = page ? () => navigateToPage(page) : null;
      appendChapterItem(chaptersList, entry.label, entry.depth, action, page ? `Page ${page}` : "");
    });
  }

  async function renderChapters() {
    if (!chaptersList) return;
    const token = ++viewToken;
    disconnectObserver();
    chaptersList.replaceChildren();
    if (chaptersCount) chaptersCount.textContent = "";

    if (getDocType() === "epub") {
      renderEpubChapters(token);
      return;
    }
    await renderPdfChapters(token);
  }

  function focusFirstPageItem() {
    if (!isOpen() || currentSubmenu !== "pages") return;
    const active = pagesGrid?.querySelector(`.${ACTIVE_PAGE_CLASS}`);
    const first = pagesGrid?.querySelector(".toolbar__popup__page-item");
    (active ?? first ?? backButtons[0])?.focus?.();
  }

  function focusFirstChapterItem() {
    if (!isOpen() || currentSubmenu !== "chapters") return;
    const first = chaptersList?.querySelector(".toolbar__popup__chapter-item:not(:disabled)");
    (first ?? backButtons[0])?.focus?.();
  }

  function showPages() {
    showSubmenu("pages");
    renderPages();
    focusFirstPageItem();
  }

  async function showChapters() {
    showSubmenu("chapters");
    await renderChapters();
    focusFirstChapterItem();
  }

  function updateActivePage(pageNumber) {
    if (!pagesGrid) return;
    const current = Number(pageNumber);
    pagesGrid.querySelectorAll(".toolbar__popup__page-item[data-page]").forEach((item) => {
      const isActive = Number(item.dataset.page) === current;
      item.classList.toggle(ACTIVE_PAGE_CLASS, isActive);
      if (isActive) item.setAttribute("aria-current", "page");
      else item.removeAttribute("aria-current");
    });
  }

  function onButtonClick(event) {
    event.stopPropagation();
    if (isOpen()) closeMenu();
    else openMenu();
  }

  function onDocumentMouseDown(event) {
    if (!isOpen()) return;
    if (popup.contains(event.target) || button.contains(event.target)) return;
    closeMenu();
  }

  function onDocumentKeyDown(event) {
    if (event.key === "Escape" && isOpen()) {
      closeMenu();
      button.focus?.();
    }
  }

  function getFocusableItems() {
    return Array.from(popup.querySelectorAll("button:not([disabled])")).filter(
      (item) => !item.closest("[hidden]"),
    );
  }

  function onPopupKeyDown(event) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    const items = getFocusableItems();
    if (!items.length) return;
    event.preventDefault();
    event.stopPropagation();
    const index = items.indexOf(document.activeElement);
    const nextIndex =
      index === -1
        ? event.key === "ArrowDown"
          ? 0
          : items.length - 1
        : event.key === "ArrowDown"
          ? (index + 1) % items.length
          : (index - 1 + items.length) % items.length;
    items[nextIndex]?.focus();
  }

  function onGridClick(event) {
    const item = event.target?.closest?.("[data-page]");
    if (!item || !pagesGrid?.contains(item)) return;
    navigateToPage(Number(item.dataset.page));
  }

  function onPageSync(event) {
    const page = Number(event?.detail?.page);
    if (Number.isFinite(page) && page > 0) updateActivePage(Math.round(page));
  }

  button.addEventListener("click", onButtonClick);
  document.addEventListener("mousedown", onDocumentMouseDown);
  document.addEventListener("keydown", onDocumentKeyDown);
  document.addEventListener("kreader:page-sync", onPageSync);
  keydownRoot.addEventListener("keydown", onPopupKeyDown);
  pagesGrid?.addEventListener("click", onGridClick);

  choices.forEach((choice) => {
    choice.addEventListener("click", () => {
      const view = choice.dataset.view;
      if (view === "pages") showPages();
      else if (view === "chapters") showChapters();
    });
  });

  backButtons.forEach((backButton) => {
    backButton.addEventListener("click", () => {
      const previous = currentSubmenu;
      showRoot();
      choices.find((choice) => choice.dataset.view === previous)?.focus?.();
    });
  });

  showRoot();
  syncExpanded();

  return {
    open: openMenu,
    close: closeMenu,
    showPages,
    showChapters,
    renderPages,
    renderChapters,
    destroy: () => {
      button.removeEventListener("click", onButtonClick);
      document.removeEventListener("mousedown", onDocumentMouseDown);
      document.removeEventListener("keydown", onDocumentKeyDown);
      document.removeEventListener("kreader:page-sync", onPageSync);
      keydownRoot.removeEventListener("keydown", onPopupKeyDown);
      pagesGrid?.removeEventListener("click", onGridClick);
      disconnectObserver();
      releasePreviews();
    },
  };
}
