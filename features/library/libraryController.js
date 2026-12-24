/**
 * Controlador de la interfaz de la biblioteca (vista tipo Kindle).
 * Se comunica con el servicio y con la app principal mediante callbacks.
 */

import { applyIcons } from "../../shared/dom/iconLoader.js";
import { loadReadingProgress } from "../../shared/storage/readingProgress.js";
import {
  countLibraryFilters,
  getBookProgressInfo,
  getContinueReadingBook,
  getCoverPalette,
  getFormatLabel,
  getStatusLabel,
  getVisibleBooks,
  progressFileFromBook,
} from "./libraryModel.js";
import { captureDroppedItems, getFileListRootName, hasDraggedFiles } from "./librarySources.js";
import { getLocale, onLocaleChanged, t, tCount } from "../../shared/i18n/index.js";

const FILTERS = ["all", "reading", "favorites", "collections"];
const SORT_OPTIONS = ["recent", "title", "author", "progress", "added"];

function el(tag, className = "", text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null && text !== undefined) node.textContent = text;
  return node;
}

function plural(count, key) {
  return tCount(key, count);
}

function formatScanDate(timestamp) {
  if (!timestamp) return "";
  try {
    return new Intl.DateTimeFormat(getLocale(), { day: "numeric", month: "short" }).format(
      new Date(timestamp),
    );
  } catch {
    return "";
  }
}

function isAbortError(error) {
  return error?.name === "AbortError";
}

