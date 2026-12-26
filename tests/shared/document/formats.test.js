import { describe, expect, it } from "vite-plus/test";
import {
  getDocTypeForFormat,
  getFormatForFileName,
  getFormatLabel,
  getMimeTypeForFormat,
  isSupportedBookName,
} from "../../../shared/document/formats.js";

describe("shared document formats", () => {
  it("normaliza las extensiones admitidas y conserva FB2 ZIP", () => {
    expect(getFormatForFileName("novela.EPUB")).toBe("epub");
    expect(getFormatForFileName("comic.cbz")).toBe("cbz");
    expect(getFormatForFileName("book.fb2.zip")).toBe("fbz");
    expect(getFormatForFileName("archivo.exe")).toBe("");
    expect(isSupportedBookName("archivo.pdf")).toBe(true);
    expect(isSupportedBookName("archivo.exe")).toBe(false);
  });

  it("resuelve tipo lógico, etiqueta y MIME sin depender de la biblioteca", () => {
    expect(getDocTypeForFormat("pdf")).toBe("pdf");
    expect(getDocTypeForFormat("epub")).toBe("epub");
    expect(getFormatLabel("azw3")).toBe("AZW3");
    expect(getFormatLabel("custom")).toBe("CUSTOM");
    expect(getMimeTypeForFormat("epub")).toBe("application/epub+zip");
    expect(getMimeTypeForFormat("custom")).toBe("");
  });
});
