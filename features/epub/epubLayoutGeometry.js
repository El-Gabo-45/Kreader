/**
 * Utilidades geométricas y de estilo de letra para el layout de EPUB.
 */

export function clamp(n, min, max) {
  return Math.min(Math.max(n, min), max);
}

export function normalizeEpubFontSize(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 100;
  const stepped = Math.round(numeric / 10) * 10;
  return Math.min(Math.max(stepped, 50), 300);
}

export function createEpubFontStyle(size, fontFamily = "", fontFaceCss = "") {
  const family = String(fontFamily ?? "").trim();
  const faces = String(fontFaceCss ?? "").trim();
  const fontFamilyRule = family ? `\n        html { font-family: ${family}; }` : "";
  const facesBlock = faces ? `\n        ${faces}` : "";
  return `
        @namespace epub "http://www.idpf.org/2007/ops";${facesBlock}
        html { font-size: ${size}% !important; }${fontFamilyRule}
      `;
}

export function resolveSectionPageTarget(index, page) {
  const total = Math.max(1, index.totalPages);
  const requested = Math.round(Number(page) || 1);
  const target = Math.min(Math.max(1, requested), total);
  let low = 0;
  let high = index.starts.length - 1;
  let section = 0;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    if (index.starts[mid] <= target) {
      section = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  const start = index.starts[section] ?? 1;
  const sectionPages = index.resolved[section] ?? 1;
  const localPage = Math.min(Math.max(1, target - start + 1), sectionPages);
  return { section, localPage, sectionPages, page: target, totalPages: total };
}
