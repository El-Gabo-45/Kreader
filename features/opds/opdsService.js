/**
 * Servicio OPDS local-first: descarga catálogos y libros mediante fetch y los
 * importa a la biblioteca usando el servicio existente. Gestiona errores de
 * red/CORS con mensajes claros en español.
 */

import { getFormatForFileName, getMimeTypeForFormat } from "../library/libraryModel.js";
import {
  OpdsError,
  getFormatFromMediaType,
  normalizeCatalogUrl,
  parseOpdsFeed,
} from "./opdsModel.js";

function defaultFetch(...args) {
  if (typeof fetch !== "function") {
    throw new OpdsError("unsupported", "Este navegador no permite descargar catálogos OPDS.");
  }
  return fetch(...args);
}

function readBlobAsText(blob) {
  if (!blob) return Promise.resolve("");
  if (typeof blob.text === "function") return blob.text();
  return new Promise((resolve, reject) => {
    if (typeof FileReader === "undefined") {
      reject(new OpdsError("invalid", "No se puede leer el archivo seleccionado."));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () =>
      reject(reader.error || new OpdsError("invalid", "Error al leer el archivo."));
    reader.readAsText(blob);
  });
}

function safetyUrlForRequest(url) {
  try {
    return normalizeCatalogUrl(url);
  } catch {
    throw new OpdsError(
      "invalid",
      "El enlace del catálogo no es una URL http/https válida. Si abriste un archivo local, usa enlaces absolutos.",
    );
  }
}

function headerValue(response, name) {
  try {
    return response?.headers?.get?.(name) || "";
  } catch {
    return "";
  }
}

export function extractDownloadFileName({
  contentDisposition = "",
  url = "",
  title = "",
  format = "",
} = {}) {
  const header = String(contentDisposition || "");
  let name = "";
  const extended = header.match(/filename\*\s*=\s*([^;]+)/i);
  if (extended) {
    const raw = extended[1]
      .trim()
      .replace(/^UTF-8''/i, "")
      .replace(/^"|"$/g, "");
    try {
      name = decodeURIComponent(raw);
    } catch {
      name = raw;
    }
  }
  if (!name) {
    const plain = header.match(/filename\s*=\s*"?([^";]+)"?/i);
    if (plain) name = plain[1].trim();
  }
  if (!name) {
    try {
      const parsed = new URL(url);
      name = decodeURIComponent(parsed.pathname.split("/").pop() || "");
    } catch {
      name = String(url || "")
        .split(/[?#]/)[0]
        .split("/")
        .pop()
        .replace(/^.*%2F/i, "");
    }
  }
  // Las URLs tipo /descargar?id=123 no aportan un nombre útil: preferimos el título.
  if (name && !getFormatForFileName(name) && !/\.[a-z0-9]{2,5}$/i.test(name)) {
    name = "";
  }
  if (!name) {
    const cleanTitle = String(title || "libro")
      .split("")
      .map((char) => (char.charCodeAt(0) < 32 || /[\\/:*?"<>|]/.test(char) ? " " : char))
      .join("")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 90);
    name = cleanTitle || "libro";
  }
  name = name.split(/[\\/]/).pop().trim();
  const existingFormat = getFormatForFileName(name);
  if (!existingFormat && format) name = `${name}.${format}`;
  return name || `libro${format ? `.${format}` : ""}`;
}

export function createOpdsService({
  fetchImpl = defaultFetch,
  importFiles = null,
  now = () => Date.now(),
} = {}) {
  async function request(url, { accept = "*/*" } = {}) {
    const safeUrl = safetyUrlForRequest(url);
    if (typeof fetchImpl !== "function") {
      throw new OpdsError("unsupported", "No hay un cliente HTTP disponible.");
    }
    let response;
    try {
      response = await fetchImpl(safeUrl, {
        headers: { Accept: accept },
        redirect: "follow",
      });
    } catch (error) {
      throw new OpdsError(
        "network",
        "No se pudo conectar con el catálogo. Revisa la URL, tu conexión o que el servidor permita CORS.",
        { cause: error },
      );
    }
    if (!response) {
      throw new OpdsError("network", "El servidor no devolvió respuesta.");
    }
    if (response.ok === false) {
      const status = response.status ?? "desconocido";
      throw new OpdsError(
        "http",
        `El catálogo respondió con error ${status}. Comprueba la URL o inténtalo más tarde.`,
      );
    }
    return { response, url: response.url || safeUrl };
  }

  async function loadFeed(url) {
    const { response, url: finalUrl } = await request(url, {
      accept:
        "application/atom+xml, application/opds+json, application/xml;q=0.9, application/json;q=0.8, */*;q=0.1",
    });
    let text;
    try {
      text = await response.text();
    } catch (error) {
      throw new OpdsError("invalid", "No se pudo leer el contenido del catálogo.", {
        cause: error,
      });
    }
    const contentType = headerValue(response, "content-type");
    return parseOpdsFeed(text, { contentType, baseUrl: finalUrl });
  }

  async function loadLocalFeed(file, { baseUrl = "" } = {}) {
    if (!file) throw new OpdsError("invalid", "Selecciona un archivo de catálogo OPDS.");
    let text;
    try {
      text = await readBlobAsText(file);
    } catch (error) {
      if (error instanceof OpdsError) throw error;
      throw new OpdsError("invalid", "No se pudo leer el archivo OPDS.", { cause: error });
    }
    return parseOpdsFeed(text, { contentType: file.type || "", baseUrl });
  }

  async function downloadEntry(entry, acquisition = null) {
    const link = acquisition || entry?.acquisitions?.[0] || null;
    if (!link?.href) {
      throw new OpdsError("invalid", "El libro no tiene un enlace de descarga válido.");
    }
    const accept = [link.type, "application/pdf", "application/epub+zip", "*/*"]
      .filter(Boolean)
      .join(", ");
    const { response, url } = await request(link.href, { accept });
    let blob;
    try {
      blob = typeof response.blob === "function" ? await response.blob() : null;
    } catch (error) {
      throw new OpdsError("network", "No se pudo descargar el archivo del libro.", {
        cause: error,
      });
    }
    if (!blob) {
      throw new OpdsError("network", "El servidor no devolvió el archivo del libro.");
    }
    const format =
      link.format || getFormatFromMediaType(link.type) || getFormatForFileName(url) || "";
    if (!format) {
      throw new OpdsError("unsupported", "El formato del libro descargado no es compatible.");
    }
    const fileName = extractDownloadFileName({
      contentDisposition: headerValue(response, "content-disposition"),
      url,
      title: entry?.title || link.title || "",
      format,
    });
    const type =
      link.type || getMimeTypeForFormat(format) || blob.type || "application/octet-stream";
    if (typeof File !== "function") {
      throw new OpdsError("unsupported", "Este navegador no permite crear archivos para importar.");
    }
    return new File([blob], fileName, { type, lastModified: now() });
  }

  async function importEntry(entry, acquisition = null, { catalogName = "" } = {}) {
    if (typeof importFiles !== "function") {
      throw new OpdsError("unsupported", "La biblioteca no está disponible para importar libros.");
    }
    const file = await downloadEntry(entry, acquisition);
    const result = await importFiles([file], {
      createSource: true,
      rootName: catalogName || "Catálogos OPDS",
    });
    return {
      file,
      result,
      added: Number(result?.added) || 0,
      updated: Number(result?.updated) || 0,
      skipped: Number(result?.skipped) || 0,
      ignored: Number(result?.ignored) || 0,
    };
  }

  return {
    loadFeed,
    loadLocalFeed,
    downloadEntry,
    importEntry,
  };
}
