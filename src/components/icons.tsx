const icon = (path: string, size = 20) =>
  function Icon() {
    return (
      <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
        <path d={path} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  };

export const EarlierIcon = icon("M12 19V5M6 11l6-6 6 6", 18);
export const LaterIcon = icon("M12 5v14M6 13l6 6 6-6", 18);
export const RemoveIcon = icon("M6 6l12 12M18 6L6 18", 18);
export const OpenIcon = icon("M8 16L16 8M9 8h7v7");

export function PlayIcon() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <path d="M8.5 6.6v10.8a.6.6 0 0 0 .92.5l8.2-5.4a.6.6 0 0 0 0-1l-8.2-5.4a.6.6 0 0 0-.92.5z" fill="currentColor" />
    </svg>
  );
}

export function PauseIcon() {
  return (
    <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true">
      <path d="M7.5 7h3v10h-3zM13.5 7h3v10h-3z" fill="currentColor" />
    </svg>
  );
}

/** A round arrow with the number of seconds inside it. */
export function SkipIcon({ seconds }: { seconds: number }) {
  return (
    <svg viewBox="0 0 32 32" width="30" height="30" aria-hidden="true">
      <g transform={seconds < 0 ? undefined : "matrix(-1 0 0 1 32 0)"} fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M9.2 7.6A11 11 0 1 0 16 5" strokeLinecap="round" />
        <path d="M17.5 1.6L13.6 5l3.9 3.4" strokeLinecap="round" strokeLinejoin="round" />
      </g>
      <text x="16" y="20" textAnchor="middle" fontSize="10.5" fontWeight="600" fill="currentColor">
        {Math.abs(seconds)}
      </text>
    </svg>
  );
}
