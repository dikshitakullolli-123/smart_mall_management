import React, { useEffect, useState } from 'react';
import { Package } from 'lucide-react';

interface ProductVisualProps {
  imageUrl: string;
  name: string;
  className?: string;
}

export const ProductVisual: React.FC<ProductVisualProps> = ({ imageUrl, name, className = 'w-full h-full' }) => {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [imageUrl]);

  if (imageUrl.startsWith('svg:') || imgError || !imageUrl) {
    const token = imageUrl.startsWith('svg:') ? imageUrl.slice(4) : 'box';
    return (
      <div
        className={`relative flex items-center justify-center bg-gradient-to-br from-slate-50 via-blue-50/70 to-slate-100 text-slate-800 ${className}`}
        aria-label={name}
      >
        {token === 'honey' && (
          <svg viewBox="0 0 120 120" className="w-20 h-20" aria-hidden="true">
            <rect x="34" y="22" width="52" height="12" rx="4" fill="#0B192C" />
            <path d="M30 42 C30 35, 90 35, 90 42 L92 92 C92 98, 28 98, 28 92 Z" fill="#F59E0B" opacity="0.9" />
            <rect x="40" y="54" width="40" height="24" rx="3" fill="#FFFFFF" />
            <line x1="47" y1="63" x2="73" y2="63" stroke="#0B192C" strokeWidth="3" strokeLinecap="round" />
            <line x1="52" y1="70" x2="68" y2="70" stroke="#2563EB" strokeWidth="2.5" strokeLinecap="round" />
          </svg>
        )}
        {token === 'rice' && (
          <svg viewBox="0 0 120 120" className="w-20 h-20" aria-hidden="true">
            <path d="M32 28 L88 28 L94 96 L26 96 Z" fill="#1E3A8A" />
            <rect x="38" y="44" width="44" height="32" rx="4" fill="#FFFFFF" />
            <circle cx="60" cy="60" r="9" fill="#DBEAFE" stroke="#1D4ED8" strokeWidth="2" />
            <path d="M44 22 L76 22 L80 28 L40 28 Z" fill="#0B192C" />
          </svg>
        )}
        {token === 'tea' && (
          <svg viewBox="0 0 120 120" className="w-20 h-20" aria-hidden="true">
            <rect x="34" y="26" width="52" height="68" rx="6" fill="#0F2440" />
            <rect x="32" y="22" width="56" height="10" rx="3" fill="#2563EB" />
            <rect x="42" y="44" width="36" height="32" rx="3" fill="#F8FAFC" />
            <path d="M60 51 C66 56, 67 65, 60 69 C53 65, 54 56, 60 51 Z" fill="#16A34A" />
          </svg>
        )}
        {token === 'yogurt' && (
          <svg viewBox="0 0 120 120" className="w-20 h-20" aria-hidden="true">
            <path d="M28 38 L92 38 L84 94 L36 94 Z" fill="#FFFFFF" stroke="#CBD5E1" strokeWidth="2.5" />
            <rect x="25" y="28" width="70" height="11" rx="4" fill="#1D4ED8" />
            <rect x="38" y="52" width="44" height="22" rx="3" fill="#EFF6FF" />
            <line x1="46" y1="63" x2="74" y2="63" stroke="#1E3A8A" strokeWidth="3" strokeLinecap="round" />
          </svg>
        )}
        {token === 'charger' && (
          <svg viewBox="0 0 120 120" className="w-20 h-20" aria-hidden="true">
            <rect x="36" y="34" width="48" height="56" rx="8" fill="#0B192C" />
            <rect x="48" y="18" width="6" height="16" rx="2" fill="#94A3B8" />
            <rect x="66" y="18" width="6" height="16" rx="2" fill="#94A3B8" />
            <rect x="50" y="68" width="20" height="8" rx="4" fill="#3B82F6" />
            <circle cx="60" cy="52" r="5" fill="#60A5FA" />
          </svg>
        )}
        {!['honey', 'rice', 'tea', 'yogurt', 'charger'].includes(token) && (
          <div className="flex flex-col items-center gap-1.5 text-slate-400">
            <Package className="w-9 h-9 text-blue-700/70" />
          </div>
        )}
      </div>
    );
  }

  return (
    <img
      src={imageUrl}
      alt={name}
      referrerPolicy="no-referrer"
      onError={() => setImgError(true)}
      className={`object-cover ${className}`}
    />
  );
};
