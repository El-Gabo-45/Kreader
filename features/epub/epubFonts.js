/**
 * Declaraciones @font-face para las fuentes autoalojadas que se inyectan en el
 * documento del EPUB y en el iframe de medición (no heredan el CSS global).
 */

import interLatinUrl from "../../assets/fonts/inter-latin.woff2?url";
import loraLatinUrl from "../../assets/fonts/lora-latin.woff2?url";
import atkinsonRegularUrl from "../../assets/fonts/atkinson-latin-400.woff2?url";
import atkinsonBoldUrl from "../../assets/fonts/atkinson-latin-700.woff2?url";
import jetbrainsMonoLatinUrl from "../../assets/fonts/jetbrains-mono-latin.woff2?url";
import { normalizeFontStyle } from "../../shared/storage/appSettings.js";
import { getRegisteredUserFont, getUserFontId } from "../../shared/storage/userFontStore.js";

function fontFace(family, url, weight) {
  return `@font-face { font-family: "${family}"; font-style: normal; font-weight: ${weight}; font-display: swap; src: url("${url}") format("woff2"); }`;
}

export function getEpubFontFaceCss(fontStyle) {
  const normalized = normalizeFontStyle(fontStyle);
  const userFontId = getUserFontId(normalized);
  if (userFontId) {
    const userFont = getRegisteredUserFont(userFontId);
    if (!userFont?.url || !userFont.format) return "";
    return fontFace(userFont.family, userFont.url, `100 900`).replace(
      'format("woff2")',
      `format("${userFont.format}")`,
    );
  }
  switch (normalized) {
    case "inter":
      return fontFace("Inter", interLatinUrl, "400 700");
    case "serif":
      return fontFace("Lora", loraLatinUrl, "400 700");
    case "accessible":
      return [
        fontFace("Atkinson Hyperlegible", atkinsonRegularUrl, "400"),
        fontFace("Atkinson Hyperlegible", atkinsonBoldUrl, "700"),
      ].join("\n");
    case "mono":
      return fontFace("JetBrains Mono", jetbrainsMonoLatinUrl, "400 700");
    default:
      return "";
  }
}
