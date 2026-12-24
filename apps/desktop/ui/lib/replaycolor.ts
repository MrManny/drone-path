/** Splits a `#rrggbb` color into 0..1 channels. */
export function hexRgb(hex: string): [number, number, number] {
  const channel = (offset: number) => Number.parseInt(hex.slice(offset, offset + 2), 16) / 255;
  return [channel(1), channel(3), channel(5)];
}
