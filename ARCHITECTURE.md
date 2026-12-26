# Arquitectura de Kreader

Documentación técnica detallada de la infraestructura, diseño de código, módulos, patrones y flujos de datos del proyecto.

## 1. Visión general

Kreader es una aplicación de lectura de documentos (PDF y EPUB) construida con **JavaScript vanilla (módulos ES)** y **Vite** (vía `vite-plus`). No depende de frameworks de UI (React, Vue, Svelte, etc.). Toda la lógica está organizada por dominios funcionales bajo `features/`, con código compartido en `shared/` y estilos en `styles/`.

El estado de la aplicación se centraliza en un **Single Source of Truth** (`shared/state/appState.js`). La carga de documentos usa un coordinador de última solicitud (`shared/async/latestRequest.js`) para cancelar trabajos obsoletos. Los dominios se comunican a través de interfaces estables, eventos personalizados (`CustomEvent`) y inyección de dependencias en los inicializadores.

### Stack tecnológico

| Capa                 | Tecnología               | Versión   | Propósito                              |
| -------------------- | ------------------------ | --------- | -------------------------------------- |
| Runtime              | Node.js / bun            | >=20      | Ejecución y gestión de paquetes        |
| Bundler / Servidor   | Vite (vite-plus)         | 8.4.4001  | Build, dev server, pruebas             |
| Framework de pruebas | Vitest                   | 5.1.2     | Unit + integración                     |
| Entorno de pruebas   | jsdom                    | ^24.0.0   | Simulación de DOM                      |
| Lint / Formato       | ESLint + Prettier        | 9.x / 3.x | Calidad de código                      |
| Motor PDF            | pdfjs-dist               | 6.5.438   | Renderizado y extracción de texto PDF  |
| Motor EPUB           | foliate-js               | GitHub    | Parsing y paginación EPUB/MOBI/FB2/CBZ |
| OCR                  | @paddleocr/paddleocr-js  | 0.4.2     | Reconocimiento de texto local          |
| TTS                  | sherpa-onnx WASM + Piper | —         | Síntesis de voz local                  |
| Compresión           | fflate                   | ^0.8.4    | ZIP/gzip para diccionarios             |
| Iconos               | Coloris                  | CDN/local | Selector de color                      |
| Almacenamiento       | IndexedDB + localStorage | Nativo    | Persistencia local                     |

## 2. Infraestructura de directorios

```
Kreader/
├── index.html                      # Punto de entrada HTML (módulo ES con defer)
├── main.js                         # Bootstrap: carga de documento, inicio de controladores
├── app.js                          # Inicialización por documento (PDF/EPUB)
├── package.json                    # Dependencias y scripts npm/bun
├── vite.config.js                  # Configuración de Vite
├── vitest.config.js                # Configuración de Vitest
├── public/                         # Recursos estáticos (servidos tal cual)
│   ├── pdfjs/                      # PDF.js 6.5.438: worker, cmaps, fonts, wasm
│   ├── ocr-models/                 # Modelos PaddleOCR PP-OCRv5 (detection + recognition .tar)
│   ├── ocr-runtime/                # ONNX Runtime Web WASM
│   ├── ocr-sw.js                   # Service Worker para caché persistente de OCR
│   ├── tts-runtime/                # sherpa-onnx, piper-phonemize, fonemizador japonés
│   ├── tts-models/                 # Voces Piper (descarga bajo demanda)
│   └── vendor/                     # Terceros (Coloris, etc.)
├── features/                       # Dominios de funcionalidad (ver sección 3)
├── shared/                         # Código compartido entre dominios (ver sección 4)
├── styles/                         # CSS (BEM, variables, temas claro/oscuro)
├── scripts/                        # Scripts de preparación de recursos (OCR, TTS)
├── tests/                          # Suite de pruebas (Vitest + jsdom)
├── partials/                       # Fragmentos HTML reutilizables (toolbar, settings, library)
└── README.md                       # Documentación de usuario
```

## 3. Dominios de funcionalidad (`features/`)

