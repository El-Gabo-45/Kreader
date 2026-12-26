# Kreader

Lector PDF web creado con JavaScript y PDF.js. Incluye selección y búsqueda de
texto, anotaciones, zoom, rotación, vista continua, diccionarios y, bajo demanda,
OCR local en el navegador y lectura en voz alta con voces Piper sobre
sherpa-onnx WebAssembly.

## Ejecutar en local

Requisitos: Node.js 20 o superior y bun (o npm).

```bash
bun install
bun run prepare:ocr-models
bun run prepare:tts-assets   # opcional: lectura local con Piper
bun run dev
```

`prepare:ocr-models` descarga una sola vez los modelos PP-OCRv5 y los módulos
WASM de ONNX Runtime Web usados por el OCR local. `prepare:tts-assets` descarga
el runtime de sherpa-onnx/piper-phonemize y las voces Piper del catálogo a
`public/tts-runtime/` y `public/tts-models/` (requiere `tar` y `bzip2`). La
compilación de producción (`bun run build`) empaqueta todos los recursos
necesarios en `dist/`. Sin los recursos TTS la aplicación sigue funcionando y
usa la voz del sistema como respaldo.

## Motor PDF

Kreader usa **PDF.js 6.5.438** instalado como dependencia local (`pdfjs-dist`).
No carga PDF.js desde un CDN; todos los recursos del motor se sirven desde
`public/pdfjs/`:

- `pdf.worker.mjs`: worker de renderizado y extracción.
- `cmaps/`: mapas de caracteres para fuentes compuestas.
- `standard_fonts/`: fuentes estándar PDF.
- `wasm/`: módulos WASM de códecs (JBIG2, OpenJPEG, QCMS, QuickJS).

El worker, los CMaps y las fuentes se cargan con rutas relativas, por lo que el
proyecto puede desplegarse en GitHub Pages bajo `/Kreader/` u cualquier subruta.

### Selección de texto

El texto seleccionable se extrae directamente del PDF mediante la capa de texto
nativa de PDF.js (TextLayer). No se crea una capa adicional con OCR salvo que
el usuario lo pida explícitamente. El `renderTextLayer` implementado en
`features/pdf/pageRenderer.js` posiciona los spans de texto usando las matrices
de transformación que devuelve `page.getTextContent()`.

Cuando el PDF tiene fuentes o mapas Unicode defectuosos que producen caracteres
de control, se puede limpiar la capa de texto con `cleanTextLayer()` (de
`features/pdf/ocr.js`) o forzar una reconstrucción con OCR.

## Libros y persistencia de lectura

Además de PDF, Kreader abre libros EPUB, MOBI/AZW3, FB2 y CBZ mediante
`foliate-js`. Las herramientas de **resaltado** y **subrayado** están disponibles
tanto en PDF como en libros, con sus colores y grosores configurables.

El último documento abierto se guarda en IndexedDB y se reabre automáticamente
al recargar la aplicación. La última página/posición de lectura se conserva por
documento (incluido el CFI en libros reflowables), tanto para PDF como para
libros, de modo que al volver a abrirlo se retoma donde se dejó.

Las anotaciones de resaltado y subrayado también se guardan por documento en
`localStorage` (las de búsqueda son temporales y no se persisten). El botón de
**anotaciones** de la barra abre un panel que las agrupa por capítulo en libros
o por página en PDF, permite filtrar por tipo (resaltados/subrayados), buscar
por texto, saltar a la anotación pulsándola y eliminarla. El panel se inspira en
el cuaderno de Kindle: una lista consolidada, pulsar para volver al punto y
borrado desde la propia entrada. La geometría de dibujo es común para PDF y
EPUB, de modo que ambos motores renderizan las anotaciones de forma coherente.

### Navegación por teclado y menú lateral

Con un documento abierto se puede avanzar con `→`, `↓`, `Av Pág` o `Espacio`, y
retroceder con `←`, `↑`, `Re Pág` o `Mayús+Espacio`; `Inicio` y `Fin` saltan a la
primera y última página. La navegación se desactiva mientras se escribe en un
campo, al usar el modo presentación o con el menú de navegación abierto.

