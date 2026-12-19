/**
 * Pruebas de Rendimiento y Memoria
 *
 * Verifica que las operaciones críticas no tengan complejidad
 * exponencial ni fugas de memoria obvias.
 */

import { describe, it, expect, beforeEach, afterEach } from "vite-plus/test";
import {
  getAnnotations,
  addAnnotation,
  clearAnnotations,
  setTool,
  getColor,
  setColor,
  setThickness,
} from "../../shared/state/appState.js";

describe("Performance & Memory", () => {
  beforeEach(() => {
    clearAnnotations();
  });

  afterEach(() => {
    clearAnnotations();
  });

  it("agregar 10,000 anotaciones debe completarse en < 500ms", () => {
    const start = performance.now();

    for (let i = 0; i < 10000; i++) {
      addAnnotation({
        source: "selection",
        tool: "highlight",
        page: i % 100,
        color: "#ffff00",
      });
    }

    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThan(500);
    expect(getAnnotations()).toHaveLength(10000);
  });

  it("limpiar 10,000 anotaciones debe completarse en < 100ms", () => {
    for (let i = 0; i < 10000; i++) {
      addAnnotation({ source: "selection", tool: "highlight", page: 1 });
    }

    const start = performance.now();
    clearAnnotations();
    const elapsed = performance.now() - start;

    expect(elapsed).toBeLessThan(100);
    expect(getAnnotations()).toHaveLength(0);
  });

  it("cambiar herramienta y color 10,000 veces debe ser rápido", () => {
    const start = performance.now();

    for (let i = 0; i < 10000; i++) {
      setTool(i % 2 === 0 ? "highlight" : "underline");
      setColor(i % 2 === 0 ? "#ff0000" : "#0000ff");
    }

    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThan(200);
  });

  it("cambiar grosor 10,000 veces debe ser rápido", () => {
    const start = performance.now();

    for (let i = 0; i < 10000; i++) {
      setThickness("highlight", i % 50);
      setThickness("underline", i % 10);
    }

    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThan(200);
  });

  it("no debe tener fuga de memoria en annotations al agregar y limpiar repetidamente", () => {
    const iterations = 50;

    for (let round = 0; round < iterations; round++) {
      for (let i = 0; i < 100; i++) {
        addAnnotation({ source: "search", tool: "highlight", page: 1 });
      }
      expect(getAnnotations()).toHaveLength(100);
      clearAnnotations();
      expect(getAnnotations()).toHaveLength(0);
    }

    // Después de muchas iteraciones, debe seguir vacío
    expect(getAnnotations()).toHaveLength(0);
  });

  it("getColor debe ser O(1) consistente", () => {
    setTool("highlight");
    setColor("#ff0000");

    const times = [];
    for (let i = 0; i < 1000; i++) {
      const start = performance.now();
      getColor();
      times.push(performance.now() - start);
    }

    const avg = times.reduce((a, b) => a + b, 0) / times.length;
    expect(avg).toBeLessThan(1); // Cada llamada debe ser < 1ms
  });
});
