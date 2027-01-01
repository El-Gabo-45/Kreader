/**
 * Inspección de libros para la biblioteca: extrae título, autor, total de
 * páginas y una portada (cuando el formato la incluye o se puede renderizar).
 * Cualquier fallo se degrada a metadatos por nombre de archivo.
 */

import { t } from "../../shared/i18n/index.js";

import { getPdfjsLib, getPdfResourceUrls } from "../pdf/document.js";
import { resolveEpubDirection } from "../epub/epubDirection.js";
import { createEpubPageMeasurer } from "../epub/epubPageMeasurer.js";
import { getTotalPageCount } from "../epub/epubPagination.js";
import {
  extractBookMetadata,
  getDocTypeForFormat,
  getFormatForFileName,
  normalizeMetadataValue,
} from "./libraryModel.js";

function defaultEpubMeasureLayout() {
  let width = 0;
  let height = 0;
  if (typeof document !== "undefined") {
    for (const selector of ["#epub-viewer", ".pdfviewer", ".content-area"]) {
      const node = document.querySelector?.(selector);
      const rect = node?.getBoundingClientRect?.();
      const rectWidth = Number(rect?.width) || 0;
      const rectHeight = Number(rect?.height) || 0;
      if (rectWidth >= 320 && rectHeight >= 320) {
        width = rectWidth;
        height = rectHeight;
        break;
      }
    }
  }
  if (!width || !height) {
    width = Number(globalThis.innerWidth) || 1024;
    height = Number(globalThis.innerHeight) || 768;
  }
  return {
    width: Math.max(320, Math.min(Math.round(width), 1600)),
    height: Math.max(320, Math.min(Math.round(height), 1600)),
  };
}

async function measureEpubSectionPages(
  sections,
  {
    createMeasurer = createEpubPageMeasurer,
    measureLayout = null,
    fontSize = 100,
    fontStyle = "system",
    rtl = false,
    fallback = null,
  } = {},
) {
  if (!Array.isArray(sections) || !sections.length) return fallback;
  if (typeof document === "undefined" || typeof createMeasurer !== "function") {
    return fallback ?? sections.length;
  }

  let measurer = null;
  try {
    const layout = measureLayout || defaultEpubMeasureLayout();
    measurer = createMeasurer({
      ...layout,
      fontSize,
      fontStyle,
      ...(rtl ? { rtl: true } : {}),
    });
    if (!measurer || typeof measurer.measure !== "function") {
      return fallback ?? sections.length;
    }

    const counts = [];
    for (const section of sections) {
      let count = null;
      try {
        count = await measurer.measure(section);
      } catch {
        count = null;
      }
      counts.push(Number.isFinite(count) && count > 0 ? Math.round(count) : null);
    }
    return getTotalPageCount(counts, sections, sections.length);
  } catch {
    return fallback ?? sections.length;
  } finally {
    try {
      measurer?.release?.();
    } finally {
      try {
        measurer?.destroy?.();
      } catch {
        // ignorar errores al liberar el medidor
      }
    }
  }
}

function defaultCreateCanvas() {
  if (typeof document === "undefined") throw new Error(t("library.noDocument"));
  return document.createElement("canvas");
}

function defaultCanvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => {
    if (typeof canvas?.toBlob !== "function") {
      resolve(null);
      return;
    }
    try {
      canvas.toBlob((blob) => resolve(blob || null), type, quality);
    } catch {
      resolve(null);
    }
  });
}

export async function inspectPdfFile(
  file,
  {
    getPdfjsLibImpl = getPdfjsLib,
    createCanvas = defaultCreateCanvas,
    canvasToBlob = defaultCanvasToBlob,
  } = {},
) {
  const lib = await getPdfjsLibImpl();
  const resources = getPdfResourceUrls();
  const bytes = new Uint8Array(await file.arrayBuffer());
  const loadingTask = lib.getDocument({
    data: bytes,
    cMapUrl: resources.cMapUrl,
    cMapPacked: true,
    standardFontDataUrl: resources.standardFontDataUrl,
    useSystemFonts: true,
  });
  const pdfDoc = await (loadingTask?.promise ?? loadingTask);

  try {
    let rawTitle = "";
    let rawAuthor = "";
    try {
      const metadata = (await pdfDoc.getMetadata?.()) || {};
      const info = metadata.info || metadata.metadata || metadata;
      rawTitle = normalizeMetadataValue(info?.Title);
      rawAuthor = normalizeMetadataValue(info?.Author);
    } catch (error) {
      console.warn(t("library.pdfMetadataFailed", { file: file.name }), error);
    }

    const totalPages =
      Number.isFinite(pdfDoc.numPages) && pdfDoc.numPages > 0 ? pdfDoc.numPages : null;

    let coverBlob = null;
    let coverFailed = false;
    try {
      if (typeof pdfDoc.getPage === "function") {
        const page = await pdfDoc.getPage(1);
        const baseViewport = page.getViewport({ scale: 1 });
        const baseWidth = Number(baseViewport?.width) || 0;
        const baseHeight = Number(baseViewport?.height) || 0;
        if (baseWidth <= 0 || baseHeight <= 0) throw new Error(t("library.pageNoDimensions"));
        const scale = Math.max(Math.min(360 / baseWidth, 540 / baseHeight), 0.05);
        const viewport = page.getViewport({ scale });
        const canvas = createCanvas();
        canvas.width = Math.max(1, Math.ceil(viewport.width));
        canvas.height = Math.max(1, Math.ceil(viewport.height));
        const canvasContext = canvas.getContext("2d");
        if (!canvasContext) throw new Error(t("library.canvasUnavailable"));
        const renderTask = page.render({ canvasContext, viewport });
        await (renderTask?.promise ?? renderTask);
        coverBlob = await canvasToBlob(canvas, "image/jpeg", 0.82);
        try {
          page.cleanup?.();
        } catch {
          // limpieza opcional
        }
      }
    } catch (error) {
      coverFailed = true;
      console.warn(t("library.coverGenerateFailed", { file: file.name }), error);
    }

    const metadata = extractBookMetadata(
      { title: rawTitle, author: rawAuthor },
      {
        fileName: file.name,
      },
    );
    return { ...metadata, totalPages, coverBlob, coverFailed };
  } finally {
    try {
      await pdfDoc.destroy?.();
    } catch {
      // ignorar errores al liberar el documento
    }
  }
}

