import React, { useEffect, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Eraser,
  Maximize2,
  Minimize2,
  Palette,
  PenTool,
  RotateCcw,
  Send,
  Smile,
  Sparkles,
  Trash2,
  Type,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import { formatBytes } from '../services/api';
import { backgroundUploadManager } from '../services/backgroundUploadManager';
import { validateMediaFileForType } from '../utils/mediaValidation';
import {
  STORY_BG_PRESETS,
  STORY_BRUSH_COLORS,
  STORY_FILTERS,
  STORY_FONTS,
  STORY_STICKER_PRESETS,
  STORY_TEXT_COLORS,
  type StoryAlign,
  type StoryDrawStroke,
  type StoryFilterId,
  type StoryFitMode,
  type StoryFontId,
  type StoryStickerLayer,
  getStoryBgCss,
  getStoryFilterCss,
  getStoryFontMeta,
  renderStoryToJpegBlob,
} from '../utils/storyEngine';
import { FIELD_LIMITS, type UserPublic } from '../types';

interface StoryCreatorModalProps {
  profile: UserPublic;
  onClose: () => void;
  onPublished: () => void;
}

type ToolTab = 'bg' | 'filter' | 'text' | 'sticker' | 'draw' | 'frame';

export const StoryCreatorModal: React.FC<StoryCreatorModalProps> = ({
  profile,
  onClose,
  onPublished,
}) => {
  const [mode, setMode] = useState<'media' | 'text'>('media');
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [mediaKind, setMediaKind] = useState<'photo' | 'video'>('photo');
  const [previewUrl, setPreviewUrl] = useState('');
  const [loadedImgEl, setLoadedImgEl] = useState<HTMLImageElement | null>(null);

  const [bgPresetId, setBgPresetId] = useState(STORY_BG_PRESETS[0].id);
  const [customBgColor, setCustomBgColor] = useState('');
  const [filter, setFilter] = useState<StoryFilterId>('normal');
  const [fitMode, setFitMode] = useState<StoryFitMode>('cover');
  const [zoom, setZoom] = useState(1);
  const [offsetX, setOffsetX] = useState(0);
  const [offsetY, setOffsetY] = useState(0);

  const [overlayText, setOverlayText] = useState('');
  const [textColor, setTextColor] = useState('#FFFFFF');
  const [textAlign, setTextAlign] = useState<StoryAlign>('center');
  const [textFont, setTextFont] = useState<StoryFontId>('hindi');
  const [textY, setTextY] = useState(0.5);
  const [caption, setCaption] = useState('');

  const [stickers, setStickers] = useState<StoryStickerLayer[]>([]);
  const [draggingStickerId, setDraggingStickerId] = useState<string | null>(null);

  const [strokes, setStrokes] = useState<StoryDrawStroke[]>([]);
  const [brushColor, setBrushColor] = useState(STORY_BRUSH_COLORS[0]);
  const [drawMode, setDrawMode] = useState(false);
  const isDrawingRef = useRef(false);

  const [activeTool, setActiveTool] = useState<ToolTab>('bg');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const stageRef = useRef<HTMLDivElement>(null);
  const drawCanvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Clean up local preview blob only when replaced or unmounted without handing off
  const handedOffRef = useRef(false);
  useEffect(() => {
    return () => {
      if (!handedOffRef.current && previewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  // Repaint live drawing canvas overlay whenever strokes change
  useEffect(() => {
    const canvas = drawCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const stroke of strokes) {
      if (stroke.points.length < 2) continue;
      ctx.beginPath();
      ctx.strokeStyle = stroke.color;
      ctx.lineWidth = Math.max(3, stroke.width * canvas.width);
      ctx.moveTo(stroke.points[0].x * canvas.width, stroke.points[0].y * canvas.height);
      for (let i = 1; i < stroke.points.length; i += 1) {
        ctx.lineTo(stroke.points[i].x * canvas.width, stroke.points[i].y * canvas.height);
      }
      ctx.stroke();
    }
  }, [strokes]);

  const handleSelectFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    const check = validateMediaFileForType('story_media', f);
    if (!check.ok) {
      setError(check.error);
      return;
    }
    setError('');
    if (previewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(previewUrl);
    }
    const nextUrl = URL.createObjectURL(f);
    setMediaFile(f);
    setMediaKind(check.detectedKind === 'video' ? 'video' : 'photo');
    setPreviewUrl(nextUrl);
    setLoadedImgEl(null);
    setMode('media');
    setZoom(1);
    setOffsetX(0);
    setOffsetY(0);
    setFitMode('cover');
    setTextY(0.72);
    setActiveTool('filter');

    if (check.detectedKind === 'photo') {
      const img = new Image();
      img.onload = () => setLoadedImgEl(img);
      img.src = nextUrl;
    }
  };

  const getNormalizedPoint = (e: React.PointerEvent): { x: number; y: number } => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0.5, y: 0.5 };
    return {
      x: Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      y: Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
    };
  };

  const handleStagePointerDown = (e: React.PointerEvent) => {
    if (!drawMode || mediaKind === 'video') return;
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    isDrawingRef.current = true;
    const pt = getNormalizedPoint(e);
    setStrokes((prev) => [...prev, { color: brushColor, width: 0.012, points: [pt, pt] }]);
  };

  const handleStagePointerMove = (e: React.PointerEvent) => {
    if (draggingStickerId) {
      const pt = getNormalizedPoint(e);
      setStickers((prev) =>
        prev.map((st) => (st.id === draggingStickerId ? { ...st, x: pt.x, y: pt.y } : st))
      );
      return;
    }
    if (!isDrawingRef.current || !drawMode) return;
    const pt = getNormalizedPoint(e);
    setStrokes((prev) => {
      if (prev.length === 0) return prev;
      const next = [...prev];
      const last = { ...next[next.length - 1], points: [...next[next.length - 1].points, pt] };
      next[next.length - 1] = last;
      return next;
    });
  };

  const handleStagePointerUp = () => {
    isDrawingRef.current = false;
    setDraggingStickerId(null);
  };

  const addSticker = (text: string) => {
    setDrawMode(false);
    setStickers((prev) => [
      ...prev.slice(-11),
      {
        id: `stk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        text,
        x: 0.5 + (Math.random() - 0.5) * 0.16,
        y: 0.36 + (Math.random() - 0.5) * 0.16,
        scale: 1,
      },
    ]);
  };

  const handlePublish = async () => {
    setError('');
    if (mode === 'text' && !overlayText.trim()) {
      setError('टेक्स्ट स्टोरी के लिए कृपया कुछ लिखें।');
      return;
    }
    if (mode === 'media' && !mediaFile) {
      setError('कृपया पहले फ़ोटो या वीडियो चुनें, या "टेक्स्ट स्टोरी" मोड चुनें।');
      return;
    }

    setSubmitting(true);
    try {
      // Video story: hand off immediately with ZERO wait (chunked/resumable in background)
      if (mode === 'media' && mediaKind === 'video' && mediaFile) {
        const videoBlobUrl = URL.createObjectURL(mediaFile);
        const enqueued = backgroundUploadManager.enqueueStoryUpload({
          blob: mediaFile,
          filename: mediaFile.name,
          mediaType: 'video',
          caption: (caption.trim() || overlayText.trim()).slice(0, FIELD_LIMITS.storyCaptionMax),
          author: profile,
          previewUrl: videoBlobUrl,
          onPublished,
        });
        if (!enqueued.ok) {
          URL.revokeObjectURL(videoBlobUrl);
          setError(enqueued.error);
          setSubmitting(false);
          return;
        }
        handedOffRef.current = true;
        onClose();
        return;
      }

      // Text Story or Photo Story: smart 1080x1920 JPEG compression on client (< 480 KB)
      const blob = await renderStoryToJpegBlob({
        mode: mode === 'text' ? 'text' : 'photo',
        photoEl: mode === 'media' ? loadedImgEl : null,
        bgPresetId,
        customBgColor,
        filter,
        fitMode,
        zoom,
        offsetX,
        offsetY,
        overlayText,
        textColor,
        textAlign,
        textFont,
        textY: mode === 'text' ? 0.5 : textY,
        stickers,
        strokes,
      });

      const instantPreviewUrl = URL.createObjectURL(blob);
      const enqueued = backgroundUploadManager.enqueueStoryUpload({
        blob,
        filename: `story_${Date.now()}.jpg`,
        mediaType: 'photo',
        caption: (caption.trim() || (mode === 'text' ? overlayText.trim() : '')).slice(
          0,
          FIELD_LIMITS.storyCaptionMax
        ),
        author: profile,
        previewUrl: instantPreviewUrl,
        onPublished,
      });
      if (!enqueued.ok) {
        URL.revokeObjectURL(instantPreviewUrl);
        setError(enqueued.error);
        setSubmitting(false);
        return;
      }
      handedOffRef.current = true;
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'स्टोरी तैयार करने में समस्या आई।');
      setSubmitting(false);
    }
  };

  const activeBgCss = getStoryBgCss(bgPresetId, customBgColor);
  const activeFilterCss = getStoryFilterCss(filter);
  const activeFontMeta = getStoryFontMeta(textFont);
  const canDraw = mode === 'text' || (mode === 'media' && mediaKind === 'photo');

  return (
    <div
      className="fixed inset-0 z-[75] bg-black/92 backdrop-blur-md flex flex-col sm:flex-row items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="स्टोरी क्रिएटर"
      data-testid="story-creator-modal"
    >
      <div className="w-full h-full sm:h-[92vh] sm:max-w-4xl bg-[#0F1218] text-white sm:rounded-3xl overflow-hidden border border-white/10 shadow-2xl flex flex-col sm:flex-row">
        {/* Left / Top: Live 9:16 Preview Stage */}
        <div className="flex-1 min-h-0 flex flex-col items-center justify-center p-3 sm:p-5 bg-black/60 relative">
          {/* Header actions on mobile */}
          <div className="w-full flex items-center justify-between gap-2 pb-2 sm:hidden">
            <button
              type="button"
              onClick={onClose}
              aria-label="बंद करें"
              className="min-h-[38px] min-w-[38px] rounded-full bg-white/10 flex items-center justify-center"
            >
              <X className="w-5 h-5" />
            </button>
            <div className="flex gap-1 p-1 rounded-full bg-white/10 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => {
                  setMode('media');
                  setDrawMode(false);
                }}
                className={`px-3 py-1 rounded-full ${mode === 'media' ? 'bg-[#D95D24] text-white' : 'text-white/75'}`}
              >
                फ़ोटो / वीडियो
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('text');
                  setTextY(0.5);
                  setActiveTool('bg');
                }}
                className={`px-3 py-1 rounded-full ${mode === 'text' ? 'bg-[#D95D24] text-white' : 'text-white/75'}`}
              >
                टेक्स्ट
              </button>
            </div>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handlePublish()}
              className="min-h-[38px] px-3.5 rounded-full bg-[#D95D24] text-white text-xs font-bold flex items-center gap-1 disabled:opacity-60"
            >
              <Send className="w-3.5 h-3.5" />
              शेयर
            </button>
          </div>

          {/* 9:16 Story Canvas Preview */}
          <div
            ref={stageRef}
            onPointerDown={handleStagePointerDown}
            onPointerMove={handleStagePointerMove}
            onPointerUp={handleStagePointerUp}
            onPointerCancel={handleStagePointerUp}
            style={{ background: activeBgCss }}
            className={`relative aspect-[9/16] h-full max-h-[56vh] sm:max-h-[82vh] w-auto rounded-2xl overflow-hidden shadow-2xl border border-white/15 select-none ${
              drawMode && canDraw ? 'cursor-crosshair touch-none' : ''
            }`}
          >
            {/* Media Layer */}
            {mode === 'media' && previewUrl ? (
              mediaKind === 'video' ? (
                <video
                  src={previewUrl}
                  autoPlay
                  muted
                  loop
                  playsInline
                  style={{
                    filter: activeFilterCss,
                    objectFit: fitMode,
                    transform: `translate(${offsetX * 18}%, ${offsetY * 18}%) scale(${zoom})`,
                  }}
                  className="absolute inset-0 w-full h-full"
                />
              ) : (
                <img
                  src={previewUrl}
                  alt="स्टोरी प्रीव्यू"
                  draggable={false}
                  style={{
                    filter: activeFilterCss,
                    objectFit: fitMode,
                    transform: `translate(${offsetX * 18}%, ${offsetY * 18}%) scale(${zoom})`,
                  }}
                  className="absolute inset-0 w-full h-full pointer-events-none"
                />
              )
            ) : mode === 'media' ? (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center bg-black/25 hover:bg-black/35 transition-colors"
              >
                <div className="w-16 h-16 rounded-full bg-white/15 border border-white/30 flex items-center justify-center">
                  <Upload className="w-7 h-7" />
                </div>
                <p className="text-sm font-bold">फ़ोटो या वीडियो चुनें</p>
                <p className="text-[11px] text-white/75 leading-snug">
                  फ़ोटो ऑटो 1080×1920 में कम्प्रेश होगी · बड़े वीडियो बैकग्राउंड में अपलोड होंगे
                </p>
              </button>
            ) : null}

            {/* Freehand Draw Canvas Overlay */}
            {canDraw && (
              <canvas
                ref={drawCanvasRef}
                width={360}
                height={640}
                className="absolute inset-0 w-full h-full pointer-events-none z-10"
              />
            )}

            {/* Text Overlay / Text Story Copy */}
            {overlayText.trim() && (
              <div
                style={{
                  top: `${(mode === 'text' ? 0.5 : textY) * 100}%`,
                  textAlign,
                  color: textColor,
                  fontFamily: activeFontMeta.cssFamily,
                  fontWeight: activeFontMeta.weight,
                  fontStyle: activeFontMeta.italic ? 'italic' : 'normal',
                  textShadow:
                    textFont === 'neon'
                      ? `0 0 18px ${textColor === '#000000' ? '#FDE047' : textColor}`
                      : '0 2px 10px rgba(0,0,0,0.65)',
                }}
                className="absolute inset-x-4 -translate-y-1/2 z-20 pointer-events-none whitespace-pre-wrap break-words text-xl sm:text-2xl leading-snug px-2"
              >
                {overlayText}
              </div>
            )}

            {/* Draggable Stickers */}
            {stickers.map((st) => (
              <div
                key={st.id}
                onPointerDown={(e) => {
                  if (drawMode) return;
                  e.stopPropagation();
                  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                  setDraggingStickerId(st.id);
                }}
                style={{
                  left: `${st.x * 100}%`,
                  top: `${st.y * 100}%`,
                  transform: `translate(-50%, -50%) scale(${st.scale})`,
                }}
                className="absolute z-30 group cursor-grab active:cursor-grabbing touch-none"
              >
                {st.text.length > 3 && !/^[\p{Extended_Pictographic}\s]+$/u.test(st.text) ? (
                  <span className="px-3 py-1.5 rounded-xl bg-black/60 backdrop-blur-sm text-white text-sm font-bold whitespace-nowrap shadow-lg">
                    {st.text}
                  </span>
                ) : (
                  <span className="text-4xl drop-shadow-lg">{st.text}</span>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setStickers((prev) => prev.filter((item) => item.id !== st.id));
                  }}
                  aria-label="स्टिकर हटाएं"
                  className="absolute -top-2 -right-2 w-5 h-5 rounded-full bg-red-600 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}

            {/* Quick status badges */}
            {mode === 'media' && mediaFile && (
              <div className="absolute top-2.5 left-2.5 z-30 px-2.5 py-1 rounded-full bg-black/55 backdrop-blur-sm text-[10px] font-semibold">
                {mediaKind === 'video' ? 'वीडियो' : 'फ़ोटो'} · {formatBytes(mediaFile.size)}
              </div>
            )}
            {drawMode && canDraw && (
              <div className="absolute bottom-2.5 inset-x-0 z-30 flex justify-center pointer-events-none">
                <span className="px-3 py-1 rounded-full bg-[#D95D24]/90 text-[10px] font-bold">
                  ब्रश चालू — स्क्रीन पर उंगली या माउस से ड्रॉ करें
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Right / Bottom: Instagram-Style Editing Studio Controls */}
        <div className="w-full sm:w-[340px] bg-[#161B24] border-t sm:border-t-0 sm:border-l border-white/10 flex flex-col max-h-[38vh] sm:max-h-full">
          {/* Desktop header */}
          <div className="hidden sm:flex items-center justify-between px-4 py-3.5 border-b border-white/10">
            <h2 className="text-sm font-bold flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#D95D24]" />
              स्टोरी क्रिएटर
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="बंद करें"
              className="p-1.5 rounded-lg hover:bg-white/10"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Desktop Mode Switcher */}
          <div className="hidden sm:flex gap-1.5 p-3 pb-0">
            <button
              type="button"
              onClick={() => {
                setMode('media');
                setDrawMode(false);
              }}
              className={`flex-1 min-h-[38px] rounded-xl text-xs font-bold transition-colors ${
                mode === 'media'
                  ? 'bg-[#D95D24] text-white'
                  : 'bg-white/5 text-white/75 hover:bg-white/10'
              }`}
            >
              फ़ोटो / वीडियो
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('text');
                setTextY(0.5);
                setActiveTool('bg');
              }}
              className={`flex-1 min-h-[38px] rounded-xl text-xs font-bold transition-colors ${
                mode === 'text'
                  ? 'bg-[#D95D24] text-white'
                  : 'bg-white/5 text-white/75 hover:bg-white/10'
              }`}
            >
              टेक्स्ट स्टोरी
            </button>
          </div>

          {/* Tool Tab Bar */}
          <div className="flex items-center gap-1 px-3 py-2.5 border-b border-white/10 overflow-x-auto no-scrollbar">
            {[
              { id: 'bg' as ToolTab, label: 'रंग', icon: Palette },
              { id: 'filter' as ToolTab, label: 'फ़िल्टर', icon: Sparkles },
              { id: 'text' as ToolTab, label: 'टेक्स्ट', icon: Type },
              { id: 'sticker' as ToolTab, label: 'स्टिकर', icon: Smile },
              { id: 'draw' as ToolTab, label: 'ब्रश', icon: PenTool },
              { id: 'frame' as ToolTab, label: 'फ़्रेम', icon: Maximize2 },
            ].map((t) => {
              const Icon = t.icon;
              const active = activeTool === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setActiveTool(t.id);
                    setDrawMode(t.id === 'draw' && canDraw);
                  }}
                  className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 transition-colors ${
                    active ? 'bg-white text-slate-900' : 'bg-white/5 text-white/75 hover:bg-white/10'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
          </div>

          {/* Tool Body */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs">
            {error && (
              <div className="p-2.5 rounded-xl bg-red-950/70 border border-red-700/60 text-red-200 text-[11px]">
                {error}
              </div>
            )}

            <input
              ref={fileInputRef}
              type="file"
              accept=".jpg,.jpeg,.png,.webp,.gif,.mp4,.webm,.mov,image/*,video/*"
              onChange={handleSelectFile}
              className="hidden"
            />

            {mode === 'media' && (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full min-h-[36px] px-3 rounded-xl bg-white/10 hover:bg-white/15 font-semibold flex items-center justify-center gap-2"
              >
                <Upload className="w-3.5 h-3.5 text-[#D95D24]" />
                {mediaFile ? 'दूसरी फ़ोटो / वीडियो बदलें' : 'फ़ोटो / वीडियो चुनें'}
              </button>
            )}

            {activeTool === 'bg' && (
              <div className="space-y-2.5">
                <p className="font-semibold text-white/80">ग्रेडिएंट व सॉलिड बैकग्राउंड (10 presets)</p>
                <div className="grid grid-cols-5 gap-2">
                  {STORY_BG_PRESETS.map((p) => {
                    const selected = !customBgColor && bgPresetId === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        title={p.label}
                        onClick={() => {
                          setCustomBgColor('');
                          setBgPresetId(p.id);
                          setTextColor(p.defaultTextColor);
                        }}
                        style={{ background: p.css }}
                        className={`h-10 rounded-xl border-2 transition-transform hover:scale-105 ${
                          selected ? 'border-white scale-105 shadow-lg' : 'border-white/20'
                        }`}
                      />
                    );
                  })}
                </div>
                <label className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-white/75">कस्टम बैकग्राउंड रंग</span>
                  <input
                    type="color"
                    value={customBgColor || '#D95D24'}
                    onChange={(e) => setCustomBgColor(e.target.value)}
                    className="w-10 h-8 rounded cursor-pointer bg-transparent border border-white/20"
                  />
                </label>
              </div>
            )}

            {activeTool === 'filter' && (
              <div className="space-y-2.5">
                <p className="font-semibold text-white/80">फ़िल्टर चुनें</p>
                <div className="grid grid-cols-3 gap-2">
                  {STORY_FILTERS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFilter(f.id)}
                      className={`min-h-[38px] rounded-xl font-semibold border transition-colors ${
                        filter === f.id
                          ? 'border-[#D95D24] bg-[#D95D24]/20 text-white'
                          : 'border-white/10 bg-white/5 text-white/75 hover:bg-white/10'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
                {mediaKind === 'video' && (
                  <p className="text-[11px] text-amber-300/90">
                    नोट: वीडियो स्टोरी का मूल फ़ाइल बिना फ़्रीज़ किए बैकग्राउंड में तेज़ अपलोड होता है।
                  </p>
                )}
              </div>
            )}

            {activeTool === 'text' && (
              <div className="space-y-3">
                <textarea
                  rows={3}
                  value={overlayText}
                  onChange={(e) => setOverlayText(e.target.value)}
                  maxLength={180}
                  placeholder={mode === 'text' ? 'अपनी स्टोरी लिखें...' : 'फ़ोटो पर टेक्स्ट जोड़ें...'}
                  className="w-full p-2.5 rounded-xl bg-black/40 border border-white/15 text-sm text-white placeholder:text-white/40 focus:outline-none focus:ring-2 focus:ring-[#D95D24]"
                />
                <div className="flex items-center justify-between gap-2">
                  <div className="flex gap-1">
                    {[
                      { id: 'left' as StoryAlign, icon: AlignLeft },
                      { id: 'center' as StoryAlign, icon: AlignCenter },
                      { id: 'right' as StoryAlign, icon: AlignRight },
                    ].map((a) => {
                      const Icon = a.icon;
                      return (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => setTextAlign(a.id)}
                          aria-label={`अलाइनमेंट ${a.id}`}
                          className={`p-2 rounded-lg ${textAlign === a.id ? 'bg-[#D95D24] text-white' : 'bg-white/10 text-white/75'}`}
                        >
                          <Icon className="w-4 h-4" />
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex gap-1 flex-wrap justify-end">
                    {STORY_FONTS.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setTextFont(f.id)}
                        className={`px-2 py-1 rounded-lg text-[10px] font-bold ${
                          textFont === f.id ? 'bg-white text-slate-900' : 'bg-white/10 text-white/75'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {STORY_TEXT_COLORS.map((col) => (
                    <button
                      key={col}
                      type="button"
                      onClick={() => setTextColor(col)}
                      style={{ backgroundColor: col }}
                      aria-label={`टेक्स्ट रंग ${col}`}
                      className={`w-7 h-7 rounded-full border-2 ${
                        textColor === col ? 'border-[#D95D24] scale-110' : 'border-white/30'
                      }`}
                    />
                  ))}
                  <input
                    type="color"
                    value={textColor}
                    onChange={(e) => setTextColor(e.target.value)}
                    aria-label="कस्टम टेक्स्ट रंग"
                    className="w-7 h-7 rounded-full overflow-hidden border border-white/30 cursor-pointer"
                  />
                </div>
                {mode === 'media' && (
                  <label className="block space-y-1">
                    <span className="text-white/70">टेक्स्ट की ऊँचाई</span>
                    <input
                      type="range"
                      min={0.18}
                      max={0.82}
                      step={0.02}
                      value={textY}
                      onChange={(e) => setTextY(Number(e.target.value))}
                      className="w-full accent-[#D95D24]"
                    />
                  </label>
                )}
              </div>
            )}

            {activeTool === 'sticker' && (
              <div className="space-y-2.5">
                <p className="font-semibold text-white/80">टैप करके जोड़ें, ड्रैग करके रखें</p>
                <div className="grid grid-cols-4 gap-2">
                  {STORY_STICKER_PRESETS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => addSticker(s)}
                      className="min-h-[40px] px-1 rounded-xl bg-white/10 hover:bg-white/20 text-base font-bold flex items-center justify-center truncate"
                    >
                      <span className={s.length > 3 && !/^[\p{Extended_Pictographic}\s]+$/u.test(s) ? 'text-[10px]' : 'text-xl'}>
                        {s}
                      </span>
                    </button>
                  ))}
                </div>
                {stickers.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setStickers([])}
                    className="w-full min-h-[34px] rounded-xl bg-red-950/60 text-red-200 font-semibold flex items-center justify-center gap-1.5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    सभी स्टिकर हटाएं ({stickers.length})
                  </button>
                )}
              </div>
            )}

            {activeTool === 'draw' && (
              <div className="space-y-3">
                {canDraw ? (
                  <>
                    <p className="font-semibold text-white/80">ब्रश रंग चुनें (सीधे फ़ोटो पर ड्रॉ करें)</p>
                    <div className="flex items-center gap-2">
                      {STORY_BRUSH_COLORS.map((col) => (
                        <button
                          key={col}
                          type="button"
                          onClick={() => {
                            setBrushColor(col);
                            setDrawMode(true);
                          }}
                          style={{ backgroundColor: col }}
                          aria-label={`ब्रश रंग ${col}`}
                          className={`w-8 h-8 rounded-full border-2 ${
                            brushColor === col ? 'border-[#D95D24] scale-110' : 'border-white/40'
                          }`}
                        />
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={strokes.length === 0}
                        onClick={() => setStrokes((prev) => prev.slice(0, -1))}
                        className="flex-1 min-h-[36px] rounded-xl bg-white/10 hover:bg-white/15 disabled:opacity-40 font-semibold flex items-center justify-center gap-1.5"
                      >
                        <Undo2 className="w-3.5 h-3.5" />
                        पूर्ववत
                      </button>
                      <button
                        type="button"
                        disabled={strokes.length === 0}
                        onClick={() => setStrokes([])}
                        className="flex-1 min-h-[36px] rounded-xl bg-red-950/60 disabled:opacity-40 text-red-200 font-semibold flex items-center justify-center gap-1.5"
                      >
                        <Eraser className="w-3.5 h-3.5" />
                        साफ़ करें
                      </button>
                    </div>
                  </>
                ) : (
                  <p className="text-amber-300/90">
                    ब्रश ड्राइंग केवल टेक्स्ट व फ़ोटो स्टोरी के लिए उपलब्ध है।
                  </p>
                )}
              </div>
            )}

            {activeTool === 'frame' && (
              <div className="space-y-3">
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setFitMode('cover')}
                    className={`flex-1 min-h-[36px] rounded-xl font-semibold flex items-center justify-center gap-1.5 ${
                      fitMode === 'cover' ? 'bg-[#D95D24] text-white' : 'bg-white/10 text-white/75'
                    }`}
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    भरें (Fill)
                  </button>
                  <button
                    type="button"
                    onClick={() => setFitMode('contain')}
                    className={`flex-1 min-h-[36px] rounded-xl font-semibold flex items-center justify-center gap-1.5 ${
                      fitMode === 'contain' ? 'bg-[#D95D24] text-white' : 'bg-white/10 text-white/75'
                    }`}
                  >
                    <Minimize2 className="w-3.5 h-3.5" />
                    फ़िट (Fit)
                  </button>
                </div>
                <label className="block space-y-1">
                  <span className="text-white/75 flex justify-between">
                    <span>ज़ूम</span>
                    <span className="tabular-nums">{zoom.toFixed(1)}x</span>
                  </span>
                  <input
                    type="range"
                    min={1}
                    max={2.5}
                    step={0.05}
                    value={zoom}
                    onChange={(e) => setZoom(Number(e.target.value))}
                    className="w-full accent-[#D95D24]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-white/75">दाएँ / बाएँ पोज़िशन</span>
                  <input
                    type="range"
                    min={-1}
                    max={1}
                    step={0.05}
                    value={offsetX}
                    onChange={(e) => setOffsetX(Number(e.target.value))}
                    className="w-full accent-[#D95D24]"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-white/75">ऊपर / नीचे पोज़िशन</span>
                  <input
                    type="range"
                    min={-1}
                    max={1}
                    step={0.05}
                    value={offsetY}
                    onChange={(e) => setOffsetY(Number(e.target.value))}
                    className="w-full accent-[#D95D24]"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setZoom(1);
                    setOffsetX(0);
                    setOffsetY(0);
                    setFitMode('cover');
                  }}
                  className="w-full min-h-[34px] rounded-xl bg-white/10 hover:bg-white/15 font-semibold flex items-center justify-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  फ़्रेम रीसेट करें
                </button>
              </div>
            )}

            {/* Optional caption for viewers */}
            <div className="pt-2 border-t border-white/10">
              <input
                type="text"
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                maxLength={FIELD_LIMITS.storyCaptionMax}
                placeholder="छोटा कैप्शन (वैकल्पिक)..."
                className="w-full min-h-[38px] px-3 rounded-xl bg-black/40 border border-white/15 text-xs text-white placeholder:text-white/40"
              />
            </div>
          </div>

          {/* Desktop Publish Footer */}
          <div className="hidden sm:flex p-3.5 border-t border-white/10 flex-col gap-1.5">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handlePublish()}
              data-testid="publish-story-btn"
              className="w-full min-h-[44px] rounded-xl bg-gradient-to-r from-[#D95D24] to-[#E87A2B] hover:opacity-95 text-white text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-60 shadow-lg"
            >
              <Send className="w-4 h-4" />
              {submitting ? 'स्टोरी तैयार हो रही है...' : 'स्टोरी शेयर करें (24 घंटे)'}
            </button>
            <p className="text-[10px] text-center text-white/55">
              शेयर करते ही स्टोरी तुरंत स्टोरी बार में दिखेगी — अपलोड बैकग्राउंड में चलता रहेगा।
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
