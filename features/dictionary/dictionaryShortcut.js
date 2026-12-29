import { loadAppSettings } from "../../shared/storage/appSettings.js";

const MODIFIERS = { Control: "Ctrl", Alt: "Alt", Shift: "Shift", Meta: "Meta" };
const docs = new Set();
let handlers = null;

export function eventToShortcut(event) {
  const own = MODIFIERS[event.key];
  const held = [
    ["Ctrl", event.ctrlKey],
    ["Alt", event.altKey],
    ["Shift", event.shiftKey],
    ["Meta", event.metaKey],
  ]
    .filter(([name, down]) => down || name === own)
    .map(([name]) => name);
  if (!own)
    held.push(
      event.key === " " ? "Space" : event.key.length === 1 ? event.key.toLowerCase() : event.key,
    );
  return { combo: held.join("+"), modifierOnly: Boolean(own) };
}

export function formatShortcut(combo) {
  return String(combo || "")
    .split("+")
    .map((part) => (part.length === 1 ? part.toUpperCase() : part))
    .join(" + ");
}

export function createShortcutHandlers(getCombo, action) {
  let armed = false;
  return {
    keydown(event) {
      const target = event.target;
      const typing = target?.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName);
      const { combo, modifierOnly } = eventToShortcut(event);
      const match = !typing && !event.repeat && combo === getCombo();
      if (modifierOnly) {
        armed = match;
        return;
      }
      armed = false;
      if (!match) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      action();
    },
    // Un modificador solo cuenta si se pulsa y suelta sin otra tecla ni clic.
    keyup(event) {
      if (armed && MODIFIERS[event.key]) action();
      armed = false;
    },
    pointerdown() {
      armed = false;
    },
  };
}

function listen(doc) {
  for (const [type, handler] of Object.entries(handlers || {})) {
    doc.addEventListener(type, handler, true);
  }
}

/** Registra un documento (la página o un iframe EPUB). */
export function attachShortcutDocument(doc) {
  if (!doc || docs.has(doc)) return;
  for (const old of docs) if (old !== document && !old.defaultView) docs.delete(old);
  docs.add(doc);
  listen(doc);
}

function findSelection() {
  for (const doc of docs) {
    const selection = doc.defaultView?.getSelection?.();
    if (selection && !selection.isCollapsed && String(selection).trim()) return selection;
  }
  return null;
}

/** Frase que rodea la selección actual (uso de la palabra, como en Kindle). */
export function getSelectionSentence(word) {
  const node = findSelection()?.anchorNode;
  const element = node?.nodeType === 3 ? node.parentElement : node;
  const block = element?.closest?.(".textLayer, p, li, blockquote, div");
  const text = String(block?.textContent || "").replace(/\s+/g, " ");
  const sentences = text.match(/[^.!?。！？]+[.!?。！？]*/g) || [];
  const found = sentences.find((s) => s.toLowerCase().includes(word.toLowerCase()));
  return (found || "").trim().slice(0, 300);
}

export function initDictionaryShortcut(controller) {
  handlers = createShortcutHandlers(
    () => loadAppSettings().dictionaryShortcut,
    () => {
      const button = document.querySelector(
        '.kreader-selection-popup--visible [data-action="dictionary"]',
      );
      if (button && !button.hidden) return button.click();
      const selection = findSelection();
      if (selection) void controller.lookupPopup(String(selection));
      else void controller.open();
    },
  );
  docs.forEach(listen);
  attachShortcutDocument(document);
}
