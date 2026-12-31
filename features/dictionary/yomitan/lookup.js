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
 * Adaptación del núcleo de búsqueda de términos de Yomitan
 * (`ext/js/language/translator.js`) para los diccionarios en memoria de
 * Kreader. Usa los módulos reales de transformación, preprocesado y
 * deinflexión de Yomitan; solo sustituye la consulta a IndexedDB por un
 * índice de términos en memoria.
 */

import { getAllLanguageTextProcessors } from './language/languages.js';
import { languageDescriptorMap } from './language/language-descriptors.js';
import { LanguageTransformer } from './language/language-transformer.js';
import { MultiLanguageTransformer } from './language/multi-language-transformer.js';
import { MAX_PROCESS_VARIANTS } from './language/text-processors.js';

import {
  containsCjkCharacters,
  getSearchResolution,
  inferLanguageFromText,
  isCjkLanguage,
  isCodePointKana,
  isCodePointKanji,
  isCodePointKorean,
  normalizeLanguageCode,
} from '../dictionaryLanguage.js';

export {
  containsCjkCharacters,
  getSearchResolution,
  inferLanguageFromText,
  isCjkLanguage,
  normalizeLanguageCode,
};

const MAX_DEINFLECTION_CACHE_SIZE = 128;

export function createYomitanLookupEngine() {
  const multiLanguageTransformer = new MultiLanguageTransformer();
  multiLanguageTransformer.prepare();

  /** @type {Map<string, {textPreprocessors: any[], textPostprocessors: any[]}>} */
  const textProcessors = new Map();
  for (const { iso, textPreprocessors = [], textPostprocessors = [] } of getAllLanguageTextProcessors()) {
    textProcessors.set(iso, { textPreprocessors, textPostprocessors });
  }

  /** @type {Map<string, any[]>} */
  const deinflectionCache = new Map();
  /** @type {Map<string, Map<string, number>>} */
  const conditionFlagsCache = new Map();

  function getProcessors(language) {
    return (
      textProcessors.get(language) ||
      textProcessors.get('xxx') || { textPreprocessors: [], textPostprocessors: [] }
    );
  }

  function getProcessedTexts(textCache, text, id, process) {
    let level1 = textCache.get(text);
    if (!level1) {
      level1 = new Map();
      textCache.set(text, level1);
    }
    let results = level1.get(id);
    if (typeof results === 'undefined') {
      results = process(text);
      if (results.length > MAX_PROCESS_VARIANTS) {
        results = results.slice(0, MAX_PROCESS_VARIANTS);
      }
      level1.set(id, results);
    }
    return results;
  }

  function getTextVariants(text, processors, sourceCache) {
    let variantsMap = new Map([[text, [[]]]]);
    for (const { id, textProcessor: { process } } of processors) {
      const newVariantsMap = new Map();
      for (const [variant, currentCandidateChains] of variantsMap) {
        for (const processed of getProcessedTexts(sourceCache, variant, id, process)) {
          const existingCandidates = newVariantsMap.get(processed);
          if (processed === variant) {
            if (typeof existingCandidates === 'undefined') {
              newVariantsMap.set(processed, currentCandidateChains);
            } else {
              newVariantsMap.set(processed, existingCandidates);
            }
          } else if (typeof existingCandidates === 'undefined') {
            newVariantsMap.set(
              processed,
              currentCandidateChains.map((candidate) => [...candidate, id]),
            );
          } else {
            newVariantsMap.set(processed, [
              ...existingCandidates,
              ...currentCandidateChains.map((candidate) => [...candidate, id]),
            ]);
          }
        }
      }
      variantsMap = newVariantsMap;
    }
    return variantsMap;
  }

  function getNextSubstring(searchResolution, currentString) {
    const nextSubstringLength =
      searchResolution === 'word'
        ? currentString.search(/[^\p{Letter}][\p{Letter}\p{Number}]*$/u)
        : currentString.length - 1;
    return currentString.substring(0, nextSubstringLength);
  }

  function createDeinflection(
    originalText,
    transformedText,
    deinflectedText,
    conditions,
    textProcessorRuleChainCandidates,
    inflectionRuleChainCandidates,
  ) {
    return {
      originalText,
      transformedText,
      deinflectedText,
      conditions,
      textProcessorRuleChainCandidates,
      inflectionRuleChainCandidates,
      databaseEntries: [],
    };
  }

  function getAlgorithmDeinflections(text, language, searchResolution) {
    const cacheKey = `${language}\u0000${searchResolution}\u0000${text}`;
    const cached = deinflectionCache.get(cacheKey);
    if (cached) return cached;

    const { textPreprocessors, textPostprocessors } = getProcessors(language);
    const deinflections = [];
    const sourceCache = new Map();

    for (
      let rawSource = text;
      rawSource.length > 0;
      rawSource = getNextSubstring(searchResolution, rawSource)
    ) {
      const preprocessedVariants = getTextVariants(rawSource, textPreprocessors, sourceCache);
      for (const [source, preprocessorCandidates] of preprocessedVariants) {
        for (const transformed of multiLanguageTransformer.transform(language, source)) {
          const { trace, conditions } = transformed;
          const postprocessedVariants = getTextVariants(
            transformed.text,
            textPostprocessors,
            sourceCache,
          );
          for (const [transformedText, postprocessorCandidates] of postprocessedVariants) {
            const inflectionRuleChainCandidate = {
              source: 'algorithm',
              inflectionRules: trace.map((frame) => frame.transform),
            };
            const textProcessorRuleChainCandidates = preprocessorCandidates.flatMap(
              (preprocessorCandidate) =>
                postprocessorCandidates.map((postprocessorCandidate) => [
                  ...preprocessorCandidate,
                  ...postprocessorCandidate,
                ]),
            );
            deinflections.push(
              createDeinflection(
                rawSource,
                source,
                transformedText,
                conditions,
                textProcessorRuleChainCandidates,
                [inflectionRuleChainCandidate],
              ),
            );
          }
        }
      }
    }

    if (deinflectionCache.size >= MAX_DEINFLECTION_CACHE_SIZE) {
      const firstKey = deinflectionCache.keys().next().value;
      if (firstKey !== undefined) deinflectionCache.delete(firstKey);
    }
    deinflectionCache.set(cacheKey, deinflections);
    return deinflections;
  }

  function getConditionFlagsFromPartsOfSpeech(language, rules) {
    const resolvedLanguage = normalizeLanguageCode(language) || 'xxx';
    const list = Array.isArray(rules) ? rules : [];
    let cacheForLanguage = conditionFlagsCache.get(resolvedLanguage);
    if (!cacheForLanguage) {
      cacheForLanguage = new Map();
      conditionFlagsCache.set(resolvedLanguage, cacheForLanguage);
    }
    const key = list.join('\u0000');
    let flags = cacheForLanguage.get(key);
    if (typeof flags === 'undefined') {
      flags = multiLanguageTransformer.getConditionFlagsFromPartsOfSpeech(
        resolvedLanguage,
        list,
      );
      cacheForLanguage.set(key, flags);
    }
    return flags;
  }

  function getCandidateTerms(text, { language, searchResolution = null } = {}) {
    const resolvedLanguage = normalizeLanguageCode(language) || 'xxx';
    const resolution = searchResolution || getSearchResolution(resolvedLanguage);
    const deinflections = getAlgorithmDeinflections(text, resolvedLanguage, resolution);
    const terms = new Set();
    for (const deinflection of deinflections) {
      const candidate = deinflection?.deinflectedText;
      if (typeof candidate === 'string' && candidate.length > 0) terms.add(candidate);
    }
    return Array.from(terms);
  }

  function findTerms(text, { language, entriesByTerm, searchResolution = null } = {}) {
    const resolvedLanguage = normalizeLanguageCode(language) || 'xxx';
    const resolution = searchResolution || getSearchResolution(resolvedLanguage);
    const deinflections = getAlgorithmDeinflections(text, resolvedLanguage, resolution);
    const matches = [];
    let originalTextLength = 0;

    const addEntry = (entry, deinflection, originalLength) => {
      const entryConditions = getConditionFlagsFromPartsOfSpeech(resolvedLanguage, entry.rules);
      if (!LanguageTransformer.conditionsMatch(deinflection.conditions, entryConditions)) {
        return;
      }
      originalTextLength = Math.max(originalTextLength, originalLength);
      matches.push({
        entry,
        originalText: deinflection.originalText,
        transformedText: deinflection.transformedText,
        deinflectedText: deinflection.deinflectedText,
        conditions: deinflection.conditions,
        inflectionRuleChainCandidates: deinflection.inflectionRuleChainCandidates,
        textProcessorRuleChainCandidates: deinflection.textProcessorRuleChainCandidates,
        maxOriginalTextLength: originalLength,
        sourceTermExactMatchCount: deinflection.deinflectedText === entry.term ? 1 : 0,
      });
    };

    for (const deinflection of deinflections) {
      const entries = entriesByTerm?.get?.(deinflection.deinflectedText);
      if (!entries) continue;
      const originalLength = [...deinflection.originalText].length;
      if (Array.isArray(entries)) {
        for (const entry of entries) addEntry(entry, deinflection, originalLength);
      } else {
        addEntry(entries, deinflection, originalLength);
      }
    }

    return { matches, originalTextLength };
  }

  return {
    findTerms,
    getCandidateTerms,
    getConditionFlagsFromPartsOfSpeech,
    getSearchResolution,
  };
}
