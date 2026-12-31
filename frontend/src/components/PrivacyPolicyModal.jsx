import React from 'react';
import { X } from 'lucide-react';
import { useDialog } from '../hooks/useDialog';

const PrivacyPolicyModal = ({ isOpen, onClose }) => {
  const { dialogProps, titleId } = useDialog({ isOpen, onClose });

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 animate-in fade-in duration-200">
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-slate-900/60 backdrop-blur-sm"
        onClick={onClose}
      />

      {/* Modal Content */}
      <div className="relative w-full max-w-[700px] bg-white rounded-2xl md:rounded-3xl shadow-2xl overflow-hidden flex flex-col h-[80vh] border border-slate-200/50 focus:outline-none" {...dialogProps}>

        {/* Sticky Header */}
        <div className="flex-shrink-0 flex items-center justify-between px-6 py-5 border-b border-slate-100 bg-white/80 backdrop-blur-md z-10">
          <div className="flex items-center gap-3">
            <img
              src="/logo-removebg-preview.png"
              alt="DrivePortz Logo"
              style={{ height: '44px', objectFit: 'contain' }}
            />
            <div>
              <h2 id={titleId} className="text-xl sm:text-2xl font-extrabold text-slate-900 tracking-tight">
                DrivePortz Privacy Policy
              </h2>
              <p className="text-sm font-medium text-slate-500 mt-1">
                Effective Date: July 19, 2026
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close privacy policy"
            className="p-2 rounded-xl hover:bg-slate-100 text-slate-400 hover:text-slate-600 transition-colors"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-6 sm:p-8 space-y-8 scroll-smooth">
          <p className="text-slate-600 leading-relaxed">
            DrivePortz respects your privacy and is committed to protecting your personal information.
          </p>

          <section>
            <h3 className="text-lg font-bold text-slate-900 mb-3">1. Information We Collect</h3>
            <p className="text-slate-600 leading-relaxed">
              We may collect your name, email address, phone number, vehicle details, location (when permitted), and any information you provide while using our services.
            </p>
          </section>

          <section>
            <h3 className="text-lg font-bold text-slate-900 mb-3">2. How We Use Your Information</h3>
            <p className="text-slate-600 leading-relaxed">
              We use your information to provide services, process bookings, improve our platform, communicate with you, and enhance customer support.
            </p>
          </section>

          <section>
            <h3 className="text-lg font-bold text-slate-900 mb-3">3. Information Sharing</h3>
            <p className="text-slate-600 leading-relaxed">
              We may share relevant information with trusted service partners only to fulfill your requested services. We do not sell your personal information.
            </p>
          </section>

          <section>
            <h3 className="text-lg font-bold text-slate-900 mb-3">4. Data Security</h3>
            <p className="text-slate-600 leading-relaxed">
              We use reasonable technical and organizational measures to protect your information from unauthorized access, disclosure, or misuse.
            </p>
          </section>

          <section>
            <h3 className="text-lg font-bold text-slate-900 mb-3">5. Cookies</h3>
            <p className="text-slate-600 leading-relaxed">
              Our website may use cookies and similar technologies to improve functionality and analyze website usage.
            </p>
          </section>

          <section>
            <h3 className="text-lg font-bold text-slate-900 mb-3">6. Your Rights</h3>
            <p className="text-slate-600 leading-relaxed">
              You may request access to, correction of, or deletion of your personal information, subject to applicable law.
            </p>
          </section>

          <section>
            <h3 className="text-lg font-bold text-slate-900 mb-3">7. Third-Party Links</h3>
            <p className="text-slate-600 leading-relaxed">
              Our website may contain links to third-party websites. We are not responsible for their privacy practices or content.
            </p>
          </section>

          <section>
            <h3 className="text-lg font-bold text-slate-900 mb-3">8. Policy Updates</h3>
            <p className="text-slate-600 leading-relaxed">
              We may update this Privacy Policy periodically. The latest version will always be available on the DrivePortz website.
            </p>
          </section>

          <section>
            <h3 className="text-lg font-bold text-slate-900 mb-3">9. Government Documents & Grievance Officer</h3>
            <p className="text-slate-600 leading-relaxed">
              DrivePortz does not collect or mandate Aadhaar cards. Driving licences, RC books, and insurance documents are stored privately and accessed only via short-lived signed links after verifying ownership, and can be deleted anytime. For privacy, correction, erasure, or grievance redressal requests under the DPDP Act, 2023, contact <a href="mailto:driveportz3@gmail.com" className="font-semibold text-teal-700 hover:underline">driveportz3@gmail.com</a>.
            </p>
          </section>
        </div>

        {/* Sticky Footer */}
        <div className="flex-shrink-0 px-6 py-4 border-t border-slate-100 bg-slate-50/80 backdrop-blur-md rounded-b-2xl md:rounded-b-3xl">
          <button
            onClick={onClose}
            className="w-full bg-slate-200 text-slate-800 font-bold py-3 px-4 rounded-xl hover:bg-slate-300 transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};

export default PrivacyPolicyModal;
