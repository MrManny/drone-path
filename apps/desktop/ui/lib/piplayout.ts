export interface PipRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PipContainerSize {
  width: number;
  height: number;
}

export type PipResizeHandle = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';

export const PIP_MIN_WIDTH = 220;
export const PIP_MIN_HEIGHT = 190;
export const PIP_DEFAULT_MIN_SIZE = 220;
export const PIP_DEFAULT_MAX_SIZE = 242;
export const PIP_DEFAULT_HEIGHT_RATIO = 0.36;
export const PIP_DEFAULT_MARGIN = 12;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function effectiveMinSize(container: PipContainerSize): { minWidth: number; minHeight: number } {
  const safeW = Math.max(0, Math.round(container.width));
  const safeH = Math.max(0, Math.round(container.height));
  return {
    minWidth: Math.min(PIP_MIN_WIDTH, safeW),
    minHeight: Math.min(PIP_MIN_HEIGHT, safeH),
  };
}

/** Clamps a PiP rectangle to the minimum usable size and the container bounds. */
export function clampPipRect(rect: PipRect, container: PipContainerSize): PipRect {
  const maxW = Math.max(0, Math.round(container.width));
  const maxH = Math.max(0, Math.round(container.height));
  const { minWidth, minHeight } = effectiveMinSize(container);
  const width = Math.round(clamp(rect.width, minWidth, maxW));
  const height = Math.round(clamp(rect.height, minHeight, maxH));
  const x = Math.round(clamp(rect.x, 0, Math.max(0, maxW - width)));
  const y = Math.round(clamp(rect.y, 0, Math.max(0, maxH - height)));
  return { x, y, width, height };
}

/** Computes the default bottom-right PiP rectangle for the container size. */
export function defaultPipRect(container: PipContainerSize): PipRect {
  const maxW = Math.max(0, Math.round(container.width));
  const maxH = Math.max(0, Math.round(container.height));
  const rawSize = Math.round(maxH * PIP_DEFAULT_HEIGHT_RATIO);
  const targetSize = clamp(rawSize, PIP_DEFAULT_MIN_SIZE, PIP_DEFAULT_MAX_SIZE);
  const availW = Math.max(Math.min(PIP_MIN_WIDTH, maxW), maxW - PIP_DEFAULT_MARGIN * 2);
  const availH = Math.max(Math.min(PIP_MIN_HEIGHT, maxH), maxH - PIP_DEFAULT_MARGIN * 2);
  const width = Math.min(targetSize, availW);
  const height = Math.min(targetSize, availH);
  return clampPipRect(
    {
      x: Math.max(0, maxW - width - PIP_DEFAULT_MARGIN),
      y: Math.max(0, maxH - height - PIP_DEFAULT_MARGIN),
      width,
      height,
    },
    container,
  );
}

/** Resolves the displayed PiP rectangle, keeping custom layouts clamped when the container shrinks. */
export function resolvePipRect(customRect: PipRect | null, container: PipContainerSize): PipRect {
  return customRect === null ? defaultPipRect(container) : clampPipRect(customRect, container);
}

/** Moves the PiP rectangle by a pointer delta while keeping it inside the container. */
export function movePipRect(
  startRect: PipRect,
  deltaX: number,
  deltaY: number,
  container: PipContainerSize,
): PipRect {
  const base = clampPipRect(startRect, container);
  return clampPipRect(
    {
      x: base.x + deltaX,
      y: base.y + deltaY,
      width: base.width,
      height: base.height,
    },
    container,
  );
}

/** Resizes the PiP rectangle from an edge or corner while anchoring the opposite edges. */
export function resizePipRect(
  startRect: PipRect,
  handle: PipResizeHandle,
  deltaX: number,
  deltaY: number,
  container: PipContainerSize,
): PipRect {
  const maxW = Math.max(0, Math.round(container.width));
  const maxH = Math.max(0, Math.round(container.height));
  const { minWidth, minHeight } = effectiveMinSize(container);
  const base = clampPipRect(startRect, container);
  const anchorRight = base.x + base.width;
  const anchorBottom = base.y + base.height;

  let x = base.x;
  let width = base.width;
  if (handle.includes('w')) {
    x = Math.round(clamp(base.x + deltaX, 0, Math.max(0, anchorRight - minWidth)));
    width = anchorRight - x;
  } else if (handle.includes('e')) {
    width = Math.round(clamp(base.width + deltaX, minWidth, Math.max(minWidth, maxW - base.x)));
  }

  let y = base.y;
  let height = base.height;
  if (handle.includes('n')) {
    y = Math.round(clamp(base.y + deltaY, 0, Math.max(0, anchorBottom - minHeight)));
    height = anchorBottom - y;
  } else if (handle.includes('s')) {
    height = Math.round(clamp(base.height + deltaY, minHeight, Math.max(minHeight, maxH - base.y)));
  }

  return { x, y, width, height };
}
