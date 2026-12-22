import { describe, it, expect, vi } from "vite-plus/test";
import {
  captureDroppedItems,
  collectDirectoryBookFiles,
  ensureReadPermission,
  getFileListRootName,
  getRelativePathForFile,
  hasDraggedFiles,
  isSameDirectoryHandle,
  queryReadPermission,
  resolveHandlePath,
  shouldSkipEntry,
} from "../../../features/library/librarySources.js";

function makeFileHandle(name, file) {
  return { kind: "file", name, getFile: async () => file };
}

function makeDirectoryHandle(name, children = [], options = {}) {
  const handle = Object.assign(Object.create({ fakeHandle: true }), {
    kind: "directory",
    name,
    children,
    async *entries() {
      for (const child of this.children) yield [child.name, child];
    },
    async getDirectoryHandle(target) {
      const child = this.children.find((item) => item.kind === "directory" && item.name === target);
      if (!child) throw new Error(`Carpeta no encontrada: ${target}`);
      return child;
    },
    async getFileHandle(target) {
      const child = this.children.find((item) => item.kind === "file" && item.name === target);
      if (!child) throw new Error(`Archivo no encontrado: ${target}`);
      return child;
    },
    ...options,
  });
  return handle;
}

describe("librarySources: recorrido de carpetas", () => {
  const file = (name, size = 10) => {
    return new File(["x".repeat(size)], name, {
      lastModified: 123,
      type: "application/octet-stream",
    });
  };

  it("ignora entradas ocultas y carpetas del sistema", () => {
    expect(shouldSkipEntry(".oculto.pdf")).toBe(true);
    expect(shouldSkipEntry("._recurso.pdf")).toBe(true);
    expect(shouldSkipEntry("node_modules", { isDirectory: true })).toBe(true);
    expect(shouldSkipEntry("__MACOSX", { isDirectory: true })).toBe(true);
    expect(shouldSkipEntry("node_modules")).toBe(false);
    expect(shouldSkipEntry("")).toBe(true);
  });

  it("recolecta libros soportados de forma recursiva con rutas ordenadas", async () => {
    const pdf = makeFileHandle("b.pdf", file("b.pdf"));
    const epub = makeFileHandle("a.epub", file("a.epub"));
    const txt = makeFileHandle("notas.txt", file("notas.txt"));
    const hidden = makeFileHandle(".oculto.pdf", file(".oculto.pdf"));
    const sub = makeDirectoryHandle("sub", [
      makeFileHandle("cuento.fb2.zip", file("cuento.fb2.zip")),
      makeFileHandle("ignorar.png", file("ignorar.png")),
    ]);
    const skippedDir = makeDirectoryHandle("node_modules", [pdf]);
    const root = makeDirectoryHandle("Biblioteca", [pdf, txt, hidden, sub, skippedDir, epub]);

    const onFound = vi.fn();
    const entries = await collectDirectoryBookFiles(root, { onFound });
    expect(entries.map((entry) => entry.relativePath)).toEqual([
      "a.epub",
      "b.pdf",
      "sub/cuento.fb2.zip",
    ]);
    expect(entries[0].file.name).toBe("a.epub");
    expect(onFound).toHaveBeenCalledTimes(3);
  });

  it("continúa si un archivo falla y avisa con onError", async () => {
    const bad = {
      kind: "file",
      name: "roto.pdf",
      getFile: async () => {
        throw new Error("no se puede leer");
      },
    };
    const good = makeFileHandle("bien.pdf", file("bien.pdf"));
    const root = makeDirectoryHandle("Raíz", [bad, good]);
    const onError = vi.fn();
    const entries = await collectDirectoryBookFiles(root, { onError });
    expect(entries.map((entry) => entry.relativePath)).toEqual(["bien.pdf"]);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0].relativePath).toBe("roto.pdf");
  });

  it("respeta el límite de profundidad", async () => {
    const deepFile = makeFileHandle("profundo.pdf", file("profundo.pdf"));
    const level2 = makeDirectoryHandle("nivel2", [deepFile]);
    const level1 = makeDirectoryHandle("nivel1", [level2]);
    const root = makeDirectoryHandle("Raíz", [level1]);
    expect(await collectDirectoryBookFiles(root, { maxDepth: 1 })).toEqual([]);
    expect(await collectDirectoryBookFiles(root, { maxDepth: 2 })).toHaveLength(1);
  });

  it("lanza error si la carpeta no se puede enumerar", async () => {
    await expect(collectDirectoryBookFiles({ kind: "directory", name: "x" })).rejects.toThrow(
      "enumerar",
    );
  });
});

