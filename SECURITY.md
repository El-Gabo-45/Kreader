# Seguridad de contenido y documentos

## EPUB

Los EPUB son archivos no confiables: pueden contener XHTML, JavaScript, CSS y
recursos remotos. foliate-js puede crear iframes con la combinación
`allow-same-origin allow-scripts`. Es una combinación privilegiada: si un
documento conserva el mismo origen y ejecuta código, el aislamiento es más
débil y debe tratarse como una superficie de riesgo explícita.

En el estado actual del proyecto, `shared/dom/iframeSandboxFix.js` es un
no-op de compatibilidad: `restrictFoliateSandbox()` conserva el valor recibido
y `installIframeSandboxFix()` devuelve `false`. No debe considerarse una
frontera de seguridad ni afirmarse que deshabilita JavaScript de los capítulos.
La política real del atributo `sandbox` de los iframes Foliate se deja intacta
por diseño en esta revisión. Cualquier cambio futuro de aislamiento EPUB debe
validarse contra la paginación, búsqueda, anotaciones, TTS y miniaturas en los
navegadores soportados; no se debe sustituir por una intercepción global del
prototipo de `HTMLIFrameElement`.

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

## Vistas previas EPUB

`features/navigation/epubPreview.js` procesa el HTML no confiable antes de
escribirlo en el documento de miniatura. El filtrado elimina elementos activos
(`script`, `iframe`, SVG, formularios, multimedia, etc.), atributos de eventos,
`style`, `srcdoc` y URLs con protocolos ejecutables. Solo conserva hojas de
estilo `blob:` y recursos de imagen `blob:` o `data:` raster. La propia vista
previa añade una CSP local que bloquea conexiones y recursos externos. Esta
protección se limita al HTML de miniatura; no modifica el atributo `sandbox`
de los iframes ni la CSP principal de `index.html`. Si el filtrado falla, se
omite la miniatura en lugar de devolver el HTML original.

## Cargas simultáneas y publicación del documento

`createLatestRequestController()` implementa la política de última solicitud:
una apertura nueva aborta la señal de la anterior y una respuesta obsoleta no
puede convertirse en el documento activo. PDF.js recibe la señal y su
`LoadingTask` se destruye al cancelar.

PDF y EPUB se preparan en superficies separadas mientras el documento actual
permanece montado. El PDF se publica después de renderizar su primera página;
el EPUB se publica después de inicializar Foliate. La sustitución visual se
realiza en una única tarea síncrona y el renderer anterior se libera después
del commit. Una carga fallida conserva el documento que ya estaba visible.

## Verificación manual recomendada

La suite jsdom valida el filtrado de miniaturas, CSP, cancelación de PDF.js y
el orden de las solicitudes. Antes de publicar, probar también en Chromium,
Firefox y Safari/WebKit:

1. Abrir un EPUB legítimo con imágenes, fuentes, CSS y anotaciones.
2. Abrir un EPUB de prueba con scripts inline, scripts externos y atributos
   `on*`; comprobar que no se ejecutan y que la lectura sigue funcionando.
3. Abrir PDF A y cambiar rápidamente a PDF B; A no debe reaparecer ni dejar
   tareas activas.
4. Cambiar rápidamente entre EPUB y PDF y confirmar que el contenedor conserva
   únicamente el último documento solicitado.
5. Probar TTS, OCR y catálogos OPDS bajo la CSP activa.
