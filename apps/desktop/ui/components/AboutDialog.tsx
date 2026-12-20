'use client';

import { ArrowUpRight } from 'lucide-react';

import appIcon from '../../build/icons/128x128.png';
import { aboutContent } from '../lib/abouttext.js';
import type { BuildGit } from '../lib/buildversion.js';
import { useTranslation } from '../lib/i18n.js';
import { DialogShell } from './DialogShell.js';

type ImageAsset = string | { src: string };

function assetSrc(asset: ImageAsset): string {
  return typeof asset === 'string' ? asset : asset.src;
}

interface AboutDialogProps {
  version: string;
  git: BuildGit | null;
  onClose: () => void;
}

export function AboutDialog({ version, git, onClose }: AboutDialogProps) {
  const t = useTranslation();
  const content = aboutContent(version, git, t);
  return (
    <DialogShell title={t('aboutDialog.about')} onClose={onClose} panelClass="about-panel">
      <div className="about-body">
        <div className="about-identity">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            className="about-icon"
            src={assetSrc(appIcon)}
            alt=""
            width={48}
            height={48}
          />
          <div className="about-identity-text">
            <div className="about-name">{t('app.title')}</div>
            <p className="about-meta">
              <span className="about-version">{content.versionLine}</span>
              <span aria-hidden="true"> · </span>
              <span className="about-license">{content.licenseLine}</span>
            </p>
          </div>
        </div>
        <p className="about-desc">{t('aboutDialog.description')}</p>
        <div className="about-links">
          <a
            className="about-link"
            href={content.websiteUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <ArrowUpRight size={15} aria-hidden="true" />
            {new URL(content.websiteUrl).hostname}
          </a>
          <a
            className="about-link"
            href={content.repoUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <ArrowUpRight size={15} aria-hidden="true" />
            {content.repoLabel}
          </a>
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
