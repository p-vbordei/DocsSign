import React, { useState, useEffect } from 'react';
import {
  Radio,
  Plus,
  X,
  Check,
  Copy,
  Play,
  RotateCw,
  Power,
  Trash2,
  Activity,
  ShieldCheck,
  ChevronDown,
  ChevronUp,
  AlertCircle,
  ExternalLink,
  Code,
  Terminal,
} from 'lucide-react';
import { api } from '../api';
import type { Webhook, WebhookDelivery } from '../types';

interface WebhooksModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const AVAILABLE_EVENTS = [
  { id: 'envelope-sent', label: 'Envelope Sent', desc: 'Fires when an envelope is initially dispatched to signers' },
  { id: 'envelope-delivered', label: 'Envelope Delivered / Viewed', desc: 'Fires when a recipient opens the signing link' },
  { id: 'envelope-signed', label: 'Recipient Signed', desc: 'Fires whenever an individual signer completes their tags' },
  { id: 'envelope-completed', label: 'Envelope Completed', desc: 'Fires when all parties have signed and the PDF is cryptographically sealed' },
  { id: 'envelope-declined', label: 'Envelope Declined', desc: 'Fires if a recipient refuses to sign' },
  { id: 'envelope-voided', label: 'Envelope Voided', desc: 'Fires if the sender cancels or voids the envelope' },
];

