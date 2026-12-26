import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { renderPage } from "../../../features/pdf/pageRenderer.js";

describe("PDF page render isolation", () => {
  afterEach(() => vi.restoreAllMocks());

  it("does not cancel a visible canvas while preparing a second canvas", async () => {
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({});

    let finishFirst;
    let finishSecond;
    const firstTask = {
      promise: new Promise((resolve) => {
        finishFirst = resolve;
      }),
      cancel: vi.fn(),
    };
    const secondTask = {
      promise: new Promise((resolve) => {
        finishSecond = resolve;
      }),
      cancel: vi.fn(),
    };
    const createPage = (task) => ({
      rotate: 0,
      getViewport: () => ({
        width: 100,
        height: 150,
        transform: [1, 0, 0, 1, 0, 0],
      }),
      render: vi.fn(() => task),
      getTextContent: vi.fn(async () => ({ items: [] })),
    });
    const firstPage = createPage(firstTask);
    const secondPage = createPage(secondTask);
    const firstCanvas = document.createElement("canvas");
    const secondCanvas = document.createElement("canvas");

    const firstRender = renderPage({
      pageNumber: 1,
      canvas: firstCanvas,
      textLayer: document.createElement("div"),
      viewer: document.createElement("div"),
      pdfDoc: { getPage: vi.fn(async () => firstPage) },
    });
    const secondRender = renderPage({
      pageNumber: 1,
      canvas: secondCanvas,
      textLayer: document.createElement("div"),
      viewer: document.createElement("div"),
      pdfDoc: { getPage: vi.fn(async () => secondPage) },
    });

    await vi.waitFor(() => {
      expect(firstPage.render).toHaveBeenCalledOnce();
      expect(secondPage.render).toHaveBeenCalledOnce();
    });

    expect(firstTask.cancel).not.toHaveBeenCalled();
    expect(secondTask.cancel).not.toHaveBeenCalled();
    finishFirst();
    finishSecond();
    await Promise.all([firstRender, secondRender]);
  });
});
