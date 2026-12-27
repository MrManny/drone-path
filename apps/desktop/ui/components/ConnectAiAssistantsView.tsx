'use client';

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, Plus } from 'lucide-react';

import { classifyError, fromIpcFailure } from '../../shared/errors.js';
import type { StructuredError } from '../../shared/errors.js';
import {
  formatAssistantSnippet,
} from '../lib/aiassistants.js';
import type { AssistantSnippetTab } from '../lib/aiassistants.js';
import { tryBridgeMethod } from '../lib/backend.js';
import type { AiAssistantConfig } from '../lib/backend.js';
import { useTranslation } from '../lib/i18n.js';
import { ErrorNotice } from './ErrorNotice.js';

const COPY_FEEDBACK_MS = 2200;

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy selection copy when clipboard permission is denied.
    }
  }
  if (typeof document === 'undefined') return false;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}

export function ConnectAiAssistantsView() {
  const t = useTranslation();
  const baseId = useId();
  const [config, setConfig] = useState<AiAssistantConfig | null>(null);
  const [loading, setLoading] = useState(() => Boolean(tryBridgeMethod('getAiAssistantConfig')));
  const [mutating, setMutating] = useState(false);
  const [error, setError] = useState<StructuredError | null>(null);
  const [snippetTab, setSnippetTab] = useState<AssistantSnippetTab>('json');
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    let active = true;
    const loadConfig = tryBridgeMethod('getAiAssistantConfig');
    if (!loadConfig) {
      return undefined;
    }
    void loadConfig()
      .then((loaded) => {
        if (!active) return;
        setConfig(loaded);
        setLoading(false);
      })
      .catch((cause) => {
        if (!active) return;
        setError(classifyError(cause));
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) {
        clearTimeout(copyTimerRef.current);
      }
    },
    [],
  );

  const allowedFolders = useMemo(() => config?.allowedFolders ?? [], [config]);
  const hasAllowedFolders = allowedFolders.length > 0;

  const snippet = useMemo(() => {
    if (!config || !hasAllowedFolders) return '';
    return formatAssistantSnippet(snippetTab, {
      launcher: config.launcher,
      allowedFolders,
    });
  }, [allowedFolders, config, hasAllowedFolders, snippetTab]);

  const handleAddFolder = useCallback(async () => {
    const pick = tryBridgeMethod('pickAiAllowedFolder');
    if (!pick || mutating) return;
    setMutating(true);
    setError(null);
    try {
      const result = await pick();
      if (!result.ok) {
        if (!result.canceled) setError(fromIpcFailure(result));
        return;
      }
      if (config) {
        setConfig({ ...config, allowedFolders: result.allowedFolders });
        return;
      }
      // The main process owns the launcher, so fetch it rather than guess one.
      const loadConfig = tryBridgeMethod('getAiAssistantConfig');
      if (loadConfig) setConfig(await loadConfig());
    } catch (cause) {
      setError(classifyError(cause));
    } finally {
      setMutating(false);
    }
  }, [config, mutating]);

  const handleRemoveFolder = useCallback(
    async (folder: string) => {
      const remove = tryBridgeMethod('removeAiAllowedFolder');
      if (!remove || mutating) return;
      setMutating(true);
      setError(null);
      try {
        const result = await remove(folder);
        if (!result.ok) {
          setError(fromIpcFailure(result));
          return;
        }
        setConfig((prev) =>
          prev ? { ...prev, allowedFolders: result.allowedFolders } : prev,
        );
      } catch (cause) {
        setError(classifyError(cause));
      } finally {
        setMutating(false);
      }
    },
    [mutating],
  );

  const handleCopy = useCallback(async () => {
    if (!snippet) return;
    setCopyError(false);
    const ok = await copyTextToClipboard(snippet);
    if (!ok) {
      setCopyError(true);
      return;
    }
    setCopied(true);
    if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => {
      setCopied(false);
      copyTimerRef.current = null;
    }, COPY_FEEDBACK_MS);
  }, [snippet]);

  const guardrails = useMemo(
    () => [
      t('shareConnect.aiGuardrailHidden'),
      t('shareConnect.aiGuardrailNoOverwrite'),
      t('shareConnect.aiGuardrailBundled'),
    ],
    [t],
  );

  const examplePrompts = useMemo(
    () => [
      t('shareConnect.aiPromptLandmark'),
      t('shareConnect.aiPromptMarkers'),
      t('shareConnect.aiPromptTagging'),
      t('shareConnect.aiPromptOverlayRender'),
    ],
    [t],
  );

  return (
    <div className="share-ai-body">
      <div className="share-ai-left">
        <section className="share-card share-ai-card" aria-labelledby={`${baseId}-folders-title`}>
          <h2 id={`${baseId}-folders-title`} className="share-card-title">
            {t('shareConnect.aiAllowedFoldersTitle')}
          </h2>
          <p className="share-card-desc">{t('shareConnect.aiAllowedFoldersDesc')}</p>

          {loading ? (
            <p className="share-ai-empty">{t('shareConnect.aiLoading')}</p>
          ) : hasAllowedFolders ? (
            <ul className="share-ai-folder-list" aria-label={t('shareConnect.aiAllowedFoldersTitle')}>
              {allowedFolders.map((folder) => (
                <li key={folder} className="share-ai-folder-row">
                  <span className="share-ai-folder-path" title={folder}>
                    {folder}
                  </span>
                  <button
                    type="button"
                    className="share-ai-remove-btn"
                    disabled={mutating}
                    aria-label={t('shareConnect.aiRemoveFolderAria', { folder })}
                    onClick={() => void handleRemoveFolder(folder)}
                  >
                    {t('shareConnect.aiRemoveFolder')}
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="share-ai-empty">{t('shareConnect.aiNoFolders')}</p>
          )}

          <button
            type="button"
            className="share-ai-add-btn"
            disabled={mutating}
            onClick={() => void handleAddFolder()}
          >
            <Plus size={14} aria-hidden="true" />
            <span>
              {hasAllowedFolders
                ? t('shareConnect.aiAllowAnotherFolder')
                : t('shareConnect.aiAllowFolder')}
            </span>
          </button>

          {error ? <ErrorNotice error={error} /> : null}
        </section>

        <section className="share-card share-ai-card" aria-labelledby={`${baseId}-guardrails-title`}>
          <h2 id={`${baseId}-guardrails-title`} className="share-card-title">
            {t('shareConnect.aiGuardrailsTitle')}
          </h2>
          <ul className="share-ai-guardrails">
            {guardrails.map((item) => (
              <li key={item} className="share-ai-guardrail-item">
                <Check size={14} className="share-ai-guardrail-icon" aria-hidden="true" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section
        className="share-card share-ai-connect-card"
        aria-labelledby={`${baseId}-connect-title`}
      >
        <div className="share-ai-connect-header">
          <div className="share-ai-connect-heading">
            <h2 id={`${baseId}-connect-title`} className="share-card-title">
              {t('shareConnect.aiConnectTitle')}
            </h2>
            <p className="share-card-desc">{t('shareConnect.aiConnectDesc')}</p>
          </div>

          <div
            className="share-ai-tabs"
            role="tablist"
            aria-label={t('shareConnect.aiSetupTabsLabel')}
          >
            <button
              type="button"
              role="tab"
              aria-selected={snippetTab === 'json'}
              className={`share-ai-tab${snippetTab === 'json' ? ' is-active' : ''}`}
              onClick={() => {
                setSnippetTab('json');
                setCopied(false);
                setCopyError(false);
              }}
            >
              {t('shareConnect.aiTabJson')}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={snippetTab === 'codex'}
              className={`share-ai-tab${snippetTab === 'codex' ? ' is-active' : ''}`}
              onClick={() => {
                setSnippetTab('codex');
                setCopied(false);
                setCopyError(false);
              }}
            >
              {t('shareConnect.aiTabCodex')}
            </button>
          </div>
        </div>

        <div className="share-ai-code-box" role="tabpanel">
          <div className="share-ai-code-actions">
            <button
              type="button"
              className="primary share-ai-copy-btn"
              disabled={!snippet}
              title={!snippet ? t('shareConnect.aiCopyDisabledHint') : undefined}
              onClick={() => void handleCopy()}
            >
              {copied ? <Check size={14} aria-hidden="true" /> : null}
              <span>{copied ? t('shareConnect.aiCopied') : t('shareConnect.aiCopy')}</span>
            </button>
          </div>

          {snippet ? (
            <pre className="share-ai-code">
              <code>{snippet}</code>
            </pre>
          ) : (
            <p className="share-ai-code-empty">{t('shareConnect.aiSnippetEmpty')}</p>
          )}
        </div>

        <div className="share-ai-status-line" role="status" aria-live="polite">
          {copied ? <span>{t('shareConnect.aiCopiedAnnouncement')}</span> : null}
          {copyError ? <span className="share-ai-copy-error">{t('shareConnect.aiCopyFailed')}</span> : null}
        </div>

        <div className="share-ai-prompts">
          <h3 className="share-ai-prompts-title">{t('shareConnect.aiPromptsTitle')}</h3>
          <div className="share-ai-prompts-grid">
            {examplePrompts.map((prompt) => (
              <p key={prompt} className="share-ai-prompt-card">
                {prompt}
              </p>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
