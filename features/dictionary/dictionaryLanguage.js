/*
 * Copyright (C) 2023-2026  Yomitan Authors
 * Copyright (C) 2016-2022  Yomichan Authors
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <https://www.gnu.org/licenses/>.
 */

/*
 * Utilidades ligeras de idioma compartidas por el servicio de diccionarios.
 * No importan transformadores ni diccionarios de idioma para no bloquear el
 * arranque de la aplicación con el módulo completo de Yomitan.
 */

const CJK_LANGUAGES = new Set(["ja", "zh", "yue", "ko"]);

const LANGUAGE_CODES = [
  ["xxx", "xxx"],
  ["aii", "aii"],
  ["ar", "ara"],
  ["arz", "arz"],
  ["be", "bel"],
  ["bg", "bul"],
  ["br", "bre"],
  ["cs", "ces"],
  ["da", "dan"],
  ["de", "deu"],
  ["el", "ell"],
  ["en", "eng"],
  ["eo", "epo"],
  ["es", "spa"],
  ["et", "est"],
  ["eu", "eus"],
  ["fa", "fas"],
  ["fi", "fin"],
  ["fr", "fra"],
  ["ga", "gle"],
  ["gd", "gla"],
  ["grc", "grc"],
  ["gv", "glv"],
  ["haw", "haw"],
  ["he", "heb"],
  ["hi", "hin"],
  ["hu", "hun"],
  ["id", "ind"],
  ["it", "ita"],
  ["la", "lat"],
  ["lo", "lao"],
  ["lv", "lav"],
  ["ja", "jpn"],
  ["ka", "kat"],
  ["kk", "kaz"],
  ["kn", "kan"],
  ["km", "khm"],
  ["ko", "kor"],
  ["kw", "cor"],
  ["mn", "mon"],
  ["mt", "mlt"],
  ["hy", "hye"],
  ["nl", "nld"],
  ["no", "nor"],
  ["pl", "pol"],
  ["pt", "por"],
  ["ro", "ron"],
  ["ru", "rus"],
  ["sga", "sga"],
  ["sh", "hbs"],
  ["sq", "sqi"],
  ["sv", "swe"],
  ["th", "tha"],
  ["tl", "tgl"],
  ["tr", "tur"],
  ["tok", "tok"],
  ["uk", "ukr"],
  ["vi", "vie"],
  ["cy", "cym"],
  ["yi", "yid"],
  ["yue", "yue"],
  ["zh", "zho"],
];

const languageCodeSet = new Set();
const iso3ToIso = new Map();
for (const [iso, iso3] of LANGUAGE_CODES) {
  languageCodeSet.add(iso);
  iso3ToIso.set(iso3, iso);
}

const CJK_IDEOGRAPH_RANGES = [
  [0x4e00, 0x9fff],
  [0x3400, 0x4dbf],
  [0x20000, 0x2a6df],
  [0x2a700, 0x2b73f],
  [0x2b740, 0x2b81f],
  [0x2b820, 0x2ceaf],
  [0x2ceb0, 0x2ebef],
  [0x30000, 0x3134f],
  [0x31350, 0x323af],
  [0x2ebf0, 0x2ee5f],
  [0x323b0, 0x3347f],
  [0xf900, 0xfaff],
  [0x2f800, 0x2fa1f],
];

const CJK_PUNCTUATION_RANGE = [0x3000, 0x303f];
const FULLWIDTH_CHARACTER_RANGES = [
  [0xff10, 0xff19],
  [0xff21, 0xff3a],
  [0xff41, 0xff5a],
  [0xff01, 0xff0f],
  [0xff1a, 0xff1f],
  [0xff3b, 0xff3f],
  [0xff5b, 0xff60],
  [0xffe0, 0xffee],
];
const KANA_RANGES = [
  [0x3040, 0x309f],
  [0x30a0, 0x30ff],
];
const KOREAN_RANGES = [
  ...CJK_IDEOGRAPH_RANGES,
  CJK_PUNCTUATION_RANGE,
  ...FULLWIDTH_CHARACTER_RANGES,
  [0x1100, 0x11ff],
  [0x3130, 0x318f],
  [0xac00, 0xd7af],
  [0xa960, 0xa97f],
  [0xd7b0, 0xd7ff],
  [0xffa0, 0xffdf],
];

function isCodePointInRanges(codePoint, ranges) {
  for (const [min, max] of ranges) {
    if (codePoint >= min && codePoint <= max) return true;
  }
  return false;
}

export function isCodePointKana(codePoint) {
  return isCodePointInRanges(codePoint, KANA_RANGES);
}

export function isCodePointKanji(codePoint) {
  return isCodePointInRanges(codePoint, CJK_IDEOGRAPH_RANGES);
}

export function isCodePointKorean(codePoint) {
  return isCodePointInRanges(codePoint, KOREAN_RANGES);
}

export function normalizeLanguageCode(value) {
  const raw = String(value || "")
    .trim()
    .toLowerCase();
  if (!raw) return "";
  const base = raw.split(/[-_]/)[0];
  if (languageCodeSet.has(base)) return base;
  if (iso3ToIso.has(base)) return iso3ToIso.get(base);
  return "";
}

export function inferLanguageFromText(text, hint = "") {
  const normalizedHint = normalizeLanguageCode(hint);
  let hasKana = false;
  let hasHan = false;
  let hasHangul = false;
  for (const char of String(text || "")) {
    const codePoint = char.codePointAt(0);
    if (typeof codePoint !== "number") continue;
    if (isCodePointKana(codePoint)) hasKana = true;
    else if (isCodePointKorean(codePoint)) hasHangul = true;
    else if (isCodePointKanji(codePoint)) hasHan = true;
  }
  if (hasKana) return "ja";
  if (hasHangul) return "ko";
  if (hasHan) return normalizedHint === "zh" || normalizedHint === "yue" ? normalizedHint : "ja";
  if (normalizedHint && normalizedHint !== "xxx") return normalizedHint;
  return "es";
}

export function getSearchResolution(language) {
  return CJK_LANGUAGES.has(normalizeLanguageCode(language)) ? "letter" : "word";
}

export function isCjkLanguage(language) {
  return CJK_LANGUAGES.has(normalizeLanguageCode(language));
}

export function containsCjkCharacters(text) {
  for (const char of String(text || "")) {
    const codePoint = char.codePointAt(0);
    if (typeof codePoint !== "number") continue;
    if (isCodePointKana(codePoint) || isCodePointKanji(codePoint) || isCodePointKorean(codePoint)) {
      return true;
    }
  }
  return false;
}
