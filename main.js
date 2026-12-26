import { createDomMap } from "./shared/dom/domMap.js";
import { createPdfRenderer } from "./features/pdf/pdfRenderer.js";
import { createEpubRenderer } from "./features/epub/epubRenderer.js";
import { renderAnnotations } from "./features/annotations/index.js";
import { replacePdfAnnotations } from "./features/annotations/pdfAnnotationActions.js";
import { renderSearchAnnotations } from "./features/search/engine.js";
import { initApp } from "./app.js";
import { loadIcons } from "./shared/dom/iconLoader.js";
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
import { createRendererProxy } from "./features/viewer/rendererProxy.js";
import { createLatestRequestController } from "./shared/async/latestRequest.js";
import {
  cleanupScrollMode,
  clampPage,
  isEpubFile,
  resetViewerDom,
  showEpubMode,
  showPdfMode,
  syncPerDocUi,
  updatePageUI,
} from "./features/viewer/documentViewUi.js";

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
  const documentLoads = createLatestRequestController();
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

  const rendererProxy = createRendererProxy({
    persistZoomPreference,
    getPdfScale: getPdfPageScale,
  });

  async function loadDocument(file, { silent = false, persist = true } = {}) {
    if (!file) return false;
    const request = documentLoads.begin();
    const isCurrentRequest = request.isCurrent;
    const docType = isEpubFile(file) ? "epub" : "pdf";
    const savedProgress = loadReadingProgress(file, docType);
    let lastLibraryTotal = null;
    function syncLibraryPages(total) {
      if (!isCurrentRequest()) return;
      const rounded = Math.round(Number(total));
      if (!Number.isFinite(rounded) || rounded <= 0 || rounded === lastLibraryTotal) return;
      lastLibraryTotal = rounded;
      void libraryController?.syncDocumentTotalPages?.(file, rounded).catch(() => {});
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
          signal: request.signal,
          initialLocation: savedProgress.cfi
            ? { cfi: savedProgress.cfi }
            : savedProgress.page > 1
              ? savedProgress.page
              : null,
          initialAnnotations: storedAnnotations,
          initialFontSize: appSettings.epubFontSize,
          onFontSizeChange: (size) => {
            if (!isCurrentRequest()) return;
            updateAppSettings({ epubFontSize: size }, { source: "local" });
          },
          onDictionaryLookup: lookupDictionaryFromSelection,
          onSpeakSelection: speakSelection,
          onAnnotationsChange: (list) => {
            if (!isCurrentRequest()) return;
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
            if (!isCurrentRequest()) return;
            saveReadingProgress(file, "epub", { page, cfi, fraction });
            syncLibraryPages(total);
            updatePageUI(page, total);
            document.dispatchEvent(
              new CustomEvent("kreader:page-sync", { detail: { page, total } }),
            );
          },
        });

        if (!isCurrentRequest()) {
          epub.destroy?.();
          URL.revokeObjectURL(url);
          return false;
        }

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
        if (!isCurrentRequest()) {
          epub.destroy?.();
          if (currentDoc?.api === epub) {
            currentDoc = null;
            rendererProxy._impl = null;
            clearActiveDocument();
          }
          URL.revokeObjectURL(url);
          return false;
        }
      } else {
        showPdfMode(dom);

        const pdf = await createPdfRenderer({
          canvas: dom.canvas,
          textLayer: dom.textLayer,
          viewer: dom.viewer,
          url,
          signal: request.signal,
          onPageRendered: (page) => {
            if (!isCurrentRequest()) return;
            renderAnnotations(dom.viewer, page);
            renderSearchAnnotations(page);
          },
        });
        if (!isCurrentRequest()) {
          pdf.destroy?.();
          URL.revokeObjectURL(url);
          return false;
        }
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
        if (!isCurrentRequest()) {
          pdf.destroy?.();
          if (currentDoc?.api === pdf) {
            currentDoc = null;
            rendererProxy._impl = null;
            clearActiveDocument();
          }
          URL.revokeObjectURL(url);
          return false;
        }
      }

      if (!isCurrentRequest()) return false;
      if (persist) await saveLastDocument({ file, docType });
      if (!isCurrentRequest()) return false;
      await saveLastView("document");
      if (!isCurrentRequest()) return false;
      const totalPagesForLibrary = currentDoc?.api?.totalPages;
      void libraryController
        ?.notifyDocumentOpened?.(file)
        .then(() => {
          if (!isCurrentRequest()) return null;
          const total = Math.round(Number(totalPagesForLibrary));
          if (!Number.isFinite(total) || total <= 0) return null;
          lastLibraryTotal = null;
          return libraryController?.syncDocumentTotalPages?.(file, total);
        })
        .catch(() => {});
      return true;
    } catch (err) {
      if (!isCurrentRequest()) {
        if (currentDoc?.url === url) {
          currentDoc.api?.destroy?.();
          currentDoc = null;
          rendererProxy._impl = null;
          clearActiveDocument();
        }
        URL.revokeObjectURL(url);
        return false;
      }
      console.error("Failed to load document:", err);
      if (silent) await clearLastDocument();
      else alert(t("main.loadError", { detail: err.message }));

      // Una nueva apertura puede empezar mientras se limpia la última sesión.
      // Nunca permitimos que el catch de una solicitud antigua borre la nueva.
      if (!isCurrentRequest()) {
        if (currentDoc?.url === url) {
          currentDoc.api?.destroy?.();
          currentDoc = null;
          rendererProxy._impl = null;
          clearActiveDocument();
        }
        URL.revokeObjectURL(url);
        return false;
      }

      if (currentDoc?.url === url) {
        currentDoc.api?.destroy?.();
        currentDoc = null;
        rendererProxy._impl = null;
      }
      clearActiveDocument();
      URL.revokeObjectURL(url);
      return false;
    } finally {
      // Allow re-opening the same file.
      if (isCurrentRequest()) fileInput.value = "";
      request.finish();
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
