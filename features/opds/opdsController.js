/**
 * Controlador de la interfaz OPDS dentro de la biblioteca: gestión de
 * catálogos guardados, navegación por subcatálogos y descarga/importación
 * de libros a la biblioteca local.
 */

import { applyIcons } from "../../shared/dom/iconLoader.js";
import { deriveCatalogName, normalizeCatalogUrl } from "./opdsModel.js";
import { loadOpdsCatalogs, saveOpdsCatalogs } from "./opdsStore.js";

function el(tag, className = "", text = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== null && text !== undefined) node.textContent = text;
  return node;
}

function getDefaultStorage() {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

let fallbackIdCounter = 0;

function defaultCreateId() {
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) return `opds_${uuid.slice(0, 8)}`;
  fallbackIdCounter += 1;
  return `opds_${Date.now().toString(36)}${fallbackIdCounter.toString(36)}`;
}

export function createOpdsController({
  root,
  toggleButton = document.getElementById("library-opds-btn"),
  service,
  storage = getDefaultStorage(),
  onImported = null,
  now = () => Date.now(),
  createId = defaultCreateId,
  confirmAction = (message) => window.confirm(message),
} = {}) {
  if (!root || !service) {
    throw new Error("La vista OPDS necesita un contenedor y un servicio");
  }

  const byId = (id) => root.querySelector(`#${id}`) || document.getElementById(id);
  const elements = {
    form: byId("opds-catalog-form"),
    nameInput: byId("opds-catalog-name"),
    urlInput: byId("opds-catalog-url"),
    fileBtn: byId("opds-catalog-file-btn"),
    fileInput: byId("opds-catalog-file-input"),
    status: byId("opds-status"),
    catalogs: byId("opds-catalogs"),
    feed: byId("opds-feed"),
    feedTitle: byId("opds-feed-title"),
    feedBack: byId("opds-feed-back"),
    entries: byId("opds-entries"),
    empty: byId("opds-empty"),
    panelClose: byId("opds-panel-close"),
  };

  const state = {
    open: false,
    catalogs: loadOpdsCatalogs(storage),
    currentCatalog: null,
    currentFeed: null,
    history: [],
    loading: false,
    importing: null,
  };

  let destroyed = false;

  function refreshIcons() {
    try {
      Promise.resolve(applyIcons(root)).catch(() => {});
    } catch {
      // Los iconos son decorativos.
    }
  }

  function setStatus(type, text) {
    const node = elements.status;
    if (!node) return;
    if (!text) {
      node.hidden = true;
      node.textContent = "";
      node.dataset.type = "";
      return;
    }
    node.hidden = false;
    node.textContent = text;
    node.dataset.type = type || "info";
  }

  function persistCatalogs(catalogs) {
    state.catalogs = saveOpdsCatalogs(catalogs, storage);
    return state.catalogs;
  }

  function renderCatalogs() {
    const list = elements.catalogs;
    if (!list) return;
    list.replaceChildren();
    if (!state.catalogs.length) {
      list.append(
        el(
          "p",
          "opds-catalogs-empty",
          "Todavía no has añadido catálogos. Pega una URL OPDS o abre un archivo local.",
        ),
      );
      return;
    }
    for (const catalog of state.catalogs) {
      const row = el("article", "opds-catalog");
      row.setAttribute("role", "listitem");
      row.dataset.catalogId = catalog.id;
      const info = el("div", "opds-catalog__info");
      info.append(
        el("h3", "opds-catalog__name", catalog.name),
        el("p", "opds-catalog__url", catalog.url),
      );
      const actions = el("div", "opds-catalog__actions");

      const openButton = el("button", "library-button library-button--small", "Abrir");
      openButton.type = "button";
      openButton.addEventListener("click", () => void openCatalog(catalog));
      const removeButton = el("button", "library-button library-button--small", "Quitar");
      removeButton.type = "button";
      removeButton.addEventListener("click", () => removeCatalog(catalog));
      actions.append(openButton, removeButton);
      row.append(info, actions);
      list.append(row);
    }
  }

  function renderFeed() {
    const feedBox = elements.feed;
    if (!feedBox) return;
    if (!state.currentFeed) {
      feedBox.hidden = true;
      return;
    }
    feedBox.hidden = false;
    if (elements.feedTitle) {
      elements.feedTitle.textContent = state.currentFeed.title || "Catálogo OPDS";
    }
    if (elements.feedBack) {
      elements.feedBack.hidden = state.history.length === 0;
    }
    const list = elements.entries;
    if (!list) return;
    list.replaceChildren();

    const entries = Array.isArray(state.currentFeed.entries) ? state.currentFeed.entries : [];
    if (!entries.length) {
      if (elements.empty) elements.empty.hidden = false;
      return;
    }
    if (elements.empty) elements.empty.hidden = true;

    for (const entry of entries) {
      const card = el("article", "opds-entry");
      card.setAttribute("role", "listitem");
      card.dataset.kind = entry.kind || "other";
      const body = el("div", "opds-entry__body");
      body.append(el("h3", "opds-entry__title", entry.title || "Sin título"));
      if (entry.author) body.append(el("p", "opds-entry__author", entry.author));
      if (entry.summary) body.append(el("p", "opds-entry__summary", entry.summary));
      card.append(body);

      const actions = Array.isArray(entry.navigation) ? entry.navigation : [];
      const acquisitions = Array.isArray(entry.acquisitions) ? entry.acquisitions : [];
      const actionRow = el("div", "opds-entry__actions");

      for (const link of actions) {
        const label = entry.acquisitions?.length ? "Explorar" : "Abrir catálogo";
        const navButton = el("button", "library-button library-button--small", link.title || label);
        navButton.type = "button";
        navButton.addEventListener("click", () => {
          void openFeedUrl(link.href, { pushHistory: true });
        });
        actionRow.append(navButton);
      }

      for (const acquisition of acquisitions) {
        const key = `${entry.id}::${acquisition.href}`;
        const busy = state.importing === key;
        const formatLabel = acquisition.formatLabel || acquisition.format?.toUpperCase() || "";
        const importButton = el(
          "button",
          "library-button library-button--primary library-button--small",
          busy ? "Importando…" : `Importar ${formatLabel}`.trim(),
        );
        importButton.type = "button";
        importButton.disabled = Boolean(state.importing);
        importButton.addEventListener("click", () => {
          void importEntry(entry, acquisition);
        });
        actionRow.append(importButton);
      }

      if (actionRow.childElementCount) {
        card.append(actionRow);
      } else {
        card.append(el("p", "opds-entry__meta", "Sin enlaces de navegación ni descarga."));
      }
      list.append(card);
    }
    refreshIcons();
  }

  function render() {
    renderCatalogs();
    renderFeed();
  }

  function open() {
    if (state.open) return;
    state.open = true;
    root.hidden = false;
    toggleButton?.setAttribute("aria-expanded", "true");
    toggleButton?.classList.add("toolbar__button--active");
    render();
    refreshIcons();
  }

  function close() {
    if (!state.open) return;
    state.open = false;
    root.hidden = true;
    toggleButton?.setAttribute("aria-expanded", "false");
    toggleButton?.classList.remove("toolbar__button--active");
  }

  function toggle() {
    if (state.open) close();
    else open();
  }

  async function loadFeedUrl(url, { pushHistory = true, catalog = null } = {}) {
    if (state.loading || destroyed) return false;
    state.loading = true;
    root.setAttribute("aria-busy", "true");
    setStatus("info", "Cargando catálogo OPDS…");
    try {
      const feed = await service.loadFeed(url);
      if (destroyed) return false;
      if (pushHistory && state.currentFeed) {
        state.history.push({
          feed: state.currentFeed,
          catalog: state.currentCatalog,
        });
      }
      state.currentFeed = feed;
      if (catalog) state.currentCatalog = catalog;
      renderFeed();
      setStatus("", "");
      return true;
    } catch (error) {
      if (!destroyed) {
        setStatus("error", error?.message || "No se pudo cargar el catálogo OPDS.");
      }
      return false;
    } finally {
      state.loading = false;
      root.removeAttribute("aria-busy");
    }
  }

  async function openCatalog(catalog) {
    if (!catalog) return false;
    state.history = [];
    state.currentFeed = null;
    state.currentCatalog = catalog;
    renderFeed();
    setStatus("info", `Abriendo «${catalog.name}»…`);
    const ok = await loadFeedUrl(catalog.url, { pushHistory: false, catalog });
    if (!ok && !destroyed) {
      state.currentFeed = null;
      renderFeed();
    }
    return ok;
  }

  async function openFeedUrl(url, { pushHistory = true } = {}) {
    return loadFeedUrl(url, { pushHistory });
  }

  function goBack() {
    const previous = state.history.pop();
    if (!previous) return false;
    state.currentFeed = previous.feed;
    state.currentCatalog = previous.catalog;
    setStatus("", "");
    renderFeed();
    return true;
  }

  function deriveNameFromUrl(url) {
    return deriveCatalogName(url);
  }

  async function addCatalog({ name = "", url = "" } = {}) {
    let normalizedUrl;
    try {
      normalizedUrl = normalizeCatalogUrl(url);
    } catch (error) {
      setStatus("error", error?.message || "La URL del catálogo no es válida.");
      return null;
    }
    const existing = state.catalogs.find((catalog) => catalog.url === normalizedUrl);
    if (existing) {
      await openCatalog(existing);
      return existing;
    }
    const record = {
      id: createId(),
      name:
        String(name || "")
          .trim()
          .slice(0, 80) || deriveNameFromUrl(normalizedUrl),
      url: normalizedUrl,
      addedAt: now(),
    };
    persistCatalogs([...state.catalogs, record]);
    renderCatalogs();
    await openCatalog(record);
    return record;
  }

  function removeCatalog(catalog) {
    if (!catalog) return false;
    const accepted = confirmAction(`¿Quitar el catálogo «${catalog.name}»?`);
    if (!accepted) return false;
    persistCatalogs(state.catalogs.filter((item) => item.id !== catalog.id));
    if (state.currentCatalog?.id === catalog.id) {
      state.currentCatalog = null;
      state.currentFeed = null;
      state.history = [];
      renderFeed();
    }
    renderCatalogs();
    setStatus("info", `Catálogo «${catalog.name}» quitado.`);
    return true;
  }

  async function openLocalFile(file) {
    if (!file || state.loading || destroyed) return false;
    state.loading = true;
    root.setAttribute("aria-busy", "true");
    setStatus("info", "Leyendo catálogo OPDS local…");
    try {
      const feed = await service.loadLocalFeed(file);
      if (destroyed) return false;
      state.history = [];
      state.currentCatalog = null;
      state.currentFeed = feed;
      setStatus("info", `Catálogo local «${file.name || feed.title}» abierto.`);
      renderFeed();
      return true;
    } catch (error) {
      if (!destroyed) {
        setStatus("error", error?.message || "No se pudo abrir el catálogo OPDS local.");
      }
      return false;
    } finally {
      state.loading = false;
      root.removeAttribute("aria-busy");
    }
  }

  async function importEntry(entry, acquisition) {
    if (state.importing || destroyed) return null;
    const key = `${entry?.id}::${acquisition?.href}`;
    state.importing = key;
    renderFeed();
    setStatus("info", `Descargando «${entry?.title || "libro"}»…`);
    try {
      const catalogName =
        state.currentFeed?.title || state.currentCatalog?.name || "Catálogos OPDS";
      const result = await service.importEntry(entry, acquisition, { catalogName });
      if (destroyed) return null;
      let message;
      if (result.added > 0) {
        message = `«${entry?.title || "El libro"}» se añadió a la biblioteca.`;
      } else if (result.updated > 0) {
        message = `«${entry?.title || "El libro"}» se actualizó en la biblioteca.`;
      } else if (result.skipped > 0) {
        message = `«${entry?.title || "El libro"}» ya estaba en la biblioteca.`;
      } else {
        message = `«${entry?.title || "El libro"}» se descargó, pero no se pudo importar.`;
      }
      setStatus(result.added > 0 || result.updated > 0 ? "success" : "info", message);
      try {
        await onImported?.(result, { entry, acquisition });
      } catch (error) {
        console.warn("No se pudo actualizar la biblioteca tras importar OPDS:", error);
      }
      return result;
    } catch (error) {
      if (!destroyed) {
        setStatus("error", error?.message || "No se pudo descargar el libro.");
      }
      return null;
    } finally {
      state.importing = null;
      if (!destroyed) renderFeed();
    }
  }

  function onSubmit(event) {
    event?.preventDefault?.();
    const name = elements.nameInput?.value || "";
    const url = elements.urlInput?.value || "";
    void addCatalog({ name, url }).then((record) => {
      if (!record || destroyed) return;
      if (elements.nameInput) elements.nameInput.value = "";
      if (elements.urlInput) elements.urlInput.value = "";
    });
  }

  function onToggleClick(event) {
    event?.stopPropagation?.();
    toggle();
  }

  function onFileButtonClick() {
    elements.fileInput?.click();
  }

  function onFileInputChange() {
    const file = elements.fileInput?.files?.[0];
    if (file) void openLocalFile(file);
    if (elements.fileInput) elements.fileInput.value = "";
  }

  function onBackClick() {
    goBack();
  }

  function onCloseClick() {
    close();
  }

  function onKeyDown(event) {
    if (event.key === "Escape" && state.open) close();
  }

  elements.form?.addEventListener("submit", onSubmit);
  toggleButton?.addEventListener("click", onToggleClick);
  elements.fileBtn?.addEventListener("click", onFileButtonClick);
  elements.fileInput?.addEventListener("change", onFileInputChange);
  elements.feedBack?.addEventListener("click", onBackClick);
  elements.panelClose?.addEventListener("click", onCloseClick);
  document.addEventListener("keydown", onKeyDown);

  render();

  return {
    open,
    close,
    toggle,
    openCatalog,
    openFeedUrl,
    goBack,
    addCatalog,
    removeCatalog,
    openLocalFile,
    importEntry,
    getState: () => ({
      ...state,
      catalogs: state.catalogs.map((catalog) => ({ ...catalog })),
      history: [...state.history],
    }),
    destroy() {
      if (destroyed) return;
      destroyed = true;
      elements.form?.removeEventListener("submit", onSubmit);
      toggleButton?.removeEventListener("click", onToggleClick);
      elements.fileBtn?.removeEventListener("click", onFileButtonClick);
      elements.fileInput?.removeEventListener("change", onFileInputChange);
      elements.feedBack?.removeEventListener("click", onBackClick);
      elements.panelClose?.removeEventListener("click", onCloseClick);
      document.removeEventListener("keydown", onKeyDown);
    },
  };
}
