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

function fontFace(family, url, weight) {
  return `@font-face { font-family: "${family}"; font-style: normal; font-weight: ${weight}; font-display: swap; src: url("${url}") format("woff2"); }`;
}

export function getEpubFontFaceCss(fontStyle) {
  switch (normalizeFontStyle(fontStyle)) {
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
