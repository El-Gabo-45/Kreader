import { createDomMap } from "./shared/dom/domMap.js";
import { createPdfRenderer } from "./features/pdf/pdfRenderer.js";
import { createEpubRenderer } from "./features/epub/epubRenderer.js";
import { renderAnnotations } from "./features/annotations/index.js";
import { replacePdfAnnotations } from "./features/annotations/pdfAnnotationActions.js";
import { renderSearchAnnotations } from "./features/search/engine.js";
import { initApp } from "./app.js";
import { loadIcons } from "./shared/dom/iconLoader.js";
import { setScrollMode } from "./shared/state/scrollModeState.js";
import {
  clearLastDocument,
  loadLastDocument,
  loadLastView,
  saveLastDocument,
  saveLastView,
} from "./shared/storage/documentStore.js";
import {
  clearActiveDocument,
  loadReadingProgress,
  saveReadingProgress,
  setActiveDocument,
} from "./shared/storage/readingProgress.js";
import { loadAnnotations, saveAnnotations } from "./shared/storage/annotationStore.js";
import { initLibrary } from "./features/library/index.js";
import { initDictionary } from "./features/dictionary/index.js";
import { initTts } from "./features/tts/index.js";
import { initSettings } from "./features/settings/index.js";
import { createOpdsService } from "./features/opds/opdsService.js";
import { createOpdsController } from "./features/opds/opdsController.js";
import { applyThemePreference, initTheme } from "./features/viewer/themeController.js";
import {
  applyAccentColor,
  loadAppSettings,
  updateAppSettings,
} from "./shared/storage/appSettings.js";
import {
  getScale as getPdfPageScale,
  setScale as setPdfPageScale,
} from "./features/pdf/pageRenderer.js";
import { initI18n, t } from "./shared/i18n/index.js";
import { resolveInitialView } from "./shared/startup/initialViewController.js";

initI18n();

function registerOcrAssetCache() {
  if (!("serviceWorker" in navigator)) return;
  navigator.serviceWorker
    .register(new URL("./ocr-sw.js", document.baseURI).href, {
      scope: new URL("./", document.baseURI).href,
    })
    .catch((error) => {
      console.warn(t("main.ocrCacheFailed"), error);
    });
}

registerOcrAssetCache();

