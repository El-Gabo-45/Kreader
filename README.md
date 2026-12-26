# Kreader

Lector de documentos web moderno creado con JavaScript vanilla y Vite. Soporta PDF (vía PDF.js 6.5.438 local) y libros digitales EPUB, MOBI/AZW3, FB2 y CBZ (vía foliate-js). Incluye selección de texto, búsqueda, anotaciones (resaltado y subrayado), diccionarios importables, lectura en voz alta local (TTS con Piper/sherpa-onnx WASM) y OCR local bajo demanda (PaddleOCR PP-OCRv5 con soporte japonés, chino, inglés y alfabetos latinos). Todo funciona en el navegador del usuario; nada se envía a servidores externos.

## Tabla de contenidos

- [Características](#características)
- [Arquitectura y módulos](#arquitectura-y-módulos)
- [Instalación y ejecución en local](#instalación-y-ejecución-en-local)
- [Motor PDF local (PDF.js)](#motor-pdf-local-pdfjs)
- [OCR local bajo demanda](#ocr-local-bajo-demanda)
- [Lectura en voz alta (TTS)](#lectura-en-voz-alta-tts)
- [Diccionarios](#diccionarios)
- [Anotaciones](#anotaciones)
- [Biblioteca y persistencia](#biblioteca-y-persistencia)
- [Internacionalización (i18n)](#internacionalización-i18n)
- [Diseño y estilos](#diseño-y-estilos)
- [Testing y calidad de código](#testing-y-calidad-de-código)
- [Despliegue en GitHub Pages](#despliegue-en-github-pages)
- [Licencia](#licencia)

## Características

| Ámbito                 | Característica                                                         |
| ---------------------- | ---------------------------------------------------------------------- |
| **Formatos**           | PDF, EPUB, MOBI/AZW3, FB2, CBZ                                         |
| **Motor PDF**          | PDF.js 6.5.438, bundle local en `public/pdfjs/` (sin CDN)              |
| **Selección de texto** | Capa de texto nativa de PDF.js, seleccionable, con limpieza OPCIONAL   |
| **OCR**                | PaddleOCR PP-OCRv5 local, bajo demanda, japonés/chino/inglés/latín     |
| **TTS**                | Piper + sherpa-onnx WASM, voces bajo demanda, respaldo SpeechSynthesis |
| **Búsqueda**           | Texto completo en PDF y EPUB, navegación entre coincidencias           |
| **Anotaciones**        | Resaltado y subrayado, por página/capítulo, persistencia local         |
| **Diccionarios**       | Yomitan, StarDict, JSON, CSV/TSV, texto plano (IndexedDB)              |
| **Vista**              | Página única, desplazamiento continuo, zoom, rotación, volteo          |
| **Presentación**       | Pantalla completa, navegación por teclado, modo grab                   |
| **Biblioteca**         | Gestión de colección, carpetas, fuentes OPDS, carátulas                |
| **Temas**              | Claro/oscuro nativo, colores de acento personalizables                 |
| **Accesibilidad**      | ARIA, navegación por teclado, lectores de pantalla                     |
| **Idiomas**            | Español e inglés (interfaz), japonés/chino/inglés (OCR y TTS)          |

## Arquitectura y módulos

Kreader está organizado en capas independientes que se comunican a través de interfaces estables y un estado centralizado (`shared/state/appState.js`). No depende de frameworks de UI (React, Vue, etc.); todo es JavaScript vanilla con módulos ES.

### Estructura de directorios

```
Kreader/
├── index.html                      # Punto de entrada HTML
├── main.js                         # Bootstrap de la aplicación
├── app.js                          # Inicialización de controladores por documento
├── package.json                    # Dependencias y scripts
├── vite.config.js                  # Configuración de Vite / vite-plus
├── vitest.config.js                # Configuración de Vitest
├── public/                         # Recursos estáticos servidos directamente
│   ├── pdfjs/                      # PDF.js 6.5.438 (worker, cmaps, fonts, wasm)
│   ├── ocr-models/                 # Modelos PaddleOCR PP-OCRv5 (detection + recognition)
│   ├── ocr-runtime/                # ONNX Runtime Web WASM
│   ├── ocr-sw.js                   # Service Worker para caché de recursos OCR
│   ├── tts-runtime/                # sherpa-onnx, piper-phonemize, fonemizador japonés
│   ├── tts-models/                 # Voces Piper (descarga bajo demanda)
│   └── vendor/                     # Terceros (Coloris, etc.)
├── features/                       # Dominios de funcionalidad
│   ├── pdf/                        # Motor PDF: carga, renderizado, OCR, calidad de texto
│   ├── epub/                       # Motor EPUB: paginación, búsqueda, anotaciones
│   ├── tts/                        # Lectura en voz alta: Piper, sistema, worker
│   ├── dictionary/                 # Diccionarios: parsers, servicio, panel
│   ├── annotations/                # Anotaciones: resaltado, subrayado, panel
│   ├── search/                     # Búsqueda de texto: motor, renderizado, estado
│   ├── library/                    # Biblioteca: colección, importación, OPDS
│   ├── viewer/                     # Vista: presentación, zoom, rotación, temas, grab
│   ├── navigation/                 # Navegación: teclado, menú lateral, miniaturas
│   ├── settings/                   # Ajustes: persistencia, backup
│   ├── toolbar/                    # Barra de herramientas: botones, popups, color
│   ├── media/                      # Añadir imágenes
│   └── opds/                       # Catálogo OPDS
├── shared/                         # Código compartido entre dominios
│   ├── state/                      # Estado centralizado (Single Source of Truth)
│   ├── storage/                    # IndexedDB, localStorage, lectura de progreso
│   ├── i18n/                       # Internacionalización (es/en)
│   ├── dom/                        # Utilidades DOM y sandbox de EPUB
│   ├── async/                      # Coordinación de operaciones asíncronas
│   ├── document/                   # Formatos y metadatos comunes de documentos
│   ├── annotations/                # Geometría de anotaciones compartida
│   └── startup/                    # Vista inicial y recuperación de documento
├── styles/                         # CSS (BEM, variables CSS, temas claro/oscuro)
│   ├── core/                       # Reset, variables
│   ├── components/                 # Componentes por dominio (tts, dictionary, library...)
│   ├── layout/                     # Diseño del visor
│   └── main.css                    # Agregador de hojas de estilo
├── tests/                          # Suite de pruebas (Vitest + jsdom)
│   ├── features/                   # Pruebas por dominio
│   ├── shared/                     # Pruebas de código compartido
│   ├── integration/                # Pruebas de integración
│   ├── edge-cases/                 # Casos límite y fuzzing
│   ├── scripts/                    # Pruebas de scripts de preparación
│   └── ui/                         # Pruebas de marcado HTML
└── scripts/                        # Scripts de preparación de recursos (OCR, TTS)
```

### Flujo de arranque

1. `index.html` carga `main.js` (módulo ES con `defer`).
2. `main.js` registra el Service Worker de caché OCR, espera `DOMContentLoaded`, carga iconos y crea el `DomMap` (referencias a elementos del DOM).
3. El usuario selecciona un archivo → `loadDocument()` detecta el tipo (PDF o EPUB) y crea el renderer correspondiente.
4. `app.js` inicializa todos los controladores: barra de herramientas, zoom, rotación, selección, anotaciones, OCR, búsqueda, presentación, TTS, temas, etc.
5. `rendererProxy` actúa como adaptador unificado entre PDF y EPUB para los controladores comunes (zoom, TTS, búsqueda, anotaciones).

## Instalación y ejecución en local

### Requisitos

- Node.js >= 20 (recomendado v26)
- bun (gestor de paquetes recomendado) o npm

### Comandos

```bash
# Instalar dependencias
bun install

# Preparar modelos OCR (primera vez, una sola vez)
bun run prepare:ocr-models

# Preparar recursos TTS (opcional, para lectura local con Piper)
bun run prepare:tts-assets

# Servidor de desarrollo con recarga en caliente
bun run dev

# Compilación de producción
bun run build

# Previsualizar compilación
bun run preview

# Ejecutar pruebas
bun run test

# Cobertura de pruebas
bun run test:coverage

# Lint y formato
bun run check          # ESLint + Prettier
bun run check --fix    # Auto-corregir formato
```

### Variables de entorno

No se requieren variables de entorno. Todos los recursos se resuelven mediante rutas relativas desde el origen de la aplicación.

## Motor PDF local (PDF.js)

Kreader usa **PDF.js 6.5.438** instalado como dependencia npm (`pdfjs-dist`). El bundle completo se sirve localmente desde `public/pdfjs/`; no se carga nada desde CDN.

### Recursos en `public/pdfjs/`

| Ruta              | Descripción                                             |
| ----------------- | ------------------------------------------------------- |
| `pdf.worker.mjs`  | Worker de renderizado y extracción de PDF.js            |
| `cmaps/`          | Mapas de caracteres para fuentes compuestas (CID, etc.) |
| `standard_fonts/` | Fuentes estándar PDF (Helvetica, Times, Courier, etc.)  |
| `wasm/`           | Módulos WASM de códecs (JBIG2, OpenJPEG, QCMS, QuickJS) |

### Configuración (`features/pdf/document.js`)

- `loadPDF(url, options)`: Carga un documento PDF mediante `pdfjs-dist.getDocument()`.
- `getPdfDoc()`: Devuelve el objeto `PDFDocumentProxy` cargado.
- `getTotalPages()`: Número total de páginas.
- `isLoaded()`: Indica si hay un PDF activo.
- `getPdfResourceUrls()`: URLs relativas de CMaps y fuentes estándar.

El worker se configura con `GlobalWorkerOptions.workerSrc` apuntando a `./pdfjs/pdf.worker.mjs` relativo al origen, lo que permite desplegar en GitHub Pages bajo cualquier subruta (ej. `/Kreader/`).

### Renderizado de páginas (`features/pdf/pageRenderer.js`)

- `renderPage()`: Renderiza una página al `<canvas>`, construye la capa de texto (`renderTextLayer`), aplica OCR en caché si existe, y mide la calidad del texto.
- `renderTextLayer()`: Implementación ligera propia (PDF.js 6.x no exporta `renderTextLayer`). Crea `<span>` posicionados absolutamente usando las matrices de transformación de `page.getTextContent()`.
- `zoomIn()` / `zoomOut()`: Escala en pasos de 0.25 (rango 0.5 – 4.0).
- `rotateLeft()` / `rotateRight()` / `flip()`: Rotación en incrementos de 90° y 180°.
- `runOCRForPage()`: Ejecuta OCR bajo demanda sobre una página renderizada, con opción de fondo (pre-carga la página siguiente).

### Selección de texto

El texto seleccionable se extrae directamente del PDF mediante `page.getTextContent()` y se posiciona con `renderTextLayer`. No hay OCR automático salvo que el usuario lo solicite explícitamente. Cuando las fuentes del PDF producen caracteres de control o glifos rotos, se puede:

- Limpiar la capa con `cleanTextLayer()` (elimina caracteres de control y normaliza espacios).
- Forzar una reconstrucción con OCR (`repairTextLayerIfCorrupt()`).

## OCR local bajo demanda

El OCR es **explícito**: el usuario pulsa el botón **OCR** de la barra para reconstruir el texto de la página visible (y la siguiente). No hay reconocimiento automático sin intervención del usuario.

### Arquitectura

- **Motor:** `@paddleocr/paddleocr-js` 0.4.2 con PaddleOCR PP-OCRv5.
- **Modelos:**
  - Detección: `PP-OCRv5_mobile_det`
  - Reconocimiento: `PP-OCRv5_mobile_rec` (unificado: japonés, chino, inglés, 46+ idiomas latinos)
- **Inferencia:** Web Worker con ONNX Runtime Web, backend WASM con SIMD, un hilo.
- **Privacidad:** El PDF nunca sale del navegador. Todo el reconocimiento es local.
- **Caché:** Service Worker (`public/ocr-sw.js`) almacena modelos y runtime WASM en caché persistente tras la primera descarga.

### Flujo de OCR

1. Usuario pulsa OCR en la página actual.
2. La página se renderiza a un canvas (escala adaptativa, máx. 3840 px de lado, 14 MP).
3. PaddleOCR detecta líneas de texto y reconoce su contenido con polígonos.
4. Los polígonos se convierten de coordenadas de imagen a coordenadas PDF.
5. Se proyectan de nuevo al viewport actual y se insertan como `<span>` transparentes y seleccionables en la capa de texto.
6. Los resultados se cachean por objeto `page` (WeakMap) para reaplicarlos al cambiar zoom o rotación sin volver a ejecutar OCR.

### Scripts de preparación

- `bun run prepare:ocr-models`: Descarga los modelos PP-OCRv5 y el runtime de ONNX a `public/ocr-models/` y `public/ocr-runtime/`.
- `bun run prepare:tts-assets`: Prepara el runtime de sherpa-onnx y el fonemizador japonés.

## Lectura en voz alta (TTS)

El botón del altavoz abre el panel de lectura en voz alta. Lee la selección activa o, si no hay, la página/sección visible. El texto se divide en fragmentos cortos para sintetizar y reproducir en cola con precarga del siguiente.

### Motores

| Motor                  | Descripción                                                       | Descarga              |
| ---------------------- | ----------------------------------------------------------------- | --------------------- |
| **Piper** (local)      | sherpa-onnx WASM, voces en ONNX, fonemización espeak-ng/OpenJTalk | Bajo demanda, por voz |
| **Sistema** (respaldo) | SpeechSynthesis del navegador                                     | Sin descargas         |

### Catálogo de voces (`features/tts/ttsCatalog.js`)

Cada voz define: ID, idioma, etiqueta, calidad, tasa de muestreo, fonema, tamaño, licencia, dataset, asset de release, rutas de modelo y tokens. Ejemplos:

- `es-ES-davefx-medium` — Español (España), CC0
- `es-MX-ald-medium` — Español (México), Unlicense
- `en-US-libritts-r-medium` — Inglés (EE. UU.), CC BY 4.0, 904 hablantes
- `de-DE-thorsten-medium` — Alemán, CC0
- `fr-FR-siwis-medium` — Francés, CC BY 4.0
- `ja-JP-hi_fi_captain-medium` — Japonés, CC BY-NC-SA 4.0, 2 hablantes

### Flujo TTS

1. Usuario selecciona idioma y voz en el panel TTS.
2. Si es Piper, se descarga `model.onnx` y `tokens.txt` bajo demanda a Cache Storage (`kreader-tts-voices-v1`).
3. El Web Worker (`features/tts/tts.worker.js`) ejecuta sherpa-onnx WASM fuera del hilo principal.
4. El texto se fragmenta (`splitTtsText`) y se sintetiza en cola con precarga del siguiente fragmento.
5. Si Piper falla y el modo es "automático", se usa SpeechSynthesis con la mejor voz del sistema.

### Controles

Reproducir, pausar, continuar, detener, idioma, voz, motor (automático/Piper/sistema), velocidad (0.5×–2.0×), descarga/eliminación de voz en caché. Preferencias en `localStorage`.

## Diccionarios

El botón **Diccionario** abre un panel de consultas. También aparece la acción **Definir** al seleccionar texto en PDF o EPUB.

### Formatos admitidos

| Formato     | Extensiones                            | Notas                                                                             |
| ----------- | -------------------------------------- | --------------------------------------------------------------------------------- |
| Yomitan     | `.zip`                                 | `index.json`, `term_bank_*.json`, `kanji_bank_*.json`, formatos 1/2/3, pitch, IPA |
| StarDict    | `.ifo` + `.idx` + `.dict` / `.dict.dz` | Individuales o empaquetados en `.zip`                                             |
| JSON        | `.json`                                | Listas, mapas palabra→definición, bancos Yomitan                                  |
| CSV/TSV     | `.csv`, `.tsv`                         | Con o sin cabecera                                                                |
| Texto plano | `.txt`                                 | Líneas `término: definición` o `término - definición`                             |
| ZIP         | `.zip`                                 | Contiene cualquiera de los anteriores                                             |

Los diccionarios se guardan en IndexedDB (`kreader-dictionaries`), se consultan todos los activos a la vez con prioridad (exacta → sin acentos → prefijo), y las definiciones se convierten a texto seguro (sin inyección HTML/CSS). La descompresión usa `fflate`.

## Anotaciones

Resaltado y subrayado disponibles en PDF y EPUB, con colores y grosores configurables.

- **Persistencia:** Por documento en `localStorage` (IndexedDB para progreso de lectura).
- **Panel:** Agrupa por página (PDF) o capítulo (EPUB), filtra por tipo, busca por texto, salta a la anotación al pulsar, elimina desde la entrada.
- **Geometría:** Común para PDF y EPUB (`shared/annotations/geometry.js`, `selectionGeometry.js`).
- **Herramientas:** Selector de color, grosor, colores personalizados guardados en `localStorage`.

## Biblioteca y persistencia

### Biblioteca

- Gestión de colección de libros (PDF, EPUB, MOBI, FB2, CBZ).
- Importación por carpeta o archivos individuales.
- Carátulas generadas automáticamente (`libraryCoverManager.js`).
- Filtros: todos, leyendo, favoritos, colecciones.
- Ordenamiento: recientes, título, autor, progreso, añadidos.
- Fuentes OPDS (`features/opds/`).

### Persistencia de lectura

- Último documento abierto se guarda en IndexedDB y se reabre al recargar.
- Última página/posición se conserva por documento (incluido CFI en EPUB reflowable).
- Progreso de lectura sincronizado con la biblioteca.

## Internacionalización (i18n)

Sistema de traducción con dos idiomas: **español** (predeterminado) e **inglés**.

- `shared/i18n/index.js`: Inicialización, función `t()` para traducir claves.
- `shared/i18n/locales.js`: Registro de idiomas disponibles.
- `shared/i18n/messages/{es,en}/`: Archivos de mensajes por dominio (core, dictionary, library, navigation, opds, settings, tts).

La interfaz usa `data-i18n` o llamadas directas a `t()` en JavaScript. El atributo `lang` de `<html>` se establece según el idioma activo.

## Diseño y estilos

- **Metodología BEM:** Bloques como `toolbar__button`, `dictionary-panel__header`, `tts-card`, `library-grid`.
- **Variables CSS:** `styles/core/variables.css` define colores, espaciado, tipografía y temas (claro/oscuro nativo mediante `color-scheme` y `prefers-color-scheme`).
- **Reset:** `styles/core/reset.css`.
- **Componentes:** Cada dominio tiene su hoja de estilo en `styles/components/`.
- **Diseño responsivo:** Media queries para móviles (`max-width: 820px`, `max-width: 760px`) y `prefers-reduced-motion`.
- **Iconos:** Cargados dinámicamente desde `shared/dom/iconLoader.js`.

## Testing y calidad de código

### Framework de pruebas

- **Vitest** 5.1.2 con **jsdom** 24 (entorno de navegador simulado).
- Cobertura con `@vitest/coverage-v8`.
- Pruebas unitarias por dominio en `tests/features/`.
- Pruebas de código compartido en `tests/shared/`.
- Pruebas de integración en `tests/integration/`.
- Casos límite y fuzzing en `tests/edge-cases/`.
- Pruebas de marcado HTML en `tests/ui/`.

### Comandos de calidad

```bash
bun run check        # ESLint + Prettier (0 errores, warnings intencionales permitidos)
bun run check --fix  # Auto-corregir formato
bun run lint         # Solo ESLint
bun run format       # Solo Prettier
bun run test         # Todas las pruebas
bun run ci           # check + test con cobertura
```

### Estado actual

- Todas las pruebas pasan (472+ tests, 75 archivos).
- `bun run check`: 0 errores, 7 warnings intencionales (regla `no-control-regex` en expresiones de detección de caracteres corruptos).
- Build de producción exitoso.

## Despliegue en GitHub Pages

1. Configurar **Settings → Pages → Source: Deploy from a branch → Branch: `gh-pages` → Folder: `/ (root)`**.
2. Subir cambios a `main`; el workflow `.github/workflows/ci.yml` compila y despliega.
3. El sitio estará en `https://<usuario>.github.io/<repositorio>/`.

El workflow descarga modelos OCR y prepara el runtime TTS durante el despliegue. Las voces de `public/tts-models/` se descargan en el navegador bajo demanda.

### Permisos de workflow

Si el despliegue falla con 403, ir a **Settings → Actions → General → Workflow permissions** y establecer **Read and write permissions**.

## Licencia

Kreader permanece bajo **GPL-3.0-or-later**. Para usos propietarios, consultar `COMMERCIAL_LICENCE`. Las voces de terceros tienen sus propias licencias documentadas en `features/tts/ttsCatalog.js` y `THIRD_PARTY_NOTICES.md`.
