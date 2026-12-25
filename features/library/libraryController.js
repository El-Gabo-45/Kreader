/**
 * Controlador de la interfaz de la biblioteca (vista tipo Kindle).
 * Se comunica con el servicio y con la app principal mediante callbacks.
 */

import { applyIcons } from "../../shared/dom/iconLoader.js";
import { loadReadingProgress } from "../../shared/storage/readingProgress.js";
import { loadAppSettings, SETTINGS_CHANGED_EVENT } from "../../shared/storage/appSettings.js";
import {
  countLibraryFilters,
  getBookProgressInfo,
  getContinueReadingBook,
  getCoverPalette,
  getFormatLabel,
  getLibraryDisplayName,
  getStatusLabel,
  getVisibleBooks,
  progressFileFromBook,
} from "./libraryModel.js";
import { captureDroppedItems, getFileListRootName, hasDraggedFiles } from "./librarySources.js";
import { createLibraryBookActions } from "./libraryBookActions.js";
import { createLibraryFeedback } from "./libraryFeedback.js";
import { createLibraryCoverManager } from "./libraryCoverManager.js";
import { createLibraryOperations } from "./libraryOperations.js";
import { createLibraryRenderer } from "./libraryRenderer.js";
import { el, formatScanDate, isAbortError, plural } from "./libraryUiHelpers.js";
import { getLocale, onLocaleChanged, t, tCount } from "../../shared/i18n/index.js";

const FILTERS = ["all", "reading", "favorites", "collections"];
const SORT_OPTIONS = ["recent", "title", "author", "progress", "added"];

