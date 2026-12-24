import { describe, expect, it } from 'vitest';

import type { HotkeyAction, HotkeyEvent } from '../../ui/lib/hotkeys.js';
import { INITIAL_SESSION, mapKey } from '../../ui/lib/hotkeys.js';
import type { HotkeyContext, HotkeySession } from '../../ui/lib/hotkeys.js';

const PLAYING = { modalOpen: false };
const MODAL = { modalOpen: true };
const input = { tagName: 'INPUT' };
const range = { tagName: 'INPUT', type: 'range' };
const nativeRange = { ...range, hasAttribute: (name: string) => name === 'data-native-range-keys' };
const numberField = { tagName: 'INPUT', type: 'number' };
const checkbox = { tagName: 'INPUT', type: 'checkbox' };
const select = { tagName: 'SELECT' };
const textarea = { tagName: 'textarea' };
const button = { tagName: 'BUTTON' };
const tab = {
  tagName: 'BUTTON',
  getAttribute: (name: string) => (name === 'role' ? 'tab' : null),
};
const separator = {
  tagName: 'DIV',
  getAttribute: (name: string) => (name === 'role' ? 'separator' : null),
};

function mapSequence(
  events: HotkeyEvent[],
  ctx: HotkeyContext,
): (HotkeyAction | null)[] {
  let session: HotkeySession = INITIAL_SESSION;
  return events.map((event) => {
    const result = mapKey(event, ctx, session);
    session = result.session;
    return result.action;
  });
}

interface Case {
  name: string;
  event: HotkeyEvent;
  ctx?: HotkeyContext;
  want: HotkeyAction | null;
}

