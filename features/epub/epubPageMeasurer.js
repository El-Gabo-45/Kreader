/**
 * Medidor rápido de páginas reales para secciones EPUB reflowable.
 *
 * Reproduce el layout de columnas de `foliate-paginator` dentro de un único
 * iframe oculto y reutilizable. En lugar de crear un paginador y un iframe
 * nuevos por sección (como hace el paginador completo), escribe el HTML ya
 * resuelto de cada sección en el mismo iframe y calcula el número de páginas
 * a partir del ancho del contenido en columnas.
 */

import { getEpubFontFamily, normalizeFontStyle } from "../../shared/storage/appSettings.js";
import { createEpubFontStyle } from "./epubLayoutGeometry.js";
import { getEpubFontFaceCss } from "./epubFonts.js";

const ASSET_WAIT_MS = 500;
const FONT_WAIT_MS = 250;

const MEASURER_STYLE = `
  :host {
    display: block;
    box-sizing: border-box;
    position: relative;
    overflow: hidden;
    width: 100%;
    height: 100%;
    container-type: size;
  }
  #top {
    box-sizing: border-box;
    position: relative;
    overflow: hidden;
    width: 100%;
    height: 100%;
    --_gap: 7%;
    --_margin: 48px;
    --_max-inline-size: 720px;
    --_max-block-size: 1440px;
    --_max-column-count: 2;
    --_max-column-count-portrait: 1;
    --_max-column-count-spread: var(--_max-column-count);
    --_half-gap: calc(var(--_gap) / 2);
    --_max-width: calc(var(--_max-inline-size) * var(--_max-column-count-spread));
    --_max-height: var(--_max-block-size);
    display: grid;
    grid-template-columns:
      minmax(var(--_half-gap), 1fr)
      var(--_half-gap)
      minmax(0, calc(var(--_max-width) - var(--_gap)))
      var(--_half-gap)
      minmax(var(--_half-gap), 1fr);
    grid-template-rows:
      minmax(var(--_margin), 1fr)
      minmax(0, var(--_max-height))
      minmax(var(--_margin), 1fr);
  }
  #top.vertical {
    --_max-column-count-spread: var(--_max-column-count-portrait);
    --_max-width: var(--_max-block-size);
    --_max-height: calc(var(--_max-inline-size) * var(--_max-column-count-spread));
  }
  @container (orientation: portrait) {
    #top {
      --_max-column-count-spread: var(--_max-column-count-portrait);
    }
    #top.vertical {
      --_max-column-count-spread: var(--_max-column-count);
    }
  }
  #container {
    grid-column: 2 / 5;
    grid-row: 2;
    overflow: hidden;
  }
  iframe {
    display: block;
    width: 100%;
    height: 100%;
    border: 0;
    background: #fff;
    overflow: hidden;
  }
`;

function setImportantStyles(element, styles) {
  if (!element?.style) return;
  for (const [name, value] of Object.entries(styles)) {
    element.style.setProperty(name, value, "important");
  }
}

function withTimeout(promise, timeoutMs) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => finish(undefined), timeoutMs);
    Promise.resolve(promise)
      .then((value) => finish(value))
      .catch(() => finish(undefined));
  });
}

function isStylesheetReady(link) {
  if (!link?.sheet) return false;
  try {
    return Boolean(link.sheet.cssRules);
  } catch {
    return false;
  }
}

function waitForStylesheet(link) {
  if (isStylesheetReady(link)) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      link.removeEventListener("load", done);
      link.removeEventListener("error", done);
      resolve();
    };
    link.addEventListener("load", done, { once: true });
    link.addEventListener("error", done, { once: true });
    // Por si el evento ya se disparó entre la comprobación y el listener.
    queueMicrotask(() => {
      if (isStylesheetReady(link)) done();
    });
  });
}

function waitForImage(image) {
  if (!image || image.complete) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      image.removeEventListener("load", done);
      image.removeEventListener("error", done);
      resolve();
    };
    image.addEventListener("load", done, { once: true });
    image.addEventListener("error", done, { once: true });
  });
}

async function waitForDocumentAssets(doc) {
  const waits = [];
  for (const link of doc.querySelectorAll('link[rel~="stylesheet"], link[rel="stylesheet"]')) {
    if (!isStylesheetReady(link)) waits.push(waitForStylesheet(link));
  }
  for (const image of doc.images || []) {
    if (!image.complete) waits.push(waitForImage(image));
  }
  if (waits.length) await withTimeout(Promise.all(waits), ASSET_WAIT_MS);
}

function addFontStyle(doc, fontSize, fontStyle = "system") {
  const style = doc.createElement("style");
  style.textContent = createEpubFontStyle(
    fontSize,
    getEpubFontFamily(fontStyle),
    getEpubFontFaceCss(fontStyle),
  );
  (doc.head ?? doc.documentElement).append(style);
}

function getWritingMode(doc) {
  const view = doc.defaultView;
  const bodyStyle = view?.getComputedStyle?.(doc.body);
  const vertical =
    bodyStyle?.writingMode === "vertical-rl" || bodyStyle?.writingMode === "vertical-lr";
  const rtl =
    doc.body?.dir === "rtl" || bodyStyle?.direction === "rtl" || doc.documentElement?.dir === "rtl";
  return { vertical, rtl };
}

