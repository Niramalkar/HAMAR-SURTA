import React, { useId } from 'react';

interface BrandLogoProps {
  size?: 'sm' | 'md' | 'lg';
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ size = 'md' }) => {
  const gradId = useId();
  const iconDim = size === 'sm' ? 'w-8 h-8' : size === 'lg' ? 'w-11 h-11' : 'w-9 h-9';
  const textSize = size === 'sm' ? 'text-lg' : size === 'lg' ? 'text-2xl' : 'text-xl';

  return (
    <div className="inline-flex items-center gap-2.5 select-none shrink-0">
      <svg
        viewBox="0 0 40 40"
        className={`${iconDim} shrink-0 rounded-xl shadow-sm`}
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#D95D24" />
            <stop offset="55%" stopColor="#E87A2B" />
            <stop offset="100%" stopColor="#146C53" />
          </linearGradient>
        </defs>
        <rect width="40" height="40" rx="11" fill={`url(#${gradId})`} />
        <circle cx="20" cy="20" r="9.5" fill="none" stroke="#FFF8F0" strokeWidth="2.2" />
        <path
          d="M20 7v4M20 29v4M7 20h4M29 20h4M11 11l2.8 2.8M26.2 26.2L29 29M29 11l-2.8 2.8M13.8 26.2L11 29"
          stroke="#FFF8F0"
          strokeWidth="2"
          strokeLinecap="round"
        />
        <circle cx="20" cy="20" r="3.6" fill="#FFF8F0" />
      </svg>
      <span
        className={`${textSize} font-bold tracking-tight whitespace-nowrap shrink-0 bg-gradient-to-r from-[#D95D24] via-[#E87A2B] to-[#146C53] bg-clip-text text-transparent`}
      >
        हमर सुरता
      </span>
    </div>
  );
};
