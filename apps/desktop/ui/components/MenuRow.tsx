'use client';

import { Check, ChevronRight } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from '../lib/i18n.js';
import type { ReactNode, Ref } from 'react';

export interface MenuRowProps {
  label: string;
  /** Right-aligned shortcut hint, hidden from the accessible name. */
  hint?: string;
  /** Current value of a submenu, separate from the command name. */
  value?: string;
  title?: string;
  icon: ReactNode;
  active: boolean;
  disabled: boolean;
  /** When defined, renders as a checkable item with an aria-checked indicator. */
  checked?: boolean;
  /** Explicit ARIA menu item role; defaults to menuitem or menuitemcheckbox when checked is defined. */
  role?: 'menuitem' | 'menuitemcheckbox' | 'menuitemradio';
  /** True when this row owns a nested submenu. */
  hasSubmenu?: boolean;
  /** True while the row's nested submenu is expanded. */
  submenuOpen?: boolean;
  onHover: () => void;
  onActivate: () => void;
  /** Roving focus target for the live row (aria-activedescendant is not used). */
  buttonRef?: Ref<HTMLButtonElement>;
}

export function MenuRow({
  label,
  hint,
  value,
  title,
  icon,
  active,
  disabled,
  checked,
  role,
  hasSubmenu = false,
  submenuOpen = false,
  onHover,
  onActivate,
  buttonRef,
}: MenuRowProps) {
  const t = useTranslation();
  const valueId = useId();
  // aria-disabled instead of the disabled attribute: a disabled button cannot
  // hold focus, but the APG menu pattern keeps the highlight's focus on the
  // row so it is announced. Activation stays guarded in the handlers.
  return (
    <button
      type="button"
      ref={buttonRef}
      role={role ?? (checked === undefined ? 'menuitem' : 'menuitemcheckbox')}
      aria-checked={checked}
      aria-haspopup={hasSubmenu ? 'menu' : undefined}
      aria-expanded={hasSubmenu ? submenuOpen : undefined}
      aria-disabled={disabled || undefined}
      aria-describedby={value ? valueId : undefined}
      className={`menu-row${active ? ' active' : ''}`}
      tabIndex={-1}
      title={title}
      aria-keyshortcuts={hint?.replace('Ctrl+', 'Control+')}
      onClick={disabled ? undefined : onActivate}
      onMouseEnter={disabled ? undefined : onHover}
    >
      <span className="menu-selbar" aria-hidden="true" />
      <span className="menu-item-icon">{icon}</span>
      <span className="menu-item-label">{label}</span>
      {checked ? <Check size={14} className="menu-item-check" aria-hidden="true" /> : null}
      {value ? (
        <span id={valueId} className="menu-item-value" aria-hidden="true">
          {value}
        </span>
      ) : null}
      {hasSubmenu ? <ChevronRight size={14} className="menu-item-chevron" aria-hidden="true" /> : null}
      {hint ? (
        <span className="menu-item-hint" aria-hidden="true">
          {hint === 'Ctrl+O' ? t('menuBar.openShortcut') : hint}
        </span>
      ) : null}
    </button>
  );
}
