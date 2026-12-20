import { useEffect, useId, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { ArrowLeft, ShieldCheck, AlertTriangle, TrendingDown, TrendingUp, HelpCircle, Activity, Award, RefreshCw, Sparkles, CheckCircle2, Loader2 } from 'lucide-react';
import { apiGet, apiPost, getErrorMessage } from '../utils/api';
import { useAuth } from '../context/authContextCore';
import { useAsync } from '../hooks/useAsync';
import { formatCurrency as formatInr } from '../utils/format';

const WAITLIST_SUCCESS = "You're on the list! We'll notify you when the Premium Vehicle Report launches.";

const ResaleReport = () => {
    const { vehicleId } = useParams();
    const { user } = useAuth();
    const fieldId = useId();
    const { data: report, error: loadError, loading, refetch } = useAsync(
        () => apiGet(`/resale/${vehicleId}`),
        [vehicleId]
    );
    const error = loadError ? 'Failed to load resale analysis or vehicle not found.' : '';

    const [showWaitlistForm, setShowWaitlistForm] = useState(false);
    const [waitlistName, setWaitlistName] = useState(user?.name || '');
    const [waitlistPhone, setWaitlistPhone] = useState(user?.phone || '');
    const [waitlistEmail, setWaitlistEmail] = useState(user?.email || '');
    const [interestType, setInterestType] = useState('PREMIUM_RESALE_REPORT');
    const [preferredContactMethod, setPreferredContactMethod] = useState('WHATSAPP');
    const [submittingWaitlist, setSubmittingWaitlist] = useState(false);
    const [waitlistError, setWaitlistError] = useState('');
    const [waitlistSuccess, setWaitlistSuccess] = useState('');

    useEffect(() => {
        if (user) {
            setWaitlistName((prev) => prev || user.name || '');
            setWaitlistPhone((prev) => prev || user.phone || '');
            setWaitlistEmail((prev) => prev || user.email || '');
        }
    }, [user]);

    useEffect(() => {
        let active = true;
        apiGet('/resale/waitlist/mine')
            .then((res) => {
                if (!active) return;
                const match = (res?.entries || []).find((e) => e.vehicleId === vehicleId);
                if (match) setWaitlistSuccess(WAITLIST_SUCCESS);
            })
            .catch(() => {});
        return () => { active = false; };
    }, [vehicleId]);

    const handleWaitlistSubmit = async (e) => {
        e.preventDefault();
        if (submittingWaitlist) return;
        setWaitlistError('');
        setSubmittingWaitlist(true);
        try {
            const res = await apiPost('/resale/waitlist', {
                name: waitlistName,
                phone: waitlistPhone,
                email: waitlistEmail,
                vehicleId,
                interestType,
                preferredContactMethod,
                source: 'resale_report',
            });
            setWaitlistSuccess(res?.message || WAITLIST_SUCCESS);
            setShowWaitlistForm(false);
        } catch (err) {
            setWaitlistError(getErrorMessage(err, 'Could not join the waitlist. Please check your details.'));
        } finally {
            setSubmittingWaitlist(false);
        }
    };

    if (loading) {
        return (
            <div role="status" aria-label="Loading resale report" className="flex justify-center items-center h-[60vh]">
                <div className="animate-spin rounded-full h-12 w-12 border-b-4 border-teal-600"></div>
            </div>
        );
    }

    if (error || !report) {
        return (
            <div role="alert" className="max-w-4xl mx-auto text-center mt-20 p-8 bg-red-50 rounded-3xl border border-red-100 pb-12 lg:pb-8">
                <AlertTriangle className="h-16 w-16 text-red-500 mx-auto mb-4" aria-hidden="true" />
                <h2 className="text-2xl font-bold text-red-700">{error || 'Resale report unavailable.'}</h2>
                {loadError && <p className="text-sm text-red-600 mt-2">{loadError}</p>}
                <button
                    type="button"
                    onClick={() => refetch()}
                    className="mt-4 mr-4 inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-white px-4 py-2 text-sm font-bold text-red-700 hover:bg-red-100"
                >
                    <RefreshCw className="h-4 w-4" aria-hidden="true" /> Retry
                </button>
                <Link to="/my-vehicles" className="text-teal-600 font-semibold mt-4 inline-block hover:underline">
                    Return to My Vehicles
                </Link>
            </div>
        );
    }

    const {
        estimatedValueRange,
        trustScore,
        trustFactors,
        maintenanceQuality,
        riskLevel,
        originalPrice,
        ageYears
    } = report;

    const getTrustColor = (score) => {
        if (score >= 85) return 'text-emerald-600 bg-emerald-50 border-emerald-200';
        if (score >= 65) return 'text-amber-600 bg-amber-50 border-amber-200';
        return 'text-rose-600 bg-rose-50 border-rose-200';
    };

    const formatCurrency = (val) => formatInr(val, { significant: 3 });

    return (
        <div className="max-w-5xl mx-auto pb-12 animate-in fade-in slide-in-from-bottom-4 duration-500">
            <header className="mb-8">
                <Link to="/my-vehicles" className="inline-flex items-center text-sm font-bold text-slate-500 hover:text-slate-800 transition-colors mb-4">
                    <ArrowLeft className="h-4 w-4 mr-2" />
                    Back to Vehicles
                </Link>
                <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-4">
                    <div>
                        <h1 className="text-4xl font-extrabold text-slate-900 tracking-tight flex items-center gap-3">
                            <ShieldCheck className="h-10 w-10 text-teal-600" />
                            Buyer Verification Report
                        </h1>
                        <p className="text-slate-500 mt-2 font-medium text-lg">
                            AI-driven trust analysis and AI valuation based on lifecycle integrity.
                        </p>
                    </div>
                    <div className="bg-white px-5 py-3 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-4">
                        <div className="text-xs font-bold text-slate-400 uppercase tracking-widest text-right">
                            Risk Level
                            <div className={`text-lg font-black mt-0.5 ${riskLevel === 'Low' ? 'text-emerald-600' : riskLevel === 'Medium' ? 'text-amber-600' : 'text-rose-600'}`}>
                                {riskLevel} RISK
                            </div>
                        </div>
                    </div>
                </div>
            </header>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 mb-8">
                {/* Trust Score Identity Block */}
                <div className={`col-span-1 border rounded-3xl p-8 shadow-sm flex flex-col justify-center items-center text-center relative overflow-hidden transition-colors ${getTrustColor(trustScore)}`}>
                    <div className="absolute top-0 right-0 p-4 opacity-10">
                        <Award className="h-48 w-48" />
                    </div>
                    <h3 className="text-lg font-bold opacity-80 mb-2 mt-4">System Trust Score</h3>
                    <div className="text-8xl font-black tracking-tighter mb-4 z-10">{trustScore}</div>
                    <span className="px-4 py-1.5 bg-white/60 rounded-full text-sm font-bold z-10 shadow-sm">
                        out of 100
                    </span>
                    <p className="mt-6 text-sm font-semibold opacity-90 z-10">
                        Higher scores indicate verified history and consistent maintenance.
                    </p>
                </div>

                {/* Valuation Engine */}
                <div className="col-span-1 lg:col-span-2 bg-slate-900 rounded-3xl p-8 shadow-xl text-white relative overflow-hidden flex flex-col justify-center">
                    <div className="absolute top-0 right-0 h-full w-1/2 bg-gradient-to-l from-teal-600/20 to-transparent"></div>
                    <div className="relative z-10">
                        <div className="flex items-center gap-2 mb-6">
                            <Activity className="h-5 w-5 text-teal-400" />
                            <h3 className="text-sm font-bold text-teal-400 uppercase tracking-widest">Algorithmic Valuation</h3>
                        </div>

                        <div className="flex items-end gap-3 mb-2">
                            <span className="text-6xl font-black tracking-tighter text-white">
                                {formatCurrency(estimatedValueRange.mean)}
                            </span>
                        </div>
                        <p className="text-slate-400 font-medium mb-8">Estimated Market Mean Value</p>

                        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 pt-6 border-t border-slate-800">
                            <div>
                                <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Max Value</p>
                                <p className="text-emerald-400 font-bold text-lg">{formatCurrency(estimatedValueRange.max)}</p>
                            </div>
                            <div>
                                <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Min Value</p>
                                <p className="text-rose-400 font-bold text-lg">{formatCurrency(estimatedValueRange.min)}</p>
                            </div>
                            <div>
                                <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Age</p>
                                <p className="text-slate-300 font-bold text-lg">{ageYears} Years</p>
                            </div>
                            <div>
                                <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Original Price</p>
                                <p className="text-slate-300 font-bold text-lg">{originalPrice > 0 ? formatCurrency(originalPrice) : 'N/A'}</p>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                {/* Audit Analysis */}
                <div className="bg-white border border-slate-100 rounded-3xl p-8 shadow-sm">
                    <h3 className="text-xl font-bold text-slate-900 mb-6 flex items-center gap-2">
                        <ShieldCheck className="h-5 w-5 text-teal-500" />
                        Lifecycle Factors
                    </h3>

                    {trustFactors.length === 0 ? (
                        <p className="text-slate-500 italic">No specific factors detected yet.</p>
                    ) : (
                        <div className="space-y-4">
                            {trustFactors.map((factor, idx) => (
                                <div key={idx} className={`p-4 rounded-xl border flex items-start gap-3 ${factor.type === 'positive' ? 'bg-emerald-50 border-emerald-100' : 'bg-rose-50 border-rose-100'}`}>
                                    {factor.type === 'positive' ? (
                                        <TrendingUp className="h-5 w-5 text-emerald-600 mt-0.5 shrink-0" />
                                    ) : (
                                        <TrendingDown className="h-5 w-5 text-rose-600 mt-0.5 shrink-0" />
                                    )}
                                    <span className={`font-semibold ${factor.type === 'positive' ? 'text-emerald-900' : 'text-rose-900'}`}>
                                        {factor.reason}
                                    </span>
                                </div>
                            ))}
                        </div>
                    )}
                </div>

                {/* Condition Breakdown */}
                <div className="bg-white border border-slate-100 rounded-3xl p-8 shadow-sm">
                    <h3 className="text-xl font-bold text-slate-900 mb-6 flex items-center gap-2">
                        <Activity className="h-5 w-5 text-teal-500" />
                        Component Status
                    </h3>

                    <div className="grid grid-cols-1 gap-4">
                        <div className="p-5 bg-slate-50 rounded-2xl border border-slate-100 flex items-center justify-between">
                            <div>
                                <p className="text-sm font-bold text-slate-500 uppercase tracking-wider mb-1">Maintenance Quality</p>
                                <p className="text-lg font-black text-slate-900">{maintenanceQuality}</p>
                            </div>
                            <div className={`h-12 w-12 rounded-full flex items-center justify-center font-bold text-lg ${maintenanceQuality === 'Excellent' ? 'bg-emerald-100 text-emerald-700' : maintenanceQuality === 'Good' ? 'bg-teal-100 text-teal-700' : 'bg-rose-100 text-rose-700'}`}>
                                {maintenanceQuality === 'Excellent' ? 'A+' : maintenanceQuality === 'Good' ? 'B' : 'C'}
                            </div>
                        </div>

                        <div className="p-5 bg-slate-50 rounded-2xl border border-slate-100 mt-2">
                            <div className="flex gap-3 text-slate-600 items-start">
                                <HelpCircle className="h-5 w-5 text-slate-400 shrink-0 mt-0.5" />
                                <p className="text-sm font-medium leading-relaxed">
                                    The <strong>Maintenance Quality</strong> rating is derived from the core Vehicle IQ Engine, evaluating service adherence, severity of repairs, and frequency of maintenance gaps.
                                </p>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* Premium Vehicle Report Waitlist (No Payments in Beta) */}
            <section className="mt-8 bg-white border border-teal-200 rounded-3xl p-6 sm:p-8 shadow-sm">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-2 max-w-2xl">
                        <div className="flex items-center gap-2.5 flex-wrap">
                            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-teal-50 border border-teal-200 text-xs font-black text-teal-700 uppercase tracking-wider">
                                <Sparkles className="h-3.5 w-3.5" /> Coming Soon
                            </span>
                            <span className="text-xs font-bold text-slate-500">Free resale report active during beta</span>
                        </div>
                        <h2 className="text-2xl font-extrabold text-slate-900">Premium Vehicle Report</h2>
                        <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
                            Get deeper insights into your vehicle&apos;s history, service records, verification details, and resale readiness with our upcoming Premium Vehicle Report.
                        </p>
                    </div>

                    {!waitlistSuccess && !showWaitlistForm && (
                        <button
                            type="button"
                            onClick={() => setShowWaitlistForm(true)}
                            className="px-6 py-3 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-bold shadow-sm transition-colors shrink-0 self-start md:self-center"
                        >
                            Join the Waitlist
                        </button>
                    )}
                </div>

                {waitlistSuccess && (
                    <div role="status" className="mt-5 p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-sm font-bold flex items-center gap-2.5">
                        <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
                        <span>{waitlistSuccess}</span>
                    </div>
                )}

                {showWaitlistForm && !waitlistSuccess && (
                    <form onSubmit={handleWaitlistSubmit} className="mt-6 pt-6 border-t border-slate-100 space-y-4">
                        {waitlistError && (
                            <div role="alert" className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold">
                                {waitlistError}
                            </div>
                        )}
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                            <div>
                                <label htmlFor={`${fieldId}-name`} className="block text-xs font-bold uppercase text-slate-600 mb-1">Full Name *</label>
                                <input
                                    id={`${fieldId}-name`}
                                    type="text"
                                    required
                                    value={waitlistName}
                                    onChange={(e) => setWaitlistName(e.target.value)}
                                    placeholder="Your full name"
                                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:bg-white"
                                />
                            </div>
                            <div>
                                <label htmlFor={`${fieldId}-phone`} className="block text-xs font-bold uppercase text-slate-600 mb-1">Phone Number *</label>
                                <input
                                    id={`${fieldId}-phone`}
                                    type="tel"
                                    required
                                    value={waitlistPhone}
                                    onChange={(e) => setWaitlistPhone(e.target.value)}
                                    placeholder="+91 9876543210"
                                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:bg-white"
                                />
                            </div>
                            <div>
                                <label htmlFor={`${fieldId}-email`} className="block text-xs font-bold uppercase text-slate-600 mb-1">Email Address *</label>
                                <input
                                    id={`${fieldId}-email`}
                                    type="email"
                                    required
                                    value={waitlistEmail}
                                    onChange={(e) => setWaitlistEmail(e.target.value)}
                                    placeholder="you@example.com"
                                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:bg-white"
                                />
                            </div>
                            <div>
                                <label htmlFor={`${fieldId}-vehicle`} className="block text-xs font-bold uppercase text-slate-600 mb-1">Selected Vehicle ID</label>
                                <input
                                    id={`${fieldId}-vehicle`}
                                    type="text"
                                    readOnly
                                    value={vehicleId || ''}
                                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-100 text-xs font-mono text-slate-600"
                                />
                            </div>
                            <div>
                                <label htmlFor={`${fieldId}-interest`} className="block text-xs font-bold uppercase text-slate-600 mb-1">Report Interest</label>
                                <select
                                    id={`${fieldId}-interest`}
                                    value={interestType}
                                    onChange={(e) => setInterestType(e.target.value)}
                                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-medium"
                                >
                                    <option value="PREMIUM_RESALE_REPORT">Full Premium Resale Report</option>
                                    <option value="BUYER_VERIFICATION">Buyer Verification Dossier</option>
                                    <option value="VALUATION_INSIGHTS">Deep Valuation Insights</option>
                                </select>
                            </div>
                            <div>
                                <label htmlFor={`${fieldId}-contact`} className="block text-xs font-bold uppercase text-slate-600 mb-1">Preferred Contact</label>
                                <select
                                    id={`${fieldId}-contact`}
                                    value={preferredContactMethod}
                                    onChange={(e) => setPreferredContactMethod(e.target.value)}
                                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm font-medium"
                                >
                                    <option value="WHATSAPP">WhatsApp</option>
                                    <option value="EMAIL">Email</option>
                                    <option value="PHONE">Phone Call</option>
                                </select>
                            </div>
                        </div>

                        <div className="flex items-center justify-end gap-3 pt-2">
                            <button
                                type="button"
                                onClick={() => setShowWaitlistForm(false)}
                                className="px-4 py-2.5 rounded-xl bg-slate-100 text-slate-700 text-xs font-bold hover:bg-slate-200"
                            >
                                Cancel
                            </button>
                            <button
                                type="submit"
                                disabled={submittingWaitlist}
                                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-sm font-bold shadow-sm disabled:opacity-60"
                            >
                                {submittingWaitlist && <Loader2 className="h-4 w-4 animate-spin" />}
                                Join the Waitlist
                            </button>
                        </div>
                    </form>
                )}
            </section>

        </div>
    );
};

export default ResaleReport;
