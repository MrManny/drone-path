export function decimal(text: string): number {
  const value = text.trim();
  return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/iu.test(value) ? Number(value) : NaN;
}

export function unitInterval(label: string): (text: string) => number {
  return (text) => {
    const value = decimal(text);
    if (!Number.isFinite(value) || value < 0 || value > 1) {
      throw new Error(`expected a ${label} between 0 and 1`);
    }
    return value;
  };
}

function integerDescription(min: number, max: number | undefined): string {
  if (max !== undefined) return `an integer between ${min} and ${max}`;
  if (min === 0) return 'a non-negative integer';
  if (min === 1) return 'a positive integer';
  return `an integer of at least ${min}`;
}

// `description` completes "expected …" so each flag can keep its own wording.
export function integerInRange(
  min: number,
  max?: number,
  description = integerDescription(min, max),
): (text: string) => number {
  return (text) => {
    const trimmed = text.trim();
    const value = /^\d+$/u.test(trimmed) ? Number(trimmed) : NaN;
    if (!Number.isSafeInteger(value) || value < min || (max !== undefined && value > max)) {
      throw new Error(`expected ${description}`);
    }
    return value;
  };
}
