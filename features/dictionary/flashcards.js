import { applyIcons } from "../../shared/dom/iconLoader.js";
import { onLocaleChanged, t } from "../../shared/i18n/index.js";
import { downloadAnkiApkg } from "./ankiExport.js";
import { el } from "./dictionaryDom.js";
import { loadFlashcards, syncFlashcardsFromWords } from "./flashcardStore.js";
import { loadWords } from "./vocabulary.js";

export {
  FLASHCARDS_KEY,
  loadFlashcards,
  removeFlashcard,
  saveFlashcards,
  syncFlashcardsFromWords,
  upsertFlashcard,
} from "./flashcardStore.js";

/** Sincroniza el mazo con las palabras ya guardadas en el vocabulario. */
export function syncFlashcardsFromVocabulary(storage = localStorage) {
  return syncFlashcardsFromWords(loadWords(storage), storage);
}

function scheduleVocabularySync() {
  let cancelled = false;
  let timerId = null;
  let idleId = null;
  const run = () => {
    if (!cancelled) syncFlashcardsFromVocabulary();
  };
  if (typeof globalThis.requestIdleCallback === "function") {
    idleId = globalThis.requestIdleCallback(run, { timeout: 3000 });
  } else {
    timerId = setTimeout(run, 300);
  }
  return () => {
    cancelled = true;
    if (idleId !== null && typeof globalThis.cancelIdleCallback === "function") {
      globalThis.cancelIdleCallback(idleId);
    }
    if (timerId !== null) clearTimeout(timerId);
  };
}

export function initFlashcards({
  toggleButton = document.querySelector(".toolbar__button--flashcards"),
  onDefine,
} = {}) {
  let cancelScheduledSync = scheduleVocabularySync();

  const panel = el("section", "flashcards");
  panel.id = "flashcards-panel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "false");
  panel.hidden = true;
  document.body.append(panel);

  let index = 0;
  let answerVisible = false;

  const button = (label, onClick, className = "settings-button settings-button--small") => {
    const node = el("button", className, label);
    node.type = "button";
    node.addEventListener("click", (event) => {
      event.stopPropagation();
      onClick();
    });
    return node;
  };

  function render() {
    const cards = loadFlashcards();
    const header = el("div", "flashcards__header");
    const heading = el("div", "flashcards__heading");
    heading.append(
      el("span", "flashcards__eyebrow", t("vocab.flashcardsEyebrow")),
      el("h2", "flashcards__title", t("vocab.flashcards")),
    );
    const title = heading.querySelector(".flashcards__title");
    title.id = "flashcards-title";
    const closeBtn = el("button", "settings-icon-button");
    closeBtn.type = "button";
    closeBtn.setAttribute("aria-label", t("vocab.close"));
    closeBtn.setAttribute("title", t("vocab.close"));
    const closeIcon = el("span", "", "");
    closeIcon.setAttribute("data-icon", "close");
    closeBtn.append(closeIcon);
    closeBtn.addEventListener("click", close);
    header.append(heading, closeBtn);
    panel.setAttribute("aria-labelledby", "flashcards-title");
    panel.replaceChildren(header);
    void applyIcons(panel).catch(() => {});

    const exportStatus = el("p", "flashcards__hint");
    exportStatus.hidden = true;
    exportStatus.setAttribute("role", "status");
    exportStatus.setAttribute("aria-live", "polite");
    const exportButton = button(t("vocab.exportAnki"), async () => {
      exportButton.disabled = true;
      exportStatus.hidden = false;
      exportStatus.textContent = t("vocab.exportingAnki");
      try {
        await downloadAnkiApkg(loadFlashcards());
        exportStatus.textContent = t("vocab.exportedAnki");
      } catch {
        exportStatus.textContent = t("vocab.exportAnkiError");
      } finally {
        exportButton.disabled = loadFlashcards().length === 0;
      }
    });
    exportButton.classList.add("flashcards__export");
    exportButton.disabled = cards.length === 0;
    const exportActions = el("div", "flashcards__row");
    exportActions.append(exportButton, exportStatus);
    panel.append(exportActions);

    if (!cards.length) {
      panel.append(el("p", "flashcards__empty", t("vocab.flashcardsEmpty")));
      return;
    }

    index = ((index % cards.length) + cards.length) % cards.length;
    const item = cards[index];
    const card = el("article", "flashcards__card");
    card.classList.toggle("flashcards__card--revealed", answerVisible);
    card.append(el("p", "flashcards__word", item.word));
    const answer = el("div", "flashcards__answer");
    answer.hidden = !answerVisible;
    if (item.usage) answer.append(el("p", "flashcards__usage", item.usage));
    if (item.definition) answer.append(el("p", "flashcards__definition", item.definition));
    if (item.book) answer.append(el("small", "flashcards__book", item.book));
    if (!item.usage && !item.definition && !item.book) {
      answer.append(el("p", "flashcards__hint", t("vocab.flashcardsHint")));
    }
    card.append(answer);
    card.addEventListener("click", () => {
      answerVisible = !answerVisible;
      render();
    });

    const nav = el("div", "flashcards__row");
    const go = (step) => () => {
      index += step;
      answerVisible = false;
      render();
    };
    nav.append(
      button(t("vocab.previous"), go(-1)),
      el("span", "flashcards__counter", `${index + 1} / ${cards.length}`),
      button(t("vocab.next"), go(1)),
    );

    const actions = el("div", "flashcards__row");
    actions.append(
      button(
        t(answerVisible ? "vocab.hideAnswer" : "vocab.showAnswer"),
        () => {
          answerVisible = !answerVisible;
          render();
        },
        "settings-button settings-button--small settings-button--primary",
      ),
    );
    if (typeof onDefine === "function") {
      actions.append(button(t("vocab.define"), () => onDefine(item.word)));
    }

    panel.append(card, nav, actions);
  }

  function syncToggle() {
    const isOpen = !panel.hidden;
    toggleButton?.setAttribute("aria-expanded", String(isOpen));
    toggleButton?.classList.toggle("toolbar__button--active", isOpen);
  }

  function open() {
    panel.hidden = false;
    cancelScheduledSync?.();
    cancelScheduledSync = null;
    syncFlashcardsFromVocabulary();
    answerVisible = false;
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
  const unsubscribeLocale = onLocaleChanged(() => {
    if (!panel.hidden) render();
  });
  syncToggle();
  return {
    open,
    close,
    toggle,
    destroy() {
      cancelScheduledSync?.();
      cancelScheduledSync = null;
      unsubscribeLocale?.();
      document.removeEventListener("pointerdown", onDocumentPointerDown, true);
      document.removeEventListener("keydown", onDocumentKeyDown);
      panel.remove();
    },
  };
}
