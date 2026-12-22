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
