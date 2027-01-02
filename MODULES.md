# Referencia de módulos — Kreader

Documentación detallada de cada módulo, sus exportaciones, parámetros y valores de retorno.

## Índice

- [Estado compartido (`shared/state/`)](#estado-compartido-sharedstate)
- [Almacenamiento (`shared/storage/`)](#almacenamiento-sharedstorage)
- [Internacionalización (`shared/i18n/`)](#internacionalización-sharedi18n)
- [DOM (`shared/dom/`)](#dom-shareddom)
- [PDF (`features/pdf/`)](#pdf-featurespdf)
- [EPUB (`features/epub/`)](#epub-featuresepub)
- [TTS (`features/tts/`)](#tts-featurestts)
- [Diccionarios (`features/dictionary/`)](#diccionarios-featuresdictionary)
- [Anotaciones (`features/annotations/`)](#anotaciones-featuresannotations)
- [Búsqueda (`features/search/`)](#búsqueda-featuressearch)
- [Biblioteca (`features/library/`)](#biblioteca-featureslibrary)
- [Viewer (`features/viewer/`)](#viewer-featuresviewer)
- [Toolbar (`features/toolbar/`)](#toolbar-featurestoolbar)
- [Navegación (`features/navigation/`)](#navegación-featuresnavigation)
- [Configuración (`features/settings/`)](#configuración-featuressettings)
- [Otras utilidades](#otras-utilidades)

---

## Estado compartido (`shared/state/`)

### `appState.js`

Single Source of Truth de la aplicación.

#### Exportaciones

| Función                        | Parámetros                                  | Retorno                                                     | Descripción                                          |
| ------------------------------ | ------------------------------------------- | ----------------------------------------------------------- | ---------------------------------------------------- |
| `getTool()`                    | —                                           | `string \| null`                                            | Herramienta activa (highlight, underline, null)      |
| `setTool(tool)`                | `tool: string`                              | `void`                                                      | Establece herramienta activa                         |
| `getColor()`                   | —                                           | `{ highlight: string; underline: string; default: string }` | Colores por herramienta                              |
| `setColor(color)`              | `color: string`                             | `void`                                                      | Establece color de la herramienta activa             |
| `setColors(colors)`            | `colors: Partial<{ highlight, underline }>` | `void`                                                      | Establece múltiples colores a la vez                 |
| `getCustomColors()`            | —                                           | `string[]`                                                  | Colores personalizados guardados                     |
| `addCustomColor(value)`        | `value: string`                             | `string \| null`                                            | Añade color personalizado (valida hex)               |
| `getThickness()`               | —                                           | `{ highlight: number; underline: number }`                  | Grosor por herramienta                               |
| `setThickness(tool, value)`    | `tool: string, value: number`               | `void`                                                      | Establece grosor de una herramienta                  |
| `getPage()`                    | —                                           | `number`                                                    | Página actual                                        |
| `setPage(page)`                | `page: number`                              | `void`                                                      | Establece página actual                              |
| `getZoom()`                    | —                                           | `number`                                                    | Nivel de zoom                                        |
| `setZoom(zoom)`                | `zoom: number`                              | `void`                                                      | Establece nivel de zoom                              |
| `getRotation()`                | —                                           | `number`                                                    | Rotación en grados                                   |
| `setRotation(rotation)`        | `rotation: number`                          | `void`                                                      | Establece rotación                                   |
| `getSearchState()`             | —                                           | `SearchState`                                               | Estado de búsqueda (coincidencias, índice, overlays) |
| `setCurrentPageGetter(fn)`     | `fn: () => number`                          | `void`                                                      | Registra función para obtener página actual          |
| `setOverlayContainer(el)`      | `el: HTMLElement`                           | `void`                                                      | Establece contenedor de overlays de búsqueda         |
| `getAnnotations()`             | —                                           | `Annotation[]`                                              | Lista de anotaciones                                 |
| `addAnnotation(ann)`           | `ann: Annotation`                           | `void`                                                      | Añade anotación                                      |
| `removeAnnotations(predicate)` | `predicate: (ann) => boolean`               | `number`                                                    | Elimina anotaciones que coincidan                    |
| `findAnnotations(predicate)`   | `predicate: (ann) => boolean`               | `Annotation[]`                                              | Busca anotaciones que coincidan                      |

### `viewerState.js`

Proxy de compatibilidad sobre `appState.js`. Expone getters/setters que delegan directamente en `appState`.

| Propiedad   | Tipo                       | Descripción                    |
| ----------- | -------------------------- | ------------------------------ |
| `tool`      | `string \| null`           | Herramienta activa             |
| `color`     | `string`                   | Color de la herramienta activa |
| `page`      | `number`                   | Página actual                  |
| `zoom`      | `number`                   | Nivel de zoom                  |
| `rotation`  | `number`                   | Rotación en grados             |
| `thickness` | `{ highlight, underline }` | Grosor por herramienta         |

Exportaciones nombradas: `setTool, setThickness, setColor, getColor, setColors, getCustomColors, addCustomColor`.

### `scrollModeState.js`

Estado del modo de desplazamiento continuo (scroll).

---

## Almacenamiento (`shared/storage/`)

### `appSettings.js`

Configuración persistente de la aplicación en `localStorage`.

| Función                               | Parámetros                                       | Retorno       | Descripción                                          |
| ------------------------------------- | ------------------------------------------------ | ------------- | ---------------------------------------------------- |
| `loadAppSettings()`                   | —                                                | `AppSettings` | Carga ajustes (tema, escala PDF, tamaño fuente EPUB) |
| `saveAppSettings(settings, source?)`  | `settings: AppSettings, source?: string`         | `void`        | Guarda ajustes                                       |
| `updateAppSettings(partial, source?)` | `partial: Partial<AppSettings>, source?: string` | `void`        | Fusiona ajustes existentes con parciales             |
| `applyThemePreference(theme)`         | `theme: string`                                  | `void`        | Aplica tema claro/oscuro al documento                |
| `applyAccentColor(color)`             | `color: string`                                  | `void`        | Aplica color de acento                               |

### `documentStore.js`

Último documento abierto y vista inicial.

| Función                 | Parámetros               | Retorno                           | Descripción              |
| ----------------------- | ------------------------ | --------------------------------- | ------------------------ |
| `loadLastDocument()`    | —                        | `{ file, docType } \| null`       | Último documento abierto |
| `saveLastDocument(doc)` | `doc: { file, docType }` | `Promise<void>`                   | Guarda último documento  |
| `clearLastDocument()`   | —                        | `Promise<void>`                   | Limpia último documento  |
| `loadLastView()`        | —                        | `"document" \| "library" \| null` | Última vista activa      |
| `saveLastView(view)`    | `view: string`           | `Promise<void>`                   | Guarda última vista      |

### `readingProgress.js`

Progreso de lectura por documento.

| Función                                        | Parámetros                    | Retorno         | Descripción                            |
| ---------------------------------------------- | ----------------------------- | --------------- | -------------------------------------- |
| `loadReadingProgress(file, docType)`           | `file: File, docType: string` | `Progress`      | Carga progreso (página, CFI, fracción) |
| `saveReadingProgress(file, docType, progress)` | `file, docType, progress`     | `Promise<void>` | Guarda progreso                        |
| `clearActiveDocument()`                        | —                             | `void`          | Limpia documento activo                |
| `setActiveDocument(file, docType)`             | `file: File, docType: string` | `void`          | Establece documento activo             |

### `annotationStore.js`

Almacenamiento de anotaciones por documento.

| Función                                       | Parámetros                    | Retorno         | Descripción                 |
| --------------------------------------------- | ----------------------------- | --------------- | --------------------------- |
| `loadAnnotations(file, docType)`              | `file: File, docType: string` | `Annotation[]`  | Carga anotaciones guardadas |
| `saveAnnotations(file, docType, annotations)` | `file, docType, annotations`  | `Promise<void>` | Guarda anotaciones          |

### `backupManager.js`

Backup y restauración de configuración.

| Función              | Parámetros     | Retorno         | Descripción                      |
| -------------------- | -------------- | --------------- | -------------------------------- |
| `exportBackup()`     | —              | `string`        | Exporta configuración como JSON  |
| `importBackup(json)` | `json: string` | `Promise<void>` | Importa configuración desde JSON |

### `localSettingsSync.js`

Sincronización de ajustes entre pestañas/ventanas.

---

## Internacionalización (`shared/i18n/`)

### `index.js`

| Función           | Parámetros                     | Retorno         | Descripción                                 |
| ----------------- | ------------------------------ | --------------- | ------------------------------------------- |
| `initI18n()`      | —                              | `Promise<void>` | Inicializa sistema de traducción            |
| `t(key, params?)` | `key: string, params?: object` | `string`        | Traduce una clave con parámetros opcionales |

### `locales.js`

| Exportación     | Tipo       | Descripción                          |
| --------------- | ---------- | ------------------------------------ |
| `locales`       | `string[]` | Idiomas disponibles (`["es", "en"]`) |
| `currentLocale` | `string`   | Idioma actual                        |

### `messages/{es,en}/`

Archivos de mensajes por dominio:

- `core.js` — Mensajes principales (errores, carga, OCR)
- `dictionary.js` — Mensajes de diccionarios
- `library.js` — Mensajes de biblioteca
- `navigation.js` — Mensajes de navegación
- `opds.js` — Mensajes de OPDS
- `settings.js` — Mensajes de ajustes
- `tts.js` — Mensajes de TTS

---

## DOM (`shared/dom/`)

### `domMap.js`

| Función          | Parámetros | Retorno  | Descripción                                                                         |
| ---------------- | ---------- | -------- | ----------------------------------------------------------------------------------- |
| `createDomMap()` | —          | `DomMap` | Mapa de referencias a elementos del DOM (toolbar, canvas, text layer, inputs, etc.) |

### `iconLoader.js`

| Función       | Parámetros | Retorno         | Descripción                    |
| ------------- | ---------- | --------------- | ------------------------------ |
| `loadIcons()` | —          | `Promise<void>` | Carga iconos SVG dinámicamente |

### `iframeSandboxFix.js`

| Función                         | Parámetros      | Retorno   | Descripción                                                     |
| ------------------------------- | --------------- | --------- | --------------------------------------------------------------- |
| `installIframeSandboxFix()`     | —               | `boolean` | No-op (foliate gestiona su propia sandbox)                      |
| `restrictFoliateSandbox(value)` | `value: string` | `string`  | Retira `allow-scripts` de la combinación insegura de foliate-js |

---

## Coordinación asíncrona (`shared/async/`)

### `latestRequest.js`

`createLatestRequestController()` cancela la señal de la operación anterior y
permite comprobar si una respuesta todavía es vigente.

## Formatos de documentos (`shared/document/`)

### `formats.js`

Centraliza extensiones, etiquetas, MIME y tipo lógico para que biblioteca y
OPDS compartan el mismo catálogo sin depender entre sí.

---

## PDF (`features/pdf/`)

### `document.js`

Carga y gestión de documentos PDF con pdfjs-dist 6.5.438.

| Función                           | Parámetros                                                                    | Retorno                            | Descripción                                                          |
| --------------------------------- | ----------------------------------------------------------------------------- | ---------------------------------- | -------------------------------------------------------------------- |
| `loadPDF(pdfUrl, options?)`       | `pdfUrl: string, options?: { signal?: AbortSignal, activate?: boolean, ... }` | `Promise<PDFDocumentProxy>`        | Carga un PDF; puede cancelarse y diferir la activación del documento |
| `activatePDF(target, targetUrl?)` | `target: PDFDocumentProxy, targetUrl?: string`                                | `boolean`                          | Publica un PDF ya cargado como documento activo                      |
| `destroyPDF(target?)`             | `target?: PDFDocumentProxy`                                                   | `Promise<void> o void`             | Libera el documento específico sin borrar uno más reciente           |
| `getPdfDoc()`                     | —                                                                             | `PDFDocumentProxy`                 | Devuelve el documento PDF cargado                                    |
| `getTotalPages()`                 | —                                                                             | `number`                           | Número total de páginas                                              |
| `isLoaded()`                      | —                                                                             | `boolean`                          | Indica si hay un PDF cargado                                         |
| `getPdfResourceUrls()`            | —                                                                             | `{ cMapUrl, standardFontDataUrl }` | URLs relativas de recursos PDF.js                                    |

### `pageRenderer.js`

Renderizado de páginas PDF y capa de texto.

| Función                                                                                                               | Parámetros                                 | Retorno               | Descripción                                                            |
| --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | --------------------- | ---------------------------------------------------------------------- |
| `renderPage({ pageNumber, canvas, textLayer, viewer, pdfDoc, onPageRendered, animate, renderScale, renderRotation })` | Objeto de opciones                         | `Promise<boolean>`    | Renderiza una página en su superficie y escala/rotación independientes |
| `cancelRender(canvas)`                                                                                                | `canvas: HTMLCanvasElement`                | `void`                | Cancela solo el render asociado a esa superficie                       |
| `renderTextLayer({ textContentSource, container, viewport })`                                                         | Objeto de opciones                         | `Promise<void>`       | Construye capa de texto con spans posicionados                         |
| `setScale(value)`                                                                                                     | `value: number`                            | `void`                | Establece escala (rango 0.5–4.0)                                       |
| `getScale()`                                                                                                          | —                                          | `number`              | Escala actual                                                          |
| `zoomIn()`                                                                                                            | —                                          | `void`                | Aumenta zoom en 0.25                                                   |
| `zoomOut()`                                                                                                           | —                                          | `void`                | Disminuye zoom en 0.25                                                 |
| `rotateLeft()`                                                                                                        | —                                          | `void`                | Rota 90° a la izquierda                                                |
| `rotateRight()`                                                                                                       | —                                          | `void`                | Rota 90° a la derecha                                                  |
| `flip()`                                                                                                              | —                                          | `void`                | Rota 180°                                                              |
| `getRotation()`                                                                                                       | —                                          | `number`              | Rotación actual                                                        |
| `setRotation(value)`                                                                                                  | `value: number`                            | `void`                | Establece rotación                                                     |
| `getPageTextQuality(page, canvas?)`                                                                                   | `page: number, canvas?: HTMLCanvasElement` | `TextQuality \| null` | Calidad de texto de una página/superficie                              |
| `runOCRForPage({ pageNumber, pdfDoc, canvas, textLayer, onPageRendered, onProgress, background })`                    | Objeto de opciones                         | `Promise<OCRResult>`  | Ejecuta OCR bajo demanda sobre una página                              |

### `pdfRenderer.js`

| Función                                                                                                                         | Parámetros         | Retorno                | Descripción                                                     |
| ------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ---------------------- | --------------------------------------------------------------- |
| `createPdfRenderer({ canvas, textLayer, viewer, url, onPageRendered, signal, deferActivation, initialScale, initialRotation })` | Objeto de opciones | `Promise<PdfRenderer>` | Crea renderer PDF; puede prepararse sin sustituir el PDF activo |

La API de renderer expone `attachSurface()`, `activate()`, `setScale()`,
`detachAbortSignal()` y `destroy()`. La secuencia de preparación permite
renderizar la primera página fuera de pantalla y publicar la nueva superficie
solo cuando está lista; `destroy()` cancela tareas PDF.js y OCR pendientes.

### `pageController.js`

| Función                                   | Parámetros         | Retorno          | Descripción                               |
| ----------------------------------------- | ------------------ | ---------------- | ----------------------------------------- |
| `initPageController({ pdf, totalPages })` | Objeto de opciones | `PageController` | Controlador de página actual y navegación |

### `scrollModeController.js`

| Función                                                | Parámetros         | Retorno | Descripción                             |
| ------------------------------------------------------ | ------------------ | ------- | --------------------------------------- |
| `initScrollMode({ pdf, pdfDoc, url, getCurrentPage })` | Objeto de opciones | `void`  | Inicializa modo desplazamiento continuo |
| `cleanupScrollMode()`                                  | —                  | `void`  | Limpia recursos del modo scroll         |

### `ocr.js`

Motor OCR PaddleOCR PP-OCRv5.

| Función                                                               | Parámetros               | Retorno                               | Descripción                               |
| --------------------------------------------------------------------- | ------------------------ | ------------------------------------- | ----------------------------------------- |
| `runOCR({ textLayer, page, viewport, force, onProgress, isCurrent })` | Objeto de opciones       | `Promise<OCRResult>`                  | Ejecuta OCR local sobre una página        |
| `cleanTextLayer(textLayer)`                                           | `textLayer: HTMLElement` | `{ cleaned: number; removed: number } | { cleaned: 0; removed: 0 }`               | Limpia caracteres corruptos del text layer |
| `isTextLayerCorrupt(textLayer)`                                       | `textLayer: HTMLElement` | `boolean`                             | Detecta si el text layer está corrupto    |
| `applyCachedOCR({ page, textLayer, viewport })`                       | Objeto de opciones       | `boolean`                             | Reaplica OCR cacheado al viewport actual  |
| `repairTextLayerIfCorrupt(options)`                                   | Objeto de opciones       | `Promise<OCRResult>`                  | Fuerza OCR si el text layer está corrupto |
| `disposeOcrEngine()`                                                  | —                        | `Promise<void>`                       | Libera el motor OCR                       |

**OCRResult:**

```ts
{
  repaired: boolean;
  cancelled?: boolean;
  skipped?: boolean;
  wordCount: number;
  lineCount: number;
  error?: string;
  metrics?: any;
}
```

### `ocrController.js`

| Función                      | Parámetros         | Retorno | Descripción                             |
| ---------------------------- | ------------------ | ------- | --------------------------------------- |
| `initOCRController({ pdf })` | `pdf: PdfRenderer` | `void`  | Inicializa controlador UI del botón OCR |

### `textQualityAnalyzer.js`

| Función                         | Parámetros               | Retorno                | Descripción                      |
| ------------------------------- | ------------------------ | ---------------------- | -------------------------------- |
| `isTextLayerCorrupt(textLayer)` | `textLayer: HTMLElement` | `boolean`              | Detecta capas de texto corruptas |
| `cleanTextLayer(textLayer)`     | `textLayer: HTMLElement` | `{ cleaned, removed }` | Limpia caracteres corruptos      |

### `debug.js`

Herramientas de debug expuestas en `window.__KreaderDebug`.

| Comando                      | Parámetros              | Descripción                         |
| ---------------------------- | ----------------------- | ----------------------------------- |
| `quality(page)`              | `page: number`          | Calidad de texto de una página      |
| `forceOCR(page)`             | `page: number`          | Forzar OCR en una página            |
| `text(page)`                 | `page: number`          | Texto extraído de una página        |
| `status()`                   | —                       | Estado general del renderizador     |
| `registerRenderer(renderer)` | `renderer: PdfRenderer` | Registrar renderer PDF actual       |
| `setPageNumber(page)`        | `page: number`          | Establecer página actual para debug |

---

## EPUB (`features/epub/`)

### `epubRenderer.js`

| Función                                                                                                                                                                                          | Parámetros         | Retorno                 | Descripción                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------ | ----------------------- | --------------------------------------------------------- |
| `createEpubRenderer({ container, file, initialLocation, initialAnnotations, initialFontSize, onFontSizeChange, onDictionaryLookup, onSpeakSelection, onAnnotationsChange, onRelocate, signal })` | Objeto de opciones | `Promise<EpubRenderer>` | Crea renderer EPUB con cancelación y limpieza de recursos |

### `epubPagination.js`

Cálculo de páginas y posiciones (CFI) para documentos reflowables.

### `epubLayoutManager.js`

Gestión de geometría y layout del contenido EPUB.

### `epubPageMeasurer.js`

Medición de páginas para paginación EPUB.

### `epubDirection.js`

Dirección de lectura (LTR/RTL).

### `epubAnnotations.js` / `epubAnnotationModel.js` / `epubAnnotationPainting.js`

Anotaciones en EPUB (resaltado, subrayado, modelo de datos, pintado).

### `epubSearch.js` / `epubSearchController.js`

Búsqueda de texto en EPUB.

---

## TTS (`features/tts/`)

### `ttsController.js`

Controlador principal de lectura en voz alta.

| Función                                                                                                                                                | Parámetros         | Retorno         | Descripción                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------ | --------------- | ----------------------------- |
| `createTtsController({ root, toggleButton, settingsStorage, voiceCache, workerClient, player, systemSpeaker, detectSupport, getRenderer, splitText })` | Objeto de opciones | `TtsController` | Crea controlador TTS completo |

**Métodos del controlador:** `open`, `close`, `toggle`, `play`, `pause`, `resume`, `stop`, `speakText`, `setLanguage`, `setVoice`, `setSystemVoice`, `setEngine`, `setSpeed`, `downloadSelectedVoice`, `removeSelectedVoiceFromCache`, `resetDocument`, `refreshSourcePreview`, `syncUi`, `getState`, `destroy`.

### `ttsCatalog.js`

Catálogo de voces Piper.

| Exportación                               | Tipo                | Descripción                |
| ----------------------------------------- | ------------------- | -------------------------- |
| `TTS_CATALOG`                             | `TtsVoice[]`        | Lista de voces disponibles |
| `TTS_LANGUAGES`                           | `{ code, label }[]` | Idiomas disponibles        |
| `TTS_LANGUAGES_ORDER`                     | `string[]`          | Orden de idiomas           |
| `TTS_DEFAULT_VOICE_ID`                    | `string`            | ID de voz predeterminada   |
| `TTS_RUNTIME_VERSION`                     | `string`            | Versión del runtime TTS    |
| `getTtsVoice(voiceId)`                    | `voiceId: string`   | `TtsVoice \| null`         | Obtiene una voz por ID          |
| `getTtsVoicesForLanguage(language)`       | `language: string`  | `TtsVoice[]`               | Voces de un idioma              |
| `getDefaultTtsVoiceForLanguage(language)` | `language: string`  | `TtsVoice \| null`         | Voz predeterminada de un idioma |
| `formatVoiceSize(voice)`                  | `voice: TtsVoice`   | `string`                   | Formato legible del tamaño      |
| `describeVoiceLicense(voice)`             | `voice: TtsVoice`   | `string`                   | Licencia y tamaño de la voz     |

**TtsVoice:**

```ts
{
  id: string;
  name: string;
  language: string;
  languageLabel: string;
  quality: string;
  qualityLevel: string;
  sampleRate: number;
  speakers: number;
  defaultSpeaker?: number;
  sizeMB: number;
  phonemeVoice: string;
  inference: { noiseScale: number; noiseScaleW: number; lengthScale: number };
  license: { name: string; url: string };
  dataset: { name: string; url: string };
  releaseAsset: string;
  modelPath: string;
  tokensPath: string;
}
```

### `ttsModel.js`

Modelo de datos TTS.

| Función                                                             | Parámetros                | Retorno                       | Descripción                        |
| ------------------------------------------------------------------- | ------------------------- | ----------------------------- | ---------------------------------- |
| `loadTtsSettings(storage)`                                          | `storage: StorageLike`    | `TtsSettings`                 | Carga ajustes TTS                  |
| `saveTtsSettings(settings, storage)`                                | `settings, storage`       | `void`                        | Guarda ajustes TTS                 |
| `normalizeTtsSettings(settings)`                                    | `settings: object`        | `TtsSettings`                 | Normaliza y valida ajustes         |
| `clampTtsSpeed(value)`                                              | `value: number \| string` | `number`                      | Limita velocidad a 0.5–2.0         |
| `formatSpeedLabel(speed)`                                           | `speed: number`           | `string`                      | Etiqueta de velocidad (ej. "1.0×") |
| `formatBytes(bytes)`                                                | `bytes: number`           | `string`                      | Formato legible de bytes           |
| `formatLanguageLabel(code)`                                         | `code: string`            | `string`                      | Etiqueta de idioma                 |
| `detectLocalTtsSupport(globalThis)`                                 | `globalThis: object`      | `boolean`                     | Detecta soporte local TTS          |
| `resolveTtsEngineMode(engine, { localSupported, systemSupported })` | Objeto                    | `"piper" \| "system" \| null` | Resuelve motor efectivo            |
| `pickSystemVoice(pool, { voiceURI, language })`                     | Objeto                    | `object \| null`              | Selecciona voz del sistema         |
| `selectPiperVoice(voiceId)`                                         | `voiceId: string`         | `TtsVoice`                    | Selecciona voz Piper               |

### `ttsVoiceCache.js`

Caché de voces descargadas en Cache Storage.

| Función                 | Parámetros | Retorno         | Descripción                      |
| ----------------------- | ---------- | --------------- | -------------------------------- |
| `createTtsVoiceCache()` | —          | `TtsVoiceCache` | Crea instancia de caché de voces |

**Métodos:** `load(voice, { signal, onProgress })`, `has(voice)`, `delete(voice)`.

### `ttsWorkerClient.js`

Cliente para comunicación con el Web Worker TTS.

| Función                   | Parámetros | Retorno           | Descripción                |
| ------------------------- | ---------- | ----------------- | -------------------------- |
| `createTtsWorkerClient()` | —          | `TtsWorkerClient` | Crea cliente de worker TTS |

**Métodos:** `initializeVoice(voice, assets, { signal, onProgress })`, `synthesize({ text, speed, speakerId })`, `getLoadedVoiceId()`, `terminate()`.

### `tts.worker.js`

Web Worker con inferencia sherpa-onnx WASM. Ejecuta síntesis de voz fuera del hilo principal.

### `ttsPlayer.js`

Reproducción de audio con Web Audio API.

| Función             | Parámetros | Retorno     | Descripción               |
| ------------------- | ---------- | ----------- | ------------------------- |
| `createTtsPlayer()` | —          | `TtsPlayer` | Crea reproductor de audio |

**Métodos:** `play(samples, sampleRate)`, `pause()`, `resume()`, `stop()`, `unlock()`, `destroy()`.

### `ttsSystemSpeaker.js`

Respaldo SpeechSynthesis del navegador.

| Función                 | Parámetros | Retorno         | Descripción              |
| ----------------------- | ---------- | --------------- | ------------------------ |
| `createSystemSpeaker()` | —          | `SystemSpeaker` | Crea altavoz del sistema |

**Métodos:** `speak(text, { voice, language, speed })`, `pause()`, `resume()`, `stop()`, `getVoices()`, `addVoicesChangedListener(fn)`, `supported`.

### `ttsLanguage.js`

Detección automática del idioma del texto y normalización de etiquetas. No importa diccionarios pesados ni depende de librerías externas.

| Exportación                                                         | Parámetros                                                                       | Retorno   | Descripción                                                                                                                                                                                                                          |
| ------------------------------------------------------------------- | -------------------------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `normalizeTtsLanguage(value, fallback = "es-ES", supported = null)` | `value: string`, `fallback?: string`, `supported?: {code}[] \| string[] \| null` | `string`  | Normaliza BCP-47/ISO-639 (`es_MX`, `spa`, `eng`…) a un código del catálogo TTS; si no reconoce el idioma devuelve el respaldo normalizado.                                                                                           |
| `detectTtsLanguage(text, { fallback = "es-ES", supported = null })` | `text: string`, opciones                                                         | `string`  | Detecta el idioma por sistema de escritura (kana, hangul, han, cirílico, árabe, devanagari, griego, georgiano) y, en alfabetos latinos, por palabras frecuentes y diacríticos; prefiere la variante regional del respaldo si empató. |
| `getLanguageBase(value)`                                            | `value: string`                                                                  | `string`  | Devuelve la familia de idioma (`es`, `en`, `pt`…).                                                                                                                                                                                   |
| `hasSupportedLanguage(value, supported = null)`                     | `value: string`, `supported?`                                                    | `boolean` | Indica si la etiqueta resuelve a un idioma disponible.                                                                                                                                                                               |

Perfiles latinos incluidos: español, inglés, francés, alemán, portugués, italiano, catalán, neerlandés, danés, noruego, sueco, finés, polaco, checo, eslovaco, esloveno, croata, serbio, húngaro, rumano, islandés, turco, vietnamita, indonesio y suajili. Para han distingue chino/japonés por caracteres y palabras frecuentes; para cirílico distingue kazajo/serbio/ucraniano/ruso; para árabe distingue persa/árabe; para devanagari distingue nepalí/hindi. Si la señal apunta a un idioma sin voz TTS disponible (p. ej. hebreo), conserva el respaldo.

### `ttsVoiceContext.js`

Contexto de voz activa de la sesión TTS. Se crea con `createTtsVoiceContext({ state, systemSpeaker, detectSupport })`.

| Método                              | Retorno                        | Descripción                                                                                                                                                                                                |
| ----------------------------------- | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `currentVoice()`                    | `TtsVoice`                     | Voz Piper seleccionada en ajustes.                                                                                                                                                                         |
| `currentLanguage()`                 | `string`                       | Idioma de la voz seleccionada (o primer idioma del catálogo).                                                                                                                                              |
| `voiceForLanguage(language)`        | `TtsVoice`                     | Voz Piper adecuada al idioma detectado; si el usuario ya eligió una voz de la misma familia la respeta, si no busca por código exacto/familia en el catálogo.                                              |
| `effectiveVoice()`                  | `TtsVoice`                     | Voz Piper efectiva: usa el idioma detectado solo durante una sesión activa (`state.phase !== "idle"`).                                                                                                     |
| `effectiveLanguage()`               | `string`                       | Idioma efectivo normalizado de la sesión.                                                                                                                                                                  |
| `getSystemVoices()`                 | `SpeechSynthesisVoice[]`       | Voces del sistema disponibles.                                                                                                                                                                             |
| `systemVoicesForLanguage(language)` | `SpeechSynthesisVoice[]`       | Voces del sistema del idioma (o todas si no hay coincidencias).                                                                                                                                            |
| `resolveSystemSpeech(language?)`    | `{ voice, language }`          | Elige voz/idioma para SpeechSynthesis: prioriza voz del idioma detectado, conserva la voz manual si coincide, cae a la voz manual o a la primera disponible y evita enviar un idioma sin voces instaladas. |
| `resolveSystemVoice(language?)`     | `SpeechSynthesisVoice \| null` | Atajo de `resolveSystemSpeech().voice`.                                                                                                                                                                    |
| `localSupported()`                  | `boolean`                      | Soporte Piper/sherpa-onnx con respeto a `state.localFailure`.                                                                                                                                              |
| `currentMode()`                     | `"piper" \| "system" \| null`  | Motor efectivo según `state.settings.engine` y soporte detectado.                                                                                                                                          |

Ningún método de este contexto modifica `loadAppSettings()`/`state.settings`: la voz y el idioma detectados solo viven en el estado de la sesión.

### Otros módulos TTS

| Módulo                  | Responsabilidad                                             |
| ----------------------- | ----------------------------------------------------------- |
| `ttsExtractor.js`       | Extrae texto del renderer activo para TTS                   |
| `ttsText.js`            | Divide texto en fragmentos para sintetizar                  |
| `ttsTextMap.js`         | Mapea fragmentos a posiciones del documento                 |
| `ttsHighlighter.js`     | Resalta visualmente el texto mientras se lee                |
| `ttsNarration.js`       | Gestiona sesión de narración (fragmentos, índice, pausa)    |
| `ttsPlaybackCore.js`    | Núcleo de reproducción (play/pause/stop)                    |
| `ttsPlaybackSession.js` | Gestión de sesión (token, abort)                            |
| `ttsSettingsActions.js` | Acciones de configuración TTS                               |
| `ttsSourcePreview.js`   | Vista previa del texto a leer                               |
| `ttsViewController.js`  | Controlador de vistas del panel TTS                         |
| `ttsVisibility.js`      | Control de visibilidad del panel TTS                        |
| `ttsVoiceActions.js`    | Acciones de voz (descargar, eliminar, seleccionar)          |
| `ttsVoiceContext.js`    | Resolución de voz/idioma efectivos sin sobrescribir ajustes |
| `ttsChunkContext.js`    | Contexto de fragmentos de texto                             |
| `ttsFormatters.js`      | Formateo de etiquetas y mensajes TTS                        |
| `japanesePhonemizer.js` | Fonemizador japonés (OpenJTalk WASM)                        |

---

## Diccionarios (`features/dictionary/`)

### `index.js`

Punto de entrada del dominio.

| Exportación                                                              | Parámetros                      | Retorno                          | Descripción                                                                                                                                                                                                           |
| ------------------------------------------------------------------------ | ------------------------------- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `initDictionary({ store?, service?, root?, toggleButton?, ...options })` | Opciones con inyección opcional | `{ store, service, controller }` | Crea el store, servicio y controlador y los conecta a la UI.                                                                                                                                                          |
| `scheduleDictionaryPrewarm(service, { delay = 900 })`                    | Servicio y retraso              | `void`                           | Tras el primer `requestAnimationFrame` y un retraso, usa `requestIdleCallback` (o `setTimeout`) para llamar a `service.prewarm()` una sola vez, fuera del arranque inicial.                                           |
| Reexportaciones                                                          | —                               | —                                | `createDictionaryStore`, `createDictionaryService`, `createDictionaryController`, `DictionaryError`, constantes de formato (`DICTIONARY_FORMATS`, `DICTIONARY_FILE_ACCEPT`…), utilidades de clave/consulta y parsers. |

### `dictionaryController.js`

Controlador de la UI de diccionario y del popup de selección/flotante.

| Función / método                                                                                                        | Descripción                                                                                                                                                                               |
| ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createDictionaryController({ service, root, toggleButton, onSpeak, ... })`                                             | Construye el controlador y enlaza panel, botón y búsqueda.                                                                                                                                |
| `open({ query?, focus? })`, `close()`, `toggle()`                                                                       | Abren/cierran el panel; `open` puede consultar un término inicial.                                                                                                                        |
| `lookup(text, { open?, focus? })`                                                                                       | Consulta el servicio con control de secuencia (`lookupSeq`) para descartar resultados obsoletos; devuelve el resultado con `query`, `matchedQuery`, `matchedLength`, `results` y `kanji`. |
| `resolveLookup(text)`                                                                                                   | Variante usada por el atajo de puntero que devuelve el resultado de `service.lookup` para obtener `matchedLength` sin abrir UI intermedia.                                                |
| `lookupPopup(text, options?)`                                                                                           | Delega en `dictionaryFloatingPopup` para mostrar definiciones ancladas a una selección o rectángulo; devuelve el resultado de la consulta.                                                |
| `importFiles(files, { onProgress? })`, `refreshDictionaries()`, `toggleDictionary(id, enabled)`, `removeDictionary(id)` | Gestión de diccionarios.                                                                                                                                                                  |
| `refreshIcons()`, `getState()`                                                                                          | Refresco de iconos y estado observable (`open`, `dictionaries`, `query`, `result`, `notice`, `importing`, `searching`).                                                                   |

### `dictionaryService.js`

Servicio de búsqueda y consulta con índice compacto, índice legado y deinflexión Yomitan.

| Exportación / método                                                                                | Parámetros               | Retorno                     | Descripción                                                                                                                                                                                                                                                                             |
| --------------------------------------------------------------------------------------------------- | ------------------------ | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createDictionaryService({ store?, now?, createId? })`                                              | Dependencias inyectables | `DictionaryService`         | Crea el servicio con cachés de datos/índices/resultados.                                                                                                                                                                                                                                |
| `service.lookup(text, { limit = 40, includeDisabled = false, language = "" })`                      | Texto y opciones         | `Promise<LookupResult>`     | Busca en todos los diccionarios activos, respeta `language`/detección CJK y devuelve `{ query, matchedQuery, matchedLength, results, kanji, ... }`. Usa índice compacto cuando existe, índice legado/escaneo en segundo plano si no, y deinflexión de Yomitan para textos sin espacios. |
| `service.prewarm()`                                                                                 | —                        | `Promise<void>`             | Carga índices compactos y migra diccionarios antiguos en segundo plano.                                                                                                                                                                                                                 |
| `service.listDictionaries()`                                                                        | —                        | `Promise<DictionaryMeta[]>` | Lista metadatos ordenados.                                                                                                                                                                                                                                                              |
| `service.importFiles(files, { onProgress? })`                                                       | Archivos                 | `Promise<...>`              | Parsea e importa diccionarios con títulos únicos.                                                                                                                                                                                                                                       |
| `service.removeDictionary(id)`, `service.setDictionaryEnabled(id, enabled)`, `service.clearCache()` | —                        | —                           | Gestión y limpieza de cachés de datos, índices y resultados.                                                                                                                                                                                                                            |

**LookupResult:** `matchedQuery` es el prefijo realmente reconocido por Yomitan; `matchedLength` es su longitud en puntos de código (0 si no hay recorte). El controlador y `wordAtPoint.js` usan ambos para recortar el texto consultado y el resaltado. El servicio cachea hasta 32 resultados y tolera errores de IndexedDB degradando a memoria.

### `dictionaryStore.js`

Almacenamiento en IndexedDB `kreader-dictionaries` (v3) con almacenes `dictionaries`, `entries`, `kanji` y `searchIndex`, y respaldo en memoria si IndexedDB no está disponible.

| Función / método                                                                                                          | Descripción                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `createDictionaryStore({ indexedDB?, databaseName? })`                                                                    | Crea el almacén con degradación a `Map`s en memoria.                                                           |
| `listDictionaries()`, `getDictionary(id)`, `putDictionaryData(meta, entries, kanji, searchIndex)`, `deleteDictionary(id)` | CRUD de metadatos y datos.                                                                                     |
| `getEntries(dictionaryId)`, `getKanji(dictionaryId)`, `getEntriesByIds(ids)`, `getKanjiByCharacters(id, chars)`           | Lecturas de entradas/kanji.                                                                                    |
| `getEntriesByExactTerms(id, terms)`, `getEntriesByFoldedPrefix(id, prefix)`, `getEntriesByFoldedContains(id, substring)`  | Consultas usando índices `dictionaryTerm`, `dictionaryReading` y plegados; usadas por el índice legado rápido. |
| `getSearchIndex(dictionaryId)`, `putSearchIndex(dictionaryId, index)`                                                     | Persistencia del índice compacto por diccionario.                                                              |

### `dictionarySearchIndex.js`

Índice compacto de claves plegadas para resolver coincidencias exactas, por prefijo y por subcadena sin cargar definiciones completas.

| Exportación                                             | Parámetros                           | Retorno                      | Descripción                                                                                                                                                                                  |
| ------------------------------------------------------- | ------------------------------------ | ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `COMPACT_SEARCH_INDEX_VERSION` / `SEARCH_INDEX_VERSION` | —                                    | `2` / `3`                    | Versiones de formato; si no coinciden, el servicio reconstruye.                                                                                                                              |
| `createCompactSearchIndex(entries)`                     | Entradas del diccionario             | Registro compacto            | Ordena claves una vez, concatena `joinedKeys` y guarda offsets, postings y arrays de ranking (`scores`, `sequences`, `sourceIndexes`, `termLengths`, `termKeyIndexes`, `readingKeyIndexes`). |
| `prepareCompactSearchIndex(raw)`                        | Registro de IndexedDB                | `CompactSearchIndex \| null` | Valida versión/longitudes y reconstruye el índice en memoria con `Map` de claves; devuelve `null` si debe migrarse.                                                                          |
| `collectCompactIndexEntryIndexes(index, queryObj)`      | Índice y consulta                    | `number[]`                   | Devuelve índices de entradas candidatas exactas/prefijo/subcadena.                                                                                                                           |
| `rankCompactEntry(index, entryIndex, queryObj)`         | Índice, índice de entrada y consulta | `number`                     | Puntuación de relevancia usada para ordenar candidatos.                                                                                                                                      |

### `dictionaryLanguage.js`

Utilidades ligeras de idioma sin cargar transformadores Yomitan.

| Exportación                                                | Descripción                                                        |
| ---------------------------------------------------------- | ------------------------------------------------------------------ |
| `isCodePointKana`, `isCodePointKanji`, `isCodePointKorean` | Clasificación de puntos de código.                                 |
| `normalizeLanguageCode(value)`                             | Normaliza códigos ISO-639/BCP-47 a la forma usada por el servicio. |
| `inferLanguageFromText(text, hint?)`                       | Infiere idioma/escritura desde el texto y una pista opcional.      |
| `getSearchResolution(language)`                            | Indica estrategia de resolución de búsqueda para el idioma.        |
| `isCjkLanguage(language)`, `containsCjkCharacters(text)`   | Utilidades para idiomas sin espacios y detección de CJK.           |

### `dictionaryShortcut.js`

Atajo configurable de consulta (por defecto `Shift`). Gestiona la selección actual, el **Definir** del popup visible o la palabra bajo el último puntero, incluso en iframes EPUB.

| Exportación                                | Parámetros                 | Retorno                           | Descripción                                                                                                                                                                                                               |
| ------------------------------------------ | -------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `eventToShortcut(event)`                   | Evento de teclado          | `{ combo, modifierOnly }`         | Convierte la pulsación en combinación normalizada.                                                                                                                                                                        |
| `formatShortcut(combo)`                    | `string`                   | `string`                          | Formatea la combinación para la UI.                                                                                                                                                                                       |
| `createShortcutHandlers(getCombo, action)` | Callbacks                  | `{ keydown, keyup, pointerdown }` | Implementa la máquina de estados del modificador solo (pulsar y soltar sin otra tecla) y de combinaciones.                                                                                                                |
| `attachShortcutDocument(doc)`              | Documento o iframe         | `void`                            | Registra listeners de puntero/teclado y limpia iframes desconectados.                                                                                                                                                     |
| `getSelectionSentence(word)`               | Palabra resuelta           | `string`                          | Extrae hasta 300 caracteres de la frase que contiene la palabra para usarla como `usage`.                                                                                                                                 |
| `initDictionaryShortcut(controller)`       | Controlador de diccionario | `void`                            | Registra el atajo global. Tras obtener el resultado de una consulta llama a `recordLookupWord(result, { fallbackText, usage, book })`, guardando el término resuelto y su primera definición en vocabulario y flashcards. |

### `wordAtPoint.js` y `dictionaryHighlighter.js`

| Exportación                                                          | Parámetros                                    | Retorno                           | Descripción                                                                                                                                                                                                                                                                                                                                    |
| -------------------------------------------------------------------- | --------------------------------------------- | --------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `getWordAtPoint(doc, x, y)`                                          | Documento y coordenadas                       | `{ text, rect } \| null`          | Resolución síncrona simple; resalta de inmediato el rango encontrado (se usa cuando no hay `resolveLookup`).                                                                                                                                                                                                                                   |
| `resolveWordAtPoint(doc, x, y, resolve)`                             | Documento, coordenadas y callback de consulta | `Promise<{ text, rect } \| null>` | Escanea la palabra/prefijo sin resaltar, espera el resultado de `resolve()` y recorta el rango a `matchedLength` antes de llamar a `showDictionaryHighlight()`. Si no hay coincidencia en un idioma sin espacios deja solo 1 carácter; en idiomas con espacios conserva la palabra. Nunca pinta la frase completa escaneada antes de resolver. |
| `DICTIONARY_HIGHLIGHT_NAME`                                          | —                                             | `"kreader-dictionary-word"`       | Nombre del `Highlight` CSS.                                                                                                                                                                                                                                                                                                                    |
| `createDictionaryHighlighter({ document? })`                         | Documento                                     | Highlighter                       | Gestiona registros por documento/iframe y overlay de respaldo.                                                                                                                                                                                                                                                                                 |
| `showDictionaryHighlight(range, doc?)`, `clearDictionaryHighlight()` | Rango/documento                               | `void`                            | Pinta o limpia el resaltado temporal sin modificar el DOM ni crear selecciones nativas.                                                                                                                                                                                                                                                        |

### `vocabulary.js`

Vocabulario personal y registro de consultas revisadas.

| Exportación                                                            | Parámetros                       | Retorno                   | Descripción                                                                                                                                                                                                                                                        |
| ---------------------------------------------------------------------- | -------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `VOCABULARY_KEY`                                                       | —                                | `"kreader:vocabulary-v1"` | Clave de `localStorage`.                                                                                                                                                                                                                                           |
| `loadWords(storage?)`                                                  | Almacenamiento                   | `VocabWord[]`             | Carga tolerante a JSON inválido o almacenamiento bloqueado.                                                                                                                                                                                                        |
| `recordLookupWord(result, { fallbackText?, usage?, book? }, storage?)` | Resultado de consulta y contexto | `boolean`                 | Si hay resultados/kanji y `settings.vocabularyEnabled` está activo, toma `matchedQuery \|\| query \|\| fallbackText`, extrae la primera definición no vacía y llama a `addWord`. Devuelve si se guardó.                                                            |
| `addWord({ word, usage?, book?, definition? }, storage?)`              | Datos de palabra                 | `void`                    | Deduplica por palabra sin distinguir mayúsculas, conserva `usage`/`book` previos si faltan, limita a 2000 entradas y actualiza en paralelo la flashcard con `upsertFlashcard`. El registro del vocabulario mantiene exactamente `{ word, usage, book, mastered }`. |
| `initVocabulary({ toggleButton?, onDefine? })`                         | Botón y callback de definición   | `{ open, close, toggle }` | Panel `#vocabulary-panel`: pestañas Aprendiendo/Dominadas con contadores, filtro por libro, acciones Definir, Dominar/Reaprender y Quitar. No incluye flashcards. Al cambiar `mastered` sincroniza la tarjeta; al quitar elimina vocabulario y flashcard.          |

### `flashcardStore.js`

Persistencia del mazo de estudio en `kreader:flashcards-v1`.

| Exportación                                                       | Parámetros             | Retorno                   | Descripción                                                                                                                                                                                    |
| ----------------------------------------------------------------- | ---------------------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `FLASHCARDS_KEY`                                                  | —                      | `"kreader:flashcards-v1"` | Clave de `localStorage`.                                                                                                                                                                       |
| `loadFlashcards(storage?)`                                        | Almacenamiento         | `Flashcard[]`             | Filtra elementos sin `word` y tolera JSON inválido.                                                                                                                                            |
| `saveFlashcards(list, storage?)`                                  | Lista y almacenamiento | `void`                    | Persiste ignorando errores de cuota/bloqueo.                                                                                                                                                   |
| `upsertFlashcard({ word, usage?, book?, definition? }, storage?)` | Datos                  | `Flashcard \| null`       | Valida palabra no vacía de hasta 60 caracteres, deduplica por mayúsculas/minúsculas, conserva campos previos no enviados, actualiza en su posición o antepone tarjetas nuevas y limita a 2000. |
| `removeFlashcard(word, storage?)`                                 | Palabra                | `boolean`                 | Elimina la tarjeta correspondiente (comparación sin mayúsculas) e indica si existía.                                                                                                           |
| `syncFlashcardsFromWords(words?, storage?)`                       | Lista de vocabulario   | `Flashcard[]`             | Crea tarjetas faltantes para palabras existentes sin duplicar las que ya tienen datos. Procesa en lote con una sola lectura/escritura y omite guardar si el mazo no cambió.                    |

### `ankiExport.js`

Exportación de flashcards como paquete de mazo `.apkg` para Anki.

| Exportación                                                | Parámetros                                                  | Retorno                       | Descripción                                                                                                                                                                                                     |
| ---------------------------------------------------------- | ----------------------------------------------------------- | ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `buildAnkiApkg(cards, options?)`                           | `Flashcard[]`; opciones internas opcionales de SQLite/reloj | `Promise<Uint8Array \| null>` | Crea un ZIP legacy de Anki con `collection.anki2` SQLite schema 11, notas Front/Back, tipo Básica, mazo `Kreader::Vocabulary` y mapa `media` vacío. Omite palabras vacías y devuelve `null` si no hay tarjetas. |
| `downloadAnkiApkg(cards, documentRef?, urlApi?, options?)` | Tarjetas y APIs de navegador opcionales                     | `Promise<boolean>`            | Descarga `Kreader-flashcards.apkg`; devuelve `false` si el mazo está vacío. Este flujo exporta para Anki; Kreader no importa `.apkg`.                                                                           |

### `flashcards.js`

Panel independiente de tarjetas de estudio.

| Exportación                                    | Parámetros                              | Retorno                            | Descripción                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------------------------- | --------------------------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reexportaciones                                | —                                       | —                                  | `FLASHCARDS_KEY`, `loadFlashcards`, `removeFlashcard`, `saveFlashcards`, `syncFlashcardsFromWords`, `upsertFlashcard`.                                                                                                                                                                                                                                                                                                                                                                 |
| `syncFlashcardsFromVocabulary(storage?)`       | Almacenamiento                          | `Flashcard[]`                      | Carga `kreader:vocabulary-v1` y sincroniza el mazo con `syncFlashcardsFromWords`.                                                                                                                                                                                                                                                                                                                                                                                                      |
| `initFlashcards({ toggleButton?, onDefine? })` | Botón de barra y callback de definición | `{ open, close, toggle, destroy }` | Crea `#flashcards-panel` (`role="dialog"`, `aria-hidden` mediante `hidden`), difiere la sincronización inicial al tiempo libre y sincroniza de inmediato al abrir, muestra una tarjeta con contador `actual / total`, revela/oculta uso, definición y libro al pulsar tarjeta o botón, navega anterior/siguiente, muestra estado vacío, conecta **Ver definición**, refresca textos al cambiar el idioma, cierra con botón/clic fuera/`Escape` y `destroy()` limpia listeners y panel. |

### Parsers y otros módulos

| Parser / módulo                | Responsabilidad / formatos                                                                   |
| ------------------------------ | -------------------------------------------------------------------------------------------- |
| `yomitanParser.js`             | Yomitan ZIP (`index.json`, `term_bank`, `kanji_bank`, formatos 1/2/3)                        |
| `yomitan/`                     | Motor de deinflexión/escaneo Yomitan (`lookup.js`, reglas `language/ja`, `language/ko`, DOM) |
| `stardictParser.js`            | StarDict (`.ifo` + `.idx` + `.dict`/`.dict.dz`)                                              |
| `jsonDictionaryParser.js`      | JSON (listas, mapas, bancos Yomitan)                                                         |
| `delimitedDictionaryParser.js` | CSV/TSV/texto plano                                                                          |
| `commonParser.js`              | Utilidades comunes de parsing                                                                |
| `definitionNormalizer.js`      | Normaliza definiciones (texto seguro, sin HTML)                                              |
| `dictionaryEntryFactory.js`    | Crea entradas de diccionario                                                                 |
| `dictionaryResultRenderer.js`  | Renderiza resultados de búsqueda                                                             |
| `dictionaryDom.js`             | Manipulación DOM de los paneles (creación `el`, iconos)                                      |
| `dictionaryManagement.js`      | Gestiona diccionarios (activar/desactivar/eliminar)                                          |
| `dictionaryFloatingPopup.js`   | Popup flotante al seleccionar texto o al pedir definición                                    |
| `dictionaryError.js`           | Manejo de errores de diccionario                                                             |

---

## Anotaciones (`features/annotations/`)

### `renderer.js`

Renderizado de anotaciones sobre el documento.

### `overlays.js`

Capas de superposición para anotaciones.

### `annotationPanel.js` / `annotationPanelModel.js`

Panel de anotaciones (lista por página/capítulo) y su modelo de datos.

### `selectionController.js`

Control de selección de texto y acciones asociadas.

### `selectionPopup.js` / `selectionPopupUtils.js`

Popup flotante con acciones (definir, compartir, etc.) y utilidades.

### `pdfAnnotationActions.js`

Acciones específicas de anotaciones PDF.

### `searchAnnotations.js`

Búsqueda dentro de anotaciones.

### `thicknessController.js`

Control de grosor de resaltado/subrayado.

---

## Búsqueda (`features/search/`)

### `engine.js`

Motor de búsqueda de texto completo.

| Función                    | Parámetros         | Retorno | Descripción                       |
| -------------------------- | ------------------ | ------- | --------------------------------- |
| `setOverlayContainer(el)`  | `el: HTMLElement`  | `void`  | Establece contenedor de overlays  |
| `setCurrentPageGetter(fn)` | `fn: () => number` | `void`  | Registra función de página actual |

### `matcher.js`

Lógica de coincidencia de texto.

### `searchController.js`

Controlador de búsqueda.

### `searchRenderer.js`

Renderizado de resultados y resaltados.

### `state.js`

Estado de búsqueda (coincidencias, índice actual, overlays).

### `domHelpers.js`

Utilidades DOM para búsqueda.

---

## Biblioteca (`features/library/`)

### `libraryController.js`

Controlador de la biblioteca.

| Función                                                           | Parámetros         | Retorno             | Descripción                    |
| ----------------------------------------------------------------- | ------------------ | ------------------- | ------------------------------ |
| `initLibrary({ getInspectOptions, onOpenBook, onOpen, onClose })` | Objeto de opciones | `LibraryController` | Crea controlador de biblioteca |

**Métodos:** `open()`, `reloadState()`, `notifyDocumentOpened(file)`, `syncDocumentTotalPages(file, total)`.

### Otros módulos de biblioteca

| Módulo                                              | Responsabilidad                       |
| --------------------------------------------------- | ------------------------------------- |
| `libraryModel.js`                                   | Modelo de datos de la biblioteca      |
| `libraryStore.js`                                   | Almacenamiento de la biblioteca       |
| `libraryService.js`                                 | Servicio de importación y operaciones |
| `libraryRenderer.js`                                | Renderizado de la vista de biblioteca |
| `libraryBookActions.js`                             | Acciones sobre libros                 |
| `libraryNavigation.js`                              | Navegación dentro de la biblioteca    |
| `libraryOperations.js`                              | Operaciones de biblioteca             |
| `libraryImportOperations.js`                        | Operaciones de importación            |
| `libraryCoverManager.js`                            | Generación de carátulas               |
| `libraryDragDrop.js`                                | Arrastra y suelta archivos            |
| `libraryEntryUtils.js`                              | Utilidades de entradas                |
| `libraryFeedback.js` / `libraryFeedbackMessages.js` | Retroalimentación de usuario          |
| `librarySourceRenderer.js`                          | Renderizado de fuentes OPDS           |
| `librarySources.js`                                 | Gestión de fuentes                    |
| `libraryUiHelpers.js`                               | Utilidades de UI                      |
| `bookInspector.js`                                  | Inspección de metadatos de libros     |

---

## Viewer (`features/viewer/`)

### `themeController.js`

| Función                       | Parámetros      | Retorno | Descripción                  |
| ----------------------------- | --------------- | ------- | ---------------------------- |
| `initTheme()`                 | —               | `void`  | Inicializa tema claro/oscuro |
| `applyThemePreference(theme)` | `theme: string` | `void`  | Aplica tema al documento     |
| `applyAccentColor(color)`     | `color: string` | `void`  | Aplica color de acento       |

### `zoomController.js`

| Función             | Parámetros         | Retorno | Descripción                |
| ------------------- | ------------------ | ------- | -------------------------- |
| `initZoom({ pdf })` | Objeto de opciones | `void`  | Inicializa control de zoom |

### `rotationController.js`

| Función                 | Parámetros         | Retorno | Descripción                    |
| ----------------------- | ------------------ | ------- | ------------------------------ |
| `initRotation({ pdf })` | Objeto de opciones | `void`  | Inicializa control de rotación |

### `presentationController.js`

| Función                                  | Parámetros         | Retorno | Descripción                  |
| ---------------------------------------- | ------------------ | ------- | ---------------------------- |
| `initPresentation({ pdf, pdfDoc, url })` | Objeto de opciones | `void`  | Inicializa modo presentación |

### `grabController.js`

| Función             | Parámetros         | Retorno | Descripción                      |
| ------------------- | ------------------ | ------- | -------------------------------- |
| `initGrab({ pdf })` | Objeto de opciones | `void`  | Inicializa modo grab (arrastrar) |

### `rendererProxy.js`

| Función                                                       | Parámetros         | Retorno         | Descripción                   |
| ------------------------------------------------------------- | ------------------ | --------------- | ----------------------------- |
| `createRendererProxy({ persistZoomPreference, getPdfScale })` | Objeto de opciones | `RendererProxy` | Crea proxy unificado PDF/EPUB |

### `documentViewUi.js`

Utilidades de UI del visor (mostrar modo PDF/EPUB, sincronizar página, actualizar contadores).

---

## Toolbar (`features/toolbar/`)

### `toolbarController.js`

Controlador de la barra de herramientas.

### `toolbarState.js`

Estado de la barra (abierto/cerrado, botones activos).

### `toolbarUI.js`

Manipulación DOM de la barra.

### `popupController.js`

Controlador de popups flotantes.

### `color/`

Subsistema de selección de color:

- `colorPickerController.js` — Selector de color
- `colorSelectionController.js` — Control de selección de color
- `createCustomColor.js` — Crear color personalizado
- `customColorManager.js` — Gestionar colores personalizados
- `selectionColorBorder.js` — Borde de color de selección

---

## Navegación (`features/navigation/`)

| Módulo                     | Responsabilidad                                                 |
| -------------------------- | --------------------------------------------------------------- |
| `keyboardNavigation.js`    | Atajos de teclado (flechas, Page Up/Down, Inicio, Fin, Espacio) |
| `navigationModel.js`       | Modelo de estado de navegación                                  |
| `sidebarMenu.js`           | Menú lateral (páginas, capítulos)                               |
| `sidebarPageThumbnails.js` | Miniaturas de páginas                                           |
| `sidebarChapters.js`       | Índice de capítulos                                             |
| `sidebarEpubLocation.js`   | Ubicación actual en EPUB                                        |
| `epubPreview.js`           | Vista previa de EPUB                                            |

---

## Configuración (`features/settings/`)

### `settingsController.js`

Controlador del panel de ajustes.

### `settingsBackup.js`

Backup y restauración de configuración.

---

## Otras utilidades

| Módulo                                    | Responsabilidad                 |
| ----------------------------------------- | ------------------------------- |
| `features/media/addImageController.js`    | Añadir imágenes al documento    |
| `features/opds/opdsController.js`         | Controlador de catálogo OPDS    |
| `features/opds/opdsModel.js`              | Modelo de OPDS                  |
| `features/opds/opdsService.js`            | Servicio de OPDS                |
| `features/opds/opdsStore.js`              | Almacenamiento de OPDS          |
| `shared/annotations/geometry.js`          | Geometría de anotaciones        |
| `shared/annotations/selectionGeometry.js` | Geometría de selección de texto |
| `shared/startup/initialViewController.js` | Resolución de vista inicial     |

---

## Tipos de datos principales

### `Annotation`

```ts
{
  id: string;
  type: "highlight" | "underline";
  page: number;
  cfi?: string;           // Para EPUB
  color: string;
  thickness: number;
  text?: string;          // Texto seleccionado
  bounds: { x, y, width, height };
  polygon: number[][];    // Polígono de la anotación
  createdAt: number;
  source: "user" | "search";
}
```

### `OCRResult`

```ts
{
  repaired: boolean;
  cancelled?: boolean;
  skipped?: boolean;
  wordCount: number;
  lineCount: number;
  error?: string;
  metrics?: any;
}
```

### `TextQuality`

```ts
{
  score: number; // 0-1
  isCorrupt: boolean;
  ocrRepaired: boolean;
  wordCount: number;
}
```

### `TtsSettings`

```ts
{
  engine: "auto" | "piper" | "system";
  speed: number; // 0.5–2.0
  voiceId: string;
  systemVoiceURI: string;
}
```

### `SearchState`

```ts
{
  matches: { page: number; text: string; rect: DOMRect }[];
  currentIndex: number;
  overlays: HTMLElement[];
  container: HTMLElement;
  getCurrentPageFn: () => number;
}
```

### `VocabWord`

```ts
{
  word: string; // término resuelto, p. ej. «仕事»
  usage: string; // frase de contexto en el libro (máx. 300 chars)
  book: string; // nombre del libro
  mastered: boolean; // true si está en la pestaña Dominadas
}
```

Se guarda en `kreader:vocabulary-v1` (máximo 2000, deduplicado sin distinguir mayúsculas). No contiene campos de flashcards.

### `Flashcard`

```ts
{
  word: string;
  usage: string;
  book: string;
  definition: string; // primera definición no vacía de la consulta
}
```

Se guarda en `kreader:flashcards-v1` (máximo 2000, deduplicado sin distinguir mayúsculas). Se crea/actualiza desde `addWord` y se sincroniza desde vocabulario.

### `LookupResult` (resumen)

```ts
{
  query: string;
  matchedQuery: string;  // prefijo/término realmente resuelto
  matchedLength: number; // longitud en code points para recortar rango y resaltado
  results: DictionaryEntryResult[];
  kanji?: KanjiResult[];
}
```

`matchedLength` es 0 cuando no hay recorte; `wordAtPoint.js` lo usa solo si es entero positivo. En idiomas sin espacios sin coincidencia se resalta el carácter señalado (1 code point).
