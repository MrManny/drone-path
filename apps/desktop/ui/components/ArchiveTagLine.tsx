'use client';

import { Children, isValidElement, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { useTranslation } from '../lib/i18n.js';

export function ArchiveTagLine({ children, label }: { children: ReactNode; label: string }) {
  const t = useTranslation();
  const list = useRef<HTMLUListElement>(null);
  const measureToggle = useRef<HTMLButtonElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [hiddenCount, setHiddenCount] = useState(0);
  // Parents rebuild the chip array on every render; keying the layout effect on
  // the chip keys keeps it from re-measuring and rebuilding the observer when the
  // tag set is unchanged. The observer already catches chip size changes.
  const chipKeys = Children.toArray(children)
    .map((chip, index) => (isValidElement(chip) ? String(chip.key) : String(index)))
    .join('\u0000');

  useLayoutEffect(() => {
    const row = list.current;
    const toggle = measureToggle.current;
    if (!row || !toggle) return;
    const items = [...row.querySelectorAll<HTMLElement>(':scope > .archive-tag-line-item')];

    const measure = () => {
      const available = row.getBoundingClientRect().width;
      if (!available) return;
      const gap = Number.parseFloat(getComputedStyle(row).columnGap) || 0;
      const widths = items.map((item) => item.getBoundingClientRect().width + gap);
      let used = widths.reduce((sum, width) => sum + width, 0);
      let hidden = 0;
      if (used - gap > available) {
        do {
          used -= widths[widths.length - ++hidden];
          toggle.textContent = t('archiveTags.more', { count: hidden });
        } while (hidden < widths.length && used + toggle.getBoundingClientRect().width > available);
      }
      setHiddenCount(hidden);
      if (hidden === 0) setExpanded(false);
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    items.forEach((item) => observer.observe(item));
    return () => observer.disconnect();
  }, [chipKeys, t]);

  const visibleCount = Children.count(children) - hiddenCount;
  return (
    <ul ref={list} className="archive-tag-line" aria-label={label} data-expanded={expanded}>
      {Children.map(children, (chip, index) => {
        const retracted = !expanded && index >= visibleCount;
        return (
          <li className="archive-tag-line-item" data-retracted={retracted}
            aria-hidden={retracted || undefined} inert={retracted}>
            {chip}
          </li>
        );
      })}
      {hiddenCount > 0 ? (
        <li>
          <button type="button" className="archive-tag-chip" aria-expanded={expanded}
            onClick={(event) => {
              event.stopPropagation();
              setExpanded((previous) => !previous);
            }}>
            {expanded ? t('archiveTags.showLess') : t('archiveTags.more', { count: hiddenCount })}
          </button>
        </li>
      ) : null}
      <li className="archive-tag-line-measure" aria-hidden="true">
        <button ref={measureToggle} type="button" className="archive-tag-chip" tabIndex={-1} />
      </li>
    </ul>
  );
}