function measureContentSize(doc) {
  const range = doc.createRange();
  range.selectNodeContents(doc.body);
  const contentRect = range.getBoundingClientRect();
  const rootRect = doc.documentElement.getBoundingClientRect();
  return { contentRect, rootRect };
}

export function calculatePageCount({ contentRect, rootRect, vertical = false, rtl = false, size }) {
  if (!contentRect || !rootRect || !(Number(size) > 0)) return 1;
  const contentStart = vertical
    ? 0
    : rtl
      ? Number(rootRect.right) - Number(contentRect.right)
      : Number(contentRect.left) - Number(rootRect.left);
  const contentSize = contentStart + Number(contentRect[vertical ? "height" : "width"] || 0);
  if (!Number.isFinite(contentSize) || contentSize <= 0) return 1;
  return Math.max(1, Math.ceil(contentSize / Number(size)));
}

export function calculateColumnLayout({
  size,
  maxInlineSize = 720,
  maxColumnCount = 2,
  gapPercent = 0.07,
}) {
  const safeSize = Math.max(0, Number(size) || 0);
  const safeInline = Math.max(1, Number(maxInlineSize) || 720);
  const safeColumns = Math.max(1, Math.round(Number(maxColumnCount) || 1));
  const safeGap = Number.isFinite(gapPercent) && gapPercent > 0 && gapPercent < 1 ? gapPercent : 0;
  const gap = safeGap > 0 ? (-safeGap / (safeGap - 1)) * safeSize : 0;
  const divisor = Math.max(1, Math.min(safeColumns, Math.ceil(safeSize / safeInline)));
  const columnWidth = Math.max(1, Math.trunc(safeSize / divisor - gap));
  return { gap, divisor, columnWidth };
}

function getPageCount(doc, docEl, { vertical, rtl, size }) {
  const { contentRect, rootRect } = measureContentSize(doc);
  return calculatePageCount({ contentRect, rootRect, vertical, rtl, size });
}

export function writeSectionMarkup(doc, markup) {
  let parsed = null;
  try {
    parsed = new DOMParser().parseFromString(markup, "application/xhtml+xml");
  } catch {
    parsed = null;
  }
  const hasParseError = !parsed?.documentElement || Boolean(parsed.querySelector("parsererror"));
  if (!hasParseError) {
    const imported = doc.importNode(parsed.documentElement, true);
    doc.replaceChild(imported, doc.documentElement);
    return;
  }
  doc.open("text/html", "replace");
  doc.write(markup);
  doc.close();
}

