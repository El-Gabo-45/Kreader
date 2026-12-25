import "foliate-js/view.js";
import { t } from "../../shared/i18n/index.js";
import { setupEpubAnnotations } from "./epubAnnotations.js";
import { createEpubPageMeasurer } from "./epubPageMeasurer.js";
import {
  createSectionPageIndex,
  readPaginatorLocalPage,
  readPaginatorPageCount,
} from "./epubPagination.js";

const LAYOUT_CACHE_LIMIT = 16;
const SEARCH_MATCH_COLOR = "#ffee58";
const SEARCH_MATCH_OPACITY = "0.55";
const SVG_NS = "http://www.w3.org/2000/svg";

function drawSearchMatch(rects, options = {}) {
  const color = options.color || SEARCH_MATCH_COLOR;
  const group = document.createElementNS(SVG_NS, "g");
  group.setAttribute("data-kreader-search-match", "true");
  group.setAttribute("fill", color);
  group.style.opacity = options.opacity ?? SEARCH_MATCH_OPACITY;

  for (const rect of rects || []) {
    if (!rect || rect.width < 1 || rect.height < 1) continue;
    const node = document.createElementNS(SVG_NS, "rect");
    node.setAttribute("x", rect.left);
    node.setAttribute("y", rect.top);
    node.setAttribute("width", rect.width);
    node.setAttribute("height", rect.height);
    group.append(node);
  }
  return group;
}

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
  initialFontSize = 100,
  onFontSizeChange = null,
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
  let fontSize = normalizeFontSize(initialFontSize);
  let layoutKey = "";
  let layoutPending = false;
  let destroyed = false;
  let lastRelocateDetail = null;
  let lastVisibleRange = null;

  /** @type {Map<string, (number|null)[]>} */
  const layoutCache = new Map();
  let counts = Array.from({ length: totalSections }, () => null);
  if (isFixedLayout) counts.fill(1);

  let measurementToken = 0;
  let measurementRunning = false;
  let measurementKey = null;
  let measurementTimer = null;
  let settleTimer = null;
  let resizeTimer = null;
  let measurementQueue = Promise.resolve();
  let measurer = null;
  let pageIndex = null;
  let lastNotifySignature = "";

  // Estado de búsqueda del libro: resultados, coincidencia activa y tarea en curso.
  let searchMatches = [];
  let searchIndex = -1;
  let searchQuery = "";
  let searchHighlight = null;
  let searchRequestToken = 0;
  let searchTask = Promise.resolve();

  function invalidatePageIndex() {
    pageIndex = null;
  }

  function getPageIndex() {
    if (!pageIndex) pageIndex = createSectionPageIndex(counts, sections, totalSections);
    return pageIndex;
  }

  function resolvePageTarget(page) {
    const index = getPageIndex();
    const total = Math.max(1, index.totalPages);
    const requested = Math.round(Number(page) || 1);
    const target = Math.min(Math.max(1, requested), total);
    let low = 0;
    let high = index.starts.length - 1;
    let section = 0;
    while (low <= high) {
      const mid = Math.floor((low + high) / 2);
      if (index.starts[mid] <= target) {
        section = mid;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }
    const start = index.starts[section] ?? 1;
    const sectionPages = index.resolved[section] ?? 1;
    const localPage = Math.min(Math.max(1, target - start + 1), sectionPages);
    return { section, localPage, sectionPages, page: target, totalPages: total };
  }

  function setSectionCount(index, value) {
    const next = Number.isFinite(value) && value > 0 ? Math.round(value) : 1;
    if (counts[index] === next) return next;
    counts[index] = next;
    invalidatePageIndex();
    return next;
  }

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

  function changeFontSize(value, { notify = false } = {}) {
    const next = normalizeFontSize(value);
    if (next === fontSize) return fontSize;
    fontSize = next;
    const key = getLayoutKey();
    if (key !== layoutKey) {
      resetLayoutFor(key);
      layoutPending = true;
    }
    applyFontSize();
    scheduleLayoutSettle(0);
    if (notify) {
      try {
        onFontSizeChange?.(fontSize);
      } catch (error) {
        console.warn(t("epub.persistFontFailed"), error);
      }
    }
    return fontSize;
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
    invalidatePageIndex();
    stopMeasurement();
  }

  function syncLiveSectionCount() {
    if (isFixedLayout) {
      setSectionCount(currentSection, 1);
      return;
    }
    if (layoutPending) return;
    const renderer = view.renderer;
    if (!renderer?.getContents?.().length) return;
    setSectionCount(currentSection, readPaginatorPageCount(renderer));
  }

  function getCurrentSectionLocalPage() {
    if (isFixedLayout) return 1;
    if (!layoutPending) {
      const liveCount = readPaginatorPageCount(view.renderer);
      if (liveCount > 0) {
        const count = setSectionCount(currentSection, liveCount);
        return readPaginatorLocalPage(view.renderer, count);
      }
    }
    const sectionPages = getPageIndex().resolved[currentSection] ?? 1;
    return readPaginatorLocalPage(view.renderer, sectionPages);
  }

  function getCurrentPageNow() {
    if (isFixedLayout) return currentSection + 1;
    if (!layoutPending) syncLiveSectionCount();
    const localPage = getCurrentSectionLocalPage();
    const index = getPageIndex();
    return (index.starts[currentSection] ?? 1) + localPage - 1;
  }

  function getTotalPagesNow() {
    if (isFixedLayout) return totalSections;
    if (!layoutPending) syncLiveSectionCount();
    return getPageIndex().totalPages;
  }

  function notifyCurrentLocation(detail = lastRelocateDetail) {
    if (destroyed) return;
    if (!layoutPending) syncLiveSectionCount();
    const localPage = getCurrentSectionLocalPage();
    const index = getPageIndex();
    const page = isFixedLayout
      ? currentSection + 1
      : (index.starts[currentSection] ?? 1) + localPage - 1;
    const total = isFixedLayout ? totalSections : index.totalPages;
    const sectionTotal = isFixedLayout ? 1 : (index.resolved[currentSection] ?? 1);
    const rawFraction = detail?.fraction;
    const fraction =
      typeof rawFraction === "number" && Number.isFinite(rawFraction)
        ? rawFraction
        : total > 1
          ? (page - 1) / (total - 1)
          : 0;
    const tocLabel = detail?.tocItem?.label ?? view.lastLocation?.tocItem?.label ?? "";
    const cfi = detail?.cfi ?? view.lastLocation?.cfi ?? null;
    const signature = [
      page,
      total,
      fraction,
      currentSection,
      localPage,
      sectionTotal,
      tocLabel,
      cfi ?? "",
    ].join("|");
    if (signature === lastNotifySignature) return;
    lastNotifySignature = signature;
    onRelocate?.({
      page,
      total,
      fraction,
      tocLabel,
      cfi,
      section: currentSection,
      sectionPage: localPage,
      sectionTotal,
    });
  }

  function flushNotify() {
    notifyCurrentLocation();
  }

  function hasMissingCounts() {
    for (let index = 0; index < totalSections; index += 1) {
      const value = Number(counts[index]);
      if (!Number.isFinite(value) || value <= 0) return true;
    }
    return false;
  }

  function nextFrame() {
    return new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(finish, 50);
      if (typeof requestAnimationFrame === "function") requestAnimationFrame(finish);
      else finish();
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

    measurer = createEpubPageMeasurer({
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      fontSize,
    });
    return measurer;
  }

  function destroyMeasurer() {
    if (!measurer) return;
    measurer.destroy();
    measurer = null;
  }

  async function runMeasurement(token, key) {
    if (destroyed || token !== measurementToken || key !== layoutKey) return;
    const current = ensureMeasurer();
    if (!current) return;

    const rect = view.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    current.setLayout({
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      fontSize,
    });

    const targetCounts = layoutCache.get(key) || counts;
    const tasks = [];
    for (let index = 0; index < totalSections; index += 1) {
      const existing = Number(targetCounts[index]);
      if (!Number.isFinite(existing) || existing <= 0) tasks.push(index);
    }

    let measuredAny = false;
    try {
      for (const index of tasks) {
        if (destroyed || token !== measurementToken || key !== layoutKey) return;
        const alreadyKnown = Number(targetCounts[index]);
        if (Number.isFinite(alreadyKnown) && alreadyKnown > 0) continue;
        let pageCount = null;
        try {
          pageCount = await current.measure(sections[index]);
        } catch {
          pageCount = null;
        }
        if (destroyed || token !== measurementToken || key !== layoutKey) return;
        const next = Number.isFinite(pageCount) && pageCount > 0 ? Math.round(pageCount) : 1;
        if (targetCounts[index] !== next) {
          targetCounts[index] = next;
          if (targetCounts === counts) invalidatePageIndex();
        }
        measuredAny = true;
      }
    } finally {
      current.release?.();
    }

    if (destroyed || token !== measurementToken || key !== layoutKey) return;
    // Solo notificamos al terminar el conteo para evitar totales intermedios.
    if (measuredAny && targetCounts === counts) flushNotify();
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
          console.warn(t("epub.measureFailed"), error);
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
    if (detail.range?.startContainer && detail.range?.endContainer) {
      lastVisibleRange = detail.range;
    } else if (view.lastLocation?.range?.startContainer) {
      lastVisibleRange = view.lastLocation.range;
    }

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
  if (view.lastLocation?.range?.startContainer) {
    lastVisibleRange = view.lastLocation.range;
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
    const target = resolvePageTarget(pageNumber);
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
      if (view.lastLocation?.range?.startContainer) {
        lastVisibleRange = view.lastLocation.range;
      }
      return true;
    }

    const liveCount = Math.max(1, Number(counts[currentSection]) || target.sectionPages);
    const local = Math.min(Math.max(1, target.localPage), liveCount);
    if (view.renderer?.goTo) {
      const anchor = liveCount > 1 ? (local - 1) / (liveCount - 1) : 0;
      await view.renderer.goTo({ index: section, anchor });
    }
    if (view.lastLocation?.range?.startContainer) {
      lastVisibleRange = view.lastLocation.range;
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
    if (view.lastLocation?.range?.startContainer) {
      lastVisibleRange = view.lastLocation.range;
    }
    return currentSection !== before;
  }

  function getSearchMatches() {
    return searchMatches.map((match) => ({ ...match }));
  }

  function resolveSearchIndex(cfi) {
    try {
      const resolved = view.resolveNavigation?.(cfi);
      const index = Number(resolved?.index);
      if (Number.isFinite(index) && index >= 0) return Math.floor(index);
    } catch {
      // El CFI puede no resolverse si la sección aún no está disponible.
    }
    return 0;
  }

  async function performSearch(text, options, token) {
    if (destroyed || token !== searchRequestToken) return [];
    try {
      view.clearSearch?.();
    } catch {
      // La limpieza de la búsqueda anterior no debe impedir la nueva.
    }
    epubAnnotations.removeSearchAnnotations({ notify: false });
    searchHighlight = null;
    searchQuery = text;
    searchMatches = [];
    searchIndex = -1;

    let iterator = null;
    try {
      iterator = view.search({
        query: text,
        draw: drawSearchMatch,
        drawOptions: { color: SEARCH_MATCH_COLOR, opacity: SEARCH_MATCH_OPACITY },
        ...(options.matchCase != null ? { matchCase: Boolean(options.matchCase) } : {}),
        ...(options.matchDiacritics != null
          ? { matchDiacritics: Boolean(options.matchDiacritics) }
          : {}),
        ...(options.matchWholeWords != null
          ? { matchWholeWords: Boolean(options.matchWholeWords) }
          : {}),
      });
    } catch (error) {
      console.warn(t("epub.searchFailed"), error);
      return [];
    }

    try {
      if (iterator && typeof iterator[Symbol.asyncIterator] === "function") {
        for await (const result of iterator) {
          if (destroyed || token !== searchRequestToken) return [];
          if (result === "done") break;
          if (!result || typeof result !== "object") continue;
          if (Array.isArray(result.subitems)) {
            for (const item of result.subitems) {
              if (typeof item?.cfi !== "string" || !item.cfi) continue;
              searchMatches.push({
                cfi: item.cfi,
                excerpt: typeof item.excerpt === "string" ? item.excerpt : "",
                index: resolveSearchIndex(item.cfi),
              });
            }
          } else if (typeof result.cfi === "string" && result.cfi) {
            searchMatches.push({
              cfi: result.cfi,
              excerpt: typeof result.excerpt === "string" ? result.excerpt : "",
              index: resolveSearchIndex(result.cfi),
            });
          }
        }
      }
    } catch (error) {
      console.warn(t("epub.searchFailed"), error);
    }

    if (destroyed || token !== searchRequestToken) return [];
    searchIndex = searchMatches.length ? 0 : -1;
    if (searchIndex >= 0) {
      try {
        await view.goTo(searchMatches[0].cfi);
      } catch (error) {
        console.warn(t("epub.searchNavigateFailed"), error);
      }
    }
    return getSearchMatches();
  }

  function searchInBook(query, options = {}) {
    const text = typeof query === "string" ? query.trim() : "";
    const requestToken = ++searchRequestToken;
    if (!text) {
      return Promise.resolve(clearSearch());
    }
    const run = searchTask.then(async () => {
      if (destroyed || requestToken !== searchRequestToken) return getSearchMatches();
      return performSearch(text, options, requestToken);
    });
    searchTask = run.catch(() => {});
    return run;
  }

  function clearSearch() {
    searchRequestToken += 1;
    searchMatches = [];
    searchIndex = -1;
    searchQuery = "";
    searchHighlight = null;
    try {
      epubAnnotations.removeSearchAnnotations({ notify: false });
    } catch {
      // El gestor puede estar ya destruido durante el cierre del documento.
    }
    try {
      view.clearSearch?.();
    } catch {
      // La vista puede no estar inicializada todavía.
    }
    return [];
  }

  async function stepSearch(delta) {
    if (destroyed || !searchMatches.length) return null;
    const count = searchMatches.length;
    let next;
    if (searchIndex < 0) next = delta < 0 ? count - 1 : 0;
    else next = searchIndex + (delta < 0 ? -1 : 1);
    next = ((next % count) + count) % count;
    searchIndex = next;
    const match = searchMatches[next];
    try {
      await view.goTo(match.cfi);
    } catch (error) {
      console.warn(t("epub.searchNavigateFailed"), error);
    }
    return { ...match, index: next };
  }

  function toggleSearchHighlight(tool, color) {
    const normalizedTool = tool === "underline" ? "underline" : "highlight";
    if (!searchMatches.length) return { applied: false, count: 0 };
    if (
      searchHighlight &&
      searchHighlight.tool === normalizedTool &&
      searchHighlight.query === searchQuery
    ) {
      epubAnnotations.removeSearchAnnotations({ notify: false });
      searchHighlight = null;
      return { applied: false, count: 0 };
    }

    const records = searchMatches.map((match) => ({
      source: "search",
      tool: normalizedTool,
      color,
      cfi: match.cfi,
      index: match.index,
      excerpt: match.excerpt,
    }));
    const added = epubAnnotations.addAnnotations(records, { notify: false });
    searchHighlight = added.length ? { tool: normalizedTool, color, query: searchQuery } : null;
    try {
      view.clearSearch?.();
    } catch {
      // Los contornos nativos ya no son necesarios si hay anotaciones de búsqueda.
    }
    return { applied: Boolean(searchHighlight), count: added.length };
  }

  function getSearchState() {
    return {
      query: searchQuery,
      matches: getSearchMatches(),
      currentIndex: searchIndex,
      highlight: searchHighlight ? { ...searchHighlight } : null,
    };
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
      changeFontSize(fontSize + 10, { notify: true });
    },
    zoomOut: () => {
      changeFontSize(fontSize - 10, { notify: true });
    },
    getFontSize: () => fontSize,
    setFontSize: (value) => changeFontSize(value, { notify: false }),

    // Rotation is not meaningful for reflowable EPUB; no-op.
    rotateLeft: () => {},
    rotateRight: () => {},
    flip: () => {},
    getCurrentRotation: () => 0,

    getCurrentPage: () => getCurrentPageNow(),
    getVisibleRange: () => {
      for (const range of [lastVisibleRange, view.lastLocation?.range]) {
        if (!range?.startContainer || !range?.endContainer) continue;
        if (
          range.startContainer.isConnected === false ||
          range.endContainer.isConnected === false
        ) {
          continue;
        }
        return range;
      }
      return null;
    },
    getCurrentSection: () => currentSection,
    getTotalSections: () => totalSections,
    getSectionPageCount: (index) =>
      getPageIndex().resolved[clamp(Math.round(Number(index) || 0), 0, totalSections - 1)] ?? 1,
    getSectionStartPage: (index) =>
      getPageIndex().starts[clamp(Math.round(Number(index) || 0), 0, totalSections - 1)] ?? 1,
    getPageLocation: (page) => {
      const target = resolvePageTarget(page);
      return { ...target, sectionPage: target.localPage };
    },
    getNarrationLabel: () =>
      totalSections > 1
        ? t("tts.sectionPage", { page: currentSection + 1, total: totalSections })
        : t("tts.sectionCurrent"),

    getPdfDoc: () => null,
    getPdfUrl: () => null,
    isLoaded: () => !destroyed,
    runOCR: async () => ({ repaired: false, reason: "not-pdf" }),

    getBook: () => view.book,
    getView: () => view,
    goTo: (target) => view.goTo(target),
    getCfi: () => view.lastLocation?.cfi ?? null,

    search: searchInBook,
    clearSearch,
    searchNext: () => stepSearch(1),
    searchPrev: () => stepSearch(-1),
    getSearchState,
    getSearchMatches,
    highlightSearchMatches: ({ color } = {}) =>
      toggleSearchHighlight("highlight", color || "#ffff00"),
    underlineSearchMatches: ({ color } = {}) =>
      toggleSearchHighlight("underline", color || "#000000"),

    getAnnotations: () => epubAnnotations.getAnnotations(),
    deleteAnnotation: (target) => epubAnnotations.removeAnnotation(target),
    goToAnnotation: (target) => epubAnnotations.goToAnnotation(target),
    destroy: () => {
      destroyed = true;
      searchRequestToken += 1;
      searchMatches = [];
      searchIndex = -1;
      searchHighlight = null;
      if (measurementTimer != null) clearTimeout(measurementTimer);
      if (settleTimer != null) clearTimeout(settleTimer);
      if (resizeTimer != null) clearTimeout(resizeTimer);
      measurementTimer = null;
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

function normalizeFontSize(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 100;
  const stepped = Math.round(numeric / 10) * 10;
  return Math.min(Math.max(stepped, 50), 300);
}

function clamp(n, min, max) {
  return Math.min(Math.max(n, min), max);
}
