import { useEffect, useRef } from 'react';
import QRCodeLib from 'qrcode';

interface QrCodeProps {
  value: string;
  size?: number;
  label?: string;
}

/**
 * Always renders crisp dark-on-white QR codes with proper quiet zone
 * so mobile camera scanners read them reliably in both dark and light themes.
 */
export function QrCode({ value, size = 160, label = 'QR Code' }: QrCodeProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !value) return;
    QRCodeLib.toCanvas(
      canvas,
      value,
      {
        width: size,
        margin: 1,
        errorCorrectionLevel: value.length > 350 ? 'L' : 'M',
        color: {
          dark: '#0b0f19',
          light: '#ffffff',
        },
      },
      (err) => {
        if (err) {
          console.warn('QR render warning:', err);
        }
      }
    );
  }, [value, size]);

  return (
    <div className="qr-frame" role="img" aria-label={label}>
      <canvas ref={canvasRef} width={size} height={size} />
    </div>
  );
}
