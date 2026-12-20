export const MAX_FLIGHT_NAME_LENGTH = 120;
const NON_PRINTABLE = /[\p{C}\p{Zl}\p{Zp}]/u;

export function parseFlightName(input: string | null): string | null {
  if (input === null) return null;
  if (NON_PRINTABLE.test(input)) {
    throw new Error('expected a flight name with only printable characters');
  }
  const name = input.trim();
  if (!name) return null;
  if ([...name].length > MAX_FLIGHT_NAME_LENGTH) {
    throw new Error(`expected a flight name of at most ${MAX_FLIGHT_NAME_LENGTH} characters`);
  }
  return name;
}
