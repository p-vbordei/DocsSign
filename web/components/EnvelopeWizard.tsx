import React, { useState } from 'react';
import {
  FileText,
  Upload,
  UserPlus,
  Trash2,
  Send,
  Save,
  X,
  Plus,
  PenTool,
  Calendar,
  Type,
  CheckSquare,
  Sparkles,
  ArrowRight,
  ArrowLeft,
  Check,
  ExternalLink,
  Lock,
  Building2,
  Briefcase,
  Mail,
  Layers,
  ShieldCheck,
  Award,
} from 'lucide-react';
import { api } from '../api';
import type { TemplateModel } from '../types';

interface EnvelopeWizardProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (envelopeId: string) => void;
  templates: TemplateModel[];
}

export const EnvelopeWizard: React.FC<EnvelopeWizardProps> = ({
  isOpen,
  onClose,
  onSuccess,
  templates,
}) => {
  const [currentStep, setCurrentStep] = useState<1 | 2 | 3 | 4>(1);

  // Form State
  const [title, setTitle] = useState('Mutual Non-Disclosure Agreement');
  const [documentName, setDocumentName] = useState('Mutual_NDA_Agreement.pdf');
  const [pdfBase64, setPdfBase64] = useState<string>('');
  const [emailSubject, setEmailSubject] = useState('Please DocuSign: Mutual Non-Disclosure Agreement');
  const [emailBlurb, setEmailBlurb] = useState('Please review and execute the attached agreement at your earliest convenience.');
  const [isSequential, setIsSequential] = useState(false);
  const [activePageNumber, setActivePageNumber] = useState(1);

  const [recipients, setRecipients] = useState<
    {
      name: string;
      email: string;
      role: 'signer' | 'viewer' | 'cc';
      routingOrder: number;
      color: string;
      accessCode?: string;
      authType?: 'none' | 'access_code' | 'idv' | 'kba';
      signatureLevel?: 'SES' | 'AES' | 'QES';
      qtspProvider?: string;
    }[]
  >([
    { name: 'Elena Popescu', email: 'elena.popescu@enterprise.ro', role: 'signer', routingOrder: 1, color: '#005CB9', accessCode: '', authType: 'none', signatureLevel: 'SES', qtspProvider: 'certsign' },
    { name: 'Vlad Bordei', email: 'vlad.bordei@docssign.io', role: 'signer', routingOrder: 2, color: '#D9381E', accessCode: '', authType: 'none', signatureLevel: 'SES', qtspProvider: 'certsign' },
  ]);

  const [activeRecipientIndex, setActiveRecipientIndex] = useState(0);
  const [activeFieldType, setActiveFieldType] = useState<
    'signature' | 'initial' | 'date' | 'name' | 'email' | 'company' | 'title' | 'text' | 'checkbox'
  >('signature');

  // Fields placed on document
  const [placedFields, setPlacedFields] = useState<
    {
      recipientIndex: number;
      type: 'signature' | 'initial' | 'date' | 'name' | 'email' | 'company' | 'title' | 'text' | 'checkbox';
      pageNumber: number;
      x: number;
      y: number;
      width: number;
      height: number;
      required: number;
      label?: string;
    }[]
  >([
    { recipientIndex: 0, type: 'signature', pageNumber: 1, x: 10, y: 72, width: 140, height: 48, required: 1, label: 'Sign Here' },
    { recipientIndex: 0, type: 'date', pageNumber: 1, x: 10, y: 81, width: 120, height: 26, required: 1, label: 'Date' },
    { recipientIndex: 1, type: 'signature', pageNumber: 1, x: 55, y: 72, width: 140, height: 48, required: 1, label: 'Sign Here' },
    { recipientIndex: 1, type: 'date', pageNumber: 1, x: 55, y: 81, width: 120, height: 26, required: 1, label: 'Date' },
  ]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [createdResult, setCreatedResult] = useState<{
    envelopeId: string;
    recipients: { name: string; email: string; signingUrl: string; signingToken: string }[];
  } | null>(null);

  if (!isOpen) return null;

  // Handle local PDF upload
  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setDocumentName(file.name);
    setTitle(file.name.replace(/\.[^/.]+$/, '').replace(/[_-]/g, ' '));
    setEmailSubject(`Please DocuSign: ${file.name.replace(/\.[^/.]+$/, '')}`);

    const reader = new FileReader();
    reader.onload = () => {
      const result = reader.result as string;
      const base64 = result.split(',')[1] || result;
      setPdfBase64(base64);
    };
    reader.readAsDataURL(file);
  };

  // Quick pick from preloaded template
  const handleSelectTemplate = (tpl: TemplateModel) => {
    setTitle(tpl.title);
    setDocumentName(tpl.documentName);
    setPdfBase64(tpl.pdfBase64);
    setEmailSubject(`Please DocuSign: ${tpl.title}`);
    if (tpl.defaultRoles && tpl.defaultRoles.length > 0) {
      setRecipients(
        tpl.defaultRoles.map((r, i) => ({
          name: i === 0 ? 'Elena Popescu' : 'Vlad Bordei',
          email: i === 0 ? 'elena.popescu@enterprise.ro' : 'vlad.bordei@docssign.io',
          role: 'signer',
          routingOrder: r.order || i + 1,
          color: i === 0 ? '#005CB9' : '#D9381E',
          accessCode: '',
        }))
      );
    }
  };

  // Add tag on clicking the canvas
  const handleCanvasClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const xPx = e.clientX - rect.left;
    const yPx = e.clientY - rect.top;

    // Convert to percentage
    const xPct = Math.round((xPx / rect.width) * 100);
    const yPct = Math.round((yPx / rect.height) * 100);

    const isCheckbox = activeFieldType === 'checkbox';
    const isInitial = activeFieldType === 'initial';
    const newField = {
      recipientIndex: activeRecipientIndex,
      type: activeFieldType,
      pageNumber: activePageNumber,
      x: Math.max(2, Math.min(xPct, 80)),
      y: Math.max(2, Math.min(yPct, 90)),
      width: isCheckbox ? 24 : isInitial ? 80 : 140,
      height: isCheckbox ? 24 : isInitial ? 40 : 44,
      required: 1,
      label: activeFieldType === 'signature' ? 'Sign Here' : activeFieldType.toUpperCase(),
    };

    setPlacedFields((prev) => [...prev, newField]);
  };

  const removeField = (indexToRemove: number) => {
    setPlacedFields((prev) => prev.filter((_, idx) => idx !== indexToRemove));
  };

  const handleSend = async (sendImmediately: boolean) => {
    try {
      setIsSubmitting(true);
      // Ensure we have PDF base64 (fallback to template if none loaded)
      let base64ToSend = pdfBase64;
      if (!base64ToSend && templates[0]) {
        base64ToSend = templates[0].pdfBase64;
      }

      const highestLevel: 'SES' | 'AES' | 'QES' = recipients.some((r) => r.signatureLevel === 'QES')
        ? 'QES'
        : recipients.some((r) => r.signatureLevel === 'AES')
        ? 'AES'
        : 'SES';

      const res = await api.createEnvelope({
        title,
        emailSubject,
        emailBlurb,
        documentName,
        pdfBase64: base64ToSend,
        signingOrder: isSequential ? 1 : 0,
        signatureLevel: highestLevel,
        recipients: recipients.map((r, i) => ({
          name: r.name,
          email: r.email,
          role: r.role,
          routingOrder: isSequential ? r.routingOrder : i + 1,
          color: r.color,
          accessCode: r.accessCode?.trim() || undefined,
          authType: r.authType || 'none',
          signatureLevel: r.signatureLevel || 'SES',
          qtspProvider: r.signatureLevel === 'QES' ? (r.qtspProvider || 'certsign') : undefined,
        })),
        fields: placedFields,
        sendImmediately,
      });

      setCreatedResult({
        envelopeId: res.envelopeId,
        recipients: res.recipients,
      });
      onSuccess(res.envelopeId);
    } catch (err) {
      alert('Error creating envelope: ' + (err as Error).message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl max-w-5xl w-full border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        
        {/* Wizard Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-[#002B49] text-white">
          <div className="flex items-center space-x-3">
            <div className="w-8 h-8 rounded-lg bg-[#FFC820] text-[#002B49] flex items-center justify-center font-bold">
              <Send className="w-4 h-4 stroke-[2.5]" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">Send an Envelope</h3>
              <p className="text-xs text-slate-300">DocuSign 1:1 Guided Creation Wizard</p>
            </div>
          </div>

          {/* Stepper Tabs */}
          <div className="hidden sm:flex items-center space-x-6 text-xs">
            <span className={currentStep === 1 ? 'text-[#FFC820] font-bold' : 'text-slate-300'}>
              1. Add Documents
            </span>
            <span className="text-slate-500">→</span>
            <span className={currentStep === 2 ? 'text-[#FFC820] font-bold' : 'text-slate-300'}>
              2. Add Recipients
            </span>
            <span className="text-slate-500">→</span>
            <span className={currentStep === 3 ? 'text-[#FFC820] font-bold' : 'text-slate-300'}>
              3. Place Tags
            </span>
            <span className="text-slate-500">→</span>
            <span className={currentStep === 4 ? 'text-[#FFC820] font-bold' : 'text-slate-300'}>
              4. Review
            </span>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-white/10 text-slate-300 hover:text-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Wizard Body Content */}
        <div className="flex-1 overflow-y-auto p-6">
          
          {/* SUCCESS SCREEN */}
          {createdResult ? (
            <div className="py-8 text-center space-y-6 max-w-lg mx-auto">
              <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto">
                <Check className="w-8 h-8 stroke-[3]" />
              </div>
              <div>
                <h2 className="text-2xl font-bold text-slate-900">Envelope Dispatched!</h2>
                <p className="text-sm text-slate-500 mt-1">
                  Envelope has been deployed to Cloudflare Edge D1. Instant signing links are ready below:
                </p>
              </div>

              <div className="space-y-3 text-left">
                {createdResult.recipients.map((r, i) => (
                  <div key={i} className="p-4 rounded-xl border border-slate-200 bg-slate-50 space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-700">{r.name} ({r.email})</span>
                      <span className="text-[10px] px-2 py-0.5 rounded bg-blue-100 text-blue-700 font-semibold">
                        Signer #{i + 1}
                      </span>
                    </div>
                    <div className="flex items-center space-x-2 pt-1">
                      <input
                        type="text"
                        readOnly
                        value={r.signingUrl}
                        className="flex-1 text-xs bg-white border border-slate-300 rounded px-2.5 py-1.5 font-mono text-slate-600 select-all"
                      />
                      <button
                        onClick={() => {
                          navigator.clipboard.writeText(r.signingUrl);
                          alert('Signing link copied to clipboard!');
                        }}
                        className="px-3 py-1.5 bg-[#005CB9] hover:bg-[#004A94] text-white rounded text-xs font-semibold shrink-0"
                      >
                        Copy
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="pt-4 flex justify-center space-x-3">
                <button
                  onClick={onClose}
                  className="px-6 py-2.5 rounded-xl bg-[#002B49] hover:bg-[#0A3B60] text-white text-xs font-bold transition-colors"
                >
                  Close & View Dashboard
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* STEP 1: Add Documents */}
              {currentStep === 1 && (
                <div className="space-y-6 max-w-2xl mx-auto">
                  <div>
                    <h4 className="text-base font-bold text-slate-900">Step 1: Add Documents</h4>
                    <p className="text-xs text-slate-500">Upload a PDF or select from pre-configured legal templates</p>
                  </div>

                  {/* Upload Dropzone */}
                  <label className="border-2 border-dashed border-slate-300 hover:border-[#005CB9] bg-slate-50/50 hover:bg-blue-50/30 rounded-2xl p-8 flex flex-col items-center justify-center cursor-pointer transition-all group">
                    <Upload className="w-10 h-10 text-slate-400 group-hover:text-[#005CB9] transition-colors mb-2" />
                    <span className="text-sm font-bold text-slate-700 group-hover:text-[#005CB9]">
                      Click or drag & drop PDF document here
                    </span>
                    <span className="text-xs text-slate-400 mt-1">Standard PDF files up to 25MB</span>
                    <input type="file" accept="application/pdf" onChange={handleFileUpload} className="hidden" />
                  </label>

                  {/* Current Selected Document */}
                  <div className="p-3.5 rounded-xl bg-blue-50/60 border border-blue-200 flex items-center justify-between">
                    <div className="flex items-center space-x-3">
                      <FileText className="w-5 h-5 text-[#005CB9]" />
                      <div>
                        <div className="text-sm font-semibold text-slate-900">{documentName}</div>
                        <div className="text-xs text-slate-500">Active Document Ready for Signing</div>
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-emerald-700 bg-emerald-100/70 px-2 py-0.5 rounded">
                      Ready
                    </span>
                  </div>

                  {/* Pre-built Templates Quick Select */}
                  <div>
                    <span className="text-xs font-bold uppercase tracking-wider text-slate-400 block mb-2">
                      Or select from standard templates:
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      {templates.map((tpl) => (
                        <div
                          key={tpl.id}
                          onClick={() => handleSelectTemplate(tpl)}
                          className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                            documentName === tpl.documentName
                              ? 'border-[#005CB9] bg-blue-50/60 ring-2 ring-[#005CB9]/20'
                              : 'border-slate-200 hover:border-slate-300 bg-white'
                          }`}
                        >
                          <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 mb-1 inline-block">
                            {tpl.category}
                          </span>
                          <div className="text-xs font-bold text-slate-900">{tpl.title}</div>
                          <div className="text-[11px] text-slate-500 line-clamp-2 mt-1">{tpl.description}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 2: Add Recipients */}
              {currentStep === 2 && (
                <div className="space-y-6 max-w-2xl mx-auto">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h4 className="text-base font-bold text-slate-900">Step 2: Add Recipients & Signers</h4>
                      <p className="text-xs text-slate-500">Configure recipient roles, sequential routing, and access PINs</p>
                    </div>
                    <button
                      onClick={() =>
                        setRecipients((prev) => [
                          ...prev,
                          {
                            name: '',
                            email: '',
                            role: 'signer',
                            routingOrder: prev.length + 1,
                            color: ['#107C41', '#893BFF', '#D83B01', '#E3008C'][prev.length % 4],
                            accessCode: '',
                            authType: 'none',
                            signatureLevel: 'SES',
                            qtspProvider: 'certsign',
                          },
                        ])
                      }
                      className="flex items-center space-x-1 text-xs font-bold text-[#005CB9] hover:underline"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add Recipient</span>
                    </button>
                  </div>

                  {/* Sequential Routing Toggle */}
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                    <label className="flex items-center space-x-2.5 text-xs font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isSequential}
                        onChange={(e) => setIsSequential(e.target.checked)}
                        className="rounded text-[#005CB9] focus:ring-[#005CB9] w-4 h-4 cursor-pointer"
                      />
                      <span>Set signing order (Sequential routing: recipient #2 waits for recipient #1)</span>
                    </label>
                    <span className="text-[11px] text-slate-400">DocuSign Standard</span>
                  </div>

                  <div className="space-y-3">
                    {recipients.map((r, idx) => (
                      <div
                        key={idx}
                        className="p-4 rounded-xl border border-slate-200 bg-white shadow-xs space-y-3"
                      >
                        <div className="flex items-center space-x-3">
                          {isSequential ? (
                            <div className="flex items-center space-x-1 shrink-0">
                              <span className="text-[10px] text-slate-400 font-bold uppercase">Order</span>
                              <input
                                type="number"
                                min={1}
                                value={r.routingOrder}
                                onChange={(e) => {
                                  const newRecs = [...recipients];
                                  newRecs[idx].routingOrder = parseInt(e.target.value) || 1;
                                  setRecipients(newRecs);
                                }}
                                className="w-12 text-xs border border-slate-300 rounded px-2 py-1 font-bold text-center"
                              />
                            </div>
                          ) : (
                            <div
                              className="w-7 h-7 rounded-full flex items-center justify-center text-white text-xs font-bold shrink-0"
                              style={{ backgroundColor: r.color }}
                            >
                              {idx + 1}
                            </div>
                          )}

                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 flex-1">
                            <div>
                              <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">Name</label>
                              <input
                                type="text"
                                value={r.name}
                                onChange={(e) => {
                                  const newRecs = [...recipients];
                                  newRecs[idx].name = e.target.value;
                                  setRecipients(newRecs);
                                }}
                                placeholder="Full Name"
                                className="w-full text-xs border border-slate-300 rounded px-2 py-1.5 focus:ring-1 focus:ring-[#005CB9] outline-none"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">Email</label>
                              <input
                                type="email"
                                value={r.email}
                                onChange={(e) => {
                                  const newRecs = [...recipients];
                                  newRecs[idx].email = e.target.value;
                                  setRecipients(newRecs);
                                }}
                                placeholder="name@company.com"
                                className="w-full text-xs border border-slate-300 rounded px-2 py-1.5 focus:ring-1 focus:ring-[#005CB9] outline-none"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">Role</label>
                              <select
                                value={r.role}
                                onChange={(e) => {
                                  const newRecs = [...recipients];
                                  newRecs[idx].role = e.target.value as any;
                                  setRecipients(newRecs);
                                }}
                                className="w-full text-xs border border-slate-300 rounded px-2 py-1.5 bg-white focus:ring-1 focus:ring-[#005CB9] outline-none"
                              >
                                <option value="signer">Needs to Sign</option>
                                <option value="viewer">In Person Signer</option>
                                <option value="cc">Receives a Copy</option>
                              </select>
                            </div>
                          </div>

                          {recipients.length > 1 && (
                            <button
                              onClick={() => setRecipients((prev) => prev.filter((_, i) => i !== idx))}
                              className="p-1.5 text-slate-400 hover:text-red-600 transition-colors shrink-0"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>

                        {/* Security, Identity Verification & eIDAS Signature Controls */}
                        <div className="border-t border-slate-100 pt-3 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                          {/* 1. Identity Verification Method */}
                          <div className="bg-slate-50/70 rounded-xl p-2.5 border border-slate-200/80 space-y-1.5">
                            <div className="flex items-center space-x-1.5 text-slate-700 font-semibold text-[11px]">
                              <ShieldCheck className="w-3.5 h-3.5 text-[#005CB9]" />
                              <span>Identity Verification</span>
                            </div>
                            <select
                              value={r.authType || 'none'}
                              onChange={(e) => {
                                const newRecs = [...recipients];
                                newRecs[idx].authType = e.target.value as any;
                                setRecipients(newRecs);
                              }}
                              className="w-full text-xs border border-slate-300 rounded-lg px-2 py-1.5 bg-white focus:ring-1 focus:ring-[#005CB9] outline-none"
                            >
                              <option value="none">Standard (Email link)</option>
                              <option value="access_code">Access Code / PIN</option>
                              <option value="idv">DocuSign IDV (Government ID + Selfie)</option>
                              <option value="kba">KBA (Credit & Public Records Questions)</option>
                            </select>

                            {r.authType === 'access_code' && (
                              <div className="pt-1 flex items-center space-x-2">
                                <Lock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                <input
                                  type="text"
                                  value={r.accessCode || ''}
                                  onChange={(e) => {
                                    const newRecs = [...recipients];
                                    newRecs[idx].accessCode = e.target.value;
                                    setRecipients(newRecs);
                                  }}
                                  placeholder="Enter PIN (e.g. 1234)"
                                  className="w-full text-xs border border-slate-300 rounded px-2 py-1 font-mono outline-none"
                                />
                              </div>
                            )}

                            {r.authType === 'idv' && (
                              <p className="text-[10px] text-blue-600 font-medium">
                                📸 Validates official passport/national ID & facial liveness match.
                              </p>
                            )}

                            {r.authType === 'kba' && (
                              <p className="text-[10px] text-purple-600 font-medium">
                                🧠 Asks 3 dynamic background verification questions within 2 min.
                              </p>
                            )}
                          </div>

                          {/* 2. Signature Compliance Level */}
                          <div className="bg-slate-50/70 rounded-xl p-2.5 border border-slate-200/80 space-y-1.5">
                            <div className="flex items-center space-x-1.5 text-slate-700 font-semibold text-[11px]">
                              <Award className="w-3.5 h-3.5 text-emerald-600" />
                              <span>Signature Level</span>
                            </div>
                            <select
                              value={r.signatureLevel || 'SES'}
                              onChange={(e) => {
                                const newRecs = [...recipients];
                                newRecs[idx].signatureLevel = e.target.value as any;
                                setRecipients(newRecs);
                              }}
                              className="w-full text-xs border border-slate-300 rounded-lg px-2 py-1.5 bg-white focus:ring-1 focus:ring-[#005CB9] outline-none"
                            >
                              <option value="SES">Simple Electronic Signature (SES)</option>
                              <option value="AES">Advanced Electronic Signature (AES)</option>
                              <option value="QES">Qualified Electronic Signature (eIDAS QES)</option>
                            </select>

                            {r.signatureLevel === 'QES' ? (
                              <div className="pt-1 space-y-1">
                                <label className="block text-[10px] font-semibold text-emerald-800">
                                  QTSP Trust Provider (CSC API):
                                </label>
                                <select
                                  value={r.qtspProvider || 'certsign'}
                                  onChange={(e) => {
                                    const newRecs = [...recipients];
                                    newRecs[idx].qtspProvider = e.target.value;
                                    setRecipients(newRecs);
                                  }}
                                  className="w-full text-xs border border-emerald-300 rounded px-2 py-1 bg-emerald-50 text-emerald-900 font-semibold outline-none"
                                >
                                  <option value="certsign">certSIGN (Romania / EU QTSP - Mobile OTP)</option>
                                  <option value="infocert">InfoCert (Italy / EU QTSP)</option>
                                  <option value="namirial">Namirial (EU Qualified Trust Service)</option>
                                  <option value="dtrust">D-Trust (Bundesdruckerei Germany)</option>
                                </select>
                                <p className="text-[10px] text-emerald-700">
                                  Legal equivalent of handwritten signature under EU 910/2014.
                                </p>
                              </div>
                            ) : (
                              <p className="text-[10px] text-slate-500">
                                {r.signatureLevel === 'AES'
                                  ? 'Cryptographic SHA-256 seal & tamper-evident audit trail.'
                                  : 'Standard electronic signature with completion certificate.'}
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* STEP 3: Visual Tag Placement on Canvas */}
              {currentStep === 3 && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
                    <div>
                      <h4 className="text-sm font-bold text-slate-900">Step 3: Prepare & Place Fields</h4>
                      <p className="text-xs text-slate-500">
                        Select a recipient & tag type, then click anywhere on the page to drop tags
                      </p>
                    </div>

                    {/* Active Recipient Tab Selector */}
                    <div className="flex items-center space-x-2">
                      <span className="text-xs text-slate-500 font-semibold">Signer:</span>
                      {recipients.map((r, idx) => (
                        <button
                          key={idx}
                          onClick={() => setActiveRecipientIndex(idx)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center space-x-1.5 transition-all ${
                            activeRecipientIndex === idx
                              ? 'text-white shadow-sm ring-2 ring-offset-1 ring-blue-400'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                          style={{
                            backgroundColor: activeRecipientIndex === idx ? r.color : undefined,
                          }}
                        >
                          <span className="w-2 h-2 rounded-full bg-white"></span>
                          <span>{r.name || `Signer ${idx + 1}`}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Main Designer Layout: Left Palette + Center Document Canvas */}
                  <div className="flex gap-6">
                    
                    {/* Left DocuSign Tag Palette */}
                    <div className="w-52 space-y-1.5 shrink-0">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                        Standard Fields
                      </span>
                      {[
                        { type: 'signature', label: 'Signature', icon: PenTool, color: '#FFC820' },
                        { type: 'initial', label: 'Initial', icon: PenTool, color: '#F59E0B' },
                        { type: 'date', label: 'Date Signed', icon: Calendar, color: '#38BDF8' },
                        { type: 'name', label: 'Full Name', icon: Type, color: '#A78BFA' },
                        { type: 'email', label: 'Email', icon: Mail, color: '#6366F1' },
                        { type: 'company', label: 'Company', icon: Building2, color: '#EC4899' },
                        { type: 'title', label: 'Job Title', icon: Briefcase, color: '#8B5CF6' },
                        { type: 'text', label: 'Text Box', icon: Type, color: '#10B981' },
                        { type: 'checkbox', label: 'Checkbox', icon: CheckSquare, color: '#14B8A6' },
                      ].map((tag) => {
                        const Icon = tag.icon;
                        const isSelected = activeFieldType === tag.type;
                        return (
                          <button
                            key={tag.type}
                            onClick={() => setActiveFieldType(tag.type as any)}
                            className={`w-full p-2 rounded-xl border flex items-center space-x-2.5 text-xs font-semibold transition-all ${
                              isSelected
                                ? 'border-[#005CB9] bg-blue-50/70 text-[#005CB9] shadow-xs'
                                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <div
                              className="w-5 h-5 rounded flex items-center justify-center text-slate-900 shrink-0"
                              style={{ backgroundColor: tag.color }}
                            >
                              <Icon className="w-3 h-3" />
                            </div>
                            <span className="truncate">{tag.label}</span>
                          </button>
                        );
                      })}

                      {/* Multi-page Switcher */}
                      <div className="pt-3 border-t border-slate-200 mt-2">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block mb-1.5">
                          Document Pages
                        </span>
                        <div className="flex items-center space-x-1">
                          {[1, 2, 3].map((p) => (
                            <button
                              key={p}
                              onClick={() => setActivePageNumber(p)}
                              className={`flex-1 py-1 rounded text-xs font-bold transition-colors ${
                                activePageNumber === p
                                  ? 'bg-[#002B49] text-white shadow-xs'
                                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                              }`}
                            >
                              P.{p}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="p-2.5 rounded-lg bg-amber-50 text-[11px] text-amber-800 border border-amber-200 mt-3 leading-relaxed">
                        💡 Click on the document page to drop <strong>{activeFieldType}</strong> for{' '}
                        <strong>{recipients[activeRecipientIndex]?.name || 'Signer'}</strong>.
                      </div>

                      <div className="text-xs text-slate-500 pt-1">
                        Total Tags: <strong className="text-slate-800">{placedFields.length}</strong>
                      </div>
                    </div>

                    {/* Canvas Page */}
                    <div className="flex-1 bg-slate-200 rounded-xl p-6 flex justify-center overflow-auto max-h-[520px]">
                      <div
                        onClick={handleCanvasClick}
                        className="relative w-[600px] min-h-[850px] bg-white rounded shadow-lg border border-slate-300 p-8 cursor-crosshair select-none"
                      >
                        <div className="h-1.5 bg-[#002B49] -mx-8 -mt-8 rounded-t"></div>
                        <div className="h-0.5 bg-[#FFC820] -mx-8 mb-6"></div>

                        <div className="text-sm font-bold text-slate-800 uppercase mb-2">
                          {title} — Page {activePageNumber}
                        </div>
                        <p className="text-[11px] text-slate-500 font-serif leading-relaxed mb-6">
                          1. Standard Execution Document. Please place required tags on the lines below. Click anywhere on this page to drop the active field tag.
                        </p>

                        <div className="border-t border-slate-200 pt-36">
                          <p className="text-xs font-bold text-slate-600 mb-20">EXECUTION BLOCKS:</p>
                        </div>

                        {/* Placed Fields on Canvas for current page */}
                        {placedFields
                          .map((field, originalIdx) => ({ field, originalIdx }))
                          .filter(({ field }) => field.pageNumber === activePageNumber)
                          .map(({ field, originalIdx }) => {
                            const signer = recipients[field.recipientIndex] || recipients[0];
                            return (
                              <div
                                key={originalIdx}
                                style={{
                                  position: 'absolute',
                                  left: `${field.x}%`,
                                  top: `${field.y}%`,
                                  width: `${field.width}px`,
                                  height: `${field.height}px`,
                                  borderColor: signer?.color || '#005CB9',
                                  backgroundColor: `${signer?.color || '#005CB9'}15`,
                                }}
                                className="group border-2 rounded p-1 flex items-center justify-between text-xs shadow-md transition-all"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <span className="font-bold truncate text-[11px]" style={{ color: signer?.color }}>
                                  {field.type === 'signature' ? 'Sign Here' : field.type.toUpperCase()}
                                </span>
                                <button
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    removeField(originalIdx);
                                  }}
                                  className="w-4 h-4 rounded-full bg-red-100 text-red-600 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                                >
                                  ×
                                </button>
                              </div>
                            );
                          })}
                      </div>
                    </div>

                  </div>
                </div>
              )}

              {/* STEP 4: Review & Send */}
              {currentStep === 4 && (
                <div className="space-y-6 max-w-2xl mx-auto">
                  <div>
                    <h4 className="text-base font-bold text-slate-900">Step 4: Review & Dispatch</h4>
                    <p className="text-xs text-slate-500">Configure email notification blurb, reminders, and security settings</p>
                  </div>

                  <div className="space-y-4 bg-slate-50 p-6 rounded-2xl border border-slate-200">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Envelope Title</label>
                      <input
                        type="text"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2 bg-white outline-none focus:ring-2 focus:ring-[#005CB9]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Email Subject Line</label>
                      <input
                        type="text"
                        value={emailSubject}
                        onChange={(e) => setEmailSubject(e.target.value)}
                        className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2 bg-white outline-none focus:ring-2 focus:ring-[#005CB9]"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Email Message / Instructions</label>
                      <textarea
                        rows={3}
                        value={emailBlurb}
                        onChange={(e) => setEmailBlurb(e.target.value)}
                        className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2 bg-white outline-none focus:ring-2 focus:ring-[#005CB9]"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
                      <div className="p-3 bg-white border border-slate-200 rounded-xl text-xs space-y-1">
                        <span className="font-bold text-slate-800">Signing Flow:</span>
                        <div className="text-slate-600">
                          {isSequential ? 'Sequential Routing (Order Enforced)' : 'Parallel Routing (Simultaneous)'}
                        </div>
                      </div>
                      <div className="p-3 bg-white border border-slate-200 rounded-xl text-xs space-y-1">
                        <span className="font-bold text-slate-800">Security & Retention:</span>
                        <div className="text-slate-600">
                          Automatic Reminders: Every 3 Days • Expiration: 30 Days
                        </div>
                      </div>
                    </div>

                    <div className="pt-2 border-t border-slate-200">
                      <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">
                        Summary
                      </div>
                      <div className="text-xs text-slate-700 space-y-1">
                        <div>• Document: <strong>{documentName}</strong></div>
                        <div>• Recipients: <strong>{recipients.map((r) => `${r.name} (${r.role})`).join(', ')}</strong></div>
                        <div>• Placed Tags: <strong>{placedFields.length} interactive fields</strong></div>
                        <div>
                          • Compliance Level:{' '}
                          <strong className="text-emerald-700">
                            {recipients.some((r) => r.signatureLevel === 'QES')
                              ? 'eIDAS QES (Qualified Electronic Signature via CSC API)'
                              : recipients.some((r) => r.signatureLevel === 'AES')
                              ? 'AES (Advanced Electronic Signature)'
                              : 'SES (Simple Electronic Signature)'}
                          </strong>
                        </div>
                        {recipients.some((r) => r.authType === 'idv' || r.authType === 'kba') && (
                          <div>
                            • Identity Verification:{' '}
                            <strong className="text-blue-700">
                              {recipients
                                .filter((r) => r.authType === 'idv' || r.authType === 'kba')
                                .map((r) => `${r.name}: ${r.authType?.toUpperCase()}`)
                                .join(', ')}
                            </strong>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}

        </div>

        {/* Wizard Footer Navigation */}
        {!createdResult && (
          <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
            <button
              onClick={() => setCurrentStep((s) => (s > 1 ? ((s - 1) as any) : s))}
              disabled={currentStep === 1}
              className={`flex items-center space-x-1.5 px-4 py-2 rounded-lg text-xs font-semibold transition-colors ${
                currentStep === 1 ? 'text-slate-300 cursor-not-allowed' : 'text-slate-600 hover:bg-slate-200'
              }`}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back</span>
            </button>

            <div className="flex items-center space-x-3">
              {currentStep < 4 ? (
                <button
                  onClick={() => setCurrentStep((s) => ((s + 1) as any))}
                  className="flex items-center space-x-1.5 px-6 py-2 rounded-lg text-xs font-bold text-white bg-[#005CB9] hover:bg-[#004A94] shadow-sm transition-all"
                >
                  <span>Continue</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              ) : (
                <>
                  <button
                    onClick={() => handleSend(false)}
                    disabled={isSubmitting}
                    className="flex items-center space-x-1.5 px-4 py-2 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-200 transition-colors"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Save as Draft</span>
                  </button>

                  <button
                    onClick={() => handleSend(true)}
                    disabled={isSubmitting}
                    className="flex items-center space-x-1.5 px-6 py-2 rounded-lg text-xs font-bold text-[#002B49] bg-[#FFC820] hover:bg-[#E5B20D] shadow-sm transition-all transform active:scale-95"
                  >
                    {isSubmitting ? (
                      <>
                        <div className="w-3.5 h-3.5 border-2 border-[#002B49] border-t-transparent rounded-full animate-spin"></div>
                        <span>Sending...</span>
                      </>
                    ) : (
                      <>
                        <Send className="w-3.5 h-3.5 stroke-[2.5]" />
                        <span>Send Now</span>
                      </>
                    )}
                  </button>
                </>
              )}
            </div>
          </div>
        )}

      </div>
    </div>
  );
};
