import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiDelete, apiGet, apiPut, apiUpload, getErrorMessage } from '../utils/api';
import { compressImageFile, formatFileSize, MAX_UPLOAD_BYTES, MAX_UPLOAD_LABEL } from '../utils/imageCompression';
import { getPhotoUrl } from '../utils/imageUrl';
import { openProtectedDocument } from '../utils/protectedDocuments';
import { useAuth } from '../context/authContextCore';
import { ROLES, normalizeRole } from '../utils/roles';
import ErrorState from '../components/common/ErrorState';
import {
  ArrowRight,
  Camera,
  Car,
  FileBadge2,
  Mail,
  MapPin,
  PencilLine,
  Phone,
  Shield,
  Trash2,
  Upload,
  User,
  Wrench,
  LogOut
} from 'lucide-react';
import { useToast } from '../context/toastContextCore';

const StatCard = ({ label, value, tone }) => (
  <div className={`rounded-xl md:rounded-2xl border p-2 md:p-4 flex flex-col justify-between min-w-0 ${tone}`}>
    <p className="text-[9px] md:text-xs font-bold uppercase tracking-wider md:tracking-[0.15em] opacity-70 break-words leading-tight">{label}</p>
    <p className="mt-1 md:mt-2 text-xl md:text-3xl font-black tracking-tight">{value}</p>
  </div>
);

const Field = ({ id, label, icon, children }) => (
  <div className="space-y-1.5 pb-1 lg:pb-2">
    <label htmlFor={id} className="text-xs md:text-sm font-bold text-slate-700 flex items-center gap-2">
      {icon}
      {label}
    </label>
    {children}
  </div>
);

