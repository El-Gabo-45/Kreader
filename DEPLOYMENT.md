# Despliegue de Kreader

Guía para desplegar Kreader en GitHub Pages y otros entornos de alojamiento estático.

## 1. Despliegue en GitHub Pages

### Requisitos previos

- Repositorio en GitHub.
- GitHub Pages habilitado en el repositorio.
- Permisos de escritura en Actions para el workflow.

### Configuración de GitHub Pages

1. Ir a **Settings → Pages** del repositorio.
2. En **Build and deployment → Source**, seleccionar **Deploy from a branch**.
3. Branch: `gh-pages` → Folder: `/ (root)`.
4. Guardar los cambios.

### Permisos de Actions (requerido)

Si el despliegue falla con error 403:

1. Ir a **Settings → Actions → General**.
2. En **Workflow permissions**, seleccionar **Read and write permissions**.
3. Guardar los cambios.

### Despliegue automático

El workflow `.github/workflows/ci.yml` se ejecuta en cada push a `main` y:

1. Instala dependencias (`bun install`).
2. Descarga modelos OCR (`prepare:ocr-models`).
3. Prepara recursos TTS (`prepare:tts-assets`).
4. Compila el proyecto (`bun run build`).
5. Ejecuta pruebas y lint (`bun run ci`).
6. Publica el contenido de `dist/` en la rama `gh-pages`.

### URL del sitio desplegado

```
https://<usuario>.github.io/<repositorio>/
```

### Notas importantes

- Los modelos OCR y el runtime TTS se generan durante el despliegue y no necesitan guardarse en Git.
- Las voces de `public/tts-models/` se descargan en el navegador bajo demanda (el workflow no las descarga por defecto).
- La primera compilación de despliegue puede tardar más debido a la descarga de modelos ONNX.
- No elimines la etiqueta CSP de `index.html`: es defensa en profundidad para los documentos y recursos cargados. Los iframes EPUB deben conservar `sandbox="allow-same-origin"` sin `allow-scripts`; revisa `SECURITY.md` antes de modificar la política o el adaptador de sandbox. La CSP conserva `unsafe-eval` por el runtime TTS/WASM actual.

## 2. Despliegue en otros entornos estáticos

Kreader es una aplicación de cliente estático (HTML + JS + CSS). Puede desplegarse en cualquier servicio de hosting estático:

- Netlify
- Vercel
- Firebase Hosting
- Cloudflare Pages
- GitLab Pages
- Surge.sh

### Pasos genéricos

```bash
# 1. Instalar dependencias
bun install

# 2. Preparar recursos OCR y TTS (opcional pero recomendado)
bun run prepare:ocr-models
bun run prepare:tts-assets

# 3. Compilar para producción
bun run build

# 4. Desplegar el contenido de dist/ en el servicio de hosting
```

### Configuración de rutas base

Si el sitio se despliega bajo una subruta (ej. `https://ejemplo.com/Kreader/`), configurar la ruta base en `vite.config.js`:

```js
export default defineConfig({
  base: "/Kreader/",
  // ...
});
```

Luego recompilar con `bun run build`.

## 3. Despliegue local (preview)

Para probar la compilación de producción localmente:

```bash
bun run build
bun run preview
```

El servidor de preview estará disponible en `http://localhost:4173/` (puerto por defecto de vite-plus).

## 4. Variables de entorno

Kreader no requiere variables de entorno para funcionar. Todos los recursos se resuelven mediante rutas relativas desde el origen de la aplicación.

## 5. Solución de problemas

| Problema                     | Causa probable                        | Solución                                                  |
| ---------------------------- | ------------------------------------- | --------------------------------------------------------- |
| Error 403 en GitHub Actions  | Permisos de workflow                  | Settings → Actions → General → Read and write permissions |
| OCR no funciona              | Modelos no descargados                | Ejecutar `bun run prepare:ocr-models`                     |
| TTS local no funciona        | Runtime no preparado                  | Ejecutar `bun run prepare:tts-assets`                     |
| Fuentes no cargan en subruta | Rutas absolutas en lugar de relativas | Usar `document.baseURI` para URLs de recursos             |
| Blanco al cargar             | Error de JavaScript                   | Revisar consola del navegador y logs de build             |

## 6. Estructura del despliegue

```
dist/
├── index.html
├── assets/              # JS y CSS compilados
├── pdfjs/               # PDF.js (copiado desde public/pdfjs/)
├── ocr-models/          # Modelos OCR (generados en despliegue)
├── ocr-runtime/         # ONNX Runtime WASM (generado en despliegue)
├── ocr-sw.js            # Service Worker OCR
├── tts-runtime/         # Runtime TTS (generado en despliegue)
└── tts-models/          # Voces Piper (descarga bajo demanda en navegador)
```

## 7. Licencia del despliegue

Kreader permanece bajo GPL-3.0-or-later. Para usos propietarios del proyecto desplegado, consultar `COMMERCIAL_LICENCE`.
