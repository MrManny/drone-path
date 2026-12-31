// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { englishCatalog } from '../../shared/desktop-i18n/generated/en.js';
import { resolveLocale } from '../../shared/desktop-i18n/loader.js';
import { hudMarkup } from 'drone-path-engine/renderer/dom';
import { LanguageProvider } from '../../ui/lib/i18n.js';
import { HudChips } from '../../ui/components/HudChips.js';
import type { ChipReadouts } from '../../ui/lib/chipreadouts.js';

vi.mock('../../shared/desktop-i18n/generated/loaders.js', async () => {
  const { englishCatalog: en } = await import('../../shared/desktop-i18n/generated/en.js');
  const prefixed = Object.fromEntries(Object.entries(en).map(([key, value]) => [
    key, typeof value === 'string' ? `Übersetzt ${value}` : value,
  ]));
  return {
    localeLoaders: {
      de: async () => ({
        catalog: {
          ...prefixed,
          'chipreadouts.heading': 'Kurs',
          'chipreadouts.altitude': 'Höhe',
          'chipreadouts.speed': 'Geschwindigkeit',
          'chipreadouts.headingValue': '{name}, {value}°',
          'chipreadouts.altitudeValue': '{name}, {value} m',
          'chipreadouts.speedValue': '{name}, {value} m/s',
          'hudChips.unitMetersPerSecond': 'Meter pro Sekunde',
        },
      }),
    },
  };
});

// Keep reference to ensure englishCatalog stays typed in test scope.
void englishCatalog;

const READOUTS: ChipReadouts = { headingDeg: 90, alt: 11.4, speed: 2.56 };

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function chips(): HTMLButtonElement[] {
  return [...screen.getByRole('group', { name: 'On-frame readouts' }).querySelectorAll('button')];
}

