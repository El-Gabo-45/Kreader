import { applyIcons } from "../../shared/dom/iconLoader.js";
import { onLocaleChanged, t } from "../../shared/i18n/index.js";
import { loadAppSettings } from "../../shared/storage/appSettings.js";
import { el } from "./dictionaryDom.js";
import { removeFlashcard, upsertFlashcard } from "./flashcardStore.js";

export const VOCABULARY_KEY = "kreader:vocabulary-v1";

export function loadWords(storage = localStorage) {
  try {
    const list = JSON.parse(storage.getItem(VOCABULARY_KEY));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function saveWords(list, storage = localStorage) {
  try {
    storage.setItem(VOCABULARY_KEY, JSON.stringify(list));
  } catch {
    // Almacenamiento lleno o bloqueado.
  }
}

function extractDefinition(result) {
  const first = result?.results?.find?.(
    (entry) => Array.isArray(entry?.definitions) && entry.definitions.length > 0,
  );
  if (!first) return "";
  return first.definitions.map((value) => String(value ?? "").trim()).find(Boolean) || "";
}

/**
 * Guarda una palabra revisada en el diccionario solo si la consulta encontró
 * algún término o kanji y el vocabulario está activado. Usa el término
 * resuelto (`matchedQuery`) para que los prefijos japoneses se guarden
 * recortados (p. ej. «仕事» en lugar de «仕事が休みでも»).
 */
export function recordLookupWord(
  result,
  { fallbackText = "", usage = "", book = "" } = {},
  storage = localStorage,
) {
  const found = Boolean(result?.results?.length || result?.kanji?.length);
  if (!found || !loadAppSettings().vocabularyEnabled) return false;
  const word = String(result?.matchedQuery || result?.query || fallbackText || "").trim();
  if (!word) return false;
  addWord({ word, usage, book, definition: extractDefinition(result) }, storage);
  return true;
}

export function addWord({ word, usage = "", book = "", definition = "" }, storage = localStorage) {
  const clean = String(word ?? "").trim();
  if (!clean || clean.length > 60) return;
  const same = (item) => item.word.toLowerCase() === clean.toLowerCase();
  const list = loadWords(storage);
  const old = list.find(same);
  const item = {
    word: clean,
    usage: usage || old?.usage || "",
    book: usage ? book : (old?.book ?? book),
    mastered: false,
  };
  saveWords([item, ...list.filter((entry) => !same(entry))].slice(0, 2000), storage);
  upsertFlashcard(
    {
      word: item.word,
      usage: item.usage,
      book: item.book,
      definition,
    },
    storage,
  );
}

export function initVocabulary({
  toggleButton = document.querySelector(".toolbar__button--vocabulary"),
  onDefine,
} = {}) {
  const panel = el("section", "vocab");
  panel.id = "vocabulary-panel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "false");
  panel.hidden = true;
  document.body.append(panel);
  let mastered = false;
  let book = "";

  const button = (label, onClick, pressed) => {
    const node = el("button", "settings-button settings-button--small", label);
    node.type = "button";
    if (pressed !== undefined) node.setAttribute("aria-pressed", String(pressed));
    node.addEventListener("click", (event) => {
      event.stopPropagation();
      onClick();
    });
    return node;
  };

  const change = (word, patch) => {
    const list = loadWords();
    const next = patch
      ? list.map((i) => (i.word === word ? { ...i, ...patch } : i))
      : list.filter((i) => i.word !== word);
    saveWords(next);
    if (patch) {
      const updated = next.find((i) => i.word === word);
      if (updated) {
        upsertFlashcard(
          { word: updated.word, usage: updated.usage, book: updated.book },
          localStorage,
        );
      }
    } else {
      removeFlashcard(word);
    }
    render();
  };

  function wordBlock(item) {
    const block = el("article", "vocab__item");
    block.append(el("h3", "", item.word));
    if (item.usage) block.append(el("p", "", item.usage));
    if (item.book) block.append(el("small", "", item.book));
    const actions = el("div", "vocab__row");
    actions.append(
      button(t("vocab.define"), () => onDefine(item.word)),
      button(t(item.mastered ? "vocab.relearn" : "vocab.master"), () =>
        change(item.word, { mastered: !item.mastered }),
      ),
      button(t("vocab.remove"), () => change(item.word)),
    );
    block.append(actions);
    return block;
  }

  function render() {
    const all = loadWords();
    const list = all.filter((i) => i.mastered === mastered && (!book || i.book === book));
    const count = (value) => all.filter((i) => i.mastered === value).length;
    const heading = el("div", "vocab__heading");
    const eyebrow = el("span", "vocab__eyebrow", t("vocab.eyebrow"));
    const title = el("h2", "vocab__title", t("vocab.title"));
    title.id = "vocab-title";
    heading.append(eyebrow, title);
    const header = el("div", "vocab__header");
    const closeBtn = el("button", "settings-icon-button");
    closeBtn.type = "button";
    closeBtn.setAttribute("aria-label", t("vocab.close"));
    closeBtn.setAttribute("title", t("vocab.close"));
    const icon = el("span", "", "");
    icon.setAttribute("data-icon", "close");
    closeBtn.append(icon);
    closeBtn.addEventListener("click", close);
    header.append(heading, closeBtn);
    const tabs = el("div", "vocab__row");
    for (const value of [false, true]) {
      const label = `${t(value ? "vocab.mastered" : "vocab.learning")} (${count(value)})`;
      const show = () => {
        mastered = value;
        render();
      };
      tabs.append(button(label, show, mastered === value));
    }
    const select = el("select", "settings-select");
    select.setAttribute("aria-label", t("vocab.book"));
    for (const name of ["", ...new Set(all.map((i) => i.book).filter(Boolean))]) {
      select.append(new Option(name || t("vocab.allBooks"), name, false, name === book));
    }
    select.addEventListener("change", () => {
      book = select.value;
      render();
    });
    panel.setAttribute("aria-labelledby", "vocab-title");
    panel.replaceChildren(header, tabs, select);
    void applyIcons(panel).catch(() => {});
    if (!list.length) return panel.append(el("p", "", t("vocab.empty")));
    panel.append(...list.map(wordBlock));
  }

  function syncToggle() {
    const isOpen = !panel.hidden;
    toggleButton?.setAttribute("aria-expanded", String(isOpen));
    toggleButton?.classList.toggle("toolbar__button--active", isOpen);
  }

  function open() {
    panel.hidden = false;
    syncToggle();
    render();
  }

  function close() {
    if (panel.hidden) return;
    panel.hidden = true;
    syncToggle();
  }

  function toggle() {
    if (panel.hidden) open();
    else close();
  }

  function onDocumentPointerDown(event) {
    if (panel.hidden) return;
    if (panel.contains(event.target)) return;
    if (toggleButton?.contains?.(event.target)) return;
    close();
  }

  function onDocumentKeyDown(event) {
    if (event.key === "Escape" && !panel.hidden) close();
  }

  toggleButton?.addEventListener("click", (event) => {
    event.stopPropagation();
    toggle();
  });
  panel.addEventListener("keydown", (event) => {
    event.stopPropagation();
    if (event.key === "Escape") close();
  });
  document.addEventListener("pointerdown", onDocumentPointerDown, true);
  document.addEventListener("keydown", onDocumentKeyDown);
  onLocaleChanged(() => {
    if (!panel.hidden) render();
  });
  syncToggle();
  return { open, close, toggle };
}
