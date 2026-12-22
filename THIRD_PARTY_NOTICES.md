# Third-party notices

## PaddleOCR JavaScript SDK

Kreader integrates `@paddleocr/paddleocr-js` 0.4.2, copyright PaddlePaddle Authors,
licensed under Apache License 2.0. The SDK is loaded only when the user invokes
OCR. Inference is performed locally in a browser worker using ONNX Runtime Web.

Source: https://github.com/PaddlePaddle/PaddleOCR/tree/main/paddleocr-js
License: https://github.com/PaddlePaddle/PaddleOCR/blob/main/LICENSE

## PP-OCRv5 ONNX model weights

The following ONNX model weights are downloaded from `monkt/paddleocr-onnx` and
packaged as local, uncompressed TAR archives during `npm run dev` / `npm run build`:

- `detection/v5/det.onnx` — PP-OCRv5 text detector.
- `languages/latin/rec.onnx` — multilingual Latin-script recognizer (Spanish,
  English, Portuguese, French, German, Italian and other Latin-script languages).

The model repository declares Apache License 2.0:
https://huggingface.co/monkt/paddleocr-onnx

The matching model configuration files are fetched from the official
PaddlePaddle PP-OCRv5 model repositories:

- https://huggingface.co/PaddlePaddle/PP-OCRv5_server_det_onnx
- https://huggingface.co/PaddlePaddle/latin_PP-OCRv5_mobile_rec

## fflate

Kreader uses `fflate` (MIT), copyright Arjun Barrett, to decompress ZIP archives
and gzip data for Yomitan and StarDict dictionaries in the browser.

Source: https://github.com/101arrowz/fflate
License: `THIRD_PARTY_LICENSES/MIT-fflate.txt`

## ONNX Runtime Web and OpenCV.js

The PaddleOCR SDK depends on `onnxruntime-web` (MIT) and `@techstark/opencv-js`
(Apache-2.0), and its other dependencies retain their upstream licenses. The
ONNX Runtime Web `.wasm` binaries are copied into `public/ocr-runtime/` during
model preparation so the browser does not need to contact a third-party CDN at
runtime.

A copy of the Apache License 2.0 is included at `THIRD_PARTY_LICENSES/Apache-2.0.txt`.

## sherpa-onnx WebAssembly TTS runtime

Kreader runs text-to-speech locally with the official sherpa-onnx WebAssembly
runtime version 2.0.4 (`sherpa-onnx-wasm-main-tts.js/.wasm`,
`sherpa-onnx-tts.js`), downloaded during `npm run prepare:tts-assets` into
`public/tts-runtime/`. sherpa-onnx is copyright the sherpa-onnx authors and is
licensed under Apache License 2.0.

Source: https://github.com/k2-fsa/sherpa-onnx
License: https://github.com/k2-fsa/sherpa-onnx/blob/master/LICENSE
License copy: `THIRD_PARTY_LICENSES/Apache-2.0.txt`

The preparation script removes the preloaded example-model `.data` block from
the Emscripten glue script; voice files are loaded on demand instead.

## piper-phonemize and espeak-ng data

Phonemization uses the `piper-phonemize` WASM build bundled with the sherpa-onnx
runtime (version 1.6.1, from
https://github.com/csukuangfj/piper-phonemize/releases/tag/wasm). It embeds
espeak-ng and its `espeak-ng-data` files. `piper-phonemize` and espeak-ng are
distributed under GNU General Public License v3.0; Kreader itself is licensed
under GPL-3.0-or-later, so they are compatible.

Source: https://github.com/csukuangfj/piper-phonemize
espeak-ng: https://github.com/espeak-ng/espeak-ng
License copy: `THIRD_PARTY_LICENSES/GPL-3.0-piper-phonemize.txt`

## Piper voice models

The voices are int8 Piper models downloaded during `npm run prepare:tts-assets`
from the `tts-models` release of
https://github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models and stored under
`public/tts-models/`. They are not committed to Git; the browser downloads only
the voice selected by the user. Each model archive includes `MODEL_CARD` with
its upstream attribution. The catalog in `features/tts/ttsCatalog.js` lists the
license of every voice:

- `es-ES-davefx-medium` (NabuCasa voice-datasets) — CC0 1.0,
  https://creativecommons.org/publicdomain/zero/1.0/
- `es-ES-carlfm-x-low` (carlfm01/my-speech-datasets) — public domain,
  https://github.com/carlfm01/my-speech-datasets
- `es-MX-ald-medium` (Ald Mexican Spanish speech dataset) — Unlicense,
  https://unlicense.org/
- `en-US-libritts-r-medium` (LibriTTS-R, OpenSLR 141) — CC BY 4.0,
  https://creativecommons.org/licenses/by/4.0/
- `de-DE-thorsten-medium` (Thorsten-Voice) — CC0 1.0,
  https://creativecommons.org/publicdomain/zero/1.0/
- `fr-FR-siwis-medium` (SIWIS French Speech Synthesis Database) — CC BY 4.0,
  https://creativecommons.org/licenses/by/4.0/

Review the license and MODEL_CARD of any new Piper voice before adding it to the
catalog or distributing it.
