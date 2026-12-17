import { afterEach, describe, expect, it, vi } from 'vitest';

import { dismissStackedModal, enterModal, isTopModal } from '../../ui/lib/modalstack.js';

const leaves: Array<() => void> = [];
afterEach(() => {
  while (leaves.length > 0) leaves.pop()?.();
});

function open(name: string, dismiss = vi.fn()) {
  const panel = { id: name } as unknown as HTMLElement;
  const leave = enterModal({ panel, dismiss });
  leaves.push(leave);
  return { panel, dismiss, leave };
}

describe('modalstack', () => {
  it('treats the most recently opened modal as the top one until it leaves', () => {
    const dialog = open('dialog');
    expect(isTopModal(dialog.panel)).toBe(true);
    const prompt = open('prompt');
    expect(isTopModal(prompt.panel)).toBe(true);
    expect(isTopModal(dialog.panel)).toBe(false);
    prompt.leave();
    expect(isTopModal(dialog.panel)).toBe(true);
  });

  it('leaves a lone modal to its own close path', () => {
    const dialog = open('dialog');
    expect(dismissStackedModal()).toBe(false);
    expect(dialog.dismiss).not.toHaveBeenCalled();
  });

  it('dismisses only the modal stacked on top', () => {
    const dialog = open('dialog');
    const prompt = open('prompt');
    expect(dismissStackedModal()).toBe(true);
    expect(prompt.dismiss).toHaveBeenCalledTimes(1);
    expect(dialog.dismiss).not.toHaveBeenCalled();
  });
});
