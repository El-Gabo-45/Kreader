/**
 * Mapea el texto visible de un documento (capa de texto PDF o cuerpo HTML de
 * EPUB) a posiciones reales del DOM para poder resaltar exactamente el
 * fragmento que se está narrando.
 *
 * El texto normalizado se construye una sola vez; cada carácter conserva la
 * referencia al nodo de texto y al desplazamiento que lo originó.
 */

const SKIP_TAGS = new Set(["head", "noscript", "script", "style", "svg", "template"]);

const BLOCK_TAGS = new Set([
  "address",
  "article",
  "aside",
  "blockquote",
  "caption",
  "dd",
  "div",
  "dl",
  "dt",
  "figcaption",
  "figure",
  "footer",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hr",
  "li",
  "main",
  "ol",
  "p",
  "pre",
  "section",
  "table",
  "tr",
  "ul",
]);

const INVISIBLE_RE = /[\u200B-\u200D\uFEFF]/;
const PUNCTUATION_AFTER_SPACE_RE = /^[.,;:!?…)\]}»”’]$/;
const START_TO_START = 0;
const END_TO_END = 2;

function appendSynthetic(entries, kind, doc = null) {
  entries.push({ synthetic: kind, doc });
}

function appendTextNode(entries, node, doc) {
  const value = String(node.nodeValue || "");
  for (let offset = 0; offset < value.length; offset += 1) {
    entries.push({ char: value[offset], node, offset, doc });
  }
}

function shouldSeparatePdfSpan(element) {
  const parent = element?.parentElement;
  if (!parent) return false;
  if (!parent.classList?.contains("textLayer")) return false;
  return element.matches?.("span, .ocr-text-span") ?? false;
}

function walkDom(root, entries, options = {}) {
  if (!root) return;
  const separatorFor = options.separatorFor || shouldSeparatePdfSpan;

  const visit = (node) => {
    if (!node) return;
    if (node.nodeType === 3) {
      appendTextNode(entries, node, node.ownerDocument || root.ownerDocument || null);
      return;
    }
    if (node.nodeType === 9) {
      visit(node.body || node.documentElement);
      return;
    }
    if (node.nodeType !== 1 && node.nodeType !== 11) return;

    if (node.nodeType === 1) {
      const tag = String(node.tagName || "").toLowerCase();
      if (SKIP_TAGS.has(tag)) return;
      if (tag === "br") {
        appendSynthetic(entries, "newline", node.ownerDocument);
        return;
      }
    }

    const isElement = node.nodeType === 1;
    const isBlock = isElement && BLOCK_TAGS.has(String(node.tagName || "").toLowerCase());
    if (isBlock) appendSynthetic(entries, "newline", node.ownerDocument);

    const children = node.childNodes || [];
    for (let index = 0; index < children.length; index += 1) {
      visit(children[index]);
    }

    if (isBlock) appendSynthetic(entries, "newline", node.ownerDocument);
    if (isElement && separatorFor(node)) {
      appendSynthetic(entries, "space", node.ownerDocument);
    }
  };

  visit(root);
}

/**
 * Normaliza una secuencia de caracteres/separadores manteniendo el mapa de
 * posiciones. Se colapsan espacios, se eliminan invisibles y se convierte
 * cualquier bloque de espacios con salto de línea en un único salto.
 */
