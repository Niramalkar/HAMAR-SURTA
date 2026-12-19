import React from 'react';
import { useResolvedMediaUrl } from '../hooks/useResolvedMediaUrl';

interface ResolvedImgProps extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  src?: string | null;
  fallback?: React.ReactNode;
}

export const ResolvedImg: React.FC<ResolvedImgProps> = ({
  src,
  fallback = null,
  alt,
  ...rest
}) => {
  const resolved = useResolvedMediaUrl(src);
  if (!resolved) {
    return <>{fallback}</>;
  }
  return <img src={resolved} alt={alt ?? ''} {...rest} />;
};

interface ResolvedVideoProps extends Omit<React.VideoHTMLAttributes<HTMLVideoElement>, 'src'> {
  src?: string | null;
}

export const ResolvedVideo: React.FC<ResolvedVideoProps> = ({ src, ...rest }) => {
  const resolved = useResolvedMediaUrl(src);
  if (!resolved) {
    return (
      <div className="w-full h-full min-h-[200px] bg-black/90 text-white/75 text-xs flex items-center justify-center">
        वीडियो लोड हो रहा है...
      </div>
    );
  }
  return <video src={resolved} {...rest} />;
};