Cada dominio es autónomo y expone una API pública mediante funciones exportadas. Los dominios no importan entre sí directamente salvo a través de interfaces inyectadas (p. ej., `rendererProxy`).

### 3.1. PDF (`features/pdf/`)

Motor de renderizado y extracción de texto para documentos PDF.

| Archivo                   | Responsabilidad                                                                                                           |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `document.js`             | Carga de PDF con `pdfjs-dist`, configuración de worker, URLs de recursos (CMaps, fuentes)                                 |
| `pageRenderer.js`         | Renderizado de páginas al canvas, capa de texto (`renderTextLayer`), calidad de texto, OCR bajo demanda (`runOCRForPage`) |
| `pdfRenderer.js`          | Creación y gestión del renderer PDF (canvas, text layer, callbacks de renderizado)                                        |
| `pageController.js`       | Control de página actual, navegación (siguiente/anterior, ir a página)                                                    |
| `scrollModeController.js` | Modo de desplazamiento continuo (scroll) con renderizado diferido de páginas                                              |
| `ocr.js`                  | Motor OCR PaddleOCR PP-OCRv5, detección/reconocimiento, proyección de polígonos a coordenadas PDF                         |
| `ocrController.js`        | Controlador de UI del botón OCR, estado, progreso, mensajes                                                               |
| `textQualityAnalyzer.js`  | Detección de capas de texto corruptas (caracteres de control, glifos rotos)                                               |
| `debug.js`                | Herramientas de debug expuestas en `window.__KreaderDebug`                                                                |

### 3.2. EPUB (`features/epub/`)

Motor de renderizado y paginación para libros digitales (EPUB, MOBI/AZW3, FB2, CBZ).

| Archivo                     | Responsabilidad                                    |
| --------------------------- | -------------------------------------------------- |
| `epubRenderer.js`           | Renderizador EPUB, paginación, fuentes, navegación |
| `epubPagination.js`         | Cálculo de páginas y posiciones (CFI)              |
| `epubLayoutManager.js`      | Gestión de geometría y layout del contenido EPUB   |
| `epubPageMeasurer.js`       | Medición de páginas para paginación                |
| `epubDirection.js`          | Dirección de lectura (LTR/RTL)                     |
| `epubAnnotations.js`        | Anotaciones en EPUB (resaltado, subrayado)         |
| `epubAnnotationModel.js`    | Modelo de datos de anotaciones EPUB                |
| `epubAnnotationPainting.js` | Pintado de anotaciones sobre el contenido EPUB     |
| `epubSearch.js`             | Búsqueda de texto en EPUB                          |
| `epubSearchController.js`   | Controlador de búsqueda EPUB                       |
| `epubDirection.js`          | Dirección de lectura del documento                 |

### 3.3. TTS (`features/tts/`)

Lectura en voz alta con múltiples motores y voces bajo demanda.

