import React, { useState, useEffect, useRef } from 'react';
import {
  PenTool,
  Type,
  Eraser,
  Check,
  X,
  ShieldCheck,
  Star,
  Plus,
} from 'lucide-react';
import { api } from '../api';
import type { User, UserSignature } from '../types';

interface SignaturesProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: User | null;
}

export const SignaturesProfileModal: React.FC<SignaturesProfileModalProps> = ({
  isOpen,
  onClose,
  currentUser,
}) => {
  const [loading, setLoading] = useState(false);
  const [savedSignatures, setSavedSignatures] = useState<UserSignature[]>([]);
  const [mode, setMode] = useState<'type' | 'draw'>('type');
  const [selectedFont, setSelectedFont] = useState('Caveat');
  const [typedName, setTypedName] = useState(currentUser?.name || 'Vlad Bordei');
  const [typedInitials, setTypedInitials] = useState('VB');
  const [isSaving, setIsSaving] = useState(false);

  // Drawing Canvas Refs
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawing = useRef(false);
  const [hasDrawn, setHasDrawn] = useState(false);

  useEffect(() => {
    if (isOpen) {
      if (currentUser?.name) {
        setTypedName(currentUser.name);
        const parts = currentUser.name.split(' ');
        setTypedInitials(parts.map((p) => p[0]).join('').toUpperCase());
      }
      loadSignatures();
    }
  }, [isOpen, currentUser]);

  const loadSignatures = async () => {
    try {
      setLoading(true);
      const data = await api.getSignatures();
      setSavedSignatures(data);
    } catch (err) {
      console.error('Failed to load user signatures:', err);
    } finally {
      setLoading(false);
    }
  };

  // Drawing Canvas Listeners
  const startDrawing = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    isDrawing.current = true;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const x = 'touches' in e ? e.touches[0].clientX - rect.left : e.clientX - rect.left;
    const y = 'touches' in e ? e.touches[0].clientY - rect.top : e.clientY - rect.top;

    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const draw = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (!isDrawing.current) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const x = 'touches' in e ? e.touches[0].clientX - rect.left : e.clientX - rect.left;
    const y = 'touches' in e ? e.touches[0].clientY - rect.top : e.clientY - rect.top;

    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#002B49';
    ctx.lineTo(x, y);
    ctx.stroke();
    setHasDrawn(true);
  };

  const stopDrawing = () => {
    isDrawing.current = false;
  };

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasDrawn(false);
  };

  const handleSaveSignature = async () => {
    try {
      setIsSaving(true);
      let signatureDataUrl = '';

      if (mode === 'draw') {
        const canvas = canvasRef.current;
        if (!canvas || !hasDrawn) {
          alert('Please draw your signature before saving.');
          return;
        }
        signatureDataUrl = canvas.toDataURL('image/png');
      } else {
        // Create an offscreen canvas to render typed cursive
        const offCanvas = document.createElement('canvas');
        offCanvas.width = 400;
        offCanvas.height = 100;
        const offCtx = offCanvas.getContext('2d');
        if (offCtx) {
          offCtx.font = `italic 42px "${selectedFont}", cursive`;
          offCtx.fillStyle = '#002B49';
          offCtx.textBaseline = 'middle';
          offCtx.fillText(typedName, 20, 50);
          signatureDataUrl = offCanvas.toDataURL('image/png');
        } else {
          signatureDataUrl = typedName;
        }
      }

      await api.saveSignature({
        type: mode,
        signatureData: signatureDataUrl,
        initialsData: typedInitials,
        fontFamily: mode === 'type' ? selectedFont : undefined,
      });

      await loadSignatures();
      alert('Signature adopted and saved to your Cloudflare Edge profile!');
    } catch (err) {
      alert('Error saving signature: ' + (err as Error).message);
    } finally {
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
        
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-[#002B49] text-white">
          <div className="flex items-center space-x-3">
            <div className="w-8 h-8 rounded-lg bg-[#FFC820] text-[#002B49] flex items-center justify-center font-bold">
              <PenTool className="w-4 h-4 stroke-[2.5]" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white">My Signatures & Initials</h3>
              <p className="text-xs text-slate-300">DocuSign Edge Stored Credentials</p>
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
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          
          {/* Saved Signatures List */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
              Existing Saved Signatures
            </h4>
            {loading ? (
              <div className="py-4 text-center text-xs text-slate-400">Loading stored profiles...</div>
            ) : savedSignatures.length === 0 ? (
              <div className="p-4 rounded-xl border border-dashed border-slate-300 text-center text-xs text-slate-500">
                No signatures saved yet. Adopt one below.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {savedSignatures.map((sig) => (
                  <div
                    key={sig.id}
                    className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/60 flex items-center justify-between"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center space-x-1.5 text-xs text-slate-500">
                        <span className="capitalize font-semibold text-slate-700">{sig.type}</span>
                        {sig.isDefault === 1 && (
                          <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 font-bold flex items-center space-x-0.5">
                            <Star className="w-2.5 h-2.5 fill-amber-500 text-amber-500" />
                            <span>Default</span>
                          </span>
                        )}
                      </div>
                      <div className="h-10 flex items-center">
                        {sig.signatureData.startsWith('data:image') ? (
                          <img src={sig.signatureData} alt="Signature" className="max-h-8 object-contain" />
                        ) : (
                          <span className="font-signature text-xl text-[#002B49]">{sig.signatureData}</span>
                        )}
                      </div>
                    </div>
                    {sig.initialsData && (
                      <div className="px-2 py-1 bg-white border border-slate-200 rounded text-xs font-bold text-slate-600 font-mono">
                        {sig.initialsData}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Adopt New Signature Section */}
          <div className="border-t border-slate-200 pt-5 space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                Adopt New Signature
              </h4>
              
              {/* Type vs Draw Switcher */}
              <div className="flex items-center space-x-1 bg-slate-100 p-1 rounded-lg">
                <button
                  onClick={() => setMode('type')}
                  className={`flex items-center space-x-1.5 px-3 py-1 rounded text-xs font-bold transition-colors ${
                    mode === 'type' ? 'bg-white text-[#002B49] shadow-xs' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Type className="w-3.5 h-3.5" />
                  <span>Choose Style</span>
                </button>
                <button
                  onClick={() => setMode('draw')}
                  className={`flex items-center space-x-1.5 px-3 py-1 rounded text-xs font-bold transition-colors ${
                    mode === 'draw' ? 'bg-white text-[#002B49] shadow-xs' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <PenTool className="w-3.5 h-3.5" />
                  <span>Draw</span>
                </button>
              </div>
            </div>

            {/* Inputs: Full Name & Initials */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Full Legal Name</label>
                <input
                  type="text"
                  value={typedName}
                  onChange={(e) => setTypedName(e.target.value)}
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 outline-none focus:ring-2 focus:ring-[#005CB9]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-500 mb-1">Initials</label>
                <input
                  type="text"
                  maxLength={5}
                  value={typedInitials}
                  onChange={(e) => setTypedInitials(e.target.value.toUpperCase())}
                  className="w-full text-xs border border-slate-300 rounded-lg px-3 py-2 uppercase font-mono outline-none focus:ring-2 focus:ring-[#005CB9]"
                />
              </div>
            </div>

            {/* TYPE MODE: Font Style Selector */}
            {mode === 'type' && (
              <div className="space-y-3">
                <span className="text-[11px] font-semibold text-slate-500 block">Select Font Style:</span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {[
                    { name: 'Caveat', label: 'Modern Script' },
                    { name: 'Great Vibes', label: 'Classic Formal' },
                    { name: 'Playfair Display', label: 'Executive Serif' },
                    { name: 'Dancing Script', label: 'Casual Flow' },
                  ].map((font) => (
                    <div
                      key={font.name}
                      onClick={() => setSelectedFont(font.name)}
                      className={`p-3 rounded-xl border cursor-pointer transition-all ${
                        selectedFont === font.name
                          ? 'border-[#005CB9] bg-blue-50/50 ring-2 ring-[#005CB9]/20'
                          : 'border-slate-200 hover:border-slate-300 bg-white'
                      }`}
                    >
                      <div className="text-[10px] text-slate-400">{font.label}</div>
                      <div
                        style={{ fontFamily: font.name }}
                        className="text-2xl text-[#002B49] truncate py-1"
                      >
                        {typedName || 'Your Name'}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* DRAW MODE: Canvas Pad */}
            {mode === 'draw' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-500">
                  <span>Draw with mouse, stylus, or fingertip:</span>
                  <button
                    onClick={clearCanvas}
                    className="flex items-center space-x-1 text-slate-500 hover:text-red-600 transition-colors"
                  >
                    <Eraser className="w-3.5 h-3.5" />
                    <span>Clear</span>
                  </button>
                </div>
                <div className="border-2 border-dashed border-slate-300 rounded-xl overflow-hidden bg-slate-50">
                  <canvas
                    ref={canvasRef}
                    width={560}
                    height={140}
                    onMouseDown={startDrawing}
                    onMouseMove={draw}
                    onMouseUp={stopDrawing}
                    onMouseLeave={stopDrawing}
                    onTouchStart={startDrawing}
                    onTouchMove={draw}
                    onTouchEnd={stopDrawing}
                    className="w-full h-[140px] cursor-crosshair"
                  />
                </div>
              </div>
            )}

            {/* Legal ESIGN Banner */}
            <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200 flex items-start space-x-2 text-xs text-blue-900 leading-relaxed">
              <ShieldCheck className="w-4 h-4 text-[#005CB9] shrink-0 mt-0.5" />
              <span>
                By selecting <strong>Adopt and Save</strong>, you agree that your electronic signature and initials will be the legally binding equivalent of your handwritten signature under the ESIGN Act and eIDAS Regulation.
              </span>
            </div>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end space-x-3">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-200 transition-colors"
          >
            Cancel
          </button>

          <button
            onClick={handleSaveSignature}
            disabled={isSaving}
            className="px-6 py-2 rounded-lg text-xs font-bold text-[#002B49] bg-[#FFC820] hover:bg-[#E5B20D] shadow-sm transition-all transform active:scale-95 flex items-center space-x-1.5"
          >
            <Check className="w-4 h-4 stroke-[3]" />
            <span>{isSaving ? 'Saving...' : 'Adopt and Save'}</span>
          </button>
        </div>

      </div>
    </div>
  );
};
