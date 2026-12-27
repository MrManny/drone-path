'use client';

import { useTranslation } from '../lib/i18n.js';
import { useId, useState } from 'react';
import type { InputHTMLAttributes, ReactNode } from 'react';

export interface DraftFieldProps<T> {
  label: string;
  value: string;
  inputProps?: Omit<
    InputHTMLAttributes<HTMLInputElement>,
    'id' | 'value' | 'aria-invalid' | 'aria-describedby' | 'onChange' | 'onBlur'
  >;
  parse: (raw: string) => { ok: true; value: T } | { ok: false };
  rule: string;
  hint?: string;
  suffix?: ReactNode;
  onValue: (value: T) => boolean;
  onInvalidChange?: (invalid: boolean) => void;
  keepInvalidDraft?: boolean;
  /** Commit on blur or Enter instead of on every valid keystroke. */
  commitOnBlur?: boolean;
}

export function DraftField<T>({
  label,
  value,
  inputProps,
  parse,
  rule,
  hint,
  suffix,
  onValue,
  onInvalidChange,
  keepInvalidDraft,
  commitOnBlur,
}: DraftFieldProps<T>) {
  const t = useTranslation();
  const id = useId();
  const messageId = `${id}-message`;
  const hintId = `${id}-hint`;
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);

  return (
    <div className="settings-row">
      <label className="settings-label" htmlFor={id}>
        {label}
      </label>
      <input
        {...inputProps}
        id={id}
        value={draft ?? value}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? messageId : hint ? hintId : undefined}
        onChange={(e) => {
          const raw = e.target.value;
          setDraft(raw);
          const parsed = parse(raw);
          const nextInvalid = !parsed.ok || (!commitOnBlur && !onValue(parsed.value));
          setInvalid(nextInvalid);
          if (nextInvalid !== invalid) onInvalidChange?.(nextInvalid);
        }}
        onBlur={() => {
          if (invalid && keepInvalidDraft) return;
          if (commitOnBlur && !invalid && draft !== null) {
            const parsed = parse(draft);
            if (parsed.ok) onValue(parsed.value);
          }
          setDraft(null);
          setInvalid(false);
          if (invalid) onInvalidChange?.(false);
        }}
        onKeyDown={
          commitOnBlur
            ? (e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
              }
            : inputProps?.onKeyDown
        }
      />
      {suffix}
      <span
        className={invalid ? 'field-message' : 'sr-only'}
        id={messageId}
        aria-live="polite"
        aria-atomic="true"
      >
        {invalid ? t('field.mustBe', { rule }) : ''}
      </span>
      {!invalid && hint ? (
        <span className="hint" id={hintId}>
          {hint}
        </span>
      ) : null}
    </div>
  );
}