export async function inspectEpubFile(
  file,
  {
    makeBookImpl = null,
    createMeasurer = createEpubPageMeasurer,
    measureLayout = null,
    fontSize = 100,
    fontStyle = "system",
  } = {},
) {
  const makeBook = makeBookImpl || (await import("foliate-js/view.js")).makeBook;
  const book = await makeBook(file);

  try {
    const metadata = extractBookMetadata(book?.metadata || {}, { fileName: file.name });
    const direction = resolveEpubDirection({ book });
    let totalPages = null;
    const sections = Array.isArray(book?.sections) ? book.sections.filter(Boolean) : [];
    if (sections.length) {
      const isFixedLayout = book?.rendition?.layout === "pre-paginated";
      totalPages = isFixedLayout
        ? sections.length
        : await measureEpubSectionPages(sections, {
            createMeasurer,
            measureLayout,
            fontSize,
            fontStyle,
            rtl: direction.rtl,
            fallback: sections.length,
          });
    } else if (Array.isArray(book?.spine) && book.spine.length) {
      totalPages = book.spine.length;
    }

    let coverBlob = null;
    let coverFailed = false;
    if (typeof book?.getCover === "function") {
      try {
        const blob = await book.getCover();
        if (blob && typeof blob === "object" && typeof blob.arrayBuffer === "function") {
          coverBlob = blob;
        }
      } catch (error) {
        coverFailed = true;
        console.warn(t("library.coverExtractFailed", { file: file.name }), error);
      }
    }

    return { ...metadata, totalPages, coverBlob, coverFailed };
  } finally {
    try {
      book?.destroy?.();
    } catch {
      // ignorar errores al liberar el libro
    }
  }
}

export async function inspectBookFile(
  file,
  {
    format = "",
    docType = "",
    inspectPdf = inspectPdfFile,
    inspectEpub = inspectEpubFile,
    measureLayout = null,
    fontSize = null,
    fontStyle = null,
  } = {},
) {
  const fileName = file?.name || "documento";
  const effectiveFormat = format || getFormatForFileName(fileName);
  const effectiveDocType = docType || getDocTypeForFormat(effectiveFormat);
  const base = {
    ...extractBookMetadata(null, { fileName }),
    totalPages: null,
    coverBlob: null,
    coverFailed: true,
  };

  try {
    const measuredFontSize = Number(fontSize);
    const epubOptions = {
      format: effectiveFormat,
      docType: effectiveDocType,
      ...(measureLayout ? { measureLayout } : {}),
      ...(Number.isFinite(measuredFontSize) && measuredFontSize > 0
        ? { fontSize: measuredFontSize }
        : {}),
      ...(typeof fontStyle === "string" && fontStyle ? { fontStyle } : {}),
    };
    const inspected =
      effectiveDocType === "pdf"
        ? await inspectPdf(file, { format: effectiveFormat, docType: effectiveDocType })
        : await inspectEpub(file, epubOptions);
    return {
      ...base,
      ...inspected,
      title: inspected?.title || base.title,
      author: inspected?.author || "",
      totalPages:
        Number.isFinite(inspected?.totalPages) && inspected.totalPages > 0
          ? Math.round(inspected.totalPages)
          : null,
      coverBlob: inspected?.coverBlob || null,
      coverFailed: Boolean(inspected?.coverFailed),
    };
  } catch (error) {
    console.warn(t("library.inspectFailed", { file: fileName }), error);
    return { ...base, error };
  }
}
