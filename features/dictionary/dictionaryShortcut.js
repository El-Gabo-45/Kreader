import { loadAppSettings } from "../../shared/storage/appSettings.js";
import { clearDictionaryHighlight } from "./dictionaryHighlighter.js";
import { recordLookupWord } from "./vocabulary.js";
import { getWordAtPoint, resolveWordAtPoint } from "./wordAtPoint.js";

const MODIFIERS = { Control: "Ctrl", Alt: "Alt", Shift: "Shift", Meta: "Meta" };
const MODIFIERS_BY_CODE = {
  ControlLeft: "Ctrl",
  ControlRight: "Ctrl",
  AltLeft: "Alt",
  AltRight: "Alt",
  ShiftLeft: "Shift",
  ShiftRight: "Shift",
  MetaLeft: "Meta",
  MetaRight: "Meta",
};
const docs = new Set();
const boundDocs = new WeakMap();
const trackedDocs = new WeakSet();
let handlers = null;
let lastPointer = null;

function getModifierName(event) {
  return MODIFIERS[event.key] || MODIFIERS_BY_CODE[event.code] || null;
}

export function eventToShortcut(event) {
  const own = getModifierName(event);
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
      const targetCombo = getCombo();
      const match = !typing && combo.toLowerCase() === targetCombo.toLowerCase();
      if (modifierOnly) {
        // Algunos teclados repiten el keydown del modificador; no desarmamos
        // la pulsación original en esas repeticiones.
        if (!event.repeat) armed = match;
        return;
      }
      armed = false;
      if (!match || event.repeat) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      action();
    },
    // Un modificador solo cuenta si se pulsa y suelta sin otra tecla ni clic.
    keyup(event) {
      if (armed && getModifierName(event)) action();
      armed = false;
    },
    pointerdown() {
      armed = false;
    },
  };
}

function trackPointer(doc, event) {
  const x = Number(event.clientX);
  const y = Number(event.clientY);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  lastPointer = { doc, x, y };
}

function listen(doc) {
  if (!handlers) return;
  const previous = boundDocs.get(doc);
  if (previous) {
    for (const [type, handler] of Object.entries(previous)) {
      doc.removeEventListener(type, handler, true);
    }
  }
  const bound = handlers;
  for (const [type, handler] of Object.entries(bound)) {
    doc.addEventListener(type, handler, true);
  }
  boundDocs.set(doc, bound);
  if (trackedDocs.has(doc)) return;
  trackedDocs.add(doc);
  const track = (event) => trackPointer(doc, event);
  for (const type of ["pointermove", "mousemove", "pointerdown"]) {
    doc.addEventListener(type, track, true);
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
    if (doc !== document && !doc.defaultView) {
      docs.delete(doc);
      continue;
    }
    try {
      const selection = doc.defaultView?.getSelection?.();
      if (selection && !selection.isCollapsed && String(selection).trim()) return selection;
    } catch {
      if (doc !== document) docs.delete(doc);
    }
  }
  return null;
}

function recordReviewedWord(result, fallbackText = "") {
  const word = String(result?.matchedQuery || result?.query || fallbackText || "").trim();
  const book = document.querySelector(".toolbar__input--filename")?.value || "";
  let usage = "";
  try {
    usage = getSelectionSentence(word);
  } catch {
    usage = "";
  }
  recordLookupWord(result, { fallbackText, usage, book });
}

async function lookupPopupAndRecord(controller, text, options) {
  try {
    const result =
      options === undefined
        ? await controller.lookupPopup(text)
        : await controller.lookupPopup(text, options);
    recordReviewedWord(result, text);
    return result;
  } catch {
    return null;
  }
}

async function lookupAtPointer(controller) {
  if (!lastPointer) return;
  const { doc, x, y } = lastPointer;
  if (typeof controller.resolveLookup === "function") {
    const hovered = await resolveWordAtPoint(doc, x, y, (text) => controller.resolveLookup(text));
    if (hovered?.text) {
      await lookupPopupAndRecord(
        controller,
        hovered.text,
        hovered.rect ? { anchorRect: hovered.rect } : undefined,
      );
    }
    return;
  }
  const hovered = getWordAtPoint(doc, x, y);
  if (hovered?.text) {
    await lookupPopupAndRecord(
      controller,
      hovered.text,
      hovered.rect ? { anchorRect: hovered.rect } : undefined,
    );
  }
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
      clearDictionaryHighlight();
      const button = document.querySelector(
        '.kreader-selection-popup--visible [data-action="dictionary"]',
      );
      if (button && !button.hidden) return button.click();
      const selection = findSelection();
      const text = selection ? String(selection).trim() : "";
      if (text) {
        void lookupPopupAndRecord(controller, text);
        return;
      }
      void lookupAtPointer(controller);
    },
  );
  docs.forEach(listen);
  attachShortcutDocument(document);
}
