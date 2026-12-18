import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';

interface QrCodeGraphicProps {
  value: string;
  size?: number;
  label?: string;
}

export const QrCodeGraphic: React.FC<QrCodeGraphicProps> = ({ value, size = 148, label }) => {
  const [dataUrl, setDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value, {
      width: size * 2,
      margin: 1,
      color: {
        dark: '#0B192C',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  return (
    <div className="inline-flex flex-col items-center gap-2 bg-white p-3 rounded-lg border border-slate-200">
      {dataUrl ? (
        <img
          src={dataUrl}
          alt={label ?? `QR code for ${value}`}
          width={size}
          height={size}
          className="block rounded"
        />
      ) : (
        <div
          style={{ width: size, height: size }}
          className="bg-slate-100 animate-pulse rounded"
          aria-label="Generating QR code"
        />
      )}
      {label && <span className="font-mono text-xs font-semibold text-slate-700">{label}</span>}
    </div>
  );
};
