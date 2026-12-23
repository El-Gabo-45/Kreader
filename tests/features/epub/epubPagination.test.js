import { describe, it, expect } from "vite-plus/test";
import {
  buildSectionPageRanges,
  createSectionPageIndex,
  getGlobalPage,
  getSectionStartPage,
  getTotalPageCount,
  readPaginatorLocalPage,
  readPaginatorPageCount,
  resolveGlobalPage,
  resolveSectionCounts,
} from "../../../features/epub/epubPagination.js";

describe("epubPagination", () => {
  it("convierte las páginas del paginador en páginas legibles", () => {
    expect(readPaginatorPageCount({ pages: 4 })).toBe(2);
    expect(readPaginatorPageCount({ pages: 12 })).toBe(10);
    expect(readPaginatorPageCount({ pages: 3 })).toBe(1);
    expect(readPaginatorPageCount({ pages: 2 })).toBe(1);
    expect(readPaginatorPageCount(null)).toBe(1);
    expect(readPaginatorPageCount({ pages: Number.NaN })).toBe(1);
  });

  it("limita la página local del paginador al rango de su sección", () => {
    expect(readPaginatorLocalPage({ page: 3 }, 5)).toBe(3);
    expect(readPaginatorLocalPage({ page: 9 }, 5)).toBe(5);
    expect(readPaginatorLocalPage({ page: 0 }, 5)).toBe(1);
    expect(readPaginatorLocalPage({}, 4)).toBe(1);
  });

  it("estima las secciones pendientes por proporción de bytes", () => {
    const sections = [{ size: 1000 }, { size: 500 }, { size: 2000 }];
    expect(resolveSectionCounts([10, null, null], sections, 3)).toEqual([10, 5, 20]);
    expect(getTotalPageCount([10, null, null], sections, 3)).toBe(35);

    expect(resolveSectionCounts([null, null], [{}, {}], 2)).toEqual([1, 1]);
    expect(resolveSectionCounts([3, null], [{ size: 0 }, { size: 0 }], 2)).toEqual([3, 1]);
  });

  it("mapea sección y página local a página global y viceversa", () => {
    const counts = [10, 7];
    const sections = [{ size: 1000 }, { size: 700 }];

    expect(getTotalPageCount(counts, sections, 2)).toBe(17);
    expect(getSectionStartPage(0, counts, sections, 2)).toBe(1);
    expect(getSectionStartPage(1, counts, sections, 2)).toBe(11);
    expect(getGlobalPage({ section: 1, localPage: 2, counts, sections, totalSections: 2 })).toBe(
      12,
    );

    expect(resolveGlobalPage({ page: 12, counts, sections, totalSections: 2 })).toMatchObject({
      section: 1,
      localPage: 2,
      sectionPages: 7,
      page: 12,
      totalPages: 17,
    });
    expect(resolveGlobalPage({ page: 10, counts, sections, totalSections: 2 })).toMatchObject({
      section: 0,
      localPage: 10,
      sectionPages: 10,
      page: 10,
    });
    expect(resolveGlobalPage({ page: 99, counts, sections, totalSections: 2 })).toMatchObject({
      section: 1,
      localPage: 7,
      page: 17,
      totalPages: 17,
    });
    expect(resolveGlobalPage({ page: 0, counts, sections, totalSections: 2 })).toMatchObject({
      section: 0,
      localPage: 1,
      page: 1,
    });
  });

  it("construye rangos de página continuos por sección", () => {
    const ranges = buildSectionPageRanges([10, 7], [{ size: 1000 }, { size: 700 }], 2);
    expect(ranges).toEqual([
      { index: 0, startPage: 1, pages: 10, endPage: 10 },
      { index: 1, startPage: 11, pages: 7, endPage: 17 },
    ]);
  });

  it("reutiliza un índice con conteos resueltos, inicios y total", () => {
    const index = createSectionPageIndex(
      [10, null, null],
      [{ size: 1000 }, { size: 500 }, { size: 2000 }],
      3,
    );
    expect(index.resolved).toEqual([10, 5, 20]);
    expect(index.starts).toEqual([1, 11, 16]);
    expect(index.totalPages).toBe(35);
    expect(
      getGlobalPage({
        section: 1,
        localPage: 2,
        resolvedCounts: index.resolved,
        totalSections: 3,
      }),
    ).toBe(12);
    expect(
      resolveGlobalPage({ page: 17, resolvedCounts: index.resolved, totalSections: 3 }),
    ).toMatchObject({ section: 2, localPage: 2, sectionPages: 20, page: 17, totalPages: 35 });
  });
});
