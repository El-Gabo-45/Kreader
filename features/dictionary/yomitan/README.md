# Yomitan (recorte)

Módulos de Yomitan (`yomitan-master.zip`, revisión `93f66dd291bf3ed82a8841ed3cc8bc12c7141f0b`) usados para localizar la palabra bajo el puntero, preprocesar texto, deinflectar y buscar términos en Kreader.

- `core/`: `log`, `event-dispatcher`, `extension-error`, `to-error`
- `data/string-util.js`
- `dom/`: `document-util.js`, `dom-text-scanner.js`, `text-source-generator.js`, `text-source-range.js`, `text-source-element.js`
- `language/`: módulos de idiomas de Yomitan (`language-descriptors.js`, `languages.js`, `language-transformer.js`, `multi-language-transformer.js`, `text-processors.js`, `language-transforms.js`, transformaciones/preprocesadores por idioma, incluidos `ja/` y `ko/`). Se omitieron `translator.js` y `text-scanner.js`; su lógica de búsqueda se adapta en `lookup.js`.
- `lib/`: dependencias empaquetadas por Yomitan: `kanji-processor` 1.0.2 (MIT, `KANJI_PROCESSOR_LICENSE`) y `hangul-js` 0.2.6 (MIT, `HANGUL_JS_LICENSE`), convertidas a módulos ES para Vite. Los JSON de variantes kanji se convirtieron en módulos JS.
- `lookup.js`: adaptación del núcleo de `translator.js` (`_getAlgorithmDeinflections`, `_getTextVariants`, `_getProcessedTexts`, `_getNextSubstring`, `_findTermsInternal`) a un índice de términos en memoria, conservando la deinflexión, el filtrado por condiciones POS y el cálculo de `originalTextLength`.

Cambios funcionales mínimos respecto al original para integrarlo en Kreader:

- `TextSourceGenerator` acepta `options.document` (y usa su `defaultView`) para funcionar también dentro del iframe de EPUB.
- `TextSourceGenerator._getElementsFromPoint` devuelve una lista vacía si el documento no implementa `elementFromPoint`/`elementsFromPoint`.
- `DOMTextScanner` obtiene los estilos con `ownerDocument.defaultView` para nodos dentro del iframe de EPUB.
- Los imports de `ja/japanese-text-preprocessors.js`, `ko/korean-text-processors.js` y `ko/korean-transforms.js` apuntan a `../../lib/` en lugar de `../../../lib/`.

El resto conserva la licencia y cabeceras originales (GPL-3.0-or-later, Yomitan Authors / Yomichan Authors).
