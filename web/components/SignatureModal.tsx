import React, { useState, useRef, useEffect } from 'react';
import { Pen, Type, Upload, RotateCcw, Check, X, Shield } from 'lucide-react';

interface SignatureModalProps {
  isOpen: boolean;
  onClose: () => void;
  signerName: string;
  onAdopt: (signatureDataUrl: string, initialsDataUrl: string) => void;
}

export const SignatureModal: React.FC<SignatureModalProps> = ({
  isOpen,
  onClose,
  signerName,
  onAdopt,
}) => {
  const [activeTab, setActiveTab] = useState<'type' | 'draw' | 'upload'>('type');
  const [name, setName] = useState(signerName || 'Vlad Bordei');
  const [initials, setInitials] = useState(
    signerName
      ? signerName
          .split(' ')
          .map((n) => n[0])
          .join('')
          .toUpperCase()
      : 'VB'
  );
  const [selectedStyleIndex, setSelectedStyleIndex] = useState(0);

  // Canvas drawing state
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [hasDrawn, setHasDrawn] = useState(false);
  const [penColor, setPenColor] = useState('#002B49'); // Navy

  useEffect(() => {
    setName(signerName || 'Vlad Bordei');
    setInitials(
      signerName
        ? signerName
            .split(' ')
            .map((n) => n[0])
            .join('')
            .toUpperCase()
        : 'VB'
    );
  }, [signerName]);

  // Init canvas
  useEffect(() => {
    if (activeTab === 'draw' && canvasRef.current) {
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.strokeStyle = penColor;
        ctx.lineWidth = 2.5;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
      }
    }
  }, [activeTab, penColor]);

  if (!isOpen) return null;

  const fontStyles = [
    { name: 'Style 1 (Caveat Modern)', font: 'font-["Caveat"]', previewClass: 'font-["Caveat"] text-4xl font-bold' },
    { name: 'Style 2 (Classic Elegance)', font: 'font-["Great_Vibes"]', previewClass: 'font-["Great_Vibes"] text-4xl' },
    { name: 'Style 3 (Executive Slant)', font: 'italic font-serif', previewClass: 'italic font-serif text-3xl font-semibold' },
    { name: 'Style 4 (Clean Script)', font: 'font-mono italic', previewClass: 'font-mono italic text-2xl font-bold' },
  ];

  const startDrawing = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    setIsDrawing(true);
    setHasDrawn(true);

    const rect = canvas.getBoundingClientRect();
    const x = 'touches' in e ? e.touches[0].clientX - rect.left : e.clientX - rect.left;
    const y = 'touches' in e ? e.touches[0].clientY - rect.top : e.clientY - rect.top;

    ctx.beginPath();
    ctx.moveTo(x, y);
  };

  const draw = (e: React.MouseEvent<HTMLCanvasElement> | React.TouchEvent<HTMLCanvasElement>) => {
    if (!isDrawing || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = canvas.getBoundingClientRect();
    const x = 'touches' in e ? e.touches[0].clientX - rect.left : e.clientX - rect.left;
    const y = 'touches' in e ? e.touches[0].clientY - rect.top : e.clientY - rect.top;

    ctx.lineTo(x, y);
    ctx.stroke();
  };

  const stopDrawing = () => {
    setIsDrawing(false);
  };

  const clearCanvas = () => {
    if (!canvasRef.current) return;
    const ctx = canvasRef.current.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    setHasDrawn(false);
  };

  const handleAdopt = () => {
    if (activeTab === 'draw' && canvasRef.current && hasDrawn) {
      const dataUrl = canvasRef.current.toDataURL('image/png');
      onAdopt(dataUrl, initials);
    } else {
      // Generate styled PNG canvas for typed signature
      const offscreen = document.createElement('canvas');
      offscreen.width = 320;
      offscreen.height = 100;
      const ctx = offscreen.getContext('2d');
      if (ctx) {
        ctx.fillStyle = penColor;
        ctx.font = selectedStyleIndex === 1 ? '48px "Great Vibes", cursive' : '44px "Caveat", cursive, sans-serif';
        ctx.fillText(name, 20, 65);
        const dataUrl = offscreen.toDataURL('image/png');
        onAdopt(dataUrl, initials);
      } else {
        onAdopt(name, initials);
      }
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl shadow-2xl max-w-2xl w-full border border-slate-200 overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        
        {/* Modal Header */}
        <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
          <div>
            <h3 className="text-lg font-bold text-slate-900">Adopt Your Signature</h3>
            <p className="text-xs text-slate-500">Confirm your legal name, initials, and signature style</p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-slate-200 text-slate-500 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Name / Initials Inputs */}
        <div className="p-6 space-y-5">
          <div className="grid grid-cols-3 gap-4">
            <div className="col-span-2">
              <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1">
                Full Legal Name
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setInitials(
                    e.target.value
                      .split(' ')
                      .map((n) => n[0])
                      .join('')
                      .toUpperCase()
                  );
                }}
                className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm font-medium focus:ring-2 focus:ring-[#005CB9] focus:border-[#005CB9] outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 uppercase tracking-wider mb-1">
                Initials
              </label>
              <input
                type="text"
                value={initials}
                onChange={(e) => setInitials(e.target.value.toUpperCase())}
                className="w-full px-3.5 py-2 rounded-lg border border-slate-300 text-sm font-medium uppercase focus:ring-2 focus:ring-[#005CB9] focus:border-[#005CB9] outline-none"
              />
            </div>
          </div>

          {/* Mode Tabs: Select Style vs Draw */}
          <div className="flex border-b border-slate-200">
            <button
              onClick={() => setActiveTab('type')}
              className={`pb-2.5 px-4 text-sm font-semibold flex items-center space-x-2 border-b-2 transition-colors ${
                activeTab === 'type'
                  ? 'border-[#005CB9] text-[#005CB9]'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Type className="w-4 h-4" />
              <span>Select Style</span>
            </button>
            <button
              onClick={() => setActiveTab('draw')}
              className={`pb-2.5 px-4 text-sm font-semibold flex items-center space-x-2 border-b-2 transition-colors ${
                activeTab === 'draw'
                  ? 'border-[#005CB9] text-[#005CB9]'
                  : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              <Pen className="w-4 h-4" />
              <span>Draw</span>
            </button>
          </div>

          {/* TAB 1: Select Style */}
          {activeTab === 'type' && (
            <div className="space-y-3">
              <div className="text-xs text-slate-500">Choose from authentic cursive handwritings:</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {fontStyles.map((style, idx) => (
                  <div
                    key={idx}
                    onClick={() => setSelectedStyleIndex(idx)}
                    className={`p-4 rounded-xl border-2 cursor-pointer transition-all flex flex-col justify-between ${
                      selectedStyleIndex === idx
                        ? 'border-[#005CB9] bg-blue-50/40 shadow-xs'
                        : 'border-slate-200 hover:border-slate-300 bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs text-slate-400 mb-2">
                      <span>{style.name}</span>
                      {selectedStyleIndex === idx && (
                        <span className="w-4 h-4 rounded-full bg-[#005CB9] text-white flex items-center justify-center">
                          <Check className="w-2.5 h-2.5 stroke-[3]" />
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between min-h-[50px]">
                      <div className={`${style.previewClass} text-[#002B49]`}>
                        {name || 'Your Signature'}
                      </div>
                      <div className={`${style.previewClass} text-slate-500 text-xl border-l pl-3 border-slate-200`}>
                        {initials}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 2: Draw on HTML5 Canvas */}
          {activeTab === 'draw' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-500">Draw your signature with mouse or touch:</span>
                <div className="flex items-center space-x-2">
                  <span className="text-xs text-slate-400">Ink:</span>
                  <button
                    onClick={() => setPenColor('#002B49')}
                    className={`w-5 h-5 rounded-full bg-[#002B49] ${penColor === '#002B49' ? 'ring-2 ring-offset-1 ring-blue-500' : ''}`}
                  />
                  <button
                    onClick={() => setPenColor('#0F172A')}
                    className={`w-5 h-5 rounded-full bg-slate-900 ${penColor === '#0F172A' ? 'ring-2 ring-offset-1 ring-blue-500' : ''}`}
                  />
                  <button
                    onClick={clearCanvas}
                    className="flex items-center space-x-1 text-xs text-slate-500 hover:text-red-600 pl-2 transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Clear</span>
                  </button>
                </div>
              </div>

              <div className="border-2 border-dashed border-slate-300 rounded-xl bg-slate-50/50 overflow-hidden relative">
                <canvas
                  ref={canvasRef}
                  width={580}
                  height={150}
                  onMouseDown={startDrawing}
                  onMouseMove={draw}
                  onMouseUp={stopDrawing}
                  onMouseLeave={stopDrawing}
                  onTouchStart={startDrawing}
                  onTouchMove={draw}
                  onTouchEnd={stopDrawing}
                  className="w-full h-[150px] cursor-crosshair touch-none"
                />
                {!hasDrawn && (
                  <div className="absolute inset-0 flex items-center justify-center pointer-events-none text-slate-400 text-sm font-medium">
                    Sign here with cursor or touch
                  </div>
                )}
                {/* Guide line */}
                <div className="absolute bottom-6 left-8 right-8 border-b border-slate-200 pointer-events-none"></div>
                <div className="absolute bottom-1 right-3 text-[10px] text-slate-400 font-mono pointer-events-none">
                  DocsSign Edge Verified
                </div>
              </div>
            </div>
          )}

          {/* Legal Consent Notice */}
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200/80 flex items-start space-x-2.5 text-xs text-slate-500 leading-relaxed">
            <Shield className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <p>
              By clicking <span className="font-semibold text-slate-700">Adopt and Sign</span>, I agree that the signature and initials will be the electronic representation of my signature and initials for all purposes when I use them on documents, including legally binding contracts - pursuant to ESIGN Act and eIDAS.
            </p>
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end space-x-3">
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-lg text-sm font-medium text-slate-600 hover:bg-slate-200 transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={handleAdopt}
            className="px-6 py-2 rounded-lg text-sm font-bold text-[#002B49] bg-[#FFC820] hover:bg-[#E5B20D] shadow-sm transition-all transform active:scale-95"
          >
            Adopt and Sign
          </button>
        </div>

      </div>
    </div>
  );
};
