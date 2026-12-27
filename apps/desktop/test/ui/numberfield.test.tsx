// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { NumberField } from '../../ui/components/NumberField.js';
import type { NumberFieldProps } from '../../ui/components/NumberField.js';

afterEach(cleanup);

function renderZoom(overrides: Partial<NumberFieldProps> = {}) {
  const onValue = overrides.onValue ?? vi.fn(() => true);
  render(
    <NumberField
      label="Zoom"
      value={0}
      min={0}
      rule="at least 0"
      hint="0 = auto-fit"
      {...overrides}
      onValue={onValue}
    />,
  );
  return { input: screen.getByLabelText<HTMLInputElement>('Zoom'), onValue };
}

describe.each(['1', '2.5', '1000'])('a valid value %s', (value) => {
  it('commits, keeps the hint and shows no message', () => {
    const { input, onValue } = renderZoom();
    fireEvent.change(input, { target: { value } });
    expect(onValue).toHaveBeenCalledWith(Number(value));
    expect(input.getAttribute('aria-invalid')).toBeNull();
    expect(screen.queryByText('Must be at least 0.')).toBeNull();
    expect(screen.getByText('0 = auto-fit')).toBeTruthy();
  });
});

describe.each([
  { value: '-1', description: 'a negative number' },
  { value: '', description: 'an empty field' },
])('a rejected value for $description', ({ value }) => {
  it('names the rule, marks the field invalid and commits nothing', () => {
    const { input, onValue } = renderZoom();
    const live = document.querySelector('[aria-live="polite"]') as HTMLElement;
    expect(live).toBeTruthy();
    expect(live.textContent).toBe('');
    expect(getComputedStyle(live).display).not.toBe('none');
    fireEvent.change(input, { target: { value } });
    const message = screen.getByText('Must be at least 0.');
    expect(message).toBe(live);
    expect(onValue).not.toHaveBeenCalled();
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe(message.id);
    expect(message.getAttribute('aria-live')).toBe('polite');
    expect(input.value).toBe(value);
    expect(screen.queryByText('0 = auto-fit')).toBeNull();
  });
});

describe('NumberField message lifecycle', () => {
  it('keeps the message until the value becomes valid', () => {
    const { input, onValue } = renderZoom();
    fireEvent.change(input, { target: { value: '-1' } });
    expect(screen.getByText('Must be at least 0.')).toBeTruthy();
    fireEvent.change(input, { target: { value: '3' } });
    expect(screen.queryByText('Must be at least 0.')).toBeNull();
    expect(input.getAttribute('aria-invalid')).toBeNull();
    expect(onValue).toHaveBeenLastCalledWith(3);
  });

  it('puts the hint in aria-describedby (#238)', () => {
    const { input } = renderZoom();
    const hint = screen.getByText('0 = auto-fit');
    expect(hint.id).not.toBe('');
    expect(input.getAttribute('aria-describedby')).toBe(hint.id);
  });

  it('clears the message and reverts the draft on blur', () => {
    const { input } = renderZoom({ value: 2 });
    fireEvent.change(input, { target: { value: '-1' } });
    fireEvent.blur(input);
    expect(screen.queryByText('Must be at least 0.')).toBeNull();
    expect(input.getAttribute('aria-invalid')).toBeNull();
    expect(input.value).toBe('2');
  });
});

describe.each([
  { label: 'Width', rule: 'at least 64 px', value: '10' },
  { label: 'Height', rule: 'at least 64 px', value: '63' },
])('$label below its minimum', ({ label, rule, value }) => {
  it('names the minimum the config enforces', () => {
    render(
      <NumberField label={label} value={768} min={64} rule={rule} hint="px" onValue={() => true} />,
    );
    const input = screen.getByLabelText<HTMLInputElement>(label);
    fireEvent.change(input, { target: { value } });
    expect(screen.getByText(`Must be ${rule}.`)).toBeTruthy();
    expect(input.getAttribute('aria-invalid')).toBe('true');
  });
});

describe.each([
  { value: '3841', committed: false },
  { value: '3840', committed: true },
])('a value of $value with a maximum of 3840', ({ value, committed }) => {
  it(committed ? 'commits at the maximum' : 'names the rule and commits nothing above it', () => {
    const { input, onValue } = renderZoom({ min: 320, max: 3840, rule: 'between 320 and 3840' });
    fireEvent.change(input, { target: { value } });
    expect(onValue).toHaveBeenCalledTimes(committed ? 1 : 0);
    expect(screen.queryByText('Must be between 320 and 3840.') === null).toBe(committed);
    expect(input.getAttribute('max')).toBe('3840');
  });
});

describe('NumberField with commitOnBlur', () => {
  it('commits only the final valid value on blur', () => {
    const { input, onValue } = renderZoom({ commitOnBlur: true });
    fireEvent.change(input, { target: { value: '4' } });
    fireEvent.change(input, { target: { value: '40' } });
    expect(onValue).not.toHaveBeenCalled();
    fireEvent.blur(input);
    expect(onValue).toHaveBeenCalledTimes(1);
    expect(onValue).toHaveBeenCalledWith(40);
  });

  it('commits on Enter', () => {
    const { input, onValue } = renderZoom({ commitOnBlur: true });
    input.focus();
    fireEvent.change(input, { target: { value: '7' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onValue).toHaveBeenCalledWith(7);
  });

  it('reverts an invalid draft on blur without committing', () => {
    const { input, onValue } = renderZoom({ value: 2, commitOnBlur: true });
    fireEvent.change(input, { target: { value: '-1' } });
    expect(screen.getByText('Must be at least 0.')).toBeTruthy();
    fireEvent.blur(input);
    expect(onValue).not.toHaveBeenCalled();
    expect(input.value).toBe('2');
  });
});

describe('NumberField when the settings reject a value the minimum allows', () => {
  it('marks the field invalid instead of committing it', () => {
    const { input, onValue } = renderZoom({ onValue: vi.fn(() => false) });
    fireEvent.change(input, { target: { value: '5' } });
    expect(onValue).toHaveBeenCalledWith(5);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText('Must be at least 0.')).toBeTruthy();
  });
});