| Archivo                    | Responsabilidad                                                        |
| -------------------------- | ---------------------------------------------------------------------- |
| `ttsController.js`         | Controlador principal: panel, estado, sesión de reproducción, fallback |
| `ttsCatalog.js`            | Catálogo de voces Piper (idioma, calidad, licencia, asset, rutas)      |
| `ttsCatalogData.js`        | Datos del catálogo (voces por idioma)                                  |
| `ttsCatalogVoices1/2/3.js` | Definiciones de voces por bloques                                      |
| `ttsModel.js`              | Modelo de datos: configuración, motor, velocidad, voces del sistema    |
| `ttsVoiceCache.js`         | Caché de voces descargadas (Cache Storage)                             |
| `ttsWorkerClient.js`       | Cliente para comunicación con el Web Worker TTS                        |
| `tts.worker.js`            | Web Worker: inferencia sherpa-onnx WASM fuera del hilo principal       |
| `ttsPlayer.js`             | Reproducción de audio (Web Audio API)                                  |
| `ttsSystemSpeaker.js`      | Respaldo SpeechSynthesis del navegador                                 |
| `ttsExtractor.js`          | Extracción de texto desde el renderer activo para TTS                  |
| `ttsText.js`               | División de texto en fragmentos para sintetizar                        |
| `ttsTextMap.js`            | Mapeo de fragmentos de texto a posiciones del documento                |
| `ttsHighlighter.js`        | Resaltado visual del texto mientras se lee                             |
| `ttsNarration.js`          | Gestión de la sesión de narración (fragmentos, índice, pausa)          |
| `ttsPlaybackCore.js`       | Núcleo de reproducción (play/pause/stop)                               |
| `ttsPlaybackSession.js`    | Gestión de sesión de reproducción (token, abort)                       |
| `ttsSettingsActions.js`    | Acciones de configuración TTS (idioma, voz, motor, velocidad)          |
| `ttsSourcePreview.js`      | Vista previa del texto a leer                                          |
| `ttsViewController.js`     | Controlador de vistas del panel TTS                                    |
| `ttsVisibility.js`         | Control de visibilidad del panel TTS                                   |
| `ttsVoiceActions.js`       | Acciones de voz (descargar, eliminar, seleccionar)                     |
| `ttsVoiceContext.js`       | Contexto de voz activa                                                 |
| `ttsChunkContext.js`       | Contexto de fragmentos de texto                                        |
| `ttsFormatters.js`         | Formateo de etiquetas y mensajes TTS                                   |
| `japanesePhonemizer.js`    | Fonemizador japonés (OpenJTalk WASM)                                   |

### 3.4. Diccionarios (`features/dictionary/`)

Importación, almacenamiento y consulta de diccionarios locales.

| Archivo                        | Responsabilidad                                       |
| ------------------------------ | ----------------------------------------------------- |
| `dictionaryController.js`      | Controlador del panel de diccionario                  |
| `dictionaryService.js`         | Servicio de búsqueda y consulta de diccionarios       |
| `dictionaryStore.js`           | Almacenamiento en IndexedDB (`kreader-dictionaries`)  |
| `dictionaryModel.js`           | Modelo de datos de diccionarios                       |
| `dictionaryParser.js`          | Parser base y parsers específicos                     |
| `yomitanParser.js`             | Parser de diccionarios Yomitan (formato ZIP)          |
| `stardictParser.js`            | Parser de StarDict (`.ifo`/`.idx`/`.dict`)            |
| `jsonDictionaryParser.js`      | Parser de diccionarios JSON                           |
| `delimitedDictionaryParser.js` | Parser de CSV/TSV/texto plano                         |
| `commonParser.js`              | Utilidades comunes de parsing                         |
| `definitionNormalizer.js`      | Normalización de definiciones (texto seguro)          |
| `dictionaryEntryFactory.js`    | Creación de entradas de diccionario                   |
| `dictionaryResultRenderer.js`  | Renderizado de resultados de búsqueda                 |
| `dictionaryDom.js`             | Manipulación DOM del panel de diccionario             |
| `dictionaryManagement.js`      | Gestión de diccionarios (activar/desactivar/eliminar) |
| `dictionaryFloatingPopup.js`   | Popup flotante al seleccionar texto                   |
| `dictionaryError.js`           | Manejo de errores de diccionario                      |

### 3.5. Anotaciones (`features/annotations/`)

Resaltado y subrayado de texto en PDF y EPUB.

| Archivo                   | Responsabilidad                                        |
| ------------------------- | ------------------------------------------------------ |
| `renderer.js`             | Renderizado de anotaciones sobre el documento          |
| `overlays.js`             | Capas de superposición para anotaciones                |
| `state.js`                | Estado de anotaciones (heredado de appState)           |
| `annotationPanel.js`      | Panel de anotaciones (lista por página/capítulo)       |
| `annotationPanelModel.js` | Modelo de datos del panel de anotaciones               |
| `selectionController.js`  | Control de selección de texto y acciones               |
| `selectionPopup.js`       | Popup flotante con acciones (definir, compartir, etc.) |
| `selectionPopupUtils.js`  | Utilidades del popup de selección                      |
| `pdfAnnotationActions.js` | Acciones específicas de anotaciones PDF                |
| `searchAnnotations.js`    | Búsqueda dentro de anotaciones                         |
| `thicknessController.js`  | Control de grosor de resaltado/subrayado               |

