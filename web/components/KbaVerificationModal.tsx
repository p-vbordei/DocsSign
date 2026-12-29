import React, { useState, useEffect } from 'react';
import {
  ShieldAlert,
  CheckCircle2,
  AlertCircle,
  Clock,
  Check,
  Building,
  Car,
  Home,
  HelpCircle,
} from 'lucide-react';
import { api } from '../api';

interface KbaVerificationModalProps {
  isOpen: boolean;
  token: string;
  recipientName: string;
  recipientEmail: string;
  onSuccess: () => void;
  onCancel: () => void;
}

export const KbaVerificationModal: React.FC<KbaVerificationModalProps> = ({
  isOpen,
  token,
  recipientName,
  recipientEmail,
  onSuccess,
  onCancel,
}) => {
  const [loading, setLoading] = useState(true);
  const [ssnLast4, setSsnLast4] = useState('8912');
  const [questions, setQuestions] = useState<{ id: string; prompt: string; options: string[] }[]>([]);
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, number>>({});
  const [timeLeft, setTimeLeft] = useState(120);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSuccess, setIsSuccess] = useState(false);

  useEffect(() => {
    if (isOpen) {
      loadQuestions();
    }
  }, [isOpen, token]);

  useEffect(() => {
    if (!isOpen || isSuccess || timeLeft <= 0) return;
    const timer = setInterval(() => {
      setTimeLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [isOpen, isSuccess, timeLeft]);

  const loadQuestions = async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await api.getKbaQuestions(token);
      setQuestions(res.questions);
      setSelectedAnswers({});
    } catch (err) {
      setError((err as Error).message || 'Failed to load security questions');
    } finally {
      setLoading(false);
    }
  };

  const handleSelectAnswer = (qId: string, optIndex: number) => {
    setSelectedAnswers((prev) => ({ ...prev, [qId]: optIndex }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ssnLast4.trim() || ssnLast4.trim().length < 4) {
      setError('Please provide at least 4 digits of your SSN or CNP.');
      return;
    }
    if (questions.length > 0 && Object.keys(selectedAnswers).length < questions.length) {
      setError('Please answer all security questions before proceeding.');
      return;
    }

    try {
      setSubmitting(true);
      setError(null);
      const res = await api.verifyKba(token, ssnLast4.trim(), selectedAnswers);
      if (res.success) {
        setIsSuccess(true);
        setTimeout(() => {
          onSuccess();
        }, 1400);
      }
    } catch (err) {
      setError((err as Error).message || 'Identity verification failed. Answers did not match credit bureau records.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  const minutes = Math.floor(timeLeft / 60);
  const seconds = timeLeft % 60;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl max-w-xl w-full border border-slate-200 overflow-hidden flex flex-col animate-in fade-in zoom-in-95 duration-200">
        
        {/* Header */}
        <div className="bg-[#002B49] px-6 py-4 text-white flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="w-9 h-9 rounded-xl bg-purple-600 text-white flex items-center justify-center font-bold shadow-xs">
              <ShieldAlert className="w-5 h-5 text-[#FFC820]" />
            </div>
            <div>
              <h3 className="text-base font-bold leading-tight">Knowledge-Based Authentication (KBA)</h3>
              <p className="text-xs text-slate-300">LexisNexis & Equifax Dynamic Credit Verification</p>
            </div>
          </div>
          <div className="flex items-center space-x-1.5 bg-black/30 px-3 py-1 rounded-full text-xs font-mono">
            <Clock className="w-3.5 h-3.5 text-[#FFC820]" />
            <span className={timeLeft < 30 ? 'text-red-400 font-bold' : 'text-slate-200'}>
              {minutes}:{seconds < 10 ? `0${seconds}` : seconds}
            </span>
          </div>
        </div>

        {/* Form Body */}
        <div className="p-6">
          {error && (
            <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-700 flex items-center space-x-2">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {isSuccess ? (
            <div className="py-8 text-center space-y-4">
              <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto shadow-inner">
                <CheckCircle2 className="w-10 h-10" />
              </div>
              <div>
                <h4 className="text-lg font-bold text-slate-900">Identity Confirmed via KBA</h4>
                <p className="text-xs text-slate-500 mt-1">
                  Public and credit record verification successful for <strong>{recipientName}</strong>.
                </p>
              </div>
              <p className="text-xs font-semibold text-emerald-700">Unlocking document ceremony...</p>
            </div>
          ) : loading ? (
            <div className="py-12 text-center space-y-3">
              <div className="w-10 h-10 border-4 border-[#005CB9] border-t-transparent rounded-full animate-spin mx-auto"></div>
              <p className="text-xs text-slate-500">Querying credit and public identity records...</p>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-6">
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">
                  Terminal 4 Digits of Government Identifier (CNP / SSN)
                </label>
                <input
                  type="text"
                  maxLength={6}
                  value={ssnLast4}
                  onChange={(e) => setSsnLast4(e.target.value)}
                  placeholder="e.g. 8912"
                  className="w-full text-sm font-mono tracking-widest p-2.5 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:ring-2 focus:ring-purple-600"
                  required
                />
                <p className="text-[11px] text-slate-400 mt-1">
                  Used exclusively to match public background records with <strong>{recipientEmail}</strong>.
                </p>
              </div>

              {/* Dynamic Questions */}
              <div className="space-y-4">
                {questions.map((q, idx) => (
                  <div key={q.id} className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
                    <div className="flex items-start space-x-2">
                      <span className="w-5 h-5 rounded-full bg-purple-100 text-purple-700 text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                        {idx + 1}
                      </span>
                      <p className="text-xs font-bold text-slate-800 leading-snug">{q.prompt}</p>
                    </div>

                    <div className="space-y-1.5 pl-7">
                      {q.options.map((opt, optIdx) => {
                        const isSelected = selectedAnswers[q.id] === optIdx;
                        return (
                          <label
                            key={optIdx}
                            onClick={() => handleSelectAnswer(q.id, optIdx)}
                            className={`flex items-center space-x-2.5 p-2 rounded-lg text-xs cursor-pointer border transition-all ${
                              isSelected
                                ? 'bg-purple-50/80 border-purple-300 text-purple-900 font-medium ring-1 ring-purple-200'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100/50'
                            }`}
                          >
                            <input
                              type="radio"
                              name={q.id}
                              checked={isSelected}
                              onChange={() => handleSelectAnswer(q.id, optIdx)}
                              className="text-purple-600 focus:ring-purple-500"
                            />
                            <span>{opt}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              {/* Submit & Cancel */}
              <div className="pt-2 flex justify-between items-center border-t border-slate-100">
                <button
                  type="button"
                  onClick={onCancel}
                  className="text-xs font-medium text-slate-500 hover:text-slate-800"
                >
                  Cancel and Exit
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-6 py-2.5 rounded-xl bg-purple-700 hover:bg-purple-800 text-white text-xs font-bold shadow-md transition-all flex items-center space-x-1.5"
                >
                  {submitting ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                      <span>Verifying Records...</span>
                    </>
                  ) : (
                    <>
                      <Check className="w-4 h-4 stroke-[2.5]" />
                      <span>Verify Identity</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          )}

        </div>

      </div>
    </div>
  );
};
