import { describe, it, expect, vi } from "vite-plus/test";
import {
  BACKUP_FORMAT,
  BackupError,
  collectBackupEntries,
  downloadTextFile,
  exportBackup,
  importBackup,
  makeBackupFileName,
  parseBackup,
  serializeBackup,
} from "../../../shared/storage/backupManager.js";

function createMemoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    get length() {
      return data.size;
    },
    key(index) {
      return Array.from(data.keys())[index] ?? null;
    },
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(key, String(value));
    },
    removeItem(key) {
      data.delete(key);
    },
  };
}

describe("backupManager", () => {
  it("exporta solo claves locales de Kreader", () => {
    const storage = createMemoryStorage({
      "kreader:app-settings-v1": '{"theme":"dark"}',
      "kreader:progress:libro": '{"page":4}',
      "ajena:clave": "no",
    });
    expect(collectBackupEntries(storage)).toEqual({
      "kreader:app-settings-v1": '{"theme":"dark"}',
      "kreader:progress:libro": '{"page":4}',
    });
    const snapshot = exportBackup({ storage, now: () => 123456 });
    expect(snapshot.format).toBe(BACKUP_FORMAT);
    expect(snapshot.version).toBe(1);
    expect(snapshot.exportedAt).toBe(123456);
    expect(Object.keys(snapshot.entries)).toHaveLength(2);
    expect(parseBackup(serializeBackup(snapshot))).toEqual(snapshot);
  });

  it("importa copias fusionando sin borrar claves existentes y normaliza ajustes", () => {
    const storage = createMemoryStorage({
      "kreader:progress:a": "viejo",
      "kreader:opds-catalogs-v1": "[]",
      ajena: "intacta",
    });
    const snapshot = {
      format: BACKUP_FORMAT,
      version: 1,
      exportedAt: 999,
      entries: {
        "kreader:progress:a": "nuevo",
        "kreader:app-settings-v1": JSON.stringify({
          theme: "light",
          accentColor: "abc",
          pdfScale: 2.5,
          epubFontSize: 140,
          syncEnabled: false,
        }),
      },
    };
    const result = importBackup(JSON.stringify(snapshot), { storage });
    expect(result.restored).toBe(2);
    expect(result.skipped).toBe(0);
    expect(storage.getItem("kreader:progress:a")).toBe("nuevo");
    expect(storage.getItem("kreader:opds-catalogs-v1")).toBe("[]");
    expect(storage.getItem("ajena")).toBe("intacta");
    expect(result.settings).toMatchObject({
      theme: "light",
      accentColor: "#aabbcc",
      pdfScale: 2.5,
      epubFontSize: 140,
      syncEnabled: false,
    });

    const replaced = importBackup(
      {
        format: BACKUP_FORMAT,
        version: 1,
        entries: { "kreader:progress:b": "solo" },
      },
      { storage, merge: false },
    );
    expect(replaced.restored).toBe(1);
    expect(storage.getItem("kreader:progress:a")).toBeNull();
    expect(storage.getItem("kreader:opds-catalogs-v1")).toBeNull();
    expect(storage.getItem("kreader:progress:b")).toBe("solo");
    expect(storage.getItem("ajena")).toBe("intacta");
  });

  it("rechaza copias inválidas o de versión no soportada", () => {
    expect(() => parseBackup("{no json")).toThrow(BackupError);
    expect(() => parseBackup({ format: "otra-cosa", version: 1, entries: {} })).toThrow(
      "no es una copia de seguridad de Kreader",
    );
    expect(() => parseBackup({ format: BACKUP_FORMAT, version: 99, entries: {} })).toThrow(
      "versión",
    );
    expect(() =>
      parseBackup({ format: BACKUP_FORMAT, version: 1, entries: { ajena: "x" } }),
    ).toThrow(BackupError);
  });

  it("genera nombres de archivo con fecha local", () => {
    const name = makeBackupFileName(new Date(2026, 0, 2, 3, 4, 5).getTime());
    expect(name).toBe("kreader-backup-20260102-030405.json");
  });

  it("descarga sin propagar el clic a listeners externos (no cierra paneles)", () => {
    let clicked = false;
    const link = {
      style: {},
      addEventListener: vi.fn(),
      click: vi.fn(() => {
        clicked = true;
      }),
      remove: vi.fn(),
    };
    const fakeDocument = {
      createElement: vi.fn(() => link),
      body: { appendChild: vi.fn() },
    };
    const fakeUrl = {
      createObjectURL: vi.fn(() => "blob:test"),
      revokeObjectURL: vi.fn(),
    };
    class FakeBlob {
      constructor(parts, options) {
        this.parts = parts;
        this.type = options.type;
      }
    }
    const result = downloadTextFile("hola", "copia.json", {
      documentRef: fakeDocument,
      urlApi: fakeUrl,
      BlobCtor: FakeBlob,
    });
    expect(clicked).toBe(true);
    expect(link.download).toBe("copia.json");
    expect(fakeDocument.body.appendChild).toHaveBeenCalledWith(link);
    expect(link.addEventListener).toHaveBeenCalledWith("click", expect.any(Function));
    const handler = link.addEventListener.mock.calls[0][1];
    const event = { stopPropagation: vi.fn() };
    handler(event);
    expect(event.stopPropagation).toHaveBeenCalled();
    expect(link.remove).toHaveBeenCalled();
    expect(result.fileName).toBe("copia.json");
  });

  it("propaga errores de almacenamiento al importar si se agotan cuotas", () => {
    const storage = createMemoryStorage();
    vi.spyOn(storage, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceeded");
    });
    const result = importBackup(
      { format: BACKUP_FORMAT, version: 1, entries: { "kreader:x": "1" } },
      { storage },
    );
    expect(result.restored).toBe(0);
    expect(result.skipped).toBe(1);
  });
});
