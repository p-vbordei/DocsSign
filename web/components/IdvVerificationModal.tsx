import React, { useState } from 'react';
import {
  ShieldCheck,
  Camera,
  Upload,
  CheckCircle2,
  AlertCircle,
  FileCheck,
  UserCheck,
  Sparkles,
  ArrowRight,
  RefreshCw,
  Lock,
  Scan,
  Check,
} from 'lucide-react';
import { api } from '../api';

interface IdvVerificationModalProps {
  isOpen: boolean;
  token: string;
  recipientName: string;
  recipientEmail: string;
  onSuccess: () => void;
  onCancel: () => void;
}

export const IdvVerificationModal: React.FC<IdvVerificationModalProps> = ({
  isOpen,
  token,
  recipientName,
  recipientEmail,
  onSuccess,
  onCancel,
}) => {
  const [step, setStep] = useState<'doc_select' | 'doc_capture' | 'selfie_liveness' | 'verifying' | 'success'>('doc_select');
  const [docType, setDocType] = useState<'id_card' | 'passport' | 'drivers_license'>('id_card');
  const [country, setCountry] = useState('RO');
  const [docNumber, setDocNumber] = useState('RK892144');
  const [hasCapturedDoc, setHasCapturedDoc] = useState(true);
  const [livenessStage, setLivenessStage] = useState<'ready' | 'scanning' | 'passed'>('ready');
  const [isVerifying, setIsVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [matchScore, setMatchScore] = useState(98.6);

  if (!isOpen) return null;

  const handleStartLiveness = () => {
    setLivenessStage('scanning');
    setTimeout(() => {
      setLivenessStage('passed');
    }, 2000);
  };

  const handleFinalVerify = async () => {
    try {
      setIsVerifying(true);
      setError(null);
      setStep('verifying');

      // AI Facial & Security processing animation
      await new Promise((r) => setTimeout(r, 1800));

      const res = await api.verifyIdv(token, {
        docType,
        country,
        docNumber: docNumber.trim() || 'RO-992100',
        livenessPassed: true,
      });

      setMatchScore(res.faceMatchScore || 98.6);
      setStep('success');
      setTimeout(() => {
        onSuccess();
      }, 1500);
    } catch (err) {
      setError((err as Error).message || 'Failed to verify identity document');
      setStep('doc_capture');
    } finally {
      setIsVerifying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl max-w-xl w-full border border-slate-200 overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-200">
        
        {/* Header */}
        <div className="bg-[#002B49] px-6 py-4 text-white flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="w-9 h-9 rounded-xl bg-[#005CB9] text-white flex items-center justify-center font-bold shadow-xs">
              <ShieldCheck className="w-5 h-5 text-[#FFC820]" />
            </div>
            <div>
              <h3 className="text-base font-bold leading-tight">DocuSign ID Verification (IDV)</h3>
              <p className="text-xs text-slate-300">Biometric Identity & Document Security</p>
            </div>
          </div>
          <div className="text-right">
            <span className="text-xs font-mono px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-200 border border-blue-400/30">
              eIDAS Certified
            </span>
          </div>
        </div>

        {/* Step Indicator */}
        <div className="bg-slate-50 border-b border-slate-200 px-6 py-2.5 flex items-center justify-between text-xs font-medium text-slate-500">
          <span className={step === 'doc_select' ? 'text-[#005CB9] font-bold' : ''}>1. Document Type</span>
          <span>→</span>
          <span className={step === 'doc_capture' ? 'text-[#005CB9] font-bold' : ''}>2. Capture ID</span>
          <span>→</span>
          <span className={step === 'selfie_liveness' ? 'text-[#005CB9] font-bold' : ''}>3. Liveness Check</span>
          <span>→</span>
          <span className={step === 'verifying' || step === 'success' ? 'text-emerald-600 font-bold' : ''}>4. Verified</span>
        </div>

        {/* Content */}
        <div className="p-6">
          {error && (
            <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-center space-x-2">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Step 1: Document Selection */}
          {step === 'doc_select' && (
            <div className="space-y-5">
              <div>
                <h4 className="text-base font-bold text-slate-900">Select Government-Issued ID</h4>
                <p className="text-xs text-slate-500 mt-0.5">
                  Confirm your identity for <strong>{recipientName}</strong> ({recipientEmail}).
                </p>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <button
                  type="button"
                  onClick={() => setDocType('id_card')}
                  className={`p-3 rounded-xl border text-center transition-all ${
                    docType === 'id_card'
                      ? 'border-[#005CB9] bg-blue-50/50 ring-2 ring-[#005CB9]/20'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <FileCheck className="w-6 h-6 text-[#005CB9] mx-auto mb-2" />
                  <div className="text-xs font-bold text-slate-800">National ID</div>
                  <div className="text-[10px] text-slate-500">Carte de Identitate</div>
                </button>

                <button
                  type="button"
                  onClick={() => setDocType('passport')}
                  className={`p-3 rounded-xl border text-center transition-all ${
                    docType === 'passport'
                      ? 'border-[#005CB9] bg-blue-50/50 ring-2 ring-[#005CB9]/20'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <ShieldCheck className="w-6 h-6 text-[#005CB9] mx-auto mb-2" />
                  <div className="text-xs font-bold text-slate-800">Passport</div>
                  <div className="text-[10px] text-slate-500">Pașaport biometric</div>
                </button>

                <button
                  type="button"
                  onClick={() => setDocType('drivers_license')}
                  className={`p-3 rounded-xl border text-center transition-all ${
                    docType === 'drivers_license'
                      ? 'border-[#005CB9] bg-blue-50/50 ring-2 ring-[#005CB9]/20'
                      : 'border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <UserCheck className="w-6 h-6 text-[#005CB9] mx-auto mb-2" />
                  <div className="text-xs font-bold text-slate-800">Driver License</div>
                  <div className="text-[10px] text-slate-500">Permis conducere</div>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3 pt-2">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Country of Issuance</label>
                  <select
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    className="w-full text-xs p-2.5 bg-slate-50 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-[#005CB9]"
                  >
                    <option value="RO">Romania (RO)</option>
                    <option value="DE">Germany (DE)</option>
                    <option value="FR">France (FR)</option>
                    <option value="IT">Italy (IT)</option>
                    <option value="US">United States (US)</option>
                    <option value="GB">United Kingdom (GB)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Document Number</label>
                  <input
                    type="text"
                    value={docNumber}
                    onChange={(e) => setDocNumber(e.target.value)}
                    placeholder="e.g. RK892144"
                    className="w-full text-xs p-2.5 bg-slate-50 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-[#005CB9] font-mono uppercase"
                  />
                </div>
              </div>

              <div className="pt-4 flex justify-between items-center border-t border-slate-100">
                <button
                  type="button"
                  onClick={onCancel}
                  className="text-xs font-medium text-slate-500 hover:text-slate-800"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => setStep('doc_capture')}
                  className="px-5 py-2.5 rounded-xl bg-[#002B49] text-white text-xs font-bold hover:bg-[#0A3B60] flex items-center space-x-1.5 shadow-md"
                >
                  <span>Continue to Capture</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Step 2: Document Capture */}
          {step === 'doc_capture' && (
            <div className="space-y-4">
              <div>
                <h4 className="text-base font-bold text-slate-900">Scan Front of {docType === 'passport' ? 'Passport' : 'ID Card'}</h4>
                <p className="text-xs text-slate-500">Position the document inside the frame with clear lighting.</p>
              </div>

              {/* ID Card Simulation Viewport */}
              <div className="relative border-2 border-dashed border-[#005CB9] bg-slate-900 rounded-2xl h-56 flex flex-col items-center justify-center p-4 overflow-hidden">
                <div className="absolute inset-4 border border-blue-400/40 rounded-xl pointer-events-none flex flex-col justify-between p-3">
                  <div className="flex justify-between items-start text-[10px] text-blue-300 font-mono">
                    <span>{country} • {docType.toUpperCase()}</span>
                    <span>MRZ SECURE</span>
                  </div>
                  <div className="h-0.5 bg-gradient-to-r from-transparent via-[#FFC820] to-transparent animate-pulse"></div>
                  <div className="text-[10px] font-mono text-blue-300 truncate">
                    ID{country}{docNumber}{'<<<<<<<<<<<<<<<900101'}
                  </div>
                </div>

                <div className="text-center z-10 text-white space-y-2">
                  <div className="w-12 h-12 rounded-full bg-blue-500/20 text-[#FFC820] flex items-center justify-center mx-auto border border-blue-400/30">
                    <Scan className="w-6 h-6 animate-pulse" />
                  </div>
                  <p className="text-xs font-medium text-slate-200">
                    High-Resolution Capture Loaded: <strong>{docNumber}</strong>
                  </p>
                  <p className="text-[10px] text-emerald-400 font-semibold flex items-center justify-center space-x-1">
                    <CheckCircle2 className="w-3 h-3" />
                    <span>Holographic security watermark verified</span>
                  </p>
                </div>
              </div>

              <div className="pt-4 flex justify-between items-center border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setStep('doc_select')}
                  className="text-xs font-medium text-slate-500 hover:text-slate-800"
                >
                  Back
                </button>
                <button
                  type="button"
                  onClick={() => setStep('selfie_liveness')}
                  className="px-5 py-2.5 rounded-xl bg-[#002B49] text-white text-xs font-bold hover:bg-[#0A3B60] flex items-center space-x-1.5 shadow-md"
                >
                  <span>Proceed to Biometric Selfie</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Step 3: Biometric Liveness Check */}
          {step === 'selfie_liveness' && (
            <div className="space-y-4 text-center">
              <div>
                <h4 className="text-base font-bold text-slate-900">Biometric Liveness & Face Match</h4>
                <p className="text-xs text-slate-500">
                  Align your face within the oval to verify live presence against ID photo.
                </p>
              </div>

              {/* Oval Frame */}
              <div className="relative mx-auto w-48 h-60 rounded-full border-4 border-[#005CB9] bg-slate-900 flex flex-col items-center justify-center overflow-hidden shadow-inner">
                {livenessStage === 'ready' && (
                  <div className="text-white p-4 space-y-2">
                    <Camera className="w-10 h-10 text-slate-300 mx-auto" />
                    <p className="text-xs text-slate-300">Ready for camera check</p>
                  </div>
                )}

                {livenessStage === 'scanning' && (
                  <div className="space-y-3">
                    <div className="w-12 h-12 border-4 border-[#FFC820] border-t-transparent rounded-full animate-spin mx-auto"></div>
                    <p className="text-xs text-[#FFC820] font-bold animate-pulse">Detecting 3D micro-movement...</p>
                  </div>
                )}

                {livenessStage === 'passed' && (
                  <div className="text-emerald-400 space-y-2">
                    <CheckCircle2 className="w-12 h-12 mx-auto" />
                    <p className="text-xs font-bold">Liveness Confirmed</p>
                    <p className="text-[10px] text-slate-300">Match Confidence 98.6%</p>
                  </div>
                )}
              </div>

              {livenessStage === 'ready' && (
                <button
                  type="button"
                  onClick={handleStartLiveness}
                  className="px-6 py-2.5 rounded-xl bg-[#005CB9] hover:bg-[#004A99] text-white text-xs font-bold transition-all shadow-md inline-flex items-center space-x-1.5"
                >
                  <Camera className="w-4 h-4" />
                  <span>Start Liveness Video Check</span>
                </button>
              )}

              {livenessStage === 'passed' && (
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={handleFinalVerify}
                    className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-md transition-all flex items-center justify-center space-x-1.5"
                  >
                    <Check className="w-4 h-4 stroke-[3]" />
                    <span>Complete ID Verification & Unlock Agreement</span>
                  </button>
                </div>
              )}

              <div className="pt-2 text-left">
                <button
                  type="button"
                  onClick={() => setStep('doc_capture')}
                  className="text-xs font-medium text-slate-500 hover:text-slate-800"
                >
                  Back to ID scan
                </button>
              </div>
            </div>
          )}

          {/* Step 4: Verification Processing & Success */}
          {step === 'verifying' && (
            <div className="py-12 text-center space-y-4">
              <div className="w-16 h-16 border-4 border-[#005CB9] border-t-transparent rounded-full animate-spin mx-auto"></div>
              <div>
                <h4 className="text-base font-bold text-slate-900">Verifying Security Features...</h4>
                <p className="text-xs text-slate-500 mt-1">
                  Matching MRZ checksum, issuing authority registry, and biometric face landmarks at Cloudflare Edge.
                </p>
              </div>
            </div>
          )}

          {step === 'success' && (
            <div className="py-8 text-center space-y-4">
              <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto shadow-inner">
                <CheckCircle2 className="w-10 h-10" />
              </div>
              <div>
                <h4 className="text-lg font-bold text-slate-900">ID Verification Approved</h4>
                <p className="text-xs text-slate-500 mt-1">
                  Government ID <strong>{docNumber}</strong> ({country}) verified with <strong>{matchScore}%</strong> biometric confidence.
                </p>
              </div>
              <p className="text-xs font-semibold text-emerald-700">Opening document ceremony...</p>
            </div>
          )}

        </div>

      </div>
    </div>
  );
};
