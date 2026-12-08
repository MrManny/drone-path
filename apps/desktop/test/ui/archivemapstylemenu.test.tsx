// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { MapStyle } from 'drone-path-engine/config';
import { ArchiveMapStyleMenu } from '../../ui/components/ArchiveMapStyleMenu.js';

afterEach(cleanup);

function renderMenu(style: MapStyle = 'satellite', onStyleChange = vi.fn()) {
  render(<ArchiveMapStyleMenu style={style} onStyleChange={onStyleChange} />);
  return {
    onStyleChange,
    trigger: screen.getByRole('button', { name: 'Map style' }),
  };
}

function option(name: string) {
  return within(screen.getByRole('menu', { name: 'Map style' })).getByRole('menuitemradio', { name });
}

describe('ArchiveMapStyleMenu', () => {
  it('renders a single icon trigger and shows the active style in its menu', () => {
    const { trigger, onStyleChange } = renderMenu('satellite');
    expect(trigger.getAttribute('title')).toBe('Map style');
    expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('menu')).toBeNull();

    fireEvent.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    const satellite = option('Satellite');
    const topo = option('Topographic');
    expect(satellite.getAttribute('aria-checked')).toBe('true');
    expect(topo.getAttribute('aria-checked')).toBe('false');
    expect(satellite.querySelector('.menu-item-check')).not.toBeNull();
    expect(topo.querySelector('.menu-item-check')).toBeNull();

    fireEvent.click(topo);
    expect(onStyleChange).toHaveBeenCalledWith('topo');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it('supports keyboard navigation, activation, Escape, and outside click', () => {
    const { trigger, onStyleChange } = renderMenu('topo');

    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(option('Topographic'));

    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(option('Satellite'));

    fireEvent.keyDown(document.activeElement as Element, { key: 'End' });
    expect(document.activeElement).toBe(option('Topographic'));

    fireEvent.keyDown(document.activeElement as Element, { key: 'Home' });
    expect(document.activeElement).toBe(option('Satellite'));

    fireEvent.keyDown(document.activeElement as Element, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(onStyleChange).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(trigger);

    fireEvent.keyDown(trigger, { key: 'Enter' });
    fireEvent.keyDown(document.activeElement as Element, { key: 'ArrowUp' });
    fireEvent.keyDown(document.activeElement as Element, { key: ' ' });
    expect(onStyleChange).toHaveBeenCalledWith('satellite');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);

    fireEvent.click(trigger);
    expect(screen.getByRole('menu', { name: 'Map style' })).toBeTruthy();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('closes on Tab without trapping focus', () => {
    const { trigger } = renderMenu('satellite');
    fireEvent.click(trigger);
    const active = document.activeElement as Element;
    fireEvent.keyDown(active, { key: 'Tab' });
    expect(screen.queryByRole('menu')).toBeNull();
  });
});