export const WebhooksModal: React.FC<WebhooksModalProps> = ({ isOpen, onClose }) => {
  const [webhooks, setWebhooks] = useState<Webhook[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showAddForm, setShowAddForm] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // New Webhook State
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [selectedEvents, setSelectedEvents] = useState<string[]>([
    'envelope-completed',
    'envelope-declined',
    'envelope-voided',
  ]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Testing & Delivery Logs State
  const [testingWebhookId, setTestingWebhookId] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<{
    id: string;
    success: boolean;
    statusCode: number;
    durationMs: number;
    responseBody: string;
  } | null>(null);

  const [activeLogsWebhookId, setActiveLogsWebhookId] = useState<string | null>(null);
  const [logs, setLogs] = useState<WebhookDelivery[]>([]);
  const [isLoadingLogs, setIsLoadingLogs] = useState(false);

  useEffect(() => {
    if (isOpen) {
      loadWebhooks();
    }
  }, [isOpen]);

  const loadWebhooks = async () => {
    try {
      setIsLoading(true);
      const data = await api.getWebhooks();
      setWebhooks(data);
    } catch (err) {
      console.error('Failed to load webhooks:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !url.trim() || selectedEvents.length === 0) return;

    try {
      setIsSubmitting(true);
      await api.createWebhook({
        name: name.trim(),
        url: url.trim(),
        events: selectedEvents,
      });

      setName('');
      setUrl('');
      setShowAddForm(false);
      await loadWebhooks();
    } catch (err: any) {
      alert('Failed to register webhook: ' + err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Are you sure you want to remove this webhook?')) return;
    try {
      await api.deleteWebhook(id);
      setWebhooks((prev) => prev.filter((w) => w.id !== id));
      if (activeLogsWebhookId === id) setActiveLogsWebhookId(null);
    } catch (err: any) {
      alert('Failed to delete webhook: ' + err.message);
    }
  };

  const toggleStatus = async (wh: Webhook) => {
    try {
      const newStatus = wh.isActive === 1 ? 0 : 1;
      await api.updateWebhook(wh.id, { isActive: newStatus });
      setWebhooks((prev) =>
        prev.map((item) => (item.id === wh.id ? { ...item, isActive: newStatus } : item))
      );
    } catch (err: any) {
      alert('Failed to update status: ' + err.message);
    }
  };

  const handleTestPing = async (id: string) => {
    try {
      setTestingWebhookId(id);
      setTestResult(null);
      const res = await api.testWebhook(id);
      setTestResult({
        id,
        success: res.success,
        statusCode: res.statusCode,
        durationMs: res.durationMs,
        responseBody: res.responseBody,
      });
      loadWebhooks(); // Refresh deliveries count
    } catch (err: any) {
      setTestResult({
        id,
        success: false,
        statusCode: 500,
        durationMs: 0,
        responseBody: err.message,
      });
    } finally {
      setTestingWebhookId(null);
    }
  };

  const loadDeliveries = async (id: string) => {
    try {
      if (activeLogsWebhookId === id) {
        setActiveLogsWebhookId(null);
        return;
      }
      setActiveLogsWebhookId(id);
      setIsLoadingLogs(true);
      const data = await api.getWebhookDeliveries(id);
      setLogs(data);
    } catch (err) {
      console.error('Failed to load deliveries:', err);
    } finally {
      setIsLoadingLogs(false);
    }
  };

  const copySecret = (wh: Webhook) => {
    navigator.clipboard.writeText(wh.secret);
    setCopiedId(wh.id);
    setTimeout(() => setCopiedId(null), 2500);
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl max-w-4xl w-full border border-slate-200 overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-[#002B49] text-white">
          <div className="flex items-center space-x-3">
            <div className="w-8 h-8 rounded-lg bg-[#FFC820] text-[#002B49] flex items-center justify-center font-bold">
              <Radio className="w-4 h-4 stroke-[2.5]" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">DocuSign Connect (Webhooks)</h3>
              <p className="text-xs text-slate-300">
                Publish real-time cryptographic JSON event notifications to Salesforce, Zapier, HubSpot & ERP
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-white/10 text-slate-300 hover:text-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-6">
          {/* Top Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-bold text-slate-900">Configured Connect Endpoints</h4>
              <p className="text-xs text-slate-500">
                All payloads are signed with HMAC-SHA256 in the <code className="text-[#005CB9] bg-blue-50 px-1 py-0.5 rounded font-mono">X-DocsSign-Signature-SHA256</code> header
              </p>
            </div>
            <button
              onClick={() => setShowAddForm(!showAddForm)}
              className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-[#005CB9] hover:bg-[#004890] text-white text-xs font-bold transition-all shadow-sm self-start sm:self-auto"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{showAddForm ? 'Cancel' : 'Add Webhook'}</span>
            </button>
          </div>

          {/* Add Webhook Form */}
          {showAddForm && (
            <form onSubmit={handleCreate} className="p-5 bg-slate-50 border border-slate-200 rounded-xl space-y-4">
              <div className="border-b border-slate-200 pb-2 flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900">New DocuSign Connect Subscription</span>
                <span className="text-[11px] text-slate-400">Automatic HMAC-SHA256 generation</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Integration Name *</label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Salesforce Production Pipeline"
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white outline-none focus:ring-2 focus:ring-[#005CB9]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Target Endpoint URL *</label>
                  <input
                    type="url"
                    required
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="https://api.yourdomain.com/webhooks/docsign"
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white outline-none focus:ring-2 focus:ring-[#005CB9]"
                  />
                </div>
              </div>

              {/* Event Subscriptions Checkboxes */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-2">
                  Subscribed Trigger Events *
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {AVAILABLE_EVENTS.map((ev) => {
                    const isChecked = selectedEvents.includes(ev.id);
                    return (
                      <label
                        key={ev.id}
                        className={`p-2.5 rounded-lg border text-xs flex items-start space-x-2.5 cursor-pointer transition-all ${
                          isChecked
                            ? 'border-[#005CB9] bg-blue-50/60 text-slate-900'
                            : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedEvents((prev) => [...prev, ev.id]);
                            } else {
                              setSelectedEvents((prev) => prev.filter((id) => id !== ev.id));
                            }
                          }}
                          className="mt-0.5 rounded text-[#005CB9] focus:ring-[#005CB9]"
                        />
                        <div>
                          <div className="font-bold text-[11px]">{ev.label}</div>
                          <div className="text-[10px] text-slate-400 leading-tight mt-0.5">{ev.desc}</div>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="flex justify-end space-x-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setShowAddForm(false)}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-1.5 rounded-lg bg-[#005CB9] text-white text-xs font-bold hover:bg-[#004890] transition-colors"
                >
                  {isSubmitting ? 'Registering...' : 'Save & Activate Webhook'}
                </button>
              </div>
            </form>
          )}

          {/* Webhooks List */}
          {isLoading ? (
            <div className="py-12 text-center text-xs text-slate-400">Loading Connect webhooks...</div>
          ) : webhooks.length === 0 ? (
            <div className="py-12 text-center border-2 border-dashed border-slate-200 rounded-2xl space-y-2">
              <Radio className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-xs font-semibold text-slate-600">No webhooks registered</p>
              <p className="text-[11px] text-slate-400">
                Add an endpoint to receive real-time JSON payloads whenever envelopes are dispatched or completed.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {webhooks.map((wh) => (
                <div
                  key={wh.id}
                  className="rounded-xl border border-slate-200 bg-white overflow-hidden shadow-xs"
                >
                  <div className="p-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="flex items-center space-x-2">
                        <span
                          className={`w-2.5 h-2.5 rounded-full ${
                            wh.isActive === 1 ? 'bg-emerald-500' : 'bg-slate-300'
                          }`}
                        />
                        <h5 className="text-sm font-bold text-slate-900">{wh.name}</h5>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                          {wh.totalDeliveries || 0} deliveries
                        </span>
                      </div>

                      {/* Actions */}
                      <div className="flex items-center space-x-1.5 self-end sm:self-auto">
                        {/* Test Ping */}
                        <button
                          onClick={() => handleTestPing(wh.id)}
                          disabled={testingWebhookId === wh.id}
                          className="flex items-center space-x-1 px-2.5 py-1 rounded-lg border border-slate-200 hover:border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                        >
                          <Play className={`w-3 h-3 text-[#005CB9] ${testingWebhookId === wh.id ? 'animate-spin' : ''}`} />
                          <span>{testingWebhookId === wh.id ? 'Testing...' : 'Test Ping'}</span>
                        </button>

                        {/* Active toggle */}
                        <button
                          onClick={() => toggleStatus(wh)}
                          title={wh.isActive === 1 ? 'Pause Webhook' : 'Activate Webhook'}
                          className={`p-1.5 rounded-lg border transition-colors ${
                            wh.isActive === 1
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                              : 'border-slate-200 bg-slate-100 text-slate-500'
                          }`}
                        >
                          <Power className="w-3.5 h-3.5" />
                        </button>

                        {/* Delete */}
                        <button
                          onClick={() => handleDelete(wh.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* URL */}
                    <div className="text-xs font-mono text-slate-600 bg-slate-50 px-2.5 py-1.5 rounded-lg border border-slate-200 truncate flex items-center justify-between">
                      <span className="truncate">{wh.url}</span>
                    </div>

                    {/* Subscribed Events Tags */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[10px] font-semibold text-slate-400 mr-1">Events:</span>
                      {wh.events.map((ev) => (
                        <span
                          key={ev}
                          className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-blue-50 text-[#005CB9] border border-blue-200/50"
                        >
                          {ev}
                        </span>
                      ))}
                    </div>

                    {/* Secret & Delivery Logs Buttons */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs text-slate-500">
                      <div className="flex items-center space-x-2">
                        <span className="text-[11px] text-slate-400">HMAC Secret:</span>
                        <code className="text-[10px] font-mono text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded">
                          {wh.secret.slice(0, 10)}••••••••••
                        </code>
                        <button
                          onClick={() => copySecret(wh)}
                          className="text-[10px] text-[#005CB9] hover:underline flex items-center space-x-0.5"
                        >
                          {copiedId === wh.id ? (
                            <span className="text-emerald-600 font-bold">Copied!</span>
                          ) : (
                            <span>Copy</span>
                          )}
                        </button>
                      </div>

                      <button
                        onClick={() => loadDeliveries(wh.id)}
                        className="text-[11px] font-semibold text-slate-600 hover:text-slate-900 flex items-center space-x-1"
                      >
                        <Activity className="w-3.5 h-3.5 text-slate-400" />
                        <span>Delivery Logs</span>
                        {activeLogsWebhookId === wh.id ? (
                          <ChevronUp className="w-3 h-3" />
                        ) : (
                          <ChevronDown className="w-3 h-3" />
                        )}
                      </button>
                    </div>

                    {/* Test Ping Live Output Banner */}
                    {testResult && testResult.id === wh.id && (
                      <div
                        className={`p-3 rounded-xl border text-xs space-y-1 ${
                          testResult.success
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                            : 'bg-amber-50 border-amber-200 text-amber-900'
                        }`}
                      >
                        <div className="flex items-center justify-between font-bold">
                          <span>
                            Test Result: {testResult.success ? 'Handshake Successful (200 OK)' : `HTTP Status: ${testResult.statusCode}`}
                          </span>
                          <span className="text-[10px] font-mono">{testResult.durationMs}ms</span>
                        </div>
                        {testResult.responseBody && (
                          <pre className="text-[10px] bg-black/5 p-1.5 rounded overflow-x-auto font-mono">
                            {testResult.responseBody.slice(0, 200)}
                          </pre>
                        )}
                      </div>
                    )}

                    {/* Collapsible Delivery Logs */}
                    {activeLogsWebhookId === wh.id && (
                      <div className="pt-3 border-t border-slate-200 space-y-2">
                        <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block">
                          Recent Dispatched Logs (Last 20)
                        </span>

                        {isLoadingLogs ? (
                          <div className="text-center py-4 text-xs text-slate-400">Loading deliveries...</div>
                        ) : logs.length === 0 ? (
                          <div className="text-center py-4 text-xs text-slate-400 italic">
                            No events delivered to this endpoint yet.
                          </div>
                        ) : (
                          <div className="max-h-48 overflow-y-auto space-y-1.5 font-mono text-[11px]">
                            {logs.map((log) => (
                              <div
                                key={log.id}
                                className="p-2 rounded bg-slate-50 border border-slate-200 flex items-center justify-between text-xs"
                              >
                                <div className="flex items-center space-x-2 truncate">
                                  <span
                                    className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                      log.status === 'delivered'
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : 'bg-red-100 text-red-800'
                                    }`}
                                  >
                                    {log.statusCode || 500}
                                  </span>
                                  <span className="font-bold text-slate-800">{log.event}</span>
                                  <span className="text-[10px] text-slate-400 truncate">
                                    {log.createdAt}
                                  </span>
                                </div>
                                <span className="text-[10px] text-slate-500 shrink-0">
                                  {log.durationMs}ms
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
          <span>Enterprise Connect supports real-time webhooks with edge isolation.</span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg bg-slate-200 hover:bg-slate-300 text-slate-800 font-semibold transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
