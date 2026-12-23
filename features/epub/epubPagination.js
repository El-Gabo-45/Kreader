/**
 * Cálculo de páginas reales para EPUB reflowable.
 *
 * El paginador de foliate-js añade dos columnas técnicas (una a cada lado de
 * la sección), por lo que las páginas legibles de una sección son `pages - 2`.
 * Las secciones no tienen por qué medir lo mismo: las ya medidas usan su
 * conteo exacto y las pendientes se estiman por proporción de bytes hasta que
 * el medidor oculto las confirme.
 */

export function readPaginatorPageCount(paginator) {
  const raw = Math.round(Number(paginator?.pages));
  if (!Number.isFinite(raw) || raw <= 2) return 1;
  return Math.max(1, raw - 2);
}

export function readPaginatorLocalPage(paginator, sectionPages) {
  const max = Math.max(1, Math.round(Number(sectionPages) || 1));
  const raw = Math.round(Number(paginator?.page));
  if (!Number.isFinite(raw) || raw < 1) return 1;
  return Math.min(Math.max(raw, 1), max);
}

function sectionSize(section) {
  const value = Number(section?.size);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/**
 * Resuelve los conteos efectivos de todas las secciones.
 * `counts[index]` es exacto cuando no es null; el resto se estima a partir de
 * la proporción bytes/página de las secciones ya conocidas.
 */
export function resolveSectionCounts(counts, sections, totalSections) {
  const total = Math.max(1, Math.round(Number(totalSections) || sections?.length || 1));
  const known = Array.from({ length: total }, () => null);

  let knownBytes = 0;
  let knownPages = 0;
  for (let index = 0; index < total; index += 1) {
    const count = Number(counts?.[index]);
    if (Number.isFinite(count) && count > 0) {
      const rounded = Math.max(1, Math.round(count));
      known[index] = rounded;
      const size = sectionSize(sections?.[index]);
      if (size > 0) {
        knownBytes += size;
        knownPages += rounded;
      }
    }
  }

  const bytesPerPage = knownBytes > 0 && knownPages > 0 ? knownBytes / knownPages : 0;
  const resolved = Array.from({ length: total }, () => 1);
  for (let index = 0; index < total; index += 1) {
    if (known[index] != null) {
      resolved[index] = known[index];
      continue;
    }
    const size = sectionSize(sections?.[index]);
    if (bytesPerPage > 0 && size > 0) {
      resolved[index] = Math.max(1, Math.round(size / bytesPerPage));
    } else {
      resolved[index] = 1;
    }
  }
  return resolved;
}

export function getTotalPageCount(counts, sections, totalSections) {
  const resolved = resolveSectionCounts(counts, sections, totalSections);
  let total = 0;
  for (const value of resolved) total += value;
  return total;
}

export function getSectionStartPage(index, counts, sections, totalSections, resolvedCounts = null) {
  const resolved = resolvedCounts ?? resolveSectionCounts(counts, sections, totalSections);
  const safeIndex = Math.min(Math.max(0, index), resolved.length - 1);
  let start = 1;
  for (let current = 0; current < safeIndex; current += 1) start += resolved[current];
  return start;
}

/**
 * Índice reutilizable de secciones: conteos resueltos, página inicial de cada
 * sección y total. Evita recalcular y asignar arrays por cada consulta.
 */
export function createSectionPageIndex(counts, sections, totalSections) {
  const resolved = resolveSectionCounts(counts, sections, totalSections);
  const starts = [];
  let totalPages = 0;
  for (let index = 0; index < resolved.length; index += 1) {
    starts[index] = totalPages + 1;
    totalPages += resolved[index];
  }
  return { resolved, starts, totalPages };
}

export function getGlobalPage({
  section,
  localPage,
  counts,
  sections,
  totalSections,
  resolvedCounts = null,
}) {
  const total = Math.max(1, Math.round(Number(totalSections) || sections?.length || 1));
  const safeSection = Math.min(Math.max(0, Math.round(Number(section) || 0)), total - 1);
  const resolved = resolvedCounts ?? resolveSectionCounts(counts, sections, total);
  let start = 1;
  for (let current = 0; current < safeSection; current += 1) start += resolved[current];
  const count = resolved[safeSection];
  const local = Math.min(Math.max(1, Math.round(Number(localPage) || 1)), Math.max(1, count));
  return start + local - 1;
}

export function resolveGlobalPage({
  page,
  counts,
  sections,
  totalSections,
  resolvedCounts = null,
}) {
  const total = Math.max(1, Math.round(Number(totalSections) || sections?.length || 1));
  const resolved = resolvedCounts ?? resolveSectionCounts(counts, sections, total);
  const totalPages = resolved.reduce((sum, value) => sum + value, 0);
  const requested = Math.round(Number(page) || 1);
  const target = Math.min(Math.max(1, requested), Math.max(1, totalPages));

  let remaining = target;
  for (let index = 0; index < total; index += 1) {
    const count = resolved[index];
    if (remaining <= count) {
      return {
        section: index,
        localPage: remaining,
        sectionPages: count,
        page: target,
        totalPages,
      };
    }
    remaining -= count;
  }

  const last = total - 1;
  return {
    section: last,
    localPage: resolved[last],
    sectionPages: resolved[last],
    page: totalPages,
    totalPages,
  };
}

export function buildSectionPageRanges(counts, sections, totalSections) {
  const total = Math.max(1, Math.round(Number(totalSections) || sections?.length || 1));
  const resolved = resolveSectionCounts(counts, sections, total);
  let start = 1;
  return resolved.map((pages, index) => {
    const range = { index, startPage: start, pages, endPage: start + pages - 1 };
    start += pages;
    return range;
  });
}
