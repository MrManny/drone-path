// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { PlayerViewControls } from '../../ui/hooks/usePlayerView.js';
import { useWorkspaceMode } from '../../ui/hooks/useWorkspaceMode.js';
import type { UseWorkspaceModeOptions } from '../../ui/hooks/useWorkspaceMode.js';

afterEach(cleanup);

function session(id: number, filePath: string, offline = false): UseWorkspaceModeOptions['loaded'] {
  return { id, value: { filePath, offline } };
}

function mount(initial: Partial<UseWorkspaceModeOptions> = {}) {
  const pause = vi.fn();
  const onOpenClip = vi.fn();
  const onReturnToMap = vi.fn();
  const options: UseWorkspaceModeOptions = {
    loaded: null,
    openState: { kind: 'idle' },
    onOpenClip,
    onReturnToMap,
    playerControlsRef: { current: { pause } as unknown as PlayerViewControls },
    ...initial,
  };
  const hook = renderHook((props: UseWorkspaceModeOptions) => useWorkspaceMode(props), { initialProps: options });
  const rerender = (next: Partial<UseWorkspaceModeOptions>) => hook.rerender({ ...options, ...next });
  return { hook, rerender, pause, onOpenClip, onReturnToMap };
}

describe('useWorkspaceMode', () => {
  it('starts in Atlas and switches to the Player when a recording loads', () => {
    const { hook, rerender } = mount();
    expect(hook.result.current.mode).toBe('atlas');
    rerender({ loaded: session(1, 'a.MP4') });
    expect(hook.result.current.mode).toBe('player');
    expect(hook.result.current.studioRequest).toBeNull();
  });

  it('returns to Atlas when the Player recording unloads', () => {
    const { hook, rerender } = mount({ loaded: session(1, 'a.MP4') });
    act(() => hook.result.current.setMode('player'));
    rerender({ loaded: null });
    expect(hook.result.current.mode).toBe('atlas');
  });

  it('pauses playback when leaving the Player', () => {
    const { hook, pause } = mount({ loaded: session(1, 'a.MP4') });
    act(() => hook.result.current.setMode('player'));
    act(() => hook.result.current.changeMode('share'));
    expect(pause).toHaveBeenCalledTimes(1);
    expect(hook.result.current.mode).toBe('share');
  });

  it('returns to Atlas from the Player by pausing and unloading the recording', () => {
    const { hook, pause, onReturnToMap } = mount({ loaded: session(1, 'a.MP4') });
    act(() => hook.result.current.setMode('player'));
    act(() => hook.result.current.returnToAtlas());
    expect(pause).toHaveBeenCalledTimes(1);
    expect(onReturnToMap).toHaveBeenCalledTimes(1);
    expect(hook.result.current.mode).toBe('atlas');
  });

  it('restores the Atlas list and landmark scroll and focus after Back to Atlas', () => {
    const stage = document.createElement('div');
    const list = document.createElement('div');
    const clip = document.createElement('button');
    clip.dataset.archiveClip = 'a.MP4';
    const landmark = document.createElement('div');
    landmark.className = 'atlas-landmark-scroll';
    list.append(clip);
    stage.append(list, landmark);
    document.body.append(stage);
    try {
      const { hook, rerender } = mount();
      hook.result.current.stageRef.current = stage;
      hook.result.current.listRef.current = list;
      list.scrollTop = 120;
      landmark.scrollTop = 80;
      clip.focus();
      act(() => hook.result.current.openFromArchive('a.MP4'));
      rerender({ loaded: session(1, 'a.MP4') });
      expect(hook.result.current.mode).toBe('player');
      list.scrollTop = 0;
      landmark.scrollTop = 0;
      clip.blur();
      act(() => hook.result.current.returnToAtlas());
      rerender({ loaded: null });
      expect(hook.result.current.mode).toBe('atlas');
      expect(list.scrollTop).toBe(120);
      expect(landmark.scrollTop).toBe(80);
      expect(document.activeElement).toBe(clip);
    } finally {
      stage.remove();
    }
  });

  it('opens Map Studio on the loaded recording', () => {
    const { hook } = mount({ loaded: session(3, 'a.MP4') });
    act(() => hook.result.current.openMapStudio());
    expect(hook.result.current.mode).toBe('player');
    expect(hook.result.current.studioRequest).toEqual({ tab: 'studio', nonce: 1, loadedId: 3 });
  });

  it('opens a clip and then Map Studio once that clip loads', () => {
    const { hook, rerender, onOpenClip } = mount();
    act(() => hook.result.current.openMapStudioForClip('b.MP4'));
    expect(onOpenClip).toHaveBeenCalledWith('b.MP4');
    rerender({ loaded: session(2, 'b.MP4') });
    expect(hook.result.current.mode).toBe('player');
    expect(hook.result.current.studioRequest).toEqual({ tab: 'studio', nonce: 1, loadedId: 2 });
  });

  it('drops the pending Map Studio request when opening the clip fails', () => {
    const { hook, rerender } = mount();
    act(() => hook.result.current.openMapStudioForClip('b.MP4'));
    rerender({ openState: { kind: 'canceled' } });
    rerender({ openState: { kind: 'idle' }, loaded: session(2, 'b.MP4') });
    expect(hook.result.current.studioRequest).toBeNull();
  });

  it('reopens an offline recording instead of styling it in place', () => {
    const { hook, onOpenClip } = mount({ loaded: session(1, 'a.MP4', true) });
    act(() => hook.result.current.openMapStudioForClip('a.MP4'));
    expect(onOpenClip).toHaveBeenCalledWith('a.MP4');
    expect(hook.result.current.studioRequest).toBeNull();
  });
});
