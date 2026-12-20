// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ModalHost } from '../../ui/components/ModalHost.js';
import { useAppModals } from '../../ui/hooks/useAppModals.js';
import type { DialogEvent } from '../../ui/lib/dialogstate.js';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function HostHarness({
  onReady,
}: {
  onReady: (api: { open: (event: DialogEvent) => void }) => void;
}) {
  const modals = useAppModals();
  onReady({
    open: modals.dialogs.dispatchDialog,
  });
  return (
    <ModalHost
      modals={modals}
      language={{
        locale: 'en',
        preference: null,
        saving: false,
        error: false,
        selectLanguage: () => {},
      }}
    />
  );
}

describe('ModalHost', () => {
  it('renders nothing when closed and mounts only the active modal', () => {
    let api!: { open: (event: DialogEvent) => void };
    render(<HostHarness onReady={(next) => (api = next)} />);
    expect(screen.queryByRole('dialog')).toBeNull();

    act(() => api.open({ type: 'openAbout' }));
    expect(screen.getByRole('dialog', { name: 'About' })).toBeTruthy();

    act(() => api.open({ type: 'openSettings' }));
    expect(screen.queryByRole('dialog', { name: 'About' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Settings' })).toBeTruthy();

    act(() => api.open({ type: 'openHelp' }));
    expect(screen.queryByRole('dialog', { name: 'Settings' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Help' })).toBeTruthy();
  });
});
