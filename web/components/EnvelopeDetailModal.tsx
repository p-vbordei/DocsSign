import React, { useState, useEffect } from 'react';
import {
  FileText,
  CheckCircle2,
  Clock,
  Download,
  Shield,
  Ban,
  X,
  ExternalLink,
  UserCheck,
  Send,
  Calendar,
  Fingerprint,
} from 'lucide-react';
import { api } from '../api';
import type { Envelope, Recipient, DocumentModel, AuditLog } from '../types';

interface EnvelopeDetailModalProps {
  envelopeId: string | null;
  onClose: () => void;
  onOpenSigningCeremony: (token: string) => void;
  onRefresh: () => void;
}

export const EnvelopeDetailModal: React.FC<EnvelopeDetailModalProps> = ({
  envelopeId,
  onClose,
  onOpenSigningCeremony,
  onRefresh,
}) => {
  const [loading, setLoading] = useState(true);
  const [envelope, setEnvelope] = useState<Envelope | null>(null);
  const [documents, setDocuments] = useState<DocumentModel[]>([]);
  const [recipients, setRecipients] = useState<Recipient[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);

  useEffect(() => {
    if (envelopeId) {
      loadDetails();
    }
  }, [envelopeId]);

  const loadDetails = async () => {
    if (!envelopeId) return;
    try {
      setLoading(true);
      const data = await api.getEnvelope(envelopeId);
      setEnvelope(data.envelope);
      setDocuments(data.documents);
      setRecipients(data.recipients);
      setAuditLogs(data.auditLogs);
    } catch (err) {
      alert('Error loading envelope details: ' + (err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const handleVoid = async () => {
    if (!envelopeId) return;
    const reason = prompt('Please enter a reason for voiding this envelope:');
    if (!reason) return;
    try {
      await api.voidEnvelope(envelopeId, reason);
      loadDetails();
      onRefresh();
    } catch (err) {
      alert('Error voiding envelope: ' + (err as Error).message);
    }
  };

  if (!envelopeId) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
        
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
          <div className="flex items-center space-x-3">
            <div className="w-8 h-8 rounded-lg bg-[#002B49] text-[#FFC820] flex items-center justify-center font-bold">
              <FileText className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-base font-bold text-slate-900 leading-tight">
                {envelope?.title || 'Envelope Details'}
              </h3>
              <p className="text-xs text-slate-500 font-mono">
                ID: {envelope?.id}
              </p>
            </div>
          </div>

          <div className="flex items-center space-x-3">
            {envelope && envelope.status !== 'voided' && envelope.status !== 'completed' && (
              <button
                onClick={handleVoid}
                className="px-3 py-1.5 rounded-lg text-xs font-semibold text-red-600 hover:bg-red-50 border border-red-200 transition-colors flex items-center space-x-1"
              >
                <Ban className="w-3.5 h-3.5" />
                <span>Void Envelope</span>
              </button>
            )}
            <button
              onClick={onClose}
              className="p-1.5 rounded-full hover:bg-slate-200 text-slate-500 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {loading ? (
            <div className="py-12 flex justify-center">
              <div className="w-8 h-8 border-3 border-[#005CB9] border-t-transparent rounded-full animate-spin"></div>
            </div>
          ) : (
            <>
              {/* Top Banner Status */}
              <div className="p-4 rounded-xl border flex flex-wrap items-center justify-between gap-4 bg-slate-50/70 border-slate-200">
                <div className="space-y-1">
                  <div className="flex items-center space-x-2">
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-xs font-bold uppercase tracking-wider ${
                        envelope?.status === 'completed'
                          ? 'bg-emerald-100 text-emerald-800'
                          : envelope?.status === 'sent'
                          ? 'bg-blue-100 text-blue-800'
                          : envelope?.status === 'voided'
                          ? 'bg-red-100 text-red-800'
                          : 'bg-slate-100 text-slate-800'
                      }`}
                    >
                      {envelope?.status}
                    </span>
                    <span className="text-xs text-slate-500">
                      Created on {envelope?.createdAt ? new Date(envelope.createdAt).toLocaleDateString() : 'N/A'}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600">
                    Subject: <strong>{envelope?.emailSubject}</strong>
                  </div>
                </div>

                <div className="flex items-center space-x-3">
                  {envelope?.status === 'completed' && (
                    <a
                      href={api.getCertificateUrl(envelope!.id)}
                      download
                      className="flex items-center space-x-2 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shadow-xs transition-colors"
                    >
                      <Shield className="w-4 h-4" />
                      <span>Certificate of Completion</span>
                    </a>
                  )}
                  <a
                    href={api.getDownloadUrl(envelope!.id)}
                    download
                    className="flex items-center space-x-2 px-4 py-2 rounded-lg bg-[#002B49] hover:bg-[#0A3B60] text-white text-xs font-bold shadow-xs transition-colors"
                  >
                    <Download className="w-4 h-4" />
                    <span>Download {envelope?.status === 'completed' ? 'Executed PDF' : 'Original PDF'}</span>
                  </a>
                </div>
              </div>

              {/* Recipients Status Cards */}
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
                  Recipients & Signing Status
                </h4>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {recipients.map((rec) => (
                    <div
                      key={rec.id}
                      className="p-4 rounded-xl border border-slate-200 bg-white shadow-xs space-y-2"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center space-x-2.5">
                          <div
                            className="w-7 h-7 rounded-full flex items-center justify-center text-white text-xs font-bold"
                            style={{ backgroundColor: rec.color || '#005CB9' }}
                          >
                            {rec.routingOrder}
                          </div>
                          <div>
                            <div className="text-sm font-semibold text-slate-900">{rec.name}</div>
                            <div className="text-xs text-slate-500">{rec.email}</div>
                          </div>
                        </div>

                        <span
                          className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                            rec.status === 'signed'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {rec.status === 'signed' ? 'Signed' : 'Needs to Sign'}
                        </span>
                      </div>

                      {/* Recipient Details */}
                      <div className="text-[11px] text-slate-500 border-t border-slate-100 pt-2 flex items-center justify-between">
                        <div>
                          {rec.signedAt ? (
                            <span className="text-emerald-700">Signed on {rec.signedAt}</span>
                          ) : (
                            <span>Waiting for signature</span>
                          )}
                        </div>

                        {/* Test signing button */}
                        {rec.status !== 'signed' && envelope?.status !== 'completed' && envelope?.status !== 'voided' && (
                          <button
                            onClick={() => {
                              onClose();
                              onOpenSigningCeremony(rec.signingToken);
                            }}
                            className="text-[#005CB9] hover:underline font-bold flex items-center space-x-1"
                          >
                            <span>Sign Now</span>
                            <ExternalLink className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Tamper-Evident Audit Trail */}
              <div>
                <div className="flex items-center justify-between mb-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center space-x-1.5">
                    <Shield className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Cryptographic Audit Trail (Certificate of Completion)</span>
                  </h4>
                  <span className="text-[11px] text-slate-400 font-mono">
                    SHA-256 Ledger
                  </span>
                </div>

                <div className="border border-slate-200 rounded-xl overflow-hidden shadow-xs">
                  <table className="min-w-full divide-y divide-slate-200 text-xs">
                    <thead className="bg-slate-50">
                      <tr>
                        <th className="px-4 py-2.5 text-left font-semibold text-slate-600">Timestamp</th>
                        <th className="px-4 py-2.5 text-left font-semibold text-slate-600">Action</th>
                        <th className="px-4 py-2.5 text-left font-semibold text-slate-600">Actor</th>
                        <th className="px-4 py-2.5 text-left font-semibold text-slate-600">IP / Fingerprint</th>
                        <th className="px-4 py-2.5 text-left font-semibold text-slate-600">Details</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 bg-white">
                      {auditLogs.map((log) => (
                        <tr key={log.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="px-4 py-2.5 whitespace-nowrap text-slate-500 font-mono text-[11px]">
                            {log.createdAt}
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap">
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wide bg-blue-50 text-[#005CB9]">
                              {log.action.replace(/_/g, ' ')}
                            </span>
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap text-slate-800 font-medium">
                            {log.actorName} <span className="text-slate-400">({log.actorEmail})</span>
                          </td>
                          <td className="px-4 py-2.5 whitespace-nowrap text-slate-500 font-mono text-[11px]">
                            {log.ipAddress}
                          </td>
                          <td className="px-4 py-2.5 text-slate-600 max-w-xs truncate">
                            {log.details || 'Event logged at edge'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-800 text-xs font-semibold transition-colors"
          >
            Close
          </button>
        </div>

      </div>
    </div>
  );
};
