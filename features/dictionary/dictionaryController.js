/**
 * Controlador de la interfaz de diccionarios: panel de consulta, importación
 * de archivos, lista de diccionarios instalados y renderizado seguro de
 * definiciones (siempre con textContent, sin inyectar HTML de los diccionarios).
 */

import { applyIcons } from "../../shared/dom/iconLoader.js";
import { createDictionaryManagement } from "./dictionaryManagement.js";
import { createDictionaryFloatingPopup } from "./dictionaryFloatingPopup.js";
import { createDictionaryResultRenderer } from "./dictionaryResultRenderer.js";
import { onLocaleChanged, t, tCount } from "../../shared/i18n/index.js";

const DEBOUNCE_MS = 180;

export function createDictionaryController({
  service,
  root,
  toggleButton = document.querySelector(".toolbar__button--dictionary"),
  fileInput = null,
  confirmAction = (message) => window.confirm(message),
  onSpeak = null,
} = {}) {
  if (!service || !root) {
    throw new Error(t("dictionary.needContainer"));
  }

  const byId = (id) => root.querySelector(`#${id}`);
  const elements = {
    summary: byId("dictionary-summary"),
    importButton: byId("dictionary-import-btn"),
    fileInput:
      fileInput ||
      byId("dictionary-file-input") ||
      document.getElementById("dictionary-file-input"),
    close: byId("dictionary-close"),
    searchForm: byId("dictionary-search-form"),
    searchInput: byId("dictionary-search-input"),
    listen: byId("dictionary-listen-btn"),
    status: byId("dictionary-status"),
    results: byId("dictionary-results"),
    installed: byId("dictionary-installed"),
  };

  const state = {
    open: false,
    dictionaries: [],
    query: "",
    result: null,
    notice: null,
    importing: false,
    searching: false,
  };

  let lookupSeq = 0;
  let debounceTimer = null;
  let resolvedLookup = null;

  function refreshIcons() {
    try {
      Promise.resolve(applyIcons(root)).catch(() => {});
    } catch {
      // Los iconos son decorativos.
    }
  }

  function speakableQuery() {
    if (elements.searchInput) return String(elements.searchInput.value || "").trim();
    const resultQuery = typeof state.result?.query === "string" ? state.result.query : "";
    return String(state.query || resultQuery || "").trim();
  }

  function speakQuery(text = speakableQuery()) {
    const normalized = String(text ?? "").trim();
    if (!normalized || typeof onSpeak !== "function") return false;
    try {
      onSpeak(normalized);
      return true;
    } catch (error) {
      console.warn(t("dictionary.readQueryError"), error);
      return false;
    }
  }

  function renderListenUi() {
    const button = elements.listen;
    if (!button) return;
    const available = typeof onSpeak === "function";
    button.hidden = !available;
    if (!available) {
      button.disabled = true;
      return;
    }
    const query = speakableQuery();
    button.disabled = !query;
    button.title = query
      ? t("dictionary.listenQueryAria", { query })
      : t("dictionary.typeWordToListen");
    button.setAttribute(
      "aria-label",
      query ? t("dictionary.listenQueryAria", { query }) : t("dictionary.listenQuery"),
    );
  }

  const resultView = createDictionaryResultRenderer({
    elements,
    refreshIcons,
    renderListenUi,
  });
  const { renderIdle, renderLoading, renderLookupResult } = resultView;

  const floating = createDictionaryFloatingPopup({
    service,
    onSpeak,
    speakQuery,
    refreshIcons,
    resultView,
  });

  function setNotice(type, text) {
    state.notice = text ? { type: type || "info", text: String(text) } : null;
    renderNotice();
  }

  function renderNotice() {
    const node = elements.status;
    if (!node) return;
    if (!state.notice) {
      node.hidden = true;
      node.textContent = "";
      delete node.dataset.state;
      return;
    }
    node.hidden = false;
    node.dataset.state = state.notice.type;
    node.textContent = state.notice.text;
  }

  function renderSummary() {
    if (!elements.summary) return;
    const total = state.dictionaries.length;
    if (total === 0) {
      elements.summary.textContent = t("dictionary.noInstalled");
      return;
    }
    const active = state.dictionaries.filter((meta) => meta.enabled !== false).length;
    const entries = state.dictionaries.reduce(
      (sum, meta) => sum + (Number(meta.entryCount) || 0),
      0,
    );
    elements.summary.textContent = t("dictionary.installedSummary", {
      dictionaries: tCount("dictionary.dictionaryCount", total),
      entries: tCount("dictionary.entryCount", entries),
      active,
      activeLabel: tCount("dictionary.active", active),
    });
  }

  const management = createDictionaryManagement({
    service,
    elements,
    state,
    confirmAction,
    refreshIcons,
    setNotice,
    renderSummary,
    renderIdle,
    lookup,
  });
  const {
    renderInstalled,
    updateImportUi,
    refreshDictionaries,
    importFiles,
    handleFileInputChange,
    toggleDictionary,
    removeDictionary,
  } = management;

  async function resolveLookup(text) {
    const raw = String(text ?? "");
    resolvedLookup = null;
    const result = await service.lookup(raw);
    resolvedLookup = { raw, result };
    return result;
  }

  async function lookupPopup(text, options = {}) {
    const raw = String(text ?? "");
    const query = raw.trim();
    let precomputed = null;
    if (resolvedLookup) {
      const result = resolvedLookup.result;
      if (
        resolvedLookup.raw === raw ||
        resolvedLookup.raw?.trim() === query ||
        result?.matchedQuery === query ||
        result?.query === query
      ) {
        precomputed = result;
      }
    }
    resolvedLookup = null;
    const nextOptions = precomputed ? { ...options, precomputed } : options;
    return floating.lookupPopup(text, nextOptions);
  }

  async function lookup(text, { open: shouldOpen = true, focus = false } = {}) {
    if (shouldOpen) await open({ focus: false });
    const raw = String(text ?? "");
    if (elements.searchInput && elements.searchInput.value !== raw) {
      elements.searchInput.value = raw;
    }
    state.query = raw.trim();
    const seq = ++lookupSeq;
    setNotice(null);
    renderListenUi();

    if (!state.query) {
      state.result = null;
      state.searching = false;
      renderIdle();
      if (focus) elements.searchInput?.focus?.();
      return null;
    }

    state.searching = true;
    renderLoading(state.query);
    try {
      const result = await service.lookup(raw);
      if (seq !== lookupSeq) return result;
      state.searching = false;
      state.result = result;
      renderLookupResult(result);
      return result;
    } catch (error) {
      if (seq !== lookupSeq) return null;
      state.searching = false;
      state.result = null;
      console.error(t("dictionary.lookupFailed"), error);
      setNotice(
        "error",
        t("dictionary.lookupFailedDetail", {
          detail: error?.message || t("dictionary.unknownError"),
        }),
      );
      renderIdle();
      renderListenUi();
      return null;
    }
  }

  async function open({ query: initialQuery = null, focus = true } = {}) {
    if (!state.open) {
      state.open = true;
      root.hidden = false;
      toggleButton?.setAttribute("aria-expanded", "true");
      toggleButton?.classList.add("toolbar__button--active");
      await refreshDictionaries();
      if (!state.query) renderIdle();
    }
    if (initialQuery != null) {
      if (elements.searchInput) elements.searchInput.value = String(initialQuery);
      return lookup(initialQuery, { open: false, focus: false });
    }
    if (focus) elements.searchInput?.focus?.();
    return state.result;
  }

  function close() {
    if (!state.open) return;
    state.open = false;
    root.hidden = true;
    toggleButton?.setAttribute("aria-expanded", "false");
    toggleButton?.classList.remove("toolbar__button--active");
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }

  function toggle() {
    if (state.open) close();
    else void open();
  }

  function onSearchInput() {
    renderListenUi();
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      void lookup(elements.searchInput?.value || "", { open: false });
    }, DEBOUNCE_MS);
  }

  function onSearchSubmit(event) {
    event.preventDefault();
    clearTimeout(debounceTimer);
    debounceTimer = null;
    void lookup(elements.searchInput?.value || "", { open: false });
  }

  function onDocumentPointerDown(event) {
    if (!floating.isOpen()) return;
    if (floating.contains(event.target)) return;
    floating.hide();
  }

  function onDocumentKeyDown(event) {
    if (event.key === "Escape") {
      if (floating.isOpen()) {
        floating.hide();
        return;
      }
      if (state.open) close();
    }
  }

  function onListenClick() {
    speakQuery();
  }

  toggleButton?.addEventListener("click", toggle);
  elements.close?.addEventListener("click", close);
  elements.importButton?.addEventListener("click", () => elements.fileInput?.click());
  elements.fileInput?.addEventListener("change", (event) => void handleFileInputChange(event));
  elements.listen?.addEventListener("click", onListenClick);
  elements.searchForm?.addEventListener("submit", onSearchSubmit);
  elements.searchInput?.addEventListener("input", onSearchInput);
  document.addEventListener("keydown", onDocumentKeyDown);
  document.addEventListener("pointerdown", onDocumentPointerDown, true);

  function refreshLocale() {
    renderSummary();
    renderInstalled();
    renderListenUi();
    updateImportUi();
    floating.refreshLabels();
    if (state.open) {
      if (state.result) renderLookupResult(state.result);
      else renderIdle();
    } else {
      renderIdle();
    }
  }

  const unsubscribeLocale = onLocaleChanged(refreshLocale);

  renderNotice();
  renderSummary();
  renderInstalled();
  renderListenUi();
  renderIdle();
  void refreshDictionaries();
  updateImportUi();

  return {
    open,
    close,
    toggle,
    lookup,
    resolveLookup,
    lookupPopup,
    importFiles,
    refreshDictionaries,
    toggleDictionary,
    removeDictionary,
    refreshIcons,
    getState: () => ({
      open: state.open,
      dictionaries: [...state.dictionaries],
      query: state.query,
      result: state.result,
      notice: state.notice,
      importing: state.importing,
      searching: state.searching,
    }),
    destroy() {
      unsubscribeLocale?.();
      clearTimeout(debounceTimer);
      debounceTimer = null;
      toggleButton?.removeEventListener("click", toggle);
      elements.close?.removeEventListener("click", close);
      elements.listen?.removeEventListener("click", onListenClick);
      document.removeEventListener("keydown", onDocumentKeyDown);
      document.removeEventListener("pointerdown", onDocumentPointerDown, true);
      floating.destroy();
    },
  };
}
