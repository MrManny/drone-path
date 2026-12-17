// Open modal panels in the order they opened. A prompt such as the replace
// confirmation opens over its export dialog, so the last entry is the one the
// user sees and the only one that should answer the keyboard.
interface ModalEntry {
  panel: HTMLElement;
  dismiss: () => void;
}

const openModals: ModalEntry[] = [];

/** Registers an open modal panel; the returned function removes it again. */
export function enterModal(entry: ModalEntry): () => void {
  openModals.push(entry);
  return () => {
    const index = openModals.indexOf(entry);
    if (index >= 0) openModals.splice(index, 1);
  };
}

export function isTopModal(panel: HTMLElement): boolean {
  return openModals[openModals.length - 1]?.panel === panel;
}

/**
 * Dismisses the modal stacked over another one and reports whether it did;
 * with at most one modal open the caller closes it through its own path.
 */
export function dismissStackedModal(): boolean {
  if (openModals.length < 2) return false;
  openModals[openModals.length - 1].dismiss();
  return true;
}
