'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Plus, Tag, X } from 'lucide-react';

import { archiveTagKey } from 'drone-path-archive/tags';
import { leafName } from '../../shared/errors.js';
import type { ArchiveFlightClipDto, ArchiveTagEdit } from '../../shared/ipc.js';
import { useTranslation } from '../lib/i18n.js';
import { ArchiveTagLine } from './ArchiveTagLine.js';

interface ArchiveTagEditorProps {
  clip: ArchiveFlightClipDto;
  suggestions: readonly string[];
  onEdit: (edit: ArchiveTagEdit) => Promise<boolean>;
  onClose: () => void;
}

export function ArchiveTagEditor({ clip, suggestions, onEdit, onClose }: ArchiveTagEditorProps) {
  const t = useTranslation();
  const titleId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const tags = clip.tags ?? [];
  const keys = new Set(tags.map(archiveTagKey));
  const trimmed = draft.trim();
  const query = archiveTagKey(trimmed);
  const matches = suggestions.filter((tag) => {
    const key = archiveTagKey(tag);
    return !keys.has(key) && key.includes(query);
  }).slice(0, 4);

  useEffect(() => {
    input.current?.focus();
  }, []);

  async function edit(operation: ArchiveTagEdit['operation'], tag: string) {
    setBusy(true);
    try {
      if (await onEdit({ path: clip.path, operation, tag })) {
        if (operation === 'add') setDraft('');
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="archive-tag-editor" aria-labelledby={titleId}>
      <div className="archive-tag-editor-head">
        <Tag aria-hidden="true" />
        <div>
          <h3 id={titleId}>{t('archiveTags.tags')}</h3>
          <p title={clip.path}>{leafName(clip.path)}</p>
        </div>
        <button type="button" className="archive-tag-icon" aria-label={t('archiveTags.close')}
          title={t('archiveTags.close')} onClick={onClose}>
          <X aria-hidden="true" />
        </button>
      </div>
      {tags.length > 0 ? (
        <ArchiveTagLine label={t('archiveTags.tags')}>
          {tags.map((tag) => (
            <button key={archiveTagKey(tag)} className="archive-tag-chip" type="button" disabled={busy}
              title={t('archiveTags.removeTag', { tag })} aria-label={t('archiveTags.removeTag', { tag })}
              onClick={() => void edit('remove', tag)}>
              <span>{tag}</span><X aria-hidden="true" />
            </button>
          ))}
        </ArchiveTagLine>
      ) : null}
      <form className="archive-tag-form" onSubmit={(event) => {
        event.preventDefault();
        if (!busy && trimmed && !keys.has(query)) void edit('add', draft);
      }}>
        <input ref={input} type="text" aria-label={t('archiveTags.addPlaceholder')} placeholder={t('archiveTags.addPlaceholder')}
          value={draft} onChange={(event) => setDraft(event.target.value)} />
        <button type="submit" className="archive-tag-icon" aria-label={t('archiveTags.add')} title={t('archiveTags.add')}
          disabled={busy || !trimmed || keys.has(query)}>
          <Plus aria-hidden="true" />
        </button>
      </form>
      {matches.length > 0 ? (
        <div className="archive-tag-suggestions">
          <span>{t('archiveTags.suggestions')}</span>
          <ArchiveTagLine label={t('archiveTags.suggestions')}>
            {matches.map((tag) => (
              <button key={archiveTagKey(tag)} type="button" className="archive-tag-chip" disabled={busy}
                aria-label={t('archiveTags.addSuggestion', { tag })} title={tag}
                onClick={() => void edit('add', tag)}>
                <Plus aria-hidden="true" /><span>{tag}</span>
              </button>
            ))}
          </ArchiveTagLine>
        </div>
      ) : null}
    </section>
  );
}
