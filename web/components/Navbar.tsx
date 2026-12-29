import React, { useState } from 'react';
import type { User, Brand } from '../types';
import {
  FileText,
  Plus,
  Send,
  PenTool,
  Copy,
  ChevronDown,
  Layers,
  ShieldCheck,
  UserCheck,
  CheckCircle2,
  Cloud,
  Palette,
  FileCode,
  Radio,
} from 'lucide-react';

interface NavbarProps {
  currentUser: User | null;
  users: User[];
  brand?: Brand | null;
  onSwitchUser: (userId: string) => void;
  activeTab: 'envelopes' | 'templates' | 'audit';
  onSelectTab: (tab: 'envelopes' | 'templates' | 'audit') => void;
  onOpenNewEnvelope: () => void;
  onOpenQuickSign: () => void;
  onOpenSignaturesProfile?: () => void;
  onOpenBrandSettings?: () => void;
  onOpenPowerForms?: () => void;
  onOpenWebhooks?: () => void;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentUser,
  users,
  brand,
  onSwitchUser,
  activeTab,
  onSelectTab,
  onOpenNewEnvelope,
  onOpenQuickSign,
  onOpenSignaturesProfile,
  onOpenBrandSettings,
  onOpenPowerForms,
  onOpenWebhooks,
}) => {
  const [startMenuOpen, setStartMenuOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);

  const headerBg = brand?.headerBgColor || '#002B49';
  const accentColor = brand?.accentColor || '#FFC820';
  const companyName = brand?.companyName || 'DocsSign';

  return (
    <header
      className="text-white sticky top-0 z-40 border-b border-black/10 shadow-md transition-colors"
      style={{ backgroundColor: headerBg }}
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          
          {/* Logo & Navigation */}
          <div className="flex items-center space-x-6">
            <div
              className="flex items-center space-x-2.5 cursor-pointer group"
              onClick={() => onSelectTab('envelopes')}
            >
              {brand?.logoUrl ? (
                <img src={brand.logoUrl} alt="Logo" className="h-8 max-w-[130px] object-contain rounded" />
              ) : (
                <div
                  className="w-9 h-9 rounded-lg flex items-center justify-center shadow-md font-black"
                  style={{ backgroundColor: accentColor, color: headerBg }}
                >
                  <FileText className="w-5 h-5 stroke-[2.5]" />
                </div>
              )}
              <div className="flex items-baseline space-x-1">
                <span className="text-xl font-bold tracking-tight text-white font-sans">
                  {companyName}
                </span>
                <span className="text-[10px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-white/20 text-white border border-white/20">
                  Edge D1
                </span>
              </div>
            </div>

            {/* Nav Links */}
            <nav className="hidden md:flex items-center space-x-1">
              <button
                onClick={() => onSelectTab('envelopes')}
                className={`px-3 py-2 rounded-md text-sm font-medium transition-colors ${
                  activeTab === 'envelopes'
                    ? 'bg-white/20 text-white shadow-sm font-semibold'
                    : 'text-slate-200 hover:text-white hover:bg-white/10'
                }`}
              >
                Manage Envelopes
              </button>
              <button
                onClick={() => onSelectTab('templates')}
                className={`px-3 py-2 rounded-md text-sm font-medium transition-colors ${
                  activeTab === 'templates'
                    ? 'bg-white/20 text-white shadow-sm font-semibold'
                    : 'text-slate-200 hover:text-white hover:bg-white/10'
                }`}
              >
                Templates
              </button>

              <button
                onClick={onOpenPowerForms}
                className="px-3 py-2 rounded-md text-sm font-medium text-slate-200 hover:text-white hover:bg-white/10 flex items-center space-x-1.5 transition-colors"
              >
                <FileCode className="w-3.5 h-3.5 text-amber-300" />
                <span>PowerForms</span>
              </button>

              <button
                onClick={onOpenWebhooks}
                className="px-3 py-2 rounded-md text-sm font-medium text-slate-200 hover:text-white hover:bg-white/10 flex items-center space-x-1.5 transition-colors"
              >
                <Radio className="w-3.5 h-3.5 text-emerald-300" />
                <span>Connect</span>
              </button>
            </nav>
          </div>

          {/* Right Action Menu & User Context */}
          <div className="flex items-center space-x-3">
            
            {/* White-Label Branding Button */}
            <button
              onClick={onOpenBrandSettings}
              title="Branding & White-Labeling"
              className="p-2 rounded-full hover:bg-white/10 text-slate-200 hover:text-white transition-colors"
            >
              <Palette className="w-4 h-4" />
            </button>

            {/* Start / New Dropdown */}
            <div className="relative">
              <button
                onClick={() => setStartMenuOpen(!startMenuOpen)}
                className="flex items-center space-x-2 px-4 py-2 rounded-full font-bold text-sm shadow-sm transition-all transform active:scale-95"
                style={{ backgroundColor: accentColor, color: headerBg }}
              >
                <Plus className="w-4 h-4 stroke-[3]" />
                <span>Start</span>
                <ChevronDown className="w-3.5 h-3.5 ml-1" />
              </button>

              {startMenuOpen && (
                <div
                  className="absolute right-0 mt-2 w-64 bg-white rounded-xl shadow-2xl border border-slate-200 py-2 z-50 text-slate-800 animate-in fade-in zoom-in-95 duration-100"
                  onClick={() => setStartMenuOpen(false)}
                >
                  <div className="px-3 py-1.5 text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Create New
                  </div>
                  <button
                    onClick={onOpenNewEnvelope}
                    className="w-full px-4 py-2.5 flex items-center space-x-3 text-left hover:bg-slate-50 transition-colors"
                  >
                    <div className="p-2 rounded-lg bg-blue-50 text-[#005CB9]">
                      <Send className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-slate-900">Send an Envelope</div>
                      <div className="text-xs text-slate-500">Upload PDF & place signature tags</div>
                    </div>
                  </button>
                  <button
                    onClick={onOpenQuickSign}
                    className="w-full px-4 py-2.5 flex items-center space-x-3 text-left hover:bg-slate-50 transition-colors"
                  >
                    <div className="p-2 rounded-lg bg-amber-50 text-amber-600">
                      <PenTool className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-slate-900">Sign a Document</div>
                      <div className="text-xs text-slate-500">Self-sign or test active signing link</div>
                    </div>
                  </button>
                  <button
                    onClick={() => onSelectTab('templates')}
                    className="w-full px-4 py-2.5 flex items-center space-x-3 text-left hover:bg-slate-50 transition-colors border-t border-slate-100"
                  >
                    <div className="p-2 rounded-lg bg-purple-50 text-purple-600">
                      <Copy className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-slate-900">Use a Template</div>
                      <div className="text-xs text-slate-500">NDA, MSA, or Executive Offer Letter</div>
                    </div>
                  </button>
                  <button
                    onClick={() => onOpenPowerForms?.()}
                    className="w-full px-4 py-2.5 flex items-center space-x-3 text-left hover:bg-slate-50 transition-colors border-t border-slate-100"
                  >
                    <div className="p-2 rounded-lg bg-amber-50 text-amber-600">
                      <FileCode className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-slate-900">Create PowerForm</div>
                      <div className="text-xs text-slate-500">Publish public self-service URL</div>
                    </div>
                  </button>
                  <button
                    onClick={() => onOpenWebhooks?.()}
                    className="w-full px-4 py-2.5 flex items-center space-x-3 text-left hover:bg-slate-50 transition-colors border-t border-slate-100"
                  >
                    <div className="p-2 rounded-lg bg-emerald-50 text-emerald-600">
                      <Radio className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="text-sm font-semibold text-slate-900">Connect Webhook</div>
                      <div className="text-xs text-slate-500">Real-time Salesforce/Zapier event stream</div>
                    </div>
                  </button>
                </div>
              )}
            </div>

            {/* Cloudflare Edge Badge */}
            <div className="hidden lg:flex items-center space-x-1.5 px-2.5 py-1 bg-white/10 rounded-full text-xs text-slate-200">
              <Cloud className="w-3.5 h-3.5 text-amber-400" />
              <span>Cloudflare D1</span>
            </div>

            {/* User Switcher Dropdown */}
            <div className="relative">
              <button
                onClick={() => setUserMenuOpen(!userMenuOpen)}
                className="flex items-center space-x-2.5 p-1.5 rounded-full hover:bg-white/10 transition-colors"
              >
                <img
                  src={currentUser?.avatarUrl || 'https://avatar.vercel.sh/vlad'}
                  alt={currentUser?.name || 'User'}
                  className="w-8 h-8 rounded-full border border-amber-400/50 bg-slate-700"
                />
                <div className="hidden sm:block text-left text-xs leading-tight">
                  <div className="font-semibold text-white">{currentUser?.name}</div>
                  <div className="text-slate-300 text-[11px]">{currentUser?.role === 'admin' ? 'Sender / Admin' : 'Signer'}</div>
                </div>
                <ChevronDown className="w-3.5 h-3.5 text-slate-300" />
              </button>

              {userMenuOpen && (
                <div
                  className="absolute right-0 mt-2 w-72 bg-white rounded-xl shadow-2xl border border-slate-200 py-2 z-50 text-slate-800"
                  onClick={() => setUserMenuOpen(false)}
                >
                  <div className="px-4 py-2 border-b border-slate-100">
                    <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Switch Persona</p>
                    <p className="text-xs text-slate-500">Test multi-party signing roles in 1 click</p>
                  </div>
                  {users.map((u) => (
                    <button
                      key={u.id}
                      onClick={() => onSwitchUser(u.id)}
                      className={`w-full px-4 py-2.5 flex items-center justify-between text-left hover:bg-slate-50 transition-colors ${
                        currentUser?.id === u.id ? 'bg-blue-50/70 font-semibold' : ''
                      }`}
                    >
                      <div className="flex items-center space-x-3">
                        <img
                          src={u.avatarUrl || `https://avatar.vercel.sh/${u.id}`}
                          alt={u.name}
                          className="w-8 h-8 rounded-full border border-slate-200"
                        />
                        <div>
                          <div className="text-sm text-slate-900 font-medium">{u.name}</div>
                          <div className="text-xs text-slate-500">{u.jobTitle} • {u.company}</div>
                        </div>
                      </div>
                      {currentUser?.id === u.id && (
                        <CheckCircle2 className="w-4 h-4 text-[#005CB9]" />
                      )}
                    </button>
                  ))}
                  <div className="border-t border-slate-100 pt-1 mt-1">
                    <button
                      onClick={() => onOpenSignaturesProfile?.()}
                      className="w-full px-4 py-2 flex items-center space-x-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                    >
                      <PenTool className="w-3.5 h-3.5 text-[#005CB9]" />
                      <span>My Signatures & Initials</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

          </div>

        </div>
      </div>
    </header>
  );
};
