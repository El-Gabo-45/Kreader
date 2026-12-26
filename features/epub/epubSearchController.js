/**
 * Búsqueda dentro de libros EPUB: recorre resultados del paginador, navega
 * entre coincidencias y las convierte en anotaciones temporales.
 */

import { t } from "../../shared/i18n/index.js";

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

export function createEpubSearchController({ view, annotations, isDestroyed = () => false }) {
  let searchMatches = [];
  let searchIndex = -1;
  let searchQuery = "";
  let searchHighlight = null;
  let searchRequestToken = 0;
  let searchTask = Promise.resolve();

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
    if (isDestroyed() || token !== searchRequestToken) return [];
    try {
      view.clearSearch?.();
    } catch {
      // La limpieza de la búsqueda anterior no debe impedir la nueva.
    }
    annotations.removeSearchAnnotations({ notify: false });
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
          if (isDestroyed() || token !== searchRequestToken) return [];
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

    if (isDestroyed() || token !== searchRequestToken) return [];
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
      if (isDestroyed() || requestToken !== searchRequestToken) return getSearchMatches();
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
      annotations.removeSearchAnnotations({ notify: false });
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
    if (isDestroyed() || !searchMatches.length) return null;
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
      annotations.removeSearchAnnotations({ notify: false });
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
    const added = annotations.addAnnotations(records, { notify: false });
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

  function cancel() {
    searchRequestToken += 1;
    searchMatches = [];
    searchIndex = -1;
    searchHighlight = null;
  }

  return {
    searchInBook,
    clearSearch,
    stepSearch,
    getSearchState,
    getSearchMatches,
    highlightSearchMatches: ({ color } = {}) =>
      toggleSearchHighlight("highlight", color || "#ffff00"),
    underlineSearchMatches: ({ color } = {}) =>
      toggleSearchHighlight("underline", color || "#000000"),
    cancel,
  };
}
