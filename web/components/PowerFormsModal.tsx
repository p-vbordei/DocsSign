import React, { useState, useEffect } from 'react';
import {
  FileCode,
  Plus,
  X,
  ExternalLink,
  Copy,
  Check,
  Power,
  Users,
  Calendar,
  Layers,
  Sparkles,
  ChevronRight,
  FileText,
  AlertCircle,
} from 'lucide-react';
import { api } from '../api';
import type { PowerForm, TemplateModel } from '../types';

interface PowerFormsModalProps {
  isOpen: boolean;
  onClose: () => void;
  templates: TemplateModel[];
  onOpenPublicForm: (powerformId: string) => void;
}

export const PowerFormsModal: React.FC<PowerFormsModalProps> = ({
  isOpen,
  onClose,
  templates,
  onOpenPublicForm,
}) => {
  const [powerforms, setPowerforms] = useState<PowerForm[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // New PowerForm Form State
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [maxResponses, setMaxResponses] = useState<string>('');
  const [instructions, setInstructions] = useState(
    'Please review the agreement and fill in the required fields to execute your document online.'
  );
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      loadPowerforms();
      if (templates.length > 0 && !selectedTemplateId) {
        setSelectedTemplateId(templates[0].id);
      }
    }
  }, [isOpen, templates]);

  const loadPowerforms = async () => {
    try {
      setIsLoading(true);
      const data = await api.getPowerForms();
      setPowerforms(data);
    } catch (err) {
      console.error('Failed to load powerforms:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !selectedTemplateId) return;

    try {
      setIsSubmitting(true);
      await api.createPowerForm({
        title: title.trim(),
        description: description.trim() || undefined,
        templateId: selectedTemplateId,
        maxResponses: maxResponses ? parseInt(maxResponses) : null,
        instructions: instructions.trim() || undefined,
      });

      setTitle('');
      setDescription('');
      setMaxResponses('');
      setShowCreateForm(false);
      await loadPowerforms();
    } catch (err: any) {
      alert('Failed to create PowerForm: ' + err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const toggleStatus = async (pf: PowerForm) => {
    try {
      const newStatus = pf.isActive === 1 ? 0 : 1;
      await api.updatePowerForm(pf.id, { isActive: newStatus });
      setPowerforms((prev) =>
        prev.map((item) => (item.id === pf.id ? { ...item, isActive: newStatus } : item))
      );
    } catch (err: any) {
      alert('Failed to update status: ' + err.message);
    }
  };

  const copyLink = (pf: PowerForm) => {
    const fullUrl = `${window.location.origin}${pf.publicUrl}`;
    navigator.clipboard.writeText(fullUrl);
    setCopiedId(pf.id);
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
              <FileCode className="w-4 h-4 stroke-[2.5]" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">DocuSign PowerForms</h3>
              <p className="text-xs text-slate-300">
                Self-service on-demand public signing URLs embedded on your website or shared via link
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

        {/* Content */}
        <div className="p-6 overflow-y-auto flex-1 space-y-6">
          {/* Header Action Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h4 className="text-sm font-bold text-slate-900">Active Public Signing Links</h4>
              <p className="text-xs text-slate-500">
                Visitors can open these links and sign agreements immediately without prior email dispatch
              </p>
            </div>
            <button
              onClick={() => setShowCreateForm(!showCreateForm)}
              className="inline-flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-[#005CB9] hover:bg-[#004890] text-white text-xs font-bold transition-all shadow-sm self-start sm:self-auto"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{showCreateForm ? 'Cancel Creation' : 'Create PowerForm'}</span>
            </button>
          </div>

          {/* Creation Drawer / Form */}
          {showCreateForm && (
            <form onSubmit={handleCreate} className="p-5 bg-slate-50 border border-slate-200 rounded-xl space-y-4">
              <div className="flex items-center justify-between border-b border-slate-200 pb-2.5">
                <span className="text-xs font-bold text-slate-900 flex items-center space-x-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[#005CB9]" />
                  <span>New Self-Service PowerForm</span>
                </span>
                <span className="text-[11px] text-slate-400">Generates instant public URL</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">PowerForm Title *</label>
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Visitor NDA Registration"
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white outline-none focus:ring-2 focus:ring-[#005CB9]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Source Template *</label>
                  <select
                    value={selectedTemplateId}
                    onChange={(e) => setSelectedTemplateId(e.target.value)}
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white outline-none focus:ring-2 focus:ring-[#005CB9]"
                  >
                    {templates.map((tpl) => (
                      <option key={tpl.id} value={tpl.id}>
                        {tpl.title} ({tpl.category})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Brief Description</label>
                  <input
                    type="text"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="e.g. Public registration agreement for vendor visits"
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white outline-none focus:ring-2 focus:ring-[#005CB9]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Max Submissions Cap (Optional)
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={maxResponses}
                    onChange={(e) => setMaxResponses(e.target.value)}
                    placeholder="Unlimited if left empty"
                    className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white outline-none focus:ring-2 focus:ring-[#005CB9]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Signer Greeting & Instructions
                </label>
                <textarea
                  rows={2}
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 bg-white outline-none focus:ring-2 focus:ring-[#005CB9]"
                />
              </div>

              <div className="flex justify-end space-x-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateForm(false)}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-200"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-4 py-1.5 rounded-lg bg-[#005CB9] text-white text-xs font-bold hover:bg-[#004890] transition-colors"
                >
                  {isSubmitting ? 'Generating...' : 'Publish PowerForm'}
                </button>
              </div>
            </form>
          )}

          {/* List of PowerForms */}
          {isLoading ? (
            <div className="py-12 text-center text-xs text-slate-400">Loading PowerForms...</div>
          ) : powerforms.length === 0 ? (
            <div className="py-12 text-center border-2 border-dashed border-slate-200 rounded-2xl space-y-2">
              <FileCode className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-xs font-semibold text-slate-600">No PowerForms published yet</p>
              <p className="text-[11px] text-slate-400">
                Create your first PowerForm from an existing template to accept public on-demand signatures.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {powerforms.map((pf) => (
                <div
                  key={pf.id}
                  className="p-4 rounded-xl border border-slate-200 hover:border-slate-300 bg-white transition-all shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="space-y-1.5 flex-1 min-w-0">
                    <div className="flex items-center space-x-2">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          pf.isActive === 1 ? 'bg-emerald-500 animate-pulse' : 'bg-slate-300'
                        }`}
                      />
                      <h5 className="text-sm font-bold text-slate-900 truncate">{pf.title}</h5>
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-blue-50 text-[#005CB9]">
                        {pf.templateCategory || 'General'}
                      </span>
                    </div>

                    <p className="text-xs text-slate-500 line-clamp-1">
                      {pf.description || pf.instructions || 'Self-service on-demand signing link'}
                    </p>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-400">
                      <span className="flex items-center space-x-1">
                        <Layers className="w-3 h-3" />
                        <span>Template: {pf.templateTitle || 'Base Document'}</span>
                      </span>
                      <span className="flex items-center space-x-1">
                        <Users className="w-3 h-3 text-emerald-600" />
                        <span>
                          <strong>{pf.responsesCount}</strong> completed signatures
                          {pf.maxResponses ? ` / ${pf.maxResponses} max` : ''}
                        </span>
                      </span>
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center space-x-2 shrink-0">
                    {/* Active/Pause Toggle */}
                    <button
                      onClick={() => toggleStatus(pf)}
                      title={pf.isActive === 1 ? 'Pause PowerForm' : 'Activate PowerForm'}
                      className={`p-2 rounded-lg text-xs font-semibold border transition-colors ${
                        pf.isActive === 1
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                          : 'border-slate-200 bg-slate-100 text-slate-500 hover:bg-slate-200'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                    </button>

                    {/* Copy Link Button */}
                    <button
                      onClick={() => copyLink(pf)}
                      className="flex items-center space-x-1.5 px-3 py-1.5 rounded-lg border border-slate-200 hover:border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                    >
                      {copiedId === pf.id ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          <span className="text-emerald-700 font-bold">Copied!</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5 text-slate-400" />
                          <span>Copy Link</span>
                        </>
                      )}
                    </button>

                    {/* Open / Test Button */}
                    <button
                      onClick={() => onOpenPublicForm(pf.id)}
                      className="flex items-center space-x-1 px-3 py-1.5 rounded-lg bg-[#005CB9] hover:bg-[#004890] text-white text-xs font-bold transition-colors shadow-xs"
                    >
                      <span>Open Form</span>
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
          <span>PowerForms links are secure, public and require no recipient pre-dispatch.</span>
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
