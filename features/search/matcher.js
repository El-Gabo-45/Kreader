/**
 * search/matcher.js - Lógica pura de búsqueda en el DOM.
 *
 * No toca estado global, no renderiza, no modifica el DOM.
 * Solo recibe nodos y devuelve resultados de búsqueda.
 */

import { getTextLayers, createRange, isTextNode, SPAN_SELECTOR } from "./domHelpers.js";

/**
 * Busca todas las coincidencias de una palabra en los textLayers dados.
 * Devuelve un array de { span, range, layer }.
 * Función pura: no modifica estado ni DOM.
 */
export function findMatches({ layers, word }) {
  if (typeof word !== "string" || !word.trim()) return [];

  const query = word.toLowerCase();
  const matches = [];

  for (const layer of layers) {
    if (!layer) continue;

    for (const span of layer.querySelectorAll(SPAN_SELECTOR)) {
      const textNode = span.firstChild;
      if (!isTextNode(textNode)) continue;

      const text = textNode.textContent || "";
      const lower = text.toLowerCase();
      let index = lower.indexOf(query);

      while (index !== -1) {
        matches.push({
          span,
          range: createRange(textNode, index, index + word.length),
          layer,
        });
        index = lower.indexOf(query, index + 1);
      }
    }
  }

  return matches;
}

/**
 * Obtiene los textLayers disponibles para buscar.
 * Prioriza #scroll-container si existe, sino usa el layer proporcionado.
 */
export function getSearchLayers(textLayer) {
  const layers = getTextLayers();
  return layers.length ? layers : [textLayer].filter(Boolean);
}
