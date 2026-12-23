import { useEffect, useRef, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Camera, X } from 'lucide-react';

interface QrScannerModalProps {
  open: boolean;
  title?: string;
  onScan: (decodedText: string) => void;
  onClose: () => void;
}

export function QrScannerModal({ open, title = 'Scan QR Code', onScan, onClose }: QrScannerModalProps) {
  const [error, setError] = useState<string | null>(null);
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const handledRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    handledRef.current = false;
    setError(null);

    let cancelled = false;
    const mountId = 'qr-reader-mount';
    const scanner = new Html5Qrcode(mountId);
    scannerRef.current = scanner;

    scanner
      .start(
        { facingMode: 'environment' },
        { fps: 10, qrbox: { width: 220, height: 220 } },
        (decodedText) => {
          if (handledRef.current || cancelled) return;
          handledRef.current = true;
          onScan(decodedText);
        },
        () => {
          // Ignore per-frame decode misses
        }
      )
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Camera permission denied or unavailable.');
        }
      });

    return () => {
      cancelled = true;
      const active = scannerRef.current;
      scannerRef.current = null;
      if (active) {
        if (active.isScanning) {
          active
            .stop()
            .then(() => {
              try {
                active.clear();
              } catch {
                // Ignore
              }
            })
            .catch(() => {
              try {
                active.clear();
              } catch {
                // Ignore
              }
            });
        } else {
          try {
            active.clear();
          } catch {
            // Ignore
          }
        }
      }
    };
  }, [open, onScan]);

  if (!open) return null;

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title">
            <Camera size={18} />
            <span className="modal-title-text">{title}</span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close scanner">
            <X size={18} />
          </button>
        </div>

        <div id="qr-reader-mount" />

        {error && (
          <div className="badge badge-danger" style={{ whiteSpace: 'normal', padding: '8px 12px', borderRadius: 10 }}>
            {error}
          </div>
        )}

        <div className="section-sub" style={{ textAlign: 'center' }}>
          Supports AirShare 5-digit PINs, deep-links, local Hotspot URLs, and offline pairing codes.
        </div>

        <button type="button" className="btn btn-secondary btn-full" onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>
  );
}
