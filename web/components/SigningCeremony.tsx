import React, { useState, useEffect, useRef } from 'react';
import {
  FileText,
  CheckCircle2,
  AlertCircle,
  Download,
  ArrowDown,
  ArrowRight,
  ShieldCheck,
  ZoomIn,
  ZoomOut,
  PenTool,
  Clock,
  Sparkles,
  ChevronRight,
  Check,
  Calendar,
  ChevronDown,
  Ban,
  Award,
} from 'lucide-react';
import { api } from '../api';
import type { Envelope, Recipient, DocumentModel, DocumentField, Brand } from '../types';
import { SignatureModal } from './SignatureModal';
import { IdvVerificationModal } from './IdvVerificationModal';
import { KbaVerificationModal } from './KbaVerificationModal';
import { QesCscModal } from './QesCscModal';

interface SigningCeremonyProps {
  token: string;
  brand?: Brand | null;
  onComplete: () => void;
  onExit: () => void;
}

export const SigningCeremony: React.FC<SigningCeremonyProps> = ({
  token,
  brand: propBrand,
  onComplete,
  onExit,
}) => {
  const [brand, setBrand] = useState<Brand | null>(propBrand || null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [envelope, setEnvelope] = useState<Envelope | null>(null);
  const [recipient, setRecipient] = useState<Recipient | null>(null);
  const [document, setDocument] = useState<DocumentModel | null>(null);
  const [fields, setFields] = useState<DocumentField[]>([]);
  const [allRecipients, setAllRecipients] = useState<Recipient[]>([]);

  // Filled values map: fieldId -> value
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [activeModalField, setActiveModalField] = useState<DocumentField | null>(null);
  const [isSignatureModalOpen, setIsSignatureModalOpen] = useState(false);
  const [adoptedSignature, setAdoptedSignature] = useState<string | null>(null);

  // Completion state
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isCompleted, setIsCompleted] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(100);

  // Security Access Code state
  const [requiresAccessCode, setRequiresAccessCode] = useState(false);
  const [enteredCode, setEnteredCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);

  // IDV and KBA states
  const [requiresIdv, setRequiresIdv] = useState(false);
  const [requiresKba, setRequiresKba] = useState(false);

  // QES CSC state
  const [isQesModalOpen, setIsQesModalOpen] = useState(false);
  const [isQesAuthorized, setIsQesAuthorized] = useState(false);

  // Sequential order blocking state
  const [orderBlocked, setOrderBlocked] = useState<{ waitingFor: string } | null>(null);

  // Decline to sign modal state
  const [isDeclineModalOpen, setIsDeclineModalOpen] = useState(false);
  const [declineReason, setDeclineReason] = useState('');
  const [isDeclining, setIsDeclining] = useState(false);
  const [isDeclined, setIsDeclined] = useState(false);
  const [otherActionsOpen, setOtherActionsOpen] = useState(false);

  // Field refs for smooth scrolling to NEXT field
  const fieldRefs = useRef<Record<string, HTMLDivElement | null>>({});

  useEffect(() => {
    loadCeremony();
  }, [token]);

  const loadCeremony = async (codeToVerify?: string) => {
    try {
      setLoading(true);
      setError(null);
      setRequiresAccessCode(false);
      setRequiresKba(false);
      setRequiresIdv(false);
      setOrderBlocked(null);

      const url = codeToVerify ? `/sign/${token}?code=${encodeURIComponent(codeToVerify)}` : `/sign/${token}`;
      const res = await fetch(`/api${url}`);
      const data = await res.json() as any;

      if (!res.ok) {
        throw new Error(data.error || 'Failed to load document');
      }

      if (data.requiresAccessCode) {
        setRequiresAccessCode(true);
        if (codeToVerify || data.invalidCode) {
          setCodeError('Incorrect access code. Please check with sender.');
        }
        return;
      }

      if (data.requiresKba) {
        setRequiresKba(true);
        setRecipient(data.recipient);
        setEnvelope(data.envelope);
        return;
      }

      if (data.requiresIdv) {
        setRequiresIdv(true);
        setRecipient(data.recipient);
        setEnvelope(data.envelope);
        return;
      }

      if (data.blockedByOrder) {
        setOrderBlocked({ waitingFor: data.waitingFor });
        setEnvelope(data.envelope);
        setRecipient(data.recipient);
        return;
      }

      setEnvelope(data.envelope);
      setRecipient(data.recipient);
      setDocument(data.document);
      setFields(data.fields);
      setAllRecipients(data.recipients);
      if (data.brand) {
        setBrand(data.brand);
      }

      // Pre-fill existing values
      const initialValues: Record<string, string> = {};
      data.fields.forEach((f: any) => {
        if (f.value) {
          initialValues[f.id] = f.value;
        } else if (f.recipientId === data.recipient?.id) {
          if (f.type === 'date') {
            initialValues[f.id] = new Date().toISOString().split('T')[0];
          } else if (f.type === 'name' && data.recipient) {
            initialValues[f.id] = data.recipient.name;
          } else if (f.type === 'email' && data.recipient) {
            initialValues[f.id] = data.recipient.email;
          }
        }
      });
      setFieldValues(initialValues);
    } catch (err) {
      setError((err as Error).message || 'Failed to load document for signing');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyAccessCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!enteredCode.trim()) {
      setCodeError('Please enter an access code.');
      return;
    }
    try {
      setCodeError(null);
      await loadCeremony(enteredCode.trim());
    } catch {
      setCodeError('Incorrect access code. Please check with sender.');
    }
  };

  const handleDeclineSign = async () => {
    if (!declineReason.trim()) return;
    try {
      setIsDeclining(true);
      await api.declineSigning(token, declineReason.trim());
      setIsDeclined(true);
      setIsDeclineModalOpen(false);
    } catch (err) {
      alert('Error declining: ' + (err as Error).message);
    } finally {
      setIsDeclining(false);
    }
  };

  // Filter fields belonging to current recipient
  const myFields = fields.filter((f) => f.recipientId === recipient?.id);
  const requiredFields = myFields.filter((f) => f.required === 1);
  const remainingRequired = requiredFields.filter((f) => !fieldValues[f.id]);
  const isAllRequiredFilled = remainingRequired.length === 0;

  // Next field navigation (DocuSign START / NEXT tab behavior)
  const scrollToNextField = () => {
    const nextField = remainingRequired[0] || myFields[0];
    if (nextField && fieldRefs.current[nextField.id]) {
      fieldRefs.current[nextField.id]?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
      // Flash highlight
      fieldRefs.current[nextField.id]?.classList.add('ring-4', 'ring-amber-400');
      setTimeout(() => {
        fieldRefs.current[nextField.id]?.classList.remove('ring-4', 'ring-amber-400');
      }, 1500);
    }
  };

  const handleFieldClick = (field: DocumentField) => {
    if (field.type === 'signature' || field.type === 'initial') {
      if (adoptedSignature) {
        // Quick stamp with adopted signature
        setFieldValues((prev) => ({ ...prev, [field.id]: adoptedSignature }));
      } else {
        setActiveModalField(field);
        setIsSignatureModalOpen(true);
      }
    }
  };

  const handleAdoptSignature = (signatureDataUrl: string) => {
    setAdoptedSignature(signatureDataUrl);
    if (activeModalField) {
      setFieldValues((prev) => ({
        ...prev,
        [activeModalField.id]: signatureDataUrl,
      }));
    }
    // Auto-fill all other unassigned signature fields for this recipient
    myFields
      .filter((f) => f.type === 'signature' && !fieldValues[f.id])
      .forEach((f) => {
        setFieldValues((prev) => ({ ...prev, [f.id]: signatureDataUrl }));
      });
  };

  const handleSubmit = async () => {
    if (!isAllRequiredFilled) {
      scrollToNextField();
      return;
    }

    if (recipient?.signatureLevel === 'QES' && !isQesAuthorized && !recipient?.qesCertificateInfo) {
      setIsQesModalOpen(true);
      return;
    }

    try {
      setIsSubmitting(true);
      const myFieldIds = new Set(myFields.map((f) => f.id));
      const myFieldValues: Record<string, string> = {};
      for (const [key, val] of Object.entries(fieldValues)) {
        if (myFieldIds.has(key)) {
          myFieldValues[key] = val;
        }
      }
      const res = await api.submitSigningCeremony(token, myFieldValues, adoptedSignature || undefined);
      setIsCompleted(true);
    } catch (err) {
      alert('Error submitting signature: ' + (err as Error).message);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#F4F6F9] flex flex-col items-center justify-center space-y-4">
        <div className="w-12 h-12 border-4 border-[#005CB9] border-t-transparent rounded-full animate-spin"></div>
        <p className="text-slate-600 font-medium text-sm">Preparing secure signing ceremony at Cloudflare Edge...</p>
      </div>
    );
  }

  // Screen 1: Requires Access Code Verification
  if (requiresAccessCode) {
    return (
      <div className="min-h-screen bg-[#F4F6F9] flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-xl p-8 max-w-md w-full text-center space-y-6 border border-slate-200">
          <div className="w-14 h-14 rounded-full bg-blue-50 text-[#005CB9] flex items-center justify-center mx-auto">
            <ShieldCheck className="w-7 h-7" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-slate-900">Security Access Code Required</h2>
            <p className="text-xs text-slate-500 mt-1">
              The sender has protected this envelope with an authentication access code. Please enter the code below to access the document.
            </p>
          </div>

          <form onSubmit={handleVerifyAccessCode} className="space-y-4">
            <div>
              <input
                type="text"
                autoFocus
                value={enteredCode}
                onChange={(e) => {
                  setEnteredCode(e.target.value);
                  if (codeError) setCodeError(null);
                }}
                placeholder="Enter Access Code"
                className="w-full text-center text-lg font-mono tracking-widest py-2.5 px-4 border border-slate-300 rounded-xl focus:ring-2 focus:ring-[#005CB9] outline-none"
              />
              {codeError && (
                <p className="text-xs text-red-600 mt-1 font-medium">{codeError}</p>
              )}
            </div>

            <button
              type="submit"
              className="w-full py-2.5 px-4 rounded-xl bg-[#002B49] hover:bg-[#0A3B60] text-white font-bold text-sm shadow-md transition-all"
            >
              Validate & Access Document
            </button>
          </form>

          <button
            onClick={onExit}
            className="text-xs text-slate-500 hover:text-slate-800 transition-colors"
          >
            Cancel and Return to Dashboard
          </button>
        </div>
      </div>
    );
  }

  // Screen 1.1: Requires KBA (Knowledge-Based Authentication)
  if (requiresKba && recipient) {
    return (
      <KbaVerificationModal
        isOpen={true}
        token={token}
        recipientName={recipient.name}
        recipientEmail={recipient.email}
        onSuccess={() => {
          setRequiresKba(false);
          loadCeremony();
        }}
        onCancel={onExit}
      />
    );
  }

  // Screen 1.2: Requires DocuSign ID Verification (IDV)
  if (requiresIdv && recipient) {
    return (
      <IdvVerificationModal
        isOpen={true}
        token={token}
        recipientName={recipient.name}
        recipientEmail={recipient.email}
        onSuccess={() => {
          setRequiresIdv(false);
          loadCeremony();
        }}
        onCancel={onExit}
      />
    );
  }

  // Screen 2: Sequential Order Blocked Notice
  if (orderBlocked) {
    return (
      <div className="min-h-screen bg-[#F4F6F9] flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-xl p-8 max-w-lg w-full text-center space-y-6 border border-slate-200">
          <div className="w-14 h-14 rounded-full bg-amber-50 text-amber-600 flex items-center justify-center mx-auto">
            <Clock className="w-7 h-7" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-slate-900">Signing Order Notice</h2>
            <p className="text-sm text-slate-600 mt-2 leading-relaxed">
              This document uses <strong>Sequential Routing</strong>. It is currently waiting for <strong>{orderBlocked.waitingFor}</strong> to complete their signature before you can execute your portion.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-500 space-y-1">
            <div>Envelope: <strong>{envelope?.title}</strong></div>
            <div>Your Signer Position: <strong>Order #{recipient?.routingOrder}</strong></div>
            <div className="text-emerald-700 font-semibold pt-1">
              You will automatically be notified when it is your turn.
            </div>
          </div>

          <button
            onClick={onExit}
            className="w-full py-2.5 px-4 rounded-xl bg-[#002B49] text-white font-medium hover:bg-[#0A3B60] transition-colors"
          >
            Return to Dashboard
          </button>
        </div>
      </div>
    );
  }

  // Screen 3: Successfully Declined
  if (isDeclined) {
    return (
      <div className="min-h-screen bg-[#F4F6F9] flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-xl p-8 max-w-md w-full text-center space-y-6 border border-slate-200">
          <div className="w-14 h-14 rounded-full bg-red-100 text-red-600 flex items-center justify-center mx-auto">
            <AlertCircle className="w-7 h-7" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-slate-900">Document Declined</h2>
            <p className="text-sm text-slate-500 mt-1">
              You have declined to sign this document. The sender has been notified with your reason:
            </p>
            <p className="p-3 bg-slate-50 border rounded-lg text-xs italic text-slate-700 mt-3">
              "{declineReason}"
            </p>
          </div>

          <button
            onClick={onExit}
            className="w-full py-2.5 px-4 rounded-xl bg-[#002B49] text-white font-medium hover:bg-[#0A3B60] transition-colors"
          >
            Return to Dashboard
          </button>
        </div>
      </div>
    );
  }

  if (error || !envelope) {
    return (
      <div className="min-h-screen bg-[#F4F6F9] flex items-center justify-center p-4">
        <div className="bg-white rounded-2xl shadow-xl p-8 max-w-md w-full text-center space-y-4 border border-slate-200">
          <div className="w-12 h-12 rounded-full bg-red-100 text-red-600 flex items-center justify-center mx-auto">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h2 className="text-xl font-bold text-slate-900">Signing Link Notice</h2>
          <p className="text-sm text-slate-500">{error || 'This signing ceremony is unavailable or expired.'}</p>
          <button
            onClick={onExit}
            className="w-full py-2.5 px-4 rounded-lg bg-[#002B49] text-white font-medium hover:bg-[#0A3B60] transition-colors"
          >
            Return to Dashboard
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#E5E9F0] flex flex-col antialiased">
      
      {/* 1. DocuSign Top Ceremony Bar */}
      <header className="bg-white border-b border-slate-300 sticky top-0 z-30 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex items-center justify-between h-16">
          
          {/* Document & Recipient Title */}
          <div className="flex items-center space-x-3">
            {brand?.logoUrl ? (
              <img
                src={brand.logoUrl}
                alt={brand.companyName || 'Brand'}
                className="h-9 max-h-9 max-w-[130px] object-contain rounded"
              />
            ) : (
              <div
                className="w-8 h-8 rounded-lg flex items-center justify-center font-bold"
                style={{
                  backgroundColor: brand?.headerBgColor || '#002B49',
                  color: brand?.accentColor || '#FFC820',
                }}
              >
                <FileText className="w-4 h-4" />
              </div>
            )}
            <div>
              <div className="text-sm font-bold text-slate-900 leading-tight">
                {envelope.title}
              </div>
              <div className="text-xs text-slate-500 flex items-center space-x-1.5">
                <span>Signer: <strong className="text-slate-700">{recipient?.name}</strong></span>
                <span>•</span>
                {recipient?.signatureLevel === 'QES' ? (
                  <span className="flex items-center space-x-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-300 font-bold text-[10px]">
                    <Award className="w-3 h-3 text-emerald-600" />
                    <span>eIDAS Qualified QES ({recipient?.qtspProvider || 'certSIGN'})</span>
                  </span>
                ) : (
                  <span className="text-emerald-600 font-medium">ESIGN & eIDAS Secured</span>
                )}
                {recipient?.idvStatus === 'verified' && (
                  <span className="flex items-center space-x-1 px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 font-bold text-[10px]">
                    <ShieldCheck className="w-3 h-3 text-blue-600" />
                    <span>IDV Biometric Verified</span>
                  </span>
                )}
                {recipient?.kbaStatus === 'passed' && (
                  <span className="flex items-center space-x-1 px-2 py-0.5 rounded-full bg-purple-50 text-purple-700 border border-purple-200 font-bold text-[10px]">
                    <ShieldCheck className="w-3 h-3 text-purple-600" />
                    <span>KBA Verified</span>
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Action Center: START / NEXT Tag and FINISH */}
          <div className="flex items-center space-x-3">
            
            {/* Zoom Controls */}
            <div className="hidden md:flex items-center bg-slate-100 rounded-lg p-0.5 text-slate-600 mr-2">
              <button
                onClick={() => setZoomLevel((z) => Math.max(75, z - 10))}
                className="p-1.5 hover:bg-white rounded transition-colors"
                title="Zoom Out"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="text-xs font-mono px-2">{zoomLevel}%</span>
              <button
                onClick={() => setZoomLevel((z) => Math.min(150, z + 10))}
                className="p-1.5 hover:bg-white rounded transition-colors"
                title="Zoom In"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* DocuSign START / NEXT Guiding Tab */}
            {!isAllRequiredFilled && (
              <button
                onClick={scrollToNextField}
                className="flex items-center space-x-2 bg-[#FFC820] hover:bg-[#E5B20D] text-[#002B49] px-4 py-2 rounded-lg font-bold text-xs uppercase tracking-wider shadow-sm transition-all transform active:scale-95 animate-bounce"
                style={
                  brand
                    ? { backgroundColor: brand.accentColor, color: brand.headerBgColor }
                    : undefined
                }
              >
                <span>{remainingRequired.length === requiredFields.length ? 'Start' : 'Next'}</span>
                <ArrowDown className="w-3.5 h-3.5 stroke-[3]" />
              </button>
            )}

            {/* FINISH Button */}
            <button
              onClick={handleSubmit}
              disabled={isSubmitting || !isAllRequiredFilled}
              className={`flex items-center space-x-2 px-6 py-2 rounded-lg font-bold text-sm shadow-md transition-all ${
                isAllRequiredFilled
                  ? 'bg-[#FFC820] hover:bg-[#E5B20D] text-[#002B49] transform active:scale-95 ring-2 ring-amber-300'
                  : 'bg-slate-200 text-slate-400 cursor-not-allowed'
              }`}
              style={
                isAllRequiredFilled && brand
                  ? { backgroundColor: brand.accentColor, color: brand.headerBgColor }
                  : undefined
              }
            >
              {isSubmitting ? (
                <>
                  <div className="w-4 h-4 border-2 border-[#002B49] border-t-transparent rounded-full animate-spin"></div>
                  <span>Sealing Document...</span>
                </>
              ) : (
                <>
                  <Check className="w-4 h-4 stroke-[3]" />
                  <span>Finish</span>
                </>
              )}
            </button>

            {/* Other Actions Dropdown */}
            <div className="relative">
              <button
                onClick={() => setOtherActionsOpen(!otherActionsOpen)}
                className="text-xs text-slate-600 hover:text-slate-900 px-2.5 py-1.5 font-bold transition-colors flex items-center space-x-1 rounded-lg hover:bg-slate-100"
              >
                <span>OTHER ACTIONS</span>
                <ChevronDown className="w-3.5 h-3.5" />
              </button>

              {otherActionsOpen && (
                <div
                  className="absolute right-0 mt-2 w-56 bg-white rounded-xl shadow-xl border border-slate-200 py-1.5 z-50 text-slate-800 text-xs"
                  onClick={() => setOtherActionsOpen(false)}
                >
                  <button
                    onClick={() => setIsDeclineModalOpen(true)}
                    className="w-full px-4 py-2.5 text-left hover:bg-red-50 text-red-600 font-semibold flex items-center space-x-2"
                  >
                    <Ban className="w-4 h-4" />
                    <span>Decline to Sign</span>
                  </button>
                  <a
                    href={api.getDownloadUrl(envelope.id)}
                    download
                    className="w-full px-4 py-2 text-left hover:bg-slate-50 text-slate-700 flex items-center space-x-2"
                  >
                    <Download className="w-4 h-4" />
                    <span>Download Working Copy</span>
                  </a>
                  <button
                    onClick={onExit}
                    className="w-full px-4 py-2 text-left hover:bg-slate-50 text-slate-700 flex items-center space-x-2 border-t border-slate-100"
                  >
                    <span>Exit Ceremony</span>
                  </button>
                </div>
              )}
            </div>

            <button
              onClick={onExit}
              className="text-xs text-slate-500 hover:text-slate-800 px-2 py-1 font-medium transition-colors"
            >
              Close
            </button>
          </div>

        </div>
      </header>

      {/* 2. Secondary Info Banner */}
      <div className="bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs text-amber-800 flex items-center justify-between">
        <div className="max-w-7xl mx-auto w-full flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            <span>
              Please review the document below and click the yellow <strong>Sign Here</strong> tags to adopt and place your signature.
            </span>
          </div>
          <div className="hidden sm:block font-medium">
            {isAllRequiredFilled ? (
              <span className="text-emerald-700 font-semibold">✓ All required fields completed</span>
            ) : (
              <span className="text-amber-700">
                {remainingRequired.length} required {remainingRequired.length === 1 ? 'field' : 'fields'} remaining
              </span>
            )}
          </div>
        </div>
      </div>

      {/* 3. Document Canvas Area */}
      <main className="flex-1 py-8 px-4 flex justify-center overflow-auto">
        <div
          style={{ transform: `scale(${zoomLevel / 100})`, transformOrigin: 'top center' }}
          className="transition-transform duration-200"
        >
          {/* Paper Canvas (A4 Aspect Ratio: 800px x 1130px) */}
          <div className="relative w-[800px] min-h-[1130px] bg-white rounded-md shadow-2xl border border-slate-300 p-12 text-slate-900 select-none">
            
            {/* Header Brand Bar */}
            <div className="h-2.5 bg-[#002B49] -mx-12 -mt-12 rounded-t-md"></div>
            <div className="h-1 bg-[#FFC820] -mx-12 mb-8"></div>

            {/* Document Header Text */}
            <div className="border-b border-slate-200 pb-4 mb-6">
              <div className="flex items-center justify-between">
                <div>
                  <h1 className="text-xl font-bold tracking-tight text-[#002B49] uppercase">
                    {envelope.title}
                  </h1>
                  <p className="text-xs text-slate-400 mt-1">
                    Envelope ID: {envelope.id} • Cloudflare Tamper-Sealed Copy
                  </p>
                </div>
                <div className="text-right">
                  <span className="inline-flex items-center px-2 py-0.5 rounded text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    Active Signing Session
                  </span>
                </div>
              </div>
            </div>

            {/* Document Sample Content */}
            <div className="space-y-4 text-xs leading-relaxed text-slate-700 font-serif">
              <p className="font-semibold text-slate-900">
                1. RECITALS & PURPOSE
              </p>
              <p>
                This electronic instrument is established to memorialize and enforce binding obligations under the laws of international commercial arbitration and digital commerce acts. The undersigned parties agree that electronic executions hereto constitute authentic, irrevocable consent with the same legal effect and force as manual wet ink signatures.
              </p>
              
              <p className="font-semibold text-slate-900 mt-4">
                2. TERMS OF AGREEMENT & CONFIDENTIALITY
              </p>
              <p>
                Each executing party agrees to safeguard all proprietary materials, intellectual assets, technical specifications, and trade confidences disclosed pursuant to this transaction. This covenant shall survive in perpetuity or until formal written release authorized by executive representatives of both parties.
              </p>

              <p className="font-semibold text-slate-900 mt-4">
                3. SERVICE LEVEL & EDGE PLATFORM COMPLIANCE
              </p>
              <p>
                The transactions and records generated under this instrument are backed by distributed Cloudflare edge infrastructure, tamper-evident cryptographic hashes (SHA-256), and verifiable audit log ledgers ensuring zero-tampering guarantees.
              </p>

              <div className="pt-8">
                <p className="font-bold text-slate-900 text-sm border-b pb-2">
                  IN WITNESS WHEREOF, the parties hereto have caused this Agreement to be executed:
                </p>
              </div>
            </div>

            {/* Interactive Document Fields Placed on the Page */}
            {fields.map((field) => {
              const isMine = field.recipientId === recipient?.id;
              const fieldRecipient = allRecipients.find((r) => r.id === field.recipientId);
              const value = fieldValues[field.id] || field.value;
              const isFilled = Boolean(value);

              // Position calculations (percentages converted to absolute coordinates on 800px page)
              const posX = (field.x / 100) * 800;
              const posY = (field.y / 100) * 1130;

              return (
                <div
                  key={field.id}
                  ref={(el) => {
                    fieldRefs.current[field.id] = el;
                  }}
                  style={{
                    position: 'absolute',
                    left: `${posX}px`,
                    top: `${posY}px`,
                    width: `${field.width || 140}px`,
                    height: `${field.height || 48}px`,
                  }}
                  onClick={() => isMine && handleFieldClick(field)}
                  className={`transition-all duration-200 select-none ${
                    isMine ? 'cursor-pointer' : 'pointer-events-none opacity-80'
                  }`}
                >
                  {/* SIGNATURE / INITIAL TAG */}
                  {(field.type === 'signature' || field.type === 'initial') && (
                    <div className="relative w-full h-full">
                      {isFilled ? (
                        // Stamped Signature View
                        <div className="w-full h-full bg-blue-50/50 border border-blue-300 rounded p-1 flex flex-col justify-center items-center overflow-hidden shadow-xs">
                          {value?.startsWith('data:image') ? (
                            <img src={value} alt="Signature" className="max-h-full max-w-full object-contain" />
                          ) : (
                            <span className="font-signature text-2xl text-[#002B49] font-bold">
                              {value}
                            </span>
                          )}
                          <div className="text-[9px] text-emerald-700 flex items-center space-x-0.5 mt-0.5 font-sans">
                            <span>✓ Signed by {isMine ? (recipient?.name || 'You') : (fieldRecipient?.name || 'Signer')}</span>
                          </div>
                        </div>
                      ) : (
                        // Empty Tag with DocuSign Yellow "Sign Here" Flag
                        <div
                          className={`w-full h-full border-2 border-dashed rounded flex items-center justify-center transition-all ${
                            isMine
                              ? 'border-[#FFC820] bg-amber-50/70 hover:bg-amber-100/90 shadow-md docusign-tag-pulse'
                              : 'border-slate-300 bg-slate-100'
                          }`}
                        >
                          {/* Flag Tab on Left */}
                          {isMine && (
                            <div className="absolute -left-14 top-1/2 -translate-y-1/2 bg-[#FFC820] text-[#002B49] px-2 py-1 rounded-l text-[10px] font-bold flex items-center space-x-1 shadow-sm uppercase tracking-wider">
                              <span>{field.type === 'initial' ? 'Initial' : 'Sign'}</span>
                              <ArrowRight className="w-3 h-3 stroke-[3]" />
                            </div>
                          )}

                          <div className="flex items-center space-x-1.5 text-xs font-bold text-[#002B49]">
                            <PenTool className="w-3.5 h-3.5 text-[#002B49]" />
                            <span>
                              {isMine
                                ? (field.type === 'initial' ? 'Initial Here' : 'Sign Here')
                                : (fieldRecipient
                                  ? `${field.type === 'initial' ? 'Initial' : 'Sign'}: ${fieldRecipient.name}`
                                  : (field.type === 'initial' ? 'Initial Here' : 'Sign Here'))}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* DATE TAG */}
                  {field.type === 'date' && (
                    <div className="w-full h-full border border-slate-300 rounded bg-slate-50/90 p-1 flex items-center justify-between text-xs px-2 shadow-xs">
                      <div className="flex items-center space-x-1.5 text-slate-700 font-mono">
                        <Calendar className="w-3.5 h-3.5 text-slate-400" />
                        <span>{value || (isMine ? new Date().toISOString().split('T')[0] : 'Date')}</span>
                      </div>
                      <span className="text-[10px] text-slate-400 font-sans">Date</span>
                    </div>
                  )}

                  {/* FULL NAME TAG */}
                  {field.type === 'name' && (
                    <div className="w-full h-full border border-slate-300 rounded bg-slate-50/90 p-1 flex items-center justify-between text-xs px-2 shadow-xs">
                      <span className="text-slate-800 font-semibold">{value || (isMine ? (recipient?.name || 'Signer Name') : (fieldRecipient?.name || 'Signer Name'))}</span>
                      <span className="text-[10px] text-slate-400 font-sans">Name</span>
                    </div>
                  )}

                  {/* EMAIL TAG */}
                  {field.type === 'email' && (
                    <div className="w-full h-full border border-slate-300 rounded bg-slate-50/90 p-1 flex items-center justify-between text-xs px-2 shadow-xs">
                      <span className="text-slate-800 truncate">{value || (isMine ? (recipient?.email || 'email@company.com') : (fieldRecipient?.email || 'email@company.com'))}</span>
                      <span className="text-[10px] text-slate-400 font-sans">Email</span>
                    </div>
                  )}

                  {/* COMPANY TAG */}
                  {field.type === 'company' && (
                    <input
                      type="text"
                      disabled={!isMine}
                      value={value || ''}
                      onChange={(e) =>
                        setFieldValues((prev) => ({ ...prev, [field.id]: e.target.value }))
                      }
                      placeholder={field.label || 'Company Name'}
                      className="w-full h-full border border-slate-300 rounded px-2 text-xs font-sans focus:ring-2 focus:ring-[#005CB9] outline-none bg-white"
                    />
                  )}

                  {/* TITLE TAG */}
                  {field.type === 'title' && (
                    <input
                      type="text"
                      disabled={!isMine}
                      value={value || ''}
                      onChange={(e) =>
                        setFieldValues((prev) => ({ ...prev, [field.id]: e.target.value }))
                      }
                      placeholder={field.label || 'Job Title'}
                      className="w-full h-full border border-slate-300 rounded px-2 text-xs font-sans focus:ring-2 focus:ring-[#005CB9] outline-none bg-white"
                    />
                  )}

                  {/* TEXTBOX TAG */}
                  {field.type === 'text' && (
                    <input
                      type="text"
                      disabled={!isMine}
                      value={value || ''}
                      onChange={(e) =>
                        setFieldValues((prev) => ({ ...prev, [field.id]: e.target.value }))
                      }
                      placeholder={field.label || 'Enter text'}
                      className="w-full h-full border border-slate-300 rounded px-2 text-xs font-sans focus:ring-2 focus:ring-[#005CB9] outline-none bg-white"
                    />
                  )}

                  {/* CHECKBOX TAG */}
                  {field.type === 'checkbox' && (
                    <div
                      onClick={() =>
                        isMine &&
                        setFieldValues((prev) => ({
                          ...prev,
                          [field.id]: prev[field.id] === '1' ? '0' : '1',
                        }))
                      }
                      className={`w-6 h-6 border-2 rounded flex items-center justify-center cursor-pointer transition-colors ${
                        value === '1'
                          ? 'bg-[#005CB9] border-[#005CB9] text-white'
                          : 'border-slate-400 bg-white hover:border-slate-600'
                      }`}
                    >
                      {value === '1' && <Check className="w-4 h-4 stroke-[3]" />}
                    </div>
                  )}
                </div>
              );
            })}

            {/* Bottom Footer Details */}
            <div className="absolute bottom-6 left-12 right-12 border-t border-slate-200 pt-3 flex items-center justify-between text-[10px] text-slate-400 font-mono">
              <span>DocsSign Edge Infrastructure • Cloudflare Workers + D1</span>
              <span>Ref: {envelope.id.slice(0, 16)}</span>
              <span>Page 1 of 1</span>
            </div>

          </div>
        </div>
      </main>

      {/* Signature Adoption Modal */}
      <SignatureModal
        isOpen={isSignatureModalOpen}
        onClose={() => setIsSignatureModalOpen(false)}
        signerName={recipient?.name || 'Signer'}
        onAdopt={handleAdoptSignature}
      />

      {/* 4. Ceremony Success Celebration Modal */}
      {isCompleted && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl shadow-2xl max-w-lg w-full p-8 text-center border border-slate-200 space-y-6">
            <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto shadow-inner">
              <CheckCircle2 className="w-10 h-10 stroke-[2.5]" />
            </div>

            <div className="space-y-2">
              <h2 className="text-2xl font-black text-slate-900 tracking-tight">
                You're All Done!
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                Thank you, <strong>{recipient?.name}</strong>. Your electronic signature has been applied and cryptographically sealed on Cloudflare Edge.
              </p>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-left text-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-medium">Envelope:</span>
                <span className="font-bold text-slate-800">{envelope.title}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-medium">Execution Status:</span>
                <span className="text-emerald-700 font-bold">Executed & Sealed</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-medium">Audit Certificate:</span>
                <span className="text-slate-700 font-mono">Appended with SHA-256 Seal</span>
              </div>
            </div>

            <div className="space-y-3 pt-2">
              <a
                href={api.getDownloadUrl(envelope.id)}
                download
                className="w-full py-3 px-4 rounded-xl bg-[#002B49] hover:bg-[#0A3B60] text-white font-bold text-sm shadow-md flex items-center justify-center space-x-2 transition-all"
              >
                <Download className="w-4 h-4" />
                <span>Download Executed & Sealed PDF</span>
              </a>

              <button
                onClick={() => {
                  onComplete();
                  onExit();
                }}
                className="w-full py-2.5 px-4 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold text-sm transition-colors"
              >
                Return to Dashboard
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Decline to Sign Modal */}
      {isDeclineModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-6 space-y-4 border border-slate-200">
            <div className="flex items-center space-x-3 text-red-600">
              <AlertCircle className="w-6 h-6" />
              <h3 className="text-base font-bold text-slate-900">Decline to Sign</h3>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              If you decline, this envelope will be terminated and all parties will be notified. Please state your reason for declining:
            </p>
            <textarea
              rows={3}
              value={declineReason}
              onChange={(e) => setDeclineReason(e.target.value)}
              placeholder="e.g. Terms in section 2 need amendment before execution..."
              className="w-full p-3 border border-slate-300 rounded-lg text-xs outline-none focus:ring-2 focus:ring-red-500 font-sans"
            />
            <div className="flex items-center justify-end space-x-2 pt-2">
              <button
                onClick={() => setIsDeclineModalOpen(false)}
                className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-100"
              >
                Cancel
              </button>
              <button
                onClick={handleDeclineSign}
                disabled={!declineReason.trim() || isDeclining}
                className="px-4 py-2 rounded-lg text-xs font-bold bg-red-600 hover:bg-red-700 text-white transition-colors disabled:opacity-50"
              >
                {isDeclining ? 'Declining...' : 'Confirm Decline'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* eIDAS Qualified Electronic Signature (CSC API) Modal */}
      <QesCscModal
        isOpen={isQesModalOpen}
        token={token}
        recipientName={recipient?.name || ''}
        recipientEmail={recipient?.email || ''}
        defaultProvider={recipient?.qtspProvider || 'certSIGN'}
        onSuccess={() => {
          setIsQesModalOpen(false);
          setIsQesAuthorized(true);
          // auto-trigger submit now that QES is authorized!
          setTimeout(() => {
            handleSubmit();
          }, 300);
        }}
        onCancel={() => setIsQesModalOpen(false)}
      />

    </div>
  );
};
