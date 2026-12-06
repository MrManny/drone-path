import { describe, expect, it } from 'vitest';

import { countArchiveTags, matchArchiveTags } from '../../ui/lib/archivetagsuggestions.js';

describe('countArchiveTags', () => {
  it('counts recordings across flights and keeps the known spelling', () => {
    expect(countArchiveTags([
      { clips: [{ tags: ['Ä', 'ä', 'Castle'] }, { tags: ['a\u0308'] }] },
      { clips: [{ tags: ['CASTLE'] }, {}] },
    ], ['castle', 'Ä', 'Offline label'])).toEqual([
      { tag: 'castle', count: 2 },
      { tag: 'Ä', count: 2 },
      { tag: 'Offline label', count: 0 },
    ]);
  });
});

describe('matchArchiveTags', () => {
  const suggestions = [
    { tag: 'Old Älms', count: 3 },
    { tag: 'Älms', count: 2 },
    { tag: 'Brook', count: 1 },
  ];

  it('finds Unicode contains matches, with prefix matches first and counts preserved', () => {
    expect(matchArchiveTags(suggestions, ' a\u0308 ', [])).toEqual([suggestions[1], suggestions[0]]);
  });

  it('excludes tags that are already in use and does not suggest anything for blank text', () => {
    expect(matchArchiveTags(suggestions, 'ä', ['ÄLMS'])).toEqual([suggestions[0]]);
    expect(matchArchiveTags(suggestions, ' ', [])).toEqual([]);
  });

  it('limits results to eight without cutting off later prefix matches', () => {
    const contains = Array.from({ length: 9 }, (_, index) => ({ tag: `Old Castle ${index}`, count: 1 }));
    const prefix = { tag: 'Castle', count: 3 };
    expect(matchArchiveTags([...contains, prefix], 'cas', [])).toEqual([prefix, ...contains.slice(0, 7)]);
  });
});
