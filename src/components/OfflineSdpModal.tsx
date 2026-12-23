import { useEffect, useState } from 'react';
import { Camera, CheckCircle2, Copy, QrCode as QrIcon, RotateCcw, WifiOff, X } from 'lucide-react';
import type { OfflineSdpState } from '../types.ts';
import { QrCode } from './QrCode.tsx';

interface OfflineSdpModalProps {
  open: boolean;
  state: OfflineSdpState;
  initialRole?: 'sender' | 'receiver';
  initialOffer?: string;
  onStartSender: () => Promise<void>;
  onAcceptOffer: (offerText: string) => Promise<void>;
  onApplyAnswer: (answerText: string) => Promise<void>;
  onReset: () => void;
  onOpenScanner: (onScanned: (text: string) => void) => void;
  onCopy: (text: string, label: string) => void;
  onClose: () => void;
}

export function OfflineSdpModal({
  open,
  state,
  initialRole = 'sender',
  initialOffer = '',
  onStartSender,
  onAcceptOffer,
  onApplyAnswer,
  onReset,
  onOpenScanner,
  onCopy,
  onClose,
}: OfflineSdpModalProps) {
  const [role, setRole] = useState<'sender' | 'receiver'>(initialRole);
  const [inputCode, setInputCode] = useState(initialOffer);

  useEffect(() => {
    if (open) {
      setRole(initialRole);
      if (initialOffer) setInputCode(initialOffer);
    }
  }, [open, initialRole, initialOffer]);

  if (!open) return null;

  const isBusy = state.step === 'gathering';
  const showOfferQr = role === 'sender' && !!state.localPayload;
  const showAnswerQr = role === 'receiver' && !!state.localPayload;

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-label="Serverless Offline Pairing" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div className="modal-title">
            <WifiOff size={18} style={{ color: 'var(--success)' }} />
            <span>Zero-Internet QR Pairing</span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close offline pairing">
            <X size={18} />
          </button>
        </div>

        <p className="section-sub">
          Pair two devices over the same Wi-Fi or Hotspot with <strong>no server and no internet</strong> by exchanging compact Offer &amp; Answer codes.
        </p>

        <div className="btn-row">
          <button
            type="button"
            className={`btn btn-sm ${role === 'sender' ? '' : 'btn-secondary'}`}
            onClick={() => {
              setRole('sender');
              setInputCode('');
              onReset();
            }}
          >
            1. I&apos;m Creating Offer (Host)
          </button>
          <button
            type="button"
            className={`btn btn-sm ${role === 'receiver' ? '' : 'btn-secondary'}`}
            onClick={() => {
              setRole('receiver');
              setInputCode('');
              onReset();
            }}
          >
            2. I&apos;m Scanning Offer (Join)
          </button>
        </div>

        {state.step === 'connected' && (
          <div className="sub-panel" style={{ alignItems: 'center', textAlign: 'center', borderColor: 'var(--success)' }}>
            <CheckCircle2 size={32} style={{ color: 'var(--success)' }} />
            <div style={{ fontWeight: 700, color: 'var(--success)' }}>Direct Offline P2P Connected!</div>
            <div className="section-sub">You can now close this dialog and send files or chat at full LAN speed.</div>
            <button type="button" className="btn btn-success btn-sm" onClick={onClose}>
              Done
            </button>
          </div>
        )}

        {state.error && (
          <div className="badge badge-danger" style={{ whiteSpace: 'normal', padding: '8px 12px', borderRadius: 10 }}>
            {state.error}
          </div>
        )}

        {role === 'sender' && state.step !== 'connected' && (
          <div className="sub-panel">
            {!showOfferQr ? (
              <>
                <div className="section-sub">Generate a compact Offer QR code containing your local hotspot address.</div>
                <button type="button" className="btn btn-full" disabled={isBusy} onClick={() => void onStartSender()}>
                  <QrIcon size={16} />
                  {isBusy ? 'Gathering local candidates...' : 'Generate Offer Code'}
                </button>
              </>
            ) : (
              <>
                <div className="field-label" style={{ textAlign: 'center' }}>Step 1: Let the other device scan or copy this Offer</div>
                <div style={{ display: 'flex', justifyContent: 'center' }}>
                  <QrCode value={state.localPayload} size={168} label="Offline WebRTC Offer QR Code" />
                </div>
                <div className="code-box" style={{ maxHeight: 48, overflow: 'hidden', fontSize: '0.7rem' }}>
                  {state.localPayload}
                </div>
                <button type="button" className="btn btn-secondary btn-sm btn-full" onClick={() => onCopy(state.localPayload, 'Offer code')}>
                  <Copy size={14} /> Copy Offer Text ({state.localPayload.length} chars)
                </button>

                <div className="divider">Step 2: Paste or Scan their Answer</div>

                <textarea
                  className="textarea mono"
                  style={{ minHeight: 58, fontSize: '0.74rem' }}
                  placeholder="Paste asdp1z:... answer code here"
                  value={inputCode}
                  onChange={(e) => setInputCode(e.target.value)}
                />
                <div className="btn-row">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() =>
                      onOpenScanner((decoded) => {
                        setInputCode(decoded);
                        void onApplyAnswer(decoded);
                      })
                    }
                  >
                    <Camera size={14} /> Scan Answer QR
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={!inputCode.trim()}
                    onClick={() => void onApplyAnswer(inputCode)}
                  >
                    Connect Peer
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {role === 'receiver' && state.step !== 'connected' && (
          <div className="sub-panel">
            {!showAnswerQr ? (
              <>
                <div className="field-label">Step 1: Scan or paste the Host&apos;s Offer code</div>
                <textarea
                  className="textarea mono"
                  style={{ minHeight: 58, fontSize: '0.74rem' }}
                  placeholder="Paste asdp1z:... offer code here"
                  value={inputCode}
                  onChange={(e) => setInputCode(e.target.value)}
                />
                <div className="btn-row">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() =>
                      onOpenScanner((decoded) => {
                        setInputCode(decoded);
                        void onAcceptOffer(decoded);
                      })
                    }
                  >
                    <Camera size={14} /> Scan Offer QR
                  </button>
                  <button
                    type="button"
                    className="btn btn-sm"
                    disabled={isBusy || !inputCode.trim()}
                    onClick={() => void onAcceptOffer(inputCode)}
                  >
                    {isBusy ? 'Generating Answer...' : 'Create Answer Code'}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="field-label" style={{ textAlign: 'center' }}>Step 2: Show this Answer QR to the Host to finish pairing</div>
                <div style={{ display: 'flex', justifyContent: 'center' }}>
                  <QrCode value={state.localPayload} size={168} label="Offline WebRTC Answer QR Code" />
                </div>
                <div className="code-box" style={{ maxHeight: 48, overflow: 'hidden', fontSize: '0.7rem' }}>
                  {state.localPayload}
                </div>
                <button type="button" className="btn btn-secondary btn-sm btn-full" onClick={() => onCopy(state.localPayload, 'Answer code')}>
                  <Copy size={14} /> Copy Answer Text ({state.localPayload.length} chars)
                </button>
              </>
            )}
          </div>
        )}

        <div className="btn-row">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setInputCode(''); onReset(); }}>
            <RotateCcw size={14} /> Reset
          </button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
