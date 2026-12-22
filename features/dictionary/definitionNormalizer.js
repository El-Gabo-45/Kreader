/**
 * Normaliza definiciones provenientes de Yomitan, StarDict, JSON o HTML a
 * texto seguro para mostrar con textContent (nunca se inyecta HTML crudo).
 */

const NAMED_ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  copy: "©",
  reg: "®",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  laquo: "«",
  raquo: "»",
};

function decodeHtmlEntities(text) {
  return String(text ?? "").replace(/&(#x?[0-9a-f]+|[a-z][a-z0-9]+);/gi, (match, entity) => {
    const lower = entity.toLowerCase();
    if (lower.startsWith("#x")) {
      const code = Number.parseInt(lower.slice(2), 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : match;
    }
    if (lower.startsWith("#")) {
      const code = Number.parseInt(lower.slice(1), 10);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : match;
    }
    return NAMED_ENTITIES[lower] ?? match;
  });
}

function normalizeBlockText(text) {
  return String(text ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Convierte HTML sencillo (definiciones de StarDict o diccionarios antiguos)
 * en texto plano legible, descartando scripts y estilos.
 */
export function htmlToText(input) {
  let text = String(input ?? "").replace(/\r\n?/g, "\n");
  if (!text) return "";
  if (!/<\/?[a-z][^>]*>/i.test(text) && !/&[a-z#0-9]+;/i.test(text)) {
    return normalizeBlockText(text);
  }
  text = text.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "");
  text = text.replace(/<br\s*\/?>/gi, "\n");
  text = text.replace(/<\/(p|div|section|article|header|footer|li|tr|h[1-6]|blockquote)>/gi, "\n");
  text = text.replace(/<li\b[^>]*>/gi, "\n• ");
  text = text.replace(/<(td|th)\b[^>]*>/gi, "\t");
  text = text.replace(/<[^>]+>/g, "");
  text = decodeHtmlEntities(text);
  return normalizeBlockText(text);
}

function imagePlaceholder(node) {
  const label = String(
    node?.description || node?.alt || node?.title || node?.path || node?.src || "",
  ).trim();
  return label ? `[Imagen: ${label}]` : "[Imagen]";
}

function flattenRuby(node) {
  const content = Array.isArray(node?.content) ? node.content : [node?.content];
  let base = "";
  let reading = "";
  for (const child of content) {
    if (child && typeof child === "object" && !Array.isArray(child)) {
      if (child.tag === "rt") {
        reading += structuredContentToText(child.content);
        continue;
      }
      if (child.tag === "rp") continue;
    }
    base += structuredContentToText(child);
  }
  return reading ? `${base} (${reading})` : base;
}

function flattenList(node) {
  const ordered = node?.tag === "ol";
  const items = Array.isArray(node?.content) ? node.content : [node?.content];
  const lines = [];
  let counter = 1;
  for (const item of items) {
    const text = structuredContentToText(item?.content ?? item);
    if (!text) continue;
    const lines_ = text.split("\n");
    const marker =
      item?.tag === "li" ? (ordered ? `${counter}. ` : "• ") : ordered ? `${counter}. ` : "• ";
    lines.push(`${marker}${lines_[0]}`);
    for (const extra of lines_.slice(1)) lines.push(extra ? `  ${extra}` : "");
    counter += 1;
  }
  return lines.join("\n");
}

/**
 * Aplana `structured-content` de Yomitan a texto legible conservando listas,
 * párrafos, tablas y ruby de forma razonable.
 */
export function structuredContentToText(content) {
  if (content == null) return "";
  if (typeof content === "string") return content;
  if (typeof content === "number" || typeof content === "boolean") return String(content);
  if (Array.isArray(content)) {
    let output = "";
    for (const item of content) {
      const piece = structuredContentToText(item);
      if (!piece) continue;
      const block = /^\s*$/.test(piece) ? "" : piece;
      output += block;
    }
    return output;
  }
  if (typeof content !== "object") return "";

  if (!content.tag) {
    if (content.type === "image") return imagePlaceholder(content);
    if (typeof content.text === "string") return content.text;
    if ("content" in content) return structuredContentToText(content.content);
    if (Array.isArray(content.content)) return structuredContentToText(content.content);
    return "";
  }

  const tag = String(content.tag).toLowerCase();
  if (tag === "br") return "\n";
  if (tag === "img") return imagePlaceholder(content);
  if (tag === "ruby") return flattenRuby(content);
  if (tag === "rt" || tag === "rp") return "";
  if (tag === "ul" || tag === "ol") return `\n${flattenList(content)}\n`;
  if (tag === "li") {
    const text = structuredContentToText(content.content);
    if (!text) return "";
    return `\n• ${text.split("\n").join("\n  ")}\n`;
  }
  if (tag === "td" || tag === "th") {
    return `${structuredContentToText(content.content)}\t`;
  }
  if (tag === "tr") {
    const cells = Array.isArray(content.content) ? content.content : [content.content];
    const text = cells.map((cell) => structuredContentToText(cell)).join("");
    return `${text.replace(/\t+$/, "")}\n`;
  }
  if (tag === "table") {
    const rows = structuredContentToText(content.content);
    return `\n${rows}\n`;
  }

  const inner = structuredContentToText(content.content);
  if (!inner) return "";
  const blockTags = new Set([
    "p",
    "div",
    "section",
    "article",
    "header",
    "footer",
    "blockquote",
    "details",
    "summary",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
  ]);
  if (blockTags.has(tag)) return `\n${inner}\n`;
  return inner;
}

/**
 * Normaliza un elemento de la lista `definitions` de Yomitan (o cualquier
 * diccionario) a texto visible. Devuelve "" si no aporta contenido.
 */
export function normalizeDefinitionItem(item) {
  if (item == null) return "";
  if (typeof item === "string") return htmlToText(item);
  if (typeof item === "number" || typeof item === "boolean") return String(item);
  if (Array.isArray(item)) {
    if (typeof item[0] === "string" && Array.isArray(item[1])) {
      return `→ ${item[0]}`;
    }
    return normalizeDefinitionItem(item.map((part) => normalizeDefinitionItem(part)).join(" "));
  }
  if (typeof item === "object") {
    if (item.type === "text") return htmlToText(item.text);
    if (item.type === "structured-content") {
      return normalizeBlockText(structuredContentToText(item.content));
    }
    if (item.type === "image") return imagePlaceholder(item);
    if (item.tag) return normalizeBlockText(structuredContentToText(item));
    if (typeof item.text === "string") return htmlToText(item.text);
    if ("content" in item) return normalizeBlockText(structuredContentToText(item.content));
  }
  return "";
}

export function normalizeDefinitionList(definitions) {
  const list = Array.isArray(definitions) ? definitions : [definitions];
  const output = [];
  const seen = new Set();
  for (const item of list) {
    const text = normalizeDefinitionItem(item);
    if (!text) continue;
    const key = text.toLocaleLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    output.push(text);
  }
  return output;
}

/**
 * Interpreta un valor heterogéneo (campo `definition`, `meaning`, etc.) de
 * diccionarios JSON como lista de definiciones.
 */
export function extractCommonDefinitions(value) {
  if (value == null) return [];
  if (typeof value === "string") {
    const text = htmlToText(value);
    return text ? [text] : [];
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return [String(value)];
  }
  if (Array.isArray(value)) {
    const output = [];
    for (const item of value) {
      if (Array.isArray(item) || (item && typeof item === "object")) {
        if (Array.isArray(item) && item.every((part) => typeof part === "string")) {
          for (const part of item) {
            const text = normalizeDefinitionItem(part);
            if (text) output.push(text);
          }
          continue;
        }
        const text = normalizeDefinitionItem(item);
        if (text) output.push(text);
        continue;
      }
      const text = normalizeDefinitionItem(item);
      if (text) output.push(text);
    }
    return output;
  }
  if (typeof value === "object") {
    if (value.type || value.tag) {
      const text = normalizeDefinitionItem(value);
      return text ? [text] : [];
    }
    if (typeof value.text === "string") {
      const hasTranslationKeys = Object.keys(value).some((key) =>
        [
          "translation",
          "translations",
          "definition",
          "definitions",
          "meaning",
          "meanings",
        ].includes(key.toLowerCase()),
      );
      if (!hasTranslationKeys) {
        const text = htmlToText(value.text);
        return text ? [text] : [];
      }
    }
    const entries = [];
    for (const nested of Object.values(value)) {
      const text = normalizeDefinitionItem(nested);
      if (text) entries.push(text);
    }
    return entries;
  }
  return [];
}

export function joinDefinitionTexts(definitions) {
  return (Array.isArray(definitions) ? definitions : [])
    .map((item) => normalizeBlockText(item))
    .filter(Boolean)
    .join("\n");
}
