# Contribución a Kreader

Guía para colaborar en el proyecto Kreader: estándares de código, flujo de trabajo, pruebas y cómo enviar cambios.

## 1. Primeros pasos

### Requisitos

- Node.js >= 20 (recomendado v26)
- bun (gestor de paquetes recomendado)

### Instalación

```bash
git clone https://github.com/El-Gabo-45/Kreader.git
cd Kreader
bun install
```

### Scripts disponibles

| Comando                 | Propósito                                      |
| ----------------------- | ---------------------------------------------- |
| `bun run dev`           | Servidor de desarrollo con recarga en caliente |
| `bun run build`         | Compilación de producción a `dist/`            |
| `bun run test`          | Ejecutar suite de pruebas                      |
| `bun run test:coverage` | Pruebas con cobertura                          |
| `bun run check`         | Lint (ESLint) + formato (Prettier)             |
| `bun run check --fix`   | Auto-corregir formato                          |
| `bun run lint`          | Solo ESLint                                    |
| `bun run format`        | Solo Prettier                                  |

## 2. Estándares de código

### JavaScript / Módulos ES

- Usar `export` / `import` (módulos ES nativos).
- No usar `var`; usar `const` y `let`.
- Usar punto y coma al final de las sentencias.
- Comillas dobles para cadenas.
- 2 espacios de indentación (no tabs).
- Nombres de variables y funciones en `camelCase`.
- Nombres de archivos en `kebab-case`.
- No añadir comentarios salvo cuando sea estrictamente necesario (regla del proyecto: sin comentarios a menos que se solicite).

### CSS

- Metodología BEM: `bloque__elemento--modificador`.
- Usar variables CSS definidas en `styles/core/variables.css`.
- No usar `!important` salvo excepciones justificadas.
- Clasificar estilos por dominio en `styles/components/`.

### Archivos de configuración

- Prettier: configurado en el proyecto (configuración implícita de vite-plus).
- ESLint: configurado en `vite.config.js` / `vitest.config.js` con reglas de vite-plus.

## 3. Flujo de trabajo

### Rama principal

- `main` es la rama de producción estable.
- No hacer push directo a `main` sin revisión.

### Crear una rama para una característica

```bash
git checkout -b feature/nombre-descriptivo
```

### Antes de enviar cambios

1. Ejecutar `bun run check --fix` para corregir formato y lint.
2. Ejecutar `bun run test` para verificar que todas las pruebas pasan.
3. Ejecutar `bun run build` para verificar que la compilación funciona.

### Mensajes de commit

Usar mensajes concisos en español o inglés, en imperativo:

```
feat: añadir soporte para japonés en OCR
fix: corregir fuga de memoria en TTS worker
docs: actualizar referencia de módulos
style: aplicar prettier a archivos de PDF
test: añadir pruebas para diccionario StarDict
```

## 4. Estructura de pruebas

### Ubicación

Todas las pruebas están en `tests/`:

| Directorio           | Contenido                                                |
| -------------------- | -------------------------------------------------------- |
| `tests/features/`    | Pruebas por dominio (pdf, tts, dictionary, etc.)         |
| `tests/shared/`      | Pruebas de código compartido (state, storage, i18n, dom) |
| `tests/integration/` | Pruebas de integración entre dominios                    |
| `tests/edge-cases/`  | Casos límite y fuzzing                                   |
| `tests/scripts/`     | Pruebas de scripts de preparación                        |
| `tests/ui/`          | Pruebas de marcado HTML                                  |

### Escribir una prueba

Usar Vitest con `describe` / `it` / `expect`:

```js
import { describe, it, expect } from "vite-plus/test";
import { miFuncion } from "../../../features/miDominio/miModulo.js";

describe("miModulo", () => {
  it("hace algo esperado", () => {
    const resultado = miFuncion(entrada);
    expect(resultado).toBe(valorEsperado);
  });
});
```

### Ejecutar pruebas

```bash
# Todas las pruebas
bun run test

# Un archivo específico
bun run test tests/features/pdf/ocr.test.js

# Con cobertura
bun run test:coverage
```

## 5. Añadir una nueva voz TTS

1. Añadir la entrada en `features/tts/ttsCatalog.js` siguiendo el esquema `TtsVoice`.
2. Documentar licencia y dataset (consultar `THIRD_PARTY_NOTICES.md`).
3. Añadir pruebas en `tests/features/tts/ttsModel.test.js` si es necesario.
4. El modelo se descarga bajo demanda en el navegador; no se incluye en el repositorio.

## 6. Añadir un nuevo parser de diccionario

1. Crear el parser en `features/dictionary/` siguiendo el patrón de `yomitanParser.js` o `stardictParser.js`.
2. Exportar una función que reciba el contenido y devuelva entradas normalizadas.
3. Registrar el parser en `dictionaryParser.js` si es necesario.
4. Añadir pruebas en `tests/features/dictionary/`.

## 7. Despliegue

El despliegue se hace en GitHub Pages mediante el workflow `.github/workflows/ci.yml`. Ver `DEPLOYMENT.md` para detalles.

## 8. Licencia

Kreader está bajo GPL-3.0-or-later. Las contribuciones se asumen bajo la misma licencia. Las voces de terceros tienen sus propias licencias documentadas en `features/tts/ttsCatalog.js`.

## 9. Contacto

Para dudas o propuestas, abrir un issue en el repositorio de GitHub.
