import { describe, it, expect } from "vite-plus/test";
import { getRangeViewportRect } from "../../../shared/annotations/selectionGeometry.js";

describe("selectionGeometry", () => {
  it("devuelve null sin range o sin rectángulos", () => {
    expect(getRangeViewportRect(null)).toBeNull();
    expect(getRangeViewportRect({ getClientRects: () => [] })).toBeNull();
  });

  it("une varios rectángulos para cubrir selecciones multilínea", () => {
    const range = {
      getClientRects: () => [
        { left: 10, top: 20, width: 80, height: 12 },
        { left: 5, top: 36, width: 120, height: 14 },
      ],
    };
    expect(getRangeViewportRect(range)).toEqual({
      left: 5,
      top: 20,
      right: 125,
      bottom: 50,
      width: 120,
      height: 30,
    });
  });

  it("usa getBoundingClientRect cuando no existe getClientRects", () => {
    const range = {
      getBoundingClientRect: () => ({ left: 12, top: 14, width: 50, height: 10 }),
    };
    expect(getRangeViewportRect(range)).toEqual({
      left: 12,
      top: 14,
      right: 62,
      bottom: 24,
      width: 50,
      height: 10,
    });
  });

  it("desplaza las coordenadas por el frame que contiene la selección", () => {
    const parentDoc = {};
    const frameElement = {
      clientLeft: 2,
      clientTop: 3,
      getBoundingClientRect: () => ({ left: 20, top: 30 }),
      ownerDocument: parentDoc,
    };
    const iframeDoc = {
      defaultView: { frameElement },
    };
    const range = {
      getClientRects: () => [{ left: 10, top: 15, width: 40, height: 12 }],
    };
    expect(getRangeViewportRect(range, iframeDoc)).toEqual({
      left: 32,
      top: 48,
      right: 72,
      bottom: 60,
      width: 40,
      height: 12,
    });
  });

  it("tolera rectángulos sin right/bottom y con valores no finitos", () => {
    const range = {
      getClientRects: () => [{ left: 10, top: 20, width: Number.NaN, height: 12 }],
    };
    expect(getRangeViewportRect(range)).toEqual({
      left: 10,
      top: 20,
      right: 10,
      bottom: 32,
      width: 0,
      height: 12,
    });
  });
});
