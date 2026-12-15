'use client';

/**
 * The loader for uploads and reads: a pint glass filling from the tap, a head of foam rising with it,
 * bubbles in the beer. It loops until the work is done. With "reduce motion" on, the glass sits
 * two-thirds full and still. Styles: .pour-* in globals.css.
 */
import { useId } from 'react';

export default function PourLoader({
  label,
  hint,
  size = 'lg',
  testId,
}: {
  /** What's happening: "Reading your invoice…" */
  label?: string;
  /** A second, quieter line: how long it usually takes. */
  hint?: string;
  /** lg: on its own in a panel; sm: beside a button. */
  size?: 'lg' | 'sm';
  testId?: string;
}) {
  const px = size === 'lg' ? 72 : 36;
  // Unique per glass, so two loaders on one page each clip their own beer.
  const id = useId().replace(/:/g, '');
  const inside = `pour-inside-${id}`;
  const beer = `pour-beer-${id}`;
  const glass = (
    <svg width={px} height={px * 1.4} viewBox="0 0 60 84" aria-hidden="true" className="pour shrink-0" data-testid="pour-loader">
      <defs>
        {/* Inside of a pint glass: wider at the rim than the base. */}
        <clipPath id={inside}>
          <path d="M9 14 L51 14 L46.5 78 L13.5 78 Z" />
        </clipPath>
        <linearGradient id={beer} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#e9b440" />
          <stop offset="1" stopColor="#b97812" />
        </linearGradient>
      </defs>

      {/* The tap's stream, from above the rim to the beer. */}
      <rect className="pour-stream" x="28.5" y="0" width="3" height="74" rx="1.5" fill="#e3ab33" />

      <g clipPath={`url(#${inside})`}>
        <g className="pour-level">
          <rect x="0" y="14" width="60" height="70" fill={`url(#${beer})`} />
          {/* The head */}
          <rect x="0" y="10" width="60" height="7" fill="#f3e9d2" />
          <circle cx="16" cy="11" r="3" fill="#f3e9d2" />
          <circle cx="24" cy="10" r="3.4" fill="#f3e9d2" />
          <circle cx="33" cy="10.5" r="3.2" fill="#f3e9d2" />
          <circle cx="42" cy="11" r="3" fill="#f3e9d2" />
          {/* Bubbles ride with the beer, so they're only ever in it. */}
          <circle className="pour-bubble pour-bubble-1" cx="20" cy="74" r="1.1" fill="#fbe6b0" />
          <circle className="pour-bubble pour-bubble-2" cx="36" cy="76" r="0.9" fill="#fbe6b0" />
          <circle className="pour-bubble pour-bubble-3" cx="27" cy="77" r="0.8" fill="#fbe6b0" />
        </g>
      </g>

      {/* The glass */}
      <path d="M8 13 L52 13 L47.2 79.5 L12.8 79.5 Z" fill="none" stroke="#efe6d2" strokeOpacity="0.85" strokeWidth="2" strokeLinejoin="round" />
      <path d="M13 22 L11.6 60" stroke="#efe6d2" strokeOpacity="0.25" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );

  if (!label) return glass;
  return (
    <div
      role="status"
      aria-live="polite"
      className={size === 'lg' ? 'flex flex-col items-center gap-3 text-center' : 'flex items-center gap-3'}
      data-testid={testId}
    >
      {glass}
      <div className={size === 'lg' ? 'flex flex-col items-center gap-1' : 'flex flex-col gap-0.5'}>
        <p className={size === 'lg' ? 'text-cream' : 'text-sm text-cream'}>{label}</p>
        {hint && <p className={size === 'lg' ? 'text-sm text-muted' : 'text-xs text-muted'}>{hint}</p>}
      </div>
    </div>
  );
}
