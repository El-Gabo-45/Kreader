import { describe, it, expect } from "vite-plus/test";
import { gzipSync, strToU8, zipSync } from "fflate";
import {
  parseDictionaryFile,
  parseDictionaryZip,
  parseStarDictGroup,
} from "../../../features/dictionary/dictionaryParser.js";
import {
  parseDelimitedDictionary,
  parseJsonDictionary,
  parseTextDictionary,
} from "../../../features/dictionary/commonParser.js";
import { DictionaryError } from "../../../features/dictionary/dictionaryError.js";

const encoder = new TextEncoder();

function concatBytes(chunks) {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const output = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.length;
  }
  return output;
}

function makeYomitanZip() {
  return zipSync({
    "dict/index.json": strToU8(
      JSON.stringify({
        title: "Yomitan de prueba",
        revision: "2026.1",
        format: 3,
        sourceLanguage: "ja",
        targetLanguage: "es",
        author: "Autora",
        description: "Diccionario de ejemplo",
      }),
    ),
    "dict/term_bank_1.json": strToU8(
      JSON.stringify([
        [
          "日本語",
          "にほんご",
          "n",
          "n",
          100,
          [
            {
              type: "structured-content",
              content: [
                {
                  tag: "ul",
                  content: [
                    { tag: "li", content: ["Idioma ", { tag: "b", content: ["japonés"] }] },
                  ],
                },
              ],
            },
          ],
          1,
          "common",
        ],
        [
          "猫",
          "ねこ",
          "",
          "",
          50,
          ["gato", { type: "text", text: "felino <script>alert(1)</script>" }],
          2,
          "",
        ],
      ]),
    ),
    "dict/term_meta_bank_1.json": strToU8(
      JSON.stringify([
        ["猫", "freq", { reading: "ねこ", frequency: { value: 20, displayValue: "20" } }],
        ["猫", "pitch", { reading: "ねこ", pitches: [{ position: 1 }, { position: 2 }] }],
        ["猫", "ipa", { reading: "ねこ", transcriptions: [{ ipa: "neko" }] }],
      ]),
    ),
    "dict/kanji_bank_1.json": strToU8(
      JSON.stringify([["猫", "ビョウ", "ねこ", "animal", ["gato"], { strokes: 11 }]]),
    ),
    "dict/kanji_meta_bank_1.json": strToU8(JSON.stringify([["猫", "freq", 100]])),
    "dict/tag_bank_1.json": strToU8(JSON.stringify([["n", "partOfSpeech", 0, "sustantivo", 0]])),
    "dict/styles.css": strToU8(".entry { color: red; }"),
  });
}

function makeYomitanV1Zip() {
  return zipSync({
    "index.json": strToU8(JSON.stringify({ title: "Antiguo", revision: "1", format: 1 })),
    "term_bank_1.json": strToU8(
      JSON.stringify([["hola", "hola", "n", "n", 10, "saludo", "otra acepción"]]),
    ),
  });
}

function makeStarDictFiles() {
  const entries = [
    ["hola", "saludo"],
    ["perro", "<b>animal</b> doméstico"],
    ["gato", "felino"],
  ];
  let offset = 0;
  const idxChunks = [];
  const dataChunks = [];
  for (const [word, definition] of entries) {
    const wordBytes = encoder.encode(`${word}\0`);
    const data = encoder.encode(definition);
    const offsetBytes = new Uint8Array(4);
    new DataView(offsetBytes.buffer).setUint32(0, offset, false);
    const sizeBytes = new Uint8Array(4);
    new DataView(sizeBytes.buffer).setUint32(0, data.length, false);
    idxChunks.push(wordBytes, offsetBytes, sizeBytes);
    dataChunks.push(data);
    offset += data.length;
  }
  const ifo = strToU8(
    [
      "StarDict's dict ifo file",
      "version=2.4.2",
      "bookname=Diccionario Star",
      "wordcount=3",
      "idxoffsetbits=32",
      "sametypesequence=m",
      "source_lang=es",
      "target_lang=es",
      "author=Autora",
      "",
    ].join("\n"),
  );
  return {
    ifo,
    idx: concatBytes(idxChunks),
    dict: concatBytes(dataChunks),
  };
}

