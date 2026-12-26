import { describe, it, expect } from "vite-plus/test";
import {
  applyEpubDirectionToDocument,
  getDocumentDirection,
  getDocumentWritingMode,
  getExplicitPageProgression,
  isRightToLeftLanguage,
  normalizeLanguageList,
  resolveEpubDirection,
} from "../../../features/epub/epubDirection.js";

function makeDoc({
  writingMode = "horizontal-tb",
  direction = "ltr",
  rootDir = null,
  bodyDir = null,
} = {}) {
  const makeElement = (dir, style) => ({
    dir,
    style: {},
    getAttribute(name) {
      return name === "dir" ? this.dir : null;
    },
    setAttribute(name, value) {
      if (name === "dir") this.dir = value;
    },
    __style: style,
  });
  const documentElement = makeElement(rootDir, { writingMode, direction });
  const body = makeElement(bodyDir, { writingMode, direction });
  return {
    documentElement,
    body,
    defaultView: {
      getComputedStyle(element) {
        return {
          writingMode: element.__style?.writingMode || "horizontal-tb",
          direction: element.__style?.direction || "ltr",
        };
      },
    },
  };
}

describe("epubDirection", () => {
  it("normaliza listas de idiomas y detecta japonés, chino, coreano y árabe", () => {
    expect(normalizeLanguageList("ja, en")).toEqual(["ja", "en"]);
    expect(normalizeLanguageList({ language: ["ja-JP"] })).toEqual(["ja-JP"]);
    expect(normalizeLanguageList(null)).toEqual([]);
    expect(isRightToLeftLanguage("ja")).toBe(true);
    expect(isRightToLeftLanguage(["zh-Hant"])).toBe(true);
    expect(isRightToLeftLanguage("ko")).toBe(true);
    expect(isRightToLeftLanguage("ar-EG")).toBe(true);
    expect(isRightToLeftLanguage("en")).toBe(false);
  });

  it("prioriza metadatos explícitos sobre idioma y modo de escritura", () => {
    expect(getExplicitPageProgression({ dir: "rtl" })).toBe("rtl");
    expect(getExplicitPageProgression({ rendition: { direction: "ltr" } })).toBe("ltr");
    expect(
      resolveEpubDirection({ book: { dir: "ltr", metadata: { language: ["ja"] } } }),
    ).toMatchObject({ direction: "ltr", rtl: false, source: "metadata" });
    expect(
      resolveEpubDirection({ book: { dir: "rtl", metadata: { language: ["en"] } } }),
    ).toMatchObject({ direction: "rtl", rtl: true, source: "metadata" });
  });

  it("detecta writing-mode vertical-rl y direction rtl del documento", () => {
    const verticalDoc = makeDoc({ writingMode: "vertical-rl" });
    expect(getDocumentWritingMode(verticalDoc)).toBe("vertical-rl");
    expect(resolveEpubDirection({ doc: verticalDoc })).toMatchObject({
      direction: "rtl",
      rtl: true,
      vertical: true,
      source: "writing-mode",
    });

    const rtlDoc = makeDoc({ direction: "rtl" });
    expect(getDocumentDirection(rtlDoc)).toBe("rtl");
    expect(resolveEpubDirection({ doc: rtlDoc })).toMatchObject({
      direction: "rtl",
      rtl: true,
      source: "document",
    });
  });

  it("usa el idioma japonés como RTL cuando no hay metadatos explícitos", () => {
    expect(resolveEpubDirection({ book: { metadata: { language: ["ja"] } } })).toMatchObject({
      direction: "rtl",
      rtl: true,
      source: "language",
    });
    expect(resolveEpubDirection({ book: { metadata: { language: ["en"] } } })).toMatchObject({
      direction: "ltr",
      rtl: false,
      source: "default",
    });
  });

  it("aplica dir rtl al documento antes de paginar y respeta dir ltr explícito", () => {
    const doc = makeDoc();
    const rtl = resolveEpubDirection({ book: { metadata: { language: ["ja"] } }, doc });
    applyEpubDirectionToDocument(doc, rtl);
    expect(doc.documentElement.dir).toBe("rtl");
    expect(doc.body.dir).toBe("rtl");

    const ltrDoc = makeDoc({ rootDir: "ltr", bodyDir: "ltr", direction: "rtl" });
    applyEpubDirectionToDocument(ltrDoc, {
      direction: "ltr",
      source: "metadata",
    });
    expect(ltrDoc.documentElement.dir).toBe("ltr");
    expect(ltrDoc.body.dir).toBe("ltr");
  });

  it("no fuerza dir rtl en documentos verticales para no romper la paginación", () => {
    const verticalDoc = makeDoc({ writingMode: "vertical-rl" });
    const vertical = resolveEpubDirection({
      book: { dir: "rtl", metadata: { language: ["ja"] } },
      doc: verticalDoc,
    });
    expect(vertical).toMatchObject({ direction: "rtl", rtl: true, vertical: true });

    applyEpubDirectionToDocument(verticalDoc, vertical);
    expect(verticalDoc.documentElement.dir).toBeNull();
    expect(verticalDoc.body.dir).toBeNull();
  });
});
