/**
 * Utilidades de tokens y metadata_props ONNX para el script de preparación
 * de recursos TTS.
 */

export function tokensFromPhonemeIdMap(configJson) {
  const map = configJson?.phoneme_id_map;
  if (!map || typeof map !== "object") {
    throw new Error("El archivo de configuración no contiene phoneme_id_map.");
  }
  const entries = [];
  for (const [token, value] of Object.entries(map)) {
    // El frontal Piper de sherpa-onnx lee un símbolo (codepoint) por línea;
    // las entradas multi-carácter de phoneme_id_map (p. ej. diptongos) no
    // pertenecen a tokens.txt y hacen abortar la carga del modelo.
    if (Array.from(token).length !== 1) continue;
    const id = Array.isArray(value) ? Number(value[0]) : Number(value);
    if (!Number.isInteger(id) || id < 0) continue;
    entries.push({ token, id });
  }
  entries.sort((a, b) => a.id - b.id);
  return entries.map((entry) => `${entry.token} ${entry.id}`).join("\n") + "\n";
}

function encodeVarint(value) {
  let remaining = Number(value);
  if (!Number.isFinite(remaining) || remaining < 0) {
    throw new Error(`Varint no válido: ${value}`);
  }
  const bytes = [];
  do {
    let byte = remaining % 128;
    remaining = Math.floor(remaining / 128);
    if (remaining > 0) byte |= 0x80;
    bytes.push(byte);
  } while (remaining > 0);
  return Uint8Array.from(bytes);
}

function readVarint(bytes, start) {
  let result = 0;
  let multiplier = 1;
  let offset = start;
  while (offset < bytes.length) {
    const byte = bytes[offset];
    offset += 1;
    result += (byte & 0x7f) * multiplier;
    if ((byte & 0x80) === 0) return { value: result, next: offset };
    multiplier *= 128;
    if (multiplier > 2 ** 56) break;
  }
  throw new Error("Protobuf ONNX truncado: varint incompleto.");
}

function concatBytes(parts) {
  let total = 0;
  for (const part of parts) total += part.byteLength;
  const result = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.byteLength;
  }
  return result;
}

function encodeMetadataEntry(key, value) {
  const encoder = new TextEncoder();
  const keyBytes = encoder.encode(String(key));
  const valueBytes = encoder.encode(String(value));
  const body = concatBytes([
    encodeVarint((1 << 3) | 2),
    encodeVarint(keyBytes.byteLength),
    keyBytes,
    encodeVarint((2 << 3) | 2),
    encodeVarint(valueBytes.byteLength),
    valueBytes,
  ]);
  return concatBytes([encodeVarint((14 << 3) | 2), encodeVarint(body.byteLength), body]);
}

function decodeMetadataEntry(bytes) {
  const decoder = new TextDecoder("utf-8");
  let key = "";
  let value = "";
  let offset = 0;
  while (offset < bytes.length) {
    const tag = readVarint(bytes, offset);
    offset = tag.next;
    const field = Math.floor(tag.value / 8);
    const wire = tag.value & 7;
    if (wire === 2) {
      const len = readVarint(bytes, offset);
      const end = len.next + len.value;
      if (end > bytes.length) throw new Error("Protobuf ONNX truncado en metadata_props.");
      const text = decoder.decode(bytes.subarray(len.next, end));
      if (field === 1) key = text;
      else if (field === 2) value = text;
      offset = end;
    } else if (wire === 0) {
      offset = readVarint(bytes, offset).next;
    } else if (wire === 1) {
      offset += 8;
    } else if (wire === 5) {
      offset += 4;
    } else {
      throw new Error(`Wire type no soportado en metadata_props: ${wire}`);
    }
  }
  return { key, value };
}

function parseOnnxModelMetadata(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const preserved = [];
  const metadata = {};
  let offset = 0;
  while (offset < bytes.length) {
    const fieldStart = offset;
    const tag = readVarint(bytes, offset);
    offset = tag.next;
    const field = Math.floor(tag.value / 8);
    const wire = tag.value & 7;
    if (wire === 0) {
      offset = readVarint(bytes, offset).next;
    } else if (wire === 1) {
      offset += 8;
    } else if (wire === 2) {
      const len = readVarint(bytes, offset);
      const dataStart = len.next;
      const dataEnd = dataStart + len.value;
      if (dataEnd > bytes.length) throw new Error("Protobuf ONNX truncado.");
      if (field === 14) {
        const entry = decodeMetadataEntry(bytes.subarray(dataStart, dataEnd));
        if (entry.key) metadata[entry.key] = entry.value;
      }
      offset = dataEnd;
    } else if (wire === 5) {
      offset += 4;
    } else {
      throw new Error(`Wire type de protobuf no soportado: ${wire}`);
    }
    if (offset > bytes.length) throw new Error("Protobuf ONNX truncado.");
    if (field !== 14) preserved.push(bytes.subarray(fieldStart, offset));
  }
  return { preserved, metadata };
}

export function readOnnxMetadata(input) {
  return { ...parseOnnxModelMetadata(input).metadata };
}

/**
 * Añade/actualiza `metadata_props` (campo 14 de ModelProto) sin tocar el grafo
 * ONNX. Los modelos Piper de HuggingFace no traen la metadata que sherpa-onnx
 * exige (`sample_rate`, `n_speakers`, `language`, `comment=piper`).
 */
export function injectOnnxMetadata(input, metadata) {
  const { preserved, metadata: existing } = parseOnnxModelMetadata(input);
  const merged = new Map(Object.entries(existing));
  for (const [key, value] of Object.entries(metadata || {})) {
    if (value === undefined || value === null) continue;
    merged.set(String(key), String(value));
  }
  const chunks = [...preserved];
  for (const [key, value] of merged) {
    chunks.push(encodeMetadataEntry(key, value));
  }
  return concatBytes(chunks);
}

