import React, { useEffect, useId, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, ImageUp, Keyboard, QrCode, ScanBarcode, X } from 'lucide-react';

import { usePreferences } from './PreferencesContext.tsx';

interface CameraScannerModalProps {
  mode: 'barcode' | 'trolley';
  title: string;
  subtitle: string;
  quickSamples?: Array<{ label: string; code: string }>;
  onDetected: (code: string) => Promise<void> | void;
  onClose: () => void;
}

export const CameraScannerModal: React.FC<CameraScannerModalProps> = ({
  mode,
  title,
  subtitle,
  quickSamples = [],
  onDetected,
  onClose,
}) => {
  const { t } = usePreferences();
  const scannerRegionId = useId().replace(/:/g, '_');
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [manualCode, setManualCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);

  const stopCamera = async () => {
    const instance = scannerRef.current;
    scannerRef.current = null;
    if (instance) {
      try {
        if (instance.isScanning) {
          await instance.stop();
        }
        instance.clear();
      } catch {
        // Ignore cleanup errors on unmount
      }
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => {
      void stopCamera();
    };
  }, []);

  const handleResult = async (decoded: string) => {
    if (submitting) return;
    setSubmitting(true);
    setFeedbackError(null);
    try {
      await stopCamera();
      await onDetected(decoded);
    } catch (err) {
      setFeedbackError(err instanceof Error ? err.message : 'Unable to process scanned code.');
    } finally {
      setSubmitting(false);
    }
  };

  const startCamera = async () => {
    setCameraError(null);
    setFeedbackError(null);
    try {
      const instance = new Html5Qrcode(scannerRegionId);
      scannerRef.current = instance;
      await instance.start(
        { facingMode: 'environment' },
        {
          fps: 10,
          qrbox: mode === 'trolley' ? { width: 220, height: 220 } : { width: 260, height: 140 },
        },
        (decodedText) => {
          void handleResult(decodedText);
        },
        () => {
          // Frame decode misses are normal during continuous scanning
        },
      );
      setCameraActive(true);
    } catch (err) {
      await stopCamera();
      setCameraError(
        err instanceof Error
          ? `Camera unavailable (${err.message}). Use image upload, manual entry, or demo quick-scan below.`
          : 'Camera permission denied or no camera detected. Use manual entry or demo quick-scan below.',
      );
    }
  };

  const handleImageScan = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFeedbackError(null);
    let result: string | null = null;
    let tempScanner: Html5Qrcode | null = null;
    try {
      tempScanner = new Html5Qrcode(scannerRegionId);
      result = await tempScanner.scanFile(file, true);
    } catch {
      setFeedbackError('Could not detect a valid barcode or QR code in that image.');
    } finally {
      if (tempScanner) {
        try {
          tempScanner.clear();
        } catch {
          // Ignore cleanup errors
        }
      }
    }
    if (result) {
      await handleResult(result);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCode.trim()) return;
    await handleResult(manualCode.trim());
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="scanner-dialog-title"
    >
      <div className="w-full max-w-lg bg-white dark:bg-[#0F1C2E] rounded-2xl border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 bg-[#0B192C] text-white">
          <div className="flex items-center gap-3">
            {mode === 'trolley' ? (
              <QrCode className="w-5 h-5 text-blue-300" />
            ) : (
              <ScanBarcode className="w-5 h-5 text-blue-300" />
            )}
            <div>
              <h2 id="scanner-dialog-title" className="text-base font-semibold">
                {title}
              </h2>
              <p className="text-xs text-slate-300">{subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              void stopCamera().then(onClose);
            }}
            aria-label="Close scanner"
            className="p-2 rounded-lg text-slate-300 hover:text-white hover:bg-white/10 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Live Camera Viewport */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-950 overflow-hidden">
            <div id={scannerRegionId} className={cameraActive ? 'w-full min-h-[240px]' : 'hidden'} />
            {!cameraActive && (
              <div className="py-8 px-6 text-center space-y-4">
                <div className="mx-auto w-12 h-12 rounded-full bg-blue-600/20 flex items-center justify-center text-blue-400">
                  <Camera className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <p className="text-sm font-medium text-white">
                    {mode === 'trolley' ? t('pointCameraTrolley') : t('pointCameraBarcode')}
                  </p>
                  <p className="text-xs text-slate-400">
                    {t('cameraSupportNote')}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={() => void startCamera()}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Camera className="w-4 h-4" />
                    {t('openCameraScanner')}
                  </button>
                  <label className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-lg cursor-pointer transition-colors whitespace-nowrap">
                    <ImageUp className="w-4 h-4" />
                    {t('scanImageFile')}
                    <input type="file" accept="image/*" onChange={handleImageScan} className="hidden" />
                  </label>
                </div>
              </div>
            )}
          </div>

          {cameraActive && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => void stopCamera()}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md"
              >
                {t('stopCamera')}
              </button>
            </div>
          )}

          {cameraError && (
            <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200">
              {cameraError}
            </div>
          )}

          {feedbackError && (
            <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs text-red-800 dark:text-red-200 font-medium">
              {feedbackError}
            </div>
          )}

          {/* Manual / Keyboard Barcode or QR Entry */}
          <form onSubmit={handleManualSubmit} className="space-y-2">
            <label htmlFor="manual-scan-input" className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
              <Keyboard className="w-3.5 h-3.5 text-blue-700 dark:text-sky-400" />
              {mode === 'trolley' ? t('enterTrolleyOrQr') : t('enterProductBarcode')}
            </label>
            <div className="flex gap-2">
              <input
                id="manual-scan-input"
                type="text"
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value)}
                placeholder={mode === 'trolley' ? 'e.g. TRL-101 or SMARTMALL:TROLLEY:TRL-101' : 'e.g. 8901058851234'}
                className="flex-1 px-3.5 py-2.5 text-sm font-mono bg-slate-50 dark:bg-[#13233A] text-slate-900 dark:text-white border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white dark:focus:bg-[#162844]"
              />
              <button
                type="submit"
                disabled={submitting || !manualCode.trim()}
                className="px-4 py-2.5 text-sm font-semibold text-white bg-[#0B192C] hover:bg-slate-800 dark:bg-blue-600 dark:hover:bg-blue-500 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
              >
                {submitting ? t('checking') : mode === 'trolley' ? t('connectBtn') : t('scanBtn')}
              </button>
            </div>
          </form>

          {/* Quick Demo Scan Samples */}
          {quickSamples.length > 0 && (
            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{t('quickTestScan')}</p>
              <div className="flex flex-wrap gap-2">
                {quickSamples.map((sample) => (
                  <button
                    key={sample.code}
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleResult(sample.code)}
                    className="px-3 py-1.5 text-xs font-medium text-blue-800 dark:text-sky-300 bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 dark:hover:bg-blue-900/60 border border-blue-200 dark:border-blue-800 rounded-md transition-colors whitespace-nowrap"
                  >
                    {sample.label} · <span className="font-mono">{sample.code}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
