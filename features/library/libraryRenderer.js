/**
 * Renderizado DOM de la biblioteca: resumen, filtros, estantería, fuentes,
 * colecciones y menú contextual de cada libro.
 */

import { t, tCount } from "../../shared/i18n/index.js";
import {
  countLibraryFilters,
  getContinueReadingBook,
  getFormatLabel,
  getStatusLabel,
  getVisibleBooks,
} from "./libraryModel.js";
import { el, formatScanDate, plural } from "./libraryUiHelpers.js";

export function createLibraryRenderer({
  root,
  elements,
  getState,
  view,
  covers,
  refreshIcons,
  actions,
}) {
  const {
    openBook,
    toggleFavorite,
    toggleBookCollection,
    createCollectionForBook,
    removeBook,
    reconnectSource,
    scanSingleSource,
    removeSource,
    selectCollection,
    deleteCollection,
  } = actions;

  let menuBookId = null;
  let menuAnchor = null;
  let collectionIdCounter = 0;

  function nextCollectionId() {
    collectionIdCounter += 1;
    return `menu-col-${collectionIdCounter}`;
  }

  function renderSummary() {
    if (!elements.summary) return;
    const total = getState().books.length;
    if (!total && !getState().sources.length) {
      elements.summary.textContent = t("library.summaryEmpty");
      return;
    }
    const counts = countLibraryFilters(getState().books);
    elements.summary.textContent = [
      tCount("library.bookCount", total),
      t("library.summaryReading", { count: counts.reading }),
      tCount("library.favoriteCount", counts.favorites),
    ].join(" · ");
  }

  function renderFilters() {
    const counts = countLibraryFilters(getState().books);
    const values = {
      all: counts.all,
      reading: counts.reading,
      favorites: counts.favorites,
      collections: getState().collections.length,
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
      view.filter === "all" && !view.search.trim() ? getContinueReadingBook(getState().books) : null;
    section.hidden = !book;
    if (!book) return;

    const info = book.progressInfo;
    section.append(el("span", "library-continue__eyebrow", t("library.continueReading")));
    const body = el("div", "library-continue__body");

    const coverButton = el("button", "library-continue__cover-button");
    coverButton.type = "button";
    coverButton.setAttribute("aria-label", t("library.keepReading", { title: book.title }));
    coverButton.append(covers.createCover(book));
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
    coverButton.append(covers.createCover(book));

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

    const visible = getVisibleBooks(getState().books, {
      filter: view.filter,
      search: view.search,
      collectionId: view.collectionId,
      sort: view.sort,
    });

    const fragment = document.createDocumentFragment();
    for (const book of visible) fragment.append(createCard(book));
    grid.append(fragment);
    grid.hidden = visible.length === 0;

    const libraryEmpty = getState().books.length === 0;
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
    return getState().books.filter((book) => book.sourceId === sourceId).length;
  }

  function sourceNeedsPermission(source) {
    return source.kind === "directory" && source.permission !== "granted";
  }

  function renderSources() {
    const list = elements.sourcesList;
    if (!list) return;
    list.replaceChildren();
    if (!getState().sources.length) {
      list.append(el("p", "library-panel__empty", t("library.noSources")));
      return;
    }
    for (const source of getState().sources) {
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
    if (!getState().collections.length) {
      list.append(el("p", "library-collections-empty", t("library.collectionsEmpty")));
      return;
    }
    for (const collection of getState().collections) {
      const count = getState().books.filter((book) =>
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
    const book = getState().books.find((item) => item.id === menuBookId);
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
    if (getState().collections.length) {
      for (const collection of getState().collections) {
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

  function getMenuBookId() {
    return menuBookId;
  }

  return {
    renderSummary,
    renderFilters,
    renderContinue,
    renderGrid,
    renderSources,
    renderCollections,
    renderPanels,
    renderMenu,
    openMenu,
    closeMenu,
    getMenuBookId,
    getSourceBookCount,
    sourceNeedsPermission,
  };
}