describe('mapKey', () => {
  it.for<Case>([
    { name: 'Space toggles play', event: { key: ' ' }, want: { type: 'togglePlay' } },
    { name: 'legacy Spacebar toggles play', event: { key: 'Spacebar' }, want: { type: 'togglePlay' } },
    { name: 'K toggles play', event: { key: 'k' }, want: { type: 'togglePlay' } },
    { name: 'shift+K toggles play', event: { key: 'K', shiftKey: true }, want: { type: 'togglePlay' } },
    { name: 'J is inert (playback remains 1×)', event: { key: 'j' }, want: null },
    { name: 'L is inert (playback remains 1×)', event: { key: 'l' }, want: null },
    { name: 'comma steps back a frame', event: { key: ',' }, want: { type: 'step', frames: -1 } },
    { name: 'period steps forward a frame', event: { key: '.' }, want: { type: 'step', frames: 1 } },
    { name: 'open bracket jumps to previous shot', event: { key: '[' }, want: { type: 'prevShot' } },
    { name: 'close bracket jumps to next shot', event: { key: ']' }, want: { type: 'nextShot' } },
    { name: 'M cycles map layout', event: { key: 'm' }, want: { type: 'cycleMapLayout' } },
    { name: 'F11 toggles fullscreen', event: { key: 'F11' }, want: { type: 'toggleFullscreen' } },
    { name: 'held F11 does not flicker fullscreen', event: { key: 'F11', repeat: true }, want: null },
    { name: 'Ctrl+F11 is left to the platform', event: { key: 'F11', ctrlKey: true }, want: null },
    { name: 'Alt+F11 is left to the platform', event: { key: 'F11', altKey: true }, want: null },
    { name: 'F11 is inert in a text field', event: { key: 'F11', target: input }, want: null },
    { name: 'Space yields to a focused button', event: { key: ' ', target: button }, want: null },
    { name: 'Space yields to a focused link', event: { key: ' ', target: { tagName: 'A' } }, want: null },
    { name: 'Space yields to a focused disclosure', event: { key: ' ', target: { tagName: 'SUMMARY' } }, want: null },
    { name: 'K on a focused button still toggles play', event: { key: 'k', target: button }, want: { type: 'togglePlay' } },
    ...(['1', '2', '3', '4'] as const).map(
      (digit): Case => ({
        name: `digit ${digit} is inert after retiring playback speed (#474)`,
        event: { key: digit },
        want: null,
      }),
    ),
    { name: 'shifted digit is inert', event: { key: '!', shiftKey: true }, want: null },
    { name: 'ArrowLeft steps back a frame', event: { key: 'ArrowLeft' }, want: { type: 'step', frames: -1 } },
    { name: 'ArrowRight steps forward a frame', event: { key: 'ArrowRight' }, want: { type: 'step', frames: 1 } },
    {
      name: 'shift+ArrowLeft jumps back a second',
      event: { key: 'ArrowLeft', shiftKey: true },
      want: { type: 'jump', seconds: -1 },
    },
    {
      name: 'shift+ArrowRight jumps forward a second',
      event: { key: 'ArrowRight', shiftKey: true },
      want: { type: 'jump', seconds: 1 },
    },
    { name: 'held arrow keeps stepping', event: { key: 'ArrowRight', repeat: true }, want: { type: 'step', frames: 1 } },
    { name: 'Home jumps to the start', event: { key: 'Home' }, want: { type: 'seekStart' } },
    { name: 'End jumps to the end', event: { key: 'End' }, want: { type: 'seekEnd' } },
    { name: 'I does nothing', event: { key: 'i' }, want: null },
    { name: 'shift+I does nothing', event: { key: 'I', shiftKey: true }, want: null },
    { name: 'O does nothing', event: { key: 'o' }, want: null },
    { name: 'shift+O does nothing', event: { key: 'O', shiftKey: true }, want: null },
    {
      name: 'I does nothing over the timeline scrubber',
      event: { key: 'i', target: range },
      want: null,
    },
    {
      name: 'O does nothing over the timeline scrubber',
      event: { key: 'o', target: range },
      want: null,
    },
    {
      name: 'Space toggles play over the timeline scrubber (#157)',
      event: { key: ' ', target: range },
      want: { type: 'togglePlay' },
    },
    {
      name: 'digits are inert over the timeline scrubber (#474)',
      event: { key: '2', target: range },
      want: null,
    },
    {
      name: 'arrows step frames over the timeline scrubber (#157)',
      event: { key: 'ArrowRight', target: range },
      want: { type: 'step', frames: 1 },
    },
    {
      name: 'shift+arrows jump over the timeline scrubber (#157)',
      event: { key: 'ArrowLeft', shiftKey: true, target: range },
      want: { type: 'jump', seconds: -1 },
    },
    {
      name: 'Home and End seek over the timeline scrubber (#157)',
      event: { key: 'End', target: range },
      want: { type: 'seekEnd' },
    },
    {
      name: 'P toggles PiP over the timeline scrubber (#157)',
      event: { key: 'p', target: range },
      want: { type: 'swapView' },
    },
    { name: 'P toggles PiP', event: { key: 'p' }, want: { type: 'swapView' } },
    { name: 'shift+P toggles PiP', event: { key: 'P', shiftKey: true }, want: { type: 'swapView' } },
    { name: '+ zooms the map in one level (#270)', event: { key: '+' }, want: { type: 'zoomStep', delta: 1 } },
    { name: '- zooms the map out one level (#270)', event: { key: '-' }, want: { type: 'zoomStep', delta: -1 } },
    {
      name: 'the character + key shifted zooms in (#270)',
      event: { key: '+', shiftKey: true },
      want: { type: 'zoomStep', delta: 1 },
    },
    {
      name: 'numpad + surfaces as the + key and zooms in (#270)',
      event: { key: '+' },
      want: { type: 'zoomStep', delta: 1 },
    },
    {
      name: 'numpad - surfaces as the - key and zooms out (#270)',
      event: { key: '-' },
      want: { type: 'zoomStep', delta: -1 },
    },
    {
      name: 'zoom keys step over the timeline scrubber (#157)',
      event: { key: '+', target: range },
      want: { type: 'zoomStep', delta: 1 },
    },
    { name: '= is not a zoom key (#270)', event: { key: '=' }, want: null },
    { name: '_ is not a zoom key (#270)', event: { key: '_', shiftKey: true }, want: null },
    { name: 'held + does not chase the zoom (#270)', event: { key: '+', repeat: true }, want: null },
    { name: 'held - does not chase the zoom (#270)', event: { key: '-', repeat: true }, want: null },
    { name: 'zoom keys are inert in a number field (#270)', event: { key: '+', target: numberField }, want: null },
    { name: 'zoom keys are inert in a text field (#270)', event: { key: '-', target: input }, want: null },
    { name: 'Ctrl++ is left to the platform (#270)', event: { key: '+', ctrlKey: true }, want: null },
    { name: 'Alt+- is left to the menu system (#270)', event: { key: '-', altKey: true }, want: null },
    { name: 'Ctrl+O opens a recording', event: { key: 'o', ctrlKey: true }, want: { type: 'openRecording' } },
    { name: 'Ctrl+O works while typing', event: { key: 'o', ctrlKey: true, target: input }, want: { type: 'openRecording' } },
    { name: 'Esc does nothing without an open overlay', event: { key: 'Escape' }, want: null },
    {
      name: 'Esc exits fullscreen when fullscreen is active and no overlay is open',
      event: { key: 'Escape' },
      ctx: { modalOpen: false, fullscreen: true },
      want: { type: 'exitFullscreen' },
    },
    {
      name: 'Esc closes an open overlay even if fullscreen flag is set',
      event: { key: 'Escape' },
      ctx: { modalOpen: true, fullscreen: true },
      want: { type: 'closeOverlay' },
    },
    { name: 'Esc closes an open overlay', event: { key: 'Escape' }, ctx: MODAL, want: { type: 'closeOverlay' } },
    {
      name: 'Esc from a field inside the Map appearance dialog closes the dialog',
      event: { key: 'Escape', target: input },
      ctx: MODAL,
      want: { type: 'closeOverlay' },
    },
    {
      name: 'Space is inert while the Map appearance dialog is open (#274)',
      event: { key: ' ' },
      ctx: MODAL,
      want: null,
    },
    { name: 'unknown keys are ignored', event: { key: 'x' }, want: null },
    { name: 'F5 is left to the platform', event: { key: 'F5' }, want: null },
    { name: 'held Space does not flicker play/pause', event: { key: ' ', repeat: true }, want: null },
    { name: 'held P does not flicker the layout', event: { key: 'p', repeat: true }, want: null },
    { name: 'held Ctrl+O does not re-open', event: { key: 'o', ctrlKey: true, repeat: true }, want: null },
    { name: 'Ctrl+Shift+O is not the open shortcut', event: { key: 'o', ctrlKey: true, shiftKey: true }, want: null },
    { name: 'Ctrl+Space is not play/pause', event: { key: ' ', ctrlKey: true }, want: null },
    { name: 'Alt+O is left to the menu system', event: { key: 'o', altKey: true }, want: null },
    { name: 'Meta+O is left to the OS', event: { key: 'o', metaKey: true }, want: null },
    { name: 'digits are inert in a number field', event: { key: '3', target: numberField }, want: null },
    { name: 'letters are inert in a text field', event: { key: 'p', target: input }, want: null },
    { name: 'unknown input types keep their keys', event: { key: 'p', target: { tagName: 'INPUT', type: 'date' } }, want: null },
    { name: 'Space is inert in a text field', event: { key: ' ', target: textarea }, want: null },
    { name: 'letters are inert in a select', event: { key: 'p', target: select }, want: null },
    { name: 'arrows are inert in a text field', event: { key: 'ArrowRight', target: input }, want: null },
    { name: 'ArrowLeft yields to a focused tab', event: { key: 'ArrowLeft', target: tab }, want: null },
    { name: 'ArrowRight yields to a focused tab', event: { key: 'ArrowRight', target: tab }, want: null },
    { name: 'Home yields to a focused tab', event: { key: 'Home', target: tab }, want: null },
    { name: 'End yields to a focused tab', event: { key: 'End', target: tab }, want: null },
    ...['ArrowLeft', 'ArrowRight', 'Home', 'End'].map((key) => ({
      name: `${key} yields to a range marked for native keyboard input`,
      event: { key, target: nativeRange },
      want: null,
    })),
    { name: 'ArrowLeft yields to a focused separator (#476)', event: { key: 'ArrowLeft', target: separator }, want: null },
    { name: 'ArrowRight yields to a focused separator (#476)', event: { key: 'ArrowRight', target: separator }, want: null },
    { name: 'Shift+ArrowLeft yields to a focused separator (#476)', event: { key: 'ArrowLeft', shiftKey: true, target: separator }, want: null },
    { name: 'Shift+ArrowRight yields to a focused separator (#476)', event: { key: 'ArrowRight', shiftKey: true, target: separator }, want: null },
    { name: 'Home yields to a focused separator (#476)', event: { key: 'Home', target: separator }, want: null },
    { name: 'End yields to a focused separator (#476)', event: { key: 'End', target: separator }, want: null },
    { name: 'Space still toggles play on a focused separator', event: { key: ' ', target: separator }, want: { type: 'togglePlay' } },
    { name: 'Space yields to a focused checkbox', event: { key: ' ', target: checkbox }, want: null },
    { name: 'first Esc leaves a select dropdown alone', event: { key: 'Escape', target: select }, ctx: MODAL, want: null },
    {
      name: 'first Esc leaves a select dropdown alone without modal',
      event: { key: 'Escape', target: select },
      want: null,
    },
  ])('$name', ({ event, ctx, want }) => {
    expect(mapKey(event, ctx ?? PLAYING).action).toEqual(want);
  });

  it.for<Case>([
    { name: 'arrows while a modal is open', event: { key: 'ArrowRight' }, ctx: MODAL, want: null },
    { name: 'toggle PiP while a modal is open', event: { key: 'p' }, ctx: MODAL, want: null },
    { name: 'zoom keys while a modal is open', event: { key: '+' }, ctx: MODAL, want: null },
    { name: 'F11 while a modal is open', event: { key: 'F11' }, ctx: MODAL, want: null },
    { name: 'Ctrl+O while a modal is open', event: { key: 'o', ctrlKey: true }, ctx: MODAL, want: null },
  ])('$name is inert', ({ event, ctx, want }) => {
    expect(mapKey(event, ctx ?? MODAL).action).toEqual(want);
  });
});

