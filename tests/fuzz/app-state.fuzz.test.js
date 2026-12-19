/**
 * Pruebas de Fuzz - AppState
 *
 * Pruebas de propiedad con entradas aleatorias para verificar
 * que el estado nunca entra en un estado inconsistente.
 */

import { describe, it, expect, beforeEach } from "vite-plus/test";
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
  getAnnotations,
  addAnnotation,
  clearAnnotations,
} from "../../shared/state/appState.js";

const COLORS = [
  "#ff0000",
  "#00ff00",
  "#0000ff",
  "#ffff00",
  "#00ffff",
  "#ff00ff",
  "#000000",
  "#ffffff",
];
const TOOLS = [null, "highlight", "underline", "selection", ""];

describe("AppState - Fuzz Testing", () => {
  beforeEach(() => {
    clearAnnotations();
    setTool(null);
    setPage(1);
    setZoom(1.5);
    setRotation(0);
    setColors({ highlight: "#ffff00", underline: "#000000", default: "#ffff00" });
  });

  it("debe mantener consistencia bajo cambios aleatorios de herramienta y color", () => {
    const iterations = 100;

    for (let i = 0; i < iterations; i++) {
      const tool = TOOLS[Math.floor(Math.random() * TOOLS.length)];
      const color = COLORS[Math.floor(Math.random() * COLORS.length)];

      setTool(tool);
      setColor(color);

      // Invariant: getColor debe retornar algo razonable
      const c = getColor();
      expect(typeof c).toBe("string");
      expect(c.length).toBeGreaterThan(0);

      // Invariant: getTool debe retornar lo que seteamos
      expect(getTool()).toBe(tool);
    }
  });

  it("debe mantener grosor consistente bajo cambios aleatorios", () => {
    for (let i = 0; i < 100; i++) {
      const tool = Math.random() > 0.5 ? "highlight" : "underline";
      const value = Math.floor(Math.random() * 1000) - 500; // -500 a 499

      setThickness(tool, value);
      expect(getThickness()[tool]).toBe(value);
    }
  });

  it("debe mantener página consistente bajo cambios aleatorios", () => {
    for (let i = 0; i < 100; i++) {
      const page = Math.floor(Math.random() * 10000) - 5000;
      setPage(page);
      expect(getPage()).toBe(page);
    }
  });

  it("debe mantener zoom consistente bajo cambios aleatorios", () => {
    for (let i = 0; i < 100; i++) {
      const zoom = Math.random() * 100;
      setZoom(zoom);
      expect(getZoom()).toBe(zoom);
    }
  });

  it("debe mantener rotación consistente bajo cambios aleatorios", () => {
    for (let i = 0; i < 100; i++) {
      const rotation = Math.floor(Math.random() * 720) - 360;
      setRotation(rotation);
      expect(getRotation()).toBe(rotation);
    }
  });

  it("debe manejar agregado masivo de anotaciones sin colapsar", () => {
    const count = 1000;
    for (let i = 0; i < count; i++) {
      addAnnotation({
        source: Math.random() > 0.5 ? "selection" : "search",
        tool: TOOLS[Math.floor(Math.random() * TOOLS.length)],
        page: Math.floor(Math.random() * 100) + 1,
        color: COLORS[Math.floor(Math.random() * COLORS.length)],
      });
    }

    expect(getAnnotations()).toHaveLength(count);
  });

  it("debe limpiar anotaciones masivamente sin error", () => {
    for (let i = 0; i < 500; i++) {
      addAnnotation({ source: "selection", tool: "highlight", page: i % 10 });
    }
    expect(getAnnotations()).toHaveLength(500);

    clearAnnotations();
    expect(getAnnotations()).toHaveLength(0);
  });

  it("setColors con objeto parcial no debe romper colores existentes", () => {
    setColors({ highlight: "#ff0000" });
    expect(getColor()).toBe("#ffff00"); // tool es null, usa default

    setTool("highlight");
    setColors({ underline: "#00ff00" });
    expect(getColor()).toBe("#ff0000"); // highlight no cambió

    setTool("underline");
    expect(getColor()).toBe("#00ff00"); // underline sí cambió
  });
});
