import { useEffect, useState } from 'react';
import {
  Archive,
  ArrowRight,
  CheckCircle2,
  Download,
  Eye,
  FolderOpen,
  Lock,
  QrCode,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  ConnectedPeerInfo,
  PreviewTarget,
  ReceivedFileRecord,
  TransferResumeEntry,
} from '../types.ts';
import { formatBytes, formatTime } from '../utils/format.ts';
import { FileThumb } from './FileThumb.tsx';
import { PinOtpInput } from './PinSlots.tsx';
import { RadialProgress } from './RadialProgress.tsx';

interface ReceiveViewProps {
  initialPin?: string;
  peers: ConnectedPeerInfo[];
  receivedFiles: ReceivedFileRecord[];
  resumableFiles: TransferResumeEntry[];
  lastSenderPin: string | null;
  saveDirectoryName: string | null;
  supportsDirectoryPicker: boolean;
  onConnectByPin: (pin: string, resume?: boolean) => void;
  onOpenScanner: () => void;
  onOpenOfflinePairing: () => void;
  onPickSaveDirectory: () => Promise<void>;
  onClearSaveDirectory: () => void;
  onCancelPeer: (peerId: string) => void;
  onDisconnectPeer: (peerId: string) => void;
  onDownloadFile: (record: ReceivedFileRecord) => void;
  onDownloadAllZip: () => Promise<void>;
  onClearReceived: () => void;
  onPreview: (target: PreviewTarget) => void;
}

