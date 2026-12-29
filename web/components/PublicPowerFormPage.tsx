import React, { useState, useEffect } from 'react';
import {
  FileText,
  ShieldCheck,
  CheckCircle2,
  Lock,
  ArrowRight,
  Sparkles,
  Building,
  AlertCircle,
  FileCheck2,
} from 'lucide-react';
import { api } from '../api';
import type { Brand } from '../types';

interface PublicPowerFormPageProps {
  powerformId: string;
  onStartSigning: (signingToken: string) => void;
  onCancel: () => void;
}

export const PublicPowerFormPage: React.FC<PublicPowerFormPageProps> = ({
  powerformId,
  onStartSigning,
  onCancel,
}) => {
  const [data, setData] = useState<{
    powerform: any;
    template: any;
    brand: Brand;
  } | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Form Fields
  const [signerName, setSignerName] = useState('');
  const [signerEmail, setSignerEmail] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    loadPublicForm();
  }, [powerformId]);

  const loadPublicForm = async () => {
    try {
      setIsLoading(true);
      setError(null);
      const res = await api.getPublicPowerForm(powerformId);
      setData(res);
    } catch (err: any) {
      setError(err.message || 'PowerForm is unavailable or has expired');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!signerName.trim() || !signerEmail.trim()) return;

    try {
      setIsSubmitting(true);
      const res = await api.submitPublicPowerForm(powerformId, {
        signerName: signerName.trim(),
        signerEmail: signerEmail.trim(),
      });

      // Directly transition into signing ceremony
      onStartSigning(res.signingToken);
    } catch (err: any) {
      alert('Error initiating signing ceremony: ' + err.message);
      setIsSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="text-center space-y-3">
          <div className="w-10 h-10 border-3 border-[#005CB9] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-xs font-semibold text-slate-500">Loading PowerForm agreement...</p>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl p-8 border border-slate-200 text-center shadow-lg space-y-4">
          <div className="w-12 h-12 rounded-full bg-red-50 text-red-500 flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h3 className="text-base font-bold text-slate-900">Form Unavailable</h3>
          <p className="text-xs text-slate-500">{error || 'This PowerForm cannot be loaded.'}</p>
          <button
            onClick={onCancel}
            className="px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl transition-colors"
          >
            Return to Dashboard
          </button>
        </div>
      </div>
    );
  }

  const { powerform, template, brand } = data;
  const primaryColor = brand?.primaryColor || '#005CB9';
  const headerBgColor = brand?.headerBgColor || '#002B49';

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col">
      {/* Branded Header */}
      <header
        className="px-6 py-4 flex items-center justify-between text-white shadow-md"
        style={{ backgroundColor: headerBgColor }}
      >
        <div className="flex items-center space-x-3">
          {brand?.logoUrl ? (
            <img src={brand.logoUrl} alt="Logo" className="h-7 object-contain rounded" />
          ) : (
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center font-bold text-sm shadow-xs"
              style={{ backgroundColor: brand?.accentColor || '#FFC820', color: headerBgColor }}
            >
              DS
            </div>
          )}
          <div>
            <h1 className="text-sm font-bold tracking-tight">{brand?.companyName || 'DocsSign'}</h1>
            <p className="text-[10px] text-slate-300">Official Self-Service Signing Portal</p>
          </div>
        </div>

        <div className="flex items-center space-x-2 text-xs text-slate-200">
          <ShieldCheck className="w-4 h-4 text-emerald-400" />
          <span className="hidden sm:inline text-[11px]">256-bit Encrypted • eIDAS Compliant</span>
          <button
            onClick={onCancel}
            className="text-[11px] hover:text-white text-slate-400 underline ml-2"
          >
            Exit
          </button>
        </div>
      </header>

      {/* Main Content Card */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div className="max-w-xl w-full bg-white rounded-2xl shadow-xl border border-slate-200 overflow-hidden">
          {/* Card Top Brand Banner */}
          <div
            className="px-8 py-6 text-white"
            style={{ backgroundColor: primaryColor }}
          >
            <span className="text-[10px] font-bold uppercase tracking-widest bg-white/20 px-2 py-0.5 rounded inline-block mb-2">
              DocuSign PowerForm
            </span>
            <h2 className="text-xl font-bold leading-snug">{powerform.title}</h2>
            {powerform.description && (
              <p className="text-xs text-white/90 mt-1">{powerform.description}</p>
            )}
          </div>

          {/* Form Body */}
          <form onSubmit={handleSubmit} className="p-8 space-y-6">
            {powerform.instructions && (
              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600 space-y-1">
                <span className="font-bold text-slate-800 block">Signer Instructions:</span>
                <p>{powerform.instructions}</p>
              </div>
            )}

            <div className="space-y-4">
              <span className="block text-xs font-bold uppercase tracking-wider text-slate-500">
                1. Identify Yourself
              </span>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Full Legal Name *
                </label>
                <input
                  type="text"
                  required
                  value={signerName}
                  onChange={(e) => setSignerName(e.target.value)}
                  placeholder="e.g. Elena Popescu"
                  className="w-full text-sm border border-slate-300 rounded-xl px-3.5 py-2.5 outline-none focus:ring-2 focus:ring-[#005CB9] transition-all"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Email Address *
                </label>
                <input
                  type="email"
                  required
                  value={signerEmail}
                  onChange={(e) => setSignerEmail(e.target.value)}
                  placeholder="name@company.com"
                  className="w-full text-sm border border-slate-300 rounded-xl px-3.5 py-2.5 outline-none focus:ring-2 focus:ring-[#005CB9] transition-all"
                />
                <span className="text-[10px] text-slate-400 mt-1 block">
                  A signed copy with the Certificate of Completion will be sent to this email.
                </span>
              </div>
            </div>

            {/* Document Snapshot */}
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl flex items-center justify-between text-xs text-slate-600">
              <div className="flex items-center space-x-2.5">
                <FileCheck2 className="w-5 h-5 text-[#005CB9]" />
                <div>
                  <div className="font-bold text-slate-800">{template.title}</div>
                  <div className="text-[11px] text-slate-400">{template.documentName}</div>
                </div>
              </div>
              <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                Ready to Sign
              </span>
            </div>

            {/* Submit Action */}
            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-3 px-4 rounded-xl text-white font-bold text-sm shadow-md flex items-center justify-center space-x-2 transition-all hover:opacity-95 cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: primaryColor }}
            >
              {isSubmitting ? (
                <span>Generating Personalized Agreement...</span>
              ) : (
                <>
                  <span>Begin Signing</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          {/* Footer note */}
          <div className="px-8 py-3 bg-slate-50 border-t border-slate-100 text-center text-[10px] text-slate-400">
            {brand?.footerText || 'Powered by DocsSign Enterprise Secure Signature Service'}
          </div>
        </div>
      </main>
    </div>
  );
};
