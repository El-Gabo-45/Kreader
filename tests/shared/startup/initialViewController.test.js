import { describe, it, expect, vi } from "vite-plus/test";
import { resolveInitialView } from "../../../shared/startup/initialViewController.js";

describe("resolveInitialView", () => {
  it("restaura el último documento sin abrir la biblioteca", async () => {
    const file = { name: "libro.pdf" };
    const loadLastDocument = vi.fn(async () => ({ file, docType: "pdf" }));
    const loadDocument = vi.fn(async () => true);
    const openLibrary = vi.fn();

    const result = await resolveInitialView({
      loadLastDocument,
      loadDocument,
      openLibrary,
    });

    expect(result).toBe("document");
    expect(loadDocument).toHaveBeenCalledWith(file);
    expect(openLibrary).not.toHaveBeenCalled();
  });

  it("abre la biblioteca si la última vista fue la biblioteca aunque haya un libro previo", async () => {
    const loadLastDocument = vi.fn(async () => ({ file: { name: "libro.pdf" } }));
    const loadDocument = vi.fn(async () => true);
    const openLibrary = vi.fn(async () => {});

    const result = await resolveInitialView({
      loadLastView: vi.fn(async () => "library"),
      loadLastDocument,
      loadDocument,
      openLibrary,
    });

    expect(result).toBe("library");
    expect(openLibrary).toHaveBeenCalledTimes(1);
    expect(loadLastDocument).not.toHaveBeenCalled();
    expect(loadDocument).not.toHaveBeenCalled();
  });

  it("restaura el libro cuando la última vista fue el documento", async () => {
    const file = { name: "libro.epub" };
    const loadLastDocument = vi.fn(async () => ({ file, docType: "epub" }));
    const loadDocument = vi.fn(async () => true);
    const openLibrary = vi.fn();

    const result = await resolveInitialView({
      loadLastView: vi.fn(async () => "document"),
      loadLastDocument,
      loadDocument,
      openLibrary,
    });

    expect(result).toBe("document");
    expect(loadDocument).toHaveBeenCalledWith(file);
    expect(openLibrary).not.toHaveBeenCalled();
  });

  it("abre la biblioteca cuando todavía no hay lectura previa", async () => {
    const loadDocument = vi.fn();
    const openLibrary = vi.fn();

    const result = await resolveInitialView({
      loadLastDocument: vi.fn(async () => null),
      loadDocument,
      openLibrary,
    });

    expect(result).toBe("library");
    expect(loadDocument).not.toHaveBeenCalled();
    expect(openLibrary).toHaveBeenCalledTimes(1);
  });

  it("vuelve a la biblioteca si el último documento no se puede restaurar", async () => {
    const loadDocument = vi.fn(async () => false);
    const openLibrary = vi.fn();

    const result = await resolveInitialView({
      loadLastDocument: vi.fn(async () => ({ file: { name: "roto.pdf" } })),
      loadDocument,
      openLibrary,
    });

    expect(result).toBe("library");
    expect(loadDocument).toHaveBeenCalledTimes(1);
    expect(openLibrary).toHaveBeenCalledTimes(1);
  });

  it("respeta una apertura manual hecha durante el arranque", async () => {
    const loadLastDocument = vi.fn(async () => ({ file: { name: "libro.pdf" } }));
    const loadDocument = vi.fn();
    const openLibrary = vi.fn();

    const result = await resolveInitialView({
      loadLastDocument,
      loadDocument,
      openLibrary,
      isManualOpen: () => true,
    });

    expect(result).toBe("manual");
    expect(loadLastDocument).not.toHaveBeenCalled();
    expect(loadDocument).not.toHaveBeenCalled();
    expect(openLibrary).not.toHaveBeenCalled();
  });
});
