import { Link } from 'react-router-dom';
import { ShieldCheck, ArrowRight, Wrench, CheckCircle2, Clock, ClipboardList } from 'lucide-react';
import { BETA_MESSAGES } from '../../../config/features';

const RevenueOverview = ({ bookings = [], services = [] }) => {
  const pendingCount = bookings.filter((b) => b.status === 'REQUESTED').length;
  const activeCount = bookings.filter((b) => b.status === 'ACCEPTED' || b.status === 'IN_PROGRESS').length;
  const completedCount = bookings.filter((b) => b.status === 'COMPLETED').length;

  return (
    <div className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 shadow-sm space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
        <div>
          <h2 className="text-base sm:text-lg font-black text-slate-900 tracking-tight flex items-center gap-2">
            <span className="p-1.5 bg-teal-50 text-teal-600 rounded-xl border border-teal-100">
              <ShieldCheck className="h-4 w-4" />
            </span>
            Free Beta Operations Overview
          </h2>
          <p className="text-xs text-teal-700 font-semibold mt-0.5">
            {BETA_MESSAGES.bookingGarage}
          </p>
        </div>

        <Link
          to="/garage-portal"
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs self-start sm:self-auto"
        >
          <span>Verify Odometer Records</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-slate-50/80 border border-slate-100 p-4 rounded-2xl">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">Total Bookings</span>
          <div className="font-metric text-metric-lg text-slate-900">{bookings.length}</div>
          <span className="text-[11px] font-semibold text-slate-500 mt-1 inline-flex items-center gap-1">
            <ClipboardList className="h-3 w-3 text-teal-600" /> Direct-pay requests
          </span>
        </div>

        <div className="bg-slate-50/80 border border-slate-100 p-4 rounded-2xl">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">Pending Requests</span>
          <div className="font-metric text-metric-lg text-amber-700">{pendingCount}</div>
          <span className="text-[11px] font-semibold text-slate-500 mt-1 inline-flex items-center gap-1">
            <Clock className="h-3 w-3 text-amber-500" /> Awaiting response
          </span>
        </div>

        <div className="bg-slate-50/80 border border-slate-100 p-4 rounded-2xl">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">Active / In-Bay</span>
          <div className="font-metric text-metric-lg text-teal-700">{activeCount}</div>
          <span className="text-[11px] font-semibold text-slate-500 mt-1 inline-flex items-center gap-1">
            <Wrench className="h-3 w-3 text-teal-600" /> {services.length} catalog services
          </span>
        </div>

        <div className="bg-slate-50/80 border border-slate-100 p-4 rounded-2xl">
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">Completed Services</span>
          <div className="font-metric text-metric-lg text-emerald-700">{completedCount}</div>
          <span className="text-[11px] font-semibold text-emerald-600 mt-1 inline-flex items-center gap-1">
            <CheckCircle2 className="h-3 w-3" /> Paid directly at garage
          </span>
        </div>
      </div>
    </div>
  );
};

export default RevenueOverview;
