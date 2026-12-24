export type HotkeyAction =
  | { type: 'togglePlay' }
  | { type: 'step'; frames: -1 | 1 }
  | { type: 'jump'; seconds: -1 | 1 }
  | { type: 'seekStart' }
  | { type: 'seekEnd' }
  | { type: 'prevShot' }
  | { type: 'nextShot' }
  | { type: 'swapView' }
  | { type: 'cycleMapLayout' }
  | { type: 'toggleFullscreen' }
  | { type: 'exitFullscreen' }
  | { type: 'openRecording' }
  | { type: 'closeOverlay' }
  | { type: 'zoomStep'; delta: 1 | -1 };

export interface HotkeyEvent {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  repeat?: boolean;
  target?: unknown;
}

export interface HotkeyContext {
  /** Any open dialog — including Map appearance — pauses the player keys. */
  modalOpen: boolean;
  /** An open menu owns the keyboard; player shortcuts stay inert. */
  menuOpen?: boolean;
  /** Active fullscreen video frame lets Esc exit fullscreen when no modal/menu is open. */
  fullscreen?: boolean;
}

export interface HotkeySession {
  target: unknown;
  selectEscaped: boolean;
}

export const INITIAL_SESSION: HotkeySession = { target: undefined, selectEscaped: false };

interface HotkeyResult {
  action: HotkeyAction | null;
  session: HotkeySession;
}

const NON_TEXT_INPUT_TYPES = new Set([
  'range',
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'file',
  'color',
  'image',
]);
const ACTIVATABLE_TAGS = new Set(['BUTTON', 'A', 'SUMMARY']);

function tagNameOf(target: unknown): string {
  const tag = (target as { tagName?: unknown } | null | undefined)?.tagName;
  return typeof tag === 'string' ? tag.toUpperCase() : '';
}

function inputTypeOf(target: unknown): string {
  const type = (target as { type?: unknown } | null | undefined)?.type;
  return typeof type === 'string' ? type.toLowerCase() : '';
}

function roleOf(target: unknown): string {
  const role =
    (target as { getAttribute?: (k: string) => unknown } | null | undefined)?.getAttribute?.('role') ??
    (target as { role?: unknown } | null | undefined)?.role;
  return typeof role === 'string' ? role.toLowerCase() : '';
}

function isTextEntry(target: unknown): boolean {
  const tag = tagNameOf(target);
  if (tag === 'SELECT' || tag === 'TEXTAREA') return true;
  return tag === 'INPUT' && !NON_TEXT_INPUT_TYPES.has(inputTypeOf(target));
}

function activatesOnSpace(target: unknown): boolean {
  const tag = tagNameOf(target);
  if (ACTIVATABLE_TAGS.has(tag)) return true;
  const type = inputTypeOf(target);
  return tag === 'INPUT' && type !== 'range' && NON_TEXT_INPUT_TYPES.has(type);
}

export function mapKey(
  event: HotkeyEvent,
  ctx: HotkeyContext,
  session: HotkeySession = INITIAL_SESSION,
): HotkeyResult {
  return {
    action: mapAction(event, ctx, session.selectEscaped && event.target === session.target),
    session: {
      target: event.target,
      selectEscaped: tagNameOf(event.target) === 'SELECT' && event.key === 'Escape',
    },
  };
}

function mapAction(
  event: HotkeyEvent,
  ctx: HotkeyContext,
  selectEscaped: boolean,
): HotkeyAction | null {
  const ctrl = event.ctrlKey === true;
  const meta = event.metaKey === true;
  const alt = event.altKey === true;
  const shift = event.shiftKey === true;
  const tag = tagNameOf(event.target);
  const { key } = event;

  if (ctx.menuOpen === true) return null;

  if (key === 'Escape') {
    if (tag === 'SELECT' && !selectEscaped) return null;
    if (ctx.modalOpen) return { type: 'closeOverlay' };
    return ctx.fullscreen ? { type: 'exitFullscreen' } : null;
  }

  if (ctx.modalOpen) return null;

  if (ctrl && !meta && !alt && !shift && (key === 'o' || key === 'O')) {
    return event.repeat === true ? null : { type: 'openRecording' };
  }

  if (isTextEntry(event.target)) return null;
  if (ctrl || meta || alt) return null;

  const targetRole = roleOf(event.target);
  const nativeRangeKeys = tag === 'INPUT' && inputTypeOf(event.target) === 'range' &&
    (event.target as { hasAttribute?: (name: string) => boolean }).hasAttribute?.('data-native-range-keys');
  if (
    (targetRole === 'tab' || targetRole === 'separator' || nativeRangeKeys) &&
    (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'Home' || key === 'End')
  ) {
    return null;
  }

  const directional = key === 'ArrowLeft' || key === 'ArrowRight' || key === ',' || key === '.';
  if (event.repeat === true && !directional) return null;

  switch (key) {
    case ' ':
    case 'Spacebar':
      return activatesOnSpace(event.target) ? null : { type: 'togglePlay' };
    case 'k':
    case 'K':
      return { type: 'togglePlay' };
    case ',':
      return { type: 'step', frames: -1 };
    case '.':
      return { type: 'step', frames: 1 };
    case '[':
      return { type: 'prevShot' };
    case ']':
      return { type: 'nextShot' };
    case 'Home':
      return { type: 'seekStart' };
    case 'End':
      return { type: 'seekEnd' };
    case 'p':
    case 'P':
      return { type: 'swapView' };
    case 'm':
    case 'M':
      return { type: 'cycleMapLayout' };
    case '+':
      return { type: 'zoomStep', delta: 1 };
    case '-':
      return { type: 'zoomStep', delta: -1 };
    case 'ArrowLeft':
      return shift ? { type: 'jump', seconds: -1 } : { type: 'step', frames: -1 };
    case 'ArrowRight':
      return shift ? { type: 'jump', seconds: 1 } : { type: 'step', frames: 1 };
    case 'F11':
      return { type: 'toggleFullscreen' };
    default:
      return null;
  }
}
