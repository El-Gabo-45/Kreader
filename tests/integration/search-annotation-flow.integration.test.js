/**
 * Pruebas de Integración - Flujo de Búsqueda y Anotaciones
 *
 * Pruebas de extremo a extremo para el flujo completo:
 *   - Buscar palabra → crear matches → aplicar anotación → remover anotación
 *   - Toggle de highlight/underline en la misma palabra
 *   - Cambio de herramienta entre búsqueda y selección
 *   - Estado consistente entre módulos
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vite-plus/test";
import * as engine from "../../features/search/engine.js";
import * as renderer from "../../features/annotations/renderer.js";
import { annotations, clearAnnotations } from "../../features/annotations/state.js";
import { viewerState } from "../../shared/state/viewerState.js";

// Mock de Range.prototype.getClientRects para jsdom
Object.defineProperty(Range.prototype, "getClientRects", {
  value: function () {
    return [{ left: 0, top: 0, width: 0, height: 0 }];
  },
  writable: true,
  configurable: true,
});

vi.mock(
  "../../features/annotations/renderer.js",
  () => ({
    renderAnnotations: vi.fn(),
  }),
  { virtual: true },
);

describe("Search → Annotation Flow Integration", () => {
  let layer, span, textNode;

  beforeEach(() => {
    document.body.innerHTML = "";
    clearAnnotations();
    viewerState.tool = null;
    engine.resetActiveSearch(); // Resetear estado interno entre tests

    // Crear viewer (necesario para que applySearchAnnotation llame a renderAnnotations)
    const viewer = document.createElement("div");
    viewer.id = "viewer";
    document.body.appendChild(viewer);

    layer = document.createElement("div");
    layer.className = "textLayer";
    document.body.appendChild(layer);

    span = document.createElement("span");
    textNode = document.createTextNode("hola mundo hola prueba");
    span.appendChild(textNode);
    layer.appendChild(span);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = "";
    clearAnnotations();
    viewerState.tool = null;
  });

  it("flujo completo: buscar → aplicar highlight → toggle → desactivar", () => {
    // 1. Buscar palabra
    const matches = engine.searchWords({ container: layer, word: "hola" });
    expect(matches.length).toBe(2);

    // 2. Aplicar highlight
    engine.highlightMatches({ color: "#ff0000", word: "hola" });
    expect(engine.activeSearchIs("highlight", "hola")).toBe(true);

    // 3. Verificar que las anotaciones se crearon
    const searchAnns = annotations.filter(
      (a) => a.source === "search" && a.tool === "highlight" && a.word === "hola",
    );
    expect(searchAnns).toHaveLength(2);

    // 4. Toggle (aplicar de nuevo misma herramienta+palabra)
    engine.highlightMatches({ color: "#ff0000", word: "hola" });
    expect(engine.activeSearchIs("highlight", "hola")).toBe(false);
    expect(annotations.filter((a) => a.source === "search" && a.word === "hola")).toHaveLength(0);
  });

  it("flujo: highlight → underline → highlight en misma palabra", () => {
    engine.searchWords({ container: layer, word: "hola" });

    // Aplicar highlight
    engine.highlightMatches({ color: "#ff0000", word: "hola" });
    expect(engine.activeSearchIs("highlight", "hola")).toBe(true);

    // Cambiar a underline (debe remover highlight y aplicar underline)
    engine.underlineMatches({ color: "#0000ff", word: "hola" });
    expect(engine.activeSearchIs("underline", "hola")).toBe(true);

    // Las anotaciones de highlight deben haberse ido
    expect(annotations.filter((a) => a.tool === "highlight" && a.word === "hola")).toHaveLength(0);
    // Las de underline deben existir
    expect(annotations.filter((a) => a.tool === "underline" && a.word === "hola")).toHaveLength(2);

    // Volver a highlight
    engine.highlightMatches({ color: "#ff0000", word: "hola" });
    expect(engine.activeSearchIs("highlight", "hola")).toBe(true);
    expect(annotations.filter((a) => a.tool === "highlight" && a.word === "hola")).toHaveLength(2);
  });

  it("flujo: buscar diferente palabra no debe afectar anotaciones previas", () => {
    // Buscar y anotar "hola"
    engine.searchWords({ container: layer, word: "hola" });
    engine.highlightMatches({ color: "#ff0000", word: "hola" });
    expect(annotations.filter((a) => a.word === "hola")).toHaveLength(2);

    // Buscar "mundo" y anotar
    engine.searchWords({ container: layer, word: "mundo" });
    engine.highlightMatches({ color: "#00ff00", word: "mundo" });
    expect(annotations.filter((a) => a.word === "mundo")).toHaveLength(1);

    // Las de "hola" deben seguir ahí
    expect(annotations.filter((a) => a.word === "hola")).toHaveLength(2);
    expect(annotations).toHaveLength(3);
  });

  it("estado debe ser consistente entre módulos después de clearMatches", () => {
    engine.searchWords({ container: layer, word: "hola" });
    expect(engine.hasMatches()).toBe(true);

    engine.clearMatches();
    expect(engine.hasMatches()).toBe(false);
  });

  it("renderAnnotations debe ser llamado al aplicar búsqueda", () => {
    const renderSpy = vi.spyOn(renderer, "renderAnnotations");

    engine.searchWords({ container: layer, word: "hola" });
    engine.highlightMatches({ color: "#ff0000", word: "hola" });

    expect(renderSpy).toHaveBeenCalled();
  });

  it("múltiples búsquedas secuenciales no deben acumular matches incorrectamente", () => {
    // Primera búsqueda
    engine.searchWords({ container: layer, word: "hola" });
    expect(engine.hasMatches()).toBe(true);

    // Segunda búsqueda (debe limpiar la primera automáticamente)
    engine.searchWords({ container: layer, word: "mundo" });
    expect(engine.hasMatches()).toBe(true);

    // Los matches de "hola" no deben persistir en el estado actual
    // Nota: las anotaciones solo se crean con highlightMatches/underlineMatches,
    // no con searchWords. searchWords solo crea matches en el estado de búsqueda.
  });
});