### 3.6. Búsqueda (`features/search/`)

Búsqueda de texto completo en documentos.

| Archivo               | Responsabilidad                                         |
| --------------------- | ------------------------------------------------------- |
| `engine.js`           | Motor de búsqueda (coincidencias, navegación, overlays) |
| `matcher.js`          | Lógica de coincidencia de texto                         |
| `searchController.js` | Controlador de búsqueda                                 |
| `searchRenderer.js`   | Renderizado de resultados y resaltados                  |
| `state.js`            | Estado de búsqueda (coincidencias, índice actual)       |
| `domHelpers.js`       | Utilidades DOM para búsqueda                            |

### 3.7. Biblioteca (`features/library/`)

Gestión de colección de libros y fuentes de importación.

| Archivo                      | Responsabilidad                                   |
| ---------------------------- | ------------------------------------------------- |
| `libraryController.js`       | Controlador de la biblioteca                      |
| `libraryModel.js`            | Modelo de datos de la biblioteca                  |
| `libraryStore.js`            | Almacenamiento de la biblioteca                   |
| `libraryService.js`          | Servicio de importación y operaciones             |
| `libraryRenderer.js`         | Renderizado de la vista de biblioteca             |
| `libraryBookActions.js`      | Acciones sobre libros (abrir, eliminar, favorito) |
| `libraryNavigation.js`       | Navegación dentro de la biblioteca                |
| `libraryOperations.js`       | Operaciones de biblioteca                         |
| `libraryImportOperations.js` | Operaciones de importación de archivos            |
| `libraryCoverManager.js`     | Generación de carátulas de libros                 |
| `libraryDragDrop.js`         | Soporte de arrastrar y soltar archivos            |
| `libraryEntryUtils.js`       | Utilidades de entradas de biblioteca              |
| `libraryFeedback.js`         | Retroalimentación de usuario (mensajes, banners)  |
| `libraryFeedbackMessages.js` | Mensajes de retroalimentación                     |
| `librarySourceRenderer.js`   | Renderizado de fuentes OPDS                       |
| `librarySources.js`          | Gestión de fuentes de biblioteca                  |
| `libraryUiHelpers.js`        | Utilidades de UI de biblioteca                    |
| `bookInspector.js`           | Inspección de metadatos de libros                 |

### 3.8. Viewer (`features/viewer/`)

Control de la vista del documento (zoom, rotación, presentación, temas, grab).

| Archivo                     | Responsabilidad                                                        |
| --------------------------- | ---------------------------------------------------------------------- |
| `themeController.js`        | Temas claro/oscuro y colores de acento                                 |
| `zoomController.js`         | Control de zoom del documento                                          |
| `rotationController.js`     | Control de rotación (90°, 180°)                                        |
| `presentationController.js` | Modo presentación (pantalla completa)                                  |
| `grabController.js`         | Modo grab (arrastrar para desplazar)                                   |
| `rendererProxy.js`          | Proxy unificado entre renderers PDF y EPUB                             |
| `documentViewUi.js`         | Utilidades de UI del visor (mostrar modo PDF/EPUB, sincronizar página) |

### 3.9. Navegación (`features/navigation/`)

Navegación por teclado, menú lateral y miniaturas.