function normalizeEntries(entries) {
  let text = "";
  const positions = [];
  let pending = null;
  let pendingPosition = null;

  const flushPending = (entry) => {
    if (!pending || text.length === 0) {
      pending = null;
      pendingPosition = null;
      return;
    }
    if (pending === "newline") {
      if (!text.endsWith("\n") && !PUNCTUATION_AFTER_SPACE_RE.test(entry.char)) {
        text += "\n";
        positions.push(pendingPosition || positionOf(entry));
      }
    } else if (!text.endsWith(" ") && !PUNCTUATION_AFTER_SPACE_RE.test(entry.char)) {
      text += " ";
      positions.push(pendingPosition || positionOf(entry));
    }
    pending = null;
    pendingPosition = null;
  };

  for (const entry of entries) {
    if (entry.synthetic) {
      if (text.length === 0) continue;
      if (entry.synthetic === "newline") pending = "newline";
      else if (pending !== "newline") pending = "space";
      if (!pendingPosition) {
        pendingPosition = {
          node: null,
          offset: 0,
          doc: entry.doc || null,
          synthetic: true,
        };
      }
      continue;
    }

    const char = entry.char;
    if (!char || INVISIBLE_RE.test(char)) continue;
    if (char === "\r") continue;

    if (char === "\n") {
      if (text.length > 0) {
        pending = "newline";
        if (!pendingPosition) pendingPosition = positionOf(entry);
      }
      continue;
    }
    if (/\s/.test(char)) {
      if (text.length > 0 && pending !== "newline") {
        pending = "space";
        if (!pendingPosition) pendingPosition = positionOf(entry);
      }
      continue;
    }

    if (pending) {
      flushPending(entry);
      if (pending) {
        // El separador fue descartado (por ejemplo antes de puntuación).
        pending = null;
        pendingPosition = null;
      }
    }

    text += char;
    positions.push(positionOf(entry));
  }

  return { text, positions };
}

function positionOf(entry) {
  return {
    node: entry.node,
    offset: entry.offset,
    doc: entry.doc || entry.node?.ownerDocument || null,
  };
}

/**
 * Construye un mapa de texto normalizado para un nodo raíz (o lista de raíces).
 * Acepta un Document, un Element o un array de documentos/raíces.
 */
export function buildDomTextMap(rootOrRoots, options = {}) {
  const roots = Array.isArray(rootOrRoots) ? rootOrRoots : [rootOrRoots];
  const entries = [];
  let doc = options.doc || null;

  roots.forEach((root, index) => {
    if (!root) return;
    if (index > 0) appendSynthetic(entries, "newline", root.ownerDocument || doc || null);
    if (!doc) doc = root.nodeType === 9 ? root : root.ownerDocument || null;
    walkDom(root, entries, options);
  });

  const { text, positions } = normalizeEntries(entries);
  return {
    text,
    positions,
    doc: doc || (typeof document !== "undefined" ? document : null),
  };
}

/** Devuelve una copia del mapa comenzando en el índice indicado. */
export function sliceTextMap(map, startIndex = 0, endIndex = null) {
  if (!map) return { text: "", positions: [], doc: null };
  const total = map.text.length;
  const safeStart = Math.max(0, Math.min(Number(startIndex) || 0, total));
  const safeEnd =
    endIndex == null ? total : Math.max(safeStart, Math.min(Number(endIndex) || 0, total));
  return {
    ...map,
    text: map.text.slice(safeStart, safeEnd),
    positions: (map.positions || []).slice(safeStart, safeEnd),
  };
}

/**
 * Calcula el índice normalizado donde comienza una selección DOM.
 * Si la selección no pertenece al documento del mapa, devuelve 0.
 */
export function findSelectionStartIndex(map, range) {
  if (!map || !range?.startContainer) return 0;
  const clientDoc = range.startContainer.ownerDocument || map.doc;
  let fallback = map.text.length;

  for (let index = 0; index < (map.positions || []).length; index += 1) {
    const pos = map.positions[index];
    if (!pos?.node) continue;
    if (clientDoc && pos.node.ownerDocument !== clientDoc) continue;
    const doc = pos.node.ownerDocument || pos.doc;
    if (!doc?.createRange) continue;
    try {
      const point = doc.createRange();
      point.setStart(pos.node, pos.offset);
      point.collapse(true);
      const cmp = range.compareBoundaryPoints(START_TO_START, point);
      if (cmp <= 0) return index;
    } catch {
      // Un nodo desconectado o de otro documento se ignora.
    }
  }
  return fallback;
}

/** Recorta el mapa para que empiece en la posición inicial de una selección. */
export function sliceTextMapFromSelection(map, range) {
  if (!map || !range) return map;
  const start = findSelectionStartIndex(map, range);
  return sliceTextMap(map, start);
}

/**
 * Recorta el mapa al rango DOM visible (por ejemplo, la página actual de un
 * EPUB reflowable o una selección). Devuelve null si el rango no pertenece al
 * documento o no abarca ningún carácter del mapa.
 */
