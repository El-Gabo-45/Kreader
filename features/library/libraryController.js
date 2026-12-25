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
import { createLibraryBookActions } from "./libraryBookActions.js";
import { createLibraryFeedback } from "./libraryFeedback.js";
import { createLibraryFeedbackMessages } from "./libraryFeedbackMessages.js";
import { createLibraryNavigation } from "./libraryNavigation.js";
import { createLibraryCoverManager } from "./libraryCoverManager.js";
import { createLibraryDragDrop } from "./libraryDragDrop.js";
import { createLibraryOperations } from "./libraryOperations.js";
import { createLibraryRenderer } from "./libraryRenderer.js";
import { el, formatScanDate, isAbortError, plural } from "./libraryUiHelpers.js";
import { getLocale, onLocaleChanged, t, tCount } from "../../shared/i18n/index.js";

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

  const feedbackMessages = createLibraryFeedbackMessages({
    setStatus,
    setBanner,
    openSourcesPanel: (...args) => navigation.openSourcesPanel(...args),
  });
  const { handleError, summarizeChanges, handleProgress, showScanSummary } = feedbackMessages;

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

  const dragDrop = createLibraryDragDrop({
    view,
    elements,
    processDroppedItems,
  });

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

  const navigation = createLibraryNavigation({
    view,
    elements,
    ui,
    renderAll,
    refreshIcons,
  });
  const {
    openSourcesPanel,
    toggleSourcesPanel,
    setFilter,
    selectCollection,
    setSearch,
    setSort,
    clearFilters,
  } = navigation;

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

  // --- Paneles, filtros y navegación -------------------------------------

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
    dragDrop.reset();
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
  dragDrop.attach(root);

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
