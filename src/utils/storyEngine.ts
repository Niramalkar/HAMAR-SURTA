import type { StoryItem } from '../types';

export const STORY_CANVAS_W = 1080;
export const STORY_CANVAS_H = 1920;
export const STORY_TTL_MS = 24 * 60 * 60 * 1000;
export const STORY_TARGET_MAX_JPEG_BYTES = 480 * 1024;

export type StoryFilterId = 'normal' | 'vivid' | 'warm' | 'noir' | 'soft';
export type StoryFontId = 'modern' | 'classic' | 'neon' | 'hindi';
export type StoryAlign = 'left' | 'center' | 'right';
export type StoryFitMode = 'cover' | 'contain';

export interface StoryBgPreset {
  id: string;
  label: string;
  kind: 'gradient' | 'solid';
  css: string;
  colors: string[];
  defaultTextColor: string;
}

export const STORY_BG_PRESETS: StoryBgPreset[] = [
  {
    id: 'terracotta',
    label: 'हमर सुरता',
    kind: 'gradient',
    css: 'linear-gradient(155deg, #D95D24 0%, #E87A2B 50%, #7C2D12 100%)',
    colors: ['#D95D24', '#E87A2B', '#7C2D12'],
    defaultTextColor: '#FFFFFF',
  },
  {
    id: 'bastar_emerald',
    label: 'बस्तर हरा',
    kind: 'gradient',
    css: 'linear-gradient(160deg, #064E3B 0%, #146C53 55%, #10B981 100%)',
    colors: ['#064E3B', '#146C53', '#10B981'],
    defaultTextColor: '#FFFFFF',
  },
  {
    id: 'sunset_glow',
    label: 'सूर्यास्त',
    kind: 'gradient',
    css: 'linear-gradient(155deg, #FF512F 0%, #DD2476 100%)',
    colors: ['#FF512F', '#DD2476'],
    defaultTextColor: '#FFFFFF',
  },
  {
    id: 'royal_indigo',
    label: 'रॉयल नीला',
    kind: 'gradient',
    css: 'linear-gradient(155deg, #4F46E5 0%, #7C3AED 55%, #DB2777 100%)',
    colors: ['#4F46E5', '#7C3AED', '#DB2777'],
    defaultTextColor: '#FFFFFF',
  },
  {
    id: 'ocean_breeze',
    label: 'समुद्र',
    kind: 'gradient',
    css: 'linear-gradient(155deg, #0EA5E9 0%, #2563EB 55%, #1E3A8A 100%)',
    colors: ['#0EA5E9', '#2563EB', '#1E3A8A'],
    defaultTextColor: '#FFFFFF',
  },
  {
    id: 'saffron_fire',
    label: 'केसरिया',
    kind: 'gradient',
    css: 'linear-gradient(155deg, #F59E0B 0%, #EA580C 60%, #B91C1C 100%)',
    colors: ['#F59E0B', '#EA580C', '#B91C1C'],
    defaultTextColor: '#FFFFFF',
  },
  {
    id: 'rose_gold',
    label: 'रोज़ गोल्ड',
    kind: 'gradient',
    css: 'linear-gradient(155deg, #FDA4AF 0%, #F472B6 50%, #9D174D 100%)',
    colors: ['#FDA4AF', '#F472B6', '#9D174D'],
    defaultTextColor: '#FFFFFF',
  },
  {
    id: 'charcoal_dark',
    label: 'चारकोल',
    kind: 'solid',
    css: '#111827',
    colors: ['#111827'],
    defaultTextColor: '#FFFFFF',
  },
  {
    id: 'classic_black',
    label: 'ब्लैक',
    kind: 'solid',
    css: '#000000',
    colors: ['#000000'],
    defaultTextColor: '#FFFFFF',
  },
  {
    id: 'kosa_ivory',
    label: 'कोसा क्रीम',
    kind: 'solid',
    css: '#FEF3C7',
    colors: ['#FEF3C7'],
    defaultTextColor: '#1E293B',
  },
];

