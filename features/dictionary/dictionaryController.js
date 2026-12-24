/**
 * Controlador de la interfaz de diccionarios: panel de consulta, importación
 * de archivos, lista de diccionarios instalados y renderizado seguro de
 * definiciones (siempre con textContent, sin inyectar HTML de los diccionarios).
 */

import { applyIcons } from "../../shared/dom/iconLoader.js";
import { getFormatLabel } from "./dictionaryModel.js";
import { onLocaleChanged, t, tCount } from "../../shared/i18n/index.js";

const DEBOUNCE_MS = 180;

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function el(tag, className = "", text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null && text !== undefined) node.textContent = text;
  return node;
}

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

  function describeLanguages(meta) {
    if (!meta?.sourceLanguage || !meta?.targetLanguage) return "";
    if (meta.sourceLanguage === meta.targetLanguage) return meta.sourceLanguage;
    return `${meta.sourceLanguage} → ${meta.targetLanguage}`;
  }

  function renderInstalled() {
    const container = elements.installed;
    if (!container) return;
    container.replaceChildren();

    if (state.dictionaries.length === 0) {
      container.append(el("p", "dictionary-installed__empty", t("dictionary.installedEmpty")));
      return;
    }

    for (const meta of state.dictionaries) {
      const item = el("article", "dictionary-installed__item");
      item.setAttribute("role", "listitem");
      item.dataset.dictionaryId = meta.id;
      if (meta.enabled === false) item.classList.add("dictionary-installed__item--disabled");

      const top = el("div", "dictionary-installed__row");
      const name = el(
        "h3",
        "dictionary-installed__name",
        meta.title || t("dictionary.defaultTitle"),
      );
      name.title = meta.title || t("dictionary.defaultTitle");
      top.append(name, el("span", "dictionary-installed__format", getFormatLabel(meta.format)));
      item.append(top);

      const details = [tCount("dictionary.entryCount", Number(meta.entryCount) || 0)];
      if (Number(meta.kanjiCount) > 0) details.push(`${meta.kanjiCount} kanji`);
      const languages = describeLanguages(meta);
      if (languages) details.push(languages);
      item.append(el("p", "dictionary-installed__meta", details.join(" · ")));

      if (meta.author) {
        item.append(el("p", "dictionary-installed__author", meta.author));
      }

      const actions = el("div", "dictionary-installed__actions");
      const toggle = el(
        "button",
        "dictionary-installed__action dictionary-installed__toggle",
        meta.enabled === false ? t("dictionary.activate") : t("dictionary.deactivate"),
      );
      toggle.type = "button";
      toggle.setAttribute("aria-pressed", String(meta.enabled !== false));
      toggle.setAttribute(
        "aria-label",
        t(meta.enabled === false ? "dictionary.enable" : "dictionary.disable", {
          title: meta.title || t("dictionary.defaultTitleLower"),
        }),
      );
      toggle.disabled = state.importing;
      toggle.addEventListener("click", () => void toggleDictionary(meta.id));

      const remove = el(
        "button",
        "dictionary-installed__action dictionary-installed__remove",
        t("dictionary.removeShort"),
      );
      remove.type = "button";
      remove.setAttribute(
        "aria-label",
        t("dictionary.remove", { title: meta.title || t("dictionary.defaultTitleLower") }),
      );
      remove.disabled = state.importing;
      remove.addEventListener("click", () => void removeDictionary(meta.id));

      actions.append(toggle, remove);
      item.append(actions);
      container.append(item);
    }
    refreshIcons();
  }

  function updateImportUi() {
    const button = elements.importButton;
    if (button) {
      button.disabled = state.importing;
      button.setAttribute("aria-busy", String(state.importing));
    }
    if (elements.searchInput) elements.searchInput.disabled = state.importing;
  }

  function emptyState(title, text, extra = null) {
    const box = el("div", "dictionary-empty");
    const icon = el("span", "dictionary-empty__icon");
    icon.dataset.icon = "dictionary";
    icon.setAttribute("aria-hidden", "true");
    box.append(
      icon,
      el("h2", "dictionary-empty__title", title),
      el("p", "dictionary-empty__text", text),
    );
    if (extra) box.append(el("p", "dictionary-empty__hint", extra));
    return box;
  }

  function renderIdle() {
    const container = elements.results;
    if (!container) return;
    container.replaceChildren(
      emptyState(
        t("dictionary.promptTitle"),
        t("dictionary.promptText"),
        t("dictionary.formatsHint"),
      ),
    );
    renderListenUi();
    refreshIcons();
  }

  function renderLoading(text) {
    const container = elements.results;
    if (!container) return;
    container.replaceChildren(
      el("p", "dictionary-results__status", t("dictionary.searching", { text })),
    );
  }

  function formatMatchSummary(result) {
    const shown = result.matchedQuery || result.query;
    const searched = result.query;
    if (shown && searched && shown !== searched) {
      return tCount("dictionary.matchesWithQuery", result.total, {
        shown,
        searched,
      });
    }
    return tCount("dictionary.matchesBase", result.total, { shown });
  }

  function tagTitle(tag, tagMeta) {
    const notes = tagMeta?.[tag]?.notes;
    return typeof notes === "string" && notes ? notes : undefined;
  }

  function renderEntry(entry, tagMeta) {
    const article = el("article", "dictionary-entry");
    article.dataset.dictionaryId = entry.dictionaryId;
    article.dataset.entryId = entry.id;

    const head = el("header", "dictionary-entry__head");
    head.append(el("h3", "dictionary-entry__term", entry.term));
    if (entry.reading) head.append(el("span", "dictionary-entry__reading", entry.reading));
    article.append(head);

    const source = t("dictionary.entrySource", {
      title: entry.dictionaryTitle || t("dictionary.defaultTitle"),
      format: getFormatLabel(entry.dictionaryFormat),
    });
    article.append(el("p", "dictionary-entry__source", source));

    const definitions = el("div", "dictionary-entry__definitions");
    for (const definition of entry.definitions || []) {
      definitions.append(el("p", "dictionary-entry__definition", definition));
    }
    article.append(definitions);

    const meta = el("div", "dictionary-entry__meta");
    if (entry.frequency) {
      meta.append(
        el(
          "span",
          "dictionary-entry__meta-item",
          t("dictionary.frequency", { value: entry.frequency }),
        ),
      );
    }
    if (entry.pitch) {
      meta.append(
        el("span", "dictionary-entry__meta-item", t("dictionary.accent", { value: entry.pitch })),
      );
    }
    if (entry.ipa) {
      meta.append(
        el("span", "dictionary-entry__meta-item", t("dictionary.ipa", { value: entry.ipa })),
      );
    }
    const tags = Array.from(
      new Set([...(entry.definitionTags || []), ...(entry.tags || [])].filter(Boolean)),
    );
    if (tags.length) {
      const tagList = el("div", "dictionary-entry__tags");
      for (const tag of tags) {
        const chip = el("span", "dictionary-entry__tag", tag);
        const title = tagTitle(tag, entry.tagMeta || tagMeta);
        if (title) chip.title = title;
        tagList.append(chip);
      }
      meta.append(tagList);
    }
    if (meta.childElementCount > 0) article.append(meta);
    return article;
  }

  function renderKanji(kanjiList, tagMeta) {
    const section = el("section", "dictionary-kanji");
    section.append(el("h3", "dictionary-kanji__title", "Kanji"));
    const list = el("div", "dictionary-kanji__list");

    for (const kanji of kanjiList) {
      const item = el("article", "dictionary-kanji__item");
      const head = el("div", "dictionary-kanji__head");
      head.append(el("span", "dictionary-kanji__char", kanji.character));
      const readings = [];
      if (kanji.onyomi?.length)
        readings.push(t("dictionary.on", { value: kanji.onyomi.join("、") }));
      if (kanji.kunyomi?.length)
        readings.push(t("dictionary.kun", { value: kanji.kunyomi.join("、") }));
      if (readings.length) {
        head.append(el("span", "dictionary-kanji__readings", readings.join(" · ")));
      }
      item.append(head);
      if (kanji.meanings?.length) {
        item.append(el("p", "dictionary-kanji__meanings", kanji.meanings.join("; ")));
      }
      const metaBits = [];
      if (kanji.frequency) metaBits.push(t("dictionary.frequency", { value: kanji.frequency }));
      if (kanji.tags?.length) metaBits.push(kanji.tags.join(" · "));
      metaBits.push(kanji.dictionaryTitle || t("dictionary.defaultTitle"));
      item.append(el("p", "dictionary-kanji__meta", metaBits.filter(Boolean).join(" · ")));
      if (kanji.tags?.length) {
        const tagList = el("div", "dictionary-entry__tags");
        for (const tag of kanji.tags) {
          const chip = el("span", "dictionary-entry__tag", tag);
          const title = tagTitle(tag, kanji.tagMeta || tagMeta);
          if (title) chip.title = title;
          tagList.append(chip);
        }
        item.append(tagList);
      }
      list.append(item);
    }

    section.append(list);
    return section;
  }

  function renderLookupResult(result) {
    renderListenUi();
    const container = elements.results;
    if (!container) return;
    container.replaceChildren();
    if (!result) {
      renderIdle();
      return;
    }

    const hasEntries = (result.results?.length || 0) > 0;
    const hasKanji = (result.kanji?.length || 0) > 0;

    if (!hasEntries && !hasKanji) {
      if (!result.dictionaryCount) {
        container.append(
          emptyState(
            t("dictionary.noActive"),
            t("dictionary.noActiveText"),
            t("dictionary.formatsHint"),
          ),
        );
      } else {
        container.append(
          emptyState(
            t("dictionary.noResults", { query: result.query }),
            t("dictionary.noResultsHint"),
            tCount("dictionary.searchedCount", result.dictionaryCount),
          ),
        );
      }
      refreshIcons();
      return;
    }

    container.append(el("p", "dictionary-results__summary", formatMatchSummary(result)));

    if (hasEntries) {
      const list = el("div", "dictionary-results__list");
      for (const entry of result.results) {
        list.append(renderEntry(entry));
      }
      container.append(list);
    }

    if (hasKanji) {
      container.append(renderKanji(result.kanji, result.tagMeta));
    }
    refreshIcons();
  }

  async function refreshDictionaries() {
    try {
      state.dictionaries = await service.listDictionaries();
    } catch (error) {
      console.error(t("dictionary.loadError"), error);
      setNotice("error", t("dictionary.loadInstalledError"));
    }
    renderSummary();
    renderInstalled();
    return state.dictionaries;
  }

  let floatingPopup = null;
  let floatingSeq = 0;
  let floatingTerm = "";

  function renderFloatingListenUi(query = floatingTerm) {
    if (!floatingPopup) return;
    const button = floatingPopup.querySelector(".dictionary-float__listen");
    if (!button) return;
    const available = typeof onSpeak === "function";
    button.hidden = !available;
    if (!available) {
      button.disabled = true;
      return;
    }
    const term = String(query ?? "").trim();
    button.disabled = !term;
    button.title = term ? t("dictionary.listenTermAria", { term }) : t("dictionary.noTextToListen");
    button.setAttribute(
      "aria-label",
      term ? t("dictionary.listenTermTitle", { term }) : t("dictionary.listenQueryTitle"),
    );
  }

  function ensureFloatingPopup() {
    if (floatingPopup && floatingPopup.isConnected) return floatingPopup;
    const root = document.createElement("div");
    root.className = "dictionary-float";
    root.setAttribute("role", "dialog");
    root.setAttribute("aria-label", t("dictionary.definition"));
    root.hidden = true;
    root.innerHTML = `
      <div class="dictionary-float__header">
        <span class="dictionary-float__title">${escapeHtml(t("dictionary.title"))}</span>
        <div class="dictionary-float__actions">
          <button type="button" class="dictionary-float__listen" aria-label="${escapeHtml(t("dictionary.listenQueryTitle"))}" title="${escapeHtml(t("dictionary.listenQueryTitle"))}" hidden>
            <span class="dictionary-float__icon" data-icon="listen" aria-hidden="true"></span>
            <span class="dictionary-float__listen-label">${escapeHtml(t("dictionary.listenShort"))}</span>
          </button>
          <button type="button" class="dictionary-float__close" aria-label="${escapeHtml(t("dictionary.closeDefinition"))}" title="${escapeHtml(t("dictionary.closeDefinition"))}">
            <span class="dictionary-float__icon" data-icon="close" aria-hidden="true"></span>
          </button>
        </div>
      </div>
      <div class="dictionary-float__body"></div>
    `;
    root.querySelector(".dictionary-float__close")?.addEventListener("click", hideFloatingPopup);
    root.querySelector(".dictionary-float__listen")?.addEventListener("click", () => {
      speakQuery(floatingTerm);
    });
    document.body.appendChild(root);
    floatingPopup = root;
    try {
      Promise.resolve(applyIcons(root)).catch(() => {});
    } catch {
      // Los iconos del popup son decorativos.
    }
    renderFloatingListenUi();
    return root;
  }

  function positionFloatingPopup(anchorRect) {
    const popup = ensureFloatingPopup();
    const margin = 8;
    const gap = 10;
    const vw = window.innerWidth || 1024;
    const vh = window.innerHeight || 768;
    popup.style.visibility = "hidden";
    popup.hidden = false;
    popup.style.display = "block";
    const rect = popup.getBoundingClientRect();
    const width = rect.width || 320;
    const height = rect.height || 120;
    const anchor = anchorRect && typeof anchorRect === "object" ? anchorRect : null;
    let left = anchor
      ? anchor.left + (anchor.right - anchor.left) / 2 - width / 2
      : (vw - width) / 2;
    left = Math.max(margin, Math.min(left, vw - width - margin));
    let top = anchor ? anchor.bottom + gap : (vh - height) / 2;
    if (anchor && top + height > vh - margin && anchor.top - gap - height >= margin) {
      top = anchor.top - gap - height;
    }
    top = Math.max(margin, Math.min(top, vh - height - margin));
    popup.style.left = `${Math.round(left)}px`;
    popup.style.top = `${Math.round(top)}px`;
    popup.style.visibility = "";
  }

  function hideFloatingPopup() {
    if (!floatingPopup) return;
    floatingPopup.hidden = true;
    floatingPopup.style.display = "none";
  }

  function renderFloatingResult(result, anchorRect) {
    floatingTerm = String(floatingTerm || result?.query || "").trim();
    const popup = ensureFloatingPopup();
    renderFloatingListenUi(floatingTerm);
    const body = popup.querySelector(".dictionary-float__body");
    if (!body) return;
    body.replaceChildren();
    if (!result) {
      body.append(emptyState(t("dictionary.noQuery"), t("dictionary.selectWord")));
    } else {
      const hasEntries = (result.results?.length || 0) > 0;
      const hasKanji = (result.kanji?.length || 0) > 0;
      if (!hasEntries && !hasKanji) {
        body.append(
          emptyState(
            t("dictionary.noResultsShort", { query: result.query }),
            t("dictionary.tryAnotherWord"),
          ),
        );
      } else {
        body.append(el("p", "dictionary-results__summary", formatMatchSummary(result)));
        if (hasEntries) {
          const list = el("div", "dictionary-results__list");
          for (const entry of result.results) list.append(renderEntry(entry));
          body.append(list);
        }
        if (hasKanji) body.append(renderKanji(result.kanji, result.tagMeta));
      }
    }
    refreshIcons();
    positionFloatingPopup(anchorRect);
  }

  function showFloatingLoading(query, anchorRect) {
    floatingTerm = String(query ?? "").trim();
    const popup = ensureFloatingPopup();
    renderFloatingListenUi(floatingTerm);
    const body = popup.querySelector(".dictionary-float__body");
    if (!body) return;
    body.replaceChildren();
    const loading = el("div", "dictionary-results__status");
    loading.append(el("p", "dictionary-results__status-title", t("dictionary.busy", { query })));
    body.append(loading);
    positionFloatingPopup(anchorRect);
  }

  async function lookupPopup(text, { anchorRect = null } = {}) {
    const raw = String(text ?? "");
    const query = raw.trim();
    const seq = ++floatingSeq;
    if (!query) {
      hideFloatingPopup();
      return null;
    }
    showFloatingLoading(query, anchorRect);
    try {
      const result = await service.lookup(raw);
      if (seq !== floatingSeq) return result;
      renderFloatingResult(result, anchorRect);
      return result;
    } catch (error) {
      if (seq !== floatingSeq) return null;
      const popup = ensureFloatingPopup();
      const body = popup.querySelector(".dictionary-float__body");
      if (body) {
        body.replaceChildren();
        body.append(
          emptyState(t("dictionary.lookupFailed"), error?.message || t("dictionary.unknownError")),
        );
      }
      positionFloatingPopup(anchorRect);
      return null;
    }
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

  async function importFiles(files) {
    const list = Array.from(files || []).filter(Boolean);
    if (list.length === 0 || state.importing) return null;
    state.importing = true;
    updateImportUi();
    renderInstalled();
    setNotice("info", t("dictionary.analyzing"));
    try {
      const imported = await service.importFiles(list, {
        onProgress: (progress) => {
          if (progress?.phase === "parse") {
            setNotice("info", t("dictionary.analyzing"));
          } else if (progress?.phase === "import") {
            setNotice(
              "info",
              t("dictionary.importing", {
                title: progress.title || t("dictionary.defaultTitleLower"),
              }),
            );
          }
        },
      });
      await refreshDictionaries();
      if (imported.length === 1) {
        const [meta] = imported;
        setNotice(
          "success",
          t("dictionary.importedOne", {
            title: meta.title,
            entries: tCount("dictionary.entryCount", Number(meta.entryCount) || 0),
          }),
        );
      } else {
        setNotice(
          "success",
          t("dictionary.importedMany", {
            count: imported.length,
            titles: imported
              .map((meta) => t("library.quotedName", { name: meta.title }))
              .join(", "),
          }),
        );
      }
      if (state.query) await lookup(state.query, { open: false });
      else renderIdle();
      return imported;
    } catch (error) {
      console.error(t("dictionary.importFailed"), error);
      setNotice("error", error?.message || t("dictionary.importFailedShort"));
      return null;
    } finally {
      state.importing = false;
      updateImportUi();
      renderInstalled();
    }
  }

  async function handleFileInputChange(event) {
    const files = Array.from(event?.target?.files || []);
    if (!files.length) return;
    await importFiles(files);
    if (event.target) event.target.value = "";
  }

  async function toggleDictionary(id) {
    const meta = state.dictionaries.find((item) => item.id === id);
    if (!meta) return null;
    try {
      const updated = await service.setDictionaryEnabled(id, meta.enabled === false);
      await refreshDictionaries();
      if (state.query) await lookup(state.query, { open: false });
      setNotice(
        "info",
        t(updated.enabled ? "dictionary.enabledNotice" : "dictionary.disabledNotice", {
          title: updated.title,
        }),
      );
      return updated;
    } catch (error) {
      console.error(t("dictionary.updateFailed"), error);
      setNotice("error", error?.message || t("dictionary.updateFailedShort"));
      return null;
    }
  }

  async function removeDictionary(id) {
    const meta = state.dictionaries.find((item) => item.id === id);
    if (!meta) return false;
    const accepted = confirmAction(t("dictionary.confirmRemove", { title: meta.title }));
    if (!accepted) return false;
    try {
      await service.removeDictionary(id);
      await refreshDictionaries();
      if (state.query) await lookup(state.query, { open: false });
      setNotice("info", t("dictionary.removed", { title: meta.title }));
      return true;
    } catch (error) {
      console.error(t("dictionary.removeFailed"), error);
      setNotice("error", error?.message || t("dictionary.removeFailedShort"));
      return false;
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
    if (!floatingPopup || floatingPopup.hidden) return;
    if (floatingPopup.contains(event.target)) return;
    hideFloatingPopup();
  }

  function onDocumentKeyDown(event) {
    if (event.key === "Escape") {
      if (floatingPopup && !floatingPopup.hidden) {
        hideFloatingPopup();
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

  function refreshFloatingLabels() {
    if (!floatingPopup) return;
    floatingPopup.setAttribute("aria-label", t("dictionary.definition"));
    const title = floatingPopup.querySelector(".dictionary-float__title");
    if (title) title.textContent = t("dictionary.title");
    const label = floatingPopup.querySelector(".dictionary-float__listen-label");
    if (label) label.textContent = t("dictionary.listenShort");
    const close = floatingPopup.querySelector(".dictionary-float__close");
    if (close) {
      close.setAttribute("aria-label", t("dictionary.closeDefinition"));
      close.title = t("dictionary.closeDefinition");
    }
    renderFloatingListenUi(floatingTerm);
  }

  function refreshLocale() {
    renderSummary();
    renderInstalled();
    renderListenUi();
    updateImportUi();
    refreshFloatingLabels();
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
      hideFloatingPopup();
      floatingPopup?.remove?.();
      floatingPopup = null;
    },
  };
}
