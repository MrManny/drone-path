// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { ArchivePointPopover } from '../../ui/components/ArchivePointPopover.js';
import { LanguageProvider } from '../../ui/lib/i18n.js';
import type { ArchiveNearHit } from '../../shared/ipc.js';

afterEach(cleanup);

const COORD = { lat: 46.605, lon: 14.205 };

function Host({ outside = false }: { outside?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Opener
      </button>
      {outside ? <button type="button">Elsewhere</button> : null}
      {open ? (
        <ArchivePointPopover coord={COORD} hits={[]} loading={false} onClose={() => setOpen(false)} />
      ) : null}
    </>
  );
}

const region = () => screen.queryByRole('region', { name: 'Recordings at selected point' });

function openFromOpener(): HTMLElement {
  const opener = screen.getByRole('button', { name: 'Opener' });
  opener.focus();
  fireEvent.click(opener);
  expect(document.activeElement).toBe(region());
  return opener;
}

describe('ArchivePointPopover focus', () => {
  it.each<{ how: string; close: () => void }>([
    { how: 'Escape', close: () => fireEvent.keyDown(document, { key: 'Escape' }) },
    { how: 'the header Close button', close: () => fireEvent.click(screen.getByRole('button', { name: 'Close' })) },
  ])('returns focus to the opener when closed with $how', ({ close }) => {
    render(<Host />);
    const opener = openFromOpener();
    close();
    expect(region()).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it('leaves focus alone when the user already moved it outside the popover', () => {
    render(<Host outside />);
    openFromOpener();
    const elsewhere = screen.getByRole('button', { name: 'Elsewhere' });
    elsewhere.focus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(region()).toBeNull();
    expect(document.activeElement).toBe(elsewhere);
  });

  it('offers a single Close action in the empty state', () => {
    render(<Host />);
    openFromOpener();
    expect(screen.getByText('No recordings passed near or filmed this spot.')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Close' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Dismiss' })).toBeNull();
  });
});

describe('ArchivePointPopover readouts', () => {
  const HIT = {
    clip: { path: '/clips/DJI_0001.mp4', availability: 'online' },
    matchType: 'track',
    tSec: 12,
    distanceM: 1540,
  } as unknown as ArchiveNearHit;

  it.for([
    { locale: 'en', coord: '46.60500, 14.20500', distance: '1.5 km' },
    { locale: 'de', coord: '46,60500; 14,20500', distance: '1,5 km' },
  ] as const)('formats the coordinate and distance for $locale', async ({ locale, coord, distance }) => {
    const { container } = render(
      <LanguageProvider locale={locale}>
        <ArchivePointPopover coord={COORD} hits={[HIT]} loading={false} onClose={() => {}} />
      </LanguageProvider>,
    );
    expect(await screen.findByText(coord)).toBeTruthy();
    expect(container.querySelector('.archive-point-hit-distance')?.textContent).toBe(distance);
  });
});
