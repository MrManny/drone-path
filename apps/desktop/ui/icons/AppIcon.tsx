// Drone Path app icon, matching apps/desktop/build/icon-master.svg.
export function AppIcon({ size = 24 }: { size?: number }) {
  return (
    <svg viewBox="0 0 32 32" width={size} height={size} aria-hidden="true">
      <circle cx="16" cy="16" r="14.8" fill="#232323" />
      <g transform="rotate(30 16 16) translate(16 16) scale(.8) translate(-16 -16)">
        <path fill="#e87f54" d="M14 4h4l0.8 3v18l-0.8 3h-4l-0.8-3V7Z" />
        <g fill="#e87f54" fillRule="evenodd">
          <path d="M8.5 3a7 7 0 1 1 0 14 7 7 0 0 1 0-14Zm0 2.4a4.6 4.6 0 1 0 0 9.2 4.6 4.6 0 0 0 0-9.2Z" />
          <path d="M23.5 3a7 7 0 1 1 0 14 7 7 0 0 1 0-14Zm0 2.4a4.6 4.6 0 1 0 0 9.2 4.6 4.6 0 0 0 0-9.2Z" />
          <path d="M8.5 15a7 7 0 1 1 0 14 7 7 0 0 1 0-14Zm0 2.4a4.6 4.6 0 1 0 0 9.2 4.6 4.6 0 0 0 0-9.2Z" />
          <path d="M23.5 15a7 7 0 1 1 0 14 7 7 0 0 1 0-14Zm0 2.4a4.6 4.6 0 1 0 0 9.2 4.6 4.6 0 0 0 0-9.2Z" />
        </g>
        <path fill="#ee9e7e" d="M15.5 7h1a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1Z" />
        <g fill="none" stroke="#ee9e7e" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
          <path d="M8.5 7.7V10l-2 1.15m2-1.15 2 1.15m13-3.45V10l-2 1.15m2-1.15 2 1.15M8.5 19.7V22l-2 1.15m2-1.15 2 1.15m13-3.45V22l-2 1.15m2-1.15 2 1.15" />
        </g>
      </g>
    </svg>
  );
}