export const STORY_FILTERS: Array<{ id: StoryFilterId; label: string; cssFilter: string }> = [
  { id: 'normal', label: 'Normal', cssFilter: 'none' },
  { id: 'vivid', label: 'Vivid', cssFilter: 'saturate(1.42) contrast(1.12) brightness(1.03)' },
  { id: 'warm', label: 'Warm', cssFilter: 'sepia(0.28) saturate(1.25) brightness(1.05)' },
  { id: 'noir', label: 'Noir', cssFilter: 'grayscale(1) contrast(1.22) brightness(0.96)' },
  { id: 'soft', label: 'Soft', cssFilter: 'contrast(0.92) brightness(1.08) saturate(0.88)' },
];

export const STORY_FONTS: Array<{
  id: StoryFontId;
  label: string;
  cssFamily: string;
  weight: string;
  italic?: boolean;
}> = [
  {
    id: 'modern',
    label: 'Modern',
    cssFamily: '"Inter", system-ui, -apple-system, sans-serif',
    weight: '800',
  },
  {
    id: 'classic',
    label: 'Classic',
    cssFamily: 'Georgia, "Times New Roman", serif',
    weight: '700',
    italic: true,
  },
  {
    id: 'neon',
    label: 'Neon',
    cssFamily: '"Inter", system-ui, sans-serif',
    weight: '700',
  },
  {
    id: 'hindi',
    label: 'देवनागरी',
    cssFamily: '"Noto Sans Devanagari", "Mukta", system-ui, sans-serif',
    weight: '800',
  },
];

export const STORY_TEXT_COLORS = [
  '#FFFFFF',
  '#000000',
  '#FDE047',
  '#FB923C',
  '#F43F5E',
  '#34D399',
  '#38BDF8',
  '#C084FC',
];

export const STORY_BRUSH_COLORS = [
  '#FFFFFF',
  '#F43F5E',
  '#FDE047',
  '#10B981',
  '#38BDF8',
  '#000000',
];

export const STORY_STICKER_PRESETS = [
  '❤️',
  '🔥',
  '🙏',
  '🌾',
  '🎉',
  '😍',
  '👏',
  '✨',
  '🎵',
  '📍',
  'जय जोहार!',
  'हमर छत्तीसगढ़',
];

export interface StoryStickerLayer {
  id: string;
  text: string;
  x: number; // 0..1 normalized
  y: number; // 0..1 normalized
  scale: number; // 0.6..2.2
}

export interface StoryDrawStroke {
  color: string;
  width: number; // normalized fraction of canvas width (e.g., 0.012)
  points: Array<{ x: number; y: number }>; // normalized 0..1
}

export interface StoryRenderOptions {
  mode: 'text' | 'photo';
  photoEl?: HTMLImageElement | null;
  bgPresetId: string;
  customBgColor?: string;
  filter: StoryFilterId;
  fitMode: StoryFitMode;
  zoom: number;
  offsetX: number; // -1..1
  offsetY: number; // -1..1
  overlayText: string;
  textColor: string;
  textAlign: StoryAlign;
  textFont: StoryFontId;
  textY?: number; // 0.15..0.85 normalized
  stickers: StoryStickerLayer[];
  strokes: StoryDrawStroke[];
}

export interface OptimisticStoryItem extends StoryItem {
  isOptimistic?: boolean;
  uploadStatus?: 'uploading' | 'publishing' | 'failed';
  uploadPct?: number;
  uploadError?: string;
  uploadJobId?: string;
  isLargeVideo?: boolean;
}

export function getStoryFilterCss(filterId: StoryFilterId): string {
  return STORY_FILTERS.find((f) => f.id === filterId)?.cssFilter || 'none';
}

export function getStoryFontMeta(fontId: StoryFontId) {
  return STORY_FONTS.find((f) => f.id === fontId) || STORY_FONTS[0];
}

export function getStoryBgCss(presetId: string, customColor?: string): string {
  if (customColor && /^#[0-9a-f]{3,8}$/i.test(customColor.trim())) {
    return customColor.trim();
  }
  return STORY_BG_PRESETS.find((p) => p.id === presetId)?.css || STORY_BG_PRESETS[0].css;
}

export function filterActiveStories<T extends { expiresAtMs?: number | null }>(
  stories: ReadonlyArray<T>,
  nowMs = Date.now()
): T[] {
  return stories.filter((st) => {
    if (typeof st.expiresAtMs !== 'number' || !Number.isFinite(st.expiresAtMs)) {
      return false;
    }
    return st.expiresAtMs > nowMs;
  });
}

