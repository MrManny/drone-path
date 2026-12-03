import type { ElectronApplication } from 'playwright-core';

export type NativeDialogKind = 'open' | 'save';

/**
 * Replaces Electron's native open/save dialogs in the main process with a
 * scripted user: a dialog either consumes an answer queued in advance or waits
 * until the test answers it, just as a person would pick a path in the dialog.
 */
export async function installNativeDialogs(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ dialog }) => {
    type Answer = string | null;
    type Kind = 'open' | 'save';
    const state = {
      queued: { open: [] as Answer[], save: [] as Answer[] },
      pending: { open: [] as Array<(answer: Answer) => void>, save: [] as Array<(answer: Answer) => void> },
      shown: { open: 0, save: 0 },
    };
    (globalThis as Record<string, unknown>).__acceptanceDialogs = state;
    const ask = (kind: Kind): Promise<Answer> => {
      state.shown[kind] += 1;
      const queued = state.queued[kind];
      if (queued.length > 0) return Promise.resolve(queued.shift() ?? null);
      return new Promise((resolve) => state.pending[kind].push(resolve));
    };
    dialog.showOpenDialog = (async () => {
      const answer = await ask('open');
      return answer === null ? { canceled: true, filePaths: [] } : { canceled: false, filePaths: [answer] };
    });
    dialog.showSaveDialog = (async () => {
      const answer = await ask('save');
      return answer === null ? { canceled: true, filePath: '' } : { canceled: false, filePath: answer };
    });
  });
}

/** Answers the next dialog of this kind; returns true when one was already waiting on screen. */
export async function answerNativeDialog(
  app: ElectronApplication,
  kind: NativeDialogKind,
  answer: string | null,
): Promise<boolean> {
  return app.evaluate((_electron, { kind, answer }) => {
    const state = (globalThis as Record<string, unknown>).__acceptanceDialogs as {
      queued: Record<string, Array<string | null>>;
      pending: Record<string, Array<(answer: string | null) => void>>;
    };
    const waiting = state.pending[kind].shift();
    if (waiting) {
      waiting(answer);
      return true;
    }
    state.queued[kind].push(answer);
    return false;
  }, { kind, answer });
}

/** Number of queued answers not yet consumed by a dialog. */
export async function unusedDialogAnswers(app: ElectronApplication, kind: NativeDialogKind): Promise<number> {
  return app.evaluate((_electron, kind) => {
    const state = (globalThis as Record<string, unknown>).__acceptanceDialogs as {
      queued: Record<string, unknown[]>;
    };
    return state.queued[kind].length;
  }, kind);
}
