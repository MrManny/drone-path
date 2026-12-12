// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { Filmstrip } from '../../ui/components/Filmstrip.js';
import type { ThumbSampler } from '../../ui/lib/thumbsampler.js';
import { mountDesktopStyles } from './stylesheet.js';

let stylesheet: HTMLStyleElement;

beforeAll(() => {
  stylesheet = mountDesktopStyles();
});

afterAll(() => {
  stylesheet.remove();
});

function fakeSampler(): ThumbSampler & { grabbed: number[] } {
  const grabbed: number[] = [];
  return {
    grabbed,
    grab: async (frame: number) => {
      grabbed.push(frame);
      return `blob:${frame}`;
    },
    dispose: () => {},
  };
}

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => 640,
  });
});

afterEach(() => {
  Reflect.deleteProperty(HTMLElement.prototype, 'clientWidth');
  cleanup();
});

describe('Filmstrip', () => {
  it.for(['success', 'missing', 'error'] as const)('clears busy after the last sample: %s', async (outcome) => {
    let finish!: () => void;
    const sampler: ThumbSampler = {
      grab: () => new Promise((resolve, reject) => {
        finish = () => {
          if (outcome === 'error') reject(new Error('sample unavailable'));
          else resolve(outcome === 'success' ? 'blob:thumb' : null);
        };
      }),
      dispose: () => {},
    };
    render(<Filmstrip src="/video" frames={1} fps={30} sampler={sampler} />);
    expect(screen.getByRole('status').textContent).toBe('Preparing filmstrip…');
    await act(async () => finish());
    expect(screen.queryByRole('status')).toBeNull();
    expect(document.querySelectorAll('.film-cell img')).toHaveLength(outcome === 'success' ? 1 : 0);
  });

  it('keeps the new recording busy when the old sample finishes', async () => {
    const finish: Array<(value: null) => void> = [];
    const sampler: ThumbSampler = {
      grab: () => new Promise((resolve) => finish.push(resolve)),
      dispose: () => {},
    };
    const view = render(<Filmstrip src="/old" frames={1} fps={30} sampler={sampler} />);
    view.rerender(<Filmstrip src="/new" frames={1} fps={30} sampler={sampler} />);
    await act(async () => finish[0](null));
    expect(screen.getByRole('status').textContent).toBe('Preparing filmstrip…');
    await act(async () => finish[1](null));
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('is decorative for assistive technology', () => {
    const sampler = fakeSampler();
    render(<Filmstrip src="/video" frames={90} fps={30} sampler={sampler} />);
    const strip = document.querySelector('.filmstrip') as HTMLElement;
    expect(strip.getAttribute('aria-hidden')).toBe('true');
  });

  it('plans its cells by track width and fills them as thumbs arrive', async () => {
    const sampler = fakeSampler();
    render(<Filmstrip src="/video" frames={90} fps={30} sampler={sampler} />);
    expect(document.querySelectorAll('.film-cell')).toHaveLength(10);
    await waitFor(() => expect(document.querySelectorAll('.film-cell img')).toHaveLength(10));
    expect(sampler.grabbed.length).toBe(10);
    expect(sampler.grabbed[0]).toBe(0);
    expect(sampler.grabbed[sampler.grabbed.length - 1]).toBe(89);
  });

  it('samples at a shorter interval after zooming and only requests visible frames after panning', async () => {
    const sampler = fakeSampler();
    const view = render(<Filmstrip src="/video" frames={1000} fps={30} sampler={sampler} />);
    await waitFor(() => expect(sampler.grabbed).toHaveLength(10));
    expect(sampler.grabbed.at(-1)).toBe(999);

    sampler.grabbed.length = 0;
    view.rerender(<Filmstrip src="/video" frames={1000} fps={30} view={{ start: 200, span: 99 }} sampler={sampler} />);
    await waitFor(() => expect(sampler.grabbed).toEqual([205, 215, 225, 235, 245, 255, 265, 275, 285, 295]));

    sampler.grabbed.length = 0;
    view.rerender(<Filmstrip src="/video" frames={1000} fps={30} view={{ start: 400, span: 99 }} sampler={sampler} />);
    await waitFor(() => expect(sampler.grabbed).toEqual([405, 415, 425, 435, 445, 455, 465, 475, 485, 495]));
  });

  it('shows a thumbnail only in its own planned cell', async () => {
    const sampler = fakeSampler();
    render(<Filmstrip src="/video" frames={90} fps={30} sampler={sampler} />);
    await waitFor(() => expect(document.querySelectorAll('.film-cell img')).toHaveLength(10));
    const cells = [...document.querySelectorAll('.film-cell')];
    expect(cells.some((cell) => cell.querySelector('img')?.getAttribute('src') === 'blob:0')).toBe(
      true,
    );
  });

  it('pins the borderless filmstrip CSS contract for spacing and tiles', async () => {
    const sampler = fakeSampler();
    render(<Filmstrip src="/video" frames={90} fps={30} sampler={sampler} />);
    await waitFor(() => expect(document.querySelectorAll('.film-cell img')).toHaveLength(10));
    const strip = getComputedStyle(document.querySelector('.filmstrip') as HTMLElement);
    expect(strip.gap).toBe('2px');
    expect(strip.paddingLeft).toBe('0px');
    expect(strip.paddingRight).toBe('0px');
    const cell = getComputedStyle(document.querySelector('.film-cell') as HTMLElement);
    expect(cell.paddingTop).toBe('2px');
    expect(cell.paddingBottom).toBe('2px');
    const tile = getComputedStyle(document.querySelector('.film-cell img') as HTMLElement);
    expect(tile.maxWidth).toBe('100%');
    expect(tile.maxHeight).toBe('100%');
    expect(tile.boxSizing).toBe('border-box');
    const rules = [...(stylesheet.sheet?.cssRules ?? [])] as CSSStyleRule[];
    const tileRule = rules.find((rule) => rule.selectorText === '.film-cell img');
    expect(tileRule?.style.getPropertyValue('border')).toMatch(/^0(?:px)?$/);
  });
});
