'use client';

import { DialogShell } from './DialogShell.js';

export interface ConfirmDialogProps {
  title: string;
  message: string;
  detailPath?: string;
  confirmLabel: string;
  cancelLabel: string;
  confirmTone?: 'danger' | 'primary';
  cancelTone?: 'ghost' | 'primary';
  confirmFirst?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  title,
  message,
  detailPath,
  confirmLabel,
  cancelLabel,
  confirmTone = 'danger',
  cancelTone = 'ghost',
  confirmFirst = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const cancelButton = (
    <button
      key="cancel"
      type="button"
      className={cancelTone === 'primary' ? 'dialog-primary' : 'dialog-ghost'}
      data-phase-focus
      onClick={onCancel}
    >
      {cancelLabel}
    </button>
  );
  const confirmButton = (
    <button
      key="confirm"
      type="button"
      className={confirmTone === 'danger' ? 'dialog-danger' : 'dialog-primary'}
      onClick={onConfirm}
    >
      {confirmLabel}
    </button>
  );

  return (
    <DialogShell
      title={title}
      panelClass="confirm-panel confirm-overlay-top"
      onClose={onCancel}
    >
      <p className="confirm-body">{message}</p>
      {detailPath ? (
        <p className="dialog-path-box" title={detailPath}>
          {detailPath}
        </p>
      ) : null}
      <div className="dialog-actions">
        {confirmFirst ? [confirmButton, cancelButton] : [cancelButton, confirmButton]}
      </div>
    </DialogShell>
  );
}
