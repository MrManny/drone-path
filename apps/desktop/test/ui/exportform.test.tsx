// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { EncodeSettings } from 'drone-path-engine/config';
import type { ExportFormProps } from '../../ui/components/ExportForm.js';
import { ExportForm } from '../../ui/components/ExportForm.js';
import type { ExportForm as ExportFormState } from '../../ui/lib/exportstate.js';

afterEach(cleanup);

const FORM: ExportFormState = { width: 768, height: 768 };
const ENCODE: EncodeSettings = { codec: 'h264', quality: 'high', preset: 'medium' };

function renderForm(overrides: Partial<ExportFormProps> = {}) {
  const dispatch = overrides.dispatch ?? vi.fn();
  const onEncoderChange = overrides.onEncoderChange ?? vi.fn();
  render(
    <ExportForm
      form={FORM}
      encode={ENCODE}
      error={null}
      notice={null}
      {...overrides}
      dispatch={dispatch}
      onEncoderChange={onEncoderChange}
    />,
  );
  return { dispatch, onEncoderChange };
}

describe('ExportForm groups', () => {
  it('renders only Output and encoding with no Export range fieldset', () => {
    renderForm();
    expect(screen.queryByRole('group', { name: 'Export range' })).toBeNull();
    expect(screen.getByRole('group', { name: 'Output and encoding' })).toBeTruthy();
  });
});

describe('ExportForm dimensions', () => {
  it('shows the px unit on both fields', () => {
    renderForm();
    expect(screen.getByLabelText('Width')).toBeTruthy();
    expect(screen.getByLabelText('Height')).toBeTruthy();
    expect(screen.getAllByText('px')).toHaveLength(2);
  });

  it('commits a valid width through the dispatch', () => {
    const { dispatch } = renderForm();
    fireEvent.change(screen.getByLabelText('Width'), { target: { value: '800' } });
    expect(dispatch).toHaveBeenCalledWith({ type: 'setWidth', width: 800 });
    expect(screen.queryByText('Must be at least 64 px.')).toBeNull();
  });

  it.for(['Width', 'Height'])('rejects a small %s and keeps the px unit', (label) => {
    const { dispatch } = renderForm();
    const field = screen.getByLabelText<HTMLInputElement>(label);
    fireEvent.change(field, { target: { value: '10' } });
    expect(screen.getByText('Must be at least 64 px.')).toBeTruthy();
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(field.parentElement?.querySelector('.field-unit')?.textContent).toBe('px');
    expect(dispatch).not.toHaveBeenCalled();
  });
});

describe('ExportForm encoding', () => {
  it('shows the encoder vocabulary values in plain words', () => {
    renderForm({ encode: { codec: 'h265', quality: 'low', preset: 'veryfast' } });
    expect(screen.getByLabelText<HTMLSelectElement>('Codec').value).toBe('h265');
    expect(screen.getByLabelText<HTMLSelectElement>('Quality').value).toBe('low');
    expect(screen.getByLabelText<HTMLSelectElement>('Encoding preset').value).toBe('veryfast');
    expect(screen.getByRole('option', { name: 'H.265' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Near-lossless' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Balanced' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Faster' })).toBeTruthy();
  });

  it('reports each change back as vocabulary values', () => {
    const { onEncoderChange } = renderForm();
    fireEvent.change(screen.getByLabelText('Codec'), { target: { value: 'h265' } });
    expect(onEncoderChange).toHaveBeenLastCalledWith({ codec: 'h265' });
    fireEvent.change(screen.getByLabelText('Quality'), { target: { value: 'near-lossless' } });
    expect(onEncoderChange).toHaveBeenLastCalledWith({ quality: 'near-lossless' });
    fireEvent.change(screen.getByLabelText('Encoding preset'), { target: { value: 'veryfast' } });
    expect(onEncoderChange).toHaveBeenLastCalledWith({ preset: 'veryfast' });
  });
});

describe('ExportForm notices', () => {
  it('shows a failure message', () => {
    renderForm({ error: { code: 'BACKEND_ERROR', detail: 'the app backend went away' } });
    expect(screen.getByText('BACKEND_ERROR: the app backend went away')).toBeTruthy();
  });

  it('shows the outcome notice as a status message', () => {
    renderForm({ notice: 'Export canceled; its unfinished file was removed.' });
    const notice = screen
      .getByText('Export canceled; its unfinished file was removed.')
      .closest('.notice');
    expect(notice?.className).toContain('notice-info');
    expect(notice?.getAttribute('role')).toBe('status');
  });
});

describe('ExportForm scan hierarchy', () => {
  it('runs the output-size fields above the encoding controls', () => {
    renderForm();
    const how = screen.getByRole('group', { name: 'Output and encoding' });
    const labels = [...how.querySelectorAll('.settings-label')].map((el) => el.textContent);
    expect(labels).toEqual(['Width', 'Height', 'Codec', 'Quality', 'Encoding preset']);
    expect(how.querySelectorAll('.export-size .settings-row')).toHaveLength(2);
    expect(how.querySelectorAll('.export-encode .settings-row')).toHaveLength(3);
  });
});
