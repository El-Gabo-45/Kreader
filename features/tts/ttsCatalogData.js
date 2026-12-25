/**
 * Catálogo completo de voces Piper, dividido en bloques para mantener los
 * módulos de datos pequeños y fáciles de revisar.
 */

import { TTS_CATALOG_PART_1 } from "./ttsCatalogVoices1.js";
import { TTS_CATALOG_PART_2 } from "./ttsCatalogVoices2.js";
import { TTS_CATALOG_PART_3 } from "./ttsCatalogVoices3.js";

export const TTS_CATALOG = [
  ...TTS_CATALOG_PART_1,
  ...TTS_CATALOG_PART_2,
  ...TTS_CATALOG_PART_3,
];
