/**
 * Popup flotante de acciones al seleccionar texto (estilo Kindle mobile).
 *
 * Se ancla a la selección y ofrece acciones rápidas sin depender de las
 * herramientas activas de la barra: resaltar/subrayar con color, copiar,
 * buscar (cuando el renderer lo soporta) y compartir (si el navegador lo
 * permite). Los renderers entregan una instantánea de la selección en los
 * callbacks para que el popup no dependa de que la selección siga viva.
 */

import { applyIcons } from "../../shared/dom/iconLoader.js";
import { getCustomColors } from "../../shared/state/viewerState.js";
import { onLocaleChanged, t } from "../../shared/i18n/index.js";

const POPUP_CLASS = "kreader-selection-popup";
const VISIBLE_CLASS = "kreader-selection-popup--visible";
const INTERACTION_GRACE_MS = 500;
const EDGE_MARGIN = 8;
const ANCHOR_GAP = 10;

export const SELECTION_COLORS = [
  { color: "#FFEE8C", name: "Yellow", nameKey: "color.yellow" },
  { color: "#AFE354", name: "Green", nameKey: "color.green" },
  { color: "#80CEE1", name: "Blue", nameKey: "color.blue" },
  { color: "pink", name: "Pink", nameKey: "color.pink" },
  { color: "#FF746C", name: "Red", nameKey: "color.red" },
];

function normalizeHexColor(value) {
  const raw = String(value || "").trim();
  if (!raw) return null;
  const hex = raw.startsWith("#") ? raw : `#${raw}`;
  return /^#[0-9a-fA-F]{6}$/.test(hex) ? hex.toUpperCase() : null;
}

function getPaletteColors() {
  const colors = SELECTION_COLORS.map((swatch) => ({
    color: swatch.color,
    name: swatch.nameKey ? t(swatch.nameKey) : swatch.name,
  }));
  const seen = new Set(colors.map((item) => String(item.color).toUpperCase()));
  for (const raw of getCustomColors()) {
    const color = normalizeHexColor(raw);
    if (!color || seen.has(color)) continue;
    seen.add(color);
    colors.push({ color, name: t("selection.customColor") });
  }
  return colors;
}

export const DEFAULT_HIGHLIGHT_COLOR = SELECTION_COLORS[0].color;

const ICONS = {
  underline: "underline",
  copy: "copy",
  search: "search",
  dictionary: "dictionary",
  share: "share",
  speak: "listen",
};

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

const ACTION_LABEL_KEYS = {
  highlight: "selection.action.highlight",
  underline: "selection.action.underline",
  copy: "selection.action.copy",
  dictionary: "selection.action.define",
  speak: "selection.action.listen",
  search: "selection.action.search",
  share: "selection.action.share",
};

function actionButton(action, icon) {
  const label = t(ACTION_LABEL_KEYS[action]);
  const iconMarkup =
    action === "highlight"
      ? `<span class="${POPUP_CLASS}__color-dot" data-role="highlight-dot"></span>`
      : `<span class="${POPUP_CLASS}__icon" data-icon="${escapeHtml(icon)}" aria-hidden="true"></span>`;
  return `
    <button
      type="button"
      class="${POPUP_CLASS}__action"
      data-action="${action}"
      aria-label="${escapeHtml(label)}"
      ${action === "highlight" || action === "underline" ? 'aria-expanded="false"' : ""}
    >
      ${iconMarkup}
      <span class="${POPUP_CLASS}__label">${escapeHtml(label)}</span>
    </button>`;
}

function buildPopupElement(doc) {
  const root = doc.createElement("div");
  root.className = POPUP_CLASS;
  root.setAttribute("role", "toolbar");
  root.setAttribute("aria-label", t("selection.actions"));
  root.setAttribute("aria-hidden", "true");
  root.dataset.placement = "top";
  root.innerHTML = `
    <div class="${POPUP_CLASS}__actions">
      ${actionButton("highlight", "")}
      ${actionButton("underline", ICONS.underline)}
      ${actionButton("copy", ICONS.copy)}
      ${actionButton("dictionary", ICONS.dictionary)}
      ${actionButton("speak", ICONS.speak)}
      ${actionButton("search", ICONS.search)}
      ${actionButton("share", ICONS.share)}
    </div>
    <div class="${POPUP_CLASS}__palette" role="group" aria-label="${escapeHtml(t("selection.highlightColor"))}" hidden></div>
  `;

  return root;
}

