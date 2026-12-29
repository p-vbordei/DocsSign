import React, { useState, useEffect } from 'react';
import {
  Palette,
  X,
  Upload,
  Check,
  RotateCcw,
  Sparkles,
  Building,
  ExternalLink,
  Shield,
  FileText,
  Image as ImageIcon,
} from 'lucide-react';
import { api } from '../api';
import type { Brand } from '../types';

interface BrandSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onBrandUpdated: (brand: Brand) => void;
}

export const BrandSettingsModal: React.FC<BrandSettingsModalProps> = ({
  isOpen,
  onClose,
  onBrandUpdated,
}) => {
  const [brand, setBrand] = useState<Brand | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');

  // Form State
  const [companyName, setCompanyName] = useState('DocsSign Enterprise');
  const [logoUrl, setLogoUrl] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#005CB9');
  const [accentColor, setAccentColor] = useState('#FFC820');
  const [headerBgColor, setHeaderBgColor] = useState('#002B49');
  const [emailHeaderBg, setEmailHeaderBg] = useState('#002B49');
  const [footerText, setFooterText] = useState('Powered by DocsSign Enterprise Secure Signature Service');
  const [termsUrl, setTermsUrl] = useState('');
  const [privacyUrl, setPrivacyUrl] = useState('');

  useEffect(() => {
    if (isOpen) {
      loadBrand();
    }
  }, [isOpen]);

  const loadBrand = async () => {
    try {
      setIsLoading(true);
      const res = await api.getBrand();
      setBrand(res);
      setCompanyName(res.companyName || 'DocsSign Enterprise');
      setLogoUrl(res.logoUrl || '');
      setPrimaryColor(res.primaryColor || '#005CB9');
      setAccentColor(res.accentColor || '#FFC820');
      setHeaderBgColor(res.headerBgColor || '#002B49');
      setEmailHeaderBg(res.emailHeaderBg || '#002B49');
      setFooterText(res.footerText || '');
      setTermsUrl(res.termsUrl || '');
      setPrivacyUrl(res.privacyUrl || '');
    } catch (err) {
      console.error('Failed to load brand:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleSave = async () => {
    try {
      setIsSaving(true);
      const res = await api.updateBrand({
        companyName,
        logoUrl: logoUrl.trim() || null,
        primaryColor,
        accentColor,
        headerBgColor,
        emailHeaderBg,
        footerText: footerText.trim() || null,
        termsUrl: termsUrl.trim() || null,
        privacyUrl: privacyUrl.trim() || null,
      });
      setBrand(res.brand);
      onBrandUpdated(res.brand);
      setSuccessMsg('Branding theme updated successfully!');
      setTimeout(() => setSuccessMsg(''), 3000);
    } catch (err: any) {
      alert('Failed to update brand: ' + err.message);
    } finally {
      setIsSaving(false);
    }
  };

  const handleReset = async () => {
    if (!confirm('Reset all branding settings to standard DocuSign theme?')) return;
    try {
      setIsSaving(true);
      await api.resetBrand();
      await loadBrand();
      const updated = await api.getBrand();
      onBrandUpdated(updated);
      setSuccessMsg('Branding reset to default DocuSign colors.');
      setTimeout(() => setSuccessMsg(''), 3000);
    } catch (err: any) {
      alert('Failed to reset brand: ' + err.message);
    } finally {
      setIsSaving(false);
    }
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setLogoUrl(reader.result as string);
    };
    reader.readAsDataURL(file);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl max-w-3xl w-full border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-[#002B49] text-white">
          <div className="flex items-center space-x-3">
            <div className="w-8 h-8 rounded-lg bg-[#FFC820] text-[#002B49] flex items-center justify-center font-bold">
              <Palette className="w-4 h-4 stroke-[2.5]" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">Advanced Branding & White-Labeling</h3>
              <p className="text-xs text-slate-300">Customize logos, colors, and signing ceremony theme</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-white/10 text-slate-300 hover:text-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content Body */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1 text-slate-800">
          {successMsg && (
            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-semibold text-emerald-800 flex items-center space-x-2">
              <Check className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* Real-Time Preview Card */}
          <div className="space-y-2">
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-500">
              Live Signing Ceremony & Header Preview
            </label>
            <div
              className="rounded-xl border border-slate-300 shadow-sm overflow-hidden"
              style={{ backgroundColor: '#F8FAFC' }}
            >
              {/* Simulated Navigation Bar */}
              <div
                className="px-4 py-3 flex items-center justify-between text-white transition-colors"
                style={{ backgroundColor: headerBgColor }}
              >
                <div className="flex items-center space-x-2.5">
                  {logoUrl ? (
                    <img src={logoUrl} alt="Logo" className="h-6 max-w-[120px] object-contain rounded" />
                  ) : (
                    <div
                      className="w-6 h-6 rounded flex items-center justify-center font-black text-xs"
                      style={{ backgroundColor: accentColor, color: headerBgColor }}
                    >
                      DS
                    </div>
                  )}
                  <span className="font-bold text-sm tracking-tight">{companyName}</span>
                </div>
                <div className="flex items-center space-x-2 text-xs">
                  <span className="px-2 py-0.5 rounded text-[10px] bg-white/20 text-white font-mono">
                    Official eIDAS
                  </span>
                  <button
                    className="px-3 py-1 rounded text-xs font-bold transition-all shadow-xs"
                    style={{ backgroundColor: primaryColor, color: '#FFFFFF' }}
                  >
                    Finish
                  </button>
                </div>
              </div>

              {/* Simulated Document Preview Area */}
              <div className="p-4 bg-slate-100 flex items-center justify-center">
                <div className="bg-white rounded-lg p-3 shadow-xs border border-slate-200 w-full max-w-md text-center space-y-1.5">
                  <p className="text-[11px] font-semibold text-slate-700">Mutual Non-Disclosure Agreement</p>
                  <div
                    className="mx-auto w-32 py-1 rounded border-2 border-dashed flex items-center justify-center text-[10px] font-bold"
                    style={{ borderColor: primaryColor, color: primaryColor }}
                  >
                    Sign Here
                  </div>
                  <p className="text-[9px] text-slate-400">{footerText}</p>
                </div>
              </div>
            </div>
          </div>

          {/* Form Controls */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Organization Info */}
            <div className="space-y-4">
              <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center space-x-1.5">
                <Building className="w-3.5 h-3.5 text-[#005CB9]" />
                <span>Organization Identity</span>
              </h4>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Company / Brand Name</label>
                <input
                  type="text"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="e.g. Acme Corp Enterprise"
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-[#005CB9]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Company Logo</label>
                <div className="flex items-center space-x-3">
                  <div className="w-16 h-12 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-center overflow-hidden shrink-0">
                    {logoUrl ? (
                      <img src={logoUrl} alt="Logo" className="w-full h-full object-contain p-1" />
                    ) : (
                      <ImageIcon className="w-5 h-5 text-slate-400" />
                    )}
                  </div>
                  <div className="flex-1 space-y-1.5">
                    <label className="inline-flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer transition-colors">
                      <Upload className="w-3.5 h-3.5 text-slate-500" />
                      <span>Upload Logo</span>
                      <input type="file" accept="image/*" onChange={handleLogoUpload} className="hidden" />
                    </label>
                    {logoUrl && (
                      <button
                        onClick={() => setLogoUrl('')}
                        className="text-[11px] text-red-600 hover:underline block"
                      >
                        Remove logo
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Footer Legal Disclaimer</label>
                <input
                  type="text"
                  value={footerText}
                  onChange={(e) => setFooterText(e.target.value)}
                  placeholder="Powered by..."
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-[#005CB9]"
                />
              </div>
            </div>

            {/* Color Palette Controls */}
            <div className="space-y-4">
              <h4 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center space-x-1.5">
                <Palette className="w-3.5 h-3.5 text-[#005CB9]" />
                <span>Color Palette</span>
              </h4>

              <div className="grid grid-cols-2 gap-3">
                {/* Primary Button Color */}
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Primary Color</label>
                  <div className="flex items-center space-x-2">
                    <input
                      type="color"
                      value={primaryColor}
                      onChange={(e) => setPrimaryColor(e.target.value)}
                      className="w-8 h-8 rounded border border-slate-300 cursor-pointer p-0.5"
                    />
                    <input
                      type="text"
                      value={primaryColor}
                      onChange={(e) => setPrimaryColor(e.target.value)}
                      className="w-full text-xs border border-slate-300 rounded-lg px-2 py-1.5 font-mono"
                    />
                  </div>
                </div>

                {/* Accent Color */}
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Accent Highlight</label>
                  <div className="flex items-center space-x-2">
                    <input
                      type="color"
                      value={accentColor}
                      onChange={(e) => setAccentColor(e.target.value)}
                      className="w-8 h-8 rounded border border-slate-300 cursor-pointer p-0.5"
                    />
                    <input
                      type="text"
                      value={accentColor}
                      onChange={(e) => setAccentColor(e.target.value)}
                      className="w-full text-xs border border-slate-300 rounded-lg px-2 py-1.5 font-mono"
                    />
                  </div>
                </div>

                {/* Header Background */}
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Header Bar Bg</label>
                  <div className="flex items-center space-x-2">
                    <input
                      type="color"
                      value={headerBgColor}
                      onChange={(e) => setHeaderBgColor(e.target.value)}
                      className="w-8 h-8 rounded border border-slate-300 cursor-pointer p-0.5"
                    />
                    <input
                      type="text"
                      value={headerBgColor}
                      onChange={(e) => setHeaderBgColor(e.target.value)}
                      className="w-full text-xs border border-slate-300 rounded-lg px-2 py-1.5 font-mono"
                    />
                  </div>
                </div>

                {/* Email Header Bg */}
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 mb-1">Email Banner Bg</label>
                  <div className="flex items-center space-x-2">
                    <input
                      type="color"
                      value={emailHeaderBg}
                      onChange={(e) => setEmailHeaderBg(e.target.value)}
                      className="w-8 h-8 rounded border border-slate-300 cursor-pointer p-0.5"
                    />
                    <input
                      type="text"
                      value={emailHeaderBg}
                      onChange={(e) => setEmailHeaderBg(e.target.value)}
                      className="w-full text-xs border border-slate-300 rounded-lg px-2 py-1.5 font-mono"
                    />
                  </div>
                </div>
              </div>

              {/* Preset Palettes */}
              <div className="pt-2">
                <span className="block text-[10px] font-bold text-slate-400 uppercase tracking-wider mb-1.5">
                  Quick Enterprise Presets:
                </span>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => {
                      setPrimaryColor('#005CB9');
                      setAccentColor('#FFC820');
                      setHeaderBgColor('#002B49');
                      setEmailHeaderBg('#002B49');
                    }}
                    className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-[10px] font-medium text-slate-700"
                  >
                    DocuSign Classic
                  </button>
                  <button
                    onClick={() => {
                      setPrimaryColor('#0F172A');
                      setAccentColor('#38BDF8');
                      setHeaderBgColor('#020617');
                      setEmailHeaderBg('#020617');
                    }}
                    className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-[10px] font-medium text-slate-700"
                  >
                    Modern Slate
                  </button>
                  <button
                    onClick={() => {
                      setPrimaryColor('#107C41');
                      setAccentColor('#86EFAC');
                      setHeaderBgColor('#064E3B');
                      setEmailHeaderBg('#064E3B');
                    }}
                    className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-[10px] font-medium text-slate-700"
                  >
                    Forest Green
                  </button>
                  <button
                    onClick={() => {
                      setPrimaryColor('#6B21A8');
                      setAccentColor('#F472B6');
                      setHeaderBgColor('#3B0764');
                      setEmailHeaderBg('#3B0764');
                    }}
                    className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-[10px] font-medium text-slate-700"
                  >
                    Royal Purple
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
          <button
            onClick={handleReset}
            disabled={isSaving}
            className="flex items-center space-x-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5 text-slate-400" />
            <span>Reset to Default</span>
          </button>

          <div className="flex items-center space-x-3">
            <button
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={handleSave}
              disabled={isSaving}
              className="px-5 py-2 rounded-xl text-xs font-bold text-white shadow-sm flex items-center space-x-1.5 transition-all"
              style={{ backgroundColor: primaryColor }}
            >
              {isSaving ? (
                <span>Saving...</span>
              ) : (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>Apply Branding</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
