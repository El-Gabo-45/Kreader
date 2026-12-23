/**
 * search/matcher.js - Lógica pura de búsqueda en el DOM.
 * search/matcher.js - Pure DOM search logic.
 * No toca estado global, no renderiza, no modifica el DOM.
 * Solo recibe nodos y devuelve resultados de búsqueda.
 * Does not touch global state, does not render, does not modify the DOM.
 * Only receives nodes and returns search results.
 */

import { getTextLayers, createRange, isTextNode, SPAN_SELECTOR } from "./domHelpers.js";

/**
 * Busca todas las coincidencias de una palabra en los textLayers dados.
 * Devuelve un array de { span, range, layer }.
 * Función pura: no modifica estado ni DOM.
 * Searches for all matches of a word in the given textLayers.
 * Returns an array of { span, range, layer }.
 * Pure function: does not modify state or DOM.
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
 * 
 * Gets the available textLayers to search.
 * Prioritizes #scroll-container if it exists, otherwise uses the provided layer.
 */
export function getSearchLayers(textLayer) {
  const layers = getTextLayers();
  return layers.length ? layers : [textLayer].filter(Boolean);
}