export function createLibraryController({
  service,
  root,
  toggleButton = document.querySelector(".toolbar__button--library"),
  onOpenBook = null,
  onOpen = null,
  onClose = null,
  onOpenSettings = null,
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
    settingsBtn: byId("library-settings-btn"),
    title: byId("library-title"),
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
  const covers = createLibraryCoverManager({
    root,
    service,
    getState: () => state,
  });

  const feedback = createLibraryFeedback({ root, elements, view });
  const {
    setStatus,
    setBanner,
    dismissBanner,
    updateBusy,
    getBannerState,
    getBannerActionHandler,
  } = feedback;

  const operations = createLibraryOperations({
    service,
    view,
    elements,
    getState: () => state,
    updateBusy,
    setStatus,
    setBanner,
    dismissBanner,
    getBannerState,
    handleProgress,
    handleError,
    showScanSummary,
    summarizeChanges,
    reloadState,
  });
  const {
    importFileList,
    addDirectoryHandle,
    chooseFolder,
    handleFolderInput,
    handleFilesInput,
    processDroppedItems,
    scanSingleSource,
    reconnectSource,
    refresh,
  } = operations;

  const ui = createLibraryRenderer({
    root,
    elements,
    getState: () => state,
    view,
    covers,
    refreshIcons,
    actions: {
      openBook: (...args) => openBook(...args),
      toggleFavorite: (...args) => toggleFavorite(...args),
      toggleBookCollection: (...args) => toggleBookCollection(...args),
      createCollectionForBook: (...args) => createCollectionForBook(...args),
      removeBook: (...args) => removeBook(...args),
      reconnectSource: (...args) => reconnectSource(...args),
      scanSingleSource: (...args) => scanSingleSource(...args),
      removeSource: (...args) => removeSource(...args),
      selectCollection: (...args) => selectCollection(...args),
      deleteCollection: (...args) => deleteCollection(...args),
    },
  });

  const bookActions = createLibraryBookActions({
    service,
    view,
    elements,
    getState: () => state,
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
  });
  const {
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
  } = bookActions;

  let dragDepth = 0;
  let lastAutoRefreshAt = 0;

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

  // --- Render ------------------------------------------------------------

  function applyLibraryTitle() {
    if (!elements.title) return;
    const title = getLibraryDisplayName(loadAppSettings().libraryName);
    elements.title.textContent = title;
    root.setAttribute("aria-label", title);
  }

  function onSettingsChanged(event) {
    const patch = event?.detail?.patch;
    if (!patch || Object.prototype.hasOwnProperty.call(patch, "libraryName")) {
      applyLibraryTitle();
    }
  }

  function renderAll() {
    applyLibraryTitle();
    ui.renderSummary();
    ui.renderFilters();
    ui.renderPanels();
    ui.renderContinue();
    ui.renderGrid();
    ui.renderMenu();
    updateBusy();
    refreshIcons();
  }

  // --- Menú contextual ----------------------------------------------------

  // --- Operaciones --------------------------------------------------------

  async function reloadState() {
    const loaded = await service.loadState();
    state = {
      books: (loaded?.books || []).map(enrichedBook),
      collections: Array.isArray(loaded?.collections) ? loaded.collections : [],
      sources: Array.isArray(loaded?.sources) ? loaded.sources : [],
    };
    covers.syncCoverCache();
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

  // --- Paneles, filtros y navegación -------------------------------------

  function openSourcesPanel() {
    view.sourcesOpen = true;
    ui.renderPanels();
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
    ui.renderPanels();
    refreshIcons();
  }

  function setFilter(filter) {
    if (!FILTERS.includes(filter)) return;
    view.filter = filter;
    if (filter !== "collections") view.collectionId = null;
    ui.closeMenu();
    renderAll();
  }

  function selectCollection(collectionId) {
    if (view.filter === "collections" && view.collectionId === collectionId) {
      view.collectionId = null;
    } else {
      view.filter = "collections";
      view.collectionId = collectionId;
    }
    ui.closeMenu();
    renderAll();
  }

  function setSearch(value) {
    view.search = String(value ?? "");
    ui.renderFilters();
    ui.renderContinue();
    ui.renderGrid();
    refreshIcons();
  }

  function setSort(sort) {
    if (SORT_OPTIONS.includes(sort)) view.sort = sort;
    if (elements.sortSelect) elements.sortSelect.value = view.sort;
    ui.renderGrid();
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
    document.body?.classList.add("library-open");
    toggleButton?.setAttribute("aria-expanded", "true");
    ui.closeMenu();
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

    const pending = state.sources.filter(ui.sourceNeedsPermission);
    if (!getBannerState() && pending.length) {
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
    document.body?.classList.remove("library-open");
    toggleButton?.setAttribute("aria-expanded", "false");
    ui.closeMenu();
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
    if (ui.getMenuBookId()) {
      ui.closeMenu();
      return;
    }
    if (view.open) close();
  }

  function onDocumentClick(event) {
    if (!ui.getMenuBookId()) return;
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
    ui.closeMenu();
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
  const onSettingsClick = () => {
    if (typeof onOpenSettings === "function") onOpenSettings();
    else document.querySelector(".toolbar__button--settings")?.click();
  };
  elements.settingsBtn?.addEventListener("click", onSettingsClick);
  elements.searchInput?.addEventListener("input", (event) => {
    setSearch(event.target.value);
  });
  elements.sortSelect?.addEventListener("change", (event) => {
    setSort(event.target.value);
  });
  elements.bannerDismiss?.addEventListener("click", () => dismissBanner());
  elements.bannerAction?.addEventListener("click", () => {
    const handler = getBannerActionHandler();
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
      ui.closeMenu();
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
  document.addEventListener(SETTINGS_CHANGED_EVENT, onSettingsChanged);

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
    syncDocumentTotalPages,
    getState: () => state,
    getView: () => ({ ...view, menuBookId: ui.getMenuBookId() }),
    refreshIcons,
    destroy() {
      unsubscribeLocale?.();
      document.body?.classList.remove("library-open");
      elements.settingsBtn?.removeEventListener("click", onSettingsClick);
      document.removeEventListener("keydown", onDocumentKeyDown);
      document.removeEventListener("click", onDocumentClick);
      document.removeEventListener(SETTINGS_CHANGED_EVENT, onSettingsChanged);
      covers.destroy();
    },
  };
}
