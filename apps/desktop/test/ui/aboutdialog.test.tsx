// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AboutDialog } from '../../ui/components/AboutDialog.js';
import { LanguageProvider } from '../../ui/lib/i18n.js';

afterEach(cleanup);

describe('AboutDialog', () => {
  it('shows the app icon, version, license, description and external links', () => {
    render(<AboutDialog version="0.8.1" git={null} onClose={() => {}} />);
    expect(screen.getByRole('dialog', { name: 'About' })).toBeTruthy();
    const body = document.querySelector('.about-body') as HTMLElement;
    expect(body.querySelector('.about-icon')).toBeTruthy();
    expect(body.querySelector('.about-name')?.textContent).toBe('Drone Path');
    expect(body.querySelector('.about-version')?.textContent).toBe('Version 0.8.1');
    expect(body.querySelector('.about-license')?.textContent).toBe('MIT license');
    expect(body.querySelector('.about-desc')?.textContent).toContain('DJI flight paths');
    const site = screen.getByRole('link', { name: 'dronepath.dev' });
    expect(site.getAttribute('href')).toBe('https://dronepath.dev/');
    const link = screen.getByRole('link', { name: 'MrManny/drone-path' });
    expect(link.getAttribute('href')).toBe('https://github.com/MrManny/drone-path');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(link.querySelector('svg')).toBeTruthy();
  });

  it('shows the build version of an untagged build', () => {
    render(
      <AboutDialog
        version="0.8.1"
        git={{ tagged: false, commit: 'cb40df32' }}
        onClose={() => {}}
      />,
    );
    expect(document.querySelector('.about-version')?.textContent).toBe('Version 0.8.1+cb40df32');
  });

  it('translates its title and body through useTranslation()', async () => {
    render(
      <LanguageProvider locale="de">
        <AboutDialog version="0.8.1" git={null} onClose={() => {}} />
      </LanguageProvider>,
    );
    expect(await screen.findByRole('dialog', { name: 'Über Drone Path' })).toBeTruthy();
    expect(document.querySelector('.about-license')?.textContent).toBe('MIT-Lizenz');
  });

  it('closes from the Close controls and the backdrop', () => {
    const onClose = vi.fn();
    const { container } = render(
      <AboutDialog version="0.8.1" git={null} onClose={onClose} />,
    );
    const closeButtons = screen.getAllByRole('button', { name: 'Close' });
    expect(closeButtons).toHaveLength(2);
    fireEvent.click(closeButtons[0]);
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(closeButtons[1]);
    expect(onClose).toHaveBeenCalledTimes(2);
    fireEvent.click(container.querySelector('.settings-overlay') as Element);
    expect(onClose).toHaveBeenCalledTimes(3);
  });
});
