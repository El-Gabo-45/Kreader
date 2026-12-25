/**
 * Acciones sobre libros y colecciones de la biblioteca: apertura, favoritos,
 * pertenencia a colecciones y altas/bajas con confirmación.
 */

import { t, tCount } from "../../shared/i18n/index.js";

export function createLibraryBookActions({
  service,
  view,
  elements,
  getState,
  root,
  ui,
  confirmAction,
  onOpenBook,
  setStatus,
  setBanner,
  handleError,
  reloadState,
  close,
  refresh,
  openSourcesPanel,
}) {
  async function openBook(bookId) {
    if (view.openingBookId) return false;
    const book = getState().books.find((item) => item.id === bookId);
    if (!book) {
      setBanner("error", t("library.bookNotInLibrary"));
      return false;
    }
    ui.closeMenu();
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
    const book = getState().books.find((item) => item.id === bookId);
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
      const book = getState().books.find((item) => item.id === bookId);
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
    const count = getState().books.filter((book) =>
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
    ui.closeMenu();
    try {
      await service.removeBook(bookId);
      await reloadState();
      setStatus(t("library.bookRemoved", { title }), false);
    } catch (error) {
      handleError(error, t("library.bookRemoveFailed"));
    }
  }

  async function removeSource(source) {
    const count = ui.getSourceBookCount(source.id);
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

  async function syncDocumentTotalPages(file, totalPages) {
    if (typeof service.updateBookTotalPages !== "function") return null;
    try {
      const updated = await service.updateBookTotalPages(file, totalPages);
      if (updated && view.open) await reloadState();
      return updated;
    } catch (error) {
      console.warn(t("library.pageCountUpdateFailed"), error);
      return null;
    }
  }

  return {
    openBook,
    toggleFavorite,
    toggleBookCollection,
    createCollectionForBook,
    handleCollectionFormSubmit,
    deleteCollection,
    removeBook,
    removeSource,
    notifyDocumentOpened,
    syncDocumentTotalPages,
  };
}
