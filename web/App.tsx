import React, { useState, useEffect } from 'react';
import { Navbar } from './components/Navbar';
import { EnvelopesDashboard } from './components/EnvelopesDashboard';
import { TemplatesView } from './components/TemplatesView';
import { SigningCeremony } from './components/SigningCeremony';
import { EnvelopeWizard } from './components/EnvelopeWizard';
import { EnvelopeDetailModal } from './components/EnvelopeDetailModal';
import { SignaturesProfileModal } from './components/SignaturesProfileModal';
import { BrandSettingsModal } from './components/BrandSettingsModal';
import { PowerFormsModal } from './components/PowerFormsModal';
import { PublicPowerFormPage } from './components/PublicPowerFormPage';
import { WebhooksModal } from './components/WebhooksModal';
import { api, getStoredUserId, setStoredUserId } from './api';
import type { User, TemplateModel, Brand } from './types';
import { Sparkles, CheckCircle2, Shield, Cloud } from 'lucide-react';

export const App: React.FC = () => {
  // Routing: check if URL is /sign/:token or /powerforms/public/:id
  const [signingToken, setSigningToken] = useState<string | null>(null);
  const [publicPowerFormId, setPublicPowerFormId] = useState<string | null>(null);

  useEffect(() => {
    const path = window.location.pathname;
    const signMatch = path.match(/^\/sign\/([^/]+)/);
    if (signMatch && signMatch[1]) {
      setSigningToken(signMatch[1]);
    }
    const pfMatch = path.match(/^\/powerforms\/public\/([^/]+)/);
    if (pfMatch && pfMatch[1]) {
      setPublicPowerFormId(pfMatch[1]);
    }

    const handlePopState = () => {
      const p = window.location.pathname;
      const sm = p.match(/^\/sign\/([^/]+)/);
      setSigningToken(sm ? sm[1] : null);
      const pfm = p.match(/^\/powerforms\/public\/([^/]+)/);
      setPublicPowerFormId(pfm ? pfm[1] : null);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // User & Brand state
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [templates, setTemplates] = useState<TemplateModel[]>([]);
  const [brand, setBrand] = useState<Brand | null>(null);

  // UI state
  const [activeTab, setActiveTab] = useState<'envelopes' | 'templates' | 'audit'>('envelopes');
  const [isWizardOpen, setIsWizardOpen] = useState(false);
  const [isSignaturesProfileOpen, setIsSignaturesProfileOpen] = useState(false);
  const [isBrandModalOpen, setIsBrandModalOpen] = useState(false);
  const [isPowerFormsModalOpen, setIsPowerFormsModalOpen] = useState(false);
  const [isWebhooksModalOpen, setIsWebhooksModalOpen] = useState(false);
  const [selectedEnvelopeId, setSelectedEnvelopeId] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    loadInitialData();
  }, [refreshKey]);

  const loadInitialData = async () => {
    try {
      const [me, allUsers, allTemplates, currentBrand] = await Promise.all([
        api.getMe(),
        api.getUsers(),
        api.getTemplates(),
        api.getBrand().catch(() => null),
      ]);
      setCurrentUser(me);
      setUsers(allUsers);
      setTemplates(allTemplates);
      if (currentBrand) setBrand(currentBrand);
    } catch (err) {
      console.error('Failed to load initial app data:', err);
    }
  };

  const handleSwitchUser = (userId: string) => {
    setStoredUserId(userId);
    const targetUser = users.find((u) => u.id === userId);
    if (targetUser) setCurrentUser(targetUser);
    setRefreshKey((k) => k + 1);
  };

  const navigateToSigning = (token: string) => {
    window.history.pushState({}, '', `/sign/${token}`);
    setSigningToken(token);
    setPublicPowerFormId(null);
  };

  const exitSigning = () => {
    window.history.pushState({}, '', '/');
    setSigningToken(null);
    setRefreshKey((k) => k + 1);
  };

  // 1-click use template
  const handleUseTemplate = async (templateId: string) => {
    try {
      const res = await api.useTemplate(templateId);
      setRefreshKey((k) => k + 1);
      setActiveTab('envelopes');
      setSelectedEnvelopeId(res.envelopeId);
    } catch (err) {
      alert('Error launching template: ' + (err as Error).message);
    }
  };

  // If in Public PowerForm mode, render standalone landing page
  if (publicPowerFormId && !signingToken) {
    return (
      <PublicPowerFormPage
        powerformId={publicPowerFormId}
        onStartSigning={(token) => {
          navigateToSigning(token);
        }}
        onCancel={() => {
          window.history.pushState({}, '', '/');
          setPublicPowerFormId(null);
        }}
      />
    );
  }

  // If in Signing Ceremony mode, render full-screen DocuSign Signing experience!
  if (signingToken) {
    return (
      <SigningCeremony
        token={signingToken}
        brand={brand}
        onComplete={() => {
          setRefreshKey((k) => k + 1);
        }}
        onExit={exitSigning}
      />
    );
  }

  return (
    <div className="min-h-screen bg-[#F4F6F9] flex flex-col antialiased text-slate-800">
      
      {/* DocuSign Navigation Bar */}
      <Navbar
        currentUser={currentUser}
        users={users}
        brand={brand}
        onSwitchUser={handleSwitchUser}
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenNewEnvelope={() => setIsWizardOpen(true)}
        onOpenSignaturesProfile={() => setIsSignaturesProfileOpen(true)}
        onOpenBrandSettings={() => setIsBrandModalOpen(true)}
        onOpenPowerForms={() => setIsPowerFormsModalOpen(true)}
        onOpenWebhooks={() => setIsWebhooksModalOpen(true)}
        onOpenQuickSign={() => {
          // Open active envelope waiting for Elena or current user
          api.getEnvelopes('sent').then((data) => {
            const firstPending = data.envelopes.find((e) =>
              e.recipients?.some((r) => r.status !== 'signed')
            );
            if (firstPending) {
              const pendingRec = firstPending.recipients?.find((r) => r.status !== 'signed');
              if (pendingRec) navigateToSigning(pendingRec.signingToken);
            } else {
              alert('No pending envelopes waiting for signature. Send a new one!');
            }
          });
        }}
      />

      {/* Main Workspace Body */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
        
        {/* Sub-header Context Bar */}
        <div className="mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              {activeTab === 'envelopes' ? 'Envelope Management' : 'Reusable Contract Templates'}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Secure digital signing & tamper-sealed audit trails on Cloudflare Edge nodes
            </p>
          </div>

          <div className="flex items-center space-x-2 text-xs">
            <span className="flex items-center space-x-1.5 px-3 py-1.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-medium">
              <Shield className="w-3.5 h-3.5" />
              <span>ESIGN & eIDAS Compliant</span>
            </span>
            <span className="flex items-center space-x-1.5 px-3 py-1.5 rounded-full bg-blue-50 text-[#005CB9] border border-blue-200 font-medium">
              <Cloud className="w-3.5 h-3.5" />
              <span>D1 Edge Storage</span>
            </span>
          </div>
        </div>

        {/* Tab 1: Envelopes Dashboard */}
        {activeTab === 'envelopes' && (
          <EnvelopesDashboard
            currentUser={currentUser}
            onOpenNewEnvelope={() => setIsWizardOpen(true)}
            onOpenEnvelopeDetail={(id) => setSelectedEnvelopeId(id)}
            onOpenSigningCeremony={navigateToSigning}
          />
        )}

        {/* Tab 2: Templates Library */}
        {activeTab === 'templates' && (
          <TemplatesView
            templates={templates}
            onUseTemplate={handleUseTemplate}
            onRefresh={() => setRefreshKey((k) => k + 1)}
          />
        )}

      </main>

      {/* Footer */}
      <footer className="bg-white border-t border-slate-200 py-6 text-center text-xs text-slate-400">
        <div className="max-w-7xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-2">
          <span>DocsSign Enterprise Edge • Cloudflare Edge E-Signature Platform</span>
          <span className="font-mono">TypeScript 7 • Drizzle ORM • Cloudflare D1 • React</span>
        </div>
      </footer>

      {/* 4-Step Envelope Wizard Modal */}
      <EnvelopeWizard
        isOpen={isWizardOpen}
        onClose={() => setIsWizardOpen(false)}
        onSuccess={() => {
          setRefreshKey((k) => k + 1);
        }}
        templates={templates}
      />

      {/* Envelope Detail & Audit Trail Modal */}
      <EnvelopeDetailModal
        envelopeId={selectedEnvelopeId}
        onClose={() => setSelectedEnvelopeId(null)}
        onOpenSigningCeremony={navigateToSigning}
        onRefresh={() => setRefreshKey((k) => k + 1)}
      />

      {/* User Signatures & Initials Profile Modal */}
      <SignaturesProfileModal
        isOpen={isSignaturesProfileOpen}
        onClose={() => setIsSignaturesProfileOpen(false)}
        currentUser={currentUser}
      />

      {/* Brand Settings & White-Labeling Modal */}
      <BrandSettingsModal
        isOpen={isBrandModalOpen}
        onClose={() => setIsBrandModalOpen(false)}
        onBrandUpdated={(updatedBrand) => setBrand(updatedBrand)}
      />

      {/* PowerForms Self-Service Links Modal */}
      <PowerFormsModal
        isOpen={isPowerFormsModalOpen}
        onClose={() => setIsPowerFormsModalOpen(false)}
        templates={templates}
        onOpenPublicForm={(pfId) => {
          setIsPowerFormsModalOpen(false);
          window.history.pushState({}, '', `/powerforms/public/${pfId}`);
          setPublicPowerFormId(pfId);
        }}
      />

      {/* DocuSign Connect Webhooks Modal */}
      <WebhooksModal
        isOpen={isWebhooksModalOpen}
        onClose={() => setIsWebhooksModalOpen(false)}
      />

    </div>
  );
};
