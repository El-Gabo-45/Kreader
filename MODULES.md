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

### Otros módulos TTS

| Módulo                  | Responsabilidad                                          |
| ----------------------- | -------------------------------------------------------- |
| `ttsExtractor.js`       | Extrae texto del renderer activo para TTS                |
| `ttsText.js`            | Divide texto en fragmentos para sintetizar               |
| `ttsTextMap.js`         | Mapea fragmentos a posiciones del documento              |
| `ttsHighlighter.js`     | Resalta visualmente el texto mientras se lee             |
| `ttsNarration.js`       | Gestiona sesión de narración (fragmentos, índice, pausa) |
| `ttsPlaybackCore.js`    | Núcleo de reproducción (play/pause/stop)                 |
| `ttsPlaybackSession.js` | Gestión de sesión (token, abort)                         |
| `ttsSettingsActions.js` | Acciones de configuración TTS                            |
| `ttsSourcePreview.js`   | Vista previa del texto a leer                            |
| `ttsViewController.js`  | Controlador de vistas del panel TTS                      |
| `ttsVisibility.js`      | Control de visibilidad del panel TTS                     |
| `ttsVoiceActions.js`    | Acciones de voz (descargar, eliminar, seleccionar)       |
| `ttsVoiceContext.js`    | Contexto de voz activa                                   |
| `ttsChunkContext.js`    | Contexto de fragmentos de texto                          |
| `ttsFormatters.js`      | Formateo de etiquetas y mensajes TTS                     |
| `japanesePhonemizer.js` | Fonemizador japonés (OpenJTalk WASM)                     |

---

## Diccionarios (`features/dictionary/`)

### `dictionaryController.js`

Controlador del panel de diccionario.

| Función                       | Parámetros         | Retorno                | Descripción                     |
| ----------------------------- | ------------------ | ---------------------- | ------------------------------- |
| `initDictionary({ onSpeak })` | Objeto de opciones | `DictionaryController` | Crea controlador de diccionario |

### `dictionaryService.js`

Servicio de búsqueda y consulta.

| Función                             | Parámetros                          | Retorno             | Descripción                           |
| ----------------------------------- | ----------------------------------- | ------------------- | ------------------------------------- |
| `lookup(term, options?)`            | `term: string, options?: { open? }` | `Promise<Result[]>` | Busca término en diccionarios activos |
| `lookupPopup(text, { anchorRect })` | `text: string, { anchorRect }`      | `Promise<void>`     | Muestra popup flotante con definición |

### `dictionaryStore.js`

Almacenamiento en IndexedDB (`kreader-dictionaries`).

### Parsers

| Parser                         | Formatos                                                        |
| ------------------------------ | --------------------------------------------------------------- |
| `yomitanParser.js`             | Yomitan ZIP (index.json, term_bank, kanji_bank, formatos 1/2/3) |
| `stardictParser.js`            | StarDict (.ifo + .idx + .dict / .dict.dz)                       |
| `jsonDictionaryParser.js`      | JSON (listas, mapas, bancos Yomitan)                            |
| `delimitedDictionaryParser.js` | CSV/TSV/texto plano                                             |
| `commonParser.js`              | Utilidades comunes de parsing                                   |

### Otros módulos

| Módulo                        | Responsabilidad                                     |
| ----------------------------- | --------------------------------------------------- |
| `definitionNormalizer.js`     | Normaliza definiciones (texto seguro, sin HTML)     |
| `dictionaryEntryFactory.js`   | Crea entradas de diccionario                        |
| `dictionaryResultRenderer.js` | Renderiza resultados de búsqueda                    |
| `dictionaryDom.js`            | Manipulación DOM del panel                          |
| `dictionaryManagement.js`     | Gestiona diccionarios (activar/desactivar/eliminar) |
| `dictionaryFloatingPopup.js`  | Popup flotante al seleccionar texto                 |
| `dictionaryError.js`          | Manejo de errores de diccionario                    |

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
