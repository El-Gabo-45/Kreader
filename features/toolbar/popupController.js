import { clearMatches } from "../search/engine.js";

const POPUP_VISIBLE_CLASS = "toolbar__popup--visible";
const POPUP_SELECTOR = ".toolbar__popup";
const TOOL_TOGGLE_SELECTOR = ".toolbar__button--highlight, .toolbar__button--underline";
const ACTIVE_BUTTON_CLASS = "toolbar__button--active";

// WeakMap para rastrear eventos de mousedown originados en botones de popup.
// Evita asignar propiedades directamente a objetos Event (no permitido en jsdom moderno).
const popupButtonEvents = new WeakMap();
// Snapshot del estado activo en fase de captura: así el toggle funciona sin
// depender del orden en que se registren los listeners de toolbar y popups.
const activeToolAtClick = new WeakMap();
const observedDocuments = new WeakSet();

const MUTUAL_EXCLUSION_GROUPS = {
  text: [".toolbar__popup--highlight", ".toolbar__popup--underline"],
  primary: [
    ".toolbar__popup--highlight",
    ".toolbar__popup--underline",
    ".toolbar__popup--addimage",
    ".toolbar__popup--signature",
    ".toolbar__popup--annotations",
  ],
};

const POPUP_CONFIG = [
  { button: ".toolbar__button--highlight", popup: ".toolbar__popup--highlight", group: "primary" },
  { button: ".toolbar__button--underline", popup: ".toolbar__popup--underline", group: "primary" },
  { button: ".toolbar__button--search", popup: ".toolbar__popup--search", group: "search" },
  { button: ".toolbar__button--addimage", popup: ".toolbar__popup--addimage", group: "primary" },
  { button: ".toolbar__button--signature", popup: ".toolbar__popup--signature", group: "primary" },
  {
    button: ".toolbar__button--annotations",
    popup: ".toolbar__popup--annotations",
    group: "primary",
  },
];

export function initPopups() {
  ensureActiveToolSnapshot();
  const colorisGuard = createColorisGuard();
  const shouldClose = createShouldClose(colorisGuard);

  const registry = buildPopupRegistry();
  const popupMap = createPopupMap(registry);

  initPopupButtons(registry, popupMap);
  initGlobalCloseHandler(shouldClose, popupMap);
}

function ensureActiveToolSnapshot() {
  if (observedDocuments.has(document)) return;
  observedDocuments.add(document);

  document.addEventListener(
    "click",
    (event) => {
      const button = event.target?.closest?.(TOOL_TOGGLE_SELECTOR);
      if (!button) return;
      activeToolAtClick.set(event, button.classList.contains(ACTIVE_BUTTON_CLASS));
    },
    true,
  );
}

function buildPopupRegistry() {
  return POPUP_CONFIG.map((config) => {
    const button = document.querySelector(config.button);
    const popup = document.querySelector(config.popup);
    if (!button || !popup) return null;
    return { ...config, button, popup };
  }).filter(Boolean);
}

function createPopupMap(registry) {
  const map = new Map();
  registry.forEach(({ popup }) => map.set(popup, true));
  return map;
}

function initPopupButtons(registry, popupMap) {
  registry.forEach(({ button, popup, group }) => {
    // En mousedown marcamos el evento para que el handler global lo ignore.
    // Usamos WeakMap en lugar de asignar propiedad al evento (no permitido en jsdom).
    button.addEventListener("mousedown", (e) => {
      popupButtonEvents.set(e, true);
    });

    button.addEventListener("click", (e) => {
      e.stopPropagation();
      const wasActive = activeToolAtClick.get(e) ?? button.classList.contains(ACTIVE_BUTTON_CLASS);
      if (button.matches(TOOL_TOGGLE_SELECTOR) && wasActive) {
        popup.classList.remove(POPUP_VISIBLE_CLASS);
        button.blur();
        return;
      }
      togglePopup(popup, group, popupMap);
      button.blur();
    });
  });
}

function isFromPopupButton(event) {
  return popupButtonEvents.get(event) === true;
}

function togglePopup(popup, group, popupMap) {
  const isOpen = popup.classList.contains(POPUP_VISIBLE_CLASS);
  closeMutualExclusions(group, popup, popupMap);
  popup.classList.toggle(POPUP_VISIBLE_CLASS, !isOpen);
}

function closeMutualExclusions(group, exceptPopup) {
  const selectors = MUTUAL_EXCLUSION_GROUPS[group];
  if (!selectors) return;

  selectors.forEach((selector) => {
    const popup = document.querySelector(selector);
    if (popup && popup !== exceptPopup) {
      popup.classList.remove(POPUP_VISIBLE_CLASS);
    }
  });
}

function initGlobalCloseHandler(shouldClose, popupMap) {
  document.addEventListener("mousedown", (event) => {
    // Si el mousedown viene de un botón de popup, lo ignora —
    // el click handler del botón se encarga del toggle
    if (isFromPopupButton(event)) return;
    if (!shouldClose(event)) return;

    closeAllPopups(popupMap);
    document.activeElement?.blur();
    clearMatches();
  });
}

function closeAllPopups(popupMap) {
  for (const popup of popupMap.keys()) {
    popup.classList.remove(POPUP_VISIBLE_CLASS);
  }
}

function createColorisGuard() {
  if (typeof Coloris === "undefined") {
    return { isOpen: () => false };
  }

  let open = false;

  document.addEventListener("coloris:open", () => {
    open = true;
  });
  document.addEventListener("coloris:close", () => {
    open = false;
  });

  return { isOpen: () => open };
}

function createShouldClose(colorisGuard) {
  return (event) => {
    if (colorisGuard.isOpen()) return false;
    if (event.target.closest(".clr-picker")) return false;
    if (event.target.closest(POPUP_SELECTOR)) return false;
    if (event.target.closest(".toolbar__popup__customcolor-input")) return false;

    return true;
  };
}
