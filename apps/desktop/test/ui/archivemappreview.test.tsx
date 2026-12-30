// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { archivePosterUrlFor } from '../../shared/appurls.js';
import type { ArchiveClipDto } from '../../shared/ipc.js';
import { ArchiveMapPreview } from '../../ui/components/ArchiveMapPreview.js';
import { LanguageProvider } from '../../ui/lib/i18n.js';

afterEach(cleanup);

function makeClip(overrides: Partial<ArchiveClipDto> = {}): ArchiveClipDto {
  return {
    path: '/clips/DJI_0026_D.MP4',
    mediaType: 'video',
    size: 2048,
    mtimeMs: 1000,
    status: 'ok',
    availability: 'online',
    posterId: '1234567890abcdef',
    video: {
      fps: { num: 30, den: 1, value: 30, str: '30' },
      frames: 570,
      width: 3840,
      height: 2160,
      durationSec: 19,
    },
    cameraCreationTime: '2026-12-28T14:35:39Z',
    telemetry: null,
    bbox: null,
    track: [],
    error: null,
    ...overrides,
  };
}

describe('ArchiveMapPreview (#1084)', () => {
  it('renders a static poster for online videos, opens on click, and hides via the tuck button', () => {
    const onOpenClip = vi.fn();
    const onHide = vi.fn();
    render(
      <LanguageProvider locale="en">
        <ArchiveMapPreview clip={makeClip()} onOpenClip={onOpenClip} onHide={onHide} />
      </LanguageProvider>,
    );

    const img = document.querySelector<HTMLImageElement>('img');
    expect(img?.getAttribute('src')).toBe(archivePosterUrlFor('1234567890abcdef'));
    expect(screen.getByText('0:19')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Open DJI_0026_D.MP4 in Review' }));
    expect(onOpenClip).toHaveBeenCalledExactlyOnceWith('/clips/DJI_0026_D.MP4');

    fireEvent.click(screen.getByRole('button', { name: 'Hide preview' }));
    expect(onHide).toHaveBeenCalledTimes(1);
  });

  it('renders still photo posters without a duration chip', () => {
    render(
      <LanguageProvider locale="en">
        <ArchiveMapPreview
          clip={makeClip({
            path: '/clips/DJI_0063_D.JPG',
            mediaType: 'photo',
            posterId: 'fedcba0987654321',
            video: null,
          })}
          onOpenClip={vi.fn()}
          onHide={vi.fn()}
        />
      </LanguageProvider>,
    );

    const img = document.querySelector<HTMLImageElement>('img');
    expect(img?.getAttribute('src')).toBe(archivePosterUrlFor('fedcba0987654321'));
    expect(screen.queryByText('0:19')).toBeNull();
  });

  it('shows cached offline posters when available and falls back to Drive offline when missing', () => {
    const onOpenClip = vi.fn();
    render(
      <LanguageProvider locale="en">
        <ArchiveMapPreview
          clip={makeClip({
            availability: 'offline',
            video: {
              fps: { num: 30, den: 1, value: 30, str: '30' },
              frames: 570,
              width: 1080,
              height: 1920,
              durationSec: 19,
            },
          })}
          onOpenClip={onOpenClip}
          onHide={vi.fn()}
        />
      </LanguageProvider>,
    );

    expect(screen.queryByRole('button', { name: /Open .* in Review/ })).toBeNull();
    const img = document.querySelector<HTMLImageElement>('img');
    expect(img?.getAttribute('src')).toBe(archivePosterUrlFor('1234567890abcdef'));

    fireEvent.load(img!);
    expect(screen.queryByText('Drive offline')).toBeNull();

    fireEvent.error(img!);
    expect(screen.getByText('Drive offline')).toBeTruthy();
  });
});
