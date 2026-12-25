/**
 * Gestión de diccionarios instalados: lista, activación, eliminación e
 * importación de archivos desde el panel.
 */

import { getFormatLabel } from "./dictionaryModel.js";
import { el } from "./dictionaryDom.js";
import { t, tCount } from "../../shared/i18n/index.js";

export function createDictionaryManagement({
  service,
  elements,
  state,
  confirmAction,
  refreshIcons,
  setNotice,
  renderSummary,
  renderIdle,
  lookup,
}) {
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

  return {
    renderInstalled,
    updateImportUi,
    refreshDictionaries,
    importFiles,
    handleFileInputChange,
    toggleDictionary,
    removeDictionary,
  };
}
