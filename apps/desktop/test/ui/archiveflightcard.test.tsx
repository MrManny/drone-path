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
          onOpenClip={vi.fn()}
          onRevealClip={vi.fn()}
          onEditTags={vi.fn()}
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
  it('opens inline rename from both the pencil action and the overflow menu, including offline flights', () => {
    const onStartRename = vi.fn();
    const onRenameFlight = vi.fn().mockResolvedValue(true);
    const flight = makeFlight({}, true);

    renderCard({ flight, onStartRename, onRenameFlight });

    fireEvent.click(screen.getByRole('button', { name: 'Rename flight DJI_0001.MP4' }));
    expect(onStartRename).toHaveBeenCalledWith('flight-1');

    fireEvent.click(screen.getByRole('button', { name: 'Actions for DJI_0001.MP4' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rename Flight' }));
    expect(onStartRename).toHaveBeenCalledTimes(2);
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