document.addEventListener("DOMContentLoaded", async () => {
  await loadIcons();

  const dom = createDomMap();

  const fileInput = document.getElementById("pdf-file-input");
  const openBtn = document.getElementById("pdf-open-btn");

  if (!fileInput || !openBtn) return;

  let currentDoc = null; // { type: 'pdf'|'epub', api, url }
  let appInitialized = false;
  let manualOpenRequested = false;
  let libraryController = null;
  let dictionaryController = null;
  let ttsController = null;

  function persistZoomPreference() {
    if (!currentDoc) return;
    if (currentDoc.type === "epub") {
      const size = currentDoc.api?.getFontSize?.();
      if (Number.isFinite(size)) {
        updateAppSettings({ epubFontSize: size }, { source: "local" });
      }
      return;
    }
    updateAppSettings({ pdfScale: getPdfPageScale() }, { source: "local" });
  }

  function lookupDictionaryFromSelection(text, anchorRect) {
    if (!dictionaryController) return;
    if (typeof dictionaryController.lookupPopup === "function") {
      void dictionaryController.lookupPopup(text, { anchorRect });
      return;
    }
    void dictionaryController.lookup(text, { open: true });
  }

  function speakSelection(text) {
    if (!ttsController) return;
    void ttsController.speakSelection?.(text);
  }

  function speakDictionaryTerm(text) {
    if (!ttsController) return;
    void ttsController.speakTerm?.(text);
  }

  // Stable proxy so controllers bound once keep working after doc switches.
  const rendererProxy = {
    type: "pdf",
    _impl: null,
    renderPage: (...args) => rendererProxy._impl?.renderPage?.(...args),
    zoomIn: (...args) => {
      const result = rendererProxy._impl?.zoomIn?.(...args);
      persistZoomPreference();
      return result;
    },
    zoomOut: (...args) => {
      const result = rendererProxy._impl?.zoomOut?.(...args);
      persistZoomPreference();
      return result;
    },
    getScale: () =>
      rendererProxy.type === "epub"
        ? (rendererProxy._impl?.getFontSize?.() ?? 100)
        : getPdfPageScale(),
    getFontSize: () => rendererProxy._impl?.getFontSize?.() ?? null,
    rotateLeft: (...args) => rendererProxy._impl?.rotateLeft?.(...args),
    rotateRight: (...args) => rendererProxy._impl?.rotateRight?.(...args),
    flip: (...args) => rendererProxy._impl?.flip?.(...args),
    get totalPages() {
      return rendererProxy._impl?.totalPages ?? 0;
    },
    getCurrentPage: () => rendererProxy._impl?.getCurrentPage?.() ?? 1,
    setCurrentPage: (...args) => rendererProxy._impl?.setCurrentPage?.(...args),
    getVisibleRange: () => rendererProxy._impl?.getVisibleRange?.() ?? null,
    getCurrentRotation: () => rendererProxy._impl?.getCurrentRotation?.() ?? 0,
    getPdfDoc: () => rendererProxy._impl?.getPdfDoc?.() ?? null,
    getPdfUrl: () => rendererProxy._impl?.getPdfUrl?.() ?? null,
    isLoaded: () => rendererProxy._impl?.isLoaded?.() ?? false,
    getAnnotations: () => rendererProxy._impl?.getAnnotations?.() ?? [],
    deleteAnnotation: (...args) => rendererProxy._impl?.deleteAnnotation?.(...args),
    goToAnnotation: (...args) => rendererProxy._impl?.goToAnnotation?.(...args),
    runOCR: (...args) => rendererProxy._impl?.runOCR?.(...args),
    next: (...args) => rendererProxy._impl?.next?.(...args),
    prev: (...args) => rendererProxy._impl?.prev?.(...args),
    goToNextSection: (...args) => rendererProxy._impl?.goToNextSection?.(...args),
    getCurrentSection: () => rendererProxy._impl?.getCurrentSection?.() ?? 0,
    getTotalSections: () => rendererProxy._impl?.getTotalSections?.() ?? 0,
    getSectionPageCount: (...args) => rendererProxy._impl?.getSectionPageCount?.(...args) ?? 1,
    getSectionStartPage: (...args) => rendererProxy._impl?.getSectionStartPage?.(...args) ?? 1,
    getPageLocation: (...args) => rendererProxy._impl?.getPageLocation?.(...args) ?? null,
    getNarrationLabel: () => rendererProxy._impl?.getNarrationLabel?.() ?? "",
    getBook: () => rendererProxy._impl?.getBook?.() ?? null,
    getView: () => rendererProxy._impl?.getView?.() ?? null,
    goTo: (...args) => rendererProxy._impl?.goTo?.(...args),
    getCfi: () => rendererProxy._impl?.getCfi?.() ?? null,
    getReadingDirection: () => rendererProxy._impl?.getReadingDirection?.() ?? "ltr",
    isRtl: () => rendererProxy._impl?.isRtl?.() ?? false,
    search: (...args) => rendererProxy._impl?.search?.(...args),
    clearSearch: (...args) => rendererProxy._impl?.clearSearch?.(...args),
    searchNext: (...args) => rendererProxy._impl?.searchNext?.(...args),
    searchPrev: (...args) => rendererProxy._impl?.searchPrev?.(...args),
    getSearchState: () => rendererProxy._impl?.getSearchState?.() ?? null,
    getSearchMatches: () => rendererProxy._impl?.getSearchMatches?.() ?? [],
    highlightSearchMatches: (...args) => rendererProxy._impl?.highlightSearchMatches?.(...args),
    underlineSearchMatches: (...args) => rendererProxy._impl?.underlineSearchMatches?.(...args),
  };

  async function loadDocument(file, { silent = false, persist = true } = {}) {
    if (!file) return false;
    const docType = isEpubFile(file) ? "epub" : "pdf";
    const savedProgress = loadReadingProgress(file, docType);
    let lastLibraryTotal = null;
    function syncLibraryPages(total) {
      const rounded = Math.round(Number(total));
      if (!Number.isFinite(rounded) || rounded <= 0 || rounded === lastLibraryTotal) return;
      lastLibraryTotal = rounded;
      void libraryController
        ?.syncDocumentTotalPages?.(file, rounded)
        .catch(() => {});
    }

    // Tear down previous document.
    ttsController?.stop?.({ silent: true });
    cleanupScrollMode();
    if (currentDoc?.api?.destroy) {
      try {
        currentDoc.api.destroy();
      } catch {
        // ignore
      }
    }
    if (currentDoc?.url) {
      try {
        URL.revokeObjectURL(currentDoc.url);
      } catch {
        // ignore
      }
    }
    currentDoc = null;
    rendererProxy._impl = null;
    clearActiveDocument();
    ttsController?.resetDocument?.();
    resetViewerDom(dom);

    const url = URL.createObjectURL(file);
    setActiveDocument(file, docType);
    const appSettings = loadAppSettings();
    const storedAnnotations = loadAnnotations(file, docType);
    if (docType === "epub") {
      // Las anotaciones de libros las gestiona su propio renderer.
      replacePdfAnnotations([]);
    } else {
      replacePdfAnnotations(storedAnnotations);
    }

    try {
      if (docType === "epub") {
        showEpubMode(dom);

        const epub = await createEpubRenderer({
          container: document.getElementById("epub-viewer"),
          file,
          initialLocation: savedProgress.cfi
            ? { cfi: savedProgress.cfi }
            : savedProgress.page > 1
              ? savedProgress.page
              : null,
          initialAnnotations: storedAnnotations,
          initialFontSize: appSettings.epubFontSize,
          onFontSizeChange: (size) => {
            updateAppSettings({ epubFontSize: size }, { source: "local" });
          },
          onDictionaryLookup: lookupDictionaryFromSelection,
          onSpeakSelection: speakSelection,
          onAnnotationsChange: (list) => {
            saveAnnotations(
              file,
              "epub",
              Array.isArray(list)
                ? list.filter((annotation) => annotation?.source !== "search")
                : list,
            );
            document.dispatchEvent(new CustomEvent("kreader:annotations-changed"));
          },
          onRelocate: ({ page, total, cfi, fraction }) => {
            saveReadingProgress(file, "epub", { page, cfi, fraction });
            syncLibraryPages(total);
            updatePageUI(page, total);
            document.dispatchEvent(
              new CustomEvent("kreader:page-sync", { detail: { page, total } }),
            );
          },
        });

        currentDoc = { type: "epub", api: epub, url };
        rendererProxy._impl = epub;
        rendererProxy.type = "epub";
        syncLibraryPages(epub.totalPages);
        ttsController?.resetDocument?.();

        if (!appInitialized) {
          await initApp({
            dom,
            pdf: rendererProxy,
            url,
            fileName: file.name,
            docType: "epub",
            onDictionaryLookup: lookupDictionaryFromSelection,
            onSpeakSelection: speakSelection,
          });
          appInitialized = true;
        } else {
          syncPerDocUi({
            fileName: file.name,
            totalPages: epub.totalPages,
            page: epub.getCurrentPage?.() ?? savedProgress.page,
          });
        }
      } else {
        showPdfMode(dom);

        const pdf = await createPdfRenderer({
          canvas: dom.canvas,
          textLayer: dom.textLayer,
          viewer: dom.viewer,
          url,
          onPageRendered: (page) => {
            renderAnnotations(dom.viewer, page);
            renderSearchAnnotations(page);
          },
        });
        // createPdfRenderer inicializa la escala en 1.5; restauramos la
        // preferencia guardada antes de renderizar la primera página.
        setPdfPageScale(appSettings.pdfScale);

        currentDoc = { type: "pdf", api: pdf, url };
        rendererProxy._impl = pdf;
        rendererProxy.type = "pdf";
        ttsController?.resetDocument?.();

        if (!appInitialized) {
          await initApp({
            dom,
            pdf: rendererProxy,
            url,
            fileName: file.name,
            docType: "pdf",
            onDictionaryLookup: lookupDictionaryFromSelection,
            onSpeakSelection: speakSelection,
          });
          appInitialized = true;
        } else {
          const page = clampPage(savedProgress.page, pdf.totalPages);
          syncPerDocUi({
            fileName: file.name,
            totalPages: pdf.totalPages,
            page,
          });
          // Render restored page for the newly loaded PDF.
          await pdf.renderPage(page);
        }
      }

      if (persist) await saveLastDocument({ file, docType });
      await saveLastView("document");
      void libraryController?.notifyDocumentOpened?.(file).catch(() => {});
      return true;
    } catch (err) {
      console.error("Failed to load document:", err);
      if (silent) await clearLastDocument();
      else alert(t("main.loadError", { detail: err.message }));
      clearActiveDocument();
      URL.revokeObjectURL(url);
      return false;
    } finally {
      // Allow re-opening the same file.
      fileInput.value = "";
    }
  }

  function resolveToolbarHeightPx() {
    const rootStyle = globalThis.getComputedStyle?.(document.documentElement);
    const raw = (rootStyle?.getPropertyValue("--toolbar-height") || "").trim();
    const numeric = parseFloat(raw);
    if (!Number.isFinite(numeric) || numeric <= 0) return 56;
    if (raw.endsWith("rem")) {
      const fontSize = parseFloat(rootStyle?.fontSize || "") || 16;
      return numeric * fontSize;
    }
    if (raw.endsWith("em")) {
      const fontSize = parseFloat(rootStyle?.fontSize || "") || 16;
      return numeric * fontSize;
    }
    return numeric;
  }

  const library = initLibrary({
    getInspectOptions: () => {
      const settings = loadAppSettings();
      const toolbarHeight = resolveToolbarHeightPx();
      const viewportWidth = Number(globalThis.innerWidth) || 1024;
      const viewportHeight = Number(globalThis.innerHeight) || 768;
      return {
        fontSize: settings.epubFontSize,
        measureLayout: {
          width: Math.max(320, Math.min(viewportWidth, 1600)),
          height: Math.max(320, Math.min(viewportHeight - toolbarHeight, 1600)),
        },
      };
    },
    onOpenBook: async (file) => {
      manualOpenRequested = true;
      return loadDocument(file);
    },
    onOpen: () => {
      void saveLastView("library");
    },
    onClose: () => {
      void saveLastView(currentDoc ? "document" : "library");
    },
  });
  libraryController = library.controller;

  const dictionary = initDictionary({ onSpeak: speakDictionaryTerm });
  dictionaryController = dictionary.controller;

  const tts = initTts({ getRenderer: () => rendererProxy });
  ttsController = tts.controller;

  initTheme();
  initSettings({
    root: document.getElementById("settings-panel"),
    toggleButton: document.querySelector(".toolbar__button--settings"),
    adapter: {
      applyAccent: (color) => applyAccentColor(color),
      applyTheme: (theme) => applyThemePreference(theme),
      getPdfScale: () => getPdfPageScale(),
      applyPdfScale: (scale) => {
        setPdfPageScale(scale);
        if (currentDoc?.type === "pdf") {
          const page = currentDoc.api?.getCurrentPage?.() ?? 1;
          void currentDoc.api?.renderPage?.(page);
        }
      },
      getEpubFontSize: () =>
        currentDoc?.type === "epub" ? (currentDoc.api?.getFontSize?.() ?? null) : null,
      applyEpubFontSize: (size) => {
        if (currentDoc?.type === "epub") {
          currentDoc.api?.setFontSize?.(size);
        }
      },
    },
  });

  if (document.getElementById("library-opds-panel")) {
    createOpdsController({
      root: document.getElementById("library-opds-panel"),
      toggleButton: document.getElementById("library-opds-btn"),
      service: createOpdsService({
        importFiles: (files, options) => library.service.importFiles(files, options),
      }),
      onImported: async () => {
        await libraryController?.reloadState?.();
      },
    });
  }

  openBtn.addEventListener("click", () => fileInput.click());

  fileInput.addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    manualOpenRequested = true;
    await loadDocument(file);
  });

  // Si hay un documento previo, se retoma directamente por donde se dejó.
  // La biblioteca solo es la pantalla inicial cuando todavía no hay lectura.
  await resolveInitialView({
    loadLastDocument,
    loadLastView,
    loadDocument: (file) => loadDocument(file, { silent: true, persist: false }),
    openLibrary: () => libraryController.open(),
    isManualOpen: () => manualOpenRequested,
  });
});

function isEpubFile(file) {
  const name = (file.name || "").toLowerCase();
  if (file.type === "application/epub+zip") return true;
  return [".epub", ".mobi", ".azw", ".azw3", ".fb2", ".fbz", ".cbz"].some((ext) =>
    name.endsWith(ext),
  );
}

function clampPage(page, totalPages) {
  const total = Number.isFinite(totalPages) && totalPages > 0 ? totalPages : 1;
  const value = Number.isFinite(page) && page > 0 ? Math.round(page) : 1;
  return Math.min(Math.max(value, 1), total);
}

function showEpubMode(dom) {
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

function showPdfMode(dom) {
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

function resetViewerDom(dom) {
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

function cleanupScrollMode() {
  const container = document.getElementById("scroll-container");
  if (container) container.remove();
  const viewerEl = document.getElementById("viewer");
  if (viewerEl) viewerEl.style.display = "";
  const scrollBtn = document.querySelector(".toolbar__button--scroll-mode");
  if (scrollBtn) scrollBtn.classList.remove("toolbar__button--active");
  setScrollMode(null);
}

function updatePageUI(page, total) {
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

function syncPerDocUi({ fileName, totalPages, page = 1 }) {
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
