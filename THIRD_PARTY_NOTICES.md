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

## Japanese phonemizer (OpenJTalk WASM) and dictionary

Japanese Piper voices are phonemized in the browser with OpenJTalk
full-context labels produced by `@yomiscript/ja-accent` 0.1.8
(`frontend.js` / `frontend_bg.wasm`, Apache-2.0, from
https://www.npmjs.com/package/@yomiscript/ja-accent), using the Japanese
dictionary `receptron/yomiscript-ja-dict` (jpreprocess 0.15.0 files
`metadata.json`, `char_def.bin`, `matrix.mtx`, `dict.da`, `dict.vals`,
`dict.wordsidx`, `dict.words` and `unk.bin`, downloaded gzip-compressed from
https://huggingface.co/receptron/yomiscript-ja-dict) during
`npm run prepare:tts-assets` into `public/tts-runtime/ja/`. The dictionary
derives from NAIST-jdic, UniDic, Open JTalk and Lindera, whose copyright and
licence notices are reproduced in `THIRD_PARTY_LICENSES/yomiscript-ja-dict-NOTICE.txt`.
The `@yomiscript/ja-accent` NOTICE, including the BSD-3-Clause notices for
jpreprocess and the other Rust crates included in its WASM build, is in
`THIRD_PARTY_LICENSES/yomiscript-ja-accent-NOTICE.txt`.
Apache-2.0 license copy: `THIRD_PARTY_LICENSES/Apache-2.0.txt`.

## Piper voice models

The voices are Piper models stored under `public/tts-models/`. They can be
prepared during `npm run prepare:tts-assets` from the `tts-models` release of
https://github.com/k2-fsa/sherpa-onnx/releases/tag/tts-models (or from
https://huggingface.co/rhasspy/piper-voices for Japanese voices) using
`--all-voices` or `--voice=<id>`; by default that command only refreshes
voices already present locally, so it does not download new models. The
prepared voices are not committed to Git; the browser downloads only the voice
selected by the user. Each model archive includes `MODEL_CARD` with its
upstream attribution. For HuggingFace voices, `prepare:tts-assets` generates
`tokens.txt` from the model's `phoneme_id_map` and injects the ONNX
`metadata_props` required by sherpa-onnx (`sample_rate`, `n_speakers`,
`language`, `comment=piper`, `model_type=vits`, `voice`). The catalog in
`features/tts/ttsCatalog.js` lists the license of every voice:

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
- `ja-JP-hi_fi_captain-medium` (Hi-Fi Captain, NICT; `ja_JP-hi_fi_captain-medium`
  from `rhasspy/piper-voices`) — CC BY-NC-SA 4.0,
  https://creativecommons.org/licenses/by-nc-sa/4.0/
- `ja-JP-kokoro-medium` (`ja_JP-kokoro-medium` from `rhasspy/piper-voices`) —
  MIT, https://huggingface.co/rhasspy/piper-voices/blob/main/LICENSE

Review the license and MODEL_CARD of any new Piper voice before adding it to the
catalog or distributing it.
