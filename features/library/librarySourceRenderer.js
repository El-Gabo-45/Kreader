/**
 * Renderizado de los paneles de fuentes y colecciones de la biblioteca.
 */

import { t } from "../../shared/i18n/index.js";
import { el, formatScanDate, plural } from "./libraryUiHelpers.js";

export function createLibrarySourceRenderer({
  getState,
  view,
  elements,
  reconnectSource,
  scanSingleSource,
  removeSource,
  selectCollection,
  deleteCollection,
}) {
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

  return {
    renderSources,
    renderCollections,
    renderPanels,
    getSourceBookCount,
    sourceNeedsPermission,
  };
}
