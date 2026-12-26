import React, { useEffect, useState } from 'react';
import { RefreshCw, VideoOff } from 'lucide-react';
import { useResolvedMediaUrl } from '../hooks/useResolvedMediaUrl';
import { classifyVideoError, type VideoErrorDiagnosis } from '../utils/reelsEngine';

interface ResolvedImgProps extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  src?: string | null;
  fallback?: React.ReactNode;
}

export const ResolvedImg: React.FC<ResolvedImgProps> = ({
  src,
  fallback = null,
  alt,
  className = '',
  loading = 'lazy',
  decoding = 'async',
  onLoad,
  onError,
  ...rest
}) => {
  const resolved = useResolvedMediaUrl(src);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setLoaded(false);
    setFailed(false);
  }, [resolved]);

  if (!resolved || failed) {
    return (
      <>
        {fallback ?? <div aria-hidden="true" className={`hs-skeleton ${className}`} />}
      </>
    );
  }

  return (
    <img
      src={resolved}
      alt={alt ?? ''}
      loading={loading}
      decoding={decoding}
      onLoad={(e) => {
        setLoaded(true);
        onLoad?.(e);
      }}
      onError={(e) => {
        setFailed(true);
        onError?.(e);
      }}
      className={`${className} transition-opacity duration-200 ${loaded ? 'opacity-100' : 'opacity-85'}`}
      {...rest}
    />
  );
};

interface ResolvedVideoProps extends Omit<React.VideoHTMLAttributes<HTMLVideoElement>, 'src'> {
  src?: string | null;
  onVideoError?: () => void;
}

export const ResolvedVideo = React.forwardRef<HTMLVideoElement, ResolvedVideoProps>(
  ({ src, onError, onVideoError, className = '', ...rest }, ref) => {
    const resolved = useResolvedMediaUrl(src);
    const [diagnosis, setDiagnosis] = useState<VideoErrorDiagnosis | null>(null);
    const [retryKey, setRetryKey] = useState(0);

    useEffect(() => {
      setDiagnosis(null);
    }, [resolved]);

    if (!resolved) {
      return (
        <div
          className={`w-full h-full min-h-[200px] hs-skeleton bg-slate-900/90 text-white/80 text-xs flex flex-col items-center justify-center gap-2 ${className}`}
        >
          <div className="w-8 h-8 rounded-full border-2 border-white/25 border-t-[#D95D24] animate-spin" />
          <span>वीडियो लोड हो रहा है...</span>
        </div>
      );
    }

    if (diagnosis) {
      return (
        <div
          className={`w-full h-full min-h-[200px] bg-slate-950 text-white/85 text-xs flex flex-col items-center justify-center gap-2.5 p-4 text-center ${className}`}
        >
          <VideoOff className="w-7 h-7 text-amber-400" />
          <p className="font-semibold leading-snug max-w-[240px]">{diagnosis.title}</p>
          <p className="text-[11px] text-white/65 leading-snug max-w-[240px]">{diagnosis.hint}</p>
          {diagnosis.canRetry && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setDiagnosis(null);
                setRetryKey((k) => k + 1);
              }}
              className="hs-btn min-h-[38px] px-4 py-1.5 rounded-xl bg-[#D95D24] hover:bg-[#c2501c] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-md"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              पुनः लोड करें
            </button>
          )}
        </div>
      );
    }

    return (
      <video
        key={retryKey}
        ref={ref}
        src={resolved}
        className={className}
        onError={(e) => {
          setDiagnosis(
            classifyVideoError({
              mediaErrorCode: e.currentTarget.error?.code ?? null,
              isOffline: typeof navigator !== 'undefined' && !navigator.onLine,
              url: resolved,
            })
          );
          onVideoError?.();
          onError?.(e);
        }}
        {...rest}
      />
    );
  }
);

ResolvedVideo.displayName = 'ResolvedVideo';
