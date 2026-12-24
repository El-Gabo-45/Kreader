import { setOverlayContainer, setCurrentPageGetter } from "./features/search/engine.js";
import { createToolbarController } from "./features/toolbar/toolbarController.js";
import { createColorPickerController } from "./features/toolbar/color/colorPickerController.js";
import { initPopups } from "./features/toolbar/popupController.js";
import { initZoom } from "./features/viewer/zoomController.js";
import { initPageController } from "./features/pdf/pageController.js";
import { initRotation } from "./features/viewer/rotationController.js";
import { initColorSelection } from "./features/toolbar/color/colorSelectionController.js";
import { initSelection } from "./features/annotations/index.js";
import { initAnnotationPanel } from "./features/annotations/annotationPanel.js";
import { initDocumentSearch } from "./features/epub/epubSearch.js";
import { initTheme } from "./features/viewer/themeController.js";
import { initAddImage } from "./features/media/addImageController.js";
import { initPresentation } from "./features/viewer/presentationController.js";
import { initThickness } from "./features/annotations/thicknessController.js";
import { initScrollMode } from "./features/pdf/scrollModeController.js";
import { initGrab } from "./features/viewer/grabController.js";
import { initKeyboardNavigation } from "./features/navigation/keyboardNavigation.js";
import { initSidebarMenu } from "./features/navigation/sidebarMenu.js";
import pdfDebug from "./features/pdf/debug.js";
import { initOCRController } from "./features/pdf/ocrController.js";

function initFilename(url, fileName) {
  const input = document.querySelector(".toolbar__input--filename");
  if (!input) return;
  const raw = fileName || (url ? url.split("/").pop() : "") || "";
  const clean = raw
    .replace(/\.(pdf|epub|mobi|azw3?|fb2|fbz|cbz)$/i, "")
    .replaceAll("-", " ")
    .trim();
  input.value = clean;
}

export async function initApp({
  dom,
  pdf,
  url,
  fileName,
  docType: _docType = "pdf",
  onDictionaryLookup = null,
  onSpeakSelection = null,
}) {
  initFilename(url, fileName);
  setOverlayContainer(dom.viewer);
  setCurrentPageGetter(pdf.getCurrentPage);

  pdfDebug.registerRenderer(pdf);

  initPopups();
  createToolbarController(dom.toolbar);
  createColorPickerController({ inputs: dom.colorInputs });

  initDocumentSearch({ pdf, textLayer: dom.textLayer });
  initZoom({ pdf });
  const pageController = initPageController({ pdf, totalPages: pdf.totalPages });
  initSidebarMenu({ pdf, pageController });
  initAnnotationPanel({
    pdf,
    openPage: (page) => pageController?.setPage?.(page),
  });
  initOCRController({ pdf });
  initRotation({ pdf });
  initColorSelection();
  initSelection({
    viewer: dom.viewer,
    getCurrentPage: pdf.getCurrentPage,
    getCurrentRotation: pdf.getCurrentRotation,
    onDictionaryLookup,
    onSpeakSelection,
  });
  initAddImage({ viewer: dom.viewer });
  const pdfDoc = pdf.getPdfDoc ? pdf.getPdfDoc() : null;

  if (url) initPresentation({ pdf, pdfDoc, url });
  initTheme();
  initThickness();
  // Always init scroll mode; it no-ops until a PDF with a document is active.
  initScrollMode({ pdf, pdfDoc, url, getCurrentPage: pdf.getCurrentPage });
  initGrab({ pdf });
  initKeyboardNavigation({ pdf, pageController });
}