describe("librarySources: permisos y rutas", () => {
  it("consulta y solicita permisos de lectura", async () => {
    expect(await queryReadPermission(null)).toBe("denied");
    expect(await queryReadPermission({})).toBe("granted");

    const handle = {
      queryPermission: vi.fn(async () => "prompt"),
      requestPermission: vi.fn(async () => "granted"),
    };
    expect(await queryReadPermission(handle)).toBe("prompt");
    expect(await ensureReadPermission(handle)).toBe(false);
    expect(handle.requestPermission).not.toHaveBeenCalled();
    expect(await ensureReadPermission(handle, { interactive: true })).toBe(true);
    expect(handle.requestPermission).toHaveBeenCalledWith({ mode: "read" });

    const denied = {
      queryPermission: vi.fn(async () => "denied"),
      requestPermission: vi.fn(async () => "granted"),
    };
    expect(await ensureReadPermission(denied, { interactive: true })).toBe(false);
    expect(denied.requestPermission).not.toHaveBeenCalled();

    const throwing = {
      queryPermission: vi.fn(async () => {
        throw new Error("fallo");
      }),
      requestPermission: vi.fn(async () => {
        throw new Error("fallo");
      }),
    };
    expect(await queryReadPermission(throwing)).toBe("prompt");
    expect(await ensureReadPermission(throwing, { interactive: true })).toBe(false);
  });

  it("compara handles y resuelve rutas anidadas", async () => {
    const file = new File(["pdf"], "libro.pdf");
    const leaf = makeFileHandle("libro.pdf", file);
    const nested = makeDirectoryHandle("Sub", [leaf]);
    const root = makeDirectoryHandle("Raíz", [nested]);

    expect(await resolveHandlePath(root, "Sub/libro.pdf")).toBe(file);
    await expect(resolveHandlePath(root, "Sub/otro.pdf")).rejects.toThrow("otro.pdf");
    await expect(resolveHandlePath(root, "Otra/libro.pdf")).rejects.toThrow("Otra");
    await expect(resolveHandlePath(root, "")).rejects.toThrow("vacía");
    await expect(resolveHandlePath({ kind: "directory" }, "libro.pdf")).rejects.toThrow(
      "abrir archivos",
    );

    const first = { kind: "directory", name: "A", isSameEntry: async () => true };
    const second = { kind: "directory", name: "B" };
    expect(await isSameDirectoryHandle(first, second)).toBe(true);
    expect(await isSameDirectoryHandle({ name: "A" }, { name: "A" })).toBe(true);
    expect(await isSameDirectoryHandle({ name: "A" }, { name: "B" })).toBe(false);
    expect(await isSameDirectoryHandle(null, second)).toBe(false);
    const failing = {
      name: "A",
      isSameEntry: async () => {
        throw new Error("x");
      },
    };
    expect(await isSameDirectoryHandle(failing, second)).toBe(false);
  });
});

describe("librarySources: selección y arrastrar/soltar", () => {
  it("calcula la carpeta raíz y rutas relativas de un FileList", () => {
    const files = [
      { name: "a.pdf", webkitRelativePath: "MiCarpeta/sub/a.pdf" },
      { name: "b.pdf", webkitRelativePath: "MiCarpeta/b.pdf" },
    ];
    expect(getFileListRootName(files)).toBe("MiCarpeta");
    expect(getFileListRootName([{ name: "suelto.pdf" }])).toBe("");
    expect(getRelativePathForFile(files[0], "MiCarpeta")).toBe("sub/a.pdf");
    expect(getRelativePathForFile(files[1], "Otra")).toBe("MiCarpeta/b.pdf");
    expect(getRelativePathForFile({ name: "suelto.pdf" })).toBe("suelto.pdf");
  });

  it("detecta archivos arrastrados y captura handles y archivos", async () => {
    expect(hasDraggedFiles(null)).toBe(false);
    expect(hasDraggedFiles({ types: ["Files"], items: [] })).toBe(true);
    expect(hasDraggedFiles({ types: [], items: [{ kind: "file" }] })).toBe(true);
    expect(hasDraggedFiles({ types: [], items: [{ kind: "string" }] })).toBe(false);

    const handle = { kind: "directory", name: "Carpeta" };
    const item = {
      kind: "file",
      getAsFileSystemHandle: vi.fn(async () => handle),
    };
    const file = new File(["pdf"], "a.pdf");
    const captured = captureDroppedItems({ items: [item], files: [file] });
    expect(captured.files).toEqual([file]);
    expect(await Promise.all(captured.handlePromises)).toEqual([handle]);

    const failingItem = {
      kind: "file",
      getAsFileSystemHandle: vi.fn(async () => {
        throw new Error("sin handle");
      }),
    };
    const plainItem = { kind: "file" };
    const fallback = captureDroppedItems({ items: [failingItem, plainItem], files: [file] });
    expect(await Promise.all(fallback.handlePromises)).toEqual([null, null]);
    expect(fallback.files).toEqual([file]);
    expect(captureDroppedItems(null)).toEqual({ handlePromises: [], files: [] });
  });
});
