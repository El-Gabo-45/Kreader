/**
 * Pruebas de Casos Borde - AppState
 *
 * Pruebas estrictas para el estado único de verdad (Single Source of Truth)
 * cubriendo condiciones límite, estados inválidos y recuperación.
 */

import { describe, it, expect, beforeEach, afterEach } from "vite-plus/test";
import {
  getTool,
  setTool,
  getColor,
  setColor,
  setColors,
  getThickness,
  setThickness,
  getPage,
  setPage,
  getZoom,
  setZoom,
  getRotation,
  setRotation,
  getSearchState,
  setCurrentPageGetter,
  setOverlayContainer,
  getAnnotations,
  addAnnotation,
  clearAnnotations,
  removeAnnotations,
  findAnnotations,
} from "../../shared/state/appState.js";

describe("AppState - Edge Cases", () => {
  beforeEach(() => {
    setTool(null);
    setColors({ highlight: "#ffff00", underline: "#000000", default: "#ffff00" });
    setThickness("highlight", 10);
    setThickness("underline", 2);
    setPage(1);
    setZoom(1.5);
    setRotation(0);

    const search = getSearchState();
    search.matches = [];
    search.currentIndex = -1;
    search.overlays = [];
    search.getCurrentPageFn = () => 1;

    clearAnnotations();
  });

  afterEach(() => {
    clearAnnotations();
  });
  describe("Herramienta activa", () => {
    it("debe aceptar null como herramienta", () => {
      setTool(null);
      expect(getTool()).toBeNull();
    });

    it("debe aceptar string vacío como herramienta", () => {
      setTool("");
      expect(getTool()).toBe("");
    });

    it("debe ser estable bajo cambios rápidos", () => {
      setTool("highlight");
      setTool("underline");
      setTool("highlight");
      setTool(null);
      expect(getTool()).toBeNull();
    });
  });

  describe("Color", () => {
    it("debe retornar color default cuando no hay herramienta", () => {
      setTool(null);
      expect(getColor()).toBe("#ffff00");
    });

    it("debe retornar color específico de herramienta", () => {
      setTool("highlight");
      setColor("#ff0000");
      expect(getColor()).toBe("#ff0000");

      setTool("underline");
      expect(getColor()).toBe("#000000");
    });

    it("debe actualizar default cuando no hay herramienta activa", () => {
      setTool(null);
      setColor("#abcdef");
      expect(getColor()).toBe("#abcdef");
    });

    it("setColors debe fusionar parcialmente", () => {
      setColors({ highlight: "#ff0000" });
      setTool("highlight");
      expect(getColor()).toBe("#ff0000");
      setTool("underline");
      expect(getColor()).toBe("#000000");
    });

    describe("Grosor (Thickness)", () => {
      it("debe tener valores por defecto correctos", () => {
        expect(getThickness()).toEqual({ highlight: 10, underline: 2 });
      });

      it("debe aceptar grosor cero", () => {
        setThickness("highlight", 0);
        expect(getThickness().highlight).toBe(0);
      });

      it("debe aceptar grosor negativo", () => {
        setThickness("underline", -5);
        expect(getThickness().underline).toBe(-5);
      });

      it("debe aceptar grosor muy grande", () => {
        setThickness("highlight", 999999);
        expect(getThickness().highlight).toBe(999999);
      });

      it("debe no afectar otras herramientas al cambiar una", () => {
        setThickness("highlight", 50);
        expect(getThickness().underline).toBe(2);
      });
    });

    describe("Página", () => {
      it("debe aceptar página 1 como mínimo", () => {
        setPage(1);
        expect(getPage()).toBe(1);
      });

      it("debe aceptar página 0", () => {
        setPage(0);
        expect(getPage()).toBe(0);
      });

      it("debe aceptar página negativa", () => {
        setPage(-1);
        expect(getPage()).toBe(-1);
      });

      it("debe aceptar página muy grande", () => {
        setPage(1000000);
        expect(getPage()).toBe(1000000);
      });

      it("debe ser estable bajo cambios secuenciales", () => {
        setPage(1);
        setPage(5);
        setPage(3);
        expect(getPage()).toBe(3);
      });
    });

    describe("Zoom", () => {
      it("debe tener valor por defecto 1.5", () => {
        expect(getZoom()).toBe(1.5);
      });

      describe("Estado de Búsqueda", () => {
        it("debe tener estado inicial vacío", () => {
          const state = getSearchState();
          expect(state.matches).toEqual([]);
          expect(state.currentIndex).toBe(-1);
          expect(state.overlays).toEqual([]);
        });

        it("setCurrentPageGetter debe ignorar no-funciones", () => {
          const original = getSearchState().getCurrentPageFn;
          setCurrentPageGetter(null);
          setCurrentPageGetter("not a function");
          expect(getSearchState().getCurrentPageFn()).toBe(original());
        });

        it("setOverlayContainer debe ignorar no-elementos", () => {
          setOverlayContainer(null);
          setOverlayContainer("not element");
          expect(getSearchState().container).toBe(document.body);
        });

        it("setOverlayContainer debe aceptar elemento válido", () => {
          const div = document.createElement("div");
          setOverlayContainer(div);
          expect(getSearchState().container).toBe(div);
        });
      });

      describe("Anotaciones", () => {
        it("debe iniciar vacía", () => {
          expect(getAnnotations()).toEqual([]);
        });

        it("debe agregar anotación y mantenerla", () => {
          const ann = { source: "selection", tool: "highlight", page: 1 };
          addAnnotation(ann);
          expect(getAnnotations()).toHaveLength(1);
          expect(getAnnotations()[0]).toBe(ann);
        });

        it("debe soportar múltiples anotaciones", () => {
          addAnnotation({ source: "search", tool: "highlight", page: 1 });
          addAnnotation({ source: "search", tool: "underline", page: 2 });
          addAnnotation({ source: "selection", tool: "highlight", page: 3 });
          expect(getAnnotations()).toHaveLength(3);
        });

        it("clearAnnotations debe vaciar completamente", () => {
          addAnnotation({ source: "selection", tool: "highlight", page: 1 });
          addAnnotation({ source: "search", tool: "highlight", page: 2 });
          clearAnnotations();
          expect(getAnnotations()).toHaveLength(0);
        });

        it("removeAnnotations con predicado debe eliminar coincidentes", () => {
          addAnnotation({ source: "search", tool: "highlight", word: "hola", page: 1 });
          addAnnotation({ source: "search", tool: "underline", word: "hola", page: 1 });
          addAnnotation({ source: "selection", tool: "highlight", page: 1 });

          const removed = removeAnnotations(
            (a) => a.source === "search" && a.tool === "highlight" && a.word === "hola",
          );

          expect(removed).toBe(1);
          expect(getAnnotations()).toHaveLength(2);
        });

        it("findAnnotations debe retornar array vacío si no hay coincidencias", () => {
          addAnnotation({ source: "selection", tool: "highlight", page: 1 });
          const found = findAnnotations((a) => a.source === "search");
          expect(found).toEqual([]);
        });

        it("removeAnnotations con predicado que no coincide debe retornar 0", () => {
          addAnnotation({ source: "selection", tool: "highlight", page: 1 });
          const removed = removeAnnotations((a) => a.source === "nonexistent");
          expect(removed).toBe(0);
          expect(getAnnotations()).toHaveLength(1);
        });
      });

      describe("Inmutabilidad de getters", () => {
        it("getThickness debe retornar copia, no referencia", () => {
          const thickness = getThickness();
          thickness.highlight = 999;
          expect(getThickness().highlight).toBe(10);
        });
      });
    });
    it("debe aceptar zoom mínimo", () => {
      setZoom(0.1);
      expect(getZoom()).toBe(0.1);
    });

    it("debe aceptar zoom máximo", () => {
      setZoom(100);
      expect(getZoom()).toBe(100);
    });

    it("debe aceptar zoom cero", () => {
      setZoom(0);
      expect(getZoom()).toBe(0);
    });
  });

  describe("Rotación", () => {
    it("debe tener valor por defecto 0", () => {
      expect(getRotation()).toBe(0);
    });

    it("debe aceptar rotación 90", () => {
      setRotation(90);
      expect(getRotation()).toBe(90);
    });

    it("debe aceptar rotación 180", () => {
      setRotation(180);
      expect(getRotation()).toBe(180);
    });

    it("debe aceptar rotación 270", () => {
      setRotation(270);
      expect(getRotation()).toBe(270);
    });

    it("debe aceptar rotación 360", () => {
      setRotation(360);
      expect(getRotation()).toBe(360);
    });

    it("debe aceptar rotación negativa", () => {
      setRotation(-90);
      expect(getRotation()).toBe(-90);
    });
  });
  it("debe manejar colores inválidos sin lanzar", () => {
    setTool("highlight");
    expect(() => setColor("not-a-color")).not.toThrow();
    setColor("#gggggg");
    expect(getColor()).toBe("#gggggg");
  });
});
