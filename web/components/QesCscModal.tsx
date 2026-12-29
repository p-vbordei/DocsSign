import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Smartphone,
  Lock,
  Check,
  KeyRound,
  FileCheck2,
  ExternalLink,
  Award,
} from 'lucide-react';
import { api } from '../api';

interface QesCscModalProps {
  isOpen: boolean;
  token: string;
  recipientName: string;
  recipientEmail: string;
  defaultProvider?: string;
  onSuccess: (certificate: any) => void;
  onCancel: () => void;
}

export const QesCscModal: React.FC<QesCscModalProps> = ({
  isOpen,
  token,
  recipientName,
  recipientEmail,
  defaultProvider = 'certSIGN',
  onSuccess,
  onCancel,
}) => {
  const [providers, setProviders] = useState<{ id: string; name: string; country: string; description: string; badgeColor: string }[]>([]);
  const [selectedProvider, setSelectedProvider] = useState(defaultProvider);
  const [step, setStep] = useState<'select' | 'otp' | 'authorizing' | 'success'>('select');
  const [challengeId, setChallengeId] = useState('');
  const [otpCode, setOtpCode] = useState('123456');
  const [otpNotice, setOtpNotice] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [issuedCert, setIssuedCert] = useState<any>(null);

  useEffect(() => {
    if (isOpen) {
      loadProviders();
    }
  }, [isOpen]);

  const loadProviders = async () => {
    try {
      const list = await api.getCscProviders();
      setProviders(list);
    } catch {
      // fallback default list
      setProviders([
        { id: 'certSIGN', name: 'certSIGN (Paperless QES - Romania & EU)', country: 'RO', description: 'EU Qualified Trust Service Provider (QTSP) compliant with eIDAS Article 25(2).', badgeColor: '#107C41' },
        { id: 'InfoCert', name: 'InfoCert (GoSign QES - Italy & EU)', country: 'IT', description: 'Largest European Qualified Trust Service Provider.', badgeColor: '#005CB9' },
        { id: 'Namirial', name: 'Namirial Trust Services (EU)', country: 'EU', description: 'Qualified eIDAS digital trust services across European jurisdiction.', badgeColor: '#6B21A8' },
        { id: 'D-Trust', name: 'D-Trust (Bundesdruckerei Group - Germany)', country: 'DE', description: 'German federal security printing and qualified cloud signatures.', badgeColor: '#D97706' },
      ]);
    }
  };

  const handleRequestOtp = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await api.requestCscOtp(token, selectedProvider);
      setChallengeId(res.challengeId);
      setOtpNotice(res.message);
      setOtpCode(res.sampleOtp || '123456');
      setStep('otp');
    } catch (err) {
      setError((err as Error).message || 'Failed to dispatch 2FA OTP code');
    } finally {
      setLoading(false);
    }
  };

  const handleAuthorize = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otpCode.trim()) {
      setError('Please enter the 6-digit authorization OTP.');
      return;
    }

    try {
      setLoading(true);
      setError(null);
      setStep('authorizing');

      // CSC Remote Signing Ceremony animation
      await new Promise((r) => setTimeout(r, 1500));

      const res = await api.authorizeCsc(token, challengeId || 'chal_demo', otpCode.trim(), selectedProvider);
      setIssuedCert(res.certificate);
      setStep('success');

      setTimeout(() => {
        onSuccess(res.certificate);
      }, 1600);
    } catch (err) {
      setError((err as Error).message || 'Failed to authorize qualified signature');
      setStep('otp');
    } finally {
      setLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl max-w-xl w-full border border-slate-200 overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-200">
        
        {/* Header */}
        <div className="bg-gradient-to-r from-[#002B49] to-[#0A3B60] px-6 py-4 text-white flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center font-bold shadow-md">
              <Award className="w-6 h-6 text-[#FFC820]" />
            </div>
            <div>
              <h3 className="text-base font-bold leading-tight flex items-center space-x-2">
                <span>eIDAS Qualified Electronic Signature (QES)</span>
              </h3>
              <p className="text-xs text-slate-300">Cloud Signature Consortium (CSC) Remote Signing</p>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
            Art. 25(2) eIDAS
          </span>
        </div>

        {/* Content */}
        <div className="p-6">
          {error && (
            <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-center space-x-2">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Legal Notice */}
          <div className="mb-5 p-3.5 bg-emerald-50/60 border border-emerald-200 rounded-xl flex items-start space-x-3">
            <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
            <div className="text-xs text-emerald-900 leading-relaxed">
              <strong className="font-bold">Legal Equivalent to Handwritten Signature:</strong> Under EU Regulation 910/2014 (eIDAS) Article 25(2), a Qualified Electronic Signature carries the highest legal presumption across all European Union member states and court jurisdictions.
            </div>
          </div>

          {step === 'select' && (
            <div className="space-y-4">
              <div>
                <h4 className="text-sm font-bold text-slate-900">Select Qualified Trust Service Provider (QTSP)</h4>
                <p className="text-xs text-slate-500">Choose the accredited trust provider holding your qualified digital certificate:</p>
              </div>

              <div className="space-y-2.5">
                {providers.map((p) => {
                  const isSelected = selectedProvider === p.id;
                  return (
                    <div
                      key={p.id}
                      onClick={() => setSelectedProvider(p.id)}
                      className={`p-3.5 rounded-xl border cursor-pointer transition-all flex items-center justify-between ${
                        isSelected
                          ? 'border-emerald-600 bg-emerald-50/50 ring-2 ring-emerald-500/20'
                          : 'border-slate-200 hover:border-slate-300 bg-white'
                      }`}
                    >
                      <div className="space-y-0.5">
                        <div className="flex items-center space-x-2">
                          <span className="text-xs font-bold text-slate-900">{p.name}</span>
                          <span className="text-[10px] font-bold px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 border border-slate-200 font-mono">
                            {p.country}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500">{p.description}</p>
                      </div>

                      <div className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                        isSelected ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-slate-300'
                      }`}>
                        {isSelected && <Check className="w-3 h-3 stroke-[3]" />}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="pt-3 flex justify-between items-center border-t border-slate-100">
                <button
                  type="button"
                  onClick={onCancel}
                  className="text-xs font-medium text-slate-500 hover:text-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleRequestOtp}
                  disabled={loading}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-md transition-all flex items-center space-x-1.5"
                >
                  <span>Request Mobile 2FA OTP</span>
                  <Smartphone className="w-4 h-4 ml-1" />
                </button>
              </div>
            </div>
          )}

          {step === 'otp' && (
            <form onSubmit={handleAuthorize} className="space-y-4">
              <div>
                <h4 className="text-sm font-bold text-slate-900">Authorize Qualified Cloud Signing</h4>
                <p className="text-xs text-slate-500 mt-1">{otpNotice}</p>
              </div>

              <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-500">Signer Identity:</span>
                  <span className="font-bold text-slate-800">{recipientName}</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-500">QTSP Provider:</span>
                  <span className="font-bold text-emerald-700">{selectedProvider} S.A.</span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-500">Timestamp Authority (TSA):</span>
                  <span className="font-mono text-slate-700">RFC 3161 Qualified TSA</span>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-bold text-slate-800">Enter 6-Digit Mobile OTP</label>
                  <button
                    type="button"
                    onClick={() => setOtpCode('123456')}
                    className="text-[11px] text-[#005CB9] hover:underline font-semibold"
                  >
                    Auto-Fill Demo Code (123456)
                  </button>
                </div>
                <input
                  type="text"
                  maxLength={6}
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  placeholder="123456"
                  className="w-full text-center text-lg font-mono tracking-widest p-2.5 bg-slate-50 border border-slate-300 rounded-xl outline-none focus:ring-2 focus:ring-emerald-600"
                  autoFocus
                  required
                />
              </div>

              <div className="pt-3 flex justify-between items-center border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setStep('select')}
                  className="text-xs font-medium text-slate-500 hover:text-slate-800"
                >
                  Back to Provider
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-md transition-all flex items-center space-x-1.5"
                >
                  <KeyRound className="w-4 h-4" />
                  <span>Authorize & Sign with QES</span>
                </button>
              </div>
            </form>
          )}

          {step === 'authorizing' && (
            <div className="py-10 text-center space-y-3">
              <div className="w-12 h-12 border-4 border-emerald-600 border-t-transparent rounded-full animate-spin mx-auto"></div>
              <div>
                <h4 className="text-sm font-bold text-slate-900">Sealing with Qualified Digital Certificate...</h4>
                <p className="text-xs text-slate-500 mt-1">
                  Hashing document digest and applying PAdES Baseline-LT signature via {selectedProvider} CSC remote HSM.
                </p>
              </div>
            </div>
          )}

          {step === 'success' && (
            <div className="py-6 text-center space-y-4">
              <div className="w-14 h-14 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto shadow-inner">
                <CheckCircle2 className="w-9 h-9" />
              </div>
              <div>
                <h4 className="text-base font-bold text-slate-900">Qualified Signature (QES) Certified</h4>
                <p className="text-xs text-slate-500 mt-1">
                  eIDAS Certificate Serial: <strong className="font-mono text-emerald-800">{issuedCert?.certSerial}</strong>
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Issued by {issuedCert?.issuer} with Qualified TSA Timestamp.
                </p>
              </div>
              <p className="text-xs font-semibold text-emerald-700">Returning to ceremony...</p>
            </div>
          )}

        </div>

      </div>
    </div>
  );
};
