/**
 * Popup flotante de definiciones del diccionario: creación perezosa, posición
 * junto a la selección, carga de resultados y controles de audio/cierre.
 */

import { applyIcons } from "../../shared/dom/iconLoader.js";
import { t } from "../../shared/i18n/index.js";
import { clearDictionaryHighlight } from "./dictionaryHighlighter.js";
import { el, escapeHtml } from "./dictionaryDom.js";

export function createDictionaryFloatingPopup({
  service,
  onSpeak,
  speakQuery,
  refreshIcons,
  resultView,
}) {
  const { emptyState, formatMatchSummary, renderEntry, renderKanji } = resultView;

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
    clearDictionaryHighlight();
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

  async function lookupPopup(text, { anchorRect = null, precomputed = null } = {}) {
    const raw = String(text ?? "");
    const query = raw.trim();
    const seq = ++floatingSeq;
    if (!query) {
      hideFloatingPopup();
      return null;
    }
    if (precomputed) {
      if (seq !== floatingSeq) return precomputed;
      floatingTerm = query;
      renderFloatingResult(precomputed, anchorRect);
      return precomputed;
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

  return {
    lookupPopup,
    hide: hideFloatingPopup,
    isOpen: () => Boolean(floatingPopup && !floatingPopup.hidden),
    contains: (target) => Boolean(floatingPopup?.contains?.(target)),
    refreshLabels: refreshFloatingLabels,
    destroy() {
      hideFloatingPopup();
      floatingPopup?.remove?.();
      floatingPopup = null;
    },
  };
}
