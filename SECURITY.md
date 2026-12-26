# Seguridad de contenido y documentos

## EPUB

Los EPUB son archivos no confiables: pueden contener XHTML, JavaScript, CSS y
recursos remotos. foliate-js asigna a sus iframes la combinación
`allow-same-origin allow-scripts`, que no debe conservarse: ambos permisos
juntos pueden permitir que un documento del mismo origen escape de su sandbox.

`shared/dom/iframeSandboxFix.js` sustituye esa combinación por
`sandbox="allow-same-origin"` (sin `allow-scripts`). Esto mantiene el acceso
al DOM del capítulo que Kreader necesita para paginar, buscar y anotar, pero
impide que el JavaScript incluido en el EPUB se ejecute. La intercepción se
limita a atributos `sandbox` que contienen ambos permisos; los demás iframes no
se alteran. La inicialización EPUB falla de forma cerrada si no puede instalarse
esta protección.

La CSP de `index.html` agrega defensa en profundidad:

- No habilita `unsafe-inline`; bloquea scripts inline y atributos manejadores
  como `onload`/`onclick`.
- No declara `blob:` ni `data:` como orígenes de scripts.
- Permite scripts de la propia aplicación (`'self'`).
- Conserva `unsafe-eval` y `wasm-unsafe-eval` por el runtime TTS/WASM actual.
  `unsafe-eval` es una excepción relevante: permite `eval`/`new Function` en
  scripts que ya hayan podido ejecutarse, por lo que debe eliminarse cuando el
  runtime TTS pueda utilizar artefactos precompilados sin evaluación dinámica.
- Restringe workers, conexiones, imágenes, medios y marcos a los orígenes que
  utiliza la aplicación. `connect-src` permite HTTP/HTTPS porque los catálogos
  OPDS son configurables por el usuario.

La política está en una etiqueta `meta` para que también funcione en el
alojamiento estático actual (GitHub Pages). Meta-CSP no puede expresar todas
las directivas disponibles como encabezado HTTP, en particular
`frame-ancestors`. Si el alojamiento cambia a uno que permita configurar
encabezados, debe enviarse además la misma política como encabezado HTTP y
agregar `frame-ancestors 'none'` (o la política de embedding que el producto
necesite). No sustituir `script-src` por `unsafe-inline` ni agregar `blob:` o
`data:` como origen de scripts para resolver errores de carga.

## Cargas simultáneas

`createLatestRequestController()` implementa la política de última solicitud:
una apertura nueva aborta la señal de la apertura anterior, y una respuesta
obsoleta no puede convertirse en el documento activo. PDF.js recibe esa señal
y su `LoadingTask` se destruye al cancelar. El renderer EPUB antiguo elimina
solamente su propio nodo y nunca vacía el contenedor que ya puede pertenecer a
una apertura más reciente.

## Verificación manual recomendada

La suite jsdom valida la política de sandbox, CSP, cancelación de PDF.js y el
orden de las solicitudes. Antes de publicar, probar también en Chromium,
Firefox y Safari/WebKit:

1. Abrir un EPUB legítimo con imágenes, fuentes, CSS y anotaciones.
2. Abrir un EPUB de prueba con scripts inline, scripts externos y atributos
   `on*`; comprobar que no se ejecutan y que la lectura sigue funcionando.
3. Abrir PDF A y cambiar rápidamente a PDF B; A no debe reaparecer ni dejar
   tareas activas.
4. Cambiar rápidamente entre EPUB y PDF y confirmar que el contenedor conserva
   únicamente el último documento solicitado.
5. Probar TTS, OCR y catálogos OPDS bajo la CSP activa.
