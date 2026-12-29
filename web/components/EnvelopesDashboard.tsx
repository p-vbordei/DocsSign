import React, { useState, useEffect } from 'react';
import {
  FileText,
  Search,
  CheckCircle2,
  Clock,
  AlertCircle,
  Download,
  ExternalLink,
  Plus,
  Filter,
  Eye,
  MoreVertical,
  ChevronRight,
  ShieldCheck,
  Send,
  FileCheck,
  Bell,
  Ban,
} from 'lucide-react';
import { api } from '../api';
import type { Envelope, User } from '../types';

interface EnvelopesDashboardProps {
  currentUser: User | null;
  onOpenNewEnvelope: () => void;
  onOpenEnvelopeDetail: (envelopeId: string) => void;
  onOpenSigningCeremony: (token: string) => void;
}

export const EnvelopesDashboard: React.FC<EnvelopesDashboardProps> = ({
  currentUser,
  onOpenNewEnvelope,
  onOpenEnvelopeDetail,
  onOpenSigningCeremony,
}) => {
  const [loading, setLoading] = useState(true);
  const [envelopes, setEnvelopes] = useState<Envelope[]>([]);
  const [metrics, setMetrics] = useState<Record<string, number>>({});
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    loadEnvelopes();
  }, [statusFilter, searchQuery]);

  const loadEnvelopes = async () => {
    try {
      setLoading(true);
      const data = await api.getEnvelopes(statusFilter, searchQuery);
      setEnvelopes(data.envelopes);
      setMetrics(data.metrics);
    } catch (err) {
      console.error('Failed to load envelopes:', err);
    } finally {
      setLoading(false);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'completed':
        return (
          <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
            <span>Completed</span>
          </span>
        );
      case 'sent':
      case 'delivered':
        return (
          <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-blue-100 text-blue-800 border border-blue-200">
            <Clock className="w-3 h-3 text-blue-600" />
            <span>In Progress</span>
          </span>
        );
      case 'draft':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-slate-100 text-slate-700 border border-slate-200">
            Draft
          </span>
        );
      case 'voided':
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-red-100 text-red-800 border border-red-200">
            Voided
          </span>
        );
      case 'declined':
        return (
          <span className="inline-flex items-center space-x-1 px-2.5 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800 border border-amber-200">
            <AlertCircle className="w-3 h-3 text-amber-600" />
            <span>Declined</span>
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-slate-100 text-slate-800">
            {status}
          </span>
        );
    }
  };

  return (
    <div className="space-y-6">
      
      {/* 1. DocuSign Summary Metric Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        
        {/* Action Required */}
        <div
          onClick={() => setStatusFilter('sent')}
          className={`p-4 rounded-xl border bg-white shadow-xs cursor-pointer transition-all hover:shadow-md ${
            statusFilter === 'sent' ? 'border-[#005CB9] ring-2 ring-[#005CB9]/20' : 'border-slate-200'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 mb-1">
            <span>Action Required</span>
            <div className="w-2.5 h-2.5 rounded-full bg-amber-500 animate-pulse"></div>
          </div>
          <div className="text-2xl font-black text-slate-900">
            {metrics.actionRequired ?? 0}
          </div>
          <div className="text-[11px] text-amber-700 font-medium mt-1">
            Awaiting signature
          </div>
        </div>

        {/* Waiting for Others */}
        <div
          onClick={() => setStatusFilter('sent')}
          className="p-4 rounded-xl border border-slate-200 bg-white shadow-xs cursor-pointer transition-all hover:shadow-md"
        >
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 mb-1">
            <span>Waiting for Others</span>
            <Clock className="w-3.5 h-3.5 text-blue-500" />
          </div>
          <div className="text-2xl font-black text-slate-900">
            {metrics.waitingOthers ?? 0}
          </div>
          <div className="text-[11px] text-blue-600 font-medium mt-1">
            Sent to signers
          </div>
        </div>

        {/* Completed */}
        <div
          onClick={() => setStatusFilter('completed')}
          className={`p-4 rounded-xl border bg-white shadow-xs cursor-pointer transition-all hover:shadow-md ${
            statusFilter === 'completed' ? 'border-[#005CB9] ring-2 ring-[#005CB9]/20' : 'border-slate-200'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 mb-1">
            <span>Completed</span>
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
          </div>
          <div className="text-2xl font-black text-slate-900">
            {metrics.completed ?? 0}
          </div>
          <div className="text-[11px] text-emerald-700 font-medium mt-1">
            Executed & sealed
          </div>
        </div>

        {/* Drafts */}
        <div
          onClick={() => setStatusFilter('draft')}
          className={`p-4 rounded-xl border bg-white shadow-xs cursor-pointer transition-all hover:shadow-md ${
            statusFilter === 'draft' ? 'border-[#005CB9] ring-2 ring-[#005CB9]/20' : 'border-slate-200'
          }`}
        >
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500 mb-1">
            <span>Drafts</span>
            <FileText className="w-3.5 h-3.5 text-slate-400" />
          </div>
          <div className="text-2xl font-black text-slate-900">
            {metrics.drafts ?? 0}
          </div>
          <div className="text-[11px] text-slate-500 font-medium mt-1">
            Unsent envelopes
          </div>
        </div>

      </div>

      {/* 2. Search & Filter Bar */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-4 bg-white p-4 rounded-xl border border-slate-200 shadow-xs">
        
        {/* Status Filter Tabs */}
        <div className="flex flex-wrap items-center space-x-1">
          {[
            { id: 'all', label: 'All Envelopes' },
            { id: 'sent', label: 'In Progress' },
            { id: 'completed', label: 'Completed' },
            { id: 'declined', label: 'Declined' },
            { id: 'voided', label: 'Voided' },
            { id: 'draft', label: 'Drafts' },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setStatusFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                statusFilter === tab.id
                  ? 'bg-[#002B49] text-white shadow-xs'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Search Input & Action Button */}
        <div className="flex items-center space-x-3 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by subject or recipient..."
              className="w-full pl-9 pr-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg outline-none focus:ring-2 focus:ring-[#005CB9] focus:bg-white transition-all"
            />
          </div>

          <button
            onClick={onOpenNewEnvelope}
            className="flex items-center space-x-1.5 px-4 py-2 rounded-lg bg-[#FFC820] hover:bg-[#E5B20D] text-[#002B49] font-bold text-xs shadow-xs transition-transform transform active:scale-95 shrink-0"
          >
            <Plus className="w-3.5 h-3.5 stroke-[3]" />
            <span>Send Envelope</span>
          </button>
        </div>

      </div>

      {/* 3. Envelopes Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden">
        {loading ? (
          <div className="p-12 text-center">
            <div className="w-8 h-8 border-3 border-[#005CB9] border-t-transparent rounded-full animate-spin mx-auto mb-3"></div>
            <p className="text-xs text-slate-500 font-medium">Fetching records from Cloudflare D1...</p>
          </div>
        ) : envelopes.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <div className="w-12 h-12 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
              <FileText className="w-6 h-6" />
            </div>
            <h3 className="text-sm font-bold text-slate-800">No Envelopes Found</h3>
            <p className="text-xs text-slate-500 max-w-sm mx-auto">
              No documents match your active filter. Send your first envelope to get started.
            </p>
            <button
              onClick={onOpenNewEnvelope}
              className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-lg bg-[#005CB9] text-white text-xs font-bold hover:bg-[#004A94] transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Send New Envelope</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
              <thead className="bg-slate-50/70 text-slate-500 uppercase tracking-wider font-semibold">
                <tr>
                  <th className="px-6 py-3.5">Subject / Title</th>
                  <th className="px-6 py-3.5">Status</th>
                  <th className="px-6 py-3.5">Recipients</th>
                  <th className="px-6 py-3.5">Last Activity</th>
                  <th className="px-6 py-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {envelopes.map((env) => {
                  // Find pending recipient to allow 1-click test signing
                  const pendingRecipient = env.recipients?.find((r) => r.status !== 'signed');

                  return (
                    <tr
                      key={env.id}
                      className="hover:bg-blue-50/30 transition-colors group cursor-pointer"
                      onClick={() => onOpenEnvelopeDetail(env.id)}
                    >
                      {/* Subject & Envelope ID */}
                      <td className="px-6 py-4">
                        <div className="flex items-center space-x-3">
                          <div className="w-8 h-8 rounded-lg bg-blue-50 text-[#005CB9] flex items-center justify-center shrink-0">
                            <FileCheck className="w-4 h-4" />
                          </div>
                          <div>
                            <div className="font-bold text-slate-900 group-hover:text-[#005CB9] transition-colors">
                              {env.title}
                            </div>
                            <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                              ID: {env.id.slice(0, 16)}...
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Status */}
                      <td className="px-6 py-4 whitespace-nowrap">
                        {getStatusBadge(env.status)}
                      </td>

                      {/* Recipients with color circles */}
                      <td className="px-6 py-4">
                        <div className="flex items-center space-x-2">
                          <div className="flex -space-x-1.5 overflow-hidden">
                            {env.recipients?.map((r, i) => (
                              <div
                                key={r.id}
                                title={`${r.name} (${r.status})`}
                                className="w-6 h-6 rounded-full border-2 border-white flex items-center justify-center text-[10px] text-white font-bold"
                                style={{ backgroundColor: r.color || '#005CB9' }}
                              >
                                {r.name[0]}
                              </div>
                            ))}
                          </div>
                          <span className="text-[11px] text-slate-500">
                            {env.signedRecipients || 0} of {env.totalRecipients || 0} signed
                          </span>
                        </div>
                      </td>

                      {/* Date */}
                      <td className="px-6 py-4 whitespace-nowrap text-slate-500 text-[11px]">
                        {env.updatedAt ? new Date(env.updatedAt).toLocaleDateString() : 'N/A'}
                      </td>

                      {/* Action buttons */}
                      <td className="px-6 py-4 text-right whitespace-nowrap">
                        <div
                          className="flex items-center justify-end space-x-2"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {/* Sign Now shortcut if pending */}
                          {pendingRecipient && env.status !== 'completed' && env.status !== 'voided' && env.status !== 'declined' && (
                            <button
                              onClick={() => onOpenSigningCeremony(pendingRecipient.signingToken)}
                              className="px-3 py-1.5 rounded-lg bg-[#FFC820] hover:bg-[#E5B20D] text-[#002B49] font-bold text-xs shadow-xs transition-transform transform active:scale-95 flex items-center space-x-1"
                              title={`Sign as ${pendingRecipient.name}`}
                            >
                              <span>Sign Now</span>
                              <ExternalLink className="w-3 h-3" />
                            </button>
                          )}

                          {/* Send Reminder button if in progress */}
                          {(env.status === 'sent' || env.status === 'delivered') && (
                            <button
                              onClick={async () => {
                                try {
                                  const res = await api.remindSigners(env.id);
                                  alert(`Notification reminders dispatched to ${res.remindedCount} signers!`);
                                } catch (e) {
                                  alert('Error sending reminder: ' + (e as Error).message);
                                }
                              }}
                              className="p-1.5 text-blue-600 hover:text-blue-800 rounded-lg hover:bg-blue-50 transition-colors"
                              title="Send Reminder to Pending Signers"
                            >
                              <Bell className="w-4 h-4" />
                            </button>
                          )}

                          {/* Download Standalone Certificate of Completion if completed */}
                          {env.status === 'completed' && (
                            <a
                              href={api.getCertificateUrl(env.id)}
                              download
                              className="p-1.5 text-emerald-600 hover:text-emerald-800 rounded-lg hover:bg-emerald-50 transition-colors"
                              title="Download Official Certificate of Completion (Audit Ledger)"
                            >
                              <ShieldCheck className="w-4 h-4" />
                            </a>
                          )}

                          {/* Void button if active */}
                          {(env.status === 'sent' || env.status === 'delivered') && (
                            <button
                              onClick={async () => {
                                const reason = prompt('Please enter reason for voiding:');
                                if (!reason) return;
                                try {
                                  await api.voidEnvelope(env.id, reason);
                                  loadEnvelopes();
                                } catch (e) {
                                  alert('Error voiding envelope: ' + (e as Error).message);
                                }
                              }}
                              className="p-1.5 text-red-500 hover:text-red-700 rounded-lg hover:bg-red-50 transition-colors"
                              title="Void Envelope"
                            >
                              <Ban className="w-4 h-4" />
                            </button>
                          )}

                          {/* Download PDF */}
                          <a
                            href={api.getDownloadUrl(env.id)}
                            download
                            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors"
                            title="Download PDF"
                          >
                            <Download className="w-4 h-4" />
                          </a>

                          {/* View details */}
                          <button
                            onClick={() => onOpenEnvelopeDetail(env.id)}
                            className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 transition-colors"
                            title="View Envelope Details & Audit"
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

    </div>
  );
};
