import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  QrCode as QrIcon,
  Server,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { LocalServerInfo } from '../types.ts';
import { QrCode } from './QrCode.tsx';

interface HotspotViewProps {
  localServerInfo: LocalServerInfo;
  canInstallPwa: boolean;
  onInstallPwa: () => void;
  onOpenScanner: () => void;
  onOpenOfflinePairing: () => void;
  onCopy: (text: string, label: string) => void;
}

export function HotspotView({
  localServerInfo,
  canInstallPwa,
  onInstallPwa,
  onOpenScanner,
  onOpenOfflinePairing,
  onCopy,
}: HotspotViewProps) {
  const [ip, setIp] = useState(localServerInfo.addresses[0] || '192.168.43.1');
  const [port, setPort] = useState(String(localServerInfo.port || 3000));
  const [swStatus, setSwStatus] = useState<'checking' | 'ready' | 'unsupported'>('checking');

  useEffect(() => {
    if (localServerInfo.available && localServerInfo.addresses.length > 0) {
      setIp(localServerInfo.addresses[0]);
      setPort(String(localServerInfo.port || 3000));
    }
  }, [localServerInfo]);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) {
      setSwStatus('unsupported');
      return;
    }
    navigator.serviceWorker.ready
      .then(() => setSwStatus('ready'))
      .catch(() => setSwStatus('unsupported'));
  }, []);

  const formattedUrl = `http://${ip.trim() || '192.168.43.1'}:${port.trim() || '3000'}`;

  return (
    <section className="card" aria-label="Offline Hotspot Host">
      <div className="section-header">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div className="drop-icon" style={{ background: 'var(--success-soft)', color: 'var(--success)', width: 42, height: 42 }}>
            <Wifi size={21} />
          </div>
          <div>
            <div className="section-title">Offline Hotspot &amp; Local Server</div>
            <div className="section-sub">Share files with 0 KB mobile data or internet</div>
          </div>
        </div>
        {localServerInfo.available && (
          <span className="badge badge-success">
            <Server size={12} /> Local Signaling Active
          </span>
        )}
      </div>

      {/* Zero-Internet Direct Pairing CTA */}
      <div className="sub-panel" style={{ borderColor: 'var(--success)' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: '0.92rem' }}>True Zero-Internet QR Pairing</div>
            <div className="section-sub">
              Already have AirShare open on both devices? Pair directly over Hotspot with no server at all.
            </div>
          </div>
          <button type="button" className="btn btn-success btn-sm" onClick={onOpenOfflinePairing}>
            <WifiOff size={14} /> Open Offline Pairing
          </button>
        </div>
      </div>

      {/* Local Hotspot Server Address & High-Contrast QR */}
      <div className="pin-panel">
        <div className="pin-label">Local Hotspot Host Server URL</div>

        <div className="field-row" style={{ width: '100%' }}>
          <input
            type="text"
            className="input mono"
            style={{ flex: 2 }}
            value={ip}
            placeholder="192.168.43.1"
            onChange={(e) => setIp(e.target.value)}
            aria-label="Hotspot IP address"
          />
          <input
            type="text"
            inputMode="numeric"
            className="input mono"
            style={{ flex: 1, textAlign: 'center' }}
            value={port}
            placeholder="3000"
            onChange={(e) => setPort(e.target.value.replace(/\D/g, '').slice(0, 5))}
            aria-label="Hotspot port"
          />
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, justifyContent: 'center' }}>
          {localServerInfo.addresses.map((addr) => (
            <button key={addr} type="button" className="btn btn-sm" onClick={() => setIp(addr)}>
              Detected: {addr}
            </button>
          ))}
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setIp('192.168.43.1')}>
            Android (192.168.43.1)
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setIp('172.20.10.1')}>
            iPhone (172.20.10.1)
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setIp('192.168.1.100')}>
            Home Wi-Fi
          </button>
        </div>

        <QrCode value={formattedUrl} size={172} label={`QR code for ${formattedUrl}`} />

        <div className="mono" style={{ fontWeight: 700, fontSize: '1.05rem', color: 'var(--primary)', wordBreak: 'break-all' }}>
          {formattedUrl}
        </div>

        <div className="btn-row" style={{ width: '100%' }}>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => onCopy(formattedUrl, 'Hotspot URL')}>
            <Copy size={14} /> Copy URL
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onOpenScanner}>
            <QrIcon size={14} /> Scan QR Code
          </button>
        </div>
      </div>

      <div className="divider">3 Ways to Transfer Offline</div>

      <div className="sub-panel">
        <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--success)' }}>
          1. Serverless QR Pairing (No Server Needed)
        </div>
        <ol className="guide-steps">
          <li>Install AirShare as an offline PWA shortcut while online once.</li>
          <li>Turn on Portable Hotspot on one phone (mobile data can be OFF) and connect the other device.</li>
          <li>Tap <strong>Open Offline Pairing</strong> above, exchange the Offer &amp; Answer QR codes, and transfer at LAN speed!</li>
        </ol>
      </div>

      <div className="sub-panel">
        <div style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--primary)' }}>
          2. Built-in Local Signaling Server (Termux / Laptop)
        </div>
        <ol className="guide-steps">
          <li>On the host laptop or Termux, build once and launch the bundled local server:</li>
        </ol>
        <div className="code-box">npm run build &amp;&amp; npm run start:hotspot</div>
        <div className="section-sub">
          Anyone on your Wi-Fi or Hotspot opens the URL shown above — <strong>5-digit PIN &amp; QR pairing work 100% locally</strong> with zero external signaling.
        </div>
      </div>

      {/* Offline Cache Status */}
      <div className="sub-panel" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
          <CheckCircle2 size={18} style={{ color: swStatus === 'ready' ? 'var(--success)' : 'var(--text-muted)' }} />
          <div>
            <div style={{ fontWeight: 600, fontSize: '0.86rem' }}>Offline PWA Bundle Readiness</div>
            <div className="section-sub">
              {swStatus === 'ready'
                ? 'Service Worker active — app & all libraries cached locally (zero CDNs)'
                : swStatus === 'checking'
                  ? 'Checking offline cache...'
                  : 'Service Worker unavailable in this context'}
            </div>
          </div>
        </div>
        {canInstallPwa && (
          <button type="button" className="btn btn-sm" onClick={onInstallPwa}>
            <Download size={14} /> Install App
          </button>
        )}
      </div>
    </section>
  );
}