const MyProfile = () => {
  const { updateUser, logout } = useAuth();
  const [signingOutAll, setSigningOutAll] = useState(false);

  const handleSignOutAllDevices = async () => {
    if (signingOutAll) return;
    if (!window.confirm('Sign out of DrivePortz on every device, including this one?')) return;
    setSigningOutAll(true);
    await logout({ allDevices: true });
    window.location.replace('/login');
  };
  const fileInputRef = useRef(null);
  const licenseInputRef = useRef(null);
  const [profile, setProfile] = useState({ name: '', email: '', phone: '', city: '', bio: '', role: 'USER', photoUrl: null, licenseDocumentUrl: null, createdAt: null });
  const [original, setOriginal] = useState(null);
  const [vehicles, setVehicles] = useState([]);
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const { showToast } = useToast();
  const [uploadingLicense, setUploadingLicense] = useState(false);
  const [photoError, setPhotoError] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);
  const isGarageProfile = normalizeRole(profile.role) === ROLES.GARAGE;

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      try {
        const [nextProfile, vehicleList, bookingList] = await Promise.all([
          apiGet('/auth/me'),
          apiGet('/vehicles/myvehicles'),
          apiGet('/bookings/my')
        ]);

        if (cancelled) return;
        setProfile(nextProfile);
        setOriginal(nextProfile);
        setPhotoError(false);
        setLoadError('');
        setVehicles(Array.isArray(vehicleList) ? vehicleList : []);
        setBookings(Array.isArray(bookingList) ? bookingList : []);
      } catch (err) {
        if (cancelled) return;
        setLoadError(getErrorMessage(err, 'Failed to load profile.'));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const initials = profile.name
    ? profile.name.split(' ').map((word) => word[0]).join('').slice(0, 2).toUpperCase()
    : 'U';

  const activeBookings = bookings.filter((booking) => ['REQUESTED', 'PENDING', 'ACCEPTED', 'IN_PROGRESS'].includes(String(booking.status || '').toUpperCase())).length;
  const completedBookings = bookings.filter((booking) => String(booking.status || '').toUpperCase() === 'COMPLETED').length;
  const isDirty = original && JSON.stringify({
    name: profile.name,
    email: profile.email,
    phone: profile.phone,
    city: profile.city,
    bio: profile.bio
  }) !== JSON.stringify({
    name: original.name,
    email: original.email,
    phone: original.phone,
    city: original.city,
    bio: original.bio
  });

  // Keep the cached session user (sidebar, guards) in sync with profile edits.
  const persistUser = (nextUser) => updateUser(nextUser);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);

    try {
      const data = await apiPut('/auth/me', {
        name: profile.name,
        email: profile.email,
        phone: profile.phone,
        city: profile.city,
        bio: profile.bio
      });

      setProfile((prev) => ({ ...prev, ...data.user }));
      setOriginal((prev) => ({ ...prev, ...data.user }));
      persistUser(profile);
      showToast('Profile updated successfully.', 'success');
    } catch (err) {
      showToast(getErrorMessage(err, 'Failed to save profile.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handlePhotoUpload = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setUploading(true);

    try {
      const preparedFile = await compressImageFile(file);
      if (preparedFile.size > MAX_UPLOAD_BYTES) {
        showToast(`Photo is too large (${formatFileSize(preparedFile.size)}). Maximum allowed size is ${MAX_UPLOAD_LABEL} — please resize it and upload again.`, 'error');
        return;
      }
      const formData = new FormData();
      formData.append('photo', preparedFile);
      const data = await apiUpload('/auth/me/photo', formData);
      setProfile((prev) => ({ ...prev, photoUrl: data.photoUrl }));
      setOriginal((prev) => ({ ...prev, photoUrl: data.photoUrl }));
      setPhotoError(false);
      persistUser({ photoUrl: data.photoUrl });
      showToast('Profile photo updated.', 'success');
    } catch (err) {
      showToast(getErrorMessage(err, 'Failed to upload photo.'), 'error');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleLicenseUpload = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setUploadingLicense(true);

    try {
      const preparedFile = await compressImageFile(file);
      if (preparedFile.size > MAX_UPLOAD_BYTES) {
        showToast(`Document is too large (${formatFileSize(preparedFile.size)}). Maximum allowed size is ${MAX_UPLOAD_LABEL} — please reduce its size and upload again.`, 'error');
        return;
      }
      const formData = new FormData();
      formData.append('license', preparedFile);
      const data = await apiUpload('/auth/me/license', formData);
      setProfile((prev) => ({ ...prev, licenseDocumentUrl: data.licenseDocumentUrl }));
      setOriginal((prev) => ({ ...prev, licenseDocumentUrl: data.licenseDocumentUrl }));
      persistUser({ licenseDocumentUrl: data.licenseDocumentUrl });
      showToast('License uploaded successfully.', 'success');
    } catch (err) {
      showToast(getErrorMessage(err, 'Failed to upload license.'), 'error');
    } finally {
      setUploadingLicense(false);
      if (licenseInputRef.current) licenseInputRef.current.value = '';
    }
  };

  const handleDeleteLicense = async () => {
    if (!window.confirm('Permanently delete your driving license document from DrivePortz?')) return;
    setUploadingLicense(true);
    try {
      await apiDelete('/auth/me/license');
      setProfile((prev) => ({ ...prev, licenseDocumentUrl: null }));
      setOriginal((prev) => ({ ...prev, licenseDocumentUrl: null }));
      persistUser({ licenseDocumentUrl: null });
      showToast('License document permanently deleted.', 'success');
    } catch (err) {
      showToast(getErrorMessage(err, 'Failed to delete license document.'), 'error');
    } finally {
      setUploadingLicense(false);
    }
  };

  if (loading) {
    return (
      <div role="status" aria-label="Loading profile" className="flex items-center justify-center py-32">
        <div className="h-12 w-12 animate-spin rounded-full border-b-4 border-teal-600" />
      </div>
    );
  }

  if (loadError && !original) {
    return (
      <div className="max-w-3xl mx-auto py-8">
        <ErrorState title="Could not load your profile" message={loadError} onRetry={() => setReloadKey((k) => k + 1)} />
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto pb-12 lg:pb-8 animate-in fade-in duration-500 space-y-4 md:space-y-8">
      <section className="relative overflow-hidden rounded-2xl md:rounded-[2rem] bg-slate-950 text-white shadow-2xl">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(59,130,246,0.28),transparent_32%),radial-gradient(circle_at_bottom_right,rgba(16,185,129,0.18),transparent_28%)]" />
        <div className="relative z-10 p-4 sm:p-6 md:p-10">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center gap-3 sm:gap-5">
              <div className="relative shrink-0">
                <div className="h-16 w-16 md:h-24 md:w-24 overflow-hidden rounded-2xl md:rounded-3xl border border-white/15 bg-gradient-to-br from-teal-500 to-emerald-500 shadow-lg flex items-center justify-center">
                  {profile.photoUrl && !photoError ? (
                    <img 
                      src={getPhotoUrl(profile.photoUrl) || profile.photoUrl} 
                      alt="Profile" 
                      className="h-full w-full object-cover" 
                      onError={() => setPhotoError(true)}
                    />
                  ) : (
                    <div className="text-xl md:text-3xl font-black text-white">{initials}</div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                  className="absolute -bottom-1 -right-1 inline-flex h-7 w-7 md:h-9 md:w-9 items-center justify-center rounded-xl border border-white/20 bg-white text-slate-900 shadow-md transition hover:bg-slate-100 disabled:opacity-60"
                  title="Upload profile photo"
                  aria-label="Upload profile photo"
                >
                  {uploading ? <div className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-slate-500 border-t-transparent" /> : <Camera className="h-3.5 w-3.5 md:h-4 md:w-4" />}
                </button>
                <input ref={fileInputRef} type="file" accept="image/*" className="hidden" onChange={handlePhotoUpload} aria-label="Profile photo file" tabIndex={-1} />
              </div>

              <div>
                <div className="inline-flex items-center gap-1.5 rounded-full border border-teal-400/30 bg-teal-500/15 px-2.5 py-0.5 md:px-3 md:py-1 text-[10px] md:text-xs font-bold uppercase tracking-[0.2em] text-teal-200">
                  <Shield className="h-3 w-3 md:h-3.5 md:w-3.5" /> {isGarageProfile ? 'Garage Partner' : 'Member Profile'}
                </div>
                <h1 className="mt-2 text-xl md:text-4xl font-black tracking-tight">{profile.name || 'Your Profile'}</h1>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-xs md:text-sm text-slate-300">
                  <span className="inline-flex items-center gap-1.5"><Mail className="h-3.5 w-3.5 md:h-4 md:w-4" /> {profile.email}</span>
                  {profile.city ? <span className="inline-flex items-center gap-1.5"><MapPin className="h-3.5 w-3.5 md:h-4 md:w-4" /> {profile.city}</span> : null}
                  <span className="inline-flex items-center gap-1.5"><User className="h-3.5 w-3.5 md:h-4 md:w-4" /> Joined {profile.createdAt ? new Date(profile.createdAt).toLocaleDateString() : 'Recently'}</span>
                </div>
                <p className="mt-2 text-[11px] font-medium text-slate-400">
                  Profile photo max size: <span className="font-semibold text-slate-200">{MAX_UPLOAD_LABEL}</span> (JPG, PNG, WEBP, GIF, HEIC)
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 sm:gap-4 w-full lg:w-auto">
              <StatCard label="Vehicles" value={vehicles.length} tone="border-white/10 bg-white/5 text-white" />
              <StatCard label="Open Bookings" value={activeBookings} tone="border-white/10 bg-white/5 text-white" />
              <StatCard label="Completed" value={completedBookings} tone="border-white/10 bg-white/5 text-white" />
            </div>
          </div>
        </div>
      </section>



      <div className="grid grid-cols-1 gap-4 md:gap-8 xl:grid-cols-[1.3fr_0.7fr]">
        <form onSubmit={handleSave} className="overflow-hidden rounded-2xl md:rounded-3xl border border-slate-200 bg-white shadow-sm">
          <div className="border-b border-slate-100 bg-slate-50 px-4 py-3 md:px-8 md:py-5">
            <h2 className="text-base md:text-xl font-black tracking-tight text-slate-900">Profile Details</h2>
            <p className="mt-1 text-xs md:text-sm font-medium text-slate-500">Keep your contact details current so service updates and bookings stay reliable.</p>
          </div>

          <div className="grid grid-cols-1 gap-3 p-4 md:gap-6 md:p-8 md:grid-cols-2">
            <Field id="profile-name" label="Full Name" icon={<User className="h-3.5 w-3.5 text-slate-400" />}>
              <input id="profile-name" value={profile.name} onChange={(e) => setProfile((prev) => ({ ...prev, name: e.target.value }))} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs md:px-4 md:py-3 md:text-sm font-medium text-slate-900 outline-none transition focus:border-teal-500 focus:bg-white focus:ring-2 focus:ring-teal-500/20" />
            </Field>

            <Field id="profile-email" label="Email Address" icon={<Mail className="h-3.5 w-3.5 text-slate-400" />}>
              <input id="profile-email" type="email" value={profile.email} onChange={(e) => setProfile((prev) => ({ ...prev, email: e.target.value }))} className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs md:px-4 md:py-3 md:text-sm font-medium text-slate-900 outline-none transition focus:border-teal-500 focus:bg-white focus:ring-2 focus:ring-teal-500/20" />
            </Field>

            <Field id="profile-phone" label="Phone Number" icon={<Phone className="h-3.5 w-3.5 text-slate-400" />}>
              <input id="profile-phone" type="tel" value={profile.phone} onChange={(e) => setProfile((prev) => ({ ...prev, phone: e.target.value }))} placeholder="e.g. 9876543210" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs md:px-4 md:py-3 md:text-sm font-medium text-slate-900 outline-none transition focus:border-teal-500 focus:bg-white focus:ring-2 focus:ring-teal-500/20" />
            </Field>

            <Field id="profile-city" label="City" icon={<MapPin className="h-3.5 w-3.5 text-slate-400" />}>
              <input id="profile-city" value={profile.city} onChange={(e) => setProfile((prev) => ({ ...prev, city: e.target.value }))} placeholder="Your city" className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs md:px-4 md:py-3 md:text-sm font-medium text-slate-900 outline-none transition focus:border-teal-500 focus:bg-white focus:ring-2 focus:ring-teal-500/20" />
            </Field>

            <div className="md:col-span-2">
              <Field id="profile-bio" label="About You" icon={<PencilLine className="h-3.5 w-3.5 text-slate-400" />}>
                <textarea id="profile-bio" value={profile.bio} onChange={(e) => setProfile((prev) => ({ ...prev, bio: e.target.value }))} rows={5} placeholder="Tell us a little about your driving habits, vehicle interests, or what you use the platform for." className="w-full resize-none rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs md:px-4 md:py-3 md:text-sm font-medium text-slate-900 outline-none transition focus:border-teal-500 focus:bg-white focus:ring-2 focus:ring-teal-500/20" />
              </Field>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-t border-slate-100 bg-slate-50 px-4 py-3 sm:px-8 sm:py-5">
            <p className="text-[10px] md:text-xs font-semibold text-slate-400">{isDirty ? 'You have unsaved changes' : 'Profile is up to date'}</p>
            <button type="submit" disabled={saving} className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 py-2.5 md:px-5 md:py-3 text-xs md:text-sm font-bold text-white transition hover:bg-teal-700 disabled:opacity-60">
              {saving ? 'Saving...' : 'Save Profile'}
            </button>
          </div>
        </form>

        <div className="space-y-4 md:space-y-6">
          <div className="rounded-2xl md:rounded-3xl border border-slate-200 bg-white p-4 md:p-6 shadow-sm">
            <h3 className="text-base md:text-lg font-black text-slate-900">Account Snapshot</h3>
            <div className="mt-4 md:mt-5 space-y-3 md:space-y-4 text-xs md:text-sm">
              <div className="rounded-2xl bg-slate-50 p-3 md:p-4">
                <p className="text-[10px] md:text-xs font-bold uppercase tracking-[0.2em] text-slate-400">Role</p>
                <p className="mt-1 text-sm md:text-base font-bold text-slate-900">{isGarageProfile ? 'Garage Partner' : 'Vehicle Owner'}</p>
              </div>
              <div className="rounded-2xl bg-slate-50 p-3 md:p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[10px] md:text-xs font-bold uppercase tracking-[0.2em] text-slate-400">Driving License</p>
                    <p className="mt-1 text-sm md:text-base font-bold text-slate-900">
                      {profile.licenseDocumentUrl ? 'Document uploaded' : 'No license uploaded yet'}
                    </p>
                  </div>
                  <FileBadge2 className="h-4 w-4 md:h-5 md:w-5 text-teal-500" />
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => licenseInputRef.current?.click()}
                    disabled={uploadingLicense}
                    className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-3 py-1.5 md:px-3.5 md:py-2 text-[10px] md:text-xs font-bold text-white transition hover:bg-teal-700 disabled:opacity-60"
                  >
                    {uploadingLicense ? 'Uploading...' : 'Upload License'}
                    <Upload className="h-3 w-3 md:h-3.5 md:w-3.5" />
                  </button>
                  {profile.licenseDocumentUrl ? (
                    <>
                      <button
                        type="button"
                        onClick={() => openProtectedDocument('/auth/me/license/access', {
                          onError: (msg) => showToast(msg, 'error'),
                        })}
                        className="inline-flex items-center gap-2 rounded-xl border border-teal-200 bg-teal-50 px-3 py-1.5 md:px-3.5 md:py-2 text-[10px] md:text-xs font-bold text-teal-700 transition hover:bg-teal-100"
                      >
                        View License
                        <ArrowRight className="h-3 w-3 md:h-3.5 md:w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={handleDeleteLicense}
                        disabled={uploadingLicense}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-1.5 md:px-3.5 md:py-2 text-[10px] md:text-xs font-bold text-rose-700 transition hover:bg-rose-100 disabled:opacity-60"
                      >
                        <Trash2 className="h-3 w-3 md:h-3.5 md:w-3.5" />
                        Remove
                      </button>
                    </>
                  ) : null}
                </div>
                <p className="mt-2.5 text-[11px] text-slate-500">
                  Max file size: <span className="font-semibold text-slate-700">{MAX_UPLOAD_LABEL}</span> (PDF, JPG, PNG, WEBP, GIF). Stored privately with expiring access links — please do <strong>not</strong> upload Aadhaar cards. You can delete this document anytime. See our <Link to="/privacy" className="font-semibold text-teal-700 hover:underline">Privacy Notice</Link>.
                </p>
                <input
                  ref={licenseInputRef}
                  aria-label="Driving license file"
                  tabIndex={-1}
                  type="file"

                  accept=".pdf,image/jpeg,image/png,image/webp,image/gif"
                  className="hidden"
                  onChange={handleLicenseUpload}
                />
              </div>
            </div>
          </div>

          <div className="rounded-2xl md:rounded-3xl border border-slate-200 bg-white p-4 md:p-6 shadow-sm">
            <h3 className="text-base md:text-lg font-black text-slate-900">Quick Actions</h3>
            <div className="mt-4 md:mt-5 space-y-2 md:space-y-3">
              <Link to="/add-vehicle" className="flex items-center justify-between rounded-xl md:rounded-2xl border border-slate-200 px-3 py-3 md:px-4 md:py-4 text-xs md:text-sm font-bold text-slate-700 transition hover:border-teal-200 hover:bg-teal-50 hover:text-teal-700">
                <span className="inline-flex items-center gap-2 md:gap-3"><Car className="h-4 w-4" /> Register another vehicle</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link to="/marketplace" className="flex items-center justify-between rounded-xl md:rounded-2xl border border-slate-200 px-3 py-3 md:px-4 md:py-4 text-xs md:text-sm font-bold text-slate-700 transition hover:border-emerald-200 hover:bg-emerald-50 hover:text-emerald-700">
                <span className="inline-flex items-center gap-2 md:gap-3"><Wrench className="h-4 w-4" /> Browse garage marketplace</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
              <button
                type="button"
                onClick={handleSignOutAllDevices}
                disabled={signingOutAll}
                aria-busy={signingOutAll}
                className="flex w-full items-center justify-between rounded-xl md:rounded-2xl border border-slate-200 px-3 py-3 md:px-4 md:py-4 text-xs md:text-sm font-bold text-slate-700 transition hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:opacity-60"
              >
                <span className="inline-flex items-center gap-2 md:gap-3"><LogOut className="h-4 w-4" aria-hidden="true" /> {signingOutAll ? 'Signing out…' : 'Sign out of all devices'}</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default MyProfile;