describe('mapKey Esc over a focused select (#93)', () => {
  const escOnSelect: HotkeyEvent = { key: 'Escape', target: select };
  const otherSelect = { tagName: 'SELECT' };

  it.for<{ name: string; events: HotkeyEvent[]; ctx: HotkeyContext; want: (HotkeyAction | null)[] }>([
    {
      name: 'the second Esc closes the open overlay',
      events: [escOnSelect, escOnSelect],
      ctx: MODAL,
      want: [null, { type: 'closeOverlay' }],
    },
    {
      name: 'the second Esc leaves a select dropdown alone without modal',
      events: [escOnSelect, escOnSelect],
      ctx: PLAYING,
      want: [null, null],
    },
    {
      name: 'another key on the select reserves a new Esc',
      events: [escOnSelect, { key: 'ArrowDown', target: select }, escOnSelect, escOnSelect],
      ctx: MODAL,
      want: [null, null, null, { type: 'closeOverlay' }],
    },
    {
      name: 'moving to another target reserves a new Esc',
      events: [escOnSelect, { key: 'Escape', target: otherSelect }, { key: 'Escape', target: otherSelect }],
      ctx: MODAL,
      want: [null, null, { type: 'closeOverlay' }],
    },
    {
      name: 'a repeating Esc after the reserved one still acts',
      events: [escOnSelect, { key: 'Escape', target: select, repeat: true }],
      ctx: MODAL,
      want: [null, { type: 'closeOverlay' }],
    },
    {
      name: 'every Esc after the reserved one keeps acting',
      events: [escOnSelect, escOnSelect, escOnSelect],
      ctx: MODAL,
      want: [null, { type: 'closeOverlay' }, { type: 'closeOverlay' }],
    },
  ])('$name', ({ events, ctx, want }) => {
    expect(mapSequence(events, ctx)).toEqual(want);
  });
});

describe('mapKey while a menu is open', () => {
  const MENU: HotkeyContext = { modalOpen: false, menuOpen: true };

  it.for<{ name: string; event: HotkeyEvent }>([
    { name: 'Space', event: { key: ' ' } },
    { name: 'K', event: { key: 'k' } },
    { name: 'arrows', event: { key: 'ArrowRight' } },
    { name: 'toggle PiP', event: { key: 'p' } },
    { name: 'zoom keys (#270)', event: { key: '+' } },
    { name: 'F11', event: { key: 'F11' } },
    { name: 'Ctrl+O', event: { key: 'o', ctrlKey: true } },
    { name: 'Escape', event: { key: 'Escape' } },
    { name: 'Escape over a text field', event: { key: 'Escape', target: input } },
  ])('$name yields to the menu', ({ event }) => {
    expect(mapKey(event, MENU).action).toBeNull();
  });
});
