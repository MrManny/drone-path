'use client';

import { useCallback, useState } from 'react';

import type { DialogEvent, DialogId } from '../lib/dialogstate.js';
import { dialogReducer } from '../lib/dialogstate.js';
import { useLatestRef } from './useLatestRef.js';

export interface Dialogs {
  active: DialogId;
  modalOpen: boolean;
  dismissible: boolean;
  dispatchDialog: (event: DialogEvent) => void;
}

export function useDialogs(isBusy: (active: DialogId) => boolean = () => false): Dialogs {
  const [active, setActive] = useState<DialogId>('closed');
  const isBusyRef = useLatestRef(isBusy);

  const dispatchDialog = useCallback((event: DialogEvent) => {
    setActive((prev) => dialogReducer(prev, event, isBusyRef.current(prev)));
  }, [isBusyRef]);

  return {
    active,
    modalOpen: active !== 'closed',
    dismissible: !isBusy(active),
    dispatchDialog,
  };
}
