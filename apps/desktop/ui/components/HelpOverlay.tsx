'use client';

import { useLocale, useTranslation } from '../lib/i18n.js';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { MouseEvent } from 'react';

import type { ManualBundle } from 'drone-path-tooling/manual/model';
import { DialogShell } from './DialogShell.js';

interface HelpOverlayProps {
  bundle: ManualBundle;
  onClose: () => void;
}

export function HelpOverlay({ bundle, onClose }: HelpOverlayProps) {
  const t = useTranslation();
  const locale = useLocale();
  const startSlug = bundle.pages['index'] ? 'index' : (bundle.nav[0]?.slug ?? '');
  const [slug, setSlug] = useState(startSlug);
  const [anchor, setAnchor] = useState<{ id: string } | null>(null);
  const articleRef = useRef<HTMLElement | null>(null);
  const page = bundle.pages[slug];
  const contentHtml = page?.html ?? '';
  const sectionHeadings = useMemo(
    () => (page?.headings ?? []).filter((heading) => heading.level >= 2),
    [page],
  );
  const [selectedSection, setSelectedSection] = useState<string>(
    () => sectionHeadings[0]?.id ?? '',
  );
  const activeSection = sectionHeadings.some((h) => h.id === selectedSection)
    ? selectedSection
    : (sectionHeadings[0]?.id ?? '');

  const scrollToHeadingId = useCallback((id: string) => {
    const target = [...(articleRef.current?.querySelectorAll('[id]') ?? [])].find(
      (node) => node.id === id,
    );
    target?.scrollIntoView?.({ block: 'start' });
  }, []);

  useEffect(() => {
    if (anchor === null) {
      articleRef.current?.scrollTo?.({ top: 0 });
      return;
    }
    scrollToHeadingId(anchor.id);
  }, [anchor, slug, scrollToHeadingId]);

  const onSelectPage = useCallback(
    (nextSlug: string) => {
      const nextHeadings = (bundle.pages[nextSlug]?.headings ?? []).filter((h) => h.level >= 2);
      setAnchor(null);
      setSlug(nextSlug);
      setSelectedSection(nextHeadings[0]?.id ?? '');
    },
    [bundle.pages],
  );

  const onSectionChange = useCallback((id: string) => {
    setSelectedSection(id);
    setAnchor({ id });
  }, []);

  const onArticleScroll = useCallback(() => {
    const article = articleRef.current;
    if (!article || sectionHeadings.length === 0) return;
    const articleTop = article.getBoundingClientRect().top;
    let current = sectionHeadings[0].id;
    for (const heading of sectionHeadings) {
      const element = [...article.querySelectorAll('[id]')].find((node) => node.id === heading.id);
      if (!element) continue;
      if (element.getBoundingClientRect().top - articleTop <= 48) {
        current = heading.id;
      }
    }
    setSelectedSection(current);
  }, [sectionHeadings]);

  const onContentClick = useCallback(
    (event: MouseEvent<HTMLElement>) => {
      const link = (event.target as HTMLElement).closest('a');
      if (!link) return;
      const target = link.dataset['manualSlug'];
      if (target === undefined) {
        if (link.target !== '_blank') event.preventDefault();
        return;
      }
      event.preventDefault();
      if (target in bundle.pages) {
        const id = link.dataset['manualAnchor'];
        const nextHeadings = (bundle.pages[target]?.headings ?? []).filter((h) => h.level >= 2);
        setAnchor(id === undefined ? null : { id });
        setSelectedSection(id ?? nextHeadings[0]?.id ?? '');
        setSlug(target);
      }
    },
    [bundle.pages],
  );

  return (
    <DialogShell
      title={t('helpOverlay.help')}
      subtitle={t('helpOverlay.subtitle')}
      panelClass="help-panel"
      onClose={onClose}
    >
      <div className="help-body">
        <nav className="help-nav" aria-label={t('helpOverlay.manualPages')}>
          {bundle.nav.map((entry) => (
            <a
              key={entry.slug}
              href={`#manual/${entry.slug}`}
              aria-current={entry.slug === slug ? 'page' : undefined}
              onClick={(e) => {
                e.preventDefault();
                onSelectPage(entry.slug);
              }}
            >
              <span className="help-nav-bar" aria-hidden="true" />
              <span lang={locale}>{entry.label}</span>
            </a>
          ))}
        </nav>
        <div className="help-reader">
          <div className="help-reader-head">
            <span className="help-page-title" lang={locale}>
              {page?.title ?? ''}
            </span>
            {sectionHeadings.length > 0 ? (
              <select
                lang={locale}
                className="help-section-select"
                aria-label={t('helpOverlay.jumpToSection')}
                value={activeSection}
                onChange={(e) => onSectionChange(e.target.value)}
              >
                {sectionHeadings.map((heading) => (
                  <option key={heading.id} value={heading.id}>
                    {heading.level === 2
                      ? heading.text
                      : `${'\u00a0\u00a0'.repeat(heading.level - 2)}${heading.text}`}
                  </option>
                ))}
              </select>
            ) : null}
          </div>
          <article
            ref={articleRef}
            className="help-content"
            lang={locale}
            onClick={onContentClick}
            onScroll={onArticleScroll}
            dangerouslySetInnerHTML={{ __html: contentHtml }}
          />
        </div>
      </div>
      <div className="dialog-actions">
        <button type="button" className="dialog-primary" onClick={onClose}>
          {t('dialogClose.close')}
        </button>
      </div>
    </DialogShell>
  );
}