export function mergeOptimisticAndServerStories(
  serverStories: ReadonlyArray<StoryItem>,
  optimisticStories: ReadonlyArray<OptimisticStoryItem>,
  nowMs = Date.now()
): OptimisticStoryItem[] {
  const activeServer = filterActiveStories(serverStories, nowMs);
  const seenIds = new Set(activeServer.map((s) => s.id));
  const activeOpt = optimisticStories.filter((s) => !seenIds.has(s.id));
  return [...activeServer, ...activeOpt];
}

export function computeStoryCoverCrop(
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
  fitMode: StoryFitMode,
  zoom = 1,
  offsetX = 0,
  offsetY = 0
): { dx: number; dy: number; dw: number; dh: number } {
  const safeSrcW = Math.max(1, srcW);
  const safeSrcH = Math.max(1, srcH);
  const safeZoom = Math.min(3, Math.max(0.5, zoom));
  const scale =
    fitMode === 'cover'
      ? Math.max(dstW / safeSrcW, dstH / safeSrcH) * safeZoom
      : Math.min(dstW / safeSrcW, dstH / safeSrcH) * safeZoom;
  const dw = safeSrcW * scale;
  const dh = safeSrcH * scale;
  const maxPanX = Math.max(Math.abs(dw - dstW) / 2, dstW * 0.2);
  const maxPanY = Math.max(Math.abs(dh - dstH) / 2, dstH * 0.2);
  const clampedX = Math.min(1, Math.max(-1, offsetX));
  const clampedY = Math.min(1, Math.max(-1, offsetY));
  const dx = (dstW - dw) / 2 + clampedX * maxPanX;
  const dy = (dstH - dh) / 2 + clampedY * maxPanY;
  return { dx, dy, dw, dh };
}

