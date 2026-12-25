/**
 * Localización de secciones y páginas en libros EPUB para el menú lateral.
 */

export function createSidebarEpubLocation(pdf) {
  function getEpubView() {
    try {
      return pdf?.getView?.() ?? pdf?.view ?? null;
    } catch {
      return null;
    }
  }

  function getEpubSectionLabel(index) {
    try {
      const label = getEpubView()?.getProgressOf?.(index)?.tocItem?.label;
      return typeof label === "string" ? label : "";
    } catch {
      return "";
    }
  }

  function getEpubSection(index) {
    const sections = getEpubView()?.book?.sections;
    if (!Array.isArray(sections)) return null;
    return sections[index] ?? null;
  }

  function getEpubPageLocation(pageNumber) {
    try {
      if (typeof pdf?.getPageLocation === "function") {
        const location = pdf.getPageLocation(pageNumber);
        if (location && Number.isFinite(Number(location.section))) {
          return {
            section: Math.max(0, Math.round(Number(location.section))),
            localPage: Math.max(
              1,
              Math.round(Number(location.sectionPage ?? location.localPage) || 1),
            ),
          };
        }
      }
    } catch {
      // usar el mapeo histórico página -> sección
    }
    return { section: Math.max(0, pageNumber - 1), localPage: 1 };
  }

  return {
    getEpubView,
    getEpubSectionLabel,
    getEpubSection,
    getEpubPageLocation,
  };
}
