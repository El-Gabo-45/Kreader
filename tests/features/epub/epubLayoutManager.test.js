import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import { createEpubLayoutManager } from "../../../features/epub/epubLayoutManager.js";

function createManager() {
  const onRelocate = vi.fn();
  const view = {
    getBoundingClientRect: () => ({ width: 320, height: 480 }),
    renderer: { getContents: () => [], pages: 2, page: 1 },
    lastLocation: {},
  };
  const manager = createEpubLayoutManager({
    view,
    book: {},
    sections: [{ size: 100 }],
    totalSections: 1,
    isFixedLayout: false,
    initialFontSize: 100,
    getReadingDirection: () => "ltr",
    isDestroyed: () => false,
    onRelocate,
    onFontSizeChange: null,
  });
  return { manager, onRelocate };
}

describe("epubLayoutManager", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("procesa relocate y notifica la página sin ReferenceError por lastVisibleRange", () => {
    const { manager, onRelocate } = createManager();

    expect(() =>
      manager.handleRelocate({
        detail: {
          section: { current: 0 },
          fraction: 0,
          range: { startContainer: {}, endContainer: {} },
        },
      }),
    ).not.toThrow();
    expect(onRelocate).toHaveBeenCalledWith(
      expect.objectContaining({ page: 1, total: expect.any(Number) }),
    );

    manager.destroy();
  });
});
