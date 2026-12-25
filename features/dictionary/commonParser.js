/**
 * Lectores de diccionarios comunes: JSON (lista, mapa de palabras o banco
 * Yomitan), CSV/TSV con o sin cabecera y texto plano `término: definición`.
 */

import { normalizeWhitespace } from "./dictionaryModel.js";
import { decodeText } from "./dictionaryEntryFactory.js";

export { parseJsonDictionary } from "./jsonDictionaryParser.js";
export {
  parseDelimitedDictionary,
  parseTextDictionary,
} from "./delimitedDictionaryParser.js";
export { decodeText, normalizeWhitespace };
