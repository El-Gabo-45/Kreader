/**
 * Constantes, plantilla y utilidades del popup de selección (colores,
 * acciones, geometría y portapapeles/compartir).
 */

import { getCustomColors } from "../../shared/state/viewerState.js";
import { t } from "../../shared/i18n/index.js";

export const POPUP_CLASS = "kreader-selection-popup";
export const VISIBLE_CLASS = "kreader-selection-popup--visible";
export const INTERACTION_GRACE_MS = 500;
export const EDGE_MARGIN = 8;
export const ANCHOR_GAP = 10;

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

export function getPaletteColors() {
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

export function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

export const ACTION_LABEL_KEYS = {
  highlight: "selection.action.highlight",
  underline: "selection.action.underline",
  copy: "selection.action.copy",
  dictionary: "selection.action.define",
  speak: "selection.action.listen",
  search: "selection.action.search",
  share: "selection.action.share",
};

export function actionButton(action, icon) {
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

export function buildPopupElement(doc) {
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

export function normalizeRect(rect) {
  if (!rect || typeof rect !== "object") return null;
  const left = Number.isFinite(Number(rect.left)) ? Number(rect.left) : 0;
  const top = Number.isFinite(Number(rect.top)) ? Number(rect.top) : 0;
  const width = Number.isFinite(Number(rect.width)) ? Number(rect.width) : 0;
  const height = Number.isFinite(Number(rect.height)) ? Number(rect.height) : 0;
  const right = Number.isFinite(Number(rect.right)) ? Number(rect.right) : left + width;
  const bottom = Number.isFinite(Number(rect.bottom)) ? Number(rect.bottom) : top + height;
  return { left, top, width, height, right, bottom };
}

export function clamp(value, min, max) {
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

export function shareText(text, win) {
  const navigatorShare = win?.navigator?.share;
  if (typeof navigatorShare !== "function") return;
  try {
    const result = navigatorShare.call(win.navigator, { text });
    result?.catch?.(() => {});
  } catch {
    // Compartir es opcional: si falla o se cancela, no afecta a la lectura.
  }
}

