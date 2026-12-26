/**
 * Proxy estable del renderizador activo para que los controladores inicializados
 * una sola vez sigan funcionando al cambiar entre PDF y EPUB.
 */

export function createRendererProxy({ persistZoomPreference, getPdfScale }) {
  const rendererProxy = {
    type: "pdf",
    _impl: null,
    renderPage: (...args) => rendererProxy._impl?.renderPage?.(...args),
    zoomIn: (...args) => {
      const result = rendererProxy._impl?.zoomIn?.(...args);
      persistZoomPreference();
      return result;
    },
    zoomOut: (...args) => {
      const result = rendererProxy._impl?.zoomOut?.(...args);
      persistZoomPreference();
      return result;
    },
    getScale: () =>
      rendererProxy.type === "epub" ? (rendererProxy._impl?.getFontSize?.() ?? 100) : getPdfScale(),
    getFontSize: () => rendererProxy._impl?.getFontSize?.() ?? null,
    rotateLeft: (...args) => rendererProxy._impl?.rotateLeft?.(...args),
    rotateRight: (...args) => rendererProxy._impl?.rotateRight?.(...args),
    flip: (...args) => rendererProxy._impl?.flip?.(...args),
    get totalPages() {
      return rendererProxy._impl?.totalPages ?? 0;
    },
    getCurrentPage: () => rendererProxy._impl?.getCurrentPage?.() ?? 1,
    setCurrentPage: (...args) => rendererProxy._impl?.setCurrentPage?.(...args),
    getVisibleRange: () => rendererProxy._impl?.getVisibleRange?.() ?? null,
    getCurrentRotation: () => rendererProxy._impl?.getCurrentRotation?.() ?? 0,
    getPdfDoc: () => rendererProxy._impl?.getPdfDoc?.() ?? null,
    getPdfUrl: () => rendererProxy._impl?.getPdfUrl?.() ?? null,
    isLoaded: () => rendererProxy._impl?.isLoaded?.() ?? false,
    getAnnotations: () => rendererProxy._impl?.getAnnotations?.() ?? [],
    deleteAnnotation: (...args) => rendererProxy._impl?.deleteAnnotation?.(...args),
    goToAnnotation: (...args) => rendererProxy._impl?.goToAnnotation?.(...args),
    runOCR: (...args) => rendererProxy._impl?.runOCR?.(...args),
    next: (...args) => rendererProxy._impl?.next?.(...args),
    prev: (...args) => rendererProxy._impl?.prev?.(...args),
    goToNextSection: (...args) => rendererProxy._impl?.goToNextSection?.(...args),
    getCurrentSection: () => rendererProxy._impl?.getCurrentSection?.() ?? 0,
    getTotalSections: () => rendererProxy._impl?.getTotalSections?.() ?? 0,
    getSectionPageCount: (...args) => rendererProxy._impl?.getSectionPageCount?.(...args) ?? 1,
    getSectionStartPage: (...args) => rendererProxy._impl?.getSectionStartPage?.(...args) ?? 1,
    getPageLocation: (...args) => rendererProxy._impl?.getPageLocation?.(...args) ?? null,
    getNarrationLabel: () => rendererProxy._impl?.getNarrationLabel?.() ?? "",
    getBook: () => rendererProxy._impl?.getBook?.() ?? null,
    getView: () => rendererProxy._impl?.getView?.() ?? null,
    goTo: (...args) => rendererProxy._impl?.goTo?.(...args),
    getCfi: () => rendererProxy._impl?.getCfi?.() ?? null,
    getReadingDirection: () => rendererProxy._impl?.getReadingDirection?.() ?? "ltr",
    isRtl: () => rendererProxy._impl?.isRtl?.() ?? false,
    search: (...args) => rendererProxy._impl?.search?.(...args),
    clearSearch: (...args) => rendererProxy._impl?.clearSearch?.(...args),
    searchNext: (...args) => rendererProxy._impl?.searchNext?.(...args),
    searchPrev: (...args) => rendererProxy._impl?.searchPrev?.(...args),
    getSearchState: () => rendererProxy._impl?.getSearchState?.() ?? null,
    getSearchMatches: () => rendererProxy._impl?.getSearchMatches?.() ?? [],
    highlightSearchMatches: (...args) => rendererProxy._impl?.highlightSearchMatches?.(...args),
    underlineSearchMatches: (...args) => rendererProxy._impl?.underlineSearchMatches?.(...args),
  };

  return rendererProxy;
}
