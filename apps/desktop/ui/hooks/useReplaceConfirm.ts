'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export interface ReplaceConfirmController {
  promptPath: string | null;
  confirmReplace: (filePath: string) => Promise<boolean>;
  answerReplace: (confirmed: boolean) => void;
}

export function useReplaceConfirm(): ReplaceConfirmController {
  const [promptPath, setPromptPath] = useState<string | null>(null);
  const resolverRef = useRef<((confirmed: boolean) => void) | null>(null);

  const confirmReplace = useCallback((filePath: string): Promise<boolean> => {
    return new Promise((resolve) => {
      resolverRef.current?.(false);
      resolverRef.current = resolve;
      setPromptPath(filePath);
    });
  }, []);

  const answerReplace = useCallback((confirmed: boolean): void => {
    const resolve = resolverRef.current;
    resolverRef.current = null;
    setPromptPath(null);
    resolve?.(confirmed);
  }, []);

  useEffect(() => {
    return () => {
      resolverRef.current?.(false);
      resolverRef.current = null;
    };
  }, []);

  return { promptPath, confirmReplace, answerReplace };
}
