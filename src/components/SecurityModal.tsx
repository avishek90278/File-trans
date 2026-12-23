import { FileArchive, Lock, ShieldCheck, X } from 'lucide-react';
import type { PendingTransferRequest } from '../types.ts';
import { formatBytes } from '../utils/format.ts';

interface SecurityModalProps {
  request: PendingTransferRequest | null;
  onAccept: (peerId: string) => void;
  onDecline: (peerId: string) => void;
}

export function SecurityModal({ request, onAccept, onDecline }: SecurityModalProps) {
  if (!request) return null;

  return (
    <div className="modal-overlay" role="dialog" aria-modal="true" aria-label="Confirm Transfer Request">
      <div className="modal-card">
        <div className="modal-header">
          <div className="modal-title">
            <ShieldCheck size={20} style={{ color: 'var(--primary)' }} />
            <span>Confirm Transfer Request</span>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={() => onDecline(request.peerId)}
            aria-label="Decline transfer"
          >
            <X size={18} />
          </button>
        </div>

        <p className="section-sub">
          <strong style={{ color: 'var(--text)' }}>{request.nickname}</strong> wants to receive your queued files.
        </p>

        <div className="file-item">
          <div className="file-item-left">
            <div className="file-icon">
              <FileArchive size={18} />
            </div>
            <div className="file-meta">
              <div className="file-name">
                {request.fileCount} file{request.fileCount === 1 ? '' : 's'}: {request.previewName}
              </div>
              <div className="file-sub tabular">
                {formatBytes(request.totalSize)}
                {request.resumeHint && (
                  <span className="badge badge-warning">
                    Resuming from {formatBytes(request.resumeHint.receivedBytes)}
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="sub-panel" style={{ padding: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <span className="section-sub" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <Lock size={14} style={{ color: request.safetyCode !== 'DTLS' ? 'var(--success)' : 'var(--warning)' }} />
              {request.safetyCode !== 'DTLS' ? 'AES-256-GCM E2EE Safety Code' : 'WebRTC DTLS Transport Encryption'}
            </span>
            <span className="badge badge-primary mono">{request.safetyCode}</span>
          </div>
        </div>

        <div className="btn-row">
          <button type="button" className="btn btn-secondary" onClick={() => onDecline(request.peerId)}>
            Decline
          </button>
          <button type="button" className="btn" onClick={() => onAccept(request.peerId)}>
            Accept &amp; Send
          </button>
        </div>
      </div>
    </div>
  );
}
