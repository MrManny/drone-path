// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ArchiveFlightDto } from '../../shared/ipc.js';
import { ArchiveFlightCard } from '../../ui/components/ArchiveFlightCard.js';
import { LanguageProvider } from '../../ui/lib/i18n.js';

afterEach(cleanup);

function makeFlight(overrides: Partial<ArchiveFlightDto> = {}, offline = false): ArchiveFlightDto {
  return {
    flightId: 'flight-1',
    startMs: Date.UTC(2026, 5, 14),
    clips: [
      {
        path: '/clips/DJI_0001.MP4',
        mediaType: 'video',
        size: 1000,
        mtimeMs: 1000,
        status: 'ok',
        availability: offline ? 'offline' : 'online',
        video: {
          fps: { num: 30, den: 1, value: 30, str: '30' },
          frames: 900,
          width: 3840,
          height: 2160,
          durationSec: 30,
        },
        cameraCreationTime: '2026-06-14T10:00:00Z',
        telemetry: null,
        bbox: null,
        track: [],
        error: null,
        splitFromKey: null,
      },
    ],
    ...overrides,
  };
}

function renderCard(props: {
  flight: ArchiveFlightDto;
  renaming?: boolean;
  onOpenClip?: (path: string) => void;
  onEditTags?: (path: string) => void;
  onStartRename?: (flightId: string) => void;
  onCancelRename?: () => void;
  onRenameFlight?: (flightId: string, name: string | null) => Promise<boolean>;
}) {
  return render(
    <LanguageProvider locale="en">
      <ul>
        <ArchiveFlightCard
          flight={props.flight}
          recordingDate="Jun 14, 2026"
          matches={null}
          expanded={false}
          onToggle={vi.fn()}
          onHover={vi.fn()}
          onFilterTag={vi.fn()}
          exactTags={[]}
          opening={false}
          selectedClipPath={null}
          onSelectClip={vi.fn()}
          onOpenClip={props.onOpenClip ?? vi.fn()}
          onRevealClip={vi.fn()}
          onEditTags={props.onEditTags ?? vi.fn()}
          tagEditorPath={null}
          renaming={props.renaming}
          onStartRename={props.onStartRename}
          onCancelRename={props.onCancelRename}
          onRenameFlight={props.onRenameFlight}
        />
      </ul>
    </LanguageProvider>,
  );
}

