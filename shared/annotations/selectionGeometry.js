/**
 * Calcula el rectángulo de una Range en coordenadas del viewport superior.
 * Para selecciones dentro de iframes (EPUB) suma la posición del frame.
 */
export function getRangeViewportRect(range, doc = null) {
  if (!range) return null;
  const rects = collectRangeRects(range);
  if (rects.length === 0) return null;

  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const rect of rects) {
    const rectLeft = Number(rect.left) || 0;
    const rectTop = Number(rect.top) || 0;
    const rectRight = Number.isFinite(Number(rect.right))
      ? Number(rect.right)
      : rectLeft + (Number(rect.width) || 0);
    const rectBottom = Number.isFinite(Number(rect.bottom))
      ? Number(rect.bottom)
      : rectTop + (Number(rect.height) || 0);
    left = Math.min(left, rectLeft);
    top = Math.min(top, rectTop);
    right = Math.max(right, rectRight);
    bottom = Math.max(bottom, rectBottom);
  }
  if (!Number.isFinite(left) || !Number.isFinite(top)) return null;

  const offset = getFrameOffset(doc);
  return {
    left: left + offset.x,
    top: top + offset.y,
    right: right + offset.x,
    bottom: bottom + offset.y,
    width: right - left,
    height: bottom - top,
  };
}

function collectRangeRects(range) {
  const rects = [];
  try {
    const list = range.getClientRects?.();
    if (list) {
      for (const rect of list) {
        if (rect && ((Number(rect.width) || 0) > 0 || (Number(rect.height) || 0) > 0)) {
          rects.push(rect);
        }
      }
    }
  } catch {
    // Algunos motores no implementan getClientRects en Range.
  }

  if (rects.length > 0) return rects;

  try {
    const rect = range.getBoundingClientRect?.();
    if (rect) rects.push(rect);
  } catch {
    // Ignorar: se intenta con getClientRects como último recurso.
  }

  if (rects.length > 0) return rects;

  try {
    const list = range.getClientRects?.();
    if (list) {
      for (const rect of list) {
        if (rect) rects.push(rect);
      }
    }
  } catch {
    // Sin rectángulos disponibles.
  }
  return rects;
}

function getFrameOffset(doc) {
  let x = 0;
  let y = 0;
  if (!doc) return { x, y };

  let currentDoc = doc;
  for (let depth = 0; depth < 4 && currentDoc; depth++) {
    let frame = null;
    try {
      frame = currentDoc.defaultView?.frameElement ?? null;
    } catch {
      frame = null;
    }
    if (!frame) break;
    const frameRect = frame.getBoundingClientRect?.();
    if (frameRect) {
      x += (Number(frameRect.left) || 0) + (frame.clientLeft || 0);
      y += (Number(frameRect.top) || 0) + (frame.clientTop || 0);
    }
    currentDoc = frame.ownerDocument;
  }
  return { x, y };
}