export function ReceiveView({
  initialPin = '',
  peers,
  receivedFiles,
  resumableFiles,
  lastSenderPin,
  saveDirectoryName,
  supportsDirectoryPicker,
  onConnectByPin,
  onOpenScanner,
  onOpenOfflinePairing,
  onPickSaveDirectory,
  onClearSaveDirectory,
  onCancelPeer,
  onDisconnectPeer,
  onDownloadFile,
  onDownloadAllZip,
  onClearReceived,
  onPreview,
}: ReceiveViewProps) {
  const [pin, setPin] = useState(initialPin);

  useEffect(() => {
    if (initialPin) setPin(initialPin);
  }, [initialPin]);

  const receiverPeers = peers.filter((p) => p.role === 'receiver');
  const downloadableCount = receivedFiles.filter((r) => !!r.blob).length;

  const openReceivedPreview = (index: number) => {
    const previewable = receivedFiles.filter((r) => !!r.blob);
    const clicked = receivedFiles[index];
    const targetIdx = previewable.findIndex((p) => p.id === clicked.id);
    if (targetIdx < 0) return;
    onPreview({
      index: targetIdx,
      items: previewable.map((r) => ({
        name: r.name,
        relativePath: r.relativePath,
        size: r.size,
        type: r.type,
        fileOrBlob: r.blob!,
        sha256: r.sha256,
        verified: r.verified,
      })),
    });
  };

  return (
    <section className="card" aria-label="Receive files">
      <div className="pin-panel" style={{ padding: '24px 18px' }}>
        <div className="pin-label">Enter Sender 5-Digit PIN</div>
        <PinOtpInput
          value={pin}
          onChange={setPin}
          onComplete={(completePin) => onConnectByPin(completePin)}
        />
        <div className="section-sub">Paste a PIN or AirShare share link directly into any slot.</div>
        <button
          type="button"
          className="btn btn-full"
          disabled={pin.length !== 5}
          onClick={() => onConnectByPin(pin)}
        >
          Connect &amp; Receive <ArrowRight size={16} />
        </button>
      </div>

      <div className="divider">OR</div>

      <div className="btn-row">
        <button type="button" className="btn btn-secondary" onClick={onOpenScanner}>
          <QrCode size={16} /> Scan QR Code
        </button>
        <button type="button" className="btn btn-secondary" onClick={onOpenOfflinePairing}>
          <WifiOff size={16} /> Offline QR Pair
        </button>
      </div>

      {/* Direct Disk Streaming Selector */}
      {supportsDirectoryPicker && (
        <div className="sub-panel" style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap' }}>
          <div>
            <div style={{ fontSize: '0.84rem', fontWeight: 600 }}>
              {saveDirectoryName ? `Streaming to folder: ${saveDirectoryName}` : 'Stream large files directly to disk'}
            </div>
            <div className="section-sub">
              {saveDirectoryName
                ? 'Saves multi-GB files without filling browser RAM'
                : 'Recommended for 1 GB+ videos or full folder transfers'}
            </div>
          </div>
          {saveDirectoryName ? (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onClearSaveDirectory}>
              <X size={13} /> Stop
            </button>
          ) : (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void onPickSaveDirectory()}>
              <FolderOpen size={14} /> Choose Folder
            </button>
          )}
        </div>
      )}

      {/* Resumable interrupted transfer prompt */}
      {resumableFiles.length > 0 && lastSenderPin && receiverPeers.length === 0 && (
        <div className="sub-panel" style={{ borderColor: 'var(--warning)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--warning)' }}>
                Interrupted Transfer Ready to Resume
              </div>
              <div className="section-sub tabular">
                {resumableFiles[0].fileName} ({Math.round((resumableFiles[0].receivedBytes / resumableFiles[0].size) * 100)}% downloaded)
              </div>
            </div>
            <button
              type="button"
              className="btn btn-warning btn-sm"
              onClick={() => onConnectByPin(lastSenderPin, true)}
            >
              <RotateCcw size={14} /> Resume PIN {lastSenderPin}
            </button>
          </div>
        </div>
      )}

      {/* Active Incoming Connections */}
      {receiverPeers.map((peer) => {
        const p = peer.progress;
        const filePct = p && p.fileSize > 0 ? Math.min(100, Math.round((p.fileBytes / p.fileSize) * 100)) : 0;
        const batchPct = p && p.totalSize > 0 ? Math.min(100, Math.round((p.totalBytes / p.totalSize) * 100)) : 0;
        const isActive = peer.state === 'transferring' || peer.state === 'paused';

        return (
          <div key={peer.peerId} className="peer-card">
            <div className="peer-card-head">
              <div className="peer-name">
                {peer.state === 'completed' && <CheckCircle2 size={16} style={{ color: 'var(--success)' }} />}
                <span>{peer.nickname}</span>
                <span className="badge badge-primary" style={{ textTransform: 'capitalize' }}>
                  {peer.state.replace('-', ' ')}
                </span>
              </div>
              <span className={`badge ${peer.e2eeActive ? 'badge-success' : 'badge-neutral'} mono`}>
                <Lock size={11} /> {peer.safetyCode}
              </span>
            </div>

            {p ? (
              <div className="peer-progress-wrap">
                <RadialProgress
                  percent={p.totalFiles > 1 ? batchPct : filePct}
                  tone={peer.state === 'completed' ? 'success' : 'primary'}
                />
                <div className="progress-stack">
                  <div>
                    <div className="progress-label-row tabular">
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '76%' }}>
                        File {p.fileIndex + 1}/{p.totalFiles}: {p.fileName}
                      </span>
                      <strong>{filePct}%</strong>
                    </div>
                    <div className="progress-track">
                      <div className="progress-fill" style={{ width: `${filePct}%` }} />
                    </div>
                  </div>

                  {p.totalFiles > 1 && (
                    <div>
                      <div className="progress-label-row tabular">
                        <span>Overall Batch</span>
                        <strong>{batchPct}%</strong>
                      </div>
                      <div className="progress-track batch">
                        <div className="progress-fill secondary" style={{ width: `${batchPct}%` }} />
                      </div>
                    </div>
                  )}

                  <div className="progress-stats-row tabular">
                    <span>{formatBytes(p.speed)}/s</span>
                    <span>
                      {formatBytes(p.totalBytes)} / {formatBytes(p.totalSize)}
                    </span>
                    <span>{peer.state === 'completed' ? 'Done' : `${formatTime(p.eta)} left`}</span>
                    {p.savedBytes > 0 && (
                      <span style={{ color: 'var(--success)' }}>-{formatBytes(p.savedBytes)}</span>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div className="section-sub">
                {peer.state === 'awaiting-approval'
                  ? 'Waiting for sender to accept transfer...'
                  : 'Connected! Ready for files or chat messages.'}
              </div>
            )}

            <div className="btn-row">
              {isActive && (
                <button type="button" className="btn btn-danger btn-sm" onClick={() => onCancelPeer(peer.peerId)}>
                  Cancel Transfer
                </button>
              )}
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => onDisconnectPeer(peer.peerId)}>
                Disconnect
              </button>
            </div>
          </div>
        );
      })}

      {/* Received Batch Summary */}
      {receivedFiles.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div className="section-header">
            <div className="section-title" style={{ fontSize: '0.96rem' }}>
              Received Files ({receivedFiles.length})
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {downloadableCount >= 2 && (
                <button type="button" className="btn btn-sm" onClick={() => void onDownloadAllZip()}>
                  <Archive size={14} /> Download All ZIP
                </button>
              )}
              <button type="button" className="btn btn-secondary btn-sm" onClick={onClearReceived}>
                <Trash2 size={13} /> Clear
              </button>
            </div>
          </div>

          <div className="file-list">
            {receivedFiles.map((file, idx) => (
              <div key={file.id} className="file-item">
                <div className="file-item-left">
                  <FileThumb fileOrBlob={file.blob} name={file.name} mime={file.type} />
                  <div className="file-meta">
                    <div className="file-name" title={file.relativePath}>
                      {file.relativePath}
                    </div>
                    <div className="file-sub tabular">
                      <span>{formatBytes(file.size)}</span>
                      {file.verified === true && (
                        <span className="badge badge-success">
                          <ShieldCheck size={11} /> Verified
                        </span>
                      )}
                      {file.verified === false && (
                        <span className="badge badge-danger">
                          <ShieldAlert size={11} /> Mismatch
                        </span>
                      )}
                      {file.compressedSavedBytes > 0 && (
                        <span className="badge badge-primary">-{formatBytes(file.compressedSavedBytes)}</span>
                      )}
                      {file.savedToDisk && <span className="badge badge-neutral">Saved to disk</span>}
                    </div>
                  </div>
                </div>
                {file.blob && (
                  <div className="file-item-actions">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => openReceivedPreview(idx)}
                      aria-label={`Preview ${file.name}`}
                    >
                      <Eye size={13} />
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm"
                      onClick={() => onDownloadFile(file)}
                      aria-label={`Download ${file.name}`}
                    >
                      <Download size={13} /> Save
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
