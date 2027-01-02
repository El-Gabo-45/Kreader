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
  loadReadingProgress,
  saveReadingProgress,
  setActiveDocument,
} from "./shared/storage/readingProgress.js";
import { loadAnnotations, saveAnnotations } from "./shared/storage/annotationStore.js";
import { initLibrary } from "./features/library/index.js";
import { initDictionary, scheduleDictionaryPrewarm } from "./features/dictionary/index.js";
import { initVocabulary, recordLookupWord } from "./features/dictionary/vocabulary.js";
import { initFlashcards } from "./features/dictionary/flashcards.js";
import {
  getSelectionSentence,
  initDictionaryShortcut,
} from "./features/dictionary/dictionaryShortcut.js";
import { initTts } from "./features/tts/index.js";
import { initSettings } from "./features/settings/index.js";
import { initUserFontSettings } from "./features/settings/userFontController.js";
import { createOpdsService } from "./features/opds/opdsService.js";
import { createOpdsController } from "./features/opds/opdsController.js";
import { applyThemePreference, initTheme } from "./features/viewer/themeController.js";
import {
  applyAccentColor,
  applyFontStyle,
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
import { initMobileToolbar } from "./features/toolbar/mobileToolbar.js";
import {
  cleanupScrollMode,
  clampPage,
  isEpubFile,
  showEpubMode,
  showPdfMode,
  syncPerDocUi,
  updatePageUI,
} from "./features/viewer/documentViewUi.js";

initI18n();
applyFontStyle(loadAppSettings().fontStyle);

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
  initMobileToolbar();
  await initUserFontSettings();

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
      const usage = getSelectionSentence(text.trim());
      const book = document.querySelector(".toolbar__input--filename")?.value || "";
      void dictionaryController
        .lookupPopup(text, { anchorRect })
        .then((result) => {
          recordLookupWord(result, { fallbackText: text, usage, book });
        })
        .catch(() => {});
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

  function destroyRendererSafely(renderer) {
    try {
      renderer?.destroy?.();
    } catch (error) {
      console.warn("No se pudo liberar por completo el renderer anterior:", error);
    }
  }

  function retireDocument(previous, replacementApi) {
    if (!previous || previous.api === replacementApi) return;
    destroyRendererSafely(previous.api);
    if (previous.url) {
      try {
        URL.revokeObjectURL(previous.url);
      } catch {
        // La URL ya pudo haberse revocado durante una limpieza anterior.
      }
    }
  }

  async function loadDocument(file, { silent = false, persist = true } = {}) {
    if (!file) return false;

    const request = documentLoads.begin();
    const isCurrentRequest = request.isCurrent;
    const docType = isEpubFile(file) ? "epub" : "pdf";
    const savedProgress = loadReadingProgress(file, docType);
    const appSettings = loadAppSettings();
    const storedAnnotations = loadAnnotations(file, docType);
    const url = URL.createObjectURL(file);

    let stagedApi = null;
    let committed = false;
    let lastLibraryTotal = null;

    const isCommittedRenderer = () => committed && currentDoc?.api === stagedApi;

    function syncLibraryPages(total) {
      if (!isCommittedRenderer()) return;
      const rounded = Math.round(Number(total));
      if (!Number.isFinite(rounded) || rounded <= 0 || rounded === lastLibraryTotal) return;
      lastLibraryTotal = rounded;
      void libraryController?.syncDocumentTotalPages?.(file, rounded).catch(() => {});
    }

    function commitDocument(api) {
      const previous = currentDoc;

      ttsController?.stop?.({ silent: true });
      cleanupScrollMode();
      api?.detachAbortSignal?.();

      currentDoc = { type: docType, api, url };
      rendererProxy._impl = api;
      rendererProxy.type = docType;
      setActiveDocument(file, docType);
      ttsController?.resetDocument?.();

      retireDocument(previous, api);
      committed = true;
    }

    function releaseStagedDocument() {
      if (committed) return;
      destroyRendererSafely(stagedApi);
      stagedApi = null;
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore duplicate revocation.
      }
    }

    try {
      if (docType === "epub") {
        // El EPUB debe inicializarse dentro de su contenedor visible: mover un
        // <foliate-view> con su iframe ya cargado deja el paginador con ancho 0
        // y la pantalla en negro hasta cambiar de página.
        const epubContainer = document.getElementById("epub-viewer");
        if (!epubContainer) throw new Error("No se encontró el contenedor del lector EPUB.");
        showEpubMode(dom);

        const epub = await createEpubRenderer({
          container: epubContainer,
          file,
          signal: request.signal,
          initialLocation: savedProgress.cfi
            ? { cfi: savedProgress.cfi }
            : savedProgress.page > 1
              ? savedProgress.page
              : null,
          initialAnnotations: storedAnnotations,
          initialFontSize: appSettings.epubFontSize,
          initialFontStyle: appSettings.fontStyle,
          onFontSizeChange: (size) => {
            if (!isCommittedRenderer()) return;
            updateAppSettings({ epubFontSize: size }, { source: "local" });
          },
          onDictionaryLookup: (text, anchorRect) => {
            if (isCommittedRenderer()) lookupDictionaryFromSelection(text, anchorRect);
          },
          onSpeakSelection: (text) => {
            if (isCommittedRenderer()) speakSelection(text);
          },
          onAnnotationsChange: (list) => {
            if (!isCommittedRenderer()) return;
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
            if (!isCommittedRenderer()) return;
            saveReadingProgress(file, "epub", { page, cfi, fraction });
            syncLibraryPages(total);
            updatePageUI(page, total);
            document.dispatchEvent(
              new CustomEvent("kreader:page-sync", { detail: { page, total } }),
            );
          },
        });
        stagedApi = epub;

        if (!isCurrentRequest()) {
          releaseStagedDocument();
          return false;
        }

        commitDocument(epub);
        replacePdfAnnotations([]);

        const page = epub.getCurrentPage?.() ?? savedProgress.page;
        saveReadingProgress(file, "epub", {
          page,
          cfi: epub.getCfi?.() ?? null,
        });
        syncLibraryPages(epub.totalPages);
        updatePageUI(page, epub.totalPages);
        document.dispatchEvent(
          new CustomEvent("kreader:page-sync", { detail: { page, total: epub.totalPages } }),
        );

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
          syncPerDocUi({ fileName: file.name, totalPages: epub.totalPages, page });
        }
      } else {
        // Renderiza la primera página en superficies independientes. El canvas
        // actual no se limpia ni se modifica mientras PDF.js prepara el nuevo.
        const stagedCanvas = document.createElement("canvas");
        stagedCanvas.className = dom.canvas?.className || "";
        const stagedTextLayer = document.createElement("div");
        stagedTextLayer.className = dom.textLayer?.className || "textLayer";
        const stagedViewer = document.createElement("div");

        const pdf = await createPdfRenderer({
          canvas: stagedCanvas,
          textLayer: stagedTextLayer,
          viewer: stagedViewer,
          url,
          signal: request.signal,
          deferActivation: true,
          initialScale: appSettings.pdfScale,
          initialRotation: 0,
          onPageRendered: (page) => {
            if (!isCommittedRenderer()) return;
            renderAnnotations(dom.viewer, page);
            renderSearchAnnotations(page);
          },
        });
        stagedApi = pdf;

        if (!isCurrentRequest()) {
          releaseStagedDocument();
          return false;
        }

        const page = clampPage(savedProgress.page, pdf.totalPages);
        const rendered = await pdf.renderPage(page);
        if (!rendered) throw new Error("No se pudo preparar la primera página del PDF.");

        if (!isCurrentRequest()) {
          releaseStagedDocument();
          return false;
        }

        const visibleContext = dom.canvas?.getContext?.("2d");
        if (!visibleContext) {
          throw new Error("El navegador no pudo crear el canvas del visor PDF.");
        }

        // Copia el frame completo antes de cambiar el documento activo. Todas
        // las operaciones ocurren en el mismo turno de JavaScript, sin frame
        // intermedio con el canvas vacío.
        dom.canvas.width = stagedCanvas.width;
        dom.canvas.height = stagedCanvas.height;
        dom.canvas.style.cssText = stagedCanvas.style.cssText;
        visibleContext.drawImage(stagedCanvas, 0, 0);
        dom.textLayer.replaceChildren(
          ...Array.from(stagedTextLayer.childNodes, (node) => node.cloneNode(true)),
        );
        dom.textLayer.style.cssText = stagedTextLayer.style.cssText;
        dom.textLayer.dataset.pageNumber = stagedTextLayer.dataset.pageNumber || String(page);
        dom.viewer.style.width = stagedViewer.style.width;
        dom.viewer.style.height = stagedViewer.style.height;
        dom.viewer.style.setProperty(
          "--scale-factor",
          stagedViewer.style.getPropertyValue("--scale-factor") || String(appSettings.pdfScale),
        );

        pdf.attachSurface({ canvas: dom.canvas, textLayer: dom.textLayer, viewer: dom.viewer });
        if (!pdf.activate()) throw new Error("No se pudo activar el nuevo documento PDF.");
        commitDocument(pdf);
        replacePdfAnnotations(storedAnnotations);
        showPdfMode(dom);
        renderAnnotations(dom.viewer, page);
        renderSearchAnnotations(page);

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
          syncPerDocUi({ fileName: file.name, totalPages: pdf.totalPages, page });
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
          if (!isCommittedRenderer()) return null;
          const total = Math.round(Number(totalPagesForLibrary));
          if (!Number.isFinite(total) || total <= 0) return null;
          lastLibraryTotal = null;
          return libraryController?.syncDocumentTotalPages?.(file, total);
        })
        .catch(() => {});
      return true;
    } catch (err) {
      releaseStagedDocument();
      if (!isCurrentRequest()) return false;

      console.error("Failed to load document:", err);
      if (silent && !currentDoc) await clearLastDocument();
      else if (!silent) alert(t("main.loadError", { detail: err.message }));
      return false;
    } finally {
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
        fontStyle: settings.fontStyle,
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

  initDictionaryShortcut(dictionaryController);
  initVocabulary({
    toggleButton: document.getElementById("vocabulary-btn"),
    onDefine: (word) => void dictionaryController.lookupPopup(word),
  });
  initFlashcards({
    toggleButton: document.getElementById("flashcards-btn"),
    onDefine: (word) => void dictionaryController.lookupPopup(word),
  });

  const tts = initTts({ getRenderer: () => rendererProxy });
  ttsController = tts.controller;

  initTheme();
  initSettings({
    root: document.getElementById("settings-panel"),
    toggleButton: document.querySelector(".toolbar__button--settings"),
    adapter: {
      applyAccent: (color) => applyAccentColor(color),
      applyFontStyle: (style) => {
        applyFontStyle(style);
        if (currentDoc?.type === "epub") currentDoc.api?.setFontStyle?.(style);
      },
      applyTheme: (theme) => applyThemePreference(theme),
      getPdfScale: () => getPdfPageScale(),
      applyPdfScale: (scale) => {
        if (currentDoc?.type === "pdf") currentDoc.api?.setScale?.(scale);
        else setPdfPageScale(scale);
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

  // La precarga de diccionarios nunca debe retrasar el primer pintado.
  scheduleDictionaryPrewarm(dictionary.service);
});