export function wrapStoryTextLines(text: string, maxCharsPerLine = 22): string[] {
  const rawParagraphs = String(text || '').replace(/\r/g, '').split('\n');
  const lines: string[] = [];
  for (const para of rawParagraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = '';
    for (const word of words) {
      if (!current) {
        current = word;
      } else if ((current + ' ' + word).length <= maxCharsPerLine) {
        current += ' ' + word;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
  }
  return lines.slice(0, 12);
}

/**
 * Renders a Story (text or edited photo) directly into a smart-compressed
 * 1080x1920 (9:16) JPEG Blob inside the browser. Zero server processing needed!
 */
export async function renderStoryToJpegBlob(options: StoryRenderOptions): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = STORY_CANVAS_W;
  canvas.height = STORY_CANVAS_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('ब्राउज़र कैनवास उपलब्ध नहीं है।');
  }

  // 1. Background (gradient or solid/custom color)
  const custom = options.customBgColor?.trim();
  if (custom && /^#[0-9a-f]{3,8}$/i.test(custom)) {
    ctx.fillStyle = custom;
    ctx.fillRect(0, 0, STORY_CANVAS_W, STORY_CANVAS_H);
  } else {
    const preset = STORY_BG_PRESETS.find((p) => p.id === options.bgPresetId) || STORY_BG_PRESETS[0];
    if (preset.kind === 'gradient' && preset.colors.length >= 2) {
      const grad = ctx.createLinearGradient(0, 0, STORY_CANVAS_W, STORY_CANVAS_H);
      preset.colors.forEach((col, i) => {
        grad.addColorStop(i / (preset.colors.length - 1), col);
      });
      ctx.fillStyle = grad;
    } else {
      ctx.fillStyle = preset.colors[0] || '#111827';
    }
    ctx.fillRect(0, 0, STORY_CANVAS_W, STORY_CANVAS_H);
  }

  // 2. Photo layer with smart 9:16 fit/zoom/pan + filter
  if (options.mode === 'photo' && options.photoEl) {
    const img = options.photoEl;
    const natW = img.naturalWidth || img.width || STORY_CANVAS_W;
    const natH = img.naturalHeight || img.height || STORY_CANVAS_H;
    const { dx, dy, dw, dh } = computeStoryCoverCrop(
      natW,
      natH,
      STORY_CANVAS_W,
      STORY_CANVAS_H,
      options.fitMode,
      options.zoom,
      options.offsetX,
      options.offsetY
    );
    ctx.save();
    const cssFilter = getStoryFilterCss(options.filter);
    if (cssFilter !== 'none' && 'filter' in ctx) {
      ctx.filter = cssFilter;
    }
    ctx.drawImage(img, dx, dy, dw, dh);
    ctx.restore();
  }

  // 3. Freehand drawing strokes
  if (options.strokes.length > 0) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const stroke of options.strokes) {
      if (stroke.points.length < 2) continue;
      ctx.beginPath();
      ctx.strokeStyle = stroke.color;
      ctx.lineWidth = Math.max(4, stroke.width * STORY_CANVAS_W);
      ctx.moveTo(stroke.points[0].x * STORY_CANVAS_W, stroke.points[0].y * STORY_CANVAS_H);
      for (let i = 1; i < stroke.points.length; i += 1) {
        ctx.lineTo(stroke.points[i].x * STORY_CANVAS_W, stroke.points[i].y * STORY_CANVAS_H);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // 4. Text overlay / Text Story main copy
  const cleanText = options.overlayText.trim();
  if (cleanText) {
    const fontMeta = getStoryFontMeta(options.textFont);
    const fontSize = options.mode === 'text' ? 76 : 62;
    const lineHeight = fontSize * 1.32;
    const lines = wrapStoryTextLines(cleanText, options.mode === 'text' ? 20 : 24);
    const totalH = lines.length * lineHeight;
    const anchorY = (options.textY ?? (options.mode === 'text' ? 0.5 : 0.72)) * STORY_CANVAS_H;
    const startY = anchorY - totalH / 2 + fontSize / 2;
    const xPos =
      options.textAlign === 'left'
        ? 90
        : options.textAlign === 'right'
          ? STORY_CANVAS_W - 90
          : STORY_CANVAS_W / 2;

    ctx.save();
    ctx.font = `${fontMeta.italic ? 'italic ' : ''}${fontMeta.weight} ${fontSize}px ${fontMeta.cssFamily}`;
    ctx.textAlign = options.textAlign;
    ctx.textBaseline = 'middle';

    if (options.textFont === 'neon') {
      ctx.shadowColor = options.textColor === '#000000' ? '#FDE047' : options.textColor;
      ctx.shadowBlur = 28;
    } else if (options.mode === 'photo') {
      ctx.shadowColor = 'rgba(0,0,0,0.65)';
      ctx.shadowBlur = 18;
      ctx.shadowOffsetY = 4;
    }

    ctx.fillStyle = options.textColor || '#FFFFFF';
    lines.forEach((line, idx) => {
      ctx.fillText(line, xPos, startY + idx * lineHeight);
    });
    ctx.restore();
  }

  // 5. Stickers / Emoji badges
  if (options.stickers.length > 0) {
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const st of options.stickers) {
      const px = st.x * STORY_CANVAS_W;
      const py = st.y * STORY_CANVAS_H;
      const isTextBadge = st.text.length > 3 && !/^[\p{Extended_Pictographic}\s]+$/u.test(st.text);
      if (isTextBadge) {
        const size = Math.round(46 * st.scale);
        ctx.font = `800 ${size}px "Noto Sans Devanagari", system-ui, sans-serif`;
        const metrics = ctx.measureText(st.text);
        const padX = 32;
        const padY = 18;
        const boxW = metrics.width + padX * 2;
        const boxH = size + padY * 2;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.58)';
        ctx.beginPath();
        if (ctx.roundRect) {
          ctx.roundRect(px - boxW / 2, py - boxH / 2, boxW, boxH, 28);
        } else {
          ctx.rect(px - boxW / 2, py - boxH / 2, boxW, boxH);
        }
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(st.text, px, py + 2);
      } else {
        const size = Math.round(112 * st.scale);
        ctx.font = `${size}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
        ctx.fillText(st.text, px, py);
      }
    }
    ctx.restore();
  }

  // 6. Smart adaptive compression (keeps JPEG crisp and fast regardless of input MB)
  const qualities = [0.86, 0.74, 0.62];
  let bestBlob: Blob | null = null;
  for (const q of qualities) {
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', q)
    );
    if (!blob) continue;
    bestBlob = blob;
    if (blob.size <= STORY_TARGET_MAX_JPEG_BYTES) {
      return blob;
    }
  }
  if (!bestBlob) {
    throw new Error('स्टोरी इमेज बनाने में समस्या आई।');
  }
  return bestBlob;
}