El botón de menú del extremo izquierdo de la barra abre dos submenús: **Pages**,
con miniaturas de las páginas en PDF y vistas previas de las secciones en libros,
y **Chapter titles**, con el índice del EPUB o el outline del PDF. Pulsar cualquier
entrada salta directamente a esa página o capítulo.

El modo **presentación** (pantalla completa con navegación por flechas y salida
con `Esc`) y el modo **grab** (arrastrar para desplazar en PDF o pasar de página
en libros) están disponibles tanto en PDF como en EPUB.

## Diccionarios

El botón de **diccionario** de la barra abre un panel para consultar
definiciones sin salir del lector. También aparece la acción **Definir** en el
menú flotante al seleccionar texto en PDF y en libros EPUB/MOBI/FB2/CBZ, de modo
que la palabra o frase seleccionada se busca directamente.

Kreader no incluye la extensión Yomitan, pero sí lee e importa sus diccionarios
y diccionarios comunes. Los formatos admitidos son:

- **Yomitan** (`.zip`): `index.json` y bancos `term_bank_*.json`,
  `term_meta_bank_*.json`, `kanji_bank_*.json`, `kanji_meta_bank_*.json` y
  `tag_bank_*.json` (formatos 1, 2 y 3). Se muestran definiciones, etiquetas,
  frecuencia, acento (pitch), IPA y kanji.
- **StarDict**: `.ifo` + `.idx` + `.dict` o `.dict.dz`, seleccionados juntos o
  empaquetados en un `.zip`.
- **JSON**: listas de entradas, mapas `palabra → definición` o bancos de
  términos con formato Yomitan.
- **CSV/TSV** con o sin cabecera y **texto plano** con líneas
  `término: definición` o `término - definición`.
- Archivos `.json`, `.csv`, `.tsv` o `.txt` empaquetados en un `.zip`.

Los diccionarios se guardan localmente en IndexedDB (`kreader-dictionaries`) y
se consultan todos los activos a la vez, con prioridad para coincidencias
exactas, sin acentos y por prefijo. Desde el panel se pueden activar,
desactivar o eliminar; las definiciones se convierten a texto seguro y nunca se
inyecta HTML o CSS procedente del diccionario. La descompresión ZIP/gzip usa
`fflate`.

## Lectura en voz alta (TTS)

El botón del **altavoz** de la barra abre el panel de lectura en voz alta.
Lee la selección activa si existe o, en caso contrario, la página actual del
PDF o la sección visible del EPUB, dividiendo el texto en frases o párrafos
breves para sintetizar y reproducir en cola con precarga del siguiente
fragmento.

- **Motor principal:** Piper como modelo de voz y sherpa-onnx WebAssembly para
  la inferencia, ejecutados en un Web Worker fuera del hilo de interfaz. Las
  voces latinas se fonemizan con `piper-phonemize` (espeak-ng) en WASM; las
  voces japonesas usan bajo demanda un fonemizador OpenJTalk WASM
  (`@yomiscript/ja-accent`) con diccionario japonés (`receptron/yomiscript-ja-dict`).
  Todo ocurre en el navegador, sin servidor TTS ni envío del texto a terceros.
- **Carga bajo demanda:** el catálogo incluye voces en español de España
  (David, CarlFM rápida), español de México (Ald), inglés (LibriTTS-R), alemán
  (Thorsten), francés (Siwis) y japonés (Hi Fi Captain, Kokoro). Al elegir una
  voz solo se descarga la del idioma/voz seleccionada (`model.onnx` y
  `tokens.txt`) y se guarda en Cache Storage (`kreader-tts-voices-v1`) para
  reutilizarla sin conexión. Los modelos japoneses se obtienen de
  `rhasspy/piper-voices` y el script de preparación les añade la metadata ONNX
  que sherpa-onnx necesita. El runtime WASM (`public/tts-runtime/`, incluido el
  fonemizador japonés en `public/tts-runtime/ja/`) se prepara con
  `npm run prepare:tts-assets` y se cachea mediante el Service Worker
  existente; `/tts-models/` no se precachea. Ese comando no descarga voces
  nuevas por defecto: solo regenera las que ya existan en `public/tts-models/`
  (para añadir otras, usa `--all-voices` o `--voice=<id>`).
