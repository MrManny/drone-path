// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { BusyStatus } from '../../ui/components/BusyStatus.js';

afterEach(cleanup);

describe('BusyStatus', () => {
  it('renders the localized preparation label alongside the shared decorative spinner', () => {
    const { container } = render(<BusyStatus>Preparing video…</BusyStatus>);
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('Preparing video…');
    expect(container.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  });
});
