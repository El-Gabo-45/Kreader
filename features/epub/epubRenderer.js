import "foliate-js/view.js";
import { setupEpubAnnotations } from "./epubAnnotations.js";
import {
  getGlobalPage,
  getSectionStartPage,
  getTotalPageCount,
  readPaginatorLocalPage,
  readPaginatorPageCount,
  resolveGlobalPage,
  resolveSectionCounts,
} from "./epubPagination.js";

const LAYOUT_CACHE_LIMIT = 16;

/**
 * EPUB renderer backed by foliate-js (<foliate-view>).
 * Exposes a small API compatible with the rest of the app where possible.
 *
 * La paginación es la real del paginador de foliate para cada sección y
 * tamaño de letra/ventana. Las secciones se miden en segundo plano con un
 * paginador oculto y se cachean por combinación de tamaño y zoom.
 */
export async function createEpubRenderer({
  container,
  file,
  onRelocate,
  initialLocation = null,
  initialAnnotations = [],
  onAnnotationsChange = null,
  onDictionaryLookup = null,
  onSpeakSelection = null,
}) {
  container.innerHTML = "";

  const view = document.createElement("foliate-view");
  view.style.width = "100%";
  view.style.height = "100%";
  container.appendChild(view);

  await view.open(file);

  const book = view.book;
  const sections = Array.isArray(book?.sections) ? book.sections : [];
  const totalSections = Math.max(sections.length, 1);
  const isFixedLayout = Boolean(view.isFixedLayout);

  let currentSection = 0;
  let fontSize = 100;
  let layoutKey = "";
  let layoutPending = false;
  let destroyed = false;
  let lastRelocateDetail = null;

  /** @type {Map<string, (number|null)[]>} */
  const layoutCache = new Map();
  let counts = Array.from({ length: totalSections }, () => null);
  if (isFixedLayout) counts.fill(1);

  let measurementToken = 0;
  let measurementRunning = false;
  let measurementKey = null;
  let measurementTimer = null;
  let notifyTimer = null;
  let settleTimer = null;
  let resizeTimer = null;
  let measurementQueue = Promise.resolve();
  let measurer = null;

  function styleForFontSize(size) {
    return `
        @namespace epub "http://www.idpf.org/2007/ops";
        html { font-size: ${size}% !important; }
      `;
  }

  function applyFontSize() {
    // Works for reflowable (paginator) renderers; fixed-layout ignores it.
    if (view.renderer?.setStyles) {
      view.renderer.setStyles(styleForFontSize(fontSize));
    }
  }

  function getLayoutKey() {
    const rect = view.getBoundingClientRect();
    const width = Math.max(1, Math.round(rect.width));
    const height = Math.max(1, Math.round(rect.height));
    return `${width}x${height}@${fontSize}`;
  }

  function trimLayoutCache() {
    while (layoutCache.size > LAYOUT_CACHE_LIMIT) {
      const oldest = layoutCache.keys().next().value;
      if (oldest === layoutKey) break;
      layoutCache.delete(oldest);
    }
  }

  function stopMeasurement() {
    measurementToken += 1;
    measurementRunning = false;
    measurementKey = null;
    if (measurementTimer != null) {
      clearTimeout(measurementTimer);
      measurementTimer = null;
    }
  }

  function resetLayoutFor(key) {
    layoutKey = key;
    const cached = layoutCache.get(key);
    if (cached && cached.length === totalSections) {
      counts = cached;
    } else {
      counts = Array.from({ length: totalSections }, () => null);
      if (isFixedLayout) counts.fill(1);
      layoutCache.set(key, counts);
      trimLayoutCache();
    }
    if (isFixedLayout) counts.fill(1);
    stopMeasurement();
  }

  function syncLiveSectionCount() {
    if (isFixedLayout) {
      counts[currentSection] = 1;
      return;
    }
    if (layoutPending) return;
    const renderer = view.renderer;
    if (!renderer?.getContents?.().length) return;
    counts[currentSection] = readPaginatorPageCount(renderer);
  }

  function getCurrentSectionLocalPage() {
    if (isFixedLayout) return 1;
    const sectionPages = resolveSectionCounts(counts, sections, totalSections)[currentSection];
    if (!layoutPending) {
      const liveCount = readPaginatorPageCount(view.renderer);
      if (liveCount > 0) {
        counts[currentSection] = liveCount;
        return readPaginatorLocalPage(view.renderer, liveCount);
      }
    }
    return readPaginatorLocalPage(view.renderer, sectionPages);
  }

  function getCurrentPageNow() {
    if (isFixedLayout) return currentSection + 1;
    if (!layoutPending) syncLiveSectionCount();
    const localPage = getCurrentSectionLocalPage();
    return getGlobalPage({
      section: currentSection,
      localPage,
      counts,
      sections,
      totalSections,
    });
  }

  function getTotalPagesNow() {
    if (isFixedLayout) return totalSections;
    if (!layoutPending) syncLiveSectionCount();
    return getTotalPageCount(counts, sections, totalSections);
  }

  function notifyCurrentLocation(detail = lastRelocateDetail) {
    if (destroyed) return;
    const page = getCurrentPageNow();
    const total = getTotalPagesNow();
    const resolved = resolveSectionCounts(counts, sections, totalSections);
    const rawFraction = detail?.fraction;
    const fraction =
      typeof rawFraction === "number" && Number.isFinite(rawFraction)
        ? rawFraction
        : total > 1
          ? (page - 1) / (total - 1)
          : 0;
    const tocLabel = detail?.tocItem?.label ?? view.lastLocation?.tocItem?.label ?? "";
    const cfi = detail?.cfi ?? view.lastLocation?.cfi ?? null;
    const localPage = getCurrentSectionLocalPage();
    onRelocate?.({
      page,
      total,
      fraction,
      tocLabel,
      cfi,
      section: currentSection,
      sectionPage: localPage,
      sectionTotal: resolved[currentSection] ?? 1,
    });
  }

  function scheduleNotify(delay = 60) {
    if (destroyed) return;
    if (notifyTimer != null) {
      if (delay > 0) return;
      clearTimeout(notifyTimer);
    }
    notifyTimer = setTimeout(
      () => {
        notifyTimer = null;
        notifyCurrentLocation();
      },
      Math.max(0, delay),
    );
  }

  function flushNotify() {
    if (notifyTimer != null) {
      clearTimeout(notifyTimer);
      notifyTimer = null;
    }
    notifyCurrentLocation();
  }

  function hasMissingCounts() {
    for (let index = 0; index < totalSections; index += 1) {
      const value = Number(counts[index]);
      if (!Number.isFinite(value) || value <= 0) return true;
    }
    return false;
  }

  function nextTask() {
    return new Promise((resolve) => setTimeout(resolve, 0));
  }

  function nextFrame() {
    return new Promise((resolve) => {
      if (typeof requestAnimationFrame === "function") requestAnimationFrame(() => resolve());
      else setTimeout(resolve, 0);
    });
  }

  async function waitForLayout() {
    const doc = view.renderer?.getContents?.()?.[0]?.doc;
    if (doc?.fonts?.ready) {
      try {
        await Promise.race([doc.fonts.ready, new Promise((resolve) => setTimeout(resolve, 250))]);
      } catch {
        // Si las fuentes fallan, seguimos con el layout disponible.
      }
    }
    await nextFrame();
    await nextFrame();
  }

  function ensureMeasurer() {
    if (measurer || isFixedLayout || typeof document === "undefined") return measurer;
    const rect = view.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;

    const host = document.createElement("div");
    host.className = "epub-paginator-measurer";
    host.setAttribute("aria-hidden", "true");
    Object.assign(host.style, {
      position: "fixed",
      left: "-20000px",
      top: "0",
      width: `${Math.round(rect.width)}px`,
      height: `${Math.round(rect.height)}px`,
      visibility: "hidden",
      pointerEvents: "none",
      overflow: "hidden",
      zIndex: "-1",
    });

    const paginator = document.createElement("foliate-paginator");
    paginator.style.width = "100%";
    paginator.style.height = "100%";
    host.append(paginator);
    document.body.append(host);
    paginator.open(book);
    measurer = { host, paginator };
    return measurer;
  }

  function destroyMeasurer() {
    if (!measurer) return;
    const { host, paginator } = measurer;
    measurer = null;
    try {
      paginator.destroy();
    } catch {
      // El paginador oculto puede no haber llegado a cargar una vista.
    }
    host.remove();
  }

  async function runMeasurement(token, key) {
    if (destroyed || token !== measurementToken || key !== layoutKey) return;
    const current = ensureMeasurer();
    if (!current) return;
    const { host, paginator } = current;

    const rect = view.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      host.style.width = `${Math.round(rect.width)}px`;
      host.style.height = `${Math.round(rect.height)}px`;
    }
    paginator.setStyles(styleForFontSize(fontSize));

    const targetCounts = layoutCache.get(key) || counts;
    for (let index = 0; index < totalSections; index += 1) {
      if (destroyed || token !== measurementToken || key !== layoutKey) return;
      const existing = Number(targetCounts[index]);
      if (Number.isFinite(existing) && existing > 0) continue;

      try {
        await paginator.goTo({ index, anchor: 0 });
      } catch {
        if (destroyed || token !== measurementToken || key !== layoutKey) return;
        targetCounts[index] = 1;
        continue;
      }
      if (destroyed || token !== measurementToken || key !== layoutKey) return;

      const doc = paginator.getContents?.()?.[0]?.doc;
      if (doc?.fonts?.ready) {
        try {
          await Promise.race([doc.fonts.ready, new Promise((resolve) => setTimeout(resolve, 250))]);
        } catch {
          // continuar con el layout disponible
        }
      }
      if (destroyed || token !== measurementToken || key !== layoutKey) return;

      await nextTask();
      if (destroyed || token !== measurementToken || key !== layoutKey) return;

      targetCounts[index] = readPaginatorPageCount(paginator);
      if (targetCounts === counts) scheduleNotify();
    }

    if (destroyed || token !== measurementToken || key !== layoutKey) return;
    flushNotify();
  }

  function startMeasurement() {
    if (destroyed || isFixedLayout || !book) return;
    if (!hasMissingCounts()) return;
    const key = layoutKey;
    if (measurementRunning && measurementKey === key) return;

    const token = ++measurementToken;
    measurementKey = key;
    measurementRunning = true;
    measurementQueue = measurementQueue
      .then(() => runMeasurement(token, key))
      .catch((error) => {
        if (token === measurementToken) {
          console.warn("No se pudieron medir todas las secciones del EPUB:", error);
        }
      })
      .finally(() => {
        if (token === measurementToken) {
          measurementRunning = false;
          measurementKey = null;
        }
      });
  }

  function scheduleMeasurement(delay = 0, { force = false } = {}) {
    if (destroyed || isFixedLayout) return;
    if (!hasMissingCounts()) return;
    if (measurementRunning && measurementKey === layoutKey) return;
    if (measurementTimer != null) {
      if (!force) return;
      clearTimeout(measurementTimer);
      measurementTimer = null;
    }
    measurementTimer = setTimeout(
      () => {
        measurementTimer = null;
        startMeasurement();
      },
      Math.max(0, delay),
    );
  }

  function settleCurrentLayout() {
    if (destroyed) return;
    const key = getLayoutKey();
    if (key !== layoutKey) {
      resetLayoutFor(key);
    }
    layoutPending = false;
    syncLiveSectionCount();
    scheduleMeasurement(0, { force: true });
    flushNotify();
  }

  function scheduleLayoutSettle(delay = 0) {
    if (destroyed) return;
    if (settleTimer != null) clearTimeout(settleTimer);
    settleTimer = setTimeout(
      async () => {
        settleTimer = null;
        if (destroyed) return;
        await waitForLayout();
        if (destroyed) return;
        settleCurrentLayout();
      },
      Math.max(0, delay),
    );
  }

  function handleRelocate(event) {
    if (destroyed) return;
    const detail = event?.detail || {};
    const fraction = typeof detail.fraction === "number" ? detail.fraction : null;
    lastRelocateDetail = detail;

    // Prefer explicit section index; fall back to fraction.
    if (typeof detail.section?.current === "number") {
      currentSection = clamp(detail.section.current, 0, Math.max(totalSections - 1, 0));
    } else if (typeof detail.index === "number") {
      currentSection = clamp(detail.index, 0, Math.max(totalSections - 1, 0));
    } else if (fraction !== null) {
      currentSection = clamp(
        Math.floor(fraction * totalSections),
        0,
        Math.max(totalSections - 1, 0),
      );
    }

    const key = getLayoutKey();
    if (key !== layoutKey) resetLayoutFor(key);
    layoutPending = false;
    syncLiveSectionCount();
    scheduleMeasurement(140);
    notifyCurrentLocation(detail);
  }

  view.addEventListener("relocate", handleRelocate);

  // Debe registrarse antes de init() para capturar el primer relocate.
  const epubAnnotations = setupEpubAnnotations({
    view,
    initialAnnotations,
    onChange: onAnnotationsChange,
    onDictionaryLookup,
    onSpeakSelection,
  });

  const requestedInitialPage = extractRequestedInitialPage(initialLocation);
  const location = normalizeInitialLocation(initialLocation);
  await view.init({
    ...(location != null ? { lastLocation: location } : {}),
    showTextStart: true,
  });
  epubAnnotations.refresh();

  // Si el renderer no emitió relocate durante init, sincronizamos la sección.
  const initialSection = view.renderer?.getContents?.()[0]?.index;
  if (typeof initialSection === "number" && Number.isFinite(initialSection)) {
    currentSection = clamp(initialSection, 0, totalSections - 1);
  }

  // La paginación real se calcula tras aplicar el tamaño de letra y asentar
  // el primer layout (fuentes + columnas).
  layoutPending = true;
  applyFontSize();
  await waitForLayout();
  settleCurrentLayout();

  async function renderPage(pageNumber) {
    if (destroyed) return false;
    if (isFixedLayout) {
      const index = clamp(Math.round(Number(pageNumber) || 1) - 1, 0, totalSections - 1);
      currentSection = index;
      await view.goTo(index);
      return true;
    }
    if (!layoutPending) syncLiveSectionCount();
    const target = resolveGlobalPage({
      page: pageNumber,
      counts,
      sections,
      totalSections,
    });
    const section = target.section;

    if (section !== currentSection) {
      await view.goTo(section);
      if (!layoutPending) syncLiveSectionCount();
      const liveCount = Math.max(1, Number(counts[section]) || target.sectionPages);
      const local = Math.min(Math.max(1, target.localPage), liveCount);
      if (local > 1 && view.renderer?.goTo) {
        const anchor = liveCount > 1 ? (local - 1) / (liveCount - 1) : 0;
        await view.renderer.goTo({ index: section, anchor });
      }
      return true;
    }

    const liveCount = Math.max(1, Number(counts[currentSection]) || target.sectionPages);
    const local = Math.min(Math.max(1, target.localPage), liveCount);
    if (view.renderer?.goTo) {
      const anchor = liveCount > 1 ? (local - 1) / (liveCount - 1) : 0;
      await view.renderer.goTo({ index: section, anchor });
    }
    return true;
  }

  if (requestedInitialPage != null) {
    await renderPage(requestedInitialPage);
  }

  let resizeObserver = null;
  if (typeof ResizeObserver === "function") {
    resizeObserver = new ResizeObserver(() => {
      if (destroyed) return;
      if (resizeTimer != null) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        resizeTimer = null;
        if (destroyed) return;
        const key = getLayoutKey();
        if (key !== layoutKey) {
          resetLayoutFor(key);
          layoutPending = true;
        }
        scheduleLayoutSettle(0);
      }, 90);
    });
    resizeObserver.observe(view);
  }

  async function goToNextSection() {
    if (destroyed) return false;
    const before = currentSection;
    const renderer = view.renderer;
    if (typeof renderer?.nextSection === "function") {
      await renderer.nextSection();
    } else if (currentSection + 1 < totalSections) {
      await view.goTo(currentSection + 1);
    } else {
      return false;
    }
    return currentSection !== before;
  }

  const api = {
    type: "epub",
    view,
    annotations: epubAnnotations,

    get totalPages() {
      return getTotalPagesNow();
    },

    renderPage,
    goToNextSection,

    next: async () => {
      await view.next();
    },
    prev: async () => {
      await view.prev();
    },

    // Zoom as font size for reflowable EPUBs.
    zoomIn: () => {
      const next = Math.min(fontSize + 10, 300);
      if (next === fontSize) return;
      fontSize = next;
      const key = getLayoutKey();
      if (key !== layoutKey) {
        resetLayoutFor(key);
        layoutPending = true;
      }
      applyFontSize();
      scheduleLayoutSettle(0);
    },
    zoomOut: () => {
      const next = Math.max(fontSize - 10, 50);
      if (next === fontSize) return;
      fontSize = next;
      const key = getLayoutKey();
      if (key !== layoutKey) {
        resetLayoutFor(key);
        layoutPending = true;
      }
      applyFontSize();
      scheduleLayoutSettle(0);
    },

    // Rotation is not meaningful for reflowable EPUB; no-op.
    rotateLeft: () => {},
    rotateRight: () => {},
    flip: () => {},
    getCurrentRotation: () => 0,

    getCurrentPage: () => getCurrentPageNow(),
    getCurrentSection: () => currentSection,
    getTotalSections: () => totalSections,
    getSectionPageCount: (index) =>
      resolveSectionCounts(counts, sections, totalSections)[
        clamp(Math.round(Number(index) || 0), 0, totalSections - 1)
      ],
    getSectionStartPage: (index) =>
      getSectionStartPage(
        clamp(Math.round(Number(index) || 0), 0, totalSections - 1),
        counts,
        sections,
        totalSections,
      ),
    getPageLocation: (page) => {
      const target = resolveGlobalPage({ page, counts, sections, totalSections });
      return { ...target, sectionPage: target.localPage };
    },
    getNarrationLabel: () =>
      totalSections > 1 ? `Sección ${currentSection + 1} de ${totalSections}` : "Sección actual",

    getPdfDoc: () => null,
    getPdfUrl: () => null,
    isLoaded: () => !destroyed,
    runOCR: async () => ({ repaired: false, reason: "not-pdf" }),

    getBook: () => view.book,
    getView: () => view,
    goTo: (target) => view.goTo(target),
    getCfi: () => view.lastLocation?.cfi ?? null,
    getAnnotations: () => epubAnnotations.getAnnotations(),
    deleteAnnotation: (target) => epubAnnotations.removeAnnotation(target),
    goToAnnotation: (target) => epubAnnotations.goToAnnotation(target),
    destroy: () => {
      destroyed = true;
      if (measurementTimer != null) clearTimeout(measurementTimer);
      if (notifyTimer != null) clearTimeout(notifyTimer);
      if (settleTimer != null) clearTimeout(settleTimer);
      if (resizeTimer != null) clearTimeout(resizeTimer);
      measurementTimer = null;
      notifyTimer = null;
      settleTimer = null;
      resizeTimer = null;
      stopMeasurement();
      resizeObserver?.disconnect?.();
      resizeObserver = null;
      destroyMeasurer();
      epubAnnotations.destroy();
      try {
        view.close();
      } catch {
        // ignore
      }
      view.remove();
      container.innerHTML = "";
    },
  };

  return api;
}

function extractRequestedInitialPage(value) {
  if (value == null || value === "") return null;
  if (typeof value === "number" && Number.isFinite(value)) {
    return value > 1 ? Math.round(value) : null;
  }
  if (typeof value === "object" && !value.cfi) {
    if (typeof value.page === "number" && value.page > 1) return Math.round(value.page);
  }
  return null;
}

function normalizeInitialLocation(value) {
  if (value == null || value === "") return null;
  if (typeof value === "string") return value;
  if (typeof value === "number" && Number.isFinite(value)) {
    return null;
  }
  if (typeof value === "object") {
    if (typeof value.cfi === "string" && value.cfi) return value.cfi;
  }
  return null;
}

function clamp(n, min, max) {
  return Math.min(Math.max(n, min), max);
}