export function createLibraryController({
  service,
  root,
  toggleButton = document.querySelector(".toolbar__button--library"),
  onOpenBook = null,
  onOpen = null,
  onClose = null,
  autoRefresh = true,
  autoRefreshIntervalMs = 60000,
  now = () => Date.now(),
  confirmAction = (message) => window.confirm(message),
} = {}) {
  if (!service || !root) {
    throw new Error(t("library.needService"));
  }

  const byId = (id) => root.querySelector(`#${id}`);
  const elements = {
    summary: byId("library-summary"),
    addFolder: byId("library-add-folder"),
    addFiles: byId("library-add-files"),
    refresh: byId("library-refresh"),
    sourcesBtn: byId("library-sources-btn"),
    close: byId("library-close"),
    searchInput: byId("library-search-input"),
    sortSelect: byId("library-sort-select"),
    filters: Array.from(root.querySelectorAll("[data-filter]")),
    banner: byId("library-banner"),
    bannerText: byId("library-banner-text"),
    bannerAction: byId("library-banner-action"),
    bannerDismiss: byId("library-banner-dismiss"),
    sourcesPanel: byId("library-sources-panel"),
    sourcesList: byId("library-sources-list"),
    collectionsPanel: byId("library-collections-panel"),
    collectionsList: byId("library-collections-list"),
    collectionForm: byId("library-collection-form"),
    collectionName: byId("library-collection-name"),
    status: byId("library-status"),
    continueSection: byId("library-continue"),
    grid: byId("library-grid"),
    empty: byId("library-empty"),
    emptyTitle: byId("library-empty-title"),
    emptyText: byId("library-empty-text"),
    emptyActions: Array.from(root.querySelectorAll("[data-empty-action]")),
    menu: byId("library-book-menu"),
    dropOverlay: byId("library-drop-overlay"),
    folderInput: byId("library-folder-input"),
    filesInput: byId("library-files-input"),
  };

  let state = { books: [], collections: [], sources: [] };
  const view = {
    open: false,
    filter: "all",
    sort: "recent",
    search: "",
    collectionId: null,
    scanning: false,
    openingBookId: null,
    sourcesOpen: false,
  };
  let menuBookId = null;
  let menuAnchor = null;
  let bannerActionHandler = null;
  let dragDepth = 0;
  let lastAutoRefreshAt = 0;
  let collectionIdCounter = 0;

  const coverCache = new Map();

  function nextCollectionId() {
    collectionIdCounter += 1;
    return `menu-col-${collectionIdCounter}`;
  }

  function refreshIcons() {
    try {
      Promise.resolve(applyIcons(root)).catch(() => {});
    } catch {
      // Los iconos son decorativos; nunca deben romper la biblioteca.
    }
  }

  function enrichedBook(book) {
    const progress = loadReadingProgress(progressFileFromBook(book), book.docType);
    return { ...book, progressInfo: getBookProgressInfo(book, progress) };
  }

  function syncCoverCache() {
    const booksById = new Map(state.books.map((book) => [book.id, book]));
    for (const [bookId, entry] of coverCache) {
      const book = booksById.get(bookId);
      if (!book?.coverUpdatedAt || String(book.coverUpdatedAt) !== entry.key) {
        if (entry.url && typeof URL.revokeObjectURL === "function") {
          URL.revokeObjectURL(entry.url);
        }
        coverCache.delete(bookId);
      }
    }
  }

  function getCoverUrl(book) {
    if (!book.coverUpdatedAt) return null;
    const entry = coverCache.get(book.id);
    return entry && entry.key === String(book.coverUpdatedAt) ? entry.url : null;
  }

  function applyCoverToDom(bookId, url) {
    root.querySelectorAll(".library-cover").forEach((cover) => {
      if (cover.dataset.bookId !== bookId) return;
      let img = cover.querySelector(".library-cover__image");
      if (!img) {
        img = el("img", "library-cover__image");
        img.alt = "";
        img.decoding = "async";
        cover.append(img);
      }
      img.src = url;
      cover.classList.add("library-cover--image");
    });
  }

  async function ensureCover(book) {
    if (!book?.coverUpdatedAt) return;
    const key = String(book.coverUpdatedAt);
    if (coverCache.get(book.id)?.key === key) return;
    if (typeof URL?.createObjectURL !== "function") return;
    let blob = null;
    try {
      blob = await service.getCover(book.id);
    } catch {
      return;
    }
    if (!blob) return;
    if (coverCache.get(book.id)?.key === key) return;
    const url = URL.createObjectURL(blob);
    const previous = coverCache.get(book.id);
    if (previous?.url && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(previous.url);
    }
    coverCache.set(book.id, { key, url });
    applyCoverToDom(book.id, url);
  }

  function createCover(book) {
    const cover = el("span", "library-cover");
    cover.dataset.bookId = book.id;

    const palette = getCoverPalette(book.title || book.fileName || t("library.bookDefault"));
    const fallback = el("span", "library-cover__fallback");
    fallback.style.setProperty("--cover-hue", palette.hue);
    fallback.style.setProperty("--cover-hue-2", palette.secondHue);
    fallback.append(
      el("span", "library-cover__initials", palette.initials),
      el("span", "library-cover__title", book.title || t("library.untitled")),
    );
    if (book.author) {
      fallback.append(el("span", "library-cover__author", book.author));
    }
    cover.append(fallback);

    const url = getCoverUrl(book);
    if (url) {
      const img = el("img", "library-cover__image");
      img.alt = "";
      img.decoding = "async";
      img.src = url;
      cover.classList.add("library-cover--image");
      cover.append(img);
    } else if (book.coverUpdatedAt) {
      void ensureCover(book).catch(() => {});
    }
    return cover;
  }

  // --- Avisos, estado y banner -------------------------------------------

  function setStatus(text, busy = false) {
    if (!elements.status) return;
    elements.status.textContent = text || "";
    elements.status.hidden = !text;
    elements.status.dataset.busy = busy ? "true" : "false";
  }

  function renderBanner() {
    if (!elements.banner) return;
    if (!bannerState) {
      elements.banner.hidden = true;
      elements.banner.className = "library-banner";
      return;
    }
    elements.banner.className = `library-banner library-banner--${bannerState.type}`;
    elements.banner.hidden = false;
    if (elements.bannerText) elements.bannerText.textContent = bannerState.text;
    if (elements.bannerAction) {
      const action = bannerState.action;
      elements.bannerAction.hidden = !action;
      elements.bannerAction.textContent = action?.label || "";
      bannerActionHandler = typeof action?.handler === "function" ? action.handler : null;
    }
  }

  let bannerState = null;

  function setBanner(type, text, action = null) {
    bannerState = text ? { type, text, action } : null;
    renderBanner();
  }

  function dismissBanner() {
    bannerState = null;
    bannerActionHandler = null;
    renderBanner();
  }

  function updateBusy() {
    const busy = Boolean(view.scanning);
    root.setAttribute("aria-busy", busy ? "true" : "false");
    for (const button of [elements.addFolder, elements.addFiles, elements.refresh]) {
      if (button) button.disabled = busy;
    }
    for (const button of elements.emptyActions) {
      if (button && button.dataset.emptyAction !== "clear-filters") {
        button.disabled = busy;
      }
    }
  }

  // --- Render ------------------------------------------------------------

  function renderSummary() {
    if (!elements.summary) return;
    const total = state.books.length;
    if (!total && !state.sources.length) {
      elements.summary.textContent = t("library.summaryEmpty");
      return;
    }
    const counts = countLibraryFilters(state.books);
    elements.summary.textContent = [
      tCount("library.bookCount", total),
      t("library.summaryReading", { count: counts.reading }),
      tCount("library.favoriteCount", counts.favorites),
    ].join(" · ");
  }

  function renderFilters() {
    const counts = countLibraryFilters(state.books);
    const values = {
      all: counts.all,
      reading: counts.reading,
      favorites: counts.favorites,
      collections: state.collections.length,
    };
    for (const button of elements.filters) {
      const filter = button.dataset.filter;
      const active = filter === view.filter;
      button.classList.toggle("library-filter--active", active);
      button.setAttribute("aria-pressed", active ? "true" : "false");
    }
    root.querySelectorAll("[data-filter-count]").forEach((counter) => {
      const key = counter.dataset.filterCount;
      counter.textContent = String(values[key] ?? 0);
    });
  }

  function renderContinue() {
    const section = elements.continueSection;
    if (!section) return;
    section.replaceChildren();
    const book =
      view.filter === "all" && !view.search.trim() ? getContinueReadingBook(state.books) : null;
    section.hidden = !book;
    if (!book) return;

    const info = book.progressInfo;
    section.append(el("span", "library-continue__eyebrow", t("library.continueReading")));
    const body = el("div", "library-continue__body");

    const coverButton = el("button", "library-continue__cover-button");
    coverButton.type = "button";
    coverButton.setAttribute("aria-label", t("library.keepReading", { title: book.title }));
    coverButton.append(createCover(book));
    coverButton.addEventListener("click", () => {
      void openBook(book.id);
    });

    const textWrap = el("div", "library-continue__info");
    const titleButton = el("button", "library-continue__title", book.title);
    titleButton.type = "button";
    titleButton.addEventListener("click", () => {
      void openBook(book.id);
    });
    textWrap.append(titleButton);
    if (book.author) {
      textWrap.append(el("p", "library-continue__author", book.author));
    }

    const progressRow = el("div", "library-continue__progress-row");
    const track = el("div", "library-progress");
    track.setAttribute("role", "progressbar");
    track.setAttribute("aria-valuemin", "0");
    track.setAttribute("aria-valuemax", "100");
    track.setAttribute("aria-valuenow", String(info.percentLabel));
    const bar = el("span", "library-progress__bar");
    bar.style.width = `${Math.max(0, Math.min(100, info.percentLabel))}%`;
    track.append(bar);
    progressRow.append(track, el("span", "library-continue__percent", `${info.percentLabel} %`));
    textWrap.append(progressRow);

    const resumeButton = el(
      "button",
      "library-button library-button--primary library-button--small library-continue__resume",
      info.status === "reading" ? t("library.keepReadingShort") : t("library.openBook"),
    );
    resumeButton.type = "button";
    resumeButton.addEventListener("click", () => {
      void openBook(book.id);
    });
    textWrap.append(resumeButton);
    body.append(coverButton, textWrap);
    section.append(body);
  }

  function createCard(book) {
    const card = el("article", "library-card");
    card.setAttribute("role", "listitem");
    card.dataset.bookId = book.id;

    const coverWrap = el("div", "library-card__cover-wrap");
    const coverButton = el("button", "library-card__cover-button");
    coverButton.type = "button";
    coverButton.setAttribute("aria-label", t("library.openBookNamed", { title: book.title }));
    coverButton.append(createCover(book));

    const format = el("span", "library-card__format", getFormatLabel(book.format));
    coverButton.append(format);

    const info = book.progressInfo;
    if (info?.percent > 0) {
      const track = el("span", "library-card__cover-progress");
      track.setAttribute("aria-hidden", "true");
      const bar = el("span");
      bar.style.width = `${Math.max(0, Math.min(100, info.percentLabel))}%`;
      track.append(bar);
      coverButton.append(track);
    }
    coverButton.addEventListener("click", () => {
      void openBook(book.id);
    });

    const favButton = el(
      "button",
      `library-card__favorite${book.favorite ? " library-card__favorite--active" : ""}`,
    );
    favButton.type = "button";
    favButton.dataset.icon = "heart";
    favButton.title = book.favorite ? t("library.removeFavorite") : t("library.addFavorite");
    favButton.setAttribute(
      "aria-label",
      book.favorite
        ? t("library.removeFavoriteNamed", { title: book.title })
        : t("library.addFavoriteNamed", { title: book.title }),
    );
    favButton.setAttribute("aria-pressed", book.favorite ? "true" : "false");
    favButton.addEventListener("click", (event) => {
      event.stopPropagation();
      void toggleFavorite(book.id);
    });

    const menuButton = el("button", "library-card__menu-button");
    menuButton.type = "button";
    menuButton.dataset.icon = "more";
    menuButton.title = t("library.moreActions");
    menuButton.setAttribute("aria-label", t("library.moreActionsNamed", { title: book.title }));
    menuButton.setAttribute("aria-haspopup", "menu");
    menuButton.setAttribute("aria-expanded", menuBookId === book.id ? "true" : "false");
    menuButton.addEventListener("click", (event) => {
      event.stopPropagation();
      if (menuBookId === book.id) closeMenu();
      else openMenu(book.id, menuButton);
    });
    coverWrap.append(coverButton, favButton, menuButton);

    const titleButton = el("button", "library-card__title", book.title);
    titleButton.type = "button";
    titleButton.addEventListener("click", () => {
      void openBook(book.id);
    });

    const author = el("p", "library-card__author", book.author || "");
    author.hidden = !book.author;

    const meta = el("p", "library-card__meta");
    meta.append(el("span", "", getStatusLabel(info?.status || "unread")));
    if (Number.isFinite(book.totalPages) && book.totalPages > 0) {
      meta.append(
        el("span", "library-card__meta-sep", "·"),
        el("span", "", t("library.pagesCount", { count: book.totalPages })),
      );
    }
    if (info?.percent > 0) {
      meta.append(
        el("span", "library-card__meta-sep", "·"),
        el("span", "", `${info.percentLabel} %`),
      );
    }

    card.append(coverWrap, titleButton, author, meta);
    card.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      openMenu(book.id, menuButton);
    });
    return card;
  }

  function renderGrid() {
    const grid = elements.grid;
    if (!grid) return;
    grid.replaceChildren();

    const visible = getVisibleBooks(state.books, {
      filter: view.filter,
      search: view.search,
      collectionId: view.collectionId,
      sort: view.sort,
    });

    const fragment = document.createDocumentFragment();
    for (const book of visible) fragment.append(createCard(book));
    grid.append(fragment);
    grid.hidden = visible.length === 0;

    const libraryEmpty = state.books.length === 0;
    const noResults = !libraryEmpty && visible.length === 0;
    if (elements.empty) {
      elements.empty.hidden = !libraryEmpty && !noResults;
      if (elements.emptyTitle) {
        elements.emptyTitle.textContent = libraryEmpty
          ? t("library.emptyTitle")
          : t("library.emptyFilteredTitle");
      }
      if (elements.emptyText) {
        elements.emptyText.textContent = libraryEmpty
          ? t("library.emptyText")
          : t("library.emptyFilteredText");
      }
      for (const action of elements.emptyActions) {
        const kind = action.dataset.emptyAction;
        if (kind === "clear-filters") {
          action.hidden = !noResults;
        } else {
          action.hidden = !libraryEmpty;
        }
      }
    }
  }

  function getSourceBookCount(sourceId) {
    return state.books.filter((book) => book.sourceId === sourceId).length;
  }

  function sourceNeedsPermission(source) {
    return source.kind === "directory" && source.permission !== "granted";
  }

  function renderSources() {
    const list = elements.sourcesList;
    if (!list) return;
    list.replaceChildren();
    if (!state.sources.length) {
      list.append(el("p", "library-panel__empty", t("library.noSources")));
      return;
    }
    for (const source of state.sources) {
      const row = el("article", "library-source");
      row.setAttribute("role", "listitem");
      row.dataset.sourceId = source.id;

      const icon = el("span", "library-source__icon");
      icon.dataset.icon = source.kind === "directory" ? "folder" : "book-open";
      icon.setAttribute("aria-hidden", "true");

      const body = el("div", "library-source__body");
      const name = el("p", "library-source__name", source.name || t("library.sourceDefault"));
      name.title = source.name || "";
      const meta = el("p", "library-source__meta");
      meta.append(el("span", "", plural(getSourceBookCount(source.id), "library.bookCount")));
      const updated = formatScanDate(source.lastScanAt);
      meta.append(
        el(
          "span",
          "",
          updated ? t("library.updatedAt", { date: updated }) : t("library.notUpdated"),
        ),
      );
      if (sourceNeedsPermission(source)) {
        meta.append(el("span", "library-source__status", t("library.permissionNeeded")));
      }
      body.append(name, meta);

      const actions = el("div", "library-source__actions");
      if (source.kind === "directory" && sourceNeedsPermission(source)) {
        const reconnect = el(
          "button",
          "library-button library-button--small",
          t("library.reconnect"),
        );
        reconnect.type = "button";
        reconnect.addEventListener("click", () => {
          void reconnectSource(source);
        });
        actions.append(reconnect);
      }
      const update = el("button", "library-button library-button--small", t("library.update"));
      update.type = "button";
      update.addEventListener("click", () => {
        void scanSingleSource(source, { interactivePermission: true, notify: true });
      });
      const remove = el("button", "library-button library-button--small", t("library.remove"));
      remove.type = "button";
      remove.addEventListener("click", () => {
        void removeSource(source);
      });
      actions.append(update, remove);

      row.append(icon, body, actions);
      list.append(row);
    }
  }

  function renderCollections() {
    const list = elements.collectionsList;
    if (!list) return;
    list.replaceChildren();
    if (!state.collections.length) {
      list.append(el("p", "library-collections-empty", t("library.collectionsEmpty")));
      return;
    }
    for (const collection of state.collections) {
      const count = state.books.filter((book) =>
        (book.collectionIds || []).includes(collection.id),
      ).length;
      const active = view.filter === "collections" && view.collectionId === collection.id;
      const pill = el("div", `library-collection${active ? " library-collection--active" : ""}`);
      pill.setAttribute("role", "listitem");

      const select = el("button", "library-collection__select");
      select.type = "button";
      select.setAttribute("aria-pressed", active ? "true" : "false");
      select.title = t("library.collectionBooksAria", { name: collection.name });
      select.append(
        el("span", "library-collection__name", collection.name),
        el("span", "library-collection__count", plural(count, "library.bookCount")),
      );
      select.addEventListener("click", () => {
        selectCollection(collection.id);
      });

      const remove = el("button", "library-collection__delete");
      remove.type = "button";
      remove.dataset.icon = "close";
      remove.setAttribute(
        "aria-label",
        t("library.deleteCollectionAria", { name: collection.name }),
      );
      remove.title = t("library.deleteCollection");
      remove.addEventListener("click", () => {
        void deleteCollection(collection);
      });

      pill.append(select, remove);
      list.append(pill);
    }
  }

  function renderPanels() {
    if (elements.sourcesPanel) elements.sourcesPanel.hidden = !view.sourcesOpen;
    if (elements.sourcesBtn) {
      elements.sourcesBtn.setAttribute("aria-expanded", view.sourcesOpen ? "true" : "false");
    }
    const collectionsOpen = view.filter === "collections";
    if (elements.collectionsPanel) elements.collectionsPanel.hidden = !collectionsOpen;
    renderSources();
    renderCollections();
  }

  function renderMenu() {
    const menu = elements.menu;
    if (!menu) return;
    if (!menuBookId) {
      menu.hidden = true;
      return;
    }
    const book = state.books.find((item) => item.id === menuBookId);
    if (!book) {
      closeMenu();
      return;
    }
    menu.replaceChildren();

    const header = el("div", "library-menu__header");
    const title = el("span", "library-menu__title", book.title);
    title.title = book.title;
    header.append(
      title,
      el("span", "library-menu__author", book.author || getFormatLabel(book.format)),
    );
    menu.append(header);

    const open = el(
      "button",
      "library-menu__item",
      book.progressInfo?.status === "reading"
        ? t("library.keepReadingShort")
        : t("library.openBook"),
    );
    open.type = "button";
    open.setAttribute("role", "menuitem");
    open.addEventListener("click", () => {
      closeMenu();
      void openBook(book.id);
    });
    menu.append(open);

    const favorite = el(
      "button",
      "library-menu__item",
      book.favorite ? t("library.removeFavorite") : t("library.addFavorite"),
    );
    favorite.type = "button";
    favorite.setAttribute("role", "menuitem");
    favorite.addEventListener("click", () => {
      void toggleFavorite(book.id);
    });
    menu.append(favorite);

    const collectionsSection = el("div", "library-menu__section");
    collectionsSection.append(el("span", "library-menu__label", t("library.collectionsTitle")));
    if (state.collections.length) {
      for (const collection of state.collections) {
        const checked = (book.collectionIds || []).includes(collection.id);
        const item = el("button", "library-menu__item library-menu__collection");
        item.type = "button";
        item.setAttribute("role", "menuitemcheckbox");
        item.setAttribute("aria-checked", checked ? "true" : "false");
        const check = el("span", "library-menu__check", "✓");
        check.setAttribute("aria-hidden", "true");
        item.append(check, el("span", "library-menu__collection-name", collection.name));
        item.addEventListener("click", () => {
          void toggleBookCollection(book.id, collection.id);
        });
        collectionsSection.append(item);
      }
    } else {
      collectionsSection.append(el("p", "library-menu__empty", t("library.noCollections")));
    }

    const newForm = el("form", "library-menu__new-collection");
    const inputId = nextCollectionId();
    const input = el("input");
    input.type = "text";
    input.maxLength = 60;
    input.placeholder = t("library.newCollection");
    input.setAttribute("aria-label", t("library.newCollectionAria"));
    input.autocomplete = "off";
    const create = el("button", "", t("library.createCollection"));
    create.type = "submit";
    newForm.addEventListener("submit", (event) => {
      event.preventDefault();
      void createCollectionForBook(book.id, input.value, inputId);
    });
    newForm.append(input, create);
    collectionsSection.append(newForm);
    menu.append(collectionsSection);

    const remove = el(
      "button",
      "library-menu__item library-menu__item--danger",
      t("library.removeFromLibrary"),
    );
    remove.type = "button";
    remove.setAttribute("role", "menuitem");
    remove.addEventListener("click", () => {
      void removeBook(book.id, book.title);
    });
    menu.append(remove);

    menu.hidden = false;
    if (menuAnchor) positionMenu(menuAnchor);
    refreshIcons();
  }

  function positionMenu(anchor) {
    const menu = elements.menu;
    if (!menu) return;
    const rect = anchor?.getBoundingClientRect?.() ?? { left: 8, top: 8, right: 8, bottom: 8 };
    const width = menu.offsetWidth || 288;
    const height = menu.offsetHeight || 320;
    const viewportWidth = window.innerWidth || 1024;
    const viewportHeight = window.innerHeight || 768;
    let left = rect.right - width;
    left = Math.max(8, Math.min(left, viewportWidth - width - 8));
    let top = rect.bottom + 6;
    if (top + height > viewportHeight - 8) top = Math.max(8, rect.top - height - 6);
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
  }

  function renderAll() {
    renderSummary();
    renderFilters();
    renderPanels();
    renderContinue();
    renderGrid();
    renderMenu();
    renderBanner();
    updateBusy();
    refreshIcons();
  }

  // --- Menú contextual ----------------------------------------------------

  function openMenu(bookId, anchor) {
    menuBookId = bookId;
    menuAnchor = anchor || null;
    renderMenu();
    for (const button of root.querySelectorAll(".library-card__menu-button")) {
      const card = button.closest(".library-card");
      button.setAttribute("aria-expanded", card?.dataset.bookId === bookId ? "true" : "false");
    }
  }

  function closeMenu() {
    if (!menuBookId) {
      if (elements.menu) elements.menu.hidden = true;
      return;
    }
    menuBookId = null;
    menuAnchor = null;
    if (elements.menu) elements.menu.hidden = true;
    for (const button of root.querySelectorAll(".library-card__menu-button")) {
      button.setAttribute("aria-expanded", "false");
    }
  }

  // --- Operaciones --------------------------------------------------------

  async function reloadState() {
    const loaded = await service.loadState();
    state = {
      books: (loaded?.books || []).map(enrichedBook),
      collections: Array.isArray(loaded?.collections) ? loaded.collections : [],
      sources: Array.isArray(loaded?.sources) ? loaded.sources : [],
    };
    syncCoverCache();
    if (view.open) renderAll();
    return state;
  }

  function handleError(error, fallbackMessage = t("library.operationFailed")) {
    console.error(fallbackMessage, error);
    setStatus("", false);
    const message = error?.message ? `${fallbackMessage} ${error.message}` : fallbackMessage;
    setBanner("error", message);
  }

  function summarizeChanges(totals) {
    const parts = [];
    if (totals.added) parts.push(tCount("library.newBook", totals.added));
    if (totals.updated) parts.push(tCount("library.summaryUpdated", totals.updated));
    if (totals.removed) parts.push(tCount("library.summaryRemoved", totals.removed));
    return parts.join(" · ");
  }

  function handleProgress(progress) {
    if (!progress) return;
    if (progress.phase === "discover") {
      const count = Number(progress.count) || 0;
      const sourceName = progress.sourceName || t("library.folderDefault");
      setStatus(
        count
          ? t("library.searchingFound", {
              name: sourceName,
              found: tCount("library.found", count),
            })
          : t("library.searchingNamed", { name: sourceName }),
        true,
      );
    } else if (progress.phase === "inspect") {
      const current = Number(progress.current) || 0;
      const total = Number(progress.total) || 0;
      const step = total ? `${current}/${total}` : `${current}`;
      setStatus(
        t("library.preparingCount", {
          step,
          relative: progress.relativePath ? `: «${progress.relativePath}»` : "…",
        }),
        true,
      );
    }
  }

  function showScanSummary(totals, { prefix = "", ignored = 0, anySource = true } = {}) {
    if (totals.needsPermission) {
      setBanner("warning", t("library.reconnectSome"), {
        label: t("library.viewSources"),
        handler: openSourcesPanel,
      });
      return;
    }
    const changed = summarizeChanges(totals);
    if (changed) {
      setBanner("success", `${prefix ? `${prefix}: ` : ""}${changed}.`);
      return;
    }
    if (!anySource || !totals.skipped) {
      setBanner(
        "warning",
        ignored > 0 ? t("library.compatibleNotFound") : t("library.compatibleNotFoundShort"),
      );
      return;
    }
    if (ignored > 0) {
      setBanner(
        "info",
        t("library.noSupportedChanges", { ignored: tCount("library.ignoredFiles", ignored) }),
      );
    } else {
      setBanner("info", t("library.alreadyInLibrary"));
    }
  }

  async function importFileList(
    fileList,
    { rootName = "", sourceName = "", createSource = true } = {},
  ) {
    if (view.scanning) {
      setBanner("info", t("library.waitCurrentOperationFiles"));
      return null;
    }
    view.scanning = true;
    updateBusy();
    setStatus(t("library.preparingSelected"), true);
    try {
      const result = await service.importFiles(fileList, {
        rootName,
        sourceName: sourceName || t("library.localFiles"),
        createSource,
        onProgress: handleProgress,
      });
      await reloadState();
      if (!result?.source) {
        showScanSummary(
          { added: 0, updated: 0, removed: 0, skipped: 0 },
          { ignored: result?.ignored || 0 },
        );
        return result;
      }
      showScanSummary(
        {
          added: result.added || 0,
          updated: result.updated || 0,
          removed: result.removed || 0,
          skipped: result.skipped || 0,
        },
        { ignored: result.ignored || 0 },
      );
      return result;
    } catch (error) {
      handleError(error, t("library.addBooksFailed"));
      return null;
    } finally {
      view.scanning = false;
      updateBusy();
      setStatus("", false);
    }
  }

  async function addDirectoryHandle(handle) {
    if (view.scanning) {
      setBanner("info", t("library.waitCurrentOperationFolder"));
      return null;
    }
    view.scanning = true;
    updateBusy();
    setStatus(
      t("library.analyzingNamed", { name: handle.name || t("library.folderDefault") }),
      true,
    );
    try {
      const result = await service.addDirectoryHandle(handle, {
        interactivePermission: true,
        onProgress: handleProgress,
      });
      await reloadState();
      showScanSummary(
        {
          added: result.added || 0,
          updated: result.updated || 0,
          removed: result.removed || 0,
          skipped: result.skipped || 0,
          needsPermission: result.needsPermission,
        },
        { anySource: result.added + result.updated + result.skipped > 0 },
      );
      return result;
    } catch (error) {
      handleError(error, t("library.addFolderFailed"));
      return null;
    } finally {
      view.scanning = false;
      updateBusy();
      setStatus("", false);
    }
  }

  async function chooseFolder() {
    const picker =
      typeof window.showDirectoryPicker === "function"
        ? () => window.showDirectoryPicker({ id: "kreader-library", mode: "read" })
        : null;
    if (!picker) {
      elements.folderInput?.click();
      return;
    }
    let handle = null;
    try {
      handle = await picker();
    } catch (error) {
      if (isAbortError(error)) return;
      setBanner("error", t("library.folderPickerFailed"));
      return;
    }
    if (!handle) return;
    await addDirectoryHandle(handle);
  }

  async function handleFolderInput(event) {
    const files = Array.from(event.target.files || []);
    if (!files.length) return;
    const rootName = getFileListRootName(files);
    await importFileList(files, { createSource: true, rootName });
    event.target.value = "";
  }

  async function handleFilesInput(event) {
    const files = Array.from(event.target.files || []);
    if (!files.length) return;
    await importFileList(files, {
      createSource: true,
      rootName: t("library.localFiles"),
      sourceName: t("library.localFiles"),
    });
    event.target.value = "";
  }

  function mergeTotals(target, result) {
    if (!result) return target;
    target.added += result.added || 0;
    target.updated += result.updated || 0;
    target.removed += result.removed || 0;
    target.skipped += result.skipped || 0;
    if (result.needsPermission) target.needsPermission = true;
    return target;
  }

  async function processDroppedItems(captured) {
    if (view.scanning) {
      setBanner("info", t("library.waitCurrentOperationDrop"));
      return;
    }
    view.scanning = true;
    updateBusy();
    const totals = { added: 0, updated: 0, removed: 0, skipped: 0, needsPermission: false };
    let ignored = 0;
    let anySource = false;
    try {
      const handles = (await Promise.all(captured.handlePromises || [])).filter(Boolean);
      const directories = handles.filter((handle) => handle.kind === "directory");
      const fileHandles = handles.filter((handle) => handle.kind === "file");

      for (const directory of directories) {
        setStatus(
          t("library.analyzingNamed", { name: directory.name || t("library.folderDefault") }),
          true,
        );
        try {
          const result = await service.addDirectoryHandle(directory, {
            interactivePermission: true,
            onProgress: handleProgress,
          });
          mergeTotals(totals, result);
          anySource = true;
        } catch (error) {
          console.warn(t("library.dropFolderFailed"), error);
        }
      }

      const droppedFiles = [];
      for (const handle of fileHandles) {
        try {
          droppedFiles.push(await handle.getFile());
        } catch (error) {
          console.warn(t("library.dropFileReadFailed"), error);
          ignored += 1;
        }
      }
      if (!directories.length && !fileHandles.length) {
        droppedFiles.push(...(captured.files || []));
      }

      if (droppedFiles.length) {
        const webkitRoot = getFileListRootName(droppedFiles);
        setStatus(t("library.preparingDropped"), true);
        const result = await service.importFiles(droppedFiles, {
          createSource: true,
          rootName: webkitRoot || t("library.localFiles"),
          sourceName: t("library.localFiles"),
          onProgress: handleProgress,
        });
        mergeTotals(totals, result);
        ignored += result.ignored || 0;
        if (result.source) anySource = true;
      }

      await reloadState();
      showScanSummary(totals, { ignored, anySource });
    } catch (error) {
      handleError(error, t("library.dropItemsFailed"));
    } finally {
      view.scanning = false;
      updateBusy();
      setStatus("", false);
    }
  }

  async function scanSingleSource(source, { interactivePermission = false, notify = false } = {}) {
    if (view.scanning) return null;
    view.scanning = true;
    updateBusy();
    setStatus(t("library.updatingNamed", { name: source.name }), true);
    try {
      const result = await service.scanSource(source, {
        interactivePermission,
        onProgress: handleProgress,
      });
      await reloadState();
      if (result.needsPermission) {
        setBanner("warning", t("library.sourcePermission", { name: source.name }), {
          label: t("library.reconnect"),
          handler: () => void reconnectSource(result.source || source),
        });
      } else if (notify) {
        showScanSummary(
          {
            added: result.added || 0,
            updated: result.updated || 0,
            removed: result.removed || 0,
            skipped: result.skipped || 0,
          },
          {},
        );
      }
      return result;
    } catch (error) {
      handleError(error, t("library.updateFailedNamed", { name: source.name }));
      return null;
    } finally {
      view.scanning = false;
      updateBusy();
      setStatus("", false);
    }
  }

  async function reconnectSource(source) {
    await scanSingleSource(source, { interactivePermission: true, notify: true });
  }

  async function refresh({ manual = false } = {}) {
    if (view.scanning) return null;
    if (!state.sources.length) {
      if (manual) {
        setBanner("info", t("library.addSourceToUpdate"));
      }
      return null;
    }
    view.scanning = true;
    updateBusy();
    const totals = { added: 0, updated: 0, removed: 0, skipped: 0 };
    const permissionSources = [];
    const failed = [];
    try {
      for (const source of state.sources) {
        setStatus(t("library.updatingNamed", { name: source.name }), true);
        try {
          const result = await service.scanSource(source, {
            interactivePermission: false,
            onProgress: handleProgress,
          });
          mergeTotals(totals, result);
          if (result.needsPermission)
            permissionSources.push(source.name || t("library.folderDefault"));
        } catch (error) {
          console.warn(t("library.updateFailedSourceNamed", { name: source.name }), error);
          failed.push(source.name || t("library.folderDefault"));
        }
      }
      await reloadState();
    } finally {
      view.scanning = false;
      updateBusy();
      setStatus("", false);
    }

    const changed = summarizeChanges(totals);
    if (permissionSources.length) {
      setBanner(
        "warning",
        t("library.permissionReconnectMany", {
          names: permissionSources.map((name) => t("library.quotedName", { name })).join(", "),
        }),
        { label: t("library.viewSources"), handler: openSourcesPanel },
      );
    } else if (failed.length) {
      setBanner(
        "error",
        t("library.updateSomeFailed", {
          names: failed.map((name) => t("library.quotedName", { name })).join(", "),
        }),
      );
    } else if (changed) {
      setBanner("success", t("library.updatedWithChanges", { changes: changed }));
    } else if (manual) {
      setBanner("info", t("library.updatedNoChanges"));
    } else if (bannerState?.type === "success") {
      dismissBanner();
    }
    return { ...totals, permissionSources, failed };
  }

  async function openBook(bookId) {
    if (view.openingBookId) return false;
    const book = state.books.find((item) => item.id === bookId);
    if (!book) {
      setBanner("error", t("library.bookNotInLibrary"));
      return false;
    }
    closeMenu();
    view.openingBookId = bookId;
    root.dataset.openingBook = bookId;
    setStatus(t("library.openingNamed", { title: book.title }), true);
    try {
      const file = await service.getBookFile(bookId, { interactivePermission: true });
      let opened = true;
      if (typeof onOpenBook === "function") opened = await onOpenBook(file, book);
      if (opened === false) {
        setStatus("", false);
        return false;
      }
      await service.markBookOpened(bookId);
      await reloadState();
      setStatus("", false);
      close();
      return true;
    } catch (error) {
      console.error(t("library.openFailed"), error);
      setStatus("", false);
      if (error?.code === "permission") {
        setBanner("warning", error.message, {
          label: t("library.viewSources"),
          handler: openSourcesPanel,
        });
      } else if (error?.code === "missing" || error?.code === "source-missing") {
        setBanner("warning", error.message, {
          label: t("library.update"),
          handler: () => void refresh({ manual: true }),
        });
      } else {
        setBanner(
          "error",
          t("library.openFailedNamed", {
            title: book.title,
            detail: error?.message || t("library.unknownError"),
          }),
        );
      }
      return false;
    } finally {
      view.openingBookId = null;
      delete root.dataset.openingBook;
    }
  }

  async function toggleFavorite(bookId) {
    try {
      await service.toggleFavorite(bookId);
      await reloadState();
    } catch (error) {
      handleError(error, t("library.favoriteUpdateFailed"));
    }
  }

  async function toggleBookCollection(bookId, collectionId) {
    const book = state.books.find((item) => item.id === bookId);
    if (!book) return;
    const current = Array.isArray(book.collectionIds) ? book.collectionIds : [];
    const next = current.includes(collectionId)
      ? current.filter((id) => id !== collectionId)
      : [...current, collectionId];
    try {
      await service.setBookCollections(bookId, next);
      await reloadState();
    } catch (error) {
      handleError(error, t("library.collectionUpdateFailed"));
    }
  }

  async function createCollectionForBook(bookId, rawName) {
    try {
      const collection = await service.createCollection(rawName);
      const book = state.books.find((item) => item.id === bookId);
      const current = Array.isArray(book?.collectionIds) ? book.collectionIds : [];
      if (book && !current.includes(collection.id)) {
        await service.setBookCollections(bookId, [...current, collection.id]);
      }
      await reloadState();
      setStatus(t("library.collectionCreated", { name: collection.name }), false);
    } catch (error) {
      if (error?.code === "invalid" || error?.code === "duplicate") {
        setBanner("error", error.message);
      } else {
        handleError(error, t("library.collectionCreateFailed"));
      }
    }
  }

  async function handleCollectionFormSubmit(event) {
    event.preventDefault();
    if (!elements.collectionName) return;
    try {
      const collection = await service.createCollection(elements.collectionName.value);
      elements.collectionName.value = "";
      await reloadState();
      setStatus(t("library.collectionCreated", { name: collection.name }), false);
    } catch (error) {
      if (error?.code === "invalid" || error?.code === "duplicate") {
        setBanner("error", error.message);
      } else {
        handleError(error, t("library.collectionCreateFailed"));
      }
    }
  }

  async function deleteCollection(collection) {
    const count = state.books.filter((book) =>
      (book.collectionIds || []).includes(collection.id),
    ).length;
    const accepted = confirmAction(
      `${t("library.confirmDeleteCollection", { name: collection.name })}${
        count
          ? t("library.collectionDeleteBooksNotice", {
              books: tCount("library.bookCount", count),
            })
          : ""
      }`,
    );
    if (!accepted) return;
    try {
      await service.deleteCollection(collection.id);
      if (view.collectionId === collection.id) view.collectionId = null;
      await reloadState();
      setStatus(t("library.collectionDeleted", { name: collection.name }), false);
    } catch (error) {
      handleError(error, t("library.collectionDeleteFailed"));
    }
  }

  async function removeBook(bookId, title) {
    const accepted = confirmAction(t("library.confirmRemoveBook", { title }));
    if (!accepted) return;
    closeMenu();
    try {
      await service.removeBook(bookId);
      await reloadState();
      setStatus(t("library.bookRemoved", { title }), false);
    } catch (error) {
      handleError(error, t("library.bookRemoveFailed"));
    }
  }

  async function removeSource(source) {
    const count = getSourceBookCount(source.id);
    const accepted = confirmAction(
      `${t("library.confirmRemoveSource", { name: source.name })}${
        count
          ? t("library.sourceRemoveBooksNotice", {
              books: tCount("library.bookCount", count),
            })
          : ""
      }`,
    );
    if (!accepted) return;
    try {
      await service.removeSource(source.id);
      await reloadState();
      setStatus(t("library.sourceRemoved", { name: source.name }), false);
    } catch (error) {
      handleError(error, t("library.sourceRemoveFailed"));
    }
  }

  async function notifyDocumentOpened(file) {
    try {
      const updated = await service.notifyFileOpened(file);
      if (updated && view.open) await reloadState();
      return updated;
    } catch (error) {
      console.warn(t("library.registerOpenFailed"), error);
      return null;
    }
  }

  // --- Paneles, filtros y navegación -------------------------------------

  function openSourcesPanel() {
    view.sourcesOpen = true;
    renderPanels();
    refreshIcons();
    if (elements.sourcesPanel && typeof elements.sourcesPanel.scrollIntoView === "function") {
      try {
        elements.sourcesPanel.scrollIntoView({ block: "nearest" });
      } catch {
        // ignorar
      }
    }
  }

  function toggleSourcesPanel() {
    view.sourcesOpen = !view.sourcesOpen;
    renderPanels();
    refreshIcons();
  }

  function setFilter(filter) {
    if (!FILTERS.includes(filter)) return;
    view.filter = filter;
    if (filter !== "collections") view.collectionId = null;
    closeMenu();
    renderAll();
  }

  function selectCollection(collectionId) {
    if (view.filter === "collections" && view.collectionId === collectionId) {
      view.collectionId = null;
    } else {
      view.filter = "collections";
      view.collectionId = collectionId;
    }
    closeMenu();
    renderAll();
  }

  function setSearch(value) {
    view.search = String(value ?? "");
    renderFilters();
    renderContinue();
    renderGrid();
    refreshIcons();
  }

  function setSort(sort) {
    if (SORT_OPTIONS.includes(sort)) view.sort = sort;
    if (elements.sortSelect) elements.sortSelect.value = view.sort;
    renderGrid();
    refreshIcons();
  }

  function clearFilters() {
    view.filter = "all";
    view.search = "";
    view.collectionId = null;
    if (elements.searchInput) elements.searchInput.value = "";
    renderAll();
  }

  async function open() {
    if (view.open) return;
    view.open = true;
    root.hidden = false;
    toggleButton?.setAttribute("aria-expanded", "true");
    closeMenu();
    try {
      onOpen?.();
    } catch (error) {
      console.warn(t("library.openFailed"), error);
    }
    setStatus(t("library.loading"), true);
    try {
      await reloadState();
    } catch (error) {
      handleError(error, t("library.loadFailed"));
    }
    setStatus("", false);
    renderAll();

    const pending = state.sources.filter(sourceNeedsPermission);
    if (!bannerState && pending.length) {
      setBanner(
        "warning",
        t("library.permissionReconnectMany", {
          names: pending.map((source) => t("library.quotedName", { name: source.name })).join(", "),
        }),
        { label: t("library.viewSources"), handler: openSourcesPanel },
      );
    }

    const currentTime = now();
    if (
      autoRefresh &&
      state.sources.length &&
      currentTime - lastAutoRefreshAt >= autoRefreshIntervalMs
    ) {
      lastAutoRefreshAt = currentTime;
      await refresh({ manual: false });
    }
  }

  function close() {
    if (!view.open) return;
    view.open = false;
    root.hidden = true;
    toggleButton?.setAttribute("aria-expanded", "false");
    closeMenu();
    view.sourcesOpen = false;
    dragDepth = 0;
    elements.dropOverlay?.classList.remove("library-drop-overlay--visible");
    try {
      onClose?.();
    } catch (error) {
      console.warn(t("library.closeFailed"), error);
    }
  }

  function toggle() {
    if (view.open) close();
    else void open();
  }

  function updateDropOverlay() {
    elements.dropOverlay?.classList.toggle("library-drop-overlay--visible", dragDepth > 0);
  }

  // --- Eventos ------------------------------------------------------------

  function onDocumentKeyDown(event) {
    if (event.key !== "Escape") return;
    if (menuBookId) {
      closeMenu();
      return;
    }
    if (view.open) close();
  }

  function onDocumentClick(event) {
    if (!menuBookId) return;
    const target = event.target;
    if (
      target &&
      typeof target.closest === "function" &&
      (target.closest("#library-book-menu") ||
        target.closest(".library-card__menu-button") ||
        target.closest(".library-continue__cover-button"))
    ) {
      return;
    }
    closeMenu();
  }

  function onRootDragEnter(event) {
    if (!view.open || !hasDraggedFiles(event.dataTransfer)) return;
    event.preventDefault();
    dragDepth += 1;
    updateDropOverlay();
  }

  function onRootDragOver(event) {
    if (!view.open || !hasDraggedFiles(event.dataTransfer)) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
  }

  function onRootDragLeave(event) {
    if (!view.open || dragDepth <= 0) return;
    event.preventDefault?.();
    dragDepth = Math.max(0, dragDepth - 1);
    updateDropOverlay();
  }

  function onRootDrop(event) {
    if (!view.open || !hasDraggedFiles(event.dataTransfer)) return;
    event.preventDefault();
    dragDepth = 0;
    updateDropOverlay();
    const captured = captureDroppedItems(event.dataTransfer);
    void processDroppedItems(captured);
  }

  toggleButton?.addEventListener("click", () => {
    toggle();
  });
  elements.close?.addEventListener("click", () => close());
  elements.addFolder?.addEventListener("click", () => void chooseFolder());
  elements.addFiles?.addEventListener("click", () => elements.filesInput?.click());
  elements.refresh?.addEventListener("click", () => void refresh({ manual: true }));
  elements.sourcesBtn?.addEventListener("click", () => toggleSourcesPanel());
  elements.searchInput?.addEventListener("input", (event) => {
    setSearch(event.target.value);
  });
  elements.sortSelect?.addEventListener("change", (event) => {
    setSort(event.target.value);
  });
  elements.bannerDismiss?.addEventListener("click", () => dismissBanner());
  elements.bannerAction?.addEventListener("click", () => {
    const handler = bannerActionHandler;
    dismissBanner();
    handler?.();
  });
  elements.collectionForm?.addEventListener("submit", (event) => {
    void handleCollectionFormSubmit(event);
  });
  elements.folderInput?.addEventListener("change", (event) => {
    void handleFolderInput(event);
  });
  elements.filesInput?.addEventListener("change", (event) => {
    void handleFilesInput(event);
  });
  elements.menu?.addEventListener("click", (event) => event.stopPropagation());
  elements.menu?.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.stopPropagation();
      closeMenu();
    }
  });
  root.addEventListener("dragenter", onRootDragEnter);
  root.addEventListener("dragover", onRootDragOver);
  root.addEventListener("dragleave", onRootDragLeave);
  root.addEventListener("drop", onRootDrop);

  for (const button of elements.filters) {
    button.addEventListener("click", () => setFilter(button.dataset.filter));
  }
  for (const button of elements.emptyActions) {
    const kind = button.dataset.emptyAction;
    if (kind === "add-folder") button.addEventListener("click", () => void chooseFolder());
    else if (kind === "add-files")
      button.addEventListener("click", () => elements.filesInput?.click());
    else if (kind === "clear-filters") button.addEventListener("click", () => clearFilters());
  }
  document.addEventListener("keydown", onDocumentKeyDown);
  document.addEventListener("click", onDocumentClick);

  const unsubscribeLocale = onLocaleChanged(() => {
    renderAll();
  });

  renderAll();

  return {
    open,
    close,
    toggle,
    refresh,
    reloadState,
    addDirectoryHandle,
    importFileList,
    openBook,
    openSourcesPanel,
    toggleSourcesPanel,
    setFilter,
    selectCollection,
    setSearch,
    setSort,
    clearFilters,
    toggleFavorite,
    toggleBookCollection,
    createCollectionForBook,
    deleteCollection,
    removeBook,
    removeSource,
    notifyDocumentOpened,
    getState: () => state,
    getView: () => ({ ...view, menuBookId }),
    refreshIcons,
    destroy() {
      unsubscribeLocale?.();
      document.removeEventListener("keydown", onDocumentKeyDown);
      document.removeEventListener("click", onDocumentClick);
      for (const entry of coverCache.values()) {
        if (entry.url && typeof URL.revokeObjectURL === "function") {
          URL.revokeObjectURL(entry.url);
        }
      }
      coverCache.clear();
    },
  };
}