export function createEpubPageMeasurer({
  width,
  height,
  fontSize = 100,
  fontStyle = "system",
  rtl = false,
} = {}) {
  let host = null;
  let root = null;
  let top = null;
  let container = null;
  let iframe = null;
  let layoutWidth = Math.max(1, Number(width) || 1);
  let layoutHeight = Math.max(1, Number(height) || 1);
  let currentFontSize = Math.max(1, Number(fontSize) || 100);
  let currentFontStyle = normalizeFontStyle(fontStyle);
  let readingRtl = Boolean(rtl);
  let heldSection = null;
  let destroyed = false;

  function releaseHeldSection() {
    if (!heldSection) return;
    const section = heldSection;
    heldSection = null;
    try {
      section.unload?.();
    } catch {
      // ignorar errores al liberar la sección medida
    }
  }

  function ensureHost() {
    if (host || destroyed || typeof document === "undefined") return host;
    host = document.createElement("div");
    host.className = "epub-paginator-measurer epub-page-measurer";
    host.setAttribute("aria-hidden", "true");
    Object.assign(host.style, {
      position: "fixed",
      left: "-20000px",
      top: "0",
      width: `${layoutWidth}px`,
      height: `${layoutHeight}px`,
      visibility: "hidden",
      pointerEvents: "none",
      overflow: "hidden",
      zIndex: "-1",
    });
    root = host.attachShadow({ mode: "open" });
    root.innerHTML = `
      <style>${MEASURER_STYLE}</style>
      <div id="top">
        <div id="container">
          <iframe sandbox="allow-same-origin" scrolling="no"></iframe>
        </div>
      </div>
    `;
    top = root.getElementById("top");
    container = root.getElementById("container");
    iframe = root.querySelector("iframe");
    (document.body ?? document.documentElement).append(host);
    return host;
  }

  function setLayout({
    width: nextWidth,
    height: nextHeight,
    fontSize: nextFontSize,
    fontStyle: nextFontStyle,
    rtl: nextRtl,
  } = {}) {
    if (destroyed) return;
    const parsedWidth = Number(nextWidth);
    const parsedHeight = Number(nextHeight);
    const parsedFontSize = Number(nextFontSize);
    if (typeof nextRtl === "boolean") readingRtl = nextRtl;
    if (nextFontStyle != null) currentFontStyle = normalizeFontStyle(nextFontStyle);
    if (Number.isFinite(parsedWidth) && parsedWidth > 0) layoutWidth = parsedWidth;
    if (Number.isFinite(parsedHeight) && parsedHeight > 0) layoutHeight = parsedHeight;
    if (Number.isFinite(parsedFontSize) && parsedFontSize > 0) currentFontSize = parsedFontSize;
    if (host) {
      host.style.width = `${layoutWidth}px`;
      host.style.height = `${layoutHeight}px`;
    }
  }

  async function measure(section) {
    if (destroyed || typeof fetch !== "function" || !section) return null;
    if (!ensureHost() || !iframe) return null;

    const src = await section.load?.();
    if (!src) return null;
    if (destroyed) {
      try {
        section.unload?.();
      } catch {
        // ignorar errores al liberar la sección medida
      }
      return null;
    }

    // Mantener cargada la sección anterior hasta que la nueva termine de
    // cargarse permite reutilizar recursos compartidos (CSS, fuentes, imágenes).
    const previous = heldSection;
    heldSection = section;
    if (previous) {
      try {
        previous.unload?.();
      } catch {
        // ignorar errores al liberar la sección medida
      }
    }

    const response = await fetch(src);
    if (!response?.ok) return null;
    const markup = await response.text();
    if (destroyed) return null;

    const doc = iframe.contentDocument;
    if (!doc) return null;
    writeSectionMarkup(doc, markup);

    await waitForDocumentAssets(doc);
    if (destroyed) return null;

    addFontStyle(doc, currentFontSize, currentFontStyle);
    if (readingRtl) {
      doc.documentElement?.setAttribute("dir", "rtl");
      doc.body?.setAttribute("dir", "rtl");
    }
    const { vertical, rtl } = getWritingMode(doc);
    top.classList.toggle("vertical", vertical);

    const containerRect = container.getBoundingClientRect();
    const layoutWidthPx = Number(containerRect.width) || 0;
    const layoutHeightPx = Number(containerRect.height) || 0;
    const size = vertical ? layoutHeightPx : layoutWidthPx;
    if (!layoutWidthPx || !layoutHeightPx || !size) return null;

    const hostStyle = (host.ownerDocument?.defaultView ?? globalThis).getComputedStyle(top);
    const maxInlineSize = parseFloat(hostStyle.getPropertyValue("--_max-inline-size")) || 720;
    const maxColumnCount =
      parseInt(hostStyle.getPropertyValue("--_max-column-count-spread"), 10) || 2;
    const margin = parseFloat(hostStyle.getPropertyValue("--_margin")) || 48;
    const gapPercent = (parseFloat(hostStyle.getPropertyValue("--_gap")) || 7) / 100;
    const { gap, columnWidth } = calculateColumnLayout({
      size,
      maxInlineSize,
      maxColumnCount,
      gapPercent,
    });

    const docEl = doc.documentElement;
    setImportantStyles(docEl, {
      "box-sizing": "border-box",
      "column-width": `${columnWidth}px`,
      "column-gap": `${gap}px`,
      "column-fill": "auto",
      width: `${layoutWidthPx}px`,
      height: `${layoutHeightPx}px`,
      padding: vertical ? `${gap / 2}px 0` : `0 ${gap / 2}px`,
      overflow: "hidden",
      "overflow-wrap": "break-word",
      position: "static",
      border: "0",
      margin: "0",
      "max-height": "none",
      "max-width": "none",
      "min-height": "none",
      "min-width": "none",
      "-webkit-line-box-contain": "block glyphs replaced",
    });
    setImportantStyles(doc.body, {
      "max-height": "none",
      "max-width": "none",
      margin: "0",
    });

    for (const el of doc.body.querySelectorAll("img, svg, video")) {
      const computed = doc.defaultView?.getComputedStyle?.(el);
      const maxHeight = computed?.maxHeight;
      const maxWidth = computed?.maxWidth;
      setImportantStyles(el, {
        "max-height": vertical
          ? maxHeight !== "none" && maxHeight !== "0px"
            ? maxHeight
            : "100%"
          : `${layoutHeightPx - margin * 2}px`,
        "max-width": vertical
          ? `${layoutWidthPx - margin * 2}px`
          : maxWidth !== "none" && maxWidth !== "0px"
            ? maxWidth
            : "100%",
        "object-fit": "contain",
        "page-break-inside": "avoid",
        "break-inside": "avoid",
        "box-sizing": "border-box",
      });
    }

    // Fuerza el primer layout para que se soliciten las fuentes y luego mide
    // el estado estable, igual que hace el paginador al expandirse.
    measureContentSize(doc);
    if (doc.fonts?.ready) {
      await withTimeout(doc.fonts.ready, FONT_WAIT_MS);
      if (destroyed) return null;
    }

    return getPageCount(doc, docEl, { vertical, rtl, size });
  }

  function destroy() {
    destroyed = true;
    releaseHeldSection();
    host?.remove();
    host = null;
    root = null;
    top = null;
    container = null;
    iframe = null;
  }

  return { setLayout, measure, release: releaseHeldSection, destroy };
}
