// Runs on the UI thread too, hence the 'worklet' lines.

export type PageBox = { top: number; height: number };

/** Pages stacked top to bottom, all as wide as `width`, with `gap` around each one. */
export function stackPages(
  pages: readonly { width: number; height: number }[],
  width: number,
  gap: number,
): { boxes: PageBox[]; total: number } {
  let top = gap;
  const boxes = pages.map((p) => {
    const box = { top, height: (width * p.height) / p.width };
    top += box.height + gap;
    return box;
  });
  return { boxes, total: top };
}

/** Index of the page at the middle of the screen; the last one once scrolled to the end. */
export function pageAt(
  boxes: readonly PageBox[],
  offset: number,
  viewport: number,
  total: number,
): number {
  'worklet';
  if (offset <= 0) return 0;
  if (offset + viewport >= total - 1) return Math.max(0, boxes.length - 1);
  const middle = offset + viewport / 2;
  for (let i = boxes.length - 1; i > 0; i--) {
    if (boxes[i]!.top <= middle) return i;
  }
  return 0;
}

export function clamp(value: number, min: number, max: number): number {
  'worklet';
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/**
 * Where to move so the point of the document under a finger stays there at a new scale.
 * The document is scaled from its top-left corner; `x` is a screen shift, `y` a scroll offset.
 */
export function anchoredPosition(
  point: { x: number; y: number },
  finger: { x: number; y: number },
  scale: number,
  view: { width: number; height: number },
  total: number,
): { x: number; y: number } {
  'worklet';
  return {
    x: clamp(finger.x - point.x * scale, -(scale - 1) * view.width, 0),
    y: clamp(point.y - finger.y / scale, 0, total - view.height / scale),
  };
}
