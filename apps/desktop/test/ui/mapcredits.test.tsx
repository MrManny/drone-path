// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { MapCredits } from '../../ui/components/MapCredits.js';
import { buildMapCredits } from '../../ui/lib/mapcredits.js';
import { translator } from '../../shared/desktop-i18n/messages.js';

afterEach(cleanup);

const t = translator('en');

describe('buildMapCredits', () => {
  it('returns Esri credits in 2D satellite mode without OSM', () => {
    const credits = buildMapCredits({ mode: '2d', style: 'satellite', buildings: true }, t);
    expect(credits.persistent).toEqual([
      { key: 'esri', label: 'Imagery © Esri', href: 'https://www.esri.com/' },
    ]);
    expect(credits.entries).toHaveLength(1);
    expect(credits.entries[0].layer).toBe('Imagery');
    expect(credits.entries[0].segments.map((s) => s.text).join('')).toContain(
      'Imagery © Esri, Vantor, Earthstar Geographics, and the GIS User Community',
    );
  });

  it('returns OpenStreetMap and OpenTopoMap credits in 2D topo mode', () => {
    const credits = buildMapCredits({ mode: '2d', style: 'topo', buildings: false }, t);
    expect(credits.persistent).toEqual([
      { key: 'osm', label: '© OpenStreetMap', href: 'https://www.openstreetmap.org/copyright' },
      { key: 'opentopomap', label: '© OpenTopoMap', href: 'https://opentopomap.org' },
    ]);
    expect(credits.entries.map((entry) => entry.layer)).toEqual(['Map data', 'Map style']);
    expect(credits.entries[0].segments.map((s) => s.text).join('')).toBe('© OpenStreetMap contributors, SRTM');
    expect(credits.entries[1].segments.map((s) => s.text).join('')).toBe('© OpenTopoMap (CC-BY-SA)');
  });

  it('returns Mapterhorn and EOX in 3D mode without OSM when buildings are off', () => {
    const credits = buildMapCredits({ mode: '3d', style: 'satellite', buildings: false }, t);
    expect(credits.persistent).toEqual([
      { key: 'eox', label: 'EOxCloudless by EOX', href: 'https://cloudless.eox.at/documentation/license' },
    ]);
    expect(credits.entries.map((entry) => entry.layer)).toEqual(['Terrain', 'Imagery']);
    expect(credits.entries[0].segments[0]).toEqual({
      text: '© Mapterhorn',
      href: 'https://mapterhorn.com/attribution/',
    });
    expect(credits.entries[1].segments[0].text).toContain('EOxCloudless by EOX IT Services GmbH');
  });

  it('adds OpenStreetMap credit in 3D mode only when buildings are on', () => {
    const credits = buildMapCredits({ mode: '3d', style: 'satellite', buildings: true }, t);
    expect(credits.persistent).toEqual([
      { key: 'eox', label: 'EOxCloudless by EOX', href: 'https://cloudless.eox.at/documentation/license' },
      { key: 'osm', label: '© OpenStreetMap', href: 'https://www.openstreetmap.org/copyright' },
    ]);
    expect(credits.entries.map((entry) => entry.layer)).toEqual([
      'Terrain',
      'Imagery',
      'Buildings & trees',
    ]);
    expect(credits.entries[2].segments[0]).toEqual({
      text: '© OpenStreetMap contributors',
      href: 'https://www.openstreetmap.org/copyright',
    });
  });
});

describe('MapCredits', () => {
  it('shows persistent credits beside the Map credits icon button and opens a popover with full links', () => {
    render(<MapCredits mode="3d" style="satellite" buildings={false} />);
    expect(screen.getByRole('link', { name: 'EOxCloudless by EOX' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: '© OpenStreetMap' })).toBeNull();

    const trigger = screen.getByRole('button', { name: 'Map credits' });
    const persistentLink = screen.getByRole('link', { name: 'EOxCloudless by EOX' });
    expect(trigger.compareDocumentPosition(persistentLink) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.getAttribute('title')).toBe('Map credits');

    fireEvent.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    const popover = screen.getByRole('region', { name: 'Map credits' });
    expect(document.activeElement).toBe(popover);
    expect(within(popover).getByRole('link', { name: '© Mapterhorn' }).getAttribute('href')).toBe(
      'https://mapterhorn.com/attribution/',
    );
    expect(
      within(popover).getByRole('link', { name: /EOxCloudless by EOX IT Services GmbH/ }).getAttribute('href'),
    ).toBe('https://cloudless.eox.at/documentation/license');
    expect(within(popover).queryByText('© OpenStreetMap contributors')).toBeNull();
  });

  it('updates visible and popover credits when active layers change', () => {
    const { rerender } = render(<MapCredits mode="3d" style="satellite" buildings={false} />);
    fireEvent.click(screen.getByRole('button', { name: 'Map credits' }));
    let popover = screen.getByRole('region', { name: 'Map credits' });
    expect(within(popover).queryByText('© OpenStreetMap contributors')).toBeNull();

    rerender(<MapCredits mode="3d" style="satellite" buildings />);
    expect(screen.getByRole('link', { name: '© OpenStreetMap' })).toBeTruthy();
    popover = screen.getByRole('region', { name: 'Map credits' });
    expect(within(popover).getByRole('link', { name: '© OpenStreetMap contributors' }).getAttribute('href')).toBe(
      'https://www.openstreetmap.org/copyright',
    );

    rerender(<MapCredits mode="2d" style="topo" buildings />);
    expect(screen.queryByRole('link', { name: 'EOxCloudless by EOX' })).toBeNull();
    expect(screen.getByRole('link', { name: '© OpenStreetMap' })).toBeTruthy();
    expect(screen.getByRole('link', { name: '© OpenTopoMap' })).toBeTruthy();
    popover = screen.getByRole('region', { name: 'Map credits' });
    expect(within(popover).queryByText('© Mapterhorn')).toBeNull();
    expect(within(popover).getByRole('link', { name: 'OpenTopoMap' })).toBeTruthy();
  });

  it('closes on Escape and Close button and restores focus to the trigger button', async () => {
    render(<MapCredits mode="2d" style="satellite" buildings={false} />);
    const trigger = screen.getByRole('button', { name: 'Map credits' });

    fireEvent.click(trigger);
    expect(screen.getByRole('region', { name: 'Map credits' })).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Map credits' })).toBeNull();
    await Promise.resolve();
    expect(document.activeElement).toBe(trigger);

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('region', { name: 'Map credits' })).toBeNull();
    await Promise.resolve();
    expect(document.activeElement).toBe(trigger);
  });

  it('closes when clicking or moving focus outside the popover', () => {
    render(
      <div>
        <MapCredits mode="2d" style="satellite" buildings={false} />
        <button type="button">Outside</button>
      </div>,
    );
    const trigger = screen.getByRole('button', { name: 'Map credits' });
    const outside = screen.getByRole('button', { name: 'Outside' });

    fireEvent.click(trigger);
    expect(screen.getByRole('region', { name: 'Map credits' })).toBeTruthy();
    fireEvent.mouseDown(outside);
    expect(screen.queryByRole('region', { name: 'Map credits' })).toBeNull();

    fireEvent.click(trigger);
    const popover = screen.getByRole('region', { name: 'Map credits' });
    fireEvent.blur(popover, { relatedTarget: outside });
    expect(screen.queryByRole('region', { name: 'Map credits' })).toBeNull();
  });
});
