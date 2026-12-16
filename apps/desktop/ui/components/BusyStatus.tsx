import type { ReactNode } from 'react';

import { StatusSpinner } from './InlineStatus.js';

interface BusyStatusProps {
  children: ReactNode;
}

export function BusyStatus({ children }: BusyStatusProps) {
  return (
    <div className="busy-status" role="status">
      <span>
        <StatusSpinner />
        {children}
      </span>
    </div>
  );
}
