import { Sparkles } from 'lucide-react';
import { BETA_MESSAGES } from '../../config/features';

export const BetaBanner = ({ className = '' }) => (
  <div
    role="status"
    aria-label="DrivePortz Free Beta announcement"
    className={`w-full bg-teal-700 text-white px-4 py-2 text-center text-xs sm:text-sm font-semibold tracking-tight flex items-center justify-center gap-2 ${className}`}
  >
    <Sparkles className="h-3.5 w-3.5 shrink-0 text-teal-200" aria-hidden="true" />
    <span>{BETA_MESSAGES.banner}</span>
  </div>
);

export const BetaFooterNote = ({ className = '' }) => (
  <div className={`text-xs font-semibold text-slate-600 flex flex-wrap items-center gap-2 ${className}`}>
    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-teal-50 text-teal-700 border border-teal-200 font-bold">
      {BETA_MESSAGES.footer}
    </span>
    <span className="text-slate-500">{BETA_MESSAGES.tagline}</span>
  </div>
);

export default BetaBanner;
