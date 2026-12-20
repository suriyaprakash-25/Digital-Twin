import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { BETA_MESSAGES } from '../../config/features';

export const BetaBanner = ({ className = '', durationMs = 5000, exitDurationMs = 700 }) => {
  const [closing, setClosing] = useState(false);
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    if (!durationMs || durationMs <= 0) return undefined;
    const closeTimer = setTimeout(() => setClosing(true), durationMs);
    const hideTimer = setTimeout(() => setVisible(false), durationMs + exitDurationMs);
    return () => {
      clearTimeout(closeTimer);
      clearTimeout(hideTimer);
    };
  }, [durationMs, exitDurationMs]);

  if (!visible) return null;

  return (
    <div
      role="status"
      aria-label="DrivePortz Free Beta announcement"
      aria-hidden={closing}
      style={{ transitionDuration: `${exitDurationMs}ms` }}
      className={`w-full bg-teal-700 text-white px-4 text-center text-xs sm:text-sm font-semibold tracking-tight flex items-center justify-center gap-2 overflow-hidden transition-all ease-in-out ${
        closing
          ? 'max-h-0 py-0 opacity-0 -translate-y-2 pointer-events-none'
          : 'max-h-16 py-2 opacity-100 translate-y-0'
      } ${className}`}
    >
      <Sparkles className="h-3.5 w-3.5 shrink-0 text-teal-200" aria-hidden="true" />
      <span>{BETA_MESSAGES.banner}</span>
    </div>
  );
};

export const BetaFooterNote = ({ className = '' }) => (
  <div className={`text-xs font-semibold text-slate-600 flex flex-wrap items-center gap-2 ${className}`}>
    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-teal-50 text-teal-700 border border-teal-200 font-bold">
      {BETA_MESSAGES.footer}
    </span>
    <span className="text-slate-500">{BETA_MESSAGES.tagline}</span>
  </div>
);

export default BetaBanner;
