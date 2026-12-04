export interface RequestSequence {
  /** Starts a new request and returns a guard that stays true until a newer request starts or the sequence is invalidated. */
  next(): () => boolean;
  invalidate(): void;
}

export function createRequestSequence(): RequestSequence {
  let current = 0;
  return {
    next() {
      current += 1;
      const seq = current;
      return () => current === seq;
    },
    invalidate() {
      current += 1;
    },
  };
}
