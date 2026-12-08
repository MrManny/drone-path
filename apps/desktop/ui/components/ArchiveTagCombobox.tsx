'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import type { KeyboardEvent, ReactNode, Ref } from 'react';

import { matchArchiveTags } from '../lib/archivetagsuggestions.js';
import type { ArchiveTagSuggestion } from '../lib/archivetagsuggestions.js';
import { useTranslation } from '../lib/i18n.js';

interface ArchiveTagComboboxProps {
  inputRef?: Ref<HTMLInputElement>;
  type?: 'search' | 'text';
  label: string;
  value: string;
  suggestions: readonly ArchiveTagSuggestion[];
  excluded: readonly string[];
  disabled?: boolean;
  leadingIcon?: ReactNode;
  onChange: (value: string) => void;
  onPick: (tag: string) => void;
}

export function ArchiveTagCombobox({
  inputRef, type = 'text', label, value, suggestions, excluded, disabled, leadingIcon, onChange, onPick,
}: ArchiveTagComboboxProps) {
  const t = useTranslation();
  const listId = useId();
  const [show, setShow] = useState(false);
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const matches = useMemo(() => matchArchiveTags(suggestions, value, excluded), [suggestions, value, excluded]);
  const open = show && !disabled && matches.length > 0;
  const active = open ? matches.findIndex(({ tag }) => tag === activeTag) : -1;
  const activeId = active < 0 ? undefined : `${listId}-${active}`;

  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView?.({ block: 'nearest' });
  }, [activeId]);

  function close() {
    setShow(false);
    setActiveTag(null);
  }

  function pick(tag: string) {
    close();
    onPick(tag);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (disabled || event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && matches.length > 0) {
      event.preventDefault();
      const offset = event.key === 'ArrowDown' ? 1 : -1;
      const base = active < 0 && offset === -1 ? 0 : active;
      const next = (base + offset + matches.length) % matches.length;
      setShow(true);
      setActiveTag(matches[next].tag);
    } else if (event.key === 'Enter' && active >= 0) {
      event.preventDefault();
      pick(matches[active].tag);
    } else if (event.key === 'Escape' && open) {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  }

  return (
    <div className={`archive-tag-combobox${leadingIcon ? ' has-icon' : ''}`}>
      {leadingIcon ? (
        <span className="archive-tag-combobox-icon" aria-hidden="true">{leadingIcon}</span>
      ) : null}
      <input
        ref={inputRef}
        type={type}
        role="combobox"
        aria-label={label}
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={activeId}
        aria-disabled={disabled}
        placeholder={label}
        value={value}
        readOnly={disabled}
        onChange={(event) => {
          setShow(true);
          setActiveTag(null);
          onChange(event.target.value);
        }}
        onFocus={() => setShow(true)}
        onBlur={close}
        onKeyDown={handleKeyDown}
      />
      <ul id={listId} role="listbox" aria-label={t('archiveTags.suggestions')} hidden={!open}
        className="archive-tag-options">
        {matches.map(({ tag, count }, index) => (
          <li
            key={tag}
            id={`${listId}-${index}`}
            role="option"
            aria-labelledby={`${listId}-${index}-tag ${listId}-${index}-count`}
            aria-selected={index === active}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => pick(tag)}
          >
            <span id={`${listId}-${index}-tag`} title={tag}>{tag}</span>
            <span id={`${listId}-${index}-count`}>{t('archiveWorkspace.recordingCount', { count })}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