export function sliceTextMapByRange(map, range) {
  if (!map || !range?.startContainer || !range?.endContainer) return null;
  const positions = map.positions || [];
  if (positions.length === 0) return null;

  const clientDoc = range.startContainer.ownerDocument || map.doc;
  let startIndex = -1;
  let endIndex = -1;

  for (let index = 0; index < positions.length; index += 1) {
    const pos = positions[index];
    if (!pos?.node) continue;
    if (clientDoc && pos.node.ownerDocument !== clientDoc) continue;
    const doc = pos.node.ownerDocument || pos.doc;
    if (!doc?.createRange) continue;
    try {
      const point = doc.createRange();
      point.setStart(pos.node, pos.offset);
      point.collapse(true);
      if (startIndex === -1 && range.compareBoundaryPoints(START_TO_START, point) <= 0) {
        startIndex = index;
      }
      if (range.compareBoundaryPoints(END_TO_END, point) > 0) {
        endIndex = index + 1;
      }
    } catch {
      // Un nodo desconectado o de otro documento se ignora.
    }
  }

  if (startIndex === -1 || endIndex === -1 || endIndex <= startIndex) return null;
  return sliceTextMap(map, startIndex, endIndex);
}

const searchIndexCache = new WeakMap();

function getSearchIndex(map) {
  const text = String(map?.text ?? "");
  const cached = searchIndexCache.get(map);
  if (cached && cached.raw === text) return cached;

  let norm = "";
  let orig = [];
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (/\s/.test(char)) continue;
    norm += char;
    orig.push(index);
  }

  const result = { raw: text, norm, orig };
  searchIndexCache.set(map, result);
  return result;
}

/**
 * Busca un fragmento normalizado dentro del texto del mapa. Tolera diferencias
 * de espacios y saltos de línea (los fragmentos TTS pueden juntar o separar
 * frases con espacios donde el DOM no los tiene) y devuelve el rango de
 * índices [start, end) del texto original o null si no se encuentra.
 */
export function findFragmentRange(map, fragment, fromIndex = 0) {
  if (!map?.text || !fragment) return null;
  const needle = String(fragment).replace(/\s+/g, "");
  if (!needle) return null;

  const { norm, orig } = getSearchIndex(map);
  if (norm.length === 0 || orig.length === 0) return null;

  const minimum = Math.max(0, Number(fromIndex) || 0);
  let low = 0;
  let high = orig.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (orig[middle] < minimum) low = middle + 1;
    else high = middle;
  }

  const found = norm.indexOf(needle, low);
  if (found < 0) return null;
  const last = found + needle.length - 1;
  return { start: orig[found], end: orig[last] + 1 };
}

/**
 * Agrupa las posiciones de un rango de texto en Rangos DOM por documento.
 * Devuelve una lista de `{ range, doc }`; los fragmentos suelen estar dentro
 * de un único documento, pero un EPUB puede tener varios iframes montados.
 */
export function createDomRangesForSpan(map, start, end) {
  if (!map || !Array.isArray(map.positions)) return [];
  const from = Math.max(0, Number(start) || 0);
  const to = Math.min(Number(end) || 0, map.positions.length);
  if (from >= to) return [];

  const groups = [];
  let current = null;

  for (let index = from; index < to; index += 1) {
    const pos = map.positions[index];
    if (!pos?.node) continue;
    const doc = pos.node.ownerDocument || pos.doc;
    if (!doc) continue;
    if (!current || current.doc !== doc) {
      current = { doc, first: pos, last: pos };
      groups.push(current);
    } else {
      current.last = pos;
    }
  }

  const ranges = [];
  for (const group of groups) {
    if (!group.first?.node || !group.last?.node) continue;
    try {
      const range = group.doc.createRange();
      range.setStart(group.first.node, group.first.offset);
      range.setEnd(group.last.node, group.last.offset + 1);
      ranges.push({ range, doc: group.doc });
    } catch {
      // Posiciones inválidas (nodo reemplazado durante la lectura): se omite.
    }
  }
  return ranges;
}

/** Crea un mapa simple sin referencias DOM (fuentes de texto plano). */
export function createPlainTextMap(text, doc = null) {
  const normalized = String(text ?? "");
  return {
    text: normalized,
    positions: [],
    doc,
  };
}
