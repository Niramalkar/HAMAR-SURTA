import React, { useEffect, useRef, useState } from 'react';
import { RotateCw, Check, X, SlidersHorizontal } from 'lucide-react';

interface PhotoEditorModalProps {
  file: File;
  onCancel: () => void;
  onSave: (editedBlob: Blob, previewUrl: string) => void;
}

type AspectOption = 'original' | '1:1' | '4:5' | '16:9';

export const PhotoEditorModal: React.FC<PhotoEditorModalProps> = ({ file, onCancel, onSave }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const [loaded, setLoaded] = useState(false);
  const [aspect, setAspect] = useState<AspectOption>('1:1');
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [saturate, setSaturate] = useState(105);
  const [offsetX, setOffsetX] = useState(0);
  const [offsetY, setOffsetY] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    const reader = new FileReader();
    reader.onload = () => {
      if (cancelled || typeof reader.result !== 'string') return;
      const img = new Image();
      img.onload = () => {
        if (cancelled) return;
        imgRef.current = img;
        setLoaded(true);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
    return () => {
      cancelled = true;
      if (reader.readyState === FileReader.LOADING) {
        reader.abort();
      }
    };
  }, [file]);

  useEffect(() => {
    if (!loaded || !imgRef.current || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = imgRef.current;
    let outW = 900;
    let outH = 900;

    if (aspect === '1:1') {
      outW = 900;
      outH = 900;
    } else if (aspect === '4:5') {
      outW = 800;
      outH = 1000;
    } else if (aspect === '16:9') {
      outW = 1280;
      outH = 720;
    } else {
      const ratio = img.width / img.height;
      outW = 1080;
      outH = Math.max(400, Math.round(1080 / ratio));
    }

    canvas.width = outW;
    canvas.height = outH;

    ctx.clearRect(0, 0, outW, outH);
    ctx.fillStyle = '#0f1115';
    ctx.fillRect(0, 0, outW, outH);

    ctx.save();
    ctx.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturate}%)`;
    ctx.translate(outW / 2 + offsetX * 3, outH / 2 + offsetY * 3);
    ctx.rotate((rotation * Math.PI) / 180);

    const isRotated90 = rotation % 180 !== 0;
    const effW = isRotated90 ? img.height : img.width;
    const effH = isRotated90 ? img.width : img.height;
    const baseScale = Math.max(outW / effW, outH / effH);
    const drawW = img.width * baseScale * zoom;
    const drawH = img.height * baseScale * zoom;

    ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();
  }, [loaded, aspect, zoom, rotation, brightness, contrast, saturate, offsetX, offsetY]);

  const handleApply = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const preview = URL.createObjectURL(blob);
        onSave(blob, preview);
      },
      'image/jpeg',
      0.9
    );
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-white dark:bg-[#171A21] border border-slate-200 dark:border-slate-800 rounded-3xl max-w-2xl w-full overflow-hidden shadow-xl flex flex-col max-h-[92vh]">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-[#D95D24]" />
            <h3 className="text-base font-semibold">फोटो क्रॉप और एडिट करें</h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="बंद करें"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          <div className="w-full bg-slate-950 rounded-2xl overflow-hidden flex items-center justify-center max-h-[340px]">
            <canvas ref={canvasRef} className="max-h-[340px] w-auto object-contain" />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
              {(['1:1', '4:5', '16:9', 'original'] as AspectOption[]).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setAspect(opt)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                    aspect === opt
                      ? 'bg-white dark:bg-[#171A21] text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {opt === 'original' ? 'मूल आकार' : opt}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setRotation((r) => (r + 90) % 360)}
              className="min-h-[40px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <RotateCw className="w-4 h-4" />
              90° घुमाएं
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
            <label className="space-y-1.5">
              <div className="flex justify-between">
                <span>ज़ूम (Zoom)</span>
                <span className="tabular-nums text-slate-500">{zoom.toFixed(1)}x</span>
              </div>
              <input
                type="range"
                min="1"
                max="2.5"
                step="0.05"
                value={zoom}
                onChange={(e) => setZoom(parseFloat(e.target.value))}
                className="w-full accent-[#D95D24]"
              />
            </label>

            <label className="space-y-1.5">
              <div className="flex justify-between">
                <span>रोशनी (Brightness)</span>
                <span className="tabular-nums text-slate-500">{brightness}%</span>
              </div>
              <input
                type="range"
                min="60"
                max="150"
                value={brightness}
                onChange={(e) => setBrightness(parseInt(e.target.value, 10))}
                className="w-full accent-[#D95D24]"
              />
            </label>

            <label className="space-y-1.5">
              <div className="flex justify-between">
                <span>कंट्रास्ट (Contrast)</span>
                <span className="tabular-nums text-slate-500">{contrast}%</span>
              </div>
              <input
                type="range"
                min="60"
                max="150"
                value={contrast}
                onChange={(e) => setContrast(parseInt(e.target.value, 10))}
                className="w-full accent-[#D95D24]"
              />
            </label>

            <label className="space-y-1.5">
              <div className="flex justify-between">
                <span>रंग गहराई (Warmth)</span>
                <span className="tabular-nums text-slate-500">{saturate}%</span>
              </div>
              <input
                type="range"
                min="50"
                max="160"
                value={saturate}
                onChange={(e) => setSaturate(parseInt(e.target.value, 10))}
                className="w-full accent-[#D95D24]"
              />
            </label>

            <label className="space-y-1.5">
              <div className="flex justify-between">
                <span>बाएं / दाएं स्थिति</span>
                <span className="tabular-nums text-slate-500">{offsetX}</span>
              </div>
              <input
                type="range"
                min="-80"
                max="80"
                value={offsetX}
                onChange={(e) => setOffsetX(parseInt(e.target.value, 10))}
                className="w-full accent-[#D95D24]"
              />
            </label>

            <label className="space-y-1.5">
              <div className="flex justify-between">
                <span>ऊपर / नीचे स्थिति</span>
                <span className="tabular-nums text-slate-500">{offsetY}</span>
              </div>
              <input
                type="range"
                min="-80"
                max="80"
                value={offsetY}
                onChange={(e) => setOffsetY(parseInt(e.target.value, 10))}
                className="w-full accent-[#D95D24]"
              />
            </label>
          </div>
        </div>

        <div className="px-5 py-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            रद्द करें
          </button>
          <button
            type="button"
            onClick={handleApply}
            className="min-h-[44px] px-5 py-2 rounded-xl bg-gradient-to-r from-[#D95D24] to-[#E87A2B] text-white text-sm font-semibold flex items-center gap-2 hover:opacity-95"
          >
            <Check className="w-4 h-4" />
            बदलाव लागू करें
          </button>
        </div>
      </div>
    </div>
  );
};
