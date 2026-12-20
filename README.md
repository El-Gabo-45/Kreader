# Kreader

Lector PDF web creado con JavaScript y PDF.js. Incluye selección y búsqueda de
texto, anotaciones, zoom, rotación, vista continua y recuperación mediante OCR.

## Ejecutar en local

Requisitos: Node.js 20 o superior y npm.

```bash
npm ci
npm run dev
```

Abre la URL de Vite+ y selecciona un PDF. Para preparar una compilación de
producción:

```bash
npm run build
npm run preview
```

## Texto dañado y OCR

PDF.js crea la capa de texto a partir de las fuentes y los mapas `ToUnicode`
del documento. Cuando esos mapas están dañados, la página puede verse normal,
pero al seleccionar o copiar aparecen caracteres extraños.

Kreader intenta reconstruir las páginas con texto vacío o claramente corrupto
usando Tesseract.js:

- La reparación automática se ejecuta en segundo plano y no bloquea el lector.
- El botón **OCR** permite forzar el reconocimiento de la página visible.
- Se puede elegir español + inglés, español, inglés, portugués, francés,
  alemán, italiano, japonés, chino simplificado, coreano o ruso.
- El primer uso descarga Tesseract.js, su motor WebAssembly y los datos del
  idioma. Se necesita conexión a Internet y acceso a jsDelivr / tessdata.
- El worker OCR se reutiliza entre páginas con los mismos idiomas.
- Las cajas se guardan en coordenadas del PDF, así se mantienen alineadas al
  cambiar el zoom o la rotación.
- El texto reconstruido es seleccionable y sirve para copiar / buscar.

El OCR corrige la capa de texto, no los píxeles dibujados por el PDF original.
Si la página ya muestra glifos incorrectos o cuadros, la fuente incrustada puede
estar dañada. En ese caso se recupera el texto, pero arreglar visualmente la
página exigiría reconstruir o rasterizar el documento.

## Recursos PDF.js

La API y el worker incluido en `public/pdfjs` son PDF.js 3.11.174. Los CMaps y
las fuentes estándar también se sirven desde `public/pdfjs`. Las rutas relativas
permiten desplegar en GitHub Pages bajo `/Kreader/`.

## Licencia

El proyecto tiene licencia dual: GPL-3.0 para el uso abierto bajo sus condiciones
y una licencia comercial para usos propietarios. Consulta `LICENCE` y
`COMMERCIAL_LICENCE`.
