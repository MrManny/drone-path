'use client';

import { useTranslation } from '../lib/i18n.js';
import type { Codec, EncodeSettings, EncoderPreset, Quality } from 'drone-path-engine/config';
import {
  CODEC_VALUES,
  MIN_DIMENSION,
  ENCODER_PRESET_VALUES,
  QUALITY_VALUES,
  isValidDimensions,
} from 'drone-path-engine/config';
import type { StructuredError } from '../../shared/errors.js';
import type { ExportEvent, ExportForm as ExportFormState } from '../lib/exportstate.js';
import { ErrorNotice } from './ErrorNotice.js';
import { Notice } from './Notice.js';
import { NumberField } from './NumberField.js';
import { SelectField } from './SelectField.js';

export interface ExportFormProps {
  form: ExportFormState;
  encode: EncodeSettings;
  error: StructuredError | null;
  notice: string | null;
  dispatch: (event: ExportEvent) => void;
  onEncoderChange: (patch: Partial<EncodeSettings>) => void;
  onDimensionInvalidChange?: (dimension: 'width' | 'height', invalid: boolean) => void;
}

const CODEC_LABELS: Record<Codec, string> = {
  h264: 'H.264',
  h265: 'H.265',
};

export function ExportForm({
  form,
  encode,
  error,
  notice,
  dispatch,
  onEncoderChange,
  onDimensionInvalidChange,
}: ExportFormProps) {
  const t = useTranslation();
  const qualities: Record<Quality, string> = {
    'near-lossless': t('exportForm.nearLossless'),
    high: t('exportForm.highQuality'),
    medium: t('exportForm.mediumQuality'),
    low: t('exportForm.lowQuality'),
  };
  const presets: Record<EncoderPreset, string> = {
    medium: t('exportForm.balanced'),
    veryfast: t('exportForm.faster'),
  };
  return (
    <>
      <fieldset className="settings-group export-form-group" aria-label={t('exportForm.outputAndEncoding')}>
        <div className="export-section-heading">{t('exportForm.outputSize')}</div>
        <div className="export-size-grid">
          <NumberField
            label={t('exportForm.width')}
            value={form.width}
            min={MIN_DIMENSION}
            rule={t('exportForm.minimumDimension', { minimum: MIN_DIMENSION })}
            unit={t('exportForm.px')}
            onInvalidChange={(invalid) => onDimensionInvalidChange?.('width', invalid)}
            keepInvalidDraft
            onValue={(width) => {
              if (!isValidDimensions(width, form.height)) return false;
              dispatch({ type: 'setWidth', width });
              return true;
            }}
          />
          <NumberField
            label={t('exportForm.height')}
            value={form.height}
            min={MIN_DIMENSION}
            rule={t('exportForm.minimumDimension', { minimum: MIN_DIMENSION })}
            unit={t('exportForm.px')}
            onInvalidChange={(invalid) => onDimensionInvalidChange?.('height', invalid)}
            keepInvalidDraft
            onValue={(height) => {
              if (!isValidDimensions(form.width, height)) return false;
              dispatch({ type: 'setHeight', height });
              return true;
            }}
          />
        </div>
        <div className="export-section-divider" />
        <div className="export-section-heading">{t('exportForm.encoding')}</div>
        <div className="export-encode">
          <SelectField
            label={t('exportForm.codec')}
            value={encode.codec}
            options={CODEC_VALUES.map((value) => ({ value, label: CODEC_LABELS[value] }))}
            onValue={(codec) => onEncoderChange({ codec: codec as Codec })}
          />
          <SelectField
            label={t('exportForm.quality')}
            value={encode.quality}
            options={QUALITY_VALUES.map((value) => ({ value, label: qualities[value] }))}
            onValue={(quality) => onEncoderChange({ quality: quality as Quality })}
          />
          <SelectField
            label={t('exportForm.encodingPreset')}
            value={encode.preset}
            options={ENCODER_PRESET_VALUES.map((value) => ({ value, label: presets[value] }))}
            onValue={(preset) => onEncoderChange({ preset: preset as EncoderPreset })}
          />
        </div>
      </fieldset>

      {error ? <ErrorNotice error={error} /> : null}
      {notice ? <Notice tone="info">{notice}</Notice> : null}
    </>
  );
}
