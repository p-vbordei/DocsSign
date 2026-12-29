import React, { useState } from 'react';
import {
  FileText,
  Copy,
  Plus,
  Send,
  Sparkles,
  Users,
  ShieldCheck,
  Tag,
  ArrowRight,
} from 'lucide-react';
import { api } from '../api';
import type { TemplateModel } from '../types';

interface TemplatesViewProps {
  templates: TemplateModel[];
  onUseTemplate: (templateId: string) => void;
  onRefresh: () => void;
}

export const TemplatesView: React.FC<TemplatesViewProps> = ({
  templates,
  onUseTemplate,
  onRefresh,
}) => {
  const [activeCategory, setActiveCategory] = useState('All');
  const categories = ['All', 'Legal', 'Sales', 'HR'];

  const filtered =
    activeCategory === 'All'
      ? templates
      : templates.filter((t) => t.category.toLowerCase() === activeCategory.toLowerCase());

  return (
    <div className="space-y-6">
      
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Enterprise Template Library</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Standard reusable workflows with pre-configured signature tags, routing order, and role placeholders
          </p>
        </div>

        {/* Category Pills */}
        <div className="flex items-center space-x-1.5 bg-white p-1 rounded-xl border border-slate-200 shadow-xs">
          {categories.map((cat) => (
            <button
              key={cat}
              onClick={() => setActiveCategory(cat)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                activeCategory === cat
                  ? 'bg-[#002B49] text-white'
                  : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </div>

      {/* Template Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {filtered.map((tpl) => (
          <div
            key={tpl.id}
            className="bg-white rounded-2xl border border-slate-200 shadow-xs hover:shadow-md transition-all overflow-hidden flex flex-col justify-between group"
          >
            <div className="p-6 space-y-4">
              
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-blue-50 text-[#005CB9] border border-blue-200/60">
                  {tpl.category}
                </span>
                <span className="text-xs text-slate-400 flex items-center space-x-1">
                  <Users className="w-3.5 h-3.5" />
                  <span>{tpl.defaultRoles?.length || 2} Roles</span>
                </span>
              </div>

              <div>
                <h3 className="text-base font-bold text-slate-900 group-hover:text-[#005CB9] transition-colors">
                  {tpl.title}
                </h3>
                <p className="text-xs text-slate-500 leading-relaxed mt-1.5">
                  {tpl.description}
                </p>
              </div>

              {/* Roles & Pre-placed Fields Badges */}
              <div className="pt-2 border-t border-slate-100 space-y-2">
                <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                  Configured Roles:
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {tpl.defaultRoles?.map((r, i) => (
                    <span
                      key={i}
                      className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-xs font-medium"
                    >
                      {r.role}
                    </span>
                  ))}
                </div>

                <div className="text-[11px] text-slate-400 pt-1">
                  Document: <strong className="text-slate-600">{tpl.documentName}</strong>
                </div>
              </div>

            </div>

            {/* Bottom Action */}
            <div className="px-6 py-4 bg-slate-50/80 border-t border-slate-100 flex items-center justify-between">
              <span className="text-xs text-slate-400">
                Used <strong>{tpl.usageCount}</strong> times
              </span>

              <button
                onClick={() => onUseTemplate(tpl.id)}
                className="flex items-center space-x-1.5 px-4 py-2 rounded-xl bg-[#005CB9] hover:bg-[#004A94] text-white text-xs font-bold shadow-xs transition-transform transform active:scale-95"
              >
                <span>Use Template</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

          </div>
        ))}
      </div>

    </div>
  );
};
