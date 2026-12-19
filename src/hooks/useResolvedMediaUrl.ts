import { useEffect, useState } from 'react';
import { resolveAssetUrl } from '../utils/accessControl';
import { parseVirtualMediaRef } from '../utils/cloudMedia';
import { peekCachedMediaUrl, resolvePlayableMediaUrl } from '../utils/cloudMediaCache';

export function useResolvedMediaUrl(rawUrl: string | undefined | null): string {
  const target = rawUrl ? resolveAssetUrl(rawUrl) : '';
  const isVirtual = Boolean(target && parseVirtualMediaRef(target));

  const [resolvedUrl, setResolvedUrl] = useState<string>(() => {
    if (!target) return '';
    if (!isVirtual) return target;
    return peekCachedMediaUrl(target) || '';
  });

  useEffect(() => {
    if (!target) {
      setResolvedUrl('');
      return;
    }
    if (!isVirtual) {
      setResolvedUrl(target);
      return;
    }
    const immediate = peekCachedMediaUrl(target);
    if (immediate) {
      setResolvedUrl(immediate);
      return;
    }
    let active = true;
    setResolvedUrl('');
    resolvePlayableMediaUrl(target)
      .then((url) => {
        if (active && url) setResolvedUrl(url);
      })
      .catch(() => {
        if (active) setResolvedUrl('');
      });
    return () => {
      active = false;
    };
  }, [target, isVirtual]);

  return resolvedUrl;
}
