// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { PlayerActionContext, PlayerActionHandlers } from '../../ui/hooks/usePlayerHotkeys.js';
import { usePlayerHotkeys } from '../../ui/hooks/usePlayerHotkeys.js';
import type { HotkeyAction } from '../../ui/lib/hotkeys.js';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const CTX = { modalOpen: false, menuOpen: false, fps: 30, frames: 90 };

function fakeHandlers(): PlayerActionHandlers {
  return {
    togglePlay: vi.fn(),
    stepBy: vi.fn(),
    scrubTo: vi.fn(),
    swap: vi.fn(),
    toggleFullscreen: vi.fn(),
    exitFullscreen: vi.fn(),
    openRecording: vi.fn(),
    closeOverlay: vi.fn(),
    zoomStep: vi.fn(),
  };
}

function mountHotkeys(handlers: PlayerActionHandlers, ctx: PlayerActionContext = CTX) {
  return renderHook((h: PlayerActionHandlers) => usePlayerHotkeys(h, ctx), {
    initialProps: handlers,
  });
}

function pressKey(init: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  if (init.repeat) Object.defineProperty(event, 'repeat', { value: true });
  act(() => {
    window.dispatchEvent(event);
  });
  return event;
}

function pressKeyOn(target: EventTarget, init: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  if (init.repeat) Object.defineProperty(event, 'repeat', { value: true });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

describe('usePlayerHotkeys action map', () => {
  it.for<{ name: string; action: HotkeyAction; verify: (h: PlayerActionHandlers) => void }>([
    {
      name: 'togglePlay plays and pauses',
      action: { type: 'togglePlay' },
      verify: (h) => expect(h.togglePlay).toHaveBeenCalledTimes(1),
    },
    {
      name: 'step steps the frame delta',
      action: { type: 'step', frames: -1 },
      verify: (h) => expect(h.stepBy).toHaveBeenCalledWith(-1),
    },
    {
      name: 'jump converts the second to frames',
      action: { type: 'jump', seconds: 1 },
      verify: (h) => expect(h.stepBy).toHaveBeenCalledWith(30),
    },
    {
      name: 'seekStart seeks to the first frame',
      action: { type: 'seekStart' },
      verify: (h) => expect(h.scrubTo).toHaveBeenCalledWith(0),
    },
    {
      name: 'seekEnd seeks to the last frame',
      action: { type: 'seekEnd' },
      verify: (h) => expect(h.scrubTo).toHaveBeenCalledWith(89),
    },
    {
      name: 'swapView swaps the panes',
      action: { type: 'swapView' },
      verify: (h) => expect(h.swap).toHaveBeenCalledTimes(1),
    },
    {
      name: 'openRecording opens a recording',
      action: { type: 'openRecording' },
      verify: (h) => expect(h.openRecording).toHaveBeenCalledTimes(1),
    },
    {
      name: 'closeOverlay closes the dialog',
      action: { type: 'closeOverlay' },
      verify: (h) => expect(h.closeOverlay).toHaveBeenCalledTimes(1),
    },
    {
      name: 'zoomStep passes the step delta on (#270)',
      action: { type: 'zoomStep', delta: 1 },
      verify: (h) => expect(h.zoomStep).toHaveBeenCalledWith(1),
    },
    {
      name: 'zoomStep passes a zoom-out delta on (#270)',
      action: { type: 'zoomStep', delta: -1 },
      verify: (h) => expect(h.zoomStep).toHaveBeenCalledWith(-1),
    },
    {
      name: 'toggleFullscreen toggles fullscreen playback (#927)',
      action: { type: 'toggleFullscreen' },
      verify: (h) => expect(h.toggleFullscreen).toHaveBeenCalledTimes(1),
    },
    {
      name: 'exitFullscreen exits fullscreen playback (#927)',
      action: { type: 'exitFullscreen' },
      verify: (h) => expect(h.exitFullscreen).toHaveBeenCalledTimes(1),
    },
  ])('$name', ({ action, verify }) => {
    const handlers = fakeHandlers();
    const { result } = mountHotkeys(handlers);
    act(() => {
      result.current(action);
    });
    verify(handlers);
  });
});

describe('usePlayerHotkeys key subscription', () => {
  it('claims mapped keys and dispatches their action', () => {
    const handlers = fakeHandlers();
    mountHotkeys(handlers);
    const event = pressKey({ key: ' ' });
    expect(handlers.togglePlay).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it('leaves unclaimed keys and retired speed digits to their default behavior', () => {
    const handlers = fakeHandlers();
    mountHotkeys(handlers);
    for (const key of ['x', '1', '2', '3', '4']) {
      const event = pressKey({ key });
      expect(event.defaultPrevented).toBe(false);
    }
    expect(handlers.togglePlay).not.toHaveBeenCalled();
    expect(handlers.openRecording).not.toHaveBeenCalled();
  });

  it('keeps only Escape live while a modal is open', () => {
    const handlers = fakeHandlers();
    mountHotkeys(handlers, { ...CTX, modalOpen: true });
    pressKey({ key: ' ' });
    pressKey({ key: 'o', ctrlKey: true });
    expect(handlers.togglePlay).not.toHaveBeenCalled();
    expect(handlers.openRecording).not.toHaveBeenCalled();
    pressKey({ key: 'Escape' });
    expect(handlers.closeOverlay).toHaveBeenCalledTimes(1);
  });

  it('keeps the first Esc for a focused select and closes on the second (#93)', () => {
    const handlers = fakeHandlers();
    mountHotkeys(handlers, { ...CTX, modalOpen: true });
    const select = document.createElement('select');
    document.body.append(select);
    select.focus();
    pressKeyOn(select, { key: 'Escape' });
    expect(handlers.closeOverlay).not.toHaveBeenCalled();
    pressKeyOn(select, { key: 'Escape' });
    expect(handlers.closeOverlay).toHaveBeenCalledTimes(1);
    select.remove();
  });

  it('routes Escape to closeOverlay while the Map appearance dialog is open', () => {
    const handlers = fakeHandlers();
    mountHotkeys(handlers, { ...CTX, modalOpen: true });
    pressKey({ key: 'Escape' });
    expect(handlers.closeOverlay).toHaveBeenCalledTimes(1);
  });

  it('keeps player keys inert while the Map appearance dialog is open (#274)', () => {
    const handlers = fakeHandlers();
    mountHotkeys(handlers, { ...CTX, modalOpen: true });
    pressKey({ key: ' ' });
    pressKey({ key: 'o', ctrlKey: true });
    expect(handlers.togglePlay).not.toHaveBeenCalled();
    expect(handlers.openRecording).not.toHaveBeenCalled();
  });

  it('claims the zoom keys and dispatches one step per press (#270)', () => {
    const handlers = fakeHandlers();
    mountHotkeys(handlers);
    const event = pressKey({ key: '+' });
    expect(handlers.zoomStep).toHaveBeenCalledWith(1);
    expect(event.defaultPrevented).toBe(true);
    pressKey({ key: '-' });
    expect(handlers.zoomStep).toHaveBeenCalledWith(-1);
  });

  it('ignores held zoom keys instead of chasing the level (#270)', () => {
    const handlers = fakeHandlers();
    mountHotkeys(handlers);
    pressKey({ key: '+', repeat: true });
    expect(handlers.zoomStep).not.toHaveBeenCalled();
  });

  it('claims F11 with preventDefault and toggles fullscreen (#927)', () => {
    const handlers = fakeHandlers();
    mountHotkeys(handlers);
    const event = pressKey({ key: 'F11' });
    expect(event.defaultPrevented).toBe(true);
    expect(handlers.toggleFullscreen).toHaveBeenCalledTimes(1);
  });

  it('claims Escape to exit fullscreen when fullscreen is active without a modal (#927)', () => {
    const handlers = fakeHandlers();
    mountHotkeys(handlers, { ...CTX, fullscreen: true });
    const event = pressKey({ key: 'Escape' });
    expect(event.defaultPrevented).toBe(true);
    expect(handlers.exitFullscreen).toHaveBeenCalledTimes(1);
  });

  it('subscribes once and still acts on the latest handlers (#62)', () => {
    const addSpy = vi.spyOn(window, 'addEventListener');
    const first = fakeHandlers();
    const second = fakeHandlers();
    const { rerender } = mountHotkeys(first);
    rerender(second);
    expect(addSpy.mock.calls.filter(([type]) => type === 'keydown')).toHaveLength(1);
    pressKey({ key: ' ' });
    expect(second.togglePlay).toHaveBeenCalledTimes(1);
    expect(first.togglePlay).not.toHaveBeenCalled();
  });

  it('keeps shell shortcuts live and leaves playback keys unclaimed when playback handlers are omitted', () => {
    const openRecording = vi.fn();
    const closeOverlay = vi.fn();
    renderHook(() =>
      usePlayerHotkeys(
        { openRecording, closeOverlay },
        { modalOpen: false, menuOpen: false },
      ),
    );
    expect(pressKey({ key: ' ' }).defaultPrevented).toBe(false);
    expect(pressKey({ key: 'ArrowRight', shiftKey: true }).defaultPrevented).toBe(false);
    expect(pressKey({ key: 'End' }).defaultPrevented).toBe(false);
    expect(pressKey({ key: '+' }).defaultPrevented).toBe(false);
    pressKey({ key: 'Escape' });
    expect(openRecording).not.toHaveBeenCalled();
    expect(closeOverlay).not.toHaveBeenCalled();

    const openEvent = pressKey({ key: 'o', ctrlKey: true });
    expect(openEvent.defaultPrevented).toBe(true);
    expect(openRecording).toHaveBeenCalledTimes(1);
  });
});
