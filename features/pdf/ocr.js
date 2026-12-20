const CONTROL_CHAR_RE = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g;

function hasGarbagePatterns(text) {
  if (!text || text.trim().length < 3) return true;

  const controlChars = (text.match(CONTROL_CHAR_RE) || []).length;
  if (controlChars > 0) return true;

  const repeatedRuns = (text.match(/(.)\1{3,}/g) || []).length;
  if (repeatedRuns > 1) return true;

  const words = text.split(/\s+/).filter((w) => w.length > 0);
  if (words.length === 0) return true;

  let garbageWords = 0;
  let alnumChars = 0;
  let totalChars = text.length;

  for (const w of words) {
    const alnum = (w.match(/[A-Za-zÀ-ÿ0-9]/g) || []).length;
    alnumChars += alnum;
    if (w.length > 2 && alnum / w.length < 0.5) garbageWords++;
  }

  const alnumRatio = totalChars > 0 ? alnumChars / totalChars : 0;

  if (alnumRatio < 0.3 && totalChars > 50) return true;

  if (garbageWords / words.length > 0.1) return true;

  return false;
}

export function isTextLayerCorrupt(textLayer) {
  return hasGarbagePatterns(textLayer.textContent || "");
}

function cleanSpanText(text) {
  return text.replace(CONTROL_CHAR_RE, "").replace(/\s+/g, " ").trim();
}

export async function repairTextLayerIfCorrupt({ textLayer, _page, _viewport, force = false }) {
  const text = textLayer.textContent || "";
  if (!force && !hasGarbagePatterns(text)) return false;

  console.log("[OCR] Limpiando text layer (quitando caracteres de control)");

  const spans = textLayer.querySelectorAll("span");
  let cleaned = 0;
  let removed = 0;

  for (const span of spans) {
    const original = span.textContent || "";
    const cleanedText = cleanSpanText(original);

    if (cleanedText.length === 0) {
      span.remove();
      removed++;
    } else {
      span.textContent = cleanedText;
      cleaned++;
    }
  }

  console.log(`[OCR] Limpieza: ${cleaned} spans limpiados, ${removed} spans vacíos eliminados`);

  if (cleaned === 0 && removed === 0) {
    console.error("[OCR] No se pudo limpiar el text layer");
    return false;
  }

  console.log(`[OCR] Text layer limpiado`);
  return true;
}
