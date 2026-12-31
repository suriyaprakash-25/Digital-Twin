import { Link } from 'react-router-dom';
import { ShieldCheck, ArrowLeft, Database, FileText, Brain, CreditCard } from 'lucide-react';

const Section = ({ title, children }) => (
  <section className="space-y-3">
    <h2 className="text-xl font-extrabold text-slate-900">{title}</h2>
    <div className="space-y-3 text-sm sm:text-base leading-7 text-slate-600">{children}</div>
  </section>
);

export default function PrivacyPolicy() {
  return (
    <main className="min-h-screen bg-slate-50 px-4 py-8 sm:py-12">
      <div className="max-w-4xl mx-auto">
        <Link to="/" className="inline-flex items-center gap-2 text-sm font-bold text-slate-600 hover:text-teal-700 mb-6">
          <ArrowLeft className="h-4 w-4" /> Back to DrivePortz
        </Link>

        <article className="bg-white border border-slate-200 rounded-3xl shadow-sm p-6 sm:p-10 space-y-8">
          <header className="border-b border-slate-100 pb-6">
            <div className="flex items-center gap-3">
              <ShieldCheck className="h-8 w-8 text-teal-600" />
              <h1 className="text-3xl sm:text-4xl font-black text-slate-900">Privacy & Data Handling Notice</h1>
            </div>
            <p className="mt-3 text-slate-500 font-medium">Pilot version: 2026-09-v1 • Effective 18 September 2026</p>
          </header>

          <Section title="1. What DrivePortz collects">
            <p>DrivePortz processes account information, contact details, vehicle records, booking and service history, garage information, payment and invoice metadata, support/feedback records, and information you submit to AI-assisted features.</p>
            <p>When you choose to upload documents, DrivePortz may process vehicle-related files such as insurance policies, licence documents, service bills, garage images and dispute evidence.</p>
          </Section>

          <Section title="2. Why this data is used">
            <p>We use this information to authenticate users, manage vehicles and garages, enable bookings and service records, create invoices and payment records, provide notifications, support disputes and audit trails, and operate the Vehicle Doctor/CoPilot features.</p>
          </Section>

          <Section title="3. Vehicle and document upload consent (DPDP Act, 2023)">
            <div className="rounded-2xl border border-teal-200 bg-teal-50 p-4 space-y-2">
              <p className="font-semibold text-slate-800">Only upload documents you are authorised to provide. Do not upload Aadhaar cards.</p>
              <p>By uploading a driving licence, RC book, or insurance document, you consent to DrivePortz storing that file privately for vehicle history, ownership verification, and reminder features. New government/insurance documents are stored using authenticated private storage and served only through short-lived signed access links after verifying ownership.</p>
              <p>DrivePortz does <strong>not</strong> collect or mandate Aadhaar numbers or Aadhaar card copies. Sensitive identifiers (such as Aadhaar/PAN) are redacted from application logs.</p>
            </div>
          </Section>

          <Section title="4. Service providers">
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-slate-200 p-4"><Database className="h-5 w-5 text-teal-600 mb-2" /><b>Infrastructure & storage</b><p>MongoDB-backed application data and Cloudinary-backed uploaded files.</p></div>
              <div className="rounded-xl border border-slate-200 p-4"><CreditCard className="h-5 w-5 text-teal-600 mb-2" /><b>No Online Payments</b><p>No online payments are collected and no payment gateway checkout is active. Historical payment metadata is retained strictly for audit/record purposes.</p></div>
              <div className="rounded-xl border border-slate-200 p-4"><Brain className="h-5 w-5 text-teal-600 mb-2" /><b>AI services</b><p>Vehicle Doctor/CoPilot requests may be processed through configured AI providers such as Groq or Gemini.</p></div>
              <div className="rounded-xl border border-slate-200 p-4"><FileText className="h-5 w-5 text-teal-600 mb-2" /><b>Login & messaging</b><p>Google authentication, Firebase notifications and configured email delivery services may process the minimum information required for those functions.</p></div>
            </div>
          </Section>

          <Section title="5. Security and access">
            <p>DrivePortz applies authentication, role-based access controls, audit logging, payment signature verification, restricted production origins and persistent storage controls. No internet service can guarantee absolute security, so pilot users should use strong unique passwords and report suspicious activity promptly.</p>
          </Section>

          <Section title="6. Retention, deletion, and your rights">
            <p>You may access, correct, or permanently delete uploaded driving licence, RC book, and insurance documents directly from your profile, vehicle, or insurance pages. Archiving a vehicle automatically purges its stored RC book and insurance document files from persistent storage.</p>
            <p>Under the Digital Personal Data Protection Act, 2023 and Rules, you have the right to request a summary of your personal data, correction, erasure, consent withdrawal, and grievance redressal. Other operational records may be retained only while required for service history, dispute resolution, or legal obligations.</p>
          </Section>

          <Section title="7. AI outputs">
            <p>AI-generated vehicle guidance is informational support. It may be incomplete or inaccurate and must not replace inspection by a qualified mechanic, emergency responder, insurer or other professional when safety or significant cost is involved.</p>
          </Section>

          <Section title="8. Breach reporting, changes, and Grievance Officer">
            <p>In the event of a personal data breach or cybersecurity incident, DrivePortz follows applicable Indian notification obligations (including CERT-In Directions and DPDP Rules requirements). If this notice changes materially, we will publish an updated version date.</p>
            <p><strong>Grievance Officer / Privacy Contact:</strong> Email <a href="mailto:driveportz3@gmail.com" className="font-semibold text-teal-700 hover:underline">driveportz3@gmail.com</a> for access, correction, erasure, or data-handling requests.</p>
          </Section>

          <div className="pt-4 border-t border-slate-100 flex flex-wrap gap-3">
            <Link to="/terms" className="font-bold text-teal-700 hover:text-teal-800">Read Terms of Service</Link>
            <Link to="/signup" className="font-bold text-slate-700 hover:text-slate-900">Create account</Link>
          </div>
        </article>
      </div>
    </main>
  );
}