describe("yomitanParser / dictionaryParser", () => {
  it("lee un ZIP de Yomitan v3 con términos, metadatos, kanji y etiquetas", () => {
    const parsed = parseDictionaryZip(makeYomitanZip(), { fileName: "yomitan.zip" });
    expect(parsed).toMatchObject({
      title: "Yomitan de prueba",
      format: "yomitan",
      formatVersion: 3,
      revision: "2026.1",
      sourceLanguage: "ja",
      targetLanguage: "es",
      author: "Autora",
    });
    expect(parsed.entries).toHaveLength(2);
    const [japanese, cat] = parsed.entries;
    expect(japanese).toMatchObject({
      term: "日本語",
      reading: "にほんご",
      definitionTags: ["n"],
      rules: ["n"],
      score: 100,
      sequence: 1,
      termTags: ["common"],
      definitions: ["• Idioma japonés"],
    });
    expect(cat).toMatchObject({
      term: "猫",
      reading: "ねこ",
      definitions: ["gato", "felino"],
      frequency: "20",
      pitch: "[1, 2]",
      ipa: "neko",
    });
    expect(cat.definitions.join(" ")).not.toContain("<script>");
    expect(parsed.kanji).toEqual([
      expect.objectContaining({
        character: "猫",
        onyomi: ["ビョウ"],
        kunyomi: ["ねこ"],
        tags: ["animal"],
        meanings: ["gato"],
        frequency: "100",
      }),
    ]);
    expect(parsed.tagMeta.n).toMatchObject({ category: "partOfSpeech", notes: "sustantivo" });
  });

  it("lee un banco de términos Yomitan v1 con definiciones en columnas", () => {
    const parsed = parseDictionaryZip(makeYomitanV1Zip());
    expect(parsed.formatVersion).toBe(1);
    expect(parsed.entries[0]).toMatchObject({
      term: "hola",
      definitions: ["saludo", "otra acepción"],
    });
  });

  it("rechaza ZIP sin index.json, con index inválido o sin términos", () => {
    expect(() => parseDictionaryZip(zipSync({ "a.txt": strToU8("hola: saludo") }))).not.toThrow();
    expect(() => parseDictionaryZip(zipSync({ "index.json": strToU8("{malformado") }))).toThrow(
      /JSON válido/,
    );
    expect(() =>
      parseDictionaryZip(
        zipSync({
          "index.json": strToU8(JSON.stringify({ title: "X", revision: "1", format: 9 })),
        }),
      ),
    ).toThrow(/no reconocido/);
    expect(() =>
      parseDictionaryZip(
        zipSync({
          "index.json": strToU8(JSON.stringify({ title: "X", revision: "1", format: 3 })),
          "term_bank_1.json": strToU8("[]"),
        }),
      ),
    ).toThrow(/términos válidos/);
  });

  it("detecta StarDict en ZIP y descomprime .dict.dz", () => {
    const files = makeStarDictFiles();
    const zip = zipSync({ "star.ifo": files.ifo, "star.idx": files.idx, "star.dict": files.dict });
    const parsed = parseDictionaryZip(zip, { fileName: "star.zip" });
    expect(parsed).toMatchObject({
      title: "Diccionario Star",
      format: "stardict",
      sourceLanguage: "es",
      targetLanguage: "es",
    });
    expect(parsed.entries.map((entry) => entry.term)).toEqual(["hola", "perro", "gato"]);
    expect(parsed.entries[1].definitions).toEqual(["animal doméstico"]);

    const dzZip = zipSync({
      "star.ifo": files.ifo,
      "star.idx": files.idx,
      "star.dict.dz": gzipSync(files.dict),
    });
    const parsedDz = parseDictionaryZip(dzZip);
    expect(parsedDz.entries).toHaveLength(3);
  });

  it("agrupa los archivos StarDict seleccionados por separado", async () => {
    const files = makeStarDictFiles();
    const makeFile = (name, bytes) => new File([bytes], name);
    const parsed = await parseStarDictGroup(
      [
        makeFile("mi.ifo", files.ifo),
        makeFile("mi.idx", files.idx),
        makeFile("mi.dict", files.dict),
      ],
      { sourceName: "Star" },
    );
    expect(parsed.title).toBe("Diccionario Star");
    expect(parsed.sourceName).toBe("Star");
    expect(parsed.entries).toHaveLength(3);

    await expect(parseStarDictGroup([makeFile("mi.ifo", files.ifo)])).rejects.toBeInstanceOf(
      DictionaryError,
    );
  });

  it("rechaza StarDict incompleto con un mensaje de archivos necesarios", async () => {
    const files = makeStarDictFiles();
    const ifoFile = new File([files.ifo], "mi.ifo");
    await expect(parseDictionaryFile(ifoFile)).rejects.toMatchObject({
      code: "needs-companion",
    });
  });

  it("lee diccionarios JSON en lista, mapa y objeto único", () => {
    const list = parseJsonDictionary(
      JSON.stringify([
        { term: "hola", reading: "hola", definitions: ["saludo"], score: 5 },
        { word: "perro", meaning: "animal", tags: ["sustantivo"] },
        { term: "" },
      ]),
      { fileName: "lista.json" },
    );
    expect(list.title).toBe("lista");
    expect(list.entries).toHaveLength(2);
    expect(list.entries[0]).toMatchObject({ term: "hola", definitions: ["saludo"], score: 5 });
    expect(list.entries[1]).toMatchObject({
      term: "perro",
      definitions: ["animal"],
      tags: ["sustantivo"],
    });

    const map = parseJsonDictionary(
      JSON.stringify({ title: "Mapa", entries: { hola: "saludo", adiós: ["despedida"] } }),
      { fileName: "mapa.json" },
    );
    expect(map.title).toBe("Mapa");
    expect(map.entries).toEqual([
      expect.objectContaining({ term: "hola", definitions: ["saludo"] }),
      expect.objectContaining({ term: "adiós", definitions: ["despedida"] }),
    ]);

    const single = parseJsonDictionary(JSON.stringify({ term: "sol", definitions: ["estrella"] }), {
      fileName: "sol.json",
    });
    expect(single.title).toBe("sol");
    expect(single.entries).toHaveLength(1);
  });

  it("lee un banco JSON con el formato de términos de Yomitan", () => {
    const parsed = parseJsonDictionary(
      JSON.stringify([["猫", "ねこ", "n", "n", 3, ["gato"], 1, "common"]]),
      { fileName: "term_bank_1.json" },
    );
    expect(parsed.entries[0]).toMatchObject({
      term: "猫",
      reading: "ねこ",
      definitions: ["gato"],
      score: 3,
    });
  });

  it("rechaza JSON sin entradas o malformado", () => {
    expect(() => parseJsonDictionary("{no es json", { fileName: "x.json" })).toThrow(
      /no es válido/,
    );
    expect(() => parseJsonDictionary(JSON.stringify([]), { fileName: "x.json" })).toThrow(
      /No se encontraron entradas/,
    );
  });

  it("lee CSV/TSV con cabecera, comillas, definiciones HTML y sin cabecera", () => {
    const csv = parseDelimitedDictionary(
      [
        "término,lectura,definición,etiquetas",
        '"hola","hola","saludo, general","interjección"',
        '"perro","perro","<b>animal</b><script>x</script>","sustantivo"',
      ].join("\n"),
      { fileName: "mi.csv" },
    );
    expect(csv.format).toBe("csv");
    expect(csv.title).toBe("mi");
    expect(csv.entries).toEqual([
      expect.objectContaining({
        term: "hola",
        definitions: ["saludo, general"],
        tags: ["interjección"],
      }),
      expect.objectContaining({ term: "perro", definitions: ["animal"] }),
    ]);

    const tsv = parseDelimitedDictionary("palabra\tsignificado\nsol\testrella\nluna\tsatélite", {
      fileName: "mi.tsv",
    });
    expect(tsv.format).toBe("tsv");
    expect(tsv.entries.map((entry) => entry.term)).toEqual(["sol", "luna"]);

    const noHeader = parseDelimitedDictionary("sol,estrella\nluna,satélite", {
      fileName: "simple.csv",
    });
    expect(noHeader.entries[0]).toMatchObject({ term: "sol", definitions: ["estrella"] });
  });

  it("lee texto plano con líneas «término: definición» y continuaciones", () => {
    const parsed = parseTextDictionary(
      "# Título: Glosario\nhola: saludo\n  segunda línea\nperro - animal\n\ngato\tfelino",
      { fileName: "glosario.txt" },
    );
    expect(parsed.title).toBe("Glosario");
    expect(parsed.entries).toHaveLength(3);
    expect(parsed.entries[0]).toMatchObject({
      term: "hola",
      definitions: ["saludo\nsegunda línea"],
    });
    expect(parsed.entries[1]).toMatchObject({ term: "perro", definitions: ["animal"] });
    expect(parsed.entries[2]).toMatchObject({ term: "gato", definitions: ["felino"] });
  });

  it("lee archivos JSON/CSV/TXT empaquetados en un ZIP común", () => {
    const zip = zipSync({
      "datos/diccionario.json": strToU8(
        JSON.stringify({ title: "Desde ZIP", entries: [{ term: "hola", definition: "saludo" }] }),
      ),
    });
    const parsed = parseDictionaryZip(zip);
    expect(parsed.title).toBe("Desde ZIP");
    expect(parsed.format).toBe("json");
  });

  it("lee un File individual y rechaza formatos no admitidos o vacíos", async () => {
    const jsonFile = new File(
      [JSON.stringify({ title: "Archivo", entries: [{ term: "sol", definition: "estrella" }] })],
      "archivo.json",
    );
    const parsed = await parseDictionaryFile(jsonFile);
    expect(parsed.title).toBe("Archivo");

    await expect(parseDictionaryFile(new File(["contenido"], "archivo.xyz"))).rejects.toMatchObject(
      { code: "unsupported" },
    );
    await expect(parseDictionaryFile(new File([], "vacio.json"))).rejects.toMatchObject({
      code: "invalid",
    });
  });
});
