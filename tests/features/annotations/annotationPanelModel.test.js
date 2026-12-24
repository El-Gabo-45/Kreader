import { describe, it, expect } from "vite-plus/test";
import {
  filterAnnotationEntries,
  getAnnotationDisplayText,
  getAnnotationTypeLabel,
  groupAnnotationsByChapter,
} from "../../../features/annotations/annotationPanelModel.js";

describe("annotationPanelModel", () => {
  it("agrupa anotaciones PDF por página y colapsa piezas de una selección", () => {
    const groups = groupAnnotationsByChapter(
      [
        {
          id: "b-1",
          selectionId: "sel-b",
          source: "selection",
          tool: "highlight",
          page: 3,
          excerpt: "tercera",
          spanIndex: 0,
        },
        {
          id: "b-2",
          selectionId: "sel-b",
          source: "selection",
          tool: "highlight",
          page: 3,
          excerpt: "tercera",
          spanIndex: 1,
        },
        {
          id: "a-1",
          source: "selection",
          tool: "underline",
          page: 1,
          excerpt: "primera",
        },
        { source: "search", tool: "highlight", page: 2, word: "x" },
      ],
      { type: "pdf" },
    );

    expect(groups.map((group) => group.label)).toEqual(["Página 1", "Página 3"]);
    expect(groups[1].entries).toHaveLength(1);
    expect(groups[1].entries[0].selectionId).toBe("sel-b");
    expect(groups[0].entries[0].tool).toBe("underline");
  });

  it("agrupa anotaciones EPUB por sección/capítulo y ordena por índice", () => {
    const groups = groupAnnotationsByChapter(
      [
        {
          id: "e2",
          tool: "highlight",
          cfi: "cfi-2",
          index: 2,
          chapter: "Capítulo 3",
          excerpt: "tres",
        },
        {
          id: "e0",
          tool: "underline",
          cfi: "cfi-0",
          index: 0,
          chapter: "Capítulo 1",
          excerpt: "uno",
        },
        {
          id: "e3",
          tool: "highlight",
          cfi: "cfi-3",
          index: 2,
          chapter: "Capítulo 3",
          excerpt: "otro",
        },
      ],
      { type: "epub" },
    );

    expect(groups.map((group) => group.label)).toEqual(["Capítulo 1", "Capítulo 3"]);
    expect(groups[1].entries).toHaveLength(2);
  });

  it("filtra por herramienta y texto de búsqueda", () => {
    const annotations = [
      { id: "1", tool: "highlight", page: 1, excerpt: "Hola mundo" },
      { id: "2", tool: "underline", page: 2, excerpt: "Otra frase", chapter: "Capítulo 2" },
      { id: "3", tool: "highlight", page: 3, excerpt: "tercer texto", source: "selection" },
      { source: "search", tool: "highlight", page: 1, word: "hola" },
    ];

    expect(filterAnnotationEntries(annotations, { tool: "highlight" })).toHaveLength(2);
    expect(filterAnnotationEntries(annotations, { tool: "underline" })).toHaveLength(1);
    expect(filterAnnotationEntries(annotations, { query: "hola" })).toHaveLength(1);
    expect(filterAnnotationEntries(annotations, { query: "capítulo 2" })).toHaveLength(1);
  });

  it("describe el texto y tipo de una anotación", () => {
    expect(getAnnotationDisplayText({ excerpt: "hola", page: 1 })).toBe("hola");
    expect(getAnnotationDisplayText({ page: 4 })).toBe("Página 4");
    expect(getAnnotationTypeLabel({ tool: "underline" })).toBe("Subrayado");
    expect(getAnnotationTypeLabel({ tool: "highlight" })).toBe("Resaltado");
  });
});
