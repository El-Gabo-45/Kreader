import core from "./es/core.js";
import navigation from "./es/navigation.js";
import dictionary from "./es/dictionary.js";
import tts from "./es/tts.js";
import library from "./es/library.js";
import settings from "./es/settings.js";
import opds from "./es/opds.js";

// Catálogo plano del idioma, dividido por áreas funcionales.
export default {
  ...core,
  ...navigation,
  ...dictionary,
  ...tts,
  ...library,
  ...settings,
  ...opds,
};