describe('ArchiveFlightCard flight naming', () => {
  it.each([
    { state: 'online', offline: false },
    { state: 'offline', offline: true },
  ])('offers tagging and renaming only in the actions menu of an $state flight', ({ offline }) => {
    const onStartRename = vi.fn();
    const onEditTags = vi.fn();
    renderCard({ flight: makeFlight({}, offline), onStartRename, onRenameFlight: vi.fn(), onEditTags });

    expect(screen.queryByRole('button', { name: /rename|tags/i })).toBeNull();
    const menuButton = screen.getByRole('button', { name: 'Actions for DJI_0001.MP4' });

    fireEvent.click(menuButton);
    expect(screen.getAllByRole('menuitem').map(({ textContent }) => textContent)).toEqual(['Edit Tags', 'Rename Flight']);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Edit Tags' }));
    expect(onEditTags).toHaveBeenCalledWith('/clips/DJI_0001.MP4');
    expect(screen.queryByRole('menu')).toBeNull();

    fireEvent.click(menuButton);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename Flight' }));
    expect(onStartRename).toHaveBeenCalledWith('flight-1');
  });

  it('returns focus to the actions button when Escape closes the menu', () => {
    renderCard({ flight: makeFlight() });
    const menuButton = screen.getByRole('button', { name: 'Actions for DJI_0001.MP4' });

    fireEvent.click(menuButton);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });

    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(menuButton);
  });

  it('still closes on Escape after a press between items moves focus to the menu', () => {
    renderCard({ flight: makeFlight() });
    const menuButton = screen.getByRole('button', { name: 'Actions for DJI_0001.MP4' });

    fireEvent.click(menuButton);
    const menu = screen.getByRole('menu');
    menu.focus();
    expect(document.activeElement).toBe(menu);
    fireEvent.keyDown(menu, { key: 'Escape' });

    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(menuButton);
  });

  it('moves through the actions menu with the keyboard and closes it on Tab', () => {
    renderCard({ flight: makeFlight(), onStartRename: vi.fn(), onRenameFlight: vi.fn() });
    fireEvent.click(screen.getByRole('button', { name: 'Actions for DJI_0001.MP4' }));
    const tags = screen.getByRole('menuitem', { name: 'Edit Tags' });
    const rename = screen.getByRole('menuitem', { name: 'Rename Flight' });
    expect(document.activeElement).toBe(tags);

    for (const [key, target] of [
      ['ArrowDown', rename],
      ['ArrowDown', tags],
      ['ArrowUp', rename],
      ['Home', tags],
      ['End', rename],
    ] as const) {
      fireEvent.keyDown(document.activeElement!, { key });
      expect(document.activeElement).toBe(target);
    }

    fireEvent.keyDown(rename, { key: 'Tab' });
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it.each([
    { state: 'online', offline: false },
    { state: 'offline', offline: true },
  ])('opens the actions menu when an $state flight row is right-clicked', ({ offline }) => {
    renderCard({ flight: makeFlight({}, offline), onStartRename: vi.fn(), onRenameFlight: vi.fn() });

    expect(fireEvent.contextMenu(screen.getByText('0:30'))).toBe(false);
    expect(screen.getAllByRole('menuitem').map(({ textContent }) => textContent)).toEqual(['Edit Tags', 'Rename Flight']);
  });

  it('returns focus to the flight row when Escape closes a right-click menu', () => {
    renderCard({ flight: makeFlight() });
    const row = screen.getByRole('button', { name: 'Open DJI_0001.MP4 in Review' });
    row.focus();
    fireEvent.contextMenu(row);
    expect(document.activeElement).toBe(screen.getByRole('menuitem', { name: 'Edit Tags' }));

    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(document.activeElement).toBe(row);
  });

  it('keeps the native context menu while a flight is being renamed', () => {
    renderCard({
      flight: makeFlight(),
      renaming: true,
      onStartRename: vi.fn(),
      onCancelRename: vi.fn(),
      onRenameFlight: vi.fn(),
    });

    expect(fireEvent.contextMenu(screen.getByRole('textbox'))).toBe(true);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('leaves tagging to the individual recordings of a multi-clip flight', () => {
    const [clip] = makeFlight().clips;
    const flight = makeFlight({ clips: [clip, { ...clip, path: '/clips/DJI_0002.MP4' }] });
    renderCard({ flight, onStartRename: vi.fn(), onRenameFlight: vi.fn() });

    fireEvent.click(screen.getByRole('button', { name: 'Actions for DJI_0001.MP4' }));
    expect(screen.getAllByRole('menuitem').map(({ textContent }) => textContent)).toEqual(['Rename Flight']);
  });

  it('opens the recording from the icon-only Open action, which offline flights omit', () => {
    const onOpenClip = vi.fn();
    const { unmount } = renderCard({ flight: makeFlight(), onOpenClip });
    const open = screen.getByTitle('Open');
    expect(open.textContent).toBe('');
    fireEvent.click(open);
    expect(onOpenClip).toHaveBeenCalledExactlyOnceWith('/clips/DJI_0001.MP4');
    unmount();

    renderCard({ flight: makeFlight({}, true), onOpenClip });
    expect(screen.queryByTitle('Open')).toBeNull();
  });

  it('saves a trimmed flight name inline, clears when blank, and cancels on Escape', async () => {
    const onCancelRename = vi.fn();
    const onRenameFlight = vi.fn().mockResolvedValue(true);
    const flight = makeFlight({ name: 'Old Name' });

    const { rerender } = renderCard({
      flight,
      renaming: true,
      onStartRename: vi.fn(),
      onCancelRename,
      onRenameFlight,
    });

    const input = screen.getByRole<HTMLInputElement>('textbox', { name: 'Flight name for DJI_0001.MP4' });
    expect(input.value).toBe('Old Name');

    fireEvent.change(input, { target: { value: '  Hochosterwitz Castle  ' } });
    fireEvent.submit(input.closest('form')!);
    await waitFor(() => {
      expect(onRenameFlight).toHaveBeenCalledWith('flight-1', 'Hochosterwitz Castle');
      expect(onCancelRename).toHaveBeenCalledTimes(1);
    });

    fireEvent.change(input, { target: { value: '   ' } });
    fireEvent.submit(input.closest('form')!);
    await waitFor(() => {
      expect(onRenameFlight).toHaveBeenCalledWith('flight-1', null);
    });

    fireEvent.keyDown(input, { key: 'Escape' });
    expect(onCancelRename).toHaveBeenCalledTimes(3);

    rerender(
      <LanguageProvider locale="en">
        <ul>
          <ArchiveFlightCard
            flight={{ ...flight, name: 'Dolomites Pass' }}
            recordingDate="Jun 14, 2026"
            matches={null}
            expanded={false}
            onToggle={vi.fn()}
            onHover={vi.fn()}
            onFilterTag={vi.fn()}
            exactTags={[]}
            opening={false}
            selectedClipPath={null}
            onSelectClip={vi.fn()}
            onOpenClip={vi.fn()}
            onRevealClip={vi.fn()}
            onEditTags={vi.fn()}
            tagEditorPath={null}
            renaming={false}
            onStartRename={vi.fn()}
            onCancelRename={onCancelRename}
            onRenameFlight={onRenameFlight}
          />
        </ul>
      </LanguageProvider>,
    );

    expect(screen.getByText('Dolomites Pass')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Actions for Dolomites Pass' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Clear Name' }));
    expect(onRenameFlight).toHaveBeenLastCalledWith('flight-1', null);
  });
});