describe('HudChips', () => {
  it('renders the chips with their values and units', () => {
    render(
      <HudChips
        hud={{ heading: true, alt: true, speed: true }}
        readouts={READOUTS}
        altUnavailable={false}
        onToggle={() => {}}
      />,
    );
    const [heading, alt, speed] = chips();
    expect(heading.textContent).toContain('Heading');
    expect(alt.textContent).toBe('Altitude11m');
    expect(speed.textContent).toBe('Speed2.6m/s');
  });

  it.for([
    { pill: 'HDG', name: 'Heading, 90°' },
    { pill: 'ALT', name: 'Altitude, 11 m' },
    { pill: 'SPD', name: 'Speed, 2.6 m/s' },
  ])('abbreviates the $pill pill on-screen but names it in full (#283)', ({ pill, name }) => {
    render(
      <HudChips
        abbreviated
        hud={{ heading: true, alt: true, speed: true }}
        readouts={READOUTS}
        altUnavailable={false}
        onToggle={() => {}}
      />,
    );
    const chip = chips().find((b) => b.textContent?.includes(pill));
    expect(chip?.getAttribute('aria-label')).toBe(name);
  });

  it('mirrors the rendered HUD in the export preview and translates the desktop labels', async () => {
    const hud = { heading: true, alt: true, speed: true };
    const rendered = document.createElement('div');
    rendered.innerHTML = hudMarkup(hud);
    const exportLabels = [...rendered.querySelectorAll('.label')].map((node) => node.textContent);
    const props = { hud, readouts: READOUTS, altUnavailable: false, onToggle: () => {} };
    const locale = resolveLocale(null, ['de-DE']);
    const { container, rerender } = render(
      <LanguageProvider locale={locale}>
        <HudChips {...props} abbreviated />
      </LanguageProvider>,
    );
    const labels = () => [...container.querySelectorAll('.label')].map((node) => node.textContent);

    for (const name of ['Kurs, 90°', 'Höhe, 11 m', 'Geschwindigkeit, 2,6 m/s']) {
      expect(await screen.findByRole('button', { name })).toBeTruthy();
    }
    expect(labels()).toEqual(exportLabels);
    expect([...container.querySelectorAll('.unit')].map((node) => node.textContent)).toEqual(['m', 'm/s']);

    rerender(
      <LanguageProvider locale={locale}>
        <HudChips {...props} />
      </LanguageProvider>,
    );
    expect(labels()).toEqual(['Kurs', 'Höhe', 'Geschwindigkeit']);
    expect([...container.querySelectorAll('.unit')].map((node) => node.textContent)).toEqual(['Übersetzt m', 'Meter pro Sekunde']);
  });

  it('drops the value from the aria-label when a chip is off (#283)', () => {
    render(
      <HudChips
        hud={{ heading: false, alt: false, speed: false }}
        readouts={READOUTS}
        altUnavailable={false}
        onToggle={() => {}}
      />,
    );
    for (const name of ['Heading', 'Altitude', 'Speed']) {
      expect(screen.getByRole('button', { name })).toBeTruthy();
    }
  });

  it('turns the chip into a toggle that reports the chip id', () => {
    const onToggle = vi.fn();
    render(
      <HudChips
        hud={{ heading: true, alt: false, speed: true }}
        readouts={READOUTS}
        altUnavailable={false}
        onToggle={onToggle}
      />,
    );
    const [, alt] = chips();
    expect(alt.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(alt);
    expect(onToggle).toHaveBeenCalledWith('alt');
  });

  it('shows the dimmed placeholder for a chip that is off', () => {
    render(
      <HudChips
        hud={{ heading: false, alt: false, speed: false }}
        readouts={READOUTS}
        altUnavailable={false}
        onToggle={() => {}}
      />,
    );
    for (const chip of chips()) {
      expect(chip.getAttribute('aria-pressed')).toBe('false');
      expect(chip.textContent).toContain('--');
    }
  });

  it('disables the ALT chip when the telemetry has no altitude', () => {
    const onToggle = vi.fn();
    render(
      <HudChips
        hud={{ heading: true, alt: true, speed: true }}
        readouts={READOUTS}
        altUnavailable
        onToggle={onToggle}
      />,
    );
    const [, alt] = chips();
    expect(alt.disabled).toBe(true);
    expect(alt.textContent).toContain('--');
    fireEvent.click(alt);
    expect(onToggle).not.toHaveBeenCalled();
  });

  it('names the heading degrees for screen readers and keeps the arrow decorative', () => {
    render(
      <HudChips
        hud={{ heading: true, alt: false, speed: false }}
        readouts={READOUTS}
        altUnavailable={false}
        onToggle={() => {}}
      />,
    );
    const heading = screen.getByRole('button', { name: 'Heading, 90°' });
    const arrow = heading.querySelector('.chip-arrow') as HTMLElement;
    expect(arrow.getAttribute('aria-hidden')).toBe('true');
    expect(arrow.querySelector('svg path')).toBeTruthy();
    expect(arrow.style.transform).toBe('rotate(90deg)');
  });

  it('renders numeric degrees when headingFormat is degrees and falls back to -- when missing', () => {
    const { rerender } = render(
      <HudChips
        abbreviated
        hud={{ heading: true, alt: false, speed: false }}
        headingFormat="degrees"
        readouts={{ headingDeg: 135, alt: null, speed: null }}
        altUnavailable={false}
        onToggle={() => {}}
      />,
    );
    const heading = screen.getByRole('button', { name: 'Heading, 135°' });
    expect(heading.querySelector('.chip-arrow')).toBeNull();
    expect(heading.querySelector('.num')?.textContent).toBe('135°');

    rerender(
      <HudChips
        abbreviated
        hud={{ heading: true, alt: false, speed: false }}
        headingFormat="degrees"
        readouts={{ headingDeg: null, alt: null, speed: null }}
        altUnavailable={false}
        onToggle={() => {}}
      />,
    );
    const missing = screen.getByRole('button', { name: 'Heading' });
    expect(missing.querySelector('.num')?.textContent).toBe('--');
  });

  it('keeps the placeholder readout in the heading chip name while it is off', () => {
    render(
      <HudChips
        hud={{ heading: false, alt: false, speed: false }}
        readouts={READOUTS}
        altUnavailable={false}
        onToggle={() => {}}
      />,
    );
    expect(screen.getByRole('button', { name: /Heading/ }).textContent).toContain('--');
  });

  it('derives adaptive chip surface custom properties on abbreviated chips only', () => {
    const { rerender } = render(
      <HudChips
        abbreviated
        style="satellite"
        trailColor="#1a237e"
        hud={{ heading: true, alt: true, speed: true }}
        readouts={READOUTS}
        altUnavailable={false}
        onToggle={() => {}}
      />,
    );
    const group = screen.getByRole('group', { name: 'On-frame readouts' });
    expect(group.style.getPropertyValue('--hud-readout-bg')).toBe('rgba(248,250,252,0.92)');
    expect(group.style.getPropertyValue('--hud-readout-fg')).toBe('#0e131c');
    expect(group.style.getPropertyValue('--hud-readout-border')).toBe('rgba(14,19,28,0.18)');
    expect(group.style.getPropertyValue('--hud-readout-accent')).toBe('rgba(26,35,126,1)');

    rerender(
      <HudChips
        abbreviated
        style="satellite"
        trailColor="#41f0ff"
        hud={{ heading: true, alt: true, speed: true }}
        readouts={READOUTS}
        altUnavailable={false}
        onToggle={() => {}}
      />,
    );
    expect(group.style.getPropertyValue('--hud-readout-bg')).toBe('rgba(14,19,28,0.9)');
    expect(group.style.getPropertyValue('--hud-readout-fg')).toBe('#ffffff');

    rerender(
      <HudChips
        abbreviated={false}
        style="satellite"
        trailColor="#1a237e"
        hud={{ heading: true, alt: true, speed: true }}
        readouts={READOUTS}
        altUnavailable={false}
        onToggle={() => {}}
      />,
    );
    expect(group.style.getPropertyValue('--hud-readout-bg')).toBe('');
  });
});