function normalizeRect(rect) {
  if (!rect || typeof rect !== "object") return null;
  const left = Number.isFinite(Number(rect.left)) ? Number(rect.left) : 0;
  const top = Number.isFinite(Number(rect.top)) ? Number(rect.top) : 0;
  const width = Number.isFinite(Number(rect.width)) ? Number(rect.width) : 0;
  const height = Number.isFinite(Number(rect.height)) ? Number(rect.height) : 0;
  const right = Number.isFinite(Number(rect.right)) ? Number(rect.right) : left + width;
  const bottom = Number.isFinite(Number(rect.bottom)) ? Number(rect.bottom) : top + height;
  return { left, top, width, height, right, bottom };
}

function clamp(value, min, max) {
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

export function copyTextToClipboard(text, win = typeof window !== "undefined" ? window : null) {
  const doc = win?.document;
  const clipboard = win?.navigator?.clipboard;
  if (clipboard && typeof clipboard.writeText === "function") {
    try {
      return Promise.resolve(clipboard.writeText(text)).catch(() => fallbackCopy(text, doc));
    } catch {
      return Promise.resolve(fallbackCopy(text, doc));
    }
  }
  return Promise.resolve(fallbackCopy(text, doc));
}

function fallbackCopy(text, doc) {
  if (!doc?.body || typeof doc.createElement !== "function") return false;
  const area = doc.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.setAttribute("aria-hidden", "true");
  Object.assign(area.style, {
    position: "fixed",
    top: "-9999px",
    left: "-9999px",
    opacity: "0",
  });
  doc.body.appendChild(area);
  try {
    area.select?.();
    area.setSelectionRange?.(0, text.length);
    return Boolean(doc.execCommand?.("copy"));
  } catch {
    return false;
  } finally {
    area.remove();
  }
}

function shareText(text, win) {
  const navigatorShare = win?.navigator?.share;
  if (typeof navigatorShare !== "function") return;
  try {
    const result = navigatorShare.call(win.navigator, { text });
    result?.catch?.(() => {});
  } catch {
    // Compartir es opcional: si falla o se cancela, no afecta a la lectura.
  }
}

export function createSelectionPopup(doc = document) {
  const win = doc.defaultView || (typeof window !== "undefined" ? window : null);
  const root = buildPopupElement(doc);
  if (doc.body) doc.body.appendChild(root);
  void applyIcons(root).catch(() => {});

  const actions = new Map(
    Array.from(root.querySelectorAll(`.${POPUP_CLASS}__action`)).map((button) => [
      button.dataset.action,
      button,
    ]),
  );
  const highlightDot = root.querySelector(`[data-role="highlight-dot"]`);
  const palette = root.querySelector(`.${POPUP_CLASS}__palette`);
  let swatches = [];

  function renderSwatches() {
    if (!palette) return;
    palette.replaceChildren();
    swatches = [];
    for (const swatch of getPaletteColors()) {
      const button = doc.createElement("button");
      button.type = "button";
      button.className = `${POPUP_CLASS}__swatch`;
      button.dataset.color = swatch.color;
      button.dataset.name = swatch.name;
      button.style.setProperty("--swatch-color", swatch.color);
      button.setAttribute("aria-label", swatch.name);
      button.setAttribute("aria-pressed", "false");
      palette.appendChild(button);
      swatches.push(button);
    }
  }

  function updateStaticLabels() {
    root.setAttribute("aria-label", t("selection.actions"));
    if (palette && paletteMode) {
      palette.setAttribute(
        "aria-label",
        t(paletteMode === "highlight" ? "selection.highlightColor" : "selection.underlineColor"),
      );
    }
    if (!paletteMode) {
      if (palette) palette.setAttribute("aria-label", t("selection.highlightColor"));
    }
    for (const [action, button] of actions) {
      const label = t(ACTION_LABEL_KEYS[action]);
      button.setAttribute("aria-label", label);
      const labelEl = button.querySelector(`.${POPUP_CLASS}__label`);
      if (labelEl) labelEl.textContent = label;
    }
  }

  function refreshLocale() {
    updateStaticLabels();
    renderSwatches();
    if (paletteMode) updateSwatches(paletteMode);
  }

  renderSwatches();
  document.addEventListener("kreader:custom-colors-changed", renderSwatches);
  const unsubscribeLocale = onLocaleChanged(refreshLocale);

  let visible = false;
  let current = null;
  let paletteMode = null;
  let interacting = false;
  let lastInteractionAt = 0;
  let releaseTimer = null;
  let externalListenersAttached = false;
  const lastSwatch = { highlight: DEFAULT_HIGHLIGHT_COLOR, underline: null };

  function now() {
    return Date.now();
  }

  function noteInteraction() {
    interacting = true;
    lastInteractionAt = now();
    clearTimeout(releaseTimer);
    releaseTimer = setTimeout(() => {
      interacting = false;
    }, INTERACTION_GRACE_MS);
  }

  function isInteracting() {
    return interacting || now() - lastInteractionAt < INTERACTION_GRACE_MS;
  }

  function setHighlightDotColor(color) {
    if (highlightDot) highlightDot.style.backgroundColor = color || DEFAULT_HIGHLIGHT_COLOR;
  }

  function updateSwatches(mode) {
    const activeColor = lastSwatch[mode];
    const modeLabel = t(
      mode === "highlight" ? "selection.mode.highlight" : "selection.mode.underline",
    );
    for (const swatch of swatches) {
      const color = swatch.dataset.color;
      const name = swatch.dataset.name || color;
      swatch.setAttribute("aria-label", t("selection.colorName", { name, mode: modeLabel }));
      const selected = activeColor === color;
      swatch.setAttribute("aria-pressed", String(selected));
      swatch.classList.toggle(`${POPUP_CLASS}__swatch--selected`, selected);
    }
  }

  function closePalette() {
    paletteMode = null;
    palette.hidden = true;
    for (const action of ["highlight", "underline"]) {
      actions.get(action)?.setAttribute("aria-expanded", "false");
    }
  }

  function openPalette(mode) {
    if (paletteMode === mode) {
      closePalette();
      position(current?.rect);
      return;
    }
    renderSwatches();
    paletteMode = mode;
    palette.hidden = false;
    palette.setAttribute(
      "aria-label",
      t(mode === "highlight" ? "selection.highlightColor" : "selection.underlineColor"),
    );
    for (const action of ["highlight", "underline"]) {
      actions.get(action)?.setAttribute("aria-expanded", String(action === mode));
    }
    updateSwatches(mode);
    position(current?.rect);
  }

  function position(rect) {
    if (!visible) return;
    const anchor = normalizeRect(rect);
    const viewportWidth = win?.innerWidth || doc.documentElement?.clientWidth || 1024;
    const viewportHeight = win?.innerHeight || doc.documentElement?.clientHeight || 768;
    const bounds = root.getBoundingClientRect?.() || {};
    const width = bounds.width || root.offsetWidth || 0;
    const height = bounds.height || root.offsetHeight || 0;
    const anchorCenterX = anchor ? (anchor.left + anchor.right) / 2 : viewportWidth / 2;

    let left = anchorCenterX - width / 2;
    const maxLeft = Math.max(EDGE_MARGIN, viewportWidth - width - EDGE_MARGIN);
    left = clamp(left, EDGE_MARGIN, maxLeft);

    let placement = "top";
    let top = anchor ? anchor.top - height - ANCHOR_GAP : viewportHeight / 2 - height / 2;
    if (anchor && top < EDGE_MARGIN) {
      placement = "bottom";
      top = anchor.bottom + ANCHOR_GAP;
    }
    if (top + height > viewportHeight - EDGE_MARGIN) {
      if (anchor && placement === "bottom" && anchor.top - height - ANCHOR_GAP >= EDGE_MARGIN) {
        placement = "top";
        top = anchor.top - height - ANCHOR_GAP;
      } else {
        top = Math.max(EDGE_MARGIN, viewportHeight - height - EDGE_MARGIN);
      }
    }

    root.dataset.placement = placement;
    root.style.left = `${Math.round(left)}px`;
    root.style.top = `${Math.round(top)}px`;
    if (width > 0) {
      const arrowX = clamp(anchorCenterX - left, 16, Math.max(16, width - 16));
      root.style.setProperty("--selection-popup-arrow-x", `${Math.round(arrowX)}px`);
    }
  }

  function handleOutsidePointer(event) {
    if (!visible) return;
    if (root.contains(event.target)) return;
    hide();
  }

  function handleKeydown(event) {
    if (!visible || event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    hide();
  }

  function handleViewportChange() {
    if (visible) hide();
  }

  function attachExternalListeners() {
    if (externalListenersAttached) return;
    doc.addEventListener("pointerdown", handleOutsidePointer, true);
    doc.addEventListener("mousedown", handleOutsidePointer, true);
    doc.addEventListener("keydown", handleKeydown, true);
    win?.addEventListener?.("scroll", handleViewportChange, true);
    win?.addEventListener?.("resize", handleViewportChange);
    externalListenersAttached = true;
  }

  function detachExternalListeners() {
    if (!externalListenersAttached) return;
    doc.removeEventListener("pointerdown", handleOutsidePointer, true);
    doc.removeEventListener("mousedown", handleOutsidePointer, true);
    doc.removeEventListener("keydown", handleKeydown, true);
    win?.removeEventListener?.("scroll", handleViewportChange, true);
    win?.removeEventListener?.("resize", handleViewportChange);
    externalListenersAttached = false;
  }

  function show(config = {}) {
    if (!root.isConnected && doc.body) doc.body.appendChild(root);
    const key = config.key ?? null;

    if (visible && key && key === current?.key) {
      current = { ...current, ...config };
      configureActions();
      position(current.rect);
      return;
    }

    current = { ...config, key };
    paletteMode = null;
    closePalette();
    configureActions();
    visible = true;
    root.classList.add(VISIBLE_CLASS);
    root.removeAttribute("aria-hidden");
    attachExternalListeners();
    position(current.rect);
  }

  function configureActions() {
    const searchButton = actions.get("search");
    if (searchButton) searchButton.hidden = typeof current?.onSearch !== "function";
    const dictionaryButton = actions.get("dictionary");
    if (dictionaryButton) dictionaryButton.hidden = typeof current?.onDictionary !== "function";
    const speakButton = actions.get("speak");
    if (speakButton) speakButton.hidden = typeof current?.onSpeak !== "function";
    const shareButton = actions.get("share");
    if (shareButton) {
      shareButton.hidden =
        typeof current?.onShare !== "function" && typeof win?.navigator?.share !== "function";
    }
    setHighlightDotColor(current?.highlightColor || lastSwatch.highlight);
  }

  function hide() {
    if (!visible && !root.classList.contains(VISIBLE_CLASS)) {
      detachExternalListeners();
      return;
    }
    visible = false;
    current = null;
    interacting = false;
    lastInteractionAt = 0;
    clearTimeout(releaseTimer);
    releaseTimer = null;
    closePalette();
    root.classList.remove(VISIBLE_CLASS);
    root.setAttribute("aria-hidden", "true");
    detachExternalListeners();
  }

  function handleClick(event) {
    if (!visible) return;
    noteInteraction();
    const target = event.target;
    if (!target || typeof target.closest !== "function") return;

    const swatch = target.closest(`.${POPUP_CLASS}__swatch`);
    if (swatch && paletteMode) {
      const mode = paletteMode;
      const color = swatch.dataset.color;
      lastSwatch[mode] = color;
      const callback = mode === "highlight" ? current?.onHighlight : current?.onUnderline;
      hide();
      try {
        callback?.(color);
      } catch (error) {
        console.warn(t("selection.annotateError"), error);
      }
      return;
    }

    const button = target.closest(`.${POPUP_CLASS}__action`);
    if (!button) return;
    const action = button.dataset.action;

    if (action === "highlight" || action === "underline") {
      openPalette(action);
      return;
    }

    if (action === "copy") {
      const text = current?.text || "";
      hide();
      copyTextToClipboard(text, win);
      return;
    }

    if (action === "dictionary") {
      const text = current?.text || "";
      const callback = current?.onDictionary;
      const anchorRect = current?.rect || null;
      hide();
      try {
        callback?.(text, anchorRect);
      } catch (error) {
        console.warn(t("selection.dictionaryError"), error);
      }
      return;
    }

    if (action === "speak") {
      const text = current?.text || "";
      const callback = current?.onSpeak;
      hide();
      try {
        callback?.(text);
      } catch (error) {
        console.warn(t("selection.ttsError"), error);
      }
      return;
    }

    if (action === "search") {
      const callback = current?.onSearch;
      hide();
      try {
        callback?.();
      } catch (error) {
        console.warn(t("selection.searchError"), error);
      }
      return;
    }

    if (action === "share") {
      const text = current?.text || "";
      const callback = current?.onShare;
      hide();
      if (typeof callback === "function") {
        try {
          callback(text);
        } catch (error) {
          console.warn(t("selection.shareError"), error);
        }
      } else {
        shareText(text, win);
      }
    }
  }

  root.addEventListener("pointerdown", noteInteraction);
  root.addEventListener("mousedown", (event) => {
    // Evita que pulsar un botón del popup colapse la selección.
    event.preventDefault();
    noteInteraction();
  });
  root.addEventListener("touchstart", noteInteraction, { passive: true });
  root.addEventListener("click", handleClick);

  function destroy() {
    hide();
    clearTimeout(releaseTimer);
    releaseTimer = null;
    document.removeEventListener("kreader:custom-colors-changed", renderSwatches);
    unsubscribeLocale?.();
    root.remove();
  }

  return {
    document: doc,
    element: root,
    show,
    hide,
    position,
    destroy,
    isOpen: () => visible,
    isInteracting,
  };
}

let sharedPopup = null;

export function getSelectionPopup() {
  if (!sharedPopup || !sharedPopup.element?.isConnected || sharedPopup.document !== document) {
    sharedPopup?.destroy();
    sharedPopup = createSelectionPopup(document);
  }
  return sharedPopup;
}

export function hideSelectionPopup() {
  sharedPopup?.hide();
}

export function destroySelectionPopup() {
  sharedPopup?.destroy();
  sharedPopup = null;
}
