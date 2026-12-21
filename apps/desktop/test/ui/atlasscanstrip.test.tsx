// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AtlasScanStrip, formatScanWarning } from '../../ui/components/AtlasScanStrip.js';

afterEach(cleanup);

const FALLBACK = 'Could not read this recording. It is listed as unreadable; other recordings are unaffected.';

describe('formatScanWarning', () => {
  it.each([
    {
      name: 'Command failed prefix from execFile',
      raw: 'Command failed: E:\\drone-path\\node_modules\\ffmpeg-ffprobe-static\\ffprobe.exe -v error -of json E:\\DJI_001\\_derived\\capcut\\clip.MP4',
    },
    {
      name: 'direct ffprobe invocation output',
      raw: '/usr/bin/ffprobe -v error clip.mp4: Invalid data found when processing input',
    },
  ])('replaces raw CLI output ($name) with plain summary and preserves Technical details', ({ raw }) => {
    expect(formatScanWarning(raw, FALLBACK)).toEqual({
      summary: FALLBACK,
      technical: raw,
    });
  });

  it('keeps plain-language messages directly as the summary without Technical details', () => {
    expect(formatScanWarning('Unreadable container', FALLBACK)).toEqual({
      summary: 'Unreadable container',
      technical: null,
    });
  });

  it('falls back to the plain summary for blank messages', () => {
    expect(formatScanWarning('   ', FALLBACK)).toEqual({
      summary: FALLBACK,
      technical: null,
    });
  });
});

describe('AtlasScanStrip', () => {
  it('presents per-file scan issues as warnings with filename, folder path, plain summary, and Technical details', () => {
    const rawCommand =
      'Command failed: E:\\drone-path\\node_modules\\ffmpeg-ffprobe-static\\ffprobe.exe -v error -show_entries stream=index -of json E:\\DJI_001\\_derived\\capcut\\20261121.MP4';

    render(
      <AtlasScanStrip
        scanning={false}
        scanProgress={{
          phase: 'done',
          scanned: 353,
          total: 353,
          okCount: 174,
          noGpsCount: 178,
          errorCount: 1,
          errors: [
            {
              path: 'E:\\DJI_001\\_derived\\capcut\\20261121.MP4',
              message: rawCommand,
            },
          ],
          status: 'done',
        }}
        onCancel={vi.fn()}
        onDismiss={vi.fn()}
      />,
    );

    const toggle = screen.getByRole('button', { name: 'Toggle indexing warnings' });
    expect(toggle.textContent).toContain('1 Warning');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');

    const drawer = screen.getByRole('region', { name: 'Indexing warnings' });
    expect(within(drawer).getByText('20261121.MP4')).toBeTruthy();
    expect(within(drawer).getByText('E:\\DJI_001\\_derived\\capcut')).toBeTruthy();
    expect(within(drawer).getByText(FALLBACK)).toBeTruthy();
    expect(within(drawer).getByText('Technical details')).toBeTruthy();
    expect(within(drawer).getByText(rawCommand)).toBeTruthy();
  });

  it('pluralizes multiple warnings and renders plain messages without Technical details', () => {
    render(
      <AtlasScanStrip
        scanning={false}
        scanProgress={{
          phase: 'done',
          scanned: 10,
          total: 10,
          okCount: 8,
          noGpsCount: 0,
          errorCount: 2,
          errors: [
            { path: '/media/flight/CLIP_1.MP4', message: 'Unreadable container' },
            { path: '/media/flight/CLIP_2.MP4', message: 'recording is no longer a regular file' },
          ],
          status: 'done',
        }}
        onCancel={vi.fn()}
        onDismiss={vi.fn()}
      />,
    );

    const toggle = screen.getByRole('button', { name: 'Toggle indexing warnings' });
    expect(toggle.textContent).toContain('2 Warnings');
    fireEvent.click(toggle);

    const drawer = screen.getByRole('region', { name: 'Indexing warnings' });
    expect(within(drawer).getByText('CLIP_1.MP4')).toBeTruthy();
    expect(within(drawer).getByText('Unreadable container')).toBeTruthy();
    expect(within(drawer).getByText('CLIP_2.MP4')).toBeTruthy();
    expect(within(drawer).getByText('recording is no longer a regular file')).toBeTruthy();
    expect(within(drawer).queryByText('Technical details')).toBeNull();
  });
});
