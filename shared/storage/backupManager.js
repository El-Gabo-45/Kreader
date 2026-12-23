/**
 * Copia de seguridad local de Kreader: exporta e importa las claves de
 * localStorage propias de la app (ajustes, progreso de lectura, anotaciones,
 * catálogos OPDS, etc.) en un único archivo JSON.
 */

import { APP_SETTINGS_KEY, loadAppSettings, normalizeAppSettings } from "./appSettings.js";

export const BACKUP_FORMAT = "kreader-backup";
export const BACKUP_VERSION = 1;
export const BACKUP_KEY_PREFIX = "kreader";

export class BackupError extends Error {
  constructor(code, message, options) {
    super(message, options);
    this.name = "BackupError";
    this.code = code;
  }
}

function getDefaultStorage() {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

export function isKreaderKey(key) {
  return typeof key === "string" && key.startsWith(BACKUP_KEY_PREFIX);
}

export function listStorageKeys(storage) {
  if (!storage) return [];
  const keys = [];
  try {
    if (typeof storage.length === "number" && typeof storage.key === "function") {
      for (let index = 0; index < storage.length; index += 1) {
        const key = storage.key(index);
        if (typeof key === "string") keys.push(key);
      }
      return keys;
    }
  } catch {
    return [];
  }
  return keys;
}

export function collectBackupEntries(storage = getDefaultStorage()) {
  const entries = {};
  for (const key of listStorageKeys(storage)) {
    if (!isKreaderKey(key)) continue;
    try {
      const value = storage.getItem(key);
      if (typeof value === "string") entries[key] = value;
    } catch {
      // Ignorar claves ilegibles sin abortar la copia.
    }
  }
  return entries;
}

export function exportBackup({ storage = getDefaultStorage(), now = () => Date.now() } = {}) {
  const timestamp = Number(now()) || Date.now();
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: timestamp,
    entries: collectBackupEntries(storage),
  };
}

export function serializeBackup(snapshot) {
  return JSON.stringify(snapshot, null, 2);
}

export function parseBackup(input) {
  let data = input;
  if (typeof input === "string") {
    try {
      data = JSON.parse(input);
    } catch {
      throw new BackupError("invalid", "El archivo no contiene un JSON válido.");
    }
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new BackupError("invalid", "El archivo de copia no tiene el formato esperado.");
  }
  if (data.format !== BACKUP_FORMAT) {
    throw new BackupError("invalid", "El archivo no es una copia de seguridad de Kreader.");
  }
  const version = Number(data.version);
  if (!Number.isInteger(version) || version < 1 || version > BACKUP_VERSION) {
    throw new BackupError("unsupported", "La versión de la copia no es compatible.");
  }
  if (
    !data.entries ||
    typeof data.entries !== "object" ||
    Array.isArray(data.entries) ||
    data.entries === null
  ) {
    throw new BackupError("invalid", "La copia no contiene datos restaurables.");
  }

  const entries = {};
  for (const [key, value] of Object.entries(data.entries)) {
    if (!isKreaderKey(key) || typeof value !== "string") {
      throw new BackupError("invalid", "La copia contiene entradas no válidas.");
    }
    entries[key] = value;
  }

  const exportedAt = Number(data.exportedAt);
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: Number.isFinite(exportedAt) && exportedAt > 0 ? exportedAt : 0,
    entries,
  };
}

export function importBackup(input, { storage = getDefaultStorage(), merge = true } = {}) {
  const snapshot = parseBackup(input);
  if (!storage) {
    throw new BackupError("storage", "No hay almacenamiento local disponible en este navegador.");
  }

  if (!merge) {
    for (const key of listStorageKeys(storage)) {
      if (!isKreaderKey(key)) continue;
      try {
        storage.removeItem(key);
      } catch {
        // Continuar con el resto de claves.
      }
    }
  }

  let restored = 0;
  let skipped = 0;
  for (const [key, value] of Object.entries(snapshot.entries)) {
    try {
      storage.setItem(key, value);
      restored += 1;
    } catch {
      skipped += 1;
    }
  }

  // Si la copia traía ajustes, normalizamos el resultado para devolver algo consistente.
  let settings = loadAppSettings(storage);
  if (Object.prototype.hasOwnProperty.call(snapshot.entries, APP_SETTINGS_KEY)) {
    try {
      settings = normalizeAppSettings(JSON.parse(snapshot.entries[APP_SETTINGS_KEY]));
      storage.setItem(APP_SETTINGS_KEY, JSON.stringify(settings));
    } catch {
      // Si la entrada de ajustes está corrupta se mantiene la lectura tolerante.
    }
  }

  return { restored, skipped, settings, entries: Object.keys(snapshot.entries) };
}

export function makeBackupFileName(timestamp = Date.now()) {
  const date = new Date(timestamp);
  const pad = (value) => String(value).padStart(2, "0");
  const stamp = [
    date.getFullYear(),
    pad(date.getMonth() + 1),
    pad(date.getDate()),
    "-",
    pad(date.getHours()),
    pad(date.getMinutes()),
    pad(date.getSeconds()),
  ].join("");
  return `kreader-backup-${stamp}.json`;
}

export function downloadTextFile(
  text,
  fileName,
  {
    documentRef = typeof document !== "undefined" ? document : null,
    urlApi = typeof URL !== "undefined" ? URL : null,
    BlobCtor = typeof Blob !== "undefined" ? Blob : null,
    mimeType = "application/json",
  } = {},
) {
  if (!documentRef || !BlobCtor || typeof urlApi?.createObjectURL !== "function") {
    throw new BackupError("unsupported", "Este navegador no permite descargar archivos.");
  }
  const blob = new BlobCtor([text], { type: mimeType });
  const objectUrl = urlApi.createObjectURL(blob);
  const link = documentRef.createElement("a");
  link.href = objectUrl;
  link.download = fileName;
  link.rel = "noopener";
  link.style.display = "none";
  // El clic sintético para descargar no debe cerrar paneles abiertos que
  // escuchan clics fuera de su contenedor (por ejemplo, el panel de ajustes).
  link.addEventListener("click", (event) => event.stopPropagation());
  documentRef.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    if (typeof urlApi.revokeObjectURL === "function") {
      setTimeout(() => {
        try {
          urlApi.revokeObjectURL(objectUrl);
        } catch {
          // Ignorar revocaciones tardías.
        }
      }, 0);
    }
  }
  return { fileName, blob };
}

export function readFileText(file) {
  if (!file) return Promise.resolve("");
  if (typeof file.text === "function") return file.text();
  return new Promise((resolve, reject) => {
    if (typeof FileReader === "undefined") {
      reject(new BackupError("invalid", "No se puede leer el archivo seleccionado."));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () =>
      reject(reader.error || new BackupError("invalid", "Error al leer el archivo."));
    reader.readAsText(file);
  });
}
