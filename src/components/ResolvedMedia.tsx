import React, { useState } from 'react';
import { useResolvedMediaUrl } from '../hooks/useResolvedMediaUrl';

interface ResolvedImgProps extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  src?: string | null;
  fallback?: React.ReactNode;
}

export const ResolvedImg: React.FC<ResolvedImgProps> = ({
  src,
  fallback = null,
  alt,
  className = '',
  onLoad,
  ...rest
}) => {
  const resolved = useResolvedMediaUrl(src);
  const [loaded, setLoaded] = useState(false);

  if (!resolved) {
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
      onLoad={(e) => {
        setLoaded(true);
        onLoad?.(e);
      }}
      className={`${className} transition-opacity duration-200 ${loaded ? 'opacity-100' : 'opacity-85'}`}
      {...rest}
    />
  );
};

interface ResolvedVideoProps extends Omit<React.VideoHTMLAttributes<HTMLVideoElement>, 'src'> {
  src?: string | null;
}

export const ResolvedVideo: React.FC<ResolvedVideoProps> = ({ src, ...rest }) => {
  const resolved = useResolvedMediaUrl(src);
  if (!resolved) {
    return (
      <div className="w-full h-full min-h-[200px] hs-skeleton bg-slate-900/90 text-white/80 text-xs flex flex-col items-center justify-center gap-2">
        <div className="w-8 h-8 rounded-full border-2 border-white/25 border-t-[#D95D24] animate-spin" />
        <span>वीडियो लोड हो रहा है...</span>
      </div>
    );
  }
  return <video src={resolved} {...rest} />;
};
