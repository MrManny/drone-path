export const MAX_ARCHIVE_TAG_LENGTH = 64;
const NON_PRINTABLE = /[\p{C}\p{Zl}\p{Zp}]/u;

export function archiveTagKey(tag: string): string {
  return tag.trim().toLowerCase().normalize('NFC');
}

export function parseArchiveTags(inputs: readonly string[]): string[] {
  return inputs.flatMap((input) => input.split(',').map((part) => {
    if (NON_PRINTABLE.test(part)) throw new Error('expected a tag with only printable characters');
    const tag = part.trim();
    if (!tag) throw new Error('expected a nonempty tag');
    if ([...tag].length > MAX_ARCHIVE_TAG_LENGTH) {
      throw new Error(`expected a tag of at most ${MAX_ARCHIVE_TAG_LENGTH} characters`);
    }
    return tag;
  }));
}
