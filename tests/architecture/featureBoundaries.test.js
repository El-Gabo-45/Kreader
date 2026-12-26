import { describe, expect, it } from "vite-plus/test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function readProjectFile(relativePath) {
  return readFileSync(path.join(ROOT, relativePath), "utf8");
}

describe("límites entre funcionalidades", () => {
  it("OPDS consume el catálogo compartido de formatos, no el modelo de biblioteca", () => {
    for (const file of ["features/opds/opdsModel.js", "features/opds/opdsService.js"]) {
      const source = readProjectFile(file);
      expect(source).toContain("shared/document/formats.js");
      expect(source).not.toContain("../library/libraryModel.js");
    }
  });

  it("las anotaciones de búsqueda leen estado compartido sin importar internals de search", () => {
    const source = readProjectFile("features/annotations/searchAnnotations.js");
    expect(source).toContain("shared/state/appState.js");
    expect(source).not.toMatch(/from ["']\.\.\/search\//);
  });
});
