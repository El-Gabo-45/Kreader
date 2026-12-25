import core from "./en/core.js";
import navigation from "./en/navigation.js";
import dictionary from "./en/dictionary.js";
import tts from "./en/tts.js";
import library from "./en/library.js";
import settings from "./en/settings.js";
import opds from "./en/opds.js";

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