| Archivo                    | Responsabilidad                                                 |
| -------------------------- | --------------------------------------------------------------- |
| `keyboardNavigation.js`    | Atajos de teclado (flechas, Page Up/Down, Inicio, Fin, Espacio) |
| `navigationModel.js`       | Modelo de estado de navegación                                  |
| `sidebarMenu.js`           | Menú lateral (páginas, capítulos)                               |
| `sidebarPageThumbnails.js` | Miniaturas de páginas en el menú lateral                        |
| `sidebarChapters.js`       | Índice de capítulos en el menú lateral                          |
| `sidebarEpubLocation.js    | Ubicación actual en EPUB                                        |
| `epubPreview.js`           | Vista previa de EPUB                                            |

### 3.10. Configuración (`features/settings/`)

Ajustes de la aplicación y persistencia.

| Archivo                 | Responsabilidad                        |
| ----------------------- | -------------------------------------- |
| `settingsController.js` | Controlador del panel de ajustes       |
| `settingsBackup.js`     | Backup y restauración de configuración |

### 3.11. Toolbar (`features/toolbar/`)

Barra de herramientas principal y popups.

| Archivo                | Responsabilidad                                           |
| ---------------------- | --------------------------------------------------------- |
| `toolbarController.js` | Controlador de la barra de herramientas                   |
| `toolbarState.js`      | Estado de la barra (abierto/cerrado, activos)             |
| `toolbarUI.js`         | Manipulación DOM de la barra                              |
| `popupController.js`   | Controlador de popups flotantes                           |
| `color/`               | Subsistema de selección de color (picker, custom, border) |

### 3.12. Otros dominios

| Dominio  | Archivos                                                              | Responsabilidad                          |
| -------- | --------------------------------------------------------------------- | ---------------------------------------- |
| `media/` | `addImageController.js`                                               | Añadir imágenes al documento             |
| `opds/`  | `opdsController.js`, `opdsModel.js`, `opdsService.js`, `opdsStore.js` | Catálogo OPDS para importación de libros |

## 4. Código compartido (`shared/`)

### 4.1. Estado (`shared/state/`)

| Archivo              | Responsabilidad                                                                                                        |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `appState.js`        | **Single Source of Truth**: herramienta activa, color, grosor, página, zoom, rotación, estado de búsqueda, anotaciones |
| `viewerState.js`     | Proxy de compatibilidad hacia atrás sobre `appState.js`                                                                |
| `scrollModeState.js` | Estado del modo de desplazamiento continuo                                                                             |

### 4.2. Almacenamiento (`shared/storage/`)

| Archivo                | Responsabilidad                                                          |
| ---------------------- | ------------------------------------------------------------------------ |
| `appSettings.js`       | Configuración de la aplicación (tema, escala PDF, tamaño de fuente EPUB) |
| `documentStore.js`     | Último documento abierto y vista (IndexedDB/localStorage)                |
| `readingProgress.js`   | Progreso de lectura por documento (página, CFI, fracción)                |
| `annotationStore.js`   | Almacenamiento de anotaciones por documento                              |
| `backupManager.js`     | Backup y restauración de configuración                                   |
| `localSettingsSync.js` | Sincronización de ajustes locales                                        |

### 4.3. Internacionalización (`shared/i18n/`)

| Archivo             | Responsabilidad                                                                               |
| ------------------- | --------------------------------------------------------------------------------------------- |
| `index.js`          | Inicialización, función `t()`, cambio de idioma                                               |
| `locales.js`        | Registro de idiomas disponibles (es, en)                                                      |
| `messages/{es,en}/` | Archivos de mensajes por dominio (core, dictionary, library, navigation, opds, settings, tts) |

### 4.4. DOM (`shared/dom/`)

| Archivo               | Responsabilidad                                                            |
| --------------------- | -------------------------------------------------------------------------- |
| `domMap.js`           | Mapa de referencias a elementos del DOM (`createDomMap()`)                 |
| `iconLoader.js`       | Carga dinámica de iconos SVG                                               |
| `iframeSandboxFix.js` | Impide que los iframes EPUB combinen `allow-scripts` y `allow-same-origin` |

### 4.5. Coordinación asíncrona (`shared/async/`)

| Archivo            | Responsabilidad                                                                           |
| ------------------ | ----------------------------------------------------------------------------------------- |
| `latestRequest.js` | Cancela tareas obsoletas y permite aceptar únicamente el resultado de la última solicitud |

### 4.6. Formatos de documentos (`shared/document/`)

| Archivo      | Responsabilidad                                                              |
| ------------ | ---------------------------------------------------------------------------- |
| `formats.js` | Catálogo de extensiones, etiquetas y MIME compartido entre biblioteca y OPDS |

### 4.7. Anotaciones compartidas (`shared/annotations/`)

| Archivo                | Responsabilidad                                   |
| ---------------------- | ------------------------------------------------- |
| `geometry.js`          | Geometría de anotaciones (polígonos, coordenadas) |
| `selectionGeometry.js` | Geometría de selección de texto                   |

### 4.8. Startup (`shared/startup/`)

| Archivo                    | Responsabilidad                                       |
| -------------------------- | ----------------------------------------------------- |
| `initialViewController.js` | Resolución de vista inicial (documento vs biblioteca) |

## 5. Patrones de diseño y principios

### 5.1. Single Source of Truth

Todo el estado mutable de la aplicación reside en `shared/state/appState.js`. Los dominios acceden al estado mediante getters/setters exportados, nunca mediante acceso directo a variables globales. `viewerState.js` es un proxy de compatibilidad que delega en `appState.js`.

### 5.2. Inyección de dependencias

Los inicializadores reciben sus dependencias como parámetros (objeto de configuración). Ejemplo en `main.js`:

```js
initTts({ getRenderer: () => rendererProxy });
initSettings({ root, toggleButton, adapter: { applyTheme, applyPdfScale, ... } });
```

Esto permite probar cada dominio de forma aislada con mocks.

### 5.3. Renderer Proxy (`rendererProxy.js`)

Actúa como adaptador unificado entre el renderer PDF y el renderer EPUB. Los controladores comunes (zoom, TTS, búsqueda, anotaciones) interactúan con el proxy en lugar de con cada motor directamente. El proxy expone una interfaz común: `getCurrentPage()`, `totalPages`, `renderPage()`, `getPdfDoc()`, etc.

### 5.4. Eventos personalizados

La aplicación se comunica entre dominios mediante `CustomEvent` disparados en `document`:

- `kreader:page-sync` — Cambio de página (sincroniza UI y progreso)
- `kreader:annotations-changed` — Cambio en las anotaciones
- `kreader:custom-colors-changed` — Cambio en colores personalizados

### 5.5. Web Workers

Se utilizan Web Workers para tareas intensivas que no deben bloquear el hilo principal:

- **TTS:** `features/tts/tts.worker.js` ejecuta sherpa-onnx WASM para síntesis de voz.
- **OCR:** `@paddleocr/paddleocr-js` ejecuta la inferencia en un Web Worker con ONNX Runtime Web.

### 5.6. Service Workers

- `public/ocr-sw.js`: Almacena en caché persistente los modelos OCR y el runtime WASM de ONNX tras la primera descarga.

### 5.7. Almacenamiento en capas

| Almacenamiento  | Contenido                                              | Persistencia                |
| --------------- | ------------------------------------------------------ | --------------------------- |
| `localStorage`  | Ajustes, colores personalizados, anotaciones, progreso | Indefinida                  |
| `IndexedDB`     | Biblioteca, diccionarios, último documento             | Indefinida                  |
| `Cache Storage` | Voces TTS (`kreader-tts-voices-v1`), modelos OCR       | Indefinida (Service Worker) |

## 6. Flujo de datos clave

### 6.1. Carga de documento

1. Usuario selecciona un archivo y `main.js` detecta su formato con `isEpubFile()`.
2. `createLatestRequestController()` invalida y aborta la apertura anterior.
3. Se crea una URL temporal y se prepara el nuevo renderer sin desmontar el documento visible.
4. PDF se renderiza en un canvas temporal; EPUB se inicializa en un host temporal con las dimensiones del visor.
5. Cuando el renderer está listo, `main.js` publica la superficie nueva y actualiza el proxy en la misma tarea síncrona.
6. Solo después del commit se destruye el renderer anterior y se libera su URL temporal. Si la preparación falla, se conserva el documento anterior.
7. Se sincronizan anotaciones/progreso, se inicializan o actualizan los controladores y se persiste el último documento.

### 6.2. Renderizado de página PDF

1. `pageRenderer.renderPage()` obtiene la página del `PDFDocumentProxy`.
2. Calcula el viewport con escala y rotación actuales.
3. Renderiza la página al `<canvas>` mediante `page.render()`.
4. Extrae el texto con `page.getTextContent()`.
5. Construye la capa de texto con `renderTextLayer()` (spans posicionados).
6. Aplica OCR en caché si existe (`applyCachedOCR`).
7. Mide la calidad del texto y notifica `onPageRendered`.

### 6.3. OCR bajo demanda

1. Usuario pulsa el botón OCR.
2. `ocrController` obtiene la página actual y llama a `pdf.runOCR(pageNumber)`.
3. `pageRenderer.runOCRForPage()` renderiza la página a un canvas (escala adaptativa).
4. `ocr.js` ejecuta `engine.predict(canvas)` con PaddleOCR.
5. Los resultados (texto + polígonos) se convierten a coordenadas PDF.
6. Se proyectan al viewport actual y se insertan como `<span>` transparentes en la capa de texto.
7. Los resultados se cachean en un `WeakMap` keyed by `page` para reaplicación al cambiar zoom/rotación.

### 6.4. TTS (lectura en voz alta)

1. Usuario selecciona idioma y voz en el panel TTS.
2. Si es Piper, se descarga el modelo bajo demanda a Cache Storage.
3. `ttsController` extrae el texto del renderer activo mediante `ttsExtractor`.
4. El texto se fragmenta en frases cortas (`splitTtsText`).
5. Cada fragmento se sintetiza en el Web Worker con sherpa-onnx WASM.
6. El audio se reproduce en cola con `ttsPlayer` (Web Audio API).
7. Si falla Piper y el modo es "automático", se usa SpeechSynthesis.

### 6.5. Búsqueda

1. Usuario escribe en el campo de búsqueda.
2. `search.engine` busca coincidencias en el texto extraído del documento.
3. Los resultados se renderizan como overlays sobre el documento (`searchRenderer`).
4. El usuario puede navegar entre coincidencias (anterior/siguiente) y resaltarlas.

## 7. Diseño de CSS y estilos

### 7.1. Metodología BEM

Todas las clases CSS siguen la nomenclatura BEM (Bloque__Elemento--Modificador):

- `toolbar__button--ocr` — Botón OCR en la barra de herramientas
- `textLayer--ocr-rebuilt` — Capa de texto reconstruida por OCR
- `tts-card--controls` — Tarjeta de controles del panel TTS
- `dictionary-panel__header` — Cabecera del panel de diccionario

### 7.2. Variables CSS

Definidas en `styles/core/variables.css`, incluyen:

- Colores de tema claro y oscuro (`--color-bg`, `--color-surface`, `--color-text`, etc.)
- Colores de acento (`--accent-color`)
- Espaciado (`--space-*`)
- Tipografía (`--font-family-*`, `--font-size-*`)
- Bordes y radios (`--border-radius`)
- Sombras (`--shadow-*`)
- Altura de la barra de herramientas (`--toolbar-height`)

### 7.3. Temas

Soporte nativo para claro/oscuro mediante:

- `<meta name="color-scheme" content="light dark">`
- `prefers-color-scheme` media query
- Alternancia manual desde el panel de temas

### 7.4. Diseño responsivo

Media queries para:

- Móviles (`max-width: 820px`)
- Tablets (`max-width: 760px`)
- Reducción de movimiento (`prefers-reduced-motion`)

## 8. Configuración de build y herramientas

### 8.1. Scripts (`package.json`)

| Script               | Comando                                | Propósito                                 |
| -------------------- | -------------------------------------- | ----------------------------------------- |
| `dev`                | `vp dev`                               | Servidor de desarrollo con HMR            |
| `build`              | `vp build`                             | Compilación de producción a `dist/`       |
| `preview`            | `vp preview`                           | Servidor local para previsualizar `dist/` |
| `test`               | `vp test`                              | Ejecutar suite de pruebas Vitest          |
| `test:coverage`      | `vp test --coverage`                   | Pruebas con cobertura de código           |
| `check`              | `vp check`                             | ESLint + Prettier                         |
| `lint`               | `vp lint`                              | Solo ESLint                               |
| `format`             | `vp fmt`                               | Solo Prettier                             |
| `ci`                 | `vp check && vp test --coverage`       | Pipeline de CI completo                   |
| `prepare:ocr-models` | `node scripts/prepare-ocr-models.mjs`  | Descargar modelos OCR                     |
| `prepare:tts-assets` | `node scripts/prepare-tts-runtime.mjs` | Preparar runtime TTS                      |

### 8.2. Vite

Configurado en `vite.config.js` con:

- Plugins de vite-plus
- Resolución de módulos ES
- Optimización de dependencias
- Service Worker para OCR

### 8.3. Vitest

Configurado en `vitest.config.js` con:

- Entorno jsdom
- Cobertura con `@vitest/coverage-v8`
- Setup de pruebas en `tests/setup.js`

## 9. Referencia rápida de APIs principales

### `pageRenderer.js`

```ts
renderPage({ pageNumber, canvas, textLayer, viewer, pdfDoc, onPageRendered, animate }) => Promise<boolean>
setScale(value: number): void
getScale(): number
zoomIn(): void
zoomOut(): void
rotateLeft(): void
rotateRight(): void
flip(): void
runOCRForPage({ pageNumber, pdfDoc, canvas, textLayer, onPageRendered, onProgress, background }): Promise<OCRResult>
getPageTextQuality(page: number): TextQuality | null
```

### `document.js`

```ts
loadPDF(pdfUrl, options?): Promise<PDFDocumentProxy>
getPdfDoc(): PDFDocumentProxy
getTotalPages(): number
isLoaded(): boolean
getPdfResourceUrls(): { cMapUrl: string; standardFontDataUrl: string }
```

### `ocr.js`

```ts
runOCR({ textLayer, page, viewport, force?, onProgress, isCurrent? }): Promise<OCRResult>
cleanTextLayer(textLayer): { cleaned: number; removed: number }
isTextLayerCorrupt(textLayer): boolean
applyCachedOCR({ page, textLayer, viewport }): boolean
repairTextLayerIfCorrupt(options): Promise<OCRResult>
disposeOcrEngine(): Promise<void>
```

### `appState.js`

```ts
getTool(): string | null
setTool(tool: string): void
getColor(): { highlight: string; underline: string; default: string }
setColor(color: string): void
setColors(colors: Partial<{ highlight: string; underline: string }>): void
getThickness(): { highlight: number; underline: number }
setThickness(tool: string, value: number): void
getPage(): number
setPage(page: number): void
getZoom(): number
setZoom(zoom: number): void
getRotation(): number
setRotation(rotation: number): void
getSearchState(): SearchState
setCurrentPageGetter(fn: () => number): void
setOverlayContainer(el: HTMLElement): void
getAnnotations(): Annotation[]
addAnnotation(ann: Annotation): void
removeAnnotations(predicate: (ann: Annotation) => boolean): number
findAnnotations(predicate: (ann: Annotation) => boolean): Annotation[]
```

## 10. Límites y consideraciones

- **PDF.js 6.x:** `renderTextLayer` no está exportado por el core; se implementó una versión ligera propia en `pageRenderer.js`.
- **OCR:** Requiere descarga manual de modelos `.tar` a `public/ocr-models/` (no incluidos en el repositorio por tamaño).
- **TTS:** Las voces Piper se descargan bajo demanda; sin ellas se usa SpeechSynthesis del navegador.
- **Despliegue:** Las rutas relativas permiten despliegue en cualquier subruta (GitHub Pages, etc.).
- **Privacidad:** Todo el procesamiento (PDF, OCR, TTS, diccionarios) ocurre en el navegador del usuario.
