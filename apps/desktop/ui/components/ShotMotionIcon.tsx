'use client';

import type { ReactNode } from 'react';
import type { ShotType } from 'drone-path-core/shot-segmentation';
import { SHOT_ICON_SIZE_PX } from '../lib/shotmotion.js';

export interface ShotMotionIconProps {
  type: ShotType;
  size?: number;
  className?: string;
}

function renderMotionGlyph(type: ShotType): ReactNode {
  switch (type) {
    case 'takeoff':
      return (
        <>
          <path d="M3 13h10" />
          <path d="M8 10V3" />
          <path d="M5 6l3-3 3 3" />
        </>
      );
    case 'landing':
      return (
        <>
          <path d="M3 13h10" />
          <path d="M8 3v7" />
          <path d="M5 7l3 3 3-3" />
        </>
      );
    case 'hover':
      return (
        <>
          <path d="M2.5 8h3M10.5 8h3" />
          <circle cx="8" cy="8" r="2.2" />
        </>
      );
    case 'smooth-glide':
      return (
        <>
          <path d="M2.5 10.5C5.5 10.5 6.5 5.5 13 5.5" />
          <path d="M10.5 3.2L13 5.5l-2.5 2.3" />
        </>
      );
    case 'orbit':
      return (
        <>
          <circle cx="8" cy="8" r="1.4" />
          <path d="M12.5 8A4.5 4.5 0 1 1 11.2 4.8" />
          <path d="M9.2 4.8h2v-2" />
        </>
      );
    case 'gimbal-reveal':
      return (
        <>
          <path d="M3 12.5h9.5" />
          <path d="M3 12.5L9.5 5" />
          <path d="M11.5 10A7.5 7.5 0 0 0 10.2 6" />
          <path d="M8.7 6.8l1.5-.8.8 1.6" />
        </>
      );
    case 'reposition':
      return (
        <>
          <path d="M3 11.5h4.5v-7H13" />
          <path d="M10.5 2.2L13 4.5l-2.5 2.3" />
        </>
      );
  }
}

/** Decorative motion symbol for a drone shot category, paired with labels or tooltips. */
export function ShotMotionIcon({
  type,
  size = SHOT_ICON_SIZE_PX,
  className,
}: ShotMotionIconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      data-motion-icon={type}
      className={className}
    >
      {renderMotionGlyph(type)}
    </svg>
  );
}
