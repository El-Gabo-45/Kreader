import { describe, it, expect } from "vite-plus/test";
import {
  DICTIONARY_FORMATS,
  cleanLookupQuery,
  createLookupQuery,
  getFileBaseName,
  getFileExtension,
  getFormatLabel,
  normalizeLookupKey,
  rankEntryMatch,
  sanitizeDictionaryTitle,
  sortDictionaryMetas,
} from "../../../features/dictionary/dictionaryModel.js";
import {
  htmlToText,
  normalizeDefinitionList,
  structuredContentToText,
} from "../../../features/dictionary/definitionNormalizer.js";

describe("dictionaryModel", () => {
  it("reconoce los formatos admitidos y sus etiquetas", () => {
    expect(DICTIONARY_FORMATS).toEqual(["yomitan", "stardict", "json", "csv", "tsv", "text"]);
    expect(getFormatLabel("yomitan")).toBe("Yomitan");
    expect(getFormatLabel("stardict")).toBe("StarDict");
    expect(getFormatLabel("csv")).toBe("CSV");
    expect(getFormatLabel("desconocido")).toBe("Diccionario");
  });

  it("limpia la consulta y conserva el interior de palabras o frases", () => {
    expect(cleanLookupQuery("  «hola»,  ")).toBe("hola");
    expect(cleanLookupQuery("“buenos días”.")).toBe("buenos días");
    expect(normalizeLookupKey("  Canción  ")).toBe("canción");
    expect(cleanLookupQuery("")).toBe("");
    expect(cleanLookupQuery("!!!")).toBe("");
  });

  it("construye claves exactas, plegadas sin acentos y tokens de respaldo", () => {
    const query = createLookupQuery("¿Canción?");
    expect(query).toMatchObject({
      raw: "¿Canción?",
      cleaned: "Canción",
      exact: "canción",
      folded: "cancion",
    });
    expect(query.tokens).toEqual([]);

    const phrase = createLookupQuery("perro callejero");
    expect(phrase.tokens).toEqual(["callejero", "perro"]);
  });

  it("ordena coincidencias exactas, plegadas, por prefijo y por inclusión", () => {
    const entry = { term: "Canción", reading: "canción" };
    expect(rankEntryMatch(entry, "canción")).toBe(0);
    expect(rankEntryMatch(entry, "cancion")).toBe(1);
    expect(rankEntryMatch({ term: "cancionero", reading: "" }, "canci")).toBe(2);
    expect(rankEntryMatch({ term: "otracancion", reading: "" }, "cancion")).toBe(3);
    expect(rankEntryMatch(entry, "perro")).toBeNull();

    expect(rankEntryMatch({ term: "猫", reading: "ねこ" }, "ねこ")).toBe(0.4);
    expect(rankEntryMatch({ term: "猫", reading: "ねこ" }, "猫")).toBe(0);
  });

  it("sanea títulos y ordena metadatos por fecha de importación", () => {
    expect(sanitizeDictionaryTitle("  Mi\u0000 diccionario  ", "Fallback")).toBe("Mi diccionario");
    expect(sanitizeDictionaryTitle("   ", "Fallback")).toBe("Fallback");
    const sorted = sortDictionaryMetas([
      { id: "a", title: "A", importedAt: 10 },
      { id: "b", title: "B", importedAt: 20 },
    ]);
    expect(sorted.map((item) => item.id)).toEqual(["b", "a"]);
  });

  it("extrae nombre base y extensión incluso con .dict.dz", () => {
    expect(getFileExtension("carpeta/test.dict.dz")).toBe("dict.dz");
    expect(getFileExtension("carpeta/test.JSON")).toBe("json");
    expect(getFileExtension("sin-extension")).toBe("");
    expect(getFileBaseName("carpeta/Mi diccionario.json")).toBe("Mi diccionario");
  });
});

describe("definitionNormalizer", () => {
  it("convierte HTML sencillo a texto y descarta scripts y estilos", () => {
    const text = htmlToText(
      "<p>Hola <strong>mundo</strong></p><script>alert(1)</script><style>p{}</style><br>Línea &amp; más",
    );
    expect(text).toBe("Hola mundo\n\nLínea & más");
  });

  it("aplana structured-content de Yomitan con listas, ruby y tablas", () => {
    const content = [
      {
        tag: "ul",
        content: [{ tag: "li", content: ["Primera ", { tag: "b", content: ["parte"] }] }],
      },
      {
        tag: "p",
        content: [{ tag: "ruby", content: ["漢字", { tag: "rt", content: ["かんじ"] }] }],
      },
      {
        tag: "table",
        content: [
          {
            tag: "tr",
            content: [
              { tag: "td", content: ["A"] },
              { tag: "td", content: ["B"] },
            ],
          },
        ],
      },
    ];
    const text = structuredContentToText(content);
    expect(text).toContain("• Primera parte");
    expect(text).toContain("漢字 (かんじ)");
    expect(text).toContain("A\tB");
  });

  it("normaliza definiciones heterogéneas y elimina duplicadas vacías", () => {
    const definitions = normalizeDefinitionList([
      "  ",
      { type: "text", text: "Texto <i>plano</i>" },
      { type: "structured-content", content: { tag: "p", content: "Estructurado" } },
      "Texto plano",
      { type: "image", description: "Ilustración" },
    ]);
    expect(definitions).toEqual(["Texto plano", "Estructurado", "[Imagen: Ilustración]"]);
  });
});