- **Controles:** reproducir, pausar, continuar, detener, idioma, voz, motor
  (automático, Piper local o voz del sistema), velocidad (0,5×–2,0×) y
  descarga/eliminación explícita de la voz en caché. Las preferencias se
  guardan en `localStorage`.
- **Respaldo ligero:** con el motor en modo automático, si Piper/WASM no está
  disponible o falla, se usa `SpeechSynthesis` con la mejor voz del sistema
  para el idioma seleccionado. También se puede elegir la voz del sistema
  manualmente, sin descargas.
- **Licencias de voces:** cada entrada del catálogo (`features/tts/ttsCatalog.js`)
  documenta su licencia y dataset; consulta `THIRD_PARTY_NOTICES.md` antes de
  distribuir una voz nueva.

## OCR local (PaddleOCR PP-OCRv5)

El OCR es **explícito**: se pulsa el botón **OCR** de la barra de herramientas para
reconstruir la página visible y la siguiente. A partir de ahí, al avanzar de página
se reconoce de forma anticipada la página subsiguiente en segundo plano para que
el texto esté listo cuando se muestre. Antes de pulsar OCR no se ejecuta ningún
reconocimiento automático.

- Motor: `@paddleocr/paddleocr-js` con PP-OCRv5 (detección `PP-OCRv5_mobile_det`,
  reconocimiento `PP-OCRv5_mobile_rec`) ejecutado en Web Worker con
  ONNX Runtime Web 1.24.3 en backend WASM SIMD.
- Los modelos y módulos WASM se preparan localmente y se sirven desde la propia
  aplicación (`public/ocr-models/`, `public/ocr-runtime/`). El PDF nunca sale del
  navegador. Un Service Worker (`public/ocr-sw.js`) guarda estos recursos en caché
  persistente tras la primera descarga, por lo que las siguientes ejecuciones no
  vuelven a bajarlos.
- Preprocesa la imagen a escala de grises y umbral binario antes de reconocer.
- Filtra líneas por geometría válida (4+ puntos) y las coloca con sus polígonos
  convertidos a coordenadas PDF, manteniéndose al cambiar el zoom o la rotación.
- La capa reconstruida es transparente y seleccionable, igual que la capa nativa
  de PDF.js: no tapa ni modifica visualmente la página. Si no hay líneas válidas,
  conserva intacta la capa original. El idioma de reconocimiento (japonés, chino,
  inglés y alfabetos latinos) solo aparece en la barra mientras se ejecuta el OCR
  iniciado explícitamente.

## Recursos PDF.js

El worker, los CMaps y las fuentes estándar se sirven desde `public/pdfjs/`. Las
rutas relativas permiten desplegar en GitHub Pages bajo `/Kreader/`.

## Licencia

Kreader permanece bajo GPL-3.0-or-later. Para usos propietarios del proyecto,
consulta `COMMERCIAL_LICENCE`.

## Publicar en GitHub Pages

El workflow `.github/workflows/ci.yml` publica automáticamente cada push a `main`.
Antes de compilar, descarga los modelos PP-OCRv5 y copia los módulos WASM de
ONNX Runtime a `public/`, y prepara el runtime Piper/sherpa-onnx y el
diccionario del fonemizador japonés en `public/tts-runtime/ja/`, para que el
OCR y la lectura en voz alta funcionen sin backend. Las voces de
`public/tts-models/` se descargan en el navegador bajo demanda (el workflow no
las descarga por defecto). Estos archivos se generan durante el despliegue
y no necesitan guardarse en Git.

En GitHub, abre **Settings → Pages** y configura **Build and deployment →
Source: Deploy from a branch → Branch: `gh-pages` → Folder: `/ (root)`**.
Guarda los cambios. Después sube los cambios a `main`; en **Actions** podrás
verificar el workflow `CI / CD Pipeline`. Al terminar, el sitio estará en
`https://<usuario>.github.io/<repositorio>/`.

La primera compilación de despliegue descarga los modelos ONNX y puede tardar
más que una compilación normal. El reconocimiento sigue ejecutándose en el
navegador del usuario.